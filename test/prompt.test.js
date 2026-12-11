const test = require("node:test");
const assert = require("node:assert");
const { createPrompts, PERSONALITIES } = require("../prompt");

const P = createPrompts({ creatorInfo: "Creador de prueba." });

test("el prompt de texto trae las reglas de carácter y formato", () => {
    const t = P.buildSystemPrompt({ personality: "jarvis" }, { inputMode: "text" });
    assert.match(t, /Ajusta el largo a la pregunta/);
    assert.match(t, /no des la razón solo por agradar|no le des la razón solo por agradar/);
    assert.match(t, /Nunca inventes datos/);
    assert.match(t, /Creador de prueba\./);
});

test("el prompt cubre temas sensibles", () => {
    const t = P.buildSystemPrompt({}, { inputMode: "text" });
    assert.match(t, /911/);
    assert.match(t, /no escribas mensajes de despedida/);
    assert.match(t, /dosis de medicinas para niños/);
    assert.match(t, /trastorno alimentario/);
    assert.match(t, /desde los 13 años/);
});

test("por voz no se usan símbolos y por texto sí hay formato", () => {
    assert.match(P.buildSystemPrompt({}, { inputMode: "voice" }), /FORMATO PARA VOZ/);
    assert.match(P.buildSystemPrompt({}, { inputMode: "text" }), /FORMATO \(la respuesta se muestra en pantalla\)/);
});

test("una personalidad desconocida cae en JARVIS y las instrucciones del usuario se incluyen", () => {
    const t = P.buildSystemPrompt({ personality: "no-existe", custom: "háblame de tú" }, { inputMode: "text" });
    assert.ok(t.includes(PERSONALITIES.jarvis));
    assert.match(t, /háblame de tú/);
});

test("la sección de archivos solo se manda cuando hace falta", () => {
    assert.doesNotMatch(P.buildSystemPrompt({}, { inputMode: "text" }), /\nARCHIVOS\n/);
    assert.match(P.buildSystemPrompt({}, { inputMode: "text", wantsFile: true }), /\nARCHIVOS\n/);
});

test("detectIntent separa archivos y herramientas", () => {
    assert.deepStrictEqual(P.detectIntent("hazme un documento de Word"), { wantsFile: true, wantsPage: false, wantsTools: false });
    assert.strictEqual(P.detectIntent("créame una página web para mi panadería").wantsPage, true);
    // pedidos de páginas sin la palabra "página" o "web" también reciben la guía de diseño
    assert.strictEqual(P.detectIntent("hazme un portafolio").wantsPage, true);
    assert.strictEqual(P.detectIntent("crea una tienda en línea de ropa").wantsPage, true);
    assert.strictEqual(P.detectIntent("necesito un panel solar").wantsPage, false);
    assert.strictEqual(P.detectIntent("calcula 12*8").wantsTools, true);
    assert.deepStrictEqual(P.detectIntent("hola, ¿cómo estás?"), { wantsFile: false, wantsPage: false, wantsTools: false });
});

test("el prompt no crece sin control (ahorro de tokens)", () => {
    const t = P.buildSystemPrompt({}, { inputMode: "text", hasTools: true, canSearch: true, wantsFile: true });
    assert.ok(t.length < 9000, "el prompt mide " + t.length + " caracteres");
});

test("las páginas web reciben la guía de diseño e imágenes de IA", () => {
    const t = P.buildSystemPrompt({}, { inputMode: "text", wantsFile: true, wantsPage: true });
    assert.match(t, /DISEÑO DE PÁGINAS WEB/);
    assert.match(t, /src=\"ai:/);
    assert.match(t, /--bg:/);
    assert.match(t, /PROHIBIDO/);
    assert.ok(!t.includes("\\n*,*::before"), "la base de CSS debe traer saltos de línea reales");
    assert.ok(t.length < 15000, "el prompt de páginas mide " + t.length + " caracteres");
    assert.doesNotMatch(P.buildSystemPrompt({}, { inputMode: "text", wantsFile: true }), /DISEÑO DE PÁGINAS WEB/);
});

test("con imágenes activadas la IA sabe crearlas con [[imagen: ...]]", () => {
    assert.match(P.buildSystemPrompt({}, { inputMode: "text", canImage: true }), /\[\[imagen:/);
    assert.doesNotMatch(P.buildSystemPrompt({}, { inputMode: "text" }), /\[\[imagen:/);
});
