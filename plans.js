// =====================================================
// PLANES DE JARVIS
//
// Los límites se pueden ajustar aquí o con variables de entorno.
// "admin" no es un plan de pago: se asigna con ADMIN_EMAILS.
//
// USO POR CONSUMO (no por número de mensajes):
//   Cada plan tiene un "presupuesto" de unidades que se restablece cada
//   USAGE_WINDOW_HOURS horas (5 por defecto), contadas desde el primer
//   mensaje después del último reinicio. Cada mensaje gasta según su tamaño
//   (ver usageCost): una pregunta corta casi nada, un documento largo,
//   una foto o un modelo avanzado gastan mucho más. Al usuario solo se le
//   muestra el porcentaje usado.
//
// BÚSQUEDAS WEB:
//   También tienen su propia ventana de USAGE_WINDOW_HOURS horas (5 por
//   defecto), contada desde la primera búsqueda tras el último reinicio.
//   Ya no se reinician a medianoche.
//
// ILIMITADO:
//   Jarvis Ultra Max no tiene tope de uso ni de búsquedas (Infinity).
//   Cada plan tiene sus propios beneficios, ninguno "hereda" los de otro.
// =====================================================

function intEnv(name, fallback) {
    const n = parseInt(process.env[name], 10);
    return Number.isFinite(n) && n > 0 ? n : fallback;
}

const WINDOW_HOURS = intEnv("USAGE_WINDOW_HOURS", 5);
const WINDOW_MS = WINDOW_HOURS * 60 * 60 * 1000;

const PLANS = {
    free: {
        id: "free",
        name: "Gratis",
        priceUsd: 0,
        usageBudget: intEnv("USAGE_BUDGET_FREE", 80000),   // unidades por ventana
        windowSearches: intEnv("SEARCH_LIMIT_USER", 8),   // búsquedas web por ventana
        unlimited: false,
        images: true,
        documents: true,
        features: []   // se generan abajo con los números reales del plan
    },
    pro: {
        id: "pro",
        name: "Jarvis Pro",
        priceUsd: Number(process.env.PRO_PRICE_USD) || 5,
        usageBudget: intEnv("USAGE_BUDGET_PRO", 320000),   // unidades por ventana
        windowSearches: intEnv("PRO_WINDOW_SEARCHES", 50),   // búsquedas web por ventana
        unlimited: false,
        images: true,
        documents: true,
        features: []   // se generan abajo con los números reales del plan
    },
    premium: {
        id: "premium",
        name: "Jarvis Ultra Max",
        priceUsd: Number(process.env.PREMIUM_PRICE_USD) || 12,
        usageBudget: Infinity,       // sin tope de uso
        windowSearches: Infinity,    // búsquedas web ilimitadas
        unlimited: true,
        images: true,
        documents: true,
        features: []   // se generan abajo con los números reales del plan
    },
    admin: {
        id: "admin",
        name: "Admin",
        priceUsd: 0,
        usageBudget: intEnv("USAGE_BUDGET_ADMIN", 600000),   // unidades por ventana
        windowSearches: intEnv("SEARCH_LIMIT_ADMIN", 100),   // búsquedas web por ventana
        unlimited: false,
        images: true,
        documents: true,
        features: []
    }
};

// Beneficios que se muestran en "Mi plan". Los números salen del propio plan,
// así que si cambias un límite (o su variable de entorno) el texto se actualiza solo.
// Cada plan lista SUS beneficios; ninguno dice "todo lo del otro".
function usageTimes(plan) {
    if (!Number.isFinite(plan.usageBudget)) return null;
    return Math.max(1, Math.round(plan.usageBudget / PLANS.free.usageBudget));
}

function searchesText(plan) {
    return Number.isFinite(plan.windowSearches)
        ? plan.windowSearches + " búsquedas web cada " + WINDOW_HOURS + " horas"
        : "Búsquedas web ilimitadas";
}

PLANS.free.features = [
    "Chat con IA por voz y texto",
    "Historial de chats, fotos y documentos",
    "Uso base cada " + WINDOW_HOURS + " horas",
    searchesText(PLANS.free),
    "Modelo de IA estándar"
];

PLANS.pro.features = [
    usageTimes(PLANS.pro) + "x más uso que Gratis cada " + WINDOW_HOURS + " horas",
    searchesText(PLANS.pro),
    "Modelos de IA más potentes",
    "Prioridad en la cuota global"
];

PLANS.premium.features = [
    "Uso ilimitado, sin esperas ni reinicios",
    searchesText(PLANS.premium),
    "Todos los modelos de IA disponibles, incluidos los más avanzados",
    "Máxima prioridad en la cuota global"
];

const PAID_PLAN_IDS = ["pro", "premium"];

// ---------- Ventana y costo de cada mensaje ----------

// Cuánto pesa cada cosa. La salida pesa más que la entrada porque cuesta más.
const USAGE_WEIGHTS = {
    input: 1,          // por token que se envía a la IA (prompt, historial, documento)
    output: 4,         // por token que responde la IA
    image: 1500,       // por foto adjunta
    toolCall: 400,     // por herramienta usada (búsqueda web, conectores)
    minimum: 300       // ningún mensaje es gratis del todo
};

