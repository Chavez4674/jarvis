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

test("el reinicio de búsquedas sigue siendo a medianoche de El Salvador", () => {
    const { storage } = setup();
    const now = Date.UTC(2026, 2, 14, 21, 30, 15, 250);
    assert.strictEqual(new Date(storage.nextResetAt(now)).toISOString(), "2026-03-15T06:00:00.000Z");
});
