const test = require("node:test");
const assert = require("node:assert");
const { normalizeEmail, ageFrom, parseProfile } = require("../auth-email");

test("normalizeEmail limpia y rechaza correos malos", () => {
    assert.strictEqual(normalizeEmail("  Ana@Correo.COM "), "ana@correo.com");
    assert.strictEqual(normalizeEmail("sin-arroba"), "");
    assert.strictEqual(normalizeEmail("a@b"), "");
    assert.strictEqual(normalizeEmail("a b@c.com"), "");
    assert.strictEqual(normalizeEmail(null), "");
});

test("ageFrom calcula la edad con cumpleaños pendiente", () => {
    const now = new Date(2026, 11, 10); // 10 dic 2026
    assert.strictEqual(ageFrom("2000-12-10", now), 26);
    assert.strictEqual(ageFrom("2000-12-11", now), 25);
});

test("parseProfile valida nombre, fecha, edad mínima y ocupación", () => {
    const ok = parseProfile({ name: " Ana ", birthDate: "2000-05-05", occupation: "Estudiante" }, 13);
    assert.strictEqual(ok.profile.name, "Ana");
    assert.strictEqual(ok.profile.about, null);
    assert.ok(parseProfile({ birthDate: "2000-05-05", occupation: "x" }, 13).error);
    assert.ok(parseProfile({ name: "A", birthDate: "2000-02-31", occupation: "x" }, 13).error);
    assert.ok(parseProfile({ name: "A", birthDate: "2000-05-05" }, 13).error);
    const young = parseProfile({ name: "A", birthDate: new Date().getFullYear() - 5 + "-01-01", occupation: "x" }, 13);
    assert.strictEqual(young.tooYoung, true);
});
