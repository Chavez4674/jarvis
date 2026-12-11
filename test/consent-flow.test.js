// Prueba de punta a punta del registro de aceptación: arranca el servidor,
// inicia sesión con código por correo y usa /api/consent.
const test = require("node:test");
const assert = require("node:assert");
const { spawn } = require("child_process");
const { LEGAL_VERSION } = require("../legal");

const PORT = 3700 + Math.floor(Math.random() * 500);
const BASE = "http://127.0.0.1:" + PORT;
let server, log = "", cookie = "";

async function api(path, body, method) {
    const res = await fetch(BASE + path, {
        method: method || (body ? "POST" : "GET"),
        headers: { "content-type": "application/json", cookie },
        body: body ? JSON.stringify(body) : undefined
    });
    const set = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    if (set.length) cookie = set.map(c => c.split(";")[0]).join("; ");
    return { status: res.status, data: await res.json() };
}

async function codeFor(email) {
    for (let i = 0; i < 30; i++) {
        const m = log.match(new RegExp(email.replace(/[.+]/g, "\\$&") + ": (\\d{6})", "g"));
        if (m) return m[m.length - 1].slice(-6);
        await new Promise(r => setTimeout(r, 100));
    }
    throw new Error("no salió el código en la consola");
}

test.before(async () => {
    server = spawn("node", ["server.js"], {
        cwd: __dirname + "/..",
        env: { ...process.env, PORT: String(PORT), SESSION_SECRET: "prueba", NODE_ENV: "development",
               DATABASE_URL: "", BREVO_API_KEY: "", RESEND_API_KEY: "", SMTP_HOST: "" }
    });
    server.stdout.on("data", d => (log += d));
    server.stderr.on("data", d => (log += d));
    for (let i = 0; i < 60; i++) {
        try { await fetch(BASE + "/api/me"); return; } catch (e) { await new Promise(r => setTimeout(r, 150)); }
    }
    throw new Error("el servidor no arrancó:\n" + log);
});

test.after(() => server && server.kill());

test("sin sesión no se puede registrar ni consultar la aceptación", async () => {
    assert.strictEqual((await api("/api/consent", { version: LEGAL_VERSION })).status, 401);
    assert.strictEqual((await api("/api/consent")).status, 401);
});

test("con sesión: versión vigente se registra una vez; otra versión se rechaza", async () => {
    const email = "consent@example.com";
    await api("/auth/email/start", { email });
    const code = await codeFor(email);
    assert.strictEqual((await api("/auth/email/verify", { email, code })).data.ok, true);

    const before = await api("/api/consent");
    assert.strictEqual(before.data.accepted, false);
    assert.strictEqual(before.data.current, LEGAL_VERSION);

    const first = await api("/api/consent", { version: LEGAL_VERSION, clientAt: new Date().toISOString() });
    assert.strictEqual(first.status, 200);
    assert.strictEqual(first.data.recorded, true);

    const again = await api("/api/consent", { version: LEGAL_VERSION });
    assert.strictEqual(again.data.recorded, false, "repetirla no crea otro registro");

    const old = await api("/api/consent", { version: "1999-01" });
    assert.strictEqual(old.status, 409, "una versión vieja o inventada no se acepta");

    const after = await api("/api/consent");
    assert.strictEqual(after.data.accepted, true);
    assert.strictEqual(after.data.history.length, 1);
});
