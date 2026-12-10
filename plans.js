// =====================================================
// PLANES DE JARVIS
//
// Los límites se pueden ajustar aquí o con variables de entorno.
// "admin" no es un plan de pago: se asigna con ADMIN_EMAILS.
// =====================================================

function intEnv(name, fallback) {
    const n = parseInt(process.env[name], 10);
    return Number.isFinite(n) && n > 0 ? n : fallback;
}

const PLANS = {
    free: {
        id: "free",
        name: "Gratis",
        priceUsd: 0,
        dailyMessages: intEnv("DAILY_LIMIT_USER", 150),
        dailySearches: intEnv("SEARCH_LIMIT_USER", 30),
        images: true,
        documents: true,
        features: ["Chat con IA por voz y texto", "Historial de chats", "Fotos y documentos"]
    },
    pro: {
        id: "pro",
        name: "Pro",
        priceUsd: Number(process.env.PRO_PRICE_USD) || 5,
        dailyMessages: intEnv("PRO_DAILY_MESSAGES", 600),
        dailySearches: intEnv("PRO_DAILY_SEARCHES", 120),
        images: true,
        documents: true,
        features: ["4x más mensajes al día", "Modelos de IA más potentes", "Más búsquedas web", "Prioridad en cuota global"]
    },
    premium: {
        id: "premium",
        name: "Premium",
        priceUsd: Number(process.env.PREMIUM_PRICE_USD) || 12,
        dailyMessages: intEnv("PREMIUM_DAILY_MESSAGES", 2000),
        dailySearches: intEnv("PREMIUM_DAILY_SEARCHES", 400),
        images: true,
        documents: true,
        features: ["Uso casi ilimitado", "Todos los modelos de IA, los más avanzados", "Máximas búsquedas web", "Prioridad en cuota global"]
    },
    admin: {
        id: "admin",
        name: "Admin",
        priceUsd: 0,
        dailyMessages: intEnv("DAILY_LIMIT_ADMIN", 1000),
        dailySearches: intEnv("SEARCH_LIMIT_ADMIN", 200),
        images: true,
        documents: true,
        features: []
    }
};

const PAID_PLAN_IDS = ["pro", "premium"];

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
            dailyMessages: p.dailyMessages,
            dailySearches: p.dailySearches,
            features: p.features
        };
    }).sort((a, b) => a.priceUsd - b.priceUsd);
}

// ---------- Modelos de IA por plan ----------
//
// Cada modelo exige un plan mínimo:
//   - AI_MODELS_FREE    -> libres para todos (además del modelo por defecto)
//   - AI_MODELS_PRO     -> desde Pro
//   - AI_MODELS_PREMIUM -> solo Premium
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

module.exports = {
    PLANS, PAID_PLAN_IDS, getPlan, effectivePlanId, publicPlans,
    planRank, requiredPlanForModel, canUseModel
};
