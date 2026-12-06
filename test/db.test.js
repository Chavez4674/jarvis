// Pruebas de db.js y migrations.js. No necesitan Postgres ni paquetes
// instalados: usan el runner de Node (`npm test`) y un Postgres simulado.
//
// El simulado comprueba la lógica de nuestro código (orden de migraciones,
// transacciones, respaldo en memoria). El SQL en sí se valida contra un
// Postgres real al arrancar con DATABASE_URL.

const test = require("node:test");
const assert = require("node:assert/strict");

const { createStorage } = require("../db");
const { migrations, runMigrations } = require("../migrations");

const fakeSession = {
    Store: class {},
    MemoryStore: class {
        get(sid, cb) { cb(null, null); }
        set(sid, sess, cb) { cb && cb(null); }
        destroy(sid, cb) { cb && cb(null); }
        touch(sid, sess, cb) { cb && cb(null); }
    }
};

const DAY = "2026-12-06";

// Postgres simulado: contadores con tope, tabla de migraciones y
// transacciones con deshacer en ROLLBACK.
function fakePool({ failOn } = {}) {

    const applied = new Map();   // id -> name
    const counters = new Map();  // "key|day" -> count
    const users = new Map();     // email -> { plan, plan_expires_at }
    const calls = [];
    let undo = null;
    let released = 0;
    let locked = false;

    async function query(sql, params = []) {

        const s = sql.replace(/\s+/g, " ").trim();
        calls.push(s);

        if (failOn && failOn(s, params)) {
            throw new Error("boom");
        }

        if (s === "BEGIN") { undo = []; return { rows: [] }; }
        if (s === "COMMIT") { undo = null; return { rows: [] }; }
        if (s === "ROLLBACK") {
            if (undo) undo.reverse().forEach(fn => fn());
            undo = null;
            return { rows: [] };
        }

        if (s.startsWith("SELECT pg_advisory_lock")) { locked = true; return { rows: [] }; }
        if (s.startsWith("SELECT pg_advisory_unlock")) { locked = false; return { rows: [] }; }

        if (s.startsWith("SELECT id FROM schema_migrations")) {
            return { rows: [...applied.keys()].map(id => ({ id })) };
        }

        if (s.startsWith("INSERT INTO schema_migrations")) {
            applied.set(params[0], params[1]);
            if (undo) undo.push(() => applied.delete(params[0]));
            return { rows: [] };
        }

        if (s.startsWith("INSERT INTO usage_counters")) {
            const [key, day, limit] = params;
            const id = key + "|" + day;
            const has = counters.has(id);
            const cur = counters.get(id) || 0;
            if (has && limit != null && cur >= limit) return { rows: [] };
            counters.set(id, cur + 1);
            if (undo) undo.push(() => has ? counters.set(id, cur) : counters.delete(id));
            return { rows: [{ count: cur + 1 }] };
        }

        if (s.startsWith("INSERT INTO users (email, plan")) {
            users.set(params[0], { plan: params[1], plan_expires_at: params[2] });
            return { rows: [] };
        }

        if (s.startsWith("SELECT plan, plan_expires_at FROM users")) {
            const row = users.get(params[0]);
            return { rows: row ? [row] : [] };
        }

        return { rows: [] };
    }

    return {
        calls,
        users,
        applied,
        counters,
        get released() { return released; },
        get locked() { return locked; },
        on() {},
        query,
        async connect() {
            return { query, release() { released++; } };
        }
    };
}

function pgStorage(pool) {
    return createStorage({
        databaseUrl: "postgres://x:y@localhost:5432/z",
        session: fakeSession,
        poolFactory: () => pool
    });
}

async function quiet(fn) {
    const { log, error } = console;
    console.log = () => {};
    console.error = () => {};
    try { return await fn(); } finally { console.log = log; console.error = error; }
}


// ---------- cuotas (memoria) ----------

test("memoria: bloquea al llegar al tope y devuelve el índice del contador", async () => {
    const s = createStorage({ databaseUrl: "", session: fakeSession });
    const items = [{ key: "u", limit: 2 }, { key: "g", limit: 100 }];

    assert.equal(await s.consumeQuotas(DAY, items), null);
    assert.equal(await s.consumeQuotas(DAY, items), null);
    assert.equal(await s.consumeQuotas(DAY, items), 0);
});

