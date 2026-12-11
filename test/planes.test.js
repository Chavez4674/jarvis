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
    assert.match(pro, new RegExp(PLANS.pro.dailySearches + " búsquedas"));
    assert.match(max, new RegExp(PLANS.premium.dailySearches + " búsquedas"));
    const byId = Object.fromEntries(publicPlans().map(p => [p.id, p]));
    assert.match(pro, new RegExp(byId.pro.usageMultiplier + "x más uso"));
    assert.match(max, new RegExp(byId.premium.usageMultiplier + "x más uso"));
    assert.ok(byId.premium.usageMultiplier > byId.pro.usageMultiplier);
});

test("modelos por plan: Pro tiene uno más y Ultra Max tiene todos", () => {
    const old = { ...process.env };
    process.env.AI_MODELS_PRO = "openai/gpt-oss-120b,qwen/qwen3.8-27b";
    process.env.AI_MODELS_PREMIUM = "llama-3.3-70b-versatile";
    try {
        const def = "openai/gpt-oss-20b";
        for (const m of [def, "openai/gpt-oss-120b", "qwen/qwen3.8-27b", "llama-3.3-70b-versatile"]) {
            assert.strictEqual(canUseModel("premium", m, def), true, "Ultra Max usa " + m);
        }
        assert.strictEqual(canUseModel("free", def, def), true);
        assert.strictEqual(canUseModel("free", "openai/gpt-oss-120b", def), false);
        assert.strictEqual(canUseModel("pro", "qwen/qwen3.8-27b", def), true);
        assert.strictEqual(canUseModel("pro", "llama-3.3-70b-versatile", def), false);
        assert.strictEqual(requiredPlanForModel("llama-3.3-70b-versatile", def), "premium");
    } finally {
        process.env = old;
    }
});
