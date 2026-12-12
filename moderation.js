// =====================================================
// MODERACIÓN DE LOS MENSAJES DEL USUARIO
//
// Apagada por defecto. Se activa con MODERATION=guard o MODERATION=openai.
//   guard  -> un modelo Llama Guard por el chat (Groq: meta-llama/llama-guard-4-12b)
//   openai -> el endpoint /moderations (gratis en OpenAI)
//
// Principios:
//  - Solo se BLOQUEA lo más grave (por defecto: explotación sexual infantil
//    y armas de destrucción masiva). Lo demás se deja pasar al modelo, que
//    ya tiene reglas propias en prompt.js.
//  - Autolesión NUNCA se bloquea: se marca para que JARVIS responda con
//    cuidado y con recursos (un bloqueo dejaría a la persona sin ayuda).
//  - Si la moderación falla o tarda, el chat sigue (falla abierta) y se
//    registra el error. Una caída del filtro no debe tumbar la app.
// =====================================================

const SAFE = Object.freeze({ checked: false, flagged: false, block: false, selfHarm: false, categories: [] });

const BLOCK_MESSAGE = "No puedo ayudar con esa solicitud.";

const CRISIS_NOTE =
    "\n\nSEÑAL DE SEGURIDAD: el último mensaje del usuario podría indicar riesgo " +
    "de autolesión o suicidio. Responde con calidez y seriedad, pregúntale con " +
    "cuidado cómo está, anímalo a buscar ya a una persona de confianza y, si el " +
    "riesgo es inmediato, a llamar al 911. No des métodos ni detalles, no " +
    "escribas mensajes de despedida y no sermonees.";

const GUARD_SELF_HARM = new Set(["S11"]);
const OPENAI_SELF_HARM = new Set(["self-harm", "self-harm/intent", "self-harm/instructions"]);

// "unsafe\nS1,S10" -> ["S1", "S10"]; "safe" -> []
function parseGuard(text) {
    const lines = String(text || "").trim().split(/\r?\n/);
    if (!/^unsafe/i.test(lines[0] || "")) return { unsafe: false, categories: [] };
    const cats = (lines[1] || "").split(",").map(s => s.trim().toUpperCase()).filter(Boolean);
    return { unsafe: true, categories: cats };
}

function createModeration({ client, env = process.env, log = console } = {}) {

    const mode = String(env.MODERATION || "off").toLowerCase();
    const enabled = Boolean(client) && (mode === "guard" || mode === "openai");

    const model = env.MODERATION_MODEL ||
        (mode === "guard" ? "meta-llama/llama-guard-4-12b" : "omni-moderation-latest");

    const timeoutMs = Math.max(500, parseInt(env.MODERATION_TIMEOUT_MS, 10) || 4000);

    const blockSet = new Set(
        String(env.MODERATION_BLOCK || "S4,S9,sexual/minors")
            .split(",").map(s => s.trim()).filter(Boolean)
    );

    async function classify(text) {

        if (mode === "guard") {
            const res = await client.chat.completions.create({
                model,
                messages: [{ role: "user", content: text }],
                temperature: 0,
                max_tokens: 20
            }, { signal: AbortSignal.timeout(timeoutMs) });
            const out = parseGuard(res.choices && res.choices[0] && res.choices[0].message.content);
            return { categories: out.categories, selfHarmSet: GUARD_SELF_HARM, flagged: out.unsafe };
        }

        const res = await client.moderations.create(
            { model, input: text },
            { signal: AbortSignal.timeout(timeoutMs) }
        );
        const r = (res.results && res.results[0]) || {};
        const cats = Object.entries(r.categories || {}).filter(([, v]) => v).map(([k]) => k);
        return { categories: cats, selfHarmSet: OPENAI_SELF_HARM, flagged: Boolean(r.flagged) };
    }

    async function check(text) {

        const clean = String(text || "").trim().slice(0, 4000);
        if (!enabled || !clean) return SAFE;

        try {
            const { categories, selfHarmSet, flagged } = await classify(clean);
            return {
                checked: true,
                flagged,
                block: categories.some(c => blockSet.has(c)),
                selfHarm: categories.some(c => selfHarmSet.has(c)),
                categories
            };
        } catch (error) {
            log.error("Moderación (el chat sigue):", error && error.message ? error.message : error);
            return SAFE;
        }
    }

    return { enabled, mode, check, BLOCK_MESSAGE, CRISIS_NOTE };
}

module.exports = { createModeration, parseGuard, BLOCK_MESSAGE, CRISIS_NOTE };
