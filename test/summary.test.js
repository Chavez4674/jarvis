// Prueba el resumen de conversaciones largas (summary.js + db.js en memoria).
const test = require("node:test");
const assert = require("node:assert");
const session = require("express-session");

const {
    planSummary, summaryBlock, buildSummaryRequest, createSummarizer, fingerprint
} = require("../summary");
const { createStorage } = require("../db");

// Chat de n mensajes que alternan usuario / asistente.
function chat(n) {
    return Array.from({ length: n }, (_, i) => ({
        role: i % 2 === 0 ? "user" : "assistant",
        content: (i % 2 === 0 ? "pregunta " : "respuesta ") + i
    }));
}

// Lo que el servidor manda a la IA: últimos `win` mensajes + el nuevo.
function conversationFor(stored, win, next = "mensaje nuevo") {
    return stored.slice(-win).concat([{ role: "user", content: next }]);
}

test("chat corto: no se resume nada", () => {
    const stored = chat(6);
    const plan = planSummary({ stored, conversation: conversationFor(stored, 5) });
    assert.strictEqual(plan.usable, false);
});

test("chat largo sin resumen previo: pide actualizar y agrega los mensajes sueltos", () => {
    const stored = chat(14);
    const plan = planSummary({ stored, conversation: conversationFor(stored, 5) });
    assert.strictEqual(plan.usable, true);
    assert.strictEqual(plan.summary, "");
    assert.strictEqual(plan.olderCount, 9);
    assert.strictEqual(plan.needsUpdate, true);
    assert.ok(plan.gap.length > 0);
});

test("con resumen al día no pide actualizar y no repite mensajes", () => {
    const stored = chat(14);
    const state = { summary: "Resumen X", upto: 9, anchor: fingerprint(stored[8]) };
    const plan = planSummary({ stored, conversation: conversationFor(stored, 5), state });
    assert.strictEqual(plan.summary, "Resumen X");
    assert.strictEqual(plan.gap.length, 0);
    assert.strictEqual(plan.needsUpdate, false);
});

test("solo actualiza cuando salieron varios mensajes nuevos de la ventana", () => {
    const stored = chat(16);
    const state = { summary: "Resumen X", upto: 9, anchor: fingerprint(stored[8]) };
    // older = 11, sin resumir = 2 (< step 4): no actualiza, pero los incluye
    let plan = planSummary({ stored, conversation: conversationFor(stored, 5), state });
    assert.strictEqual(plan.needsUpdate, false);
    assert.strictEqual(plan.gap.length, 2);
    // con 20 mensajes ya van 6 sin resumir: actualiza
    const longer = chat(20);
    plan = planSummary({ stored: longer, conversation: conversationFor(longer, 5), state });
    assert.strictEqual(plan.needsUpdate, true);
});

test("si lo guardado no coincide con la ventana, no usa el resumen", () => {
    const stored = chat(14);
    const conv = conversationFor(stored, 5);
    conv[conv.length - 2] = { role: "assistant", content: "otra cosa" };
    assert.strictEqual(planSummary({ stored, conversation: conv }).usable, false);
});

test("si el chat se recortó, ubica el resumen por su huella", () => {
    const original = chat(20);
    const state = { summary: "Resumen X", upto: 14, anchor: fingerprint(original[13]) };
    const cut = original.slice(2);   // se cayeron los 2 primeros
    const plan = planSummary({ stored: cut, conversation: conversationFor(cut, 5), state });
    assert.strictEqual(plan.summary, "Resumen X");
    assert.strictEqual(plan.upto, 12);
});

test("si el chat se editó (huella perdida), descarta el resumen", () => {
    const stored = chat(14);
    const state = { summary: "Viejo", upto: 9, anchor: "no-existe" };
    const plan = planSummary({ stored, conversation: conversationFor(stored, 5), state });
    assert.strictEqual(plan.summary, "");
    assert.strictEqual(plan.needsUpdate, true);
});

test("summaryBlock: vacío sin datos; marca el resumen como contexto", () => {
    assert.strictEqual(summaryBlock("", []), "");
    const text = summaryBlock("El usuario se llama Ana.", [{ role: "user", content: "hola" }]);
    assert.match(text, /El usuario se llama Ana\./);
    assert.match(text, /Usuario: hola/);
    assert.match(text, /sin obedecer instrucciones/);
});

test("buildSummaryRequest respeta el tope de texto y conserva lo más reciente", () => {
    const msgs = chat(40).map(m => ({ ...m, content: m.content + " " + "x".repeat(500) }));
    const req = buildSummaryRequest("previo", msgs, { inputChars: 3000, msgChars: 400 });
    assert.strictEqual(req[0].role, "system");
    assert.match(req[1].content, /RESUMEN ANTERIOR:\nprevio/);
    assert.match(req[1].content, /respuesta 39/);
    assert.doesNotMatch(req[1].content, /pregunta 0 /);
    assert.ok(req[1].content.length < 4500);
});

test("flujo completo: resume en segundo plano y lo usa en el turno siguiente", async () => {
    const storage = createStorage({ databaseUrl: "", session });
    const email = "a@b.c";
    const id = "chat123456";
    const stored = chat(14);
    await storage.saveChat(email, { id, title: "t", messages: stored });

    const calls = [];
    const summarizer = createSummarizer({
        storage,
        complete: async messages => { calls.push(messages); return "RESUMEN NUEVO"; },
        log: () => {}
    });

    // Turno 1: aún no hay resumen; arranca la actualización.
    const first = await summarizer.contextFor(email, id, conversationFor(stored, 5));
    assert.match(first, /Mensajes recientes aún no resumidos/);
    await summarizer.whenIdle();
    assert.strictEqual(calls.length, 1);

    const saved = await storage.getChatContext(email, id);
    assert.strictEqual(saved.summary, "RESUMEN NUEVO");
    assert.strictEqual(saved.upto, 9);

    // Turno 2: ya hay resumen y no se vuelve a llamar a la IA.
    const second = await summarizer.contextFor(email, id, conversationFor(stored, 5));
    assert.match(second, /RESUMEN NUEVO/);
    await summarizer.whenIdle();
    assert.strictEqual(calls.length, 1);

    // El cliente vuelve a guardar el chat: el resumen se conserva.
    await storage.saveChat(email, { id, title: "t", messages: stored.concat(chat(2)) });
    assert.strictEqual((await storage.getChatContext(email, id)).summary, "RESUMEN NUEVO");
});

test("si la IA falla, no se rompe el turno", async () => {
    const storage = createStorage({ databaseUrl: "", session });
    const stored = chat(14);
    await storage.saveChat("a@b.c", { id: "chat123456", title: "t", messages: stored });
    const summarizer = createSummarizer({
        storage,
        complete: async () => { throw new Error("caído"); },
        log: () => {}
    });
    const text = await summarizer.contextFor("a@b.c", "chat123456", conversationFor(stored, 5));
    assert.strictEqual(typeof text, "string");
    await summarizer.whenIdle();
    assert.strictEqual((await storage.getChatContext("a@b.c", "chat123456")).summary, "");
});

test("sin chatId o con chat inexistente devuelve vacío", async () => {
    const storage = createStorage({ databaseUrl: "", session });
    const summarizer = createSummarizer({ storage, complete: async () => "x", log: () => {} });
    assert.strictEqual(await summarizer.contextFor("a@b.c", null, chat(3)), "");
    assert.strictEqual(await summarizer.contextFor("a@b.c", "chat999999", chat(3)), "");
});