// Un modelo más potente gasta el presupuesto más rápido.
const MODEL_TIER_MULTIPLIER = { free: 1, pro: 2, premium: 3 };

// ≈ 4 caracteres por token (para cuando el proveedor no devuelve los tokens).
function estimateTokens(chars) {
    return Math.ceil(Math.max(0, Number(chars) || 0) / 4);
}

// Unidades que gasta un mensaje.
// u = { inputTokens, outputTokens, images, toolCalls, modelTier }
function usageCost(u) {
    const w = USAGE_WEIGHTS;
    const base =
        (u.inputTokens || 0) * w.input +
        (u.outputTokens || 0) * w.output +
        (u.images || 0) * w.image +
        (u.toolCalls || 0) * w.toolCall;
    const mult = MODEL_TIER_MULTIPLIER[u.modelTier] || 1;
    return Math.ceil(Math.max(w.minimum, base) * mult);
}

function getPlan(id) {
    return PLANS[id] || PLANS.free;
}

// Plan efectivo: admin manda; si no, el de la suscripción activa.
function effectivePlanId({ role, subscription }) {
    if (role === "admin") return "admin";
    if (subscription && subscription.active && PLANS[subscription.plan]) {
        return subscription.plan;
    }
    return "free";
}

function publicPlans() {
    return PAID_PLAN_IDS.concat("free").map(id => {
        const p = PLANS[id];
        return {
            id: p.id,
            name: p.name,
            priceUsd: p.priceUsd,
            unlimited: p.unlimited === true,
            usageMultiplier: usageTimes(p),               // null si es ilimitado
            windowHours: WINDOW_HOURS,
            windowSearches: Number.isFinite(p.windowSearches) ? p.windowSearches : null,   // null = ilimitadas
            features: p.features
        };
    }).sort((a, b) => a.priceUsd - b.priceUsd);
}

// ---------- Modelos de IA por plan ----------
//
// Cada modelo exige un plan mínimo:
//   - AI_MODELS_FREE    -> libres para todos (además del modelo por defecto)
//   - AI_MODELS_PRO     -> desde Jarvis Pro
//   - AI_MODELS_PREMIUM -> solo Jarvis Ultra Max
// Un modelo que no esté en ninguna lista se considera "Pro": así los mejores
// quedan bloqueados por defecto y solo el modelo por defecto es gratis.
// El plan admin puede usar todos.

const PLAN_RANK = { free: 0, pro: 1, premium: 2, admin: 3 };

function planRank(id) {
    return PLAN_RANK[id] !== undefined ? PLAN_RANK[id] : 0;
}

function listEnv(name) {
    return String(process.env[name] || "")
        .split(",")
        .map(m => m.trim())
        .filter(Boolean);
}

// Plan mínimo que necesita un modelo: "free", "pro" o "premium".
function requiredPlanForModel(modelId, defaultModel) {
    if (modelId === defaultModel || listEnv("AI_MODELS_FREE").includes(modelId)) return "free";
    if (listEnv("AI_MODELS_PRO").includes(modelId)) return "pro";
    if (listEnv("AI_MODELS_PREMIUM").includes(modelId)) return "premium";
    return "pro";
}

function canUseModel(planId, modelId, defaultModel) {
    return planRank(planId) >= planRank(requiredPlanForModel(modelId, defaultModel));
}

// Esfuerzo "Alto": gasta más tokens y tarda más, así que se reserva a planes de
// pago. HIGH_EFFORT_MIN_PLAN (free|pro|premium, por defecto pro) lo ajusta.
function canUseEffort(planId, effort) {
    if (effort !== "high") return true;
    const min = String(process.env.HIGH_EFFORT_MIN_PLAN || "pro").trim().toLowerCase();
    return planRank(planId) >= planRank(PLAN_RANK[min] !== undefined ? min : "pro");
}

// Si el plan no permite el esfuerzo pedido, baja al más alto permitido.
function clampEffort(planId, effort) {
    return effort === "high" && !canUseEffort(planId, "high") ? "medium" : effort;
}

// Textos del menú de modelos. MODEL_DESCRIPTIONS es un JSON { "id-del-modelo": "texto" }.
// Si está mal formado se ignora (el menú usa los textos genéricos).
function modelDescriptions(env = process.env) {
    const raw = String(env.MODEL_DESCRIPTIONS || "").trim();
    if (!raw) return {};
    try {
        const data = JSON.parse(raw);
        if (!data || typeof data !== "object" || Array.isArray(data)) return {};
        const out = {};
        for (const [id, text] of Object.entries(data)) {
            if (typeof text === "string" && text.trim()) out[id] = text.trim().slice(0, 120);
        }
        return out;
    } catch (e) {
        console.error("MODEL_DESCRIPTIONS no es un JSON válido:", e.message);
        return {};
    }
}

module.exports = {
    PLANS, PAID_PLAN_IDS, getPlan, effectivePlanId, publicPlans,
    WINDOW_HOURS, WINDOW_MS, USAGE_WEIGHTS, usageCost, estimateTokens,
    planRank, requiredPlanForModel, canUseModel,
    canUseEffort, clampEffort, modelDescriptions
};
