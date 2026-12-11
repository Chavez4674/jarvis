// Uso por consumo con ventana de 5 horas: porcentaje, costo por tamaño y reinicio.
const test = require("node:test");
const assert = require("node:assert");
const { createStorage } = require("../db");
const { createBilling } = require("../billing");
const { PLANS, WINDOW_MS, usageCost, USAGE_WEIGHTS } = require("../plans");

function setup() {
    const storage = createStorage({ databaseUrl: "", session: require("express-session") });
    const billing = createBilling({ storage, env: {}, appUrl: "http://localhost" });
    return { storage, billing };
}

const user = { email: "a@b.com", role: "user" };

test("un mensaje largo gasta más que uno corto, y la salida pesa más que la entrada", () => {
    const corto = usageCost({ inputTokens: 200, outputTokens: 100 });
    const largo = usageCost({ inputTokens: 12000, outputTokens: 2500 });
    assert.ok(largo > corto * 10);
    assert.ok(usageCost({ outputTokens: 1000 }) > usageCost({ inputTokens: 1000 }));
});

test("fotos, herramientas y modelos potentes gastan más; nada es gratis", () => {
    const base = { inputTokens: 1000, outputTokens: 500 };
    assert.ok(usageCost({ ...base, images: 1 }) > usageCost(base));
    assert.ok(usageCost({ ...base, toolCalls: 2 }) > usageCost(base));
    assert.ok(usageCost({ ...base, modelTier: "premium" }) > usageCost({ ...base, modelTier: "pro" }));
    assert.ok(usageCost({ ...base, modelTier: "pro" }) > usageCost(base));
    assert.strictEqual(usageCost({}), USAGE_WEIGHTS.minimum);
});

test("la cuota solo expone porcentaje y hora de reinicio (no mensajes restantes)", async () => {
    const { billing } = setup();
    const q = await billing.messageQuota(user);
    assert.strictEqual(q.plan, "free");
    assert.strictEqual(q.percent, 0);
    assert.strictEqual(q.limited, false);
    assert.strictEqual(q.resetAt, null);          // la ventana aún no empieza
    assert.strictEqual(q.windowHours, 5);
    assert.ok(!("left" in q) && !("max" in q));
});

test("la ventana de 5 h empieza con el primer mensaje y el porcentaje sube según el consumo", async () => {
    const { billing } = setup();
    const before = Date.now();
    assert.strictEqual(await billing.consumeMessage(user), null);
    const q0 = await billing.messageQuota(user);
    assert.ok(q0.resetAt >= before + WINDOW_MS && q0.resetAt <= Date.now() + WINDOW_MS);

    const q1 = await billing.recordUsage(user, { inputTokens: 1000, outputTokens: 500 });
    const q2 = await billing.recordUsage(user, { inputTokens: 20000, outputTokens: 4000 });
    assert.ok(q1.percent > 0 && q2.percent > q1.percent);
    assert.strictEqual(q2.resetAt, q0.resetAt);  // la ventana no se mueve
});

test("al gastar el 100 % se bloquea y avisa; al pasar 5 h se restablece", async () => {
    const { billing, storage } = setup();
    assert.strictEqual(await billing.consumeMessage(user), null);
    const q = await billing.recordUsage(user, { inputTokens: PLANS.free.usageBudget });
    assert.strictEqual(q.percent, 100);
    assert.strictEqual(q.limited, true);
    assert.match(await billing.consumeMessage(user), /límite/i);

    // Simula que la ventana empezó hace más de 5 horas.
    const w = await storage.getWindow(user.email);
    const later = w.start + WINDOW_MS + 1000;
    const fresh = await storage.startWindow(user.email, WINDOW_MS, later);
    assert.strictEqual(fresh.used, 0);
    assert.strictEqual(fresh.start, later);
});

test("una ventana vencida se ve como 0 % sin hora de reinicio", async () => {
    const { billing, storage } = setup();
    const old = Date.now() - WINDOW_MS - 60000;
    await storage.addWindowUsage(user.email, 50000, WINDOW_MS, old);
    const q = await billing.messageQuota(user);
    assert.strictEqual(q.percent, 0);
    assert.strictEqual(q.resetAt, null);
    assert.strictEqual(await billing.consumeMessage(user), null);
});

test("las búsquedas se limitan por ventana de 5 h y se reinician a las 5 h, no a medianoche", async () => {
    const { billing, storage } = setup();
    const max = PLANS.free.windowSearches;
    const t0 = Date.now();
    for (let i = 0; i < max; i++) assert.strictEqual(await billing.consumeSearch(user), true);
    assert.strictEqual(await billing.consumeSearch(user), false);   // agotadas

    // La ventana de búsquedas arrancó con la primera y dura WINDOW_MS.
    const w = await storage.getSearchWindow(user.email);
    assert.ok(w.start >= t0 && w.start <= Date.now());
    assert.strictEqual(w.used, max);

    // Pasadas 5 h se abre una ventana nueva y vuelve a dejar buscar.
    const later = w.start + WINDOW_MS + 1000;
    const r = await storage.consumeSearchWindow(user.email, max, WINDOW_MS, later);
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.used, 1);
    assert.strictEqual(r.start, later);
});

test("la ventana de búsquedas es independiente de la de consumo", async () => {
    const { billing, storage } = setup();
    await billing.consumeMessage(user);
    await billing.consumeSearch(user);
    const a = await storage.getWindow(user.email);
    const b = await storage.getSearchWindow(user.email);
    assert.ok(a && b);
    assert.strictEqual(a.used, 0);   // buscar no gasta el presupuesto de consumo
    assert.strictEqual(b.used, 1);
});

test("Ultra Max: nunca se bloquea por uso ni por búsquedas", async () => {
    const { billing, storage } = setup();
    const email = "max@b.com";
    await storage.setSubscription(email, {
        plan: "premium", provider: "paddle", providerSubId: "s1", status: "active",
        currentPeriodEnd: Date.now() + 86400000
    });
    const u = { email, role: "user" };
    const { plan } = await billing.resolvePlan(u);
    assert.strictEqual(plan.id, "premium");

    for (let i = 0; i < 500; i++) assert.strictEqual(await billing.consumeSearch(u), true);
    assert.strictEqual(await billing.consumeMessage(u), null);
    const q = await billing.recordUsage(u, { inputTokens: 5000000, outputTokens: 5000000 });
    assert.strictEqual(q.limited, false);
    assert.strictEqual(q.percent, 0);
    assert.strictEqual(q.unlimited, true);
    assert.strictEqual(await billing.consumeMessage(u), null);
});
