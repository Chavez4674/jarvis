// Prueba de punta a punta del login con código: arranca el servidor de verdad
// (sin claves de correo, el código sale en su consola en modo desarrollo).
const test = require("node:test");
const assert = require("node:assert");
const { spawn } = require("child_process");

const PORT = 3200 + Math.floor(Math.random() * 500);
const BASE = "http://127.0.0.1:" + PORT;
let server, log = "", cookie = "";

async function api(path, body) {
    const res = await fetch(BASE + path, {
        method: body ? "POST" : "GET",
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

test("sin sesión no se está autenticado", async () => {
    const r = await api("/api/me");
    assert.strictEqual(r.data.authenticated, false);
});

test("un correo inválido se rechaza", async () => {
    const r = await api("/auth/email/start", { email: "nada" });
    assert.strictEqual(r.status, 400);
});

test("código incorrecto falla, el correcto entra y no se puede reusar", async () => {
    const email = "prueba@example.com";
    assert.strictEqual((await api("/auth/email/start", { email })).data.ok, true);

    const again = await api("/auth/email/start", { email });
    assert.strictEqual(again.status, 429, "no deja pedir otro código antes de 60 s");

    const code = await codeFor(email);
    const wrong = code === "000000" ? "111111" : "000000";
    const bad = await api("/auth/email/verify", { email, code: wrong });
    assert.strictEqual(bad.status, 400);

    const good = await api("/auth/email/verify", { email, code });
    assert.strictEqual(good.data.ok, true);

    const me = await api("/api/me");
    assert.strictEqual(me.data.authenticated, true);
    assert.strictEqual(me.data.user.email, email);

    const reuse = await api("/auth/email/verify", { email, code });
    assert.strictEqual(reuse.status, 400, "un código usado no sirve otra vez");
});