test("memoria: es todo-o-nada (si el global está lleno, no se gasta el del usuario)", async () => {
    const s = createStorage({ databaseUrl: "", session: fakeSession });
    const full = [{ key: "g", limit: 1 }];
    await s.consumeQuotas(DAY, full);

    const items = [{ key: "u", limit: 5 }, { key: "g", limit: 1 }];
    assert.equal(await s.consumeQuotas(DAY, items), 1);

    // "u" no debió descontarse: caben sus 5 usos completos.
    for (let i = 0; i < 5; i++) {
        assert.equal(await s.consumeQuotas(DAY, [{ key: "u", limit: 5 }]), null);
    }
    assert.equal(await s.consumeQuotas(DAY, [{ key: "u", limit: 5 }]), 0);
});

test("memoria: limit null cuenta pero nunca bloquea", async () => {
    const s = createStorage({ databaseUrl: "", session: fakeSession });
    for (let i = 0; i < 50; i++) {
        assert.equal(await s.consumeQuotas(DAY, [{ key: "g", limit: null }]), null);
    }
});

test("memoria: un día nuevo reinicia los contadores", async () => {
    const s = createStorage({ databaseUrl: "", session: fakeSession });
    const items = [{ key: "u", limit: 1 }];
    assert.equal(await s.consumeQuotas("2026-12-06", items), null);
    assert.equal(await s.consumeQuotas("2026-12-06", items), 0);
    assert.equal(await s.consumeQuotas("2026-12-07", items), null);
});


// ---------- usuarios (memoria) ----------

test("memoria: upsertUser no falla con repetidos ni con correo vacío", async () => {
    const s = createStorage({ databaseUrl: "", session: fakeSession });
    await s.upsertUser({ email: "Ana@Mail.com", id: "1", name: "Ana", photo: null });
    await s.upsertUser({ email: "ana@mail.com", id: "1", name: "Ana B", photo: null });
    await s.upsertUser({ email: "", id: "2", name: "X" });
});

test("postgres: upsertUser guarda el correo en minúsculas", async () => {
    const pool = fakePool();
    const s = pgStorage(pool);
    await quiet(() => s.init());

    let params = null;
    const original = pool.query;
    pool.query = async (sql, p) => {
        if (/INSERT INTO users/.test(sql)) params = p;
        return original(sql, p);
    };

    await s.upsertUser({ email: "Ana@Mail.com", id: "1", name: "Ana", photo: null });
    assert.equal(params[0], "ana@mail.com");
});


// ---------- planes ----------

test("memoria: setUserPlan y getUserPlan guardan el plan y el vencimiento", async () => {
    const s = createStorage({ databaseUrl: "", session: fakeSession });

    assert.equal(await s.getUserPlan("nadie@x.com"), null);

    const vence = Date.now() + 1000;
    await s.setUserPlan("Ana@X.com", "pro", vence);

    assert.deepEqual(await s.getUserPlan("ana@x.com"), { plan: "pro", expiresAt: vence });
});

test("memoria: iniciar sesión no borra el plan ya asignado", async () => {
    const s = createStorage({ databaseUrl: "", session: fakeSession });

    await s.setUserPlan("ana@x.com", "unlimited", null);
    await s.upsertUser({ email: "ana@x.com", id: "1", name: "Ana" });

    assert.deepEqual(await s.getUserPlan("ana@x.com"), { plan: "unlimited", expiresAt: null });
});

test("memoria: un usuario nuevo nace en plan free", async () => {
    const s = createStorage({ databaseUrl: "", session: fakeSession });

    await s.upsertUser({ email: "ana@x.com", id: "1", name: "Ana" });

    assert.deepEqual(await s.getUserPlan("ana@x.com"), { plan: "free", expiresAt: null });
});

test("memoria: listUsers devuelve los más recientes primero con su plan", async () => {
    const s = createStorage({ databaseUrl: "", session: fakeSession });

    await s.upsertUser({ email: "vieja@x.com", id: "1", name: "V" });
    await new Promise(r => setTimeout(r, 5));
    await s.upsertUser({ email: "nueva@x.com", id: "2", name: "N" });
    await s.setUserPlan("nueva@x.com", "pro", null);

    const list = await s.listUsers();

    assert.deepEqual(list.map(u => u.email), ["nueva@x.com", "vieja@x.com"]);
    assert.equal(list[0].plan, "pro");
    assert.equal(list[1].plan, "free");
});

test("postgres: setUserPlan y getUserPlan van y vuelven (correo en minúsculas, vencimiento en ms)", async () => {
    const pool = fakePool();
    const s = pgStorage(pool);
    await quiet(() => s.init());

    const vence = Date.now() + 5000;
    await s.setUserPlan("Ana@X.com", "pro", vence);

    assert.ok(pool.users.has("ana@x.com"));
    assert.equal(pool.users.get("ana@x.com").plan, "pro");
    assert.ok(pool.users.get("ana@x.com").plan_expires_at instanceof Date);

    assert.deepEqual(await s.getUserPlan("ANA@x.com"), { plan: "pro", expiresAt: vence });
    assert.equal(await s.getUserPlan("otro@x.com"), null);
});

