// Límite de frecuencia en la base de datos, esfuerzo "Alto" solo de pago y
// descripciones propias de los modelos.
const test = require("node:test");
const assert = require("node:assert");
const { createStorage } = require("../db");
const { canUseEffort, clampEffort, modelDescriptions } = require("../plans");

function storage() {
    return createStorage({ databaseUrl: "", session: require("express-session") });
}

test("hitRateLimit cuenta dentro de la ventana y reinicia al vencer", async () => {
    const s = storage();
    const w = 60000;
    assert.strictEqual(await s.hitRateLimit("a", w, 1000), 1);
    assert.strictEqual(await s.hitRateLimit("a", w, 2000), 2);
    assert.strictEqual(await s.hitRateLimit("a", w, 3000), 3);
    assert.strictEqual(await s.hitRateLimit("b", w, 3000), 1);      // otra clave, otro contador
    assert.strictEqual(await s.hitRateLimit("a", w, 61001), 1);     // venció: empieza de nuevo
});

test("purgeRateLimits borra solo las ventanas vencidas", async () => {
    const s = storage();
    await s.hitRateLimit("viejo", 1000, 0);
    await s.hitRateLimit("nuevo", 1000, 10000);
    await s.purgeRateLimits(1000, 10500);
    assert.strictEqual(await s.hitRateLimit("viejo", 1000, 10600), 1);
    assert.strictEqual(await s.hitRateLimit("nuevo", 1000, 10600), 2);
});

test("esfuerzo Alto: gratis no; Pro, Ultra Max y admin sí", () => {
    delete process.env.HIGH_EFFORT_MIN_PLAN;
    assert.strictEqual(canUseEffort("free", "high"), false);
    assert.strictEqual(canUseEffort("pro", "high"), true);
    assert.strictEqual(canUseEffort("premium", "high"), true);
    assert.strictEqual(canUseEffort("admin", "high"), true);
    assert.strictEqual(canUseEffort("free", "medium"), true);
    assert.strictEqual(canUseEffort("free", "low"), true);
});

test("clampEffort baja Alto a Medio en plan gratis y respeta lo demás", () => {
    delete process.env.HIGH_EFFORT_MIN_PLAN;
    assert.strictEqual(clampEffort("free", "high"), "medium");
    assert.strictEqual(clampEffort("pro", "high"), "high");
    assert.strictEqual(clampEffort("free", "low"), "low");
    assert.strictEqual(clampEffort("free", undefined), undefined);
});

test("HIGH_EFFORT_MIN_PLAN ajusta el plan mínimo (y un valor raro vuelve a pro)", () => {
    process.env.HIGH_EFFORT_MIN_PLAN = "premium";
    assert.strictEqual(canUseEffort("pro", "high"), false);
    assert.strictEqual(canUseEffort("premium", "high"), true);
    process.env.HIGH_EFFORT_MIN_PLAN = "xyz";
    assert.strictEqual(canUseEffort("pro", "high"), true);
    assert.strictEqual(canUseEffort("free", "high"), false);
    delete process.env.HIGH_EFFORT_MIN_PLAN;
});

test("modelDescriptions: JSON válido, recorta y descarta lo que no sirve", () => {
    assert.deepStrictEqual(modelDescriptions({}), {});
    assert.deepStrictEqual(modelDescriptions({ MODEL_DESCRIPTIONS: "no es json" }), {});
    assert.deepStrictEqual(modelDescriptions({ MODEL_DESCRIPTIONS: "[1,2]" }), {});
    const out = modelDescriptions({
        MODEL_DESCRIPTIONS: JSON.stringify({ "m/uno": "  Rápido y barato ", "m/dos": 5, "m/tres": "" })
    });
    assert.deepStrictEqual(out, { "m/uno": "Rápido y barato" });
});
