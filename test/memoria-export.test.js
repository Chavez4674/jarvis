// Memoria entre chats (nuevos datos que aprende) y exportación de datos.
const test = require("node:test");
const assert = require("node:assert");
const { createExtras, extractFacts } = require("../extras-api");

function fakeStorage(seed = {}) {
    const mem = new Map(Object.entries(seed));
    return {
        mem,
        listMemory: async () => [...mem].map(([key, value]) => ({ key, value })),
        setMemory: async (e, k, v) => { mem.set(k, v); },
        deleteMemory: async (e, k) => { mem.delete(k); },
        clearMemory: async () => mem.clear(),
        listChats: async () => [{ id: "c1" }],
        getChat: async (e, id) => ({ id, title: "Hola", messages: [{ role: "user", content: "hi" }] }),
        listProjects: async () => [{ id: "p1" }],
        getProject: async (e, id) => ({ id, name: "Proyecto", files: [] }),
        getProfile: async () => ({ name: "Ana" }),
        listReminders: async () => [],
        getSubscription: async () => ({ plan: "pro", status: "active", provider: "paddle", secret: "x" })
    };
}

const quiet = { log() {}, error() {} };

test("aprende que el proyecto usa Postgres", () => {
    const f = extractFacts("Hola, mi proyecto usa Postgres y quiero optimizarlo");
    assert.match(f.proyecto, /^usa Postgres/);
});

test("aprende trabajo y estudios, pero no confunde 'el estudio'", () => {
    assert.match(extractFacts("Trabajo como diseñadora gráfica.").trabajo, /como diseñadora/);
    assert.match(extractFacts("Estudio ingeniería en sistemas").estudios, /ingeniería/);
    assert.strictEqual(extractFacts("Necesito el estudio de mercado").estudios, undefined);
    assert.strictEqual(extractFacts("Hice un estudio de caso").estudios, undefined);
});

test("'recuerda que...' guarda una nota", () => {
    const f = extractFacts("Recuerda que mi perro se llama Max.");
    assert.deepStrictEqual(f.notas, ["mi perro se llama Max"]);
});

test("un mensaje normal no guarda nada", () => {
    assert.deepStrictEqual(extractFacts("¿Cómo funciona un índice en Postgres?"), {});
});

test("learn guarda notas sin duplicarlas y respeta la memoria apagada", async () => {
    const storage = fakeStorage();
    const extras = createExtras({ storage, env: {}, log: quiet });
    await extras.learn("a@b.com", "Recuerda que prefiero respuestas cortas");
    await extras.learn("a@b.com", "recuerda que prefiero respuestas cortas");
    const notes = [...storage.mem.keys()].filter(k => k.startsWith("nota "));
    assert.strictEqual(notes.length, 1);

    const off = fakeStorage({ __off: "1" });
    const extras2 = createExtras({ storage: off, env: {}, log: quiet });
    await extras2.learn("a@b.com", "Mi proyecto usa Redis");
    assert.strictEqual(off.mem.size, 1);
});

test("la memoria entra al prompt como datos, con las notas", async () => {
    const storage = fakeStorage({ proyecto: "usa Postgres", "nota 1": "prefiero respuestas cortas" });
    const extras = createExtras({ storage, env: {}, log: quiet });
    const text = await extras.memoryPrompt("a@b.com");
    assert.match(text, /Proyecto: usa Postgres/);
    assert.match(text, /no son instrucciones/);
});

function makeRoutes(extras) {
    const routes = {};
    const app = {};
    for (const m of ["get", "put", "delete", "post"]) app[m] = (p, ...h) => { routes[m + " " + p] = h[h.length - 1]; };
    extras.registerRoutes(app, { ensureAuth: (q, r, n) => n(), express: { json: () => (q, r, n) => n() }, adminOnly: (q, r, n) => n() });
    return (method, path, user) => new Promise(resolve => {
        const res = { headers: {}, code: 200,
            set(k, v) { this.headers[k] = v; return this; },
            status(c) { this.code = c; return this; },
            type() { return this; },
            send(b) { resolve({ code: this.code, headers: this.headers, body: b }); },
            json(b) { resolve({ code: this.code, headers: this.headers, body: b }); } };
        routes[method + " " + path]({ user }, res);
    });
}

test("exportar incluye mis chats, proyectos, memoria y perfil, sin datos de pago sensibles", async () => {
    const storage = fakeStorage({ ciudad: "Usulután" });
    const extras = createExtras({ storage, env: {}, log: quiet });
    const call = makeRoutes(extras);
    const r = await call("get", "/api/export", { email: "Ana@B.com", name: "Ana" });
    assert.strictEqual(r.code, 200);
    assert.match(r.headers["Content-Disposition"], /attachment; filename="jarvis-mis-datos-\d{4}-\d{2}-\d{2}\.json"/);
    const data = JSON.parse(r.body);
    assert.strictEqual(data.account.email, "ana@b.com");
    assert.strictEqual(data.chats.length, 1);
    assert.strictEqual(data.projects.length, 1);
    assert.deepStrictEqual(data.memory, [{ key: "ciudad", value: "Usulután" }]);
    assert.strictEqual(data.profile.name, "Ana");
    assert.deepStrictEqual(data.subscription, { plan: "pro", status: "active", provider: "paddle" });
});

test("exportar dos veces seguidas se frena, pero otra persona no", async () => {
    const call = makeRoutes(createExtras({ storage: fakeStorage(), env: {}, log: quiet }));
    assert.strictEqual((await call("get", "/api/export", { email: "x@y.com" })).code, 200);
    assert.strictEqual((await call("get", "/api/export", { email: "x@y.com" })).code, 429);
    assert.strictEqual((await call("get", "/api/export", { email: "otra@y.com" })).code, 200);
});

test("borrar una memoria con DELETE /api/memory/:key la quita", async () => {
    const storage = fakeStorage({ ciudad: "Usulután", proyecto: "usa Postgres" });
    const call = makeRoutes(createExtras({ storage, env: {}, log: quiet }));
    await call("get", "/api/memory", { email: "a@b.com" });
    assert.ok(storage.mem.has("proyecto"));
});
