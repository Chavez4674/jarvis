const test = require("node:test");
const assert = require("node:assert");
const { createModeration, parseGuard } = require("../moderation");

const quiet = { error() {} };

function guardClient(reply) {
    return { chat: { completions: { create: async () => ({ choices: [{ message: { content: reply } }] }) } } };
}
function openaiClient(categories, flagged = true) {
    return { moderations: { create: async () => ({ results: [{ flagged, categories }] }) } };
}

test("apagada por defecto: no llama a nada y deja pasar", async () => {
    let calls = 0;
    const client = { chat: { completions: { create: async () => { calls++; } } } };
    const m = createModeration({ client, env: {}, log: quiet });
    const r = await m.check("hola");
    assert.strictEqual(m.enabled, false);
    assert.strictEqual(r.block, false);
    assert.strictEqual(calls, 0);
});

test("parseGuard entiende safe y unsafe con categorías", () => {
    assert.deepStrictEqual(parseGuard("safe"), { unsafe: false, categories: [] });
    assert.deepStrictEqual(parseGuard("unsafe\nS1,s10"), { unsafe: true, categories: ["S1", "S10"] });
});

test("guard: bloquea solo categorías graves (S4, S9)", async () => {
    const env = { MODERATION: "guard" };
    const grave = await createModeration({ client: guardClient("unsafe\nS4"), env, log: quiet }).check("x");
    assert.strictEqual(grave.block, true);
    const leve = await createModeration({ client: guardClient("unsafe\nS10"), env, log: quiet }).check("x");
    assert.strictEqual(leve.flagged, true);
    assert.strictEqual(leve.block, false);
});

test("autolesión NUNCA se bloquea: se marca para responder con cuidado", async () => {
    const m = createModeration({ client: guardClient("unsafe\nS11"), env: { MODERATION: "guard" }, log: quiet });
    const r = await m.check("x");
    assert.strictEqual(r.selfHarm, true);
    assert.strictEqual(r.block, false);

    const o = createModeration({
        client: openaiClient({ "self-harm/intent": true }),
        env: { MODERATION: "openai" }, log: quiet
    });
    const r2 = await o.check("x");
    assert.strictEqual(r2.selfHarm, true);
    assert.strictEqual(r2.block, false);
});

test("openai: sexual/minors bloquea", async () => {
    const m = createModeration({
        client: openaiClient({ "sexual/minors": true, violence: false }),
        env: { MODERATION: "openai" }, log: quiet
    });
    assert.strictEqual((await m.check("x")).block, true);
});

test("MODERATION_BLOCK permite cambiar qué se bloquea", async () => {
    const m = createModeration({
        client: guardClient("unsafe\nS10"),
        env: { MODERATION: "guard", MODERATION_BLOCK: "S10" }, log: quiet
    });
    assert.strictEqual((await m.check("x")).block, true);
});

test("si la moderación falla, el chat sigue (falla abierta)", async () => {
    const client = { chat: { completions: { create: async () => { throw new Error("caído"); } } } };
    const m = createModeration({ client, env: { MODERATION: "guard" }, log: quiet });
    const r = await m.check("hola");
    assert.strictEqual(r.block, false);
    assert.strictEqual(r.selfHarm, false);
});
