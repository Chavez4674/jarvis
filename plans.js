// =====================================================
// PLANES Y LÍMITES
//
//   free       Gratis: límites bajos. Es el plan de todos por defecto.
//   pro        De paga: límites altos.
//   unlimited  De paga: sin tope diario ni de búsquedas.
//   admin      No es un plan que se compra: lo da ADMIN_EMAILS.
//
// Todos los números se pueden cambiar con variables de entorno (ver
// .env.example). Los nombres RATE_LIMIT_USER, DAILY_LIMIT_USER y
// SEARCH_LIMIT_USER son los del plan Gratis, como siempre.
//
// Un límite `null` significa "sin tope".
// =====================================================

const PLAN_IDS = ["free", "pro", "unlimited"];

function parsePositiveInt(value, fallback) {
    const n = parseInt(value, 10);
    return Number.isFinite(n) && n > 0 ? n : fallback;
}

function parseList(value) {
    return (value || "")
        .split(",")
        .map(e => e.trim().toLowerCase())
        .filter(Boolean);
}

function createPlans(env = process.env) {

    const int = (name, fallback) => parsePositiveInt(env[name], fallback);

    // rate     = mensajes por minuto
    // daily    = mensajes por día
    // search   = búsquedas web por día
    // globalCapped = si lo frena el tope diario global (DAILY_LIMIT_GLOBAL).
    //   Solo el plan Gratis: quien paga no debe quedarse sin servicio
    //   porque los usuarios gratis agotaron el cupo del día.
    const defs = {
        free: {
            id: "free",
            label: "Gratis",
            rate: int("RATE_LIMIT_USER", 15),
            daily: int("DAILY_LIMIT_USER", 150),
            search: int("SEARCH_LIMIT_USER", 30),
            globalCapped: true
        },
        pro: {
            id: "pro",
            label: "Pro",
            rate: int("RATE_LIMIT_PRO", 40),
            daily: int("DAILY_LIMIT_PRO", 600),
            search: int("SEARCH_LIMIT_PRO", 100),
            globalCapped: false
        },
        unlimited: {
            id: "unlimited",
            label: "Ilimitado",
            // Sin tope diario ni de búsquedas. El límite por minuto se
            // mantiene alto solo para frenar bucles o abusos.
            rate: int("RATE_LIMIT_UNLIMITED", 120),
            daily: null,
            search: null,
            globalCapped: false
        },
        admin: {
            id: "admin",
            label: "Admin",
            rate: int("RATE_LIMIT_ADMIN", 60),
            daily: int("DAILY_LIMIT_ADMIN", 1000),
            search: int("SEARCH_LIMIT_ADMIN", 200),
            globalCapped: false
        }
    };

    // Planes asignados por variable de entorno (sirven aunque no haya base
    // de datos y mandan sobre lo que haya guardado en ella).
    const proEmails = parseList(env.PRO_EMAILS);
    const unlimitedEmails = parseList(env.UNLIMITED_EMAILS);

    const globalDaily = int("DAILY_LIMIT_GLOBAL", 2000);

    // Qué plan tiene ahora una persona. Prioridad:
    //   admin > UNLIMITED_EMAILS > PRO_EMAILS > plan guardado (si no venció) > gratis
    // `stored` es { plan, expiresAt } (expiresAt en ms, o null si no vence).
    function planIdFor({ email, isAdmin, stored, now = Date.now() }) {

        if (isAdmin) return "admin";

        const e = String(email || "").toLowerCase();

        if (unlimitedEmails.includes(e)) return "unlimited";
        if (proEmails.includes(e)) return "pro";

        if (
            stored &&
            PLAN_IDS.includes(stored.plan) &&
            (stored.expiresAt == null || stored.expiresAt > now)
        ) {
            return stored.plan;
        }

        return "free";
    }

    function limitsFor(id) {
        return defs[id] || defs.free;
    }

    return { PLAN_IDS, defs, globalDaily, planIdFor, limitsFor };
}

module.exports = { createPlans, PLAN_IDS };
