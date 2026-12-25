const test = require("node:test");
const assert = require("node:assert");
const { buildHistory, lastWasPage } = require("../history");
const { wrapUntrusted, shrinkUntrusted } = require("../untrusted");
const { createPrompts } = require("../prompt");

const P = createPrompts({ creatorInfo: "x" });
const limits = { maxMessage: 8000, maxMessages: 6, maxChars: 12000, maxCode: 40000 };

test("la última página viaja completa y se puede editar", () => {
    const page = "```html\n<html>" + "x".repeat(30000) + "</html>\n```";
    const out = buildHistory([
        { role: "user", content: "hazme una página" },
        { role: "assistant", content: page },
        { role: "user", content: "cambia el color a azul" }
    ], limits);
    assert.strictEqual(out.length, 3);
    assert.strictEqual(out[1].content, page);
    assert.strictEqual(lastWasPage(out), true);
    assert.strictEqual(P.detectIntent("cambia el color a azul", true).wantsPage, true);
    assert.strictEqual(P.detectIntent("gracias", true).wantsPage, false);
});

test("los documentos grandes se recortan sin romper las marcas", () => {
    const block = wrapUntrusted({ label: "documento", text: "a".repeat(1000), boundary: "abc" });
    const out = shrinkUntrusted(block, 0.5);
    assert.ok(out.length < block.length - 400);
    assert.ok(out.includes("FIN_DATOS_EXTERNOS id=abc>>>"));
});

test("las preguntas con tildes activan las herramientas", () => {
    for (const t of ["quién ganó el partido", "dame lo último de la NASA", "cómo está el bitcoin", "busca en internet las becas"]) {
        assert.strictEqual(P.detectIntent(t).wantsTools, true, t);
    }
});

test("preguntar por una app no es pedir una página", () => {
    assert.strictEqual(P.detectIntent("¿qué app me recomiendas?").wantsPage, false);
    assert.strictEqual(P.detectIntent("hazme una app de notas").wantsPage, true);
});

test("el modo Original conserva las reglas de crisis", () => {
    assert.match(P.buildOriginalPrompt({}, "m"), /crisis/);
});
