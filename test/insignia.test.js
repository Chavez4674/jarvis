const test = require("node:test");
const assert = require("node:assert");
const { createAdminTools } = require("../admin-tools");
const { createBadges, FOUNDER_UNTIL } = require("../badge");

function setup(createdAt) {
    const tools = createAdminTools({ storage: { setKV: async () => {}, getKV: async () => null } });
    const sent = [];
    const mailer = { sendBadge: async (to, url) => sent.push({ to, url }) };
    const storage = { getUserCreatedAt: async () => createdAt };
    const badges = createBadges({ tools, mailer, storage, secret: "s", url: "https://x" });
    return { tools, sent, badges };
}

test("el fundador recibe un solo correo y la insignia sale al reclamarla", async () => {
    const s = setup(FOUNDER_UNTIL - 1000);
    assert.deepStrictEqual(await s.badges.status("A@x.com"), { founder: false, founderPending: true });
    await s.badges.status("a@x.com");
    assert.strictEqual(s.sent.length, 1);
    s.tools.claimBadge("a@x.com");
    assert.deepStrictEqual(await s.badges.status("a@x.com"), { founder: true, founderPending: false });
});

test("las cuentas nuevas desde febrero no la reciben", async () => {
    const s = setup(FOUNDER_UNTIL + 1000);
    assert.deepStrictEqual(await s.badges.status("b@x.com"), { founder: false, founderPending: false });
    assert.strictEqual(s.sent.length, 0);
});

test("el enlace solo vale para su correo", () => {
    const s = setup(0);
    const token = new URL(s.badges.claimUrl("a@x.com")).searchParams.get("t");
    assert.strictEqual(s.badges.valid("a@x.com", token), true);
    assert.strictEqual(s.badges.valid("b@x.com", token), false);
    assert.strictEqual(s.badges.valid("a@x.com", "mal"), false);
});

test("calificación: un voto por cuenta, de 1 a 5, y promedio global", () => {
    const { tools } = setup(0);
    assert.strictEqual(tools.rating().average, null);
    assert.strictEqual(tools.rate("a@x.com", 6), false);
    assert.strictEqual(tools.rate("a@x.com", 2.5), false);
    tools.rate("a@x.com", 2);
    tools.rate("a@x.com", 5);
    tools.rate("b@x.com", 4);
    assert.deepStrictEqual(tools.rating("a@x.com"), { average: 4.5, count: 2, mine: 5 });
    tools.forget("a@x.com");
    assert.strictEqual(tools.rating().count, 1);
});
