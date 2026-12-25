const test = require("node:test");
const assert = require("node:assert");
const { createAdminTools, redact } = require("../admin-tools");

const make = () => {
    const kv = new Map();
    const storage = { getKV: async k => kv.get(k), setKV: async (k, v) => kv.set(k, JSON.parse(JSON.stringify(v))) };
    return { tools: createAdminTools({ storage }), storage };
};

test("bloqueos, límites e interruptores se guardan y se recargan", async () => {
    const { tools, storage } = make();
    tools.setBlocked("A@x.com", true);
    tools.setLimit("b@x.com", 5);
    tools.setFlag("quiz", false);
    assert.strictEqual(tools.setFlag("otro", false), false);
    assert.strictEqual(tools.setLimit("b@x.com", -1), false);
    await tools.flush();
    const again = createAdminTools({ storage });
    await again.load();
    assert.strictEqual(again.isBlocked("a@x.com"), true);
    assert.strictEqual(again.limitFor("b@x.com"), 5);
    assert.strictEqual(again.flag("quiz"), false);
    assert.strictEqual(again.flag("search"), true);
});

test("el mantenimiento programado se entrega una sola vez", () => {
    const { tools } = make();
    assert.strictEqual(tools.setSchedule(500, {}, 1000), false);
    assert.strictEqual(tools.setSchedule(2000, { minutes: 5 }, 1000), true);
    assert.deepStrictEqual(tools.upcoming(1500), { at: 2000 });
    assert.strictEqual(tools.takeDue(1999), null);
    assert.strictEqual(tools.takeDue(2000).body.minutes, 5);
    assert.strictEqual(tools.takeDue(3000), null);
});

test("los errores no guardan claves y borrar la cuenta limpia sus datos", () => {
    const { tools } = make();
    assert.ok(!redact("fallo con gsk_abcdefgh12345 y Bearer xyz.123").includes("abcdefgh"));
    tools.logError("chat", "boom", { email: "a@x.com" });
    tools.addFeedback("a@x.com", "hola", "queja");
    tools.forget("a@x.com");
    assert.strictEqual(tools.snapshot().feedback.length, 0);
    assert.strictEqual(tools.snapshot().errors[0].email, "");
});
