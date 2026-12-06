// =====================================================
// ALMACENAMIENTO: sesiones, historial de chats y estado
//
// - Con DATABASE_URL (Postgres, por ejemplo el gratuito de Render):
//   sesiones, chats, usuarios y cuotas diarias sobreviven a reinicios y
//   deploys. El esquema lo crean las migraciones de migrations.js.
// - Sin DATABASE_URL: todo queda en memoria, como antes (se pierde al
//   reiniciar). Sirve para desarrollar en tu computadora.
// =====================================================

const { migrations, runMigrations } = require("./migrations");

const MAX_CHATS_PER_USER = 50;
const MAX_MESSAGES_PER_CHAT = 200;

function wantsSsl(url) {
    const forced = (process.env.DATABASE_SSL || "").toLowerCase();
    if (forced === "true") return true;
    if (forced === "false") return false;
    try {
        const host = new URL(url).hostname;
        // localhost y hosts internos sin punto (red privada de Render)
        // no usan SSL; los externos sí.
        return host !== "localhost" && host !== "127.0.0.1" && host.includes(".");
    } catch (e) {
        return false;
    }
}

function createStorage({ databaseUrl, session, poolFactory }) {

    const state = {
        kind: databaseUrl ? "postgres" : "memory",
        ok: !databaseUrl      // en memoria siempre está "listo"
    };

    // ---------- Implementación en memoria ----------

    const mem = {
        kv: new Map(),
        chats: new Map(),     // email -> Map(id -> chat)
        users: new Map(),     // email -> usuario
        usage: new Map(),     // clave -> contador (solo del día en curso)
        usageDay: null
    };

    const memorySessions = new session.MemoryStore();

    // ---------- Implementación Postgres ----------

    let pool = null;

    if (databaseUrl) {

        if (poolFactory) {
            pool = poolFactory();
        } else {
            const { Pool } = require("pg");
            pool = new Pool({
                connectionString: databaseUrl,
                ssl: wantsSsl(databaseUrl) ? { rejectUnauthorized: false } : false,
                max: 5,
                idleTimeoutMillis: 30000,
                connectionTimeoutMillis: 10000
            });
        }

        pool.on && pool.on("error", e => {
            console.error("Postgres (pool):", e.message || e);
        });
    }

    const usePg = () => state.kind === "postgres" && state.ok;

    async function init() {

        if (!pool) {
            return state;
        }

        try {

            // Las tablas se crean/actualizan con migraciones versionadas
            // (ver migrations.js): cada una se aplica una sola vez.
            const client = await pool.connect();

            try {
                await runMigrations(client, migrations, msg => console.log("🗄️  " + msg));
            } finally {
                client.release();
            }

            state.ok = true;
            console.log("🗄️  Almacenamiento: Postgres conectado (sesiones, chats, usuarios y cuotas persistentes).");

            // Limpieza cada hora: sesiones vencidas y contadores viejos.
            setInterval(() => {
                pool.query("DELETE FROM sessions WHERE expire < now()")
                    .catch(e => console.error("Limpieza de sesiones:", e.message));
                pool.query(
                    "DELETE FROM usage_counters WHERE day < (now() AT TIME ZONE 'UTC')::date - 7"
                ).catch(e => console.error("Limpieza de cuotas:", e.message));
            }, 60 * 60 * 1000).unref();

        } catch (error) {

            state.ok = false;
            console.error(
                "❌ No se pudo conectar a Postgres; se usa memoria (todo se " +
                "perderá al reiniciar):", error.message || error
            );
        }

        return state;
    }

    // ---------- Store de sesiones (express-session) ----------

    function sessionStore() {

        class HybridStore extends session.Store {

            get(sid, cb) {
                if (!usePg()) return memorySessions.get(sid, cb);
                pool.query(
                    "SELECT sess FROM sessions WHERE sid = $1 AND expire > now()",
                    [sid]
                ).then(r => cb(null, r.rows[0] ? r.rows[0].sess : null))
                 .catch(cb);
            }

            set(sid, sess, cb) {
                if (!usePg()) return memorySessions.set(sid, sess, cb);
                const expire = sess && sess.cookie && sess.cookie.expires
                    ? new Date(sess.cookie.expires)
                    : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
                pool.query(
                    `INSERT INTO sessions (sid, sess, expire) VALUES ($1, $2, $3)
                     ON CONFLICT (sid) DO UPDATE SET sess = EXCLUDED.sess, expire = EXCLUDED.expire`,
                    [sid, JSON.stringify(sess), expire]
                ).then(() => cb && cb(null))
                 .catch(e => cb && cb(e));
            }

            destroy(sid, cb) {
                if (!usePg()) return memorySessions.destroy(sid, cb);
                pool.query("DELETE FROM sessions WHERE sid = $1", [sid])
                    .then(() => cb && cb(null))
                    .catch(e => cb && cb(e));
            }

            touch(sid, sess, cb) {
                if (!usePg()) return memorySessions.touch(sid, sess, cb);
                const expire = sess && sess.cookie && sess.cookie.expires
                    ? new Date(sess.cookie.expires)
                    : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
                pool.query("UPDATE sessions SET expire = $2 WHERE sid = $1", [sid, expire])
                    .then(() => cb && cb(null))
                    .catch(e => cb && cb(e));
            }
        }

        return new HybridStore();
    }

    // ---------- kv (estado de la app) ----------

    async function getKV(key) {
        if (!usePg()) return mem.kv.has(key) ? mem.kv.get(key) : null;
        const r = await pool.query("SELECT value FROM kv WHERE key = $1", [key]);
        return r.rows[0] ? r.rows[0].value : null;
    }

    async function setKV(key, value) {
        if (!usePg()) { mem.kv.set(key, value); return; }
        await pool.query(
            `INSERT INTO kv (key, value) VALUES ($1, $2)
             ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
            [key, JSON.stringify(value)]
        );
    }

    // ---------- Chats ----------

    async function listChats(email) {

        if (!usePg()) {
            const map = mem.chats.get(email);
            if (!map) return [];
            return [...map.values()]
                .sort((a, b) => b.updatedAt - a.updatedAt)
                .map(c => ({
                    id: c.id,
                    title: c.title,
                    updatedAt: c.updatedAt,
                    count: c.messages.length
                }));
        }

        const r = await pool.query(
            `SELECT id, title, updated_at, jsonb_array_length(messages) AS count
             FROM chats WHERE user_email = $1
             ORDER BY updated_at DESC LIMIT $2`,
            [email, MAX_CHATS_PER_USER]
        );

        return r.rows.map(row => ({
            id: row.id,
            title: row.title,
            updatedAt: new Date(row.updated_at).getTime(),
            count: Number(row.count)
        }));
    }

    async function getChat(email, id) {

        if (!usePg()) {
            const map = mem.chats.get(email);
            const c = map && map.get(id);
            return c ? { id: c.id, title: c.title, updatedAt: c.updatedAt, messages: c.messages } : null;
        }

        const r = await pool.query(
            "SELECT id, title, messages, updated_at FROM chats WHERE user_email = $1 AND id = $2",
            [email, id]
        );

        const row = r.rows[0];
        return row
            ? {
                id: row.id,
                title: row.title,
                updatedAt: new Date(row.updated_at).getTime(),
                messages: row.messages
            }
            : null;
    }

    async function saveChat(email, chat) {

        const messages = chat.messages.slice(-MAX_MESSAGES_PER_CHAT);

        if (!usePg()) {

            let map = mem.chats.get(email);
            if (!map) { map = new Map(); mem.chats.set(email, map); }

            map.set(chat.id, {
                id: chat.id,
                title: chat.title,
                messages,
                updatedAt: Date.now()
            });

            if (map.size > MAX_CHATS_PER_USER) {
                const oldest = [...map.values()].sort((a, b) => a.updatedAt - b.updatedAt)[0];
                map.delete(oldest.id);
            }

            return;
        }

        await pool.query(
            `INSERT INTO chats (id, user_email, title, messages, updated_at)
             VALUES ($1, $2, $3, $4, now())
             ON CONFLICT (user_email, id)
             DO UPDATE SET title = EXCLUDED.title, messages = EXCLUDED.messages, updated_at = now()`,
            [chat.id, email, chat.title, JSON.stringify(messages)]
        );

        // Mantiene solo los chats más recientes de cada usuario.
        await pool.query(
            `DELETE FROM chats WHERE user_email = $1 AND id NOT IN (
                SELECT id FROM chats WHERE user_email = $1
                ORDER BY updated_at DESC LIMIT $2
             )`,
            [email, MAX_CHATS_PER_USER]
        );
    }

    async function deleteChat(email, id) {
        if (!usePg()) {
            const map = mem.chats.get(email);
            if (map) map.delete(id);
            return;
        }
        await pool.query("DELETE FROM chats WHERE user_email = $1 AND id = $2", [email, id]);
    }

    async function deleteAllChats(email) {
        if (!usePg()) { mem.chats.delete(email); return; }
        await pool.query("DELETE FROM chats WHERE user_email = $1", [email]);
    }

    // ---------- Usuarios ----------

    // Registra o actualiza al usuario cada vez que inicia sesión.
    // El rol NO se guarda: se calcula desde ADMIN_EMAILS en cada petición.
    async function upsertUser({ email, id, name, photo }) {

        const key = String(email || "").toLowerCase();

        if (!key) return;

        if (!usePg()) {
            const prev = mem.users.get(key);
            const now = Date.now();
            mem.users.set(key, {
                email: key,
                googleId: id || null,
                name: name || null,
                photo: photo || null,
                firstLoginAt: prev ? prev.firstLoginAt : now,
                lastLoginAt: now,
                loginCount: prev ? prev.loginCount + 1 : 1,
                // El plan no cambia al iniciar sesión.
                plan: prev ? prev.plan : "free",
                planExpiresAt: prev ? prev.planExpiresAt : null
            });
            return;
        }

        await pool.query(
            `INSERT INTO users (email, google_id, name, photo)
             VALUES ($1, $2, $3, $4)
             ON CONFLICT (email) DO UPDATE SET
                google_id     = EXCLUDED.google_id,
                name          = EXCLUDED.name,
                photo         = EXCLUDED.photo,
                last_login_at = now(),
                login_count   = users.login_count + 1`,
            [key, id || null, name || null, photo || null]
        );
    }

    // ---------- Planes ----------

    // Plan guardado de un usuario: { plan, expiresAt } (expiresAt en ms, o
    // null si no vence), o null si no hay registro. Quien decide si el plan
    // sigue vigente es plans.js; aquí solo se lee.
    async function getUserPlan(email) {

        const key = String(email || "").toLowerCase();

        if (!usePg()) {
            const u = mem.users.get(key);
            return u ? { plan: u.plan, expiresAt: u.planExpiresAt } : null;
        }

        const r = await pool.query(
            "SELECT plan, plan_expires_at FROM users WHERE email = $1",
            [key]
        );

        const row = r.rows[0];

        return row
            ? {
                plan: row.plan,
                expiresAt: row.plan_expires_at
                    ? new Date(row.plan_expires_at).getTime()
                    : null
            }
            : null;
    }

    // Asigna un plan. Funciona aunque la persona todavía no haya iniciado
    // sesión: queda listo para cuando entre por primera vez.
    async function setUserPlan(email, plan, expiresAt = null) {

        const key = String(email || "").toLowerCase();

        if (!key) return;

        if (!usePg()) {
            const prev = mem.users.get(key);
            const now = Date.now();
            mem.users.set(key, {
                email: key,
                googleId: prev ? prev.googleId : null,
                name: prev ? prev.name : null,
                photo: prev ? prev.photo : null,
                firstLoginAt: prev ? prev.firstLoginAt : now,
                lastLoginAt: prev ? prev.lastLoginAt : now,
                loginCount: prev ? prev.loginCount : 0,
                plan,
                planExpiresAt: expiresAt
            });
            return;
        }

        await pool.query(
            `INSERT INTO users (email, plan, plan_expires_at, login_count)
             VALUES ($1, $2, $3, 0)
             ON CONFLICT (email) DO UPDATE SET
                plan            = EXCLUDED.plan,
                plan_expires_at = EXCLUDED.plan_expires_at`,
            [key, plan, expiresAt == null ? null : new Date(expiresAt)]
        );
    }

    // Usuarios más recientes primero, con su plan guardado.
    async function listUsers(limit = 200) {

        if (!usePg()) {
            return [...mem.users.values()]
                .sort((a, b) => b.lastLoginAt - a.lastLoginAt)
                .slice(0, limit)
                .map(u => ({
                    email: u.email,
                    name: u.name,
                    plan: u.plan,
                    planExpiresAt: u.planExpiresAt,
                    lastLoginAt: u.lastLoginAt,
                    loginCount: u.loginCount
                }));
        }

        const r = await pool.query(
            `SELECT email, name, plan, plan_expires_at, last_login_at, login_count
             FROM users ORDER BY last_login_at DESC LIMIT $1`,
            [limit]
        );

        return r.rows.map(row => ({
            email: row.email,
            name: row.name,
            plan: row.plan,
            planExpiresAt: row.plan_expires_at
                ? new Date(row.plan_expires_at).getTime()
                : null,
            lastLoginAt: new Date(row.last_login_at).getTime(),
            loginCount: Number(row.login_count)
        }));
    }

    // ---------- Cuotas diarias ----------

    // Descuenta 1 de cada contador de `items` ({ key, limit }) para el día
    // `day` (texto AAAA-MM-DD). `limit: null` cuenta pero nunca bloquea.
    // Es todo-o-nada: si algún contador ya llegó a su tope, no se descuenta
    // ninguno y devuelve el índice de ese contador; si todo va bien, null.
    // Nunca lanza error: si Postgres falla, cuenta en memoria para no dejar
    // la API key sin protección.
    async function consumeQuotas(day, items) {

        if (usePg()) {
            try {
                return await consumeQuotasPg(day, items);
            } catch (e) {
                console.error(
                    "Cuotas (Postgres): se usa memoria esta vez:", e.message || e
                );
            }
        }

        return consumeQuotasMem(day, items);
    }

    async function consumeQuotasPg(day, items) {

        const client = await pool.connect();

        try {

            await client.query("BEGIN");

            for (let i = 0; i < items.length; i++) {

                const { key, limit } = items[i];

                // Un solo comando atómico: sube el contador solo si todavía
                // hay cupo. Si no devuelve fila, el tope ya se alcanzó.
                const r = await client.query(
                    `INSERT INTO usage_counters (key, day, count)
                     VALUES ($1, $2, 1)
                     ON CONFLICT (key, day) DO UPDATE
                        SET count = usage_counters.count + 1
                        WHERE $3::int IS NULL OR usage_counters.count < $3::int
                     RETURNING count`,
                    [key, day, limit == null ? null : limit]
                );

                if (!r.rows.length) {
                    await client.query("ROLLBACK");
                    return i;
                }
            }

            await client.query("COMMIT");
            return null;

        } catch (error) {
            await client.query("ROLLBACK").catch(() => {});
            throw error;
        } finally {
            client.release();
        }
    }

    function consumeQuotasMem(day, items) {

        if (mem.usageDay !== day) {
            mem.usageDay = day;
            mem.usage.clear();
        }

        for (let i = 0; i < items.length; i++) {
            const { key, limit } = items[i];
            if (limit != null && (mem.usage.get(key) || 0) >= limit) {
                return i;
            }
        }

        for (const { key } of items) {
            mem.usage.set(key, (mem.usage.get(key) || 0) + 1);
        }

        return null;
    }

    return {
        state,
        get persistent() { return usePg(); },
        init,
        sessionStore,
        getKV,
        setKV,
        listChats,
        getChat,
        saveChat,
        deleteChat,
        deleteAllChats,
        upsertUser,
        getUserPlan,
        setUserPlan,
        listUsers,
        consumeQuotas,
        MAX_MESSAGES_PER_CHAT
    };
}

module.exports = { createStorage };
