// Pruebas de plans.js: límites de cada plan y qué plan rige para cada persona.

const test = require("node:test");
const assert = require("node:assert/strict");

const { createPlans } = require("../plans");

const DAY_MS = 24 * 60 * 60 * 1000;

test("planes: valores por defecto de Gratis, Pro, Ilimitado y Admin", () => {
    const { defs, globalDaily } = createPlans({});

    assert.deepEqual(
        [defs.free.rate, defs.free.daily, defs.free.search],
        [15, 150, 30]
    );
    assert.deepEqual(
        [defs.pro.rate, defs.pro.daily, defs.pro.search],
        [40, 600, 100]
    );
    assert.deepEqual(
        [defs.admin.rate, defs.admin.daily, defs.admin.search],
        [60, 1000, 200]
    );
    assert.equal(globalDaily, 2000);
});

test("planes: Ilimitado no tiene tope diario ni de búsquedas, pero sí límite por minuto", () => {
    const { defs } = createPlans({});

    assert.equal(defs.unlimited.daily, null);
    assert.equal(defs.unlimited.search, null);
    assert.ok(defs.unlimited.rate > 0);
});

test("planes: solo Gratis se frena por el tope global", () => {
    const { defs } = createPlans({});

    assert.equal(defs.free.globalCapped, true);
    assert.equal(defs.pro.globalCapped, false);
    assert.equal(defs.unlimited.globalCapped, false);
    assert.equal(defs.admin.globalCapped, false);
});

test("planes: las variables de entorno cambian los límites", () => {
    const { defs, globalDaily } = createPlans({
        DAILY_LIMIT_USER: "10",
        DAILY_LIMIT_PRO: "999",
        RATE_LIMIT_UNLIMITED: "500",
        DAILY_LIMIT_GLOBAL: "50"
    });

    assert.equal(defs.free.daily, 10);
    assert.equal(defs.pro.daily, 999);
    assert.equal(defs.unlimited.rate, 500);
    assert.equal(globalDaily, 50);
});

test("planes: valores inválidos en el entorno vuelven al valor por defecto", () => {
    const { defs } = createPlans({ DAILY_LIMIT_USER: "abc", DAILY_LIMIT_PRO: "-5" });

    assert.equal(defs.free.daily, 150);
    assert.equal(defs.pro.daily, 600);
});

test("plan vigente: sin nada guardado es Gratis", () => {
    const p = createPlans({});
    assert.equal(p.planIdFor({ email: "a@x.com", isAdmin: false, stored: null }), "free");
});

test("plan vigente: usa el plan guardado mientras no venza", () => {
    const p = createPlans({});
    const now = Date.now();

    assert.equal(
        p.planIdFor({ email: "a@x.com", stored: { plan: "pro", expiresAt: null }, now }),
        "pro"
    );
    assert.equal(
        p.planIdFor({ email: "a@x.com", stored: { plan: "unlimited", expiresAt: now + DAY_MS }, now }),
        "unlimited"
    );
});

test("plan vigente: un plan vencido vuelve a Gratis", () => {
    const p = createPlans({});
    const now = Date.now();

    assert.equal(
        p.planIdFor({ email: "a@x.com", stored: { plan: "pro", expiresAt: now - 1 }, now }),
        "free"
    );
});

test("plan vigente: un nombre de plan desconocido es Gratis", () => {
    const p = createPlans({});
    assert.equal(
        p.planIdFor({ email: "a@x.com", stored: { plan: "platino", expiresAt: null } }),
        "free"
    );
});

test("plan vigente: PRO_EMAILS y UNLIMITED_EMAILS mandan sobre lo guardado y sobre el vencimiento", () => {
    const p = createPlans({
        PRO_EMAILS: "Ana@X.com, otro@x.com",
        UNLIMITED_EMAILS: "vip@x.com"
    });
    const vencido = { plan: "free", expiresAt: Date.now() - DAY_MS };

    assert.equal(p.planIdFor({ email: "ana@x.com", stored: vencido }), "pro");
    assert.equal(p.planIdFor({ email: "ANA@x.com", stored: null }), "pro");
    assert.equal(p.planIdFor({ email: "vip@x.com", stored: null }), "unlimited");
});

test("plan vigente: si está en ambas listas gana Ilimitado", () => {
    const p = createPlans({ PRO_EMAILS: "a@x.com", UNLIMITED_EMAILS: "a@x.com" });
    assert.equal(p.planIdFor({ email: "a@x.com" }), "unlimited");
});

test("plan vigente: el admin siempre es admin, aunque tenga otro plan", () => {
    const p = createPlans({ UNLIMITED_EMAILS: "a@x.com" });
    assert.equal(
        p.planIdFor({ email: "a@x.com", isAdmin: true, stored: { plan: "pro", expiresAt: null } }),
        "admin"
    );
});

test("limitsFor: un id desconocido cae en Gratis", () => {
    const p = createPlans({});
    assert.equal(p.limitsFor("nope").id, "free");
    assert.equal(p.limitsFor("pro").id, "pro");
});
