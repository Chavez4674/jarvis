// =====================================================
// MODO MANTENIMIENTO: estado, tiempo estimado y detalles
// que ve el usuario en la pantalla de espera.
// =====================================================

const PRESETS = require("./public/maintenance-presets");

const MAX_MINUTES = 7 * 24 * 60;
const MAX_MESSAGE = 300;
const MAX_DETAILS = 8;
const MAX_DETAIL = 120;
const MAX_LAUNCH_MS = 365 * 24 * 60 * 60 * 1000;

function clean(value, max) {
    return String(value == null ? "" : value)
        .replace(/[\u0000-\u001F\u007F]+/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, max);
}

// Acepta lo guardado (o nada) y devuelve siempre la misma forma.
function normalizeInfo(raw) {
    const r = raw && typeof raw === "object" ? raw : {};
    const time = v => (Number.isFinite(v) && v > 0 ? v : null);
    return {
        startedAt: time(r.startedAt),
        until: time(r.until),
        // Pantalla "estará activa": se quita sola al llegar la hora.
        launch: r.launch === true,
        message: clean(r.message, MAX_MESSAGE),
        details: (Array.isArray(r.details) ? r.details : [])
            .map(d => clean(d, MAX_DETAIL))
            .filter(Boolean)
            .slice(0, MAX_DETAILS)
    };
}

// Información nueva a partir de lo que manda el admin.
// minutes: tiempo estimado desde ahora (0 = sin estimación).
// Lo que no se envía se conserva si el mantenimiento ya estaba activo.
function buildInfo(body, previous, wasActive, now = Date.now()) {
    const base = wasActive ? normalizeInfo(previous) : normalizeInfo(null);
    // Si se activa sin decir el motivo (p. ej. con el interruptor de la app),
    // se usa el primero de la lista.
    if (!wasActive && body.message === undefined && body.details === undefined) {
        base.message = PRESETS[0].message;
        base.details = PRESETS[0].details;
    }
    const next = {
        startedAt: base.startedAt || now,
        until: base.until,
        message: body.message === undefined ? base.message : body.message,
        details: body.details === undefined ? base.details : body.details
    };

    if (body.minutes !== undefined) {
        const minutes = Number(body.minutes);
        if (!Number.isFinite(minutes) || minutes < 0 || minutes > MAX_MINUTES) {
            return null;
        }
        next.until = minutes ? now + Math.round(minutes) * 60000 : null;
    }

    return normalizeInfo(next);
}

// Pantalla de activación: "la IA estará activa el día X a la hora Y".
function buildLaunch(at, message, now = Date.now()) {
    if (!Number.isFinite(at) || at <= now || at > now + MAX_LAUNCH_MS) return null;
    return normalizeInfo({ launch: true, startedAt: now, until: at, message });
}

const launchEnded = (info, now = Date.now()) =>
    Boolean(info && info.launch && info.until && info.until <= now);

module.exports = { normalizeInfo, buildInfo, buildLaunch, launchEnded, MAX_MINUTES };
