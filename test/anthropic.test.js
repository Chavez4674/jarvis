// Pruebas del cliente de Anthropic. No llaman a ninguna API: usan un fetch falso.
const test = require("node:test");
const assert = require("node:assert");

const {
    createAnthropicClient,
    toAnthropicRequest,
    fromAnthropicMessage
} = require("../anthropic");

function sseResponse(events) {
    const text = events.map(e => "event: " + e.type + "\ndata: " + JSON.stringify(e) + "\n\n").join("");
    // Se parte en trozos raros para probar que el lector junta bien los eventos.
    const bytes = new TextEncoder().encode(text);
    const stream = new ReadableStream({
        start(controller) {
            for (let i = 0; i < bytes.length; i += 37) controller.enqueue(bytes.slice(i, i + 37));
            controller.close();
        }
    });
    return new Response(stream, { status: 200, headers: { "content-type": "text/event-stream" } });
}

test("separa el system, junta mensajes seguidos y empieza con el usuario", () => {
    const req = toAnthropicRequest({
        model: "claude-haiku-5-5",
        max_completion_tokens: 900,
        temperature: 1.7,
        messages: [
            { role: "system", content: "Eres JARVIS." },
            { role: "assistant", content: "Hola, soy yo." },
            { role: "user", content: "uno" },
            { role: "user", content: "dos" },
            { role: "assistant", content: "ok" }
        ]
    });

    assert.strictEqual(req.system, "Eres JARVIS.");
    assert.strictEqual(req.max_tokens, 900);
    assert.strictEqual(req.temperature, 1);          // tope de Anthropic
    assert.strictEqual(req.messages[0].role, "user");
    assert.deepStrictEqual(req.messages[0].content.map(b => b.text), ["uno", "dos"]);
    assert.strictEqual(req.messages.length, 2);
});

test("max_tokens tiene valor por defecto (Anthropic lo exige)", () => {
    const req = toAnthropicRequest({ model: "m", messages: [{ role: "user", content: "hola" }] });
    assert.ok(req.max_tokens > 0);
});

test("fotos: base64 va antes del texto", () => {
    const req = toAnthropicRequest({
        model: "m",
        messages: [{
            role: "user",
            content: [
                { type: "text", text: "¿qué ves?" },
                { type: "image_url", image_url: { url: "data:image/png;base64,AAAA" } }
            ]
        }]
    });

    const [img, txt] = req.messages[0].content;
    assert.deepStrictEqual(img, { type: "image", source: { type: "base64", media_type: "image/png", data: "AAAA" } });
    assert.strictEqual(txt.text, "¿qué ves?");
});

test("herramientas y resultados de herramientas", () => {
    const req = toAnthropicRequest({
        model: "m",
        tools: [{
            type: "function",
            function: { name: "calculator", description: "calcula", parameters: { type: "object", properties: { expression: { type: "string" } } } }
        }],
        messages: [
            { role: "user", content: "2+2" },
            { role: "assistant", content: null, tool_calls: [{ id: "toolu_1", type: "function", function: { name: "calculator", arguments: "{\"expression\":\"2+2\"}" } }] },
            { role: "tool", tool_call_id: "toolu_1", content: "{\"result\":4}" }
        ]
    });

    assert.strictEqual(req.tools[0].name, "calculator");
    assert.deepStrictEqual(req.tools[0].input_schema.properties, { expression: { type: "string" } });

    assert.deepStrictEqual(req.messages[1].content[0], {
        type: "tool_use", id: "toolu_1", name: "calculator", input: { expression: "2+2" }
    });
    assert.strictEqual(req.messages[2].role, "user");
    assert.deepStrictEqual(req.messages[2].content[0], {
        type: "tool_result", tool_use_id: "toolu_1", content: "{\"result\":4}"
    });
});

test("convierte la respuesta con texto y llamadas a herramientas", () => {
    const out = fromAnthropicMessage({
        id: "msg_1",
        model: "claude-haiku-5-5",
        stop_reason: "tool_use",
        content: [
            { type: "text", text: "Calculo..." },
            { type: "tool_use", id: "toolu_9", name: "calculator", input: { expression: "1+1" } }
        ],
        usage: { input_tokens: 10, output_tokens: 5 }
    });

    const choice = out.choices[0];
    assert.strictEqual(choice.message.content, "Calculo...");
    assert.strictEqual(choice.finish_reason, "tool_calls");
    assert.strictEqual(choice.message.tool_calls[0].function.arguments, "{\"expression\":\"1+1\"}");
    assert.deepStrictEqual(out.usage, { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 });
});

test("max_tokens se reporta como finish_reason length", () => {
    const out = fromAnthropicMessage({ stop_reason: "max_tokens", content: [{ type: "text", text: "..." }] });
    assert.strictEqual(out.choices[0].finish_reason, "length");
});

