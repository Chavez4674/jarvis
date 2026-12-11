// Nombres, beneficios y modelos por plan.
const test = require("node:test");
const assert = require("node:assert");
const { PLANS, PAID_PLAN_IDS, publicPlans, requiredPlanForModel, canUseModel } = require("../plans");

test("los ids no cambian (los usan los cobros) pero los nombres sí", () => {
    assert.deepStrictEqual(PAID_PLAN_IDS, ["pro", "premium"]);
    assert.strictEqual(PLANS.pro.name, "Jarvis Pro");
    assert.strictEqual(PLANS.premium.name, "Jarvis Ultra Max");
    assert.strictEqual(PLANS.free.name, "Gratis");
});

test("los beneficios usan los números reales de cada plan", () => {
    const pro = PLANS.pro.features.join(" | ");
    const max = PLANS.premium.features.join(" | ");
    const free = PLANS.free.features.join(" | ");
    assert.match(free, new RegExp(PLANS.free.windowSearches + " búsquedas web cada 5 horas"));
    assert.match(pro, new RegExp(PLANS.pro.windowSearches + " búsquedas web cada 5 horas"));
    const byId = Object.fromEntries(publicPlans().map(p => [p.id, p]));
    assert.match(pro, new RegExp(byId.pro.usageMultiplier + "x más uso"));
    assert.ok(byId.pro.usageMultiplier > byId.free.usageMultiplier);
    assert.ok(PLANS.pro.windowSearches > PLANS.free.windowSearches);
});

test("Ultra Max es ilimitado (uso y búsquedas) y se publica sin números", () => {
    assert.strictEqual(PLANS.premium.unlimited, true);
    assert.strictEqual(PLANS.premium.usageBudget, Infinity);
    assert.strictEqual(PLANS.premium.windowSearches, Infinity);
    const max = publicPlans().find(p => p.id === "premium");
    assert.strictEqual(max.unlimited, true);
    assert.strictEqual(max.usageMultiplier, null);
    assert.strictEqual(max.windowSearches, null);
    assert.match(PLANS.premium.features.join(" | "), /ilimitad/i);
    // Debe sobrevivir a JSON (Infinity se volvería null sin avisar).
    assert.doesNotThrow(() => JSON.stringify(publicPlans()));
});

test("ningún plan hereda los beneficios de otro", () => {
    for (const id of ["free", "pro", "premium"]) {
        const txt = PLANS[id].features.join(" | ");
        assert.doesNotMatch(txt, /todo lo (del|de)\b/i, id + " no debe decir 'todo lo de ...'");
    }
    const sets = ["free", "pro", "premium"].map(id => new Set(PLANS[id].features));
    for (let i = 0; i < sets.length; i++) {
        for (let j = i + 1; j < sets.length; j++) {
            for (const f of sets[i]) assert.ok(!sets[j].has(f), "beneficio repetido: " + f);
        }
    }
});

test("modelos por plan: Pro tiene uno más que Gratis y Ultra Max tiene todos", () => {
    const old = { ...process.env };
    process.env.AI_MODELS_PRO = "openai/gpt-oss-120b";
    process.env.AI_MODELS_PREMIUM = "qwen/qwen3.8-27b";
    try {
        const def = "openai/gpt-oss-20b";
        for (const m of [def, "openai/gpt-oss-120b", "qwen/qwen3.8-27b"]) {
            assert.strictEqual(canUseModel("premium", m, def), true, "Ultra Max usa " + m);
        }
        assert.strictEqual(canUseModel("free", def, def), true);
        assert.strictEqual(canUseModel("free", "openai/gpt-oss-120b", def), false);
        assert.strictEqual(canUseModel("pro", "openai/gpt-oss-120b", def), true);
        assert.strictEqual(canUseModel("pro", "qwen/qwen3.8-27b", def), false);
        assert.strictEqual(requiredPlanForModel("qwen/qwen3.8-27b", def), "premium");
    } finally {
        process.env = old;
    }
});
