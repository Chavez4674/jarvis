const test = require("node:test");
const assert = require("node:assert");
const session = require("express-session");
const { createStorage } = require("../db");
const { createReferrals, normalizeEmail } = require("../referrals");

async function setup() {
    const storage = createStorage({ session });
    const referrals = createReferrals({ storage, secret: "prueba", env: {} });
    await storage.upsertUser({ email: "ana@example.com" });
    const { code } = await referrals.status("ana@example.com");
    async function friend(email, used = true) {
        await storage.upsertUser({ email });
        if (used) {
            await storage.startWindow(email, 3600000);
            await storage.addWindowUsage(email, 300);
        }
        return referrals.claim(email, code);
    }
    return { storage, referrals, code, friend };
}

test("Gmail con puntos o + es la misma persona", () => {
    assert.strictEqual(normalizeEmail("A.n.a+1@googlemail.com"), "ana@gmail.com");
});

test("solo cuenta quien es nuevo, distinto y usa JARVIS, una sola vez", async () => {
    const { storage, referrals, code, friend } = await setup();
    assert.strictEqual(await friend("b@example.com", false), "pending");
    assert.strictEqual(await friend("b@example.com"), "ok");
    assert.strictEqual(await friend("b@example.com"), "used");
    assert.strictEqual(await friend("b+otra@example.com"), "used");
    assert.strictEqual(await referrals.claim("ana@example.com", code), "self");
    assert.strictEqual(await referrals.claim("nadie@example.com", code), "old");
    assert.strictEqual(await referrals.claim("b@example.com", "XXXXXXXX"), "invalid");
    assert.strictEqual((await referrals.status("ana@example.com")).points, 1);
    await storage.deleteAccount("b@example.com");
    assert.strictEqual(await friend("b@example.com"), "used");
});

test("5 puntos dan 7 días de Pro una sola vez aunque se toque dos veces", async () => {
    const { storage, referrals, friend } = await setup();
    assert.strictEqual((await referrals.redeem("ana@example.com")).result, "points");
    for (let i = 0; i < 5; i++) assert.strictEqual(await friend("amigo" + i + "@example.com"), "ok");
    const results = await Promise.all([referrals.redeem("ana@example.com"), referrals.redeem("ana@example.com")]);
    assert.strictEqual(results.filter(r => r.result === "ok").length, 1);
    const sub = await storage.getSubscription("ana@example.com");
    assert.strictEqual(sub.plan, "pro");
    assert.strictEqual(sub.active, true);
    assert.strictEqual((await referrals.status("ana@example.com")).points, 0);
});

test("no pisa un plan pagado", async () => {
    const { storage, referrals, friend } = await setup();
    for (let i = 0; i < 5; i++) await friend("p" + i + "@example.com");
    await storage.setSubscription("ana@example.com", { plan: "premium", status: "active", provider: "paddle" });
    assert.strictEqual((await referrals.redeem("ana@example.com")).result, "plan");
    assert.strictEqual((await storage.getSubscription("ana@example.com")).plan, "premium");
});