test("chat sin streaming manda los encabezados de Anthropic", async () => {
    let seen;
    const client = createAnthropicClient({
        apiKey: "sk-ant-prueba",
        fetch: async (url, init) => {
            seen = { url, init };
            return new Response(JSON.stringify({
                stop_reason: "end_turn",
                content: [{ type: "text", text: "Hola" }],
                usage: { input_tokens: 3, output_tokens: 1 }
            }), { status: 200 });
        }
    });

    const r = await client.chat.completions.create({
        model: "claude-haiku-5-5",
        messages: [{ role: "user", content: "hola" }]
    });

    assert.strictEqual(seen.url, "https://api.anthropic.com/v1/messages");
    assert.strictEqual(seen.init.headers["x-api-key"], "sk-ant-prueba");
    assert.ok(seen.init.headers["anthropic-version"]);
    assert.strictEqual(r.choices[0].message.content, "Hola");
});

test("streaming: texto y herramientas llegan como trozos tipo OpenAI", async () => {
    const client = createAnthropicClient({
        apiKey: "k",
        fetch: async () => sseResponse([
            { type: "message_start", message: { usage: { input_tokens: 12, output_tokens: 1 } } },
            { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
            { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Hola " } },
            { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "mundo" } },
            { type: "content_block_stop", index: 0 },
            { type: "content_block_start", index: 1, content_block: { type: "tool_use", id: "toolu_2", name: "weather", input: {} } },
            { type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: "{\"place\":" } },
            { type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: "\"Lima\"}" } },
            { type: "content_block_stop", index: 1 },
            { type: "message_delta", delta: { stop_reason: "tool_use" }, usage: { output_tokens: 20 } },
            { type: "message_stop" }
        ])
    });

    const stream = await client.chat.completions.create({
        model: "m", stream: true, messages: [{ role: "user", content: "clima" }]
    });

    let content = "";
    const calls = [];
    let finish = null;
    let usage = null;

    for await (const chunk of stream) {
        const choice = chunk.choices[0];
        content += choice.delta.content || "";
        for (const part of choice.delta.tool_calls || []) {
            const call = calls[part.index] ||= { id: "", function: { name: "", arguments: "" } };
            if (part.id) call.id = part.id;
            if (part.function && part.function.name) call.function.name = part.function.name;
            call.function.arguments += (part.function && part.function.arguments) || "";
        }
        if (choice.finish_reason) finish = choice.finish_reason;
        if (chunk.usage) usage = chunk.usage;
    }

    assert.strictEqual(content, "Hola mundo");
    assert.strictEqual(calls[0].id, "toolu_2");
    assert.strictEqual(calls[0].function.name, "weather");
    assert.deepStrictEqual(JSON.parse(calls[0].function.arguments), { place: "Lima" });
    assert.strictEqual(finish, "tool_calls");
    assert.deepStrictEqual(usage, { prompt_tokens: 12, completion_tokens: 20, total_tokens: 32 });
});

test("errores HTTP conservan el estado para que el servidor los explique", async () => {
    const client = createAnthropicClient({
        apiKey: "mala",
        fetch: async () => new Response(
            JSON.stringify({ type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } }),
            { status: 401 })
    });

    await assert.rejects(
        client.chat.completions.create({ model: "m", messages: [{ role: "user", content: "hola" }] }),
        e => e.status === 401 && /invalid x-api-key/.test(e.message)
    );
});

test("si el modelo rechaza temperature, reintenta sin ella", async () => {
    const bodies = [];
    const client = createAnthropicClient({
        apiKey: "k",
        fetch: async (url, init) => {
            bodies.push(JSON.parse(init.body));
            if (bodies.length === 1) {
                return new Response(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: "temperature is not supported for this model" } }), { status: 400 });
            }
            return new Response(JSON.stringify({ stop_reason: "end_turn", content: [{ type: "text", text: "ok" }], usage: {} }), { status: 200 });
        }
    });

    const r = await client.chat.completions.create({
        model: "m", temperature: 0.6, max_completion_tokens: 14000,
        messages: [{ role: "user", content: "hola" }]
    });

    assert.strictEqual(bodies.length, 2);
    assert.ok("temperature" in bodies[0]);
    assert.ok(!("temperature" in bodies[1]));
    assert.strictEqual(bodies[1].max_tokens, 14000);   // no pierde el tope de salida
    assert.strictEqual(r.choices[0].message.content, "ok");
});

test("models.list devuelve los ids", async () => {
    const client = createAnthropicClient({
        apiKey: "k",
        fetch: async url => {
            assert.match(url, /\/v1\/models/);
            return new Response(JSON.stringify({ data: [{ id: "claude-haiku-5-5", display_name: "Claude Haiku 5.5" }] }), { status: 200 });
        }
    });

    const page = await client.models.list();
    assert.deepStrictEqual(page.data.map(m => m.id), ["claude-haiku-5-5"]);
});
