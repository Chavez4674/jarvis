// Prueba la lógica de versiones del panel de artefactos (public/claude2.js).
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");

const src = fs.readFileSync(__dirname + "/../public/claude2.js", "utf8");
const code = src.split("// <versions>")[1].split("// </versions>")[0];
const artifactVersions = new Function(code + "\nreturn artifactVersions;")();

const mk = (kind, title, content) => ({ kind, title, content });

test("agrupa por clase y título, en el orden de la conversación", () => {
    const v1 = mk("html", "Contador", "<p>1</p>");
    const v2 = mk("html", "contador ", "<p>2</p>");
    const other = mk("html", "Otra página", "<p>x</p>");
    const entries = [
        { key: "m5:0", a: v2, order: 2, sub: 0 },
        { key: "m1:0", a: v1, order: 0, sub: 0 },
        { key: "m3:0", a: other, order: 1, sub: 0 },
        { key: "m9:0", a: mk("html", "Contador", "<p>viejo</p>"), order: -1, sub: 0 } // otro chat
    ];
    const out = artifactVersions(entries, v2);
    assert.deepStrictEqual(out.map(e => e.key), ["m1:0", "m5:0"]);
});

test("versiones idénticas cuentan una sola vez", () => {
    const a = mk("doc", "Informe", "texto");
    const out = artifactVersions([
        { key: "m1:card", a, order: 0, sub: 99 },
        { key: "m1:0", a: { ...a }, order: 0, sub: 0 }
    ], a);
    assert.strictEqual(out.length, 1);
});

test("clases distintas no se mezclan", () => {
    const html = mk("html", "Algo", "a");
    const code2 = mk("code", "Algo", "b");
    assert.strictEqual(artifactVersions([
        { key: "m1:0", a: html, order: 0, sub: 0 },
        { key: "m2:0", a: code2, order: 1, sub: 0 }
    ], html).length, 1);
});
