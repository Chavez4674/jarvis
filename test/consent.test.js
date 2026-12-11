// Registro de aceptación de Términos y Privacidad.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { createStorage } = require("../db");
const { LEGAL_VERSION } = require("../legal");

function setup() {
    return createStorage({ databaseUrl: "", session: require("express-session") });
}

test("la primera aceptación se guarda y repetirla no crea otra", async () => {
    const storage = setup();
    assert.strictEqual(await storage.recordConsent("a@b.com", LEGAL_VERSION, new Date()), true);
    assert.strictEqual(await storage.recordConsent("a@b.com", LEGAL_VERSION, new Date()), false);
    const list = await storage.listConsents("a@b.com");
    assert.strictEqual(list.length, 1);
    assert.strictEqual(list[0].version, LEGAL_VERSION);
    assert.ok(list[0].acceptedAt > 0);
});

test("cada correo y cada versión se registran por separado", async () => {
    const storage = setup();
    await storage.recordConsent("a@b.com", "2026-12", null);
    await storage.recordConsent("a@b.com", "2027-06", null);
    await storage.recordConsent("c@d.com", "2026-12", null);
    assert.strictEqual((await storage.listConsents("a@b.com")).length, 2);
    assert.strictEqual((await storage.listConsents("c@d.com")).length, 1);
    assert.strictEqual((await storage.listConsents("nadie@x.com")).length, 0);
});

test("borrar la cuenta conserva el registro de aceptación", async () => {
    const storage = setup();
    await storage.recordConsent("a@b.com", LEGAL_VERSION, null);
    await storage.deleteAccount("a@b.com");
    assert.strictEqual((await storage.listConsents("a@b.com")).length, 1);
});

test("la versión de public/consent.js coincide con legal.js", () => {
    const src = fs.readFileSync(path.join(__dirname, "..", "public", "consent.js"), "utf8");
    const m = src.match(/var LEGAL_VERSION = "([^"]+)"/);
    assert.ok(m, "no se encontró LEGAL_VERSION en consent.js");
    assert.strictEqual(m[1], LEGAL_VERSION);
});
