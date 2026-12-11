// =====================================================
// CLIENTE DE ANTHROPIC (Claude) - API de Mensajes
//
// Habla directo con https://api.anthropic.com/v1/messages usando fetch
// (sin dependencias nuevas). Expone la misma forma que ya usa el servidor
// (client.chat.completions.create y client.models.list), así que el resto
// del código (herramientas, streaming, fotos, resumen, títulos) no cambia.
// =====================================================

const DEFAULT_BASE_URL = "https://api.anthropic.com";
const API_VERSION = "2023-06-01";

// La API de Anthropic exige max_tokens; este es el valor si nadie lo pide.
const DEFAULT_MAX_TOKENS = 4096;

// Estado HTTP equivalente de los errores que llegan dentro de un stream.
const ERROR_STATUS = {
    invalid_request_error: 400,
    authentication_error: 401,
    permission_error: 403,
    not_found_error: 404,
    request_too_large: 413,
    rate_limit_error: 429,
    api_error: 500,
    overloaded_error: 529
};


// ---------- Errores ----------

class AnthropicError extends Error {
    constructor(message, status, type) {
        super(message);
        this.name = "AnthropicError";
        this.status = status;
        this.type = type;
    }
}

async function errorFromResponse(res) {
    let text = "";
    try { text = await res.text(); } catch (e) { /* sin cuerpo */ }

    let message = text || res.statusText || "Error de la API de Anthropic";
    let type;

    try {
        const json = JSON.parse(text);
        if (json && json.error) {
            message = json.error.message || message;
            type = json.error.type;
        }
    } catch (e) { /* no era JSON */ }

    return new AnthropicError(message, res.status, type);
}


// ---------- Petición: formato OpenAI -> formato Anthropic ----------

function textOf(content) {
    if (typeof content === "string") return content;
    if (Array.isArray(content)) {
        return content
            .filter(p => p && p.type === "text" && typeof p.text === "string")
            .map(p => p.text)
            .join("\n");
    }
    return "";
}

function parseDataUrl(url) {
    const m = /^data:([^;,]+);base64,([\s\S]+)$/.exec(String(url || ""));
    return m ? { media_type: m[1], data: m[2] } : null;
}

function safeJson(raw) {
    try {
        const value = JSON.parse(raw || "{}");
        return value && typeof value === "object" ? value : {};
    } catch (e) {
        return {};
    }
}

// Contenido de un mensaje de usuario (texto o texto + fotos).
// Anthropic recomienda poner las fotos antes del texto.
function userBlocks(content) {

    if (typeof content === "string") {
        return content.trim() ? [{ type: "text", text: content }] : [];
    }

    if (!Array.isArray(content)) return [];

    const images = [];
    const texts = [];

    for (const part of content) {
        if (!part) continue;

        if (part.type === "text") {
            if (typeof part.text === "string" && part.text.trim()) {
                texts.push({ type: "text", text: part.text });
            }
        } else if (part.type === "image_url") {
            const url = typeof part.image_url === "string" ? part.image_url : part.image_url && part.image_url.url;
            const data = parseDataUrl(url);
            if (data) {
                images.push({ type: "image", source: { type: "base64", ...data } });
            } else if (/^https:\/\//i.test(String(url || ""))) {
                images.push({ type: "image", source: { type: "url", url } });
            }
        }
    }

    return [...images, ...texts];
}

function toAnthropicRequest(body) {

    const system = [];
    const messages = [];

    // Anthropic no admite dos mensajes seguidos del mismo rol: se juntan.
    const push = (role, blocks) => {
        const last = messages[messages.length - 1];
        if (last && last.role === role) last.content.push(...blocks);
        else messages.push({ role, content: [...blocks] });
    };

    for (const m of body.messages || []) {

        if (!m) continue;

        if (m.role === "system") {
            const t = textOf(m.content);
            if (t.trim()) system.push(t);

        } else if (m.role === "user") {
            const blocks = userBlocks(m.content);
            if (blocks.length) push("user", blocks);

        } else if (m.role === "assistant") {
            const blocks = [];
            const t = textOf(m.content);
            if (t.trim()) blocks.push({ type: "text", text: t });
            for (const call of m.tool_calls || []) {
                blocks.push({
                    type: "tool_use",
                    id: call.id,
                    name: call.function && call.function.name,
                    input: safeJson(call.function && call.function.arguments)
                });
            }
            if (blocks.length) push("assistant", blocks);

        } else if (m.role === "tool") {
            push("user", [{
                type: "tool_result",
                tool_use_id: m.tool_call_id,
                content: String(m.content == null ? "" : m.content) || "(sin resultado)"
            }]);
        }
    }

    // La conversación debe empezar con un mensaje del usuario.
    while (messages.length && messages[0].role !== "user") messages.shift();

    const request = {
        model: body.model,
        max_tokens: body.max_completion_tokens || body.max_tokens || DEFAULT_MAX_TOKENS,
        messages
    };

    if (system.length) request.system = system.join("\n\n");

    // Anthropic acepta temperature de 0 a 1 (la app permite hasta 2).
    if (typeof body.temperature === "number" && Number.isFinite(body.temperature)) {
        request.temperature = Math.min(1, Math.max(0, body.temperature));
    }

    if (Array.isArray(body.tools) && body.tools.length) {
        request.tools = body.tools.map(t => ({
            name: t.function.name,
            description: t.function.description || "",
            input_schema: t.function.parameters || { type: "object", properties: {} }
        }));
    }

    if (body.stream) request.stream = true;

    return request;
}


// ---------- Respuesta: formato Anthropic -> formato OpenAI ----------

