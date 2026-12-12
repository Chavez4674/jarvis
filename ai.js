// =====================================================
// MODELOS DE IA: lista, selección y ajustes por modelo
// Todo sale de la API que esté conectada (compatible con OpenAI).
// =====================================================

// Modelos de la API que NO sirven para chatear (audio, imagen, filtros...).
const NOT_CHAT = /whisper|tts|orpheus|guard|embed|rerank|moderation|transcri|speech|audio|realtime|dall-e|image|imagen|veo|sora|davinci|babbage/i;

const CACHE_MS = 5 * 60 * 1000;

function createModelCatalog({ client, defaultModel, allowed = [] }) {

    let cache = null;
    let cachedAt = 0;

    // Devuelve { models, fromApi }. Si la API no deja listar,
    // se usa AI_MODELS (si existe) o el modelo por defecto.
    async function list() {

        if (cache && Date.now() - cachedAt < CACHE_MS) {
            return cache;
        }

        try {
            const page = await client.models.list();

            let models = (page.data || [])
                .filter(m => m && typeof m.id === "string" && m.active !== false)
                .map(m => m.id.replace(/^models\//, ""))
                .filter(id => !NOT_CHAT.test(id));

            if (allowed.length) {
                models = models.filter(id => allowed.includes(id));
            }

            if (!models.length) {
                throw new Error("La API no devolvió modelos de chat.");
            }

            cache = { models: [...new Set(models)].sort(), fromApi: true };
            cachedAt = Date.now();
            return cache;

        } catch (error) {
            console.error("Modelos:", error.message || error);
            const fallback = allowed.length ? allowed : [defaultModel].filter(Boolean);
            return { models: fallback, fromApi: false };
        }
    }

    function pickDefault(models) {
        return models.includes(defaultModel) ? defaultModel : models[0];
    }

    // Solo se acepta un modelo que realmente esté en la lista.
    async function resolve(requested) {
        const { models } = await list();
        return models.includes(requested) ? requested : pickDefault(models);
    }

    return { list, resolve, pickDefault };
}

const EFFORTS = ["low", "medium", "high"];

// reasoning_effort solo existe en modelos de razonamiento.
function supportsEffort(model) {
    return /gpt-oss|^o\d|gpt-5/i.test(String(model || ""));
}

// Esfuerzo por defecto del servidor (.env); "low" gasta bastantes menos tokens.
function defaultEffort(env) {
    return EFFORTS.includes(env.AI_REASONING_EFFORT) ? env.AI_REASONING_EFFORT : "low";
}

// Parámetros según el modelo y el modo.
// options.effort (low|medium|high) lo elige el usuario en la app y manda sobre el .env.
function modelParams(model, mode, env, options = {}) {

    const params = {};
    const t = parseFloat(env.AI_TEMPERATURE);

    // En modo "original" se respetan los valores de fábrica del modelo.
    if (mode !== "original") {
        params.temperature = Number.isFinite(t) && t >= 0 && t <= 2 ? t : 0.6;
    }

    if (supportsEffort(model)) {
        params.reasoning_effort = EFFORTS.includes(options.effort)
            ? options.effort
            : defaultEffort(env);
    }

    // Tope de tokens de salida (incluye el razonamiento en esos modelos).
    if (options.maxTokens) {
        params.max_completion_tokens = options.maxTokens;
    }

    return params;
}

// Si el modelo rechaza un parámetro extra, reintenta sin ninguno.
async function createCompletion(client, base, extra, options) {
    try {
        return await client.chat.completions.create({ ...base, ...extra }, options);
    } catch (error) {
        if (error.status !== 400 || !Object.keys(extra).length) throw error;
        return client.chat.completions.create(base, options);
    }
}

// Algunos modelos escriben su razonamiento entre <think>...</think>
// al inicio. Se separa de la respuesta, aunque las etiquetas lleguen
// partidas. Si se pasa onThink, recibe el razonamiento a trozos (para
// mostrarlo en el desplegable "Pensando..." de la app).
function createThinkFilter(onThink) {

    let state = "start";   // start | thinking | answer
    let buf = "";
    const think = piece => { if (piece && onThink) onThink(piece); };

    return {
        push(piece) {

            if (state === "answer") return piece;

            buf += piece;

            if (state === "start") {
                const head = buf.trimStart();
                if ("<think>".startsWith(head)) return "";
                if (!head.startsWith("<think>")) {
                    state = "answer";
                    const out = buf;
                    buf = "";
                    return out;
                }
                state = "thinking";
                buf = head.slice(7);
            }

            const end = buf.indexOf("</think>");

            if (end === -1) {
                // Se guarda la cola por si llega "</thi" partido.
                const keep = 7;
                if (buf.length > keep) {
                    think(buf.slice(0, -keep));
                    buf = buf.slice(-keep);
                }
                return "";
            }

            think(buf.slice(0, end));
            state = "answer";
            const out = buf.slice(end + 8).trimStart();
            buf = "";
            return out;
        },

        // Lo que quedó retenido al terminar el stream.
        flush() {
            let out = "";
            if (state === "start") out = buf;
            else if (state === "thinking") think(buf);
            buf = "";
            return out;
        }
    };
}

function stripThinking(text) {
    const f = createThinkFilter();
    return f.push(text) + f.flush();
}

module.exports = {
    createModelCatalog,
    modelParams,
    supportsEffort,
    defaultEffort,
    createCompletion,
    createThinkFilter,
    stripThinking
};
