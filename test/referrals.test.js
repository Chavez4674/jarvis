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
        await storage.markEmailVerified(email);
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
    assert.strictEqual(await referrals.claim("nadie@example.com", code), "noaccount");
    assert.strictEqual(await referrals.claim("b@example.com", "XXXXXXXX"), "invalid");
    assert.strictEqual((await referrals.status("ana@example.com")).points, 1);
    await storage.deleteAccount("b@example.com");
    assert.strictEqual(await friend("b@example.com"), "used");
});

async function invite(friend, n, tag) {
    for (let i = 0; i < n; i++) assert.strictEqual(await friend(tag + i + "@example.com"), "ok");
}

test("los puntos se gastan a elección y dos toques cobran una sola vez", async () => {
    const { storage, referrals, friend } = await setup();
    await invite(friend, 7, "a");
    assert.strictEqual(await storage.getSubscription("ana@example.com"), null);
    assert.strictEqual((await referrals.redeem("ana@example.com", "nada")).result, "item");
    assert.strictEqual((await referrals.redeem("ana@example.com", "pro30")).result, "points");
    const two = await Promise.all([referrals.redeem("ana@example.com", "pro3"), referrals.redeem("ana@example.com", "pro3")]);
    assert.strictEqual(two.filter(r => r.result === "ok").length, 1);
    assert.strictEqual((await storage.getSubscription("ana@example.com")).plan, "pro");
    assert.strictEqual((await referrals.status("ana@example.com")).points, 2);
});

test("la recarga restablece el uso y no se cobra sin haber gastado", async () => {
    const { storage, referrals, friend } = await setup();
    await invite(friend, 3, "b");
    assert.strictEqual((await referrals.redeem("ana@example.com", "mensajes")).result, "full");
    await storage.startWindow("ana@example.com", 3600000);
    await storage.addWindowUsage("ana@example.com", 500, 3600000);
    assert.strictEqual((await referrals.redeem("ana@example.com", "mensajes")).result, "ok");
    assert.strictEqual(await storage.getWindow("ana@example.com"), null);
    await storage.consumeSearchWindow("ana@example.com", 8, 3600000);
    assert.strictEqual((await referrals.redeem("ana@example.com", "busquedas")).result, "ok");
    assert.strictEqual((await referrals.status("ana@example.com")).points, 0);
});

test("no pisa un plan pagado ni mezcla Pro con Ultra", async () => {
    const { storage, referrals, friend } = await setup();
    await invite(friend, 20, "c");
    await storage.setSubscription("ana@example.com", { plan: "premium", status: "active", provider: "paddle" });
    assert.strictEqual((await referrals.redeem("ana@example.com", "pro7")).result, "plan");
    await storage.setSubscription("ana@example.com", { plan: "pro", status: "active", provider: "manual", currentPeriodEnd: Date.now() + 86400000 });
    assert.strictEqual((await referrals.redeem("ana@example.com", "ultra3")).result, "plan");
    assert.strictEqual((await referrals.status("ana@example.com")).points, 20);
});

test("sin cuenta creada y correo verificado no se dan puntos", async () => {
    const { storage, referrals, code } = await setup();
    assert.strictEqual(await referrals.claim("nadie@example.com", code), "noaccount");
    await storage.upsertUser({ email: "sinverificar@example.com" });
    await storage.startWindow("sinverificar@example.com", 3600000);
    await storage.addWindowUsage("sinverificar@example.com", 100, 3600000);
    assert.strictEqual(await referrals.claim("sinverificar@example.com", code), "noaccount");
    assert.strictEqual((await referrals.status("ana@example.com")).points, 0);
});
