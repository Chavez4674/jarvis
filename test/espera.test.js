const test = require("node:test");
const assert = require("node:assert");
const { createAdminTools } = require("../admin-tools");
const tools = () => createAdminTools({ storage: { setKV: async () => {}, getKV: async () => null } });

test("lista de espera: valida, no repite y se borra con la cuenta", () => {
    const t = tools();
    assert.strictEqual(t.joinWaitlist("no-es-correo"), false);
    assert.strictEqual(t.joinWaitlist("Ana@Example.com"), true);
    assert.strictEqual(t.joinWaitlist("ana@example.com"), true);
    assert.strictEqual(t.snapshot().waitlist.length, 1);
    t.forget("ana@example.com");
    assert.strictEqual(t.snapshot().waitlist.length, 0);
});

test("acerca de: guarda solo texto recortado", () => {
    const t = tools();
    t.setAbout({ founder: "  Ana  ", company: "x".repeat(300) });
    assert.strictEqual(t.about().founder, "Ana");
    assert.strictEqual(t.about().company.length, 100);
    assert.strictEqual(t.about().details, "");
});

test("acerca de: el fundador por defecto es Jason Chavez", () => {
    assert.strictEqual(tools().about().founder, "Jason Chavez");
    assert.strictEqual(tools().about().company, "DSW INU");
});