function finishReason(stop) {
    if (stop === "max_tokens") return "length";
    if (stop === "tool_use") return "tool_calls";
    return "stop";
}

function usageOf(u) {
    u = u || {};
    const input = (u.input_tokens || 0) +
        (u.cache_creation_input_tokens || 0) +
        (u.cache_read_input_tokens || 0);
    const output = u.output_tokens || 0;
    return { prompt_tokens: input, completion_tokens: output, total_tokens: input + output };
}

function fromAnthropicMessage(json) {

    let content = "";
    const toolCalls = [];

    for (const block of json.content || []) {
        if (block.type === "text") {
            content += block.text || "";
        } else if (block.type === "tool_use") {
            toolCalls.push({
                id: block.id,
                type: "function",
                function: { name: block.name, arguments: JSON.stringify(block.input || {}) }
            });
        }
    }

    const message = { role: "assistant", content };
    if (toolCalls.length) message.tool_calls = toolCalls;

    return {
        id: json.id,
        model: json.model,
        choices: [{ index: 0, message, finish_reason: finishReason(json.stop_reason) }],
        usage: usageOf(json.usage)
    };
}


// ---------- Streaming (Server-Sent Events) ----------

async function* sseData(body) {

    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    try {
        for (;;) {
            const { value, done } = await reader.read();
            if (done) break;

            buffer += decoder.decode(value, { stream: true });

            let end;
            while ((end = buffer.search(/\r?\n\r?\n/)) !== -1) {
                const raw = buffer.slice(0, end);
                buffer = buffer.slice(end).replace(/^\r?\n\r?\n/, "");

                const data = raw
                    .split(/\r?\n/)
                    .filter(line => line.startsWith("data:"))
                    .map(line => line.slice(5).trim())
                    .join("\n");

                if (data) yield data;
            }
        }
    } finally {
        reader.cancel().catch(() => {});
    }
}

// Convierte los eventos de Anthropic en trozos con la forma
// { choices: [{ delta, finish_reason }], usage }.
async function* streamToChunks(res) {

    const toolIndex = new Map();   // índice del bloque -> índice de la llamada
    let tools = 0;
    let inputUsage = {};

    const chunk = (delta, finish, usage) => ({
        choices: [{ index: 0, delta, finish_reason: finish || null }],
        ...(usage ? { usage } : {})
    });

    for await (const data of sseData(res.body)) {

        let event;
        try { event = JSON.parse(data); } catch (e) { continue; }

        if (event.type === "message_start") {
            inputUsage = (event.message && event.message.usage) || {};

        } else if (event.type === "content_block_start") {
            const block = event.content_block || {};
            if (block.type === "tool_use") {
                const index = tools++;
                toolIndex.set(event.index, index);
                yield chunk({
                    tool_calls: [{
                        index,
                        id: block.id,
                        type: "function",
                        function: { name: block.name, arguments: "" }
                    }]
                });
            }

        } else if (event.type === "content_block_delta") {
            const d = event.delta || {};
            if (d.type === "text_delta") {
                yield chunk({ content: d.text || "" });
            } else if (d.type === "input_json_delta") {
                yield chunk({
                    tool_calls: [{
                        index: toolIndex.get(event.index) ?? 0,
                        function: { arguments: d.partial_json || "" }
                    }]
                });
            } else if (d.type === "thinking_delta") {
                yield chunk({ reasoning: d.thinking || "" });
            }

        } else if (event.type === "message_delta") {
            const usage = usageOf({ ...inputUsage, ...(event.usage || {}) });
            yield chunk({}, finishReason(event.delta && event.delta.stop_reason), usage);

        } else if (event.type === "error") {
            const err = event.error || {};
            throw new AnthropicError(
                err.message || "Error de la API de Anthropic",
                ERROR_STATUS[err.type] || 500,
                err.type
            );
        }
    }
}


// ---------- Cliente ----------

function createAnthropicClient({ apiKey, baseURL, fetch: fetchFn } = {}) {

    const base = String(baseURL || DEFAULT_BASE_URL).replace(/\/+$/, "");
    const doFetch = fetchFn || globalThis.fetch;

    async function call(path, init) {
        const res = await doFetch(base + path, {
            ...init,
            headers: {
                "x-api-key": apiKey,
                "anthropic-version": API_VERSION,
                "content-type": "application/json",
                ...(init.headers || {})
            }
        });
        if (!res.ok) throw await errorFromResponse(res);
        return res;
    }

    async function create(body, options) {

        const signal = options && options.signal;
        const request = toAnthropicRequest(body);

        const send = () => call("/v1/messages", {
            method: "POST",
            body: JSON.stringify(request),
            signal
        });

        let res;

        try {
            res = await send();
        } catch (error) {
            // Algunos modelos no aceptan "temperature": se reintenta sin ella.
            if (error.status === 400 && "temperature" in request && /temperature/i.test(error.message)) {
                delete request.temperature;
                res = await send();
            } else {
                throw error;
            }
        }

        if (request.stream) return streamToChunks(res);

        return fromAnthropicMessage(await res.json());
    }

    async function list() {
        const res = await call("/v1/models?limit=1000", { method: "GET" });
        const json = await res.json();
        return {
            data: (json.data || []).map(m => ({ id: m.id, display_name: m.display_name }))
        };
    }

    return {
        chat: { completions: { create } },
        models: { list }
    };
}

module.exports = {
    createAnthropicClient,
    toAnthropicRequest,
    fromAnthropicMessage,
    streamToChunks,
    AnthropicError,
    DEFAULT_BASE_URL
};
