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
        features: ["4x más mensajes al día", "Más búsquedas web", "Prioridad en cuota global"]
    },
    premium: {
        id: "premium",
        name: "Premium",
        priceUsd: Number(process.env.PREMIUM_PRICE_USD) || 12,
        dailyMessages: intEnv("PREMIUM_DAILY_MESSAGES", 2000),
        dailySearches: intEnv("PREMIUM_DAILY_SEARCHES", 400),
        images: true,
        documents: true,
        features: ["Uso casi ilimitado", "Máximas búsquedas web", "Prioridad en cuota global"]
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

module.exports = { PLANS, PAID_PLAN_IDS, getPlan, effectivePlanId, publicPlans };
