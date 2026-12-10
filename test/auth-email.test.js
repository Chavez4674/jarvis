const test = require("node:test");
const assert = require("node:assert");
const { normalizeEmail, ageFrom, parseProfile } = require("../auth-email");

test("normalizeEmail limpia y rechaza correos malos", () => {
    assert.strictEqual(normalizeEmail("  Ana@Correo.COM "), "ana@correo.com");
    assert.strictEqual(normalizeEmail("sin-arroba"), "");
    assert.strictEqual(normalizeEmail("a@b"), "");
    assert.strictEqual(normalizeEmail("a b@c.com"), "");
    assert.strictEqual(normalizeEmail(null), "");
});

test("ageFrom calcula la edad con cumpleaños pendiente", () => {
    const now = new Date(2026, 11, 10); // 10 dic 2026
    assert.strictEqual(ageFrom("2000-12-10", now), 26);
    assert.strictEqual(ageFrom("2000-12-11", now), 25);
});

test("parseProfile valida nombre, fecha, edad mínima y ocupación", () => {
    const ok = parseProfile({ name: " Ana ", birthDate: "2000-05-05", occupation: "Estudiante" }, 13);
    assert.strictEqual(ok.profile.name, "Ana");
    assert.strictEqual(ok.profile.about, null);
    assert.ok(parseProfile({ birthDate: "2000-05-05", occupation: "x" }, 13).error);
    assert.ok(parseProfile({ name: "A", birthDate: "2000-02-31", occupation: "x" }, 13).error);
    assert.ok(parseProfile({ name: "A", birthDate: "2000-05-05" }, 13).error);
    const young = parseProfile({ name: "A", birthDate: new Date().getFullYear() - 5 + "-01-01", occupation: "x" }, 13);
    assert.strictEqual(young.tooYoung, true);
});

// ---- Enlace de un toque en el correo del código ----
const { codeEmail } = require("../mailer");
const { createEmailAuth } = require("../auth-email");

test("el correo del código incluye el botón de un toque solo si hay enlace", () => {
    const withLink = codeEmail("123456", 10, "https://j.app/?e=a%40b.com&c=123456");
    assert.match(withLink.html, /href="https:\/\/j\.app\/\?e=a%40b\.com&amp;c=123456"/);
    assert.match(withLink.text, /https:\/\/j\.app\/\?e=a%40b\.com&c=123456/);
    const without = codeEmail("123456", 10);
    assert.doesNotMatch(without.html, /Entrar a JARVIS/);
    assert.match(without.html, /123456/);
});

test("/auth/email/start manda el código y el enlace con el mismo código", async () => {
    let sent = null;
    const auth = createEmailAuth({
        storage: { getEmailCode: async () => null, saveEmailCode: async () => {}, deleteEmailCode: async () => {} },
        env: { SESSION_SECRET: "s", APP_URL: "https://j.app/" },
        mailer: { available: true, sendLoginCode: async (to, code, min, link) => { sent = { to, code, link }; } },
        roleForEmail: () => "user",
        isAllowed: () => true
    });
    const routes = {};
    auth.registerRoutes({ post: (p, h) => { routes[p] = h; }, get() {}, put() {} }, { ensureAuth: () => {} });
    const res = { code: 200, status(c) { this.code = c; return this; }, json(b) { this.body = b; } };
    await routes["/auth/email/start"]({ body: { email: "Ana@B.com" }, ip: "1.1.1.1" }, res);
    assert.strictEqual(res.body.ok, true);
    assert.strictEqual(sent.to, "ana@b.com");
    assert.match(sent.code, /^\d{6}$/);
    assert.strictEqual(sent.link, "https://j.app/?e=ana%40b.com&c=" + sent.code);
});

test("sin APP_URL no se manda enlace (solo el código)", async () => {
    let link = "x";
    const auth = createEmailAuth({
        storage: { getEmailCode: async () => null, saveEmailCode: async () => {}, deleteEmailCode: async () => {} },
        env: { SESSION_SECRET: "s" },
        mailer: { available: true, sendLoginCode: async (a, b, c, l) => { link = l; } },
        roleForEmail: () => "user", isAllowed: () => true
    });
    const routes = {};
    auth.registerRoutes({ post: (p, h) => { routes[p] = h; }, get() {}, put() {} }, { ensureAuth: () => {} });
    await routes["/auth/email/start"]({ body: { email: "a@b.com" }, ip: "2.2.2.2" }, { status() { return this; }, json() {} });
    assert.strictEqual(link, "");
});
