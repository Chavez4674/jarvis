const test = require("node:test");
const assert = require("node:assert");
const { buildInfo, normalizeInfo, buildLaunch, launchEnded } = require("../maintenance");

const NOW = 1_000_000_000;

test("calcula la hora de regreso y limpia los detalles", () => {
    const info = buildInfo({ minutes: 30, message: "  Hola\n ", details: ["a", "", "b"] }, null, false, NOW);
    assert.strictEqual(info.startedAt, NOW);
    assert.strictEqual(info.until, NOW + 30 * 60000);
    assert.strictEqual(info.message, "Hola");
    assert.deepStrictEqual(info.details, ["a", "b"]);
});

test("sin motivo usa el primero de la lista", () => {
    const info = buildInfo({}, null, false, NOW);
    assert.match(info.message, /actualizando/);
    assert.ok(info.details.length);
});

test("al editar conserva el inicio y lo que no se envía", () => {
    const first = buildInfo({ minutes: 30, details: ["a"] }, null, false, NOW);
    const next = buildInfo({ message: "nuevo" }, first, true, NOW + 60000);
    assert.strictEqual(next.startedAt, NOW);
    assert.strictEqual(next.until, first.until);
    assert.deepStrictEqual(next.details, ["a"]);
});

test("rechaza tiempos inválidos y limita los detalles", () => {
    assert.strictEqual(buildInfo({ minutes: -1 }, null, false, NOW), null);
    assert.strictEqual(buildInfo({ minutes: 999999 }, null, false, NOW), null);
    assert.strictEqual(normalizeInfo({ details: Array(20).fill("x") }).details.length, 8);
});

test("la pantalla de activación exige una hora futura y termina sola", () => {
    assert.strictEqual(buildLaunch(NOW - 1, "", NOW), null);
    const info = buildLaunch(NOW + 5000, "hola", NOW);
    assert.strictEqual(info.launch, true);
    assert.strictEqual(launchEnded(info, NOW + 4000), false);
    assert.strictEqual(launchEnded(info, NOW + 5000), true);
    assert.strictEqual(launchEnded(buildInfo({ minutes: 1 }, null, false, NOW), NOW + 999999), false);
});
