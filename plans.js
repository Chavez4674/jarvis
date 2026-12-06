// =====================================================
// PLANES DE JARVIS  (edita aquí nombres, precios y límites)
// "daily" = mensajes por día (null = sin límite). Los precios son de ejemplo.
// El plan gratis se puede ajustar con DAILY_LIMIT_USER en .env
// =====================================================

function positive(value, fallback) {
    const n = parseInt(value, 10);
    return Number.isFinite(n) && n > 0 ? n : fallback;
}

const PLANS = [
    {
        id: "free",
        name: "Gratis",
        price: 0,
        period: "",
        daily: positive(process.env.DAILY_LIMIT_USER, 150),
        features: [
            "Chat con IA por voz y texto",
            "Fotos y documentos básicos",
            "Búsqueda web limitada"
        ]
    },
    {
        id: "plus",
        name: "Plus",
        price: 5,
        period: "mes",
        daily: positive(process.env.PLAN_PLUS_DAILY, 2000),
        features: [
            "2000 mensajes por día",
            "Modelos más potentes",
            "Más búsquedas web",
            "Respuestas con prioridad"
        ]
    },
    {
        id: "pro",
        name: "Pro",
        price: 15,
        period: "mes",
        daily: null, // null = sin límite
        features: [
            "Mensajes sin límite",
            "Todos los modelos disponibles",
            "Documentos y fotos sin restricciones",
            "Soporte directo"
        ]
    }
];

function getPlan(id) {
    return PLANS.find(p => p.id === id) || PLANS[0];
}

module.exports = { PLANS, getPlan };
