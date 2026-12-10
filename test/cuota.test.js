// Aviso de límite de mensajes: hora de reinicio y datos de cuota.
const test = require("node:test");
const assert = require("node:assert");
const { createStorage } = require("../db");
const { createBilling } = require("../billing");

function setup() {
    const storage = createStorage({ databaseUrl: "", session: require("express-session") });
    const billing = createBilling({ storage, env: {}, appUrl: "http://localhost" });
    return { storage, billing };
}

const ES_DAY = ms => new Intl.DateTimeFormat("en-CA", { timeZone: "America/El_Salvador" }).format(new Date(ms));

test("el reinicio cae justo en la próxima medianoche de El Salvador", () => {
    const { storage } = setup();
    // 14 de marzo de 2026, 15:30 en El Salvador (UTC-6) = 21:30 UTC.
    const now = Date.UTC(2026, 2, 14, 21, 30, 15, 250);
    const reset = storage.nextResetAt(now);
    assert.strictEqual(new Date(reset).toISOString(), "2026-03-15T06:00:00.000Z");
    assert.strictEqual(ES_DAY(reset - 1), "2026-03-14");   // un instante antes sigue siendo hoy
    assert.strictEqual(ES_DAY(reset), "2026-03-15");        // y ahí cambia el día de cuota
});

test("siempre queda entre 0 y 24 horas por delante", () => {
    const { storage } = setup();
    for (const now of [Date.now(), Date.UTC(2026, 0, 1, 6, 0, 0), Date.UTC(2026, 5, 30, 5, 59, 59, 999)]) {
        const reset = storage.nextResetAt(now);
        assert.ok(reset > now && reset - now <= 24 * 3600 * 1000, String(now));
    }
});

test("la cuota incluye plan y hora de reinicio", async () => {
    const { billing } = setup();
    const q = await billing.messageQuota({ email: "a@b.com", role: "user" });
    assert.strictEqual(q.plan, "free");
    assert.ok(q.resetAt > Date.now());
    assert.strictEqual(q.left, q.max);
});

test("al agotar los mensajes el límite avisa y la cuota queda en 0", async () => {
    const { billing, storage } = setup();
    const user = { email: "a@b.com", role: "user" };
    const { max } = await billing.messageQuota(user);
    for (let i = 0; i < max; i++) assert.strictEqual(await billing.consumeMessage(user), null);
    assert.match(await billing.consumeMessage(user), /límite/i);
    const q = await billing.messageQuota(user);
    assert.strictEqual(q.left, 0);
    assert.strictEqual(q.resetAt, storage.nextResetAt(Date.now()));
});