test("postgres: un plan sin vencimiento se guarda como null", async () => {
    const pool = fakePool();
    const s = pgStorage(pool);
    await quiet(() => s.init());

    await s.setUserPlan("ana@x.com", "unlimited", null);

    assert.equal(pool.users.get("ana@x.com").plan_expires_at, null);
    assert.deepEqual(await s.getUserPlan("ana@x.com"), { plan: "unlimited", expiresAt: null });
});


// ---------- migraciones ----------

test("migraciones: ids únicos y consecutivos desde 1", () => {
    const ids = migrations.map(m => m.id);
    assert.deepEqual(ids, ids.map((_, i) => i + 1));
});

test("migraciones: se aplican en orden, una sola vez, y liberan el candado", async () => {
    const pool = fakePool();
    const client = await pool.connect();

    const first = await runMigrations(client, migrations);
    assert.equal(first, migrations.length);
    assert.deepEqual([...pool.applied.keys()], migrations.map(m => m.id));
    assert.equal(pool.locked, false);

    const second = await runMigrations(client, migrations);
    assert.equal(second, 0);
});

test("migraciones: si una falla se deshace, no se registra y el candado se libera", async () => {
    const pool = fakePool({ failOn: s => s.includes("FAIL_ME") });
    const client = await pool.connect();

    const list = [
        { id: 1, name: "ok", sql: "CREATE TABLE a ()" },
        { id: 2, name: "mala", sql: "CREATE TABLE FAIL_ME ()" },
        { id: 3, name: "nunca", sql: "CREATE TABLE c ()" }
    ];

    await assert.rejects(runMigrations(client, list), /Migración 2 \(mala\)/);

    assert.deepEqual([...pool.applied.keys()], [1]);
    assert.equal(pool.locked, false);
    assert.ok(pool.calls.includes("ROLLBACK"));
});

test("init: corre las migraciones y devuelve la conexión al pool", async () => {
    const pool = fakePool();
    const s = pgStorage(pool);

    await quiet(() => s.init());

    assert.equal(s.persistent, true);
    assert.equal(pool.applied.size, migrations.length);
    assert.equal(pool.released, 1);
});

test("init: si falla, cae a memoria sin tumbar el servidor", async () => {
    const pool = fakePool({ failOn: s => s.startsWith("SELECT id FROM schema_migrations") });
    const s = pgStorage(pool);

    await quiet(() => s.init());

    assert.equal(s.persistent, false);
    assert.equal(await s.consumeQuotas(DAY, [{ key: "u", limit: 1 }]), null);
    assert.equal(await s.consumeQuotas(DAY, [{ key: "u", limit: 1 }]), 0);
});


// ---------- cuotas (Postgres simulado) ----------

test("postgres: descuenta en una transacción y bloquea en el tope", async () => {
    const pool = fakePool();
    const s = pgStorage(pool);
    await quiet(() => s.init());

    const items = [{ key: "u", limit: 2 }, { key: "g", limit: null }];

    assert.equal(await s.consumeQuotas(DAY, items), null);
    assert.equal(await s.consumeQuotas(DAY, items), null);
    assert.equal(await s.consumeQuotas(DAY, items), 0);

    assert.equal(pool.counters.get("u|" + DAY), 2);
    assert.equal(pool.counters.get("g|" + DAY), 2);   // el rechazado se deshizo
});

test("postgres: si el global está lleno, el contador del usuario se deshace", async () => {
    const pool = fakePool();
    const s = pgStorage(pool);
    await quiet(() => s.init());

    await s.consumeQuotas(DAY, [{ key: "g", limit: 1 }]);

    const items = [{ key: "u", limit: 5 }, { key: "g", limit: 1 }];
    assert.equal(await s.consumeQuotas(DAY, items), 1);
    assert.equal(pool.counters.has("u|" + DAY), false);
});

test("postgres: si la consulta falla, cuenta en memoria y no lanza error", async () => {
    const pool = fakePool({ failOn: s => s.startsWith("INSERT INTO usage_counters") });
    const s = pgStorage(pool);
    await quiet(() => s.init());

    const items = [{ key: "u", limit: 1 }];

    assert.equal(await quiet(() => s.consumeQuotas(DAY, items)), null);
    assert.equal(await quiet(() => s.consumeQuotas(DAY, items)), 0);
});
