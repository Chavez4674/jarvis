// =====================================================
// HERRAMIENTAS DE ADMINISTRACIÓN: avisos, registro de errores,
// gráficas, bloqueos y límites, mantenimiento programado,
// interruptores de funciones y comentarios de usuarios.
// Todo el estado vive en una sola entrada de la base (kv).
// =====================================================

const KEY = "admin_tools";
const FLAGS = ["search", "vision", "quiz"];
const MAX_ERRORS = 100;
const MAX_FEEDBACK = 200;
const FOUNDER = "Jason Chavez"; // estos dos salen si el panel los deja vacíos
const COMPANY = "DSW INU";
const MAX_WAITLIST = 5000;
const EMAIL_RE = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]{2,}$/;
const SOON_MS = 30 * 60 * 1000;
const MAX_AHEAD_MS = 30 * 24 * 60 * 60 * 1000;

function clean(v, max) {
    return String(v == null ? "" : v).replace(/[\u0000-\u001F\u007F]+/g, " ")
        .replace(/\s+/g, " ").trim().slice(0, max);
}

// Los errores de proveedores pueden traer claves o correos: se ocultan.
function redact(text) {
    return clean(text, 300)
        .replace(/\b(sk|gsk|rk|pk|AIza|ghp|github_pat)[-_A-Za-z0-9]{8,}/g, "[clave]")
        .replace(/Bearer\s+\S+/gi, "Bearer [clave]")
        .replace(/:\/\/[^\s/@]+:[^\s/@]+@/g, "://[clave]@");
}

function empty() {
    return { announcement: null, flags: {}, blocked: {}, limits: {}, schedule: null, errors: [], feedback: [],
        waitlist: [], launchMail: true, badges: {}, ratings: {}, about: { founder: "", company: "", details: "" } };
}

function createAdminTools({ storage }) {
    let state = empty();
    let writing = Promise.resolve();
    const email = v => clean(v, 200).toLowerCase();

    // Las escrituras van en fila para que no se pisen entre sí.
    function save() {
        writing = writing
            .then(() => storage.setKV(KEY, state))
            .catch(e => console.error("Guardar administración:", e.message));
        return writing;
    }

    async function load() {
        const saved = await storage.getKV(KEY);
        if (saved && typeof saved === "object") state = Object.assign(empty(), saved);
    }

    const flag = name => state.flags[name] !== false;

    function setFlag(name, on) {
        if (!FLAGS.includes(name) || typeof on !== "boolean") return false;
        state.flags[name] = on;
        save();
        return true;
    }

    function setAnnouncement(text) {
        const t = clean(text, 300);
        state.announcement = t ? { id: Date.now().toString(36), text: t } : null;
        save();
        return state.announcement;
    }

    function setBlocked(who, on) {
        const e = email(who);
        if (!e) return false;
        if (on) state.blocked[e] = Date.now();
        else delete state.blocked[e];
        save();
        return true;
    }

    // Mensajes por día para una cuenta (0 = sin límite propio).
    function setLimit(who, n) {
        const e = email(who);
        const limit = Number(n);
        if (!e || !Number.isInteger(limit) || limit < 0 || limit > 100000) return false;
        if (limit) state.limits[e] = limit;
        else delete state.limits[e];
        save();
        return true;
    }

    const isBlocked = who => Boolean(state.blocked[email(who)]);
    const limitFor = who => state.limits[email(who)] || 0;

    function setSchedule(at, body, now = Date.now()) {
        if (!at) { state.schedule = null; save(); return true; }
        if (!Number.isFinite(at) || at <= now || at > now + MAX_AHEAD_MS) return false;
        state.schedule = { at, body: body || {} };
        save();
        return true;
    }

    // Devuelve el mantenimiento programado cuando le llega la hora (una sola vez).
    function takeDue(now = Date.now()) {
        if (!state.schedule || state.schedule.at > now) return null;
        const due = state.schedule;
        state.schedule = null;
        save();
        return due;
    }

    function upcoming(now = Date.now()) {
        const s = state.schedule;
        return s && s.at - now <= SOON_MS && s.at > now ? { at: s.at } : null;
    }

    function logError(where, message, info = {}) {
        state.errors.unshift({
            at: Date.now(), where: clean(where, 40), message: redact(message),
            model: clean(info.model, 100), email: email(info.email)
        });
        state.errors.length = Math.min(state.errors.length, MAX_ERRORS);
        save();
    }

    function addFeedback(who, text, kind) {
        const t = clean(text, 1000);
        if (!t) return false;
        state.feedback.unshift({
            id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
            at: Date.now(), email: email(who), text: t,
            kind: ["queja", "sugerencia", "error"].includes(kind) ? kind : "sugerencia"
        });
        state.feedback.length = Math.min(state.feedback.length, MAX_FEEDBACK);
        save();
        return true;
    }

    function removeFeedback(id) {
        state.feedback = state.feedback.filter(f => f.id !== id);
        save();
    }

    // Lista de espera del lanzamiento ("Avísame").
    function joinWaitlist(who) {
        const e = email(who);
        if (!EMAIL_RE.test(e)) return false;
        if (!state.waitlist.some(w => w.email === e)) {
            if (state.waitlist.length >= MAX_WAITLIST) return false;
            state.waitlist.push({ email: e, at: Date.now() });
            save();
        }
        return true;
    }

    function removeWaitlist(who) {
        const e = email(who);
        state.waitlist = state.waitlist.filter(w => w.email !== e);
        save();
    }

    // Correo automático del lanzamiento.
    const launchMailOn = () => state.launchMail !== false;
    function setLaunchMail(on) { state.launchMail = on === true; save(); }
    const pendingWaitlist = () => state.waitlist.filter(w => !w.sentAt).map(w => w.email);
    function markSent(who) {
        const w = state.waitlist.find(x => x.email === who);
        if (w) { w.sentAt = Date.now(); save(); }
    }

    // Insignia de fundador: enviada / reclamada.
    const badge = who => state.badges[email(who)] || {};
    function markBadgeSent(who) {
        state.badges[email(who)] = { ...badge(who), sentAt: Date.now() };
        save();
    }
    function claimBadge(who) {
        state.badges[email(who)] = { ...badge(who), claimedAt: badge(who).claimedAt || Date.now() };
        save();
    }

    // Estrellas: un voto por cuenta (se puede cambiar).
    function rate(who, stars) {
        const n = Number(stars);
        if (!email(who) || !Number.isInteger(n) || n < 1 || n > 5) return false;
        state.ratings[email(who)] = n;
        save();
        return true;
    }
    function rating(who) {
        const all = Object.values(state.ratings);
        const average = all.length ? Math.round(all.reduce((a, b) => a + b, 0) / all.length * 10) / 10 : null;
        return { average, count: all.length, mine: (who && state.ratings[email(who)]) || 0 };
    }

    // Datos de "Acerca de" que escribe el administrador.
    const about = () => ({ ...state.about, founder: state.about.founder || FOUNDER,
        company: state.about.company || COMPANY });

    function setAbout(b) {
        state.about = {
            founder: clean(b.founder, 100), company: clean(b.company, 100), details: clean(b.details, 600)
        };
        save();
    }

    // Al borrar la cuenta se van sus textos; el bloqueo se conserva.
    function forget(who) {
        const e = email(who);
        state.feedback = state.feedback.filter(f => f.email !== e);
        state.errors.forEach(x => { if (x.email === e) x.email = ""; });
        delete state.limits[e];
        delete state.badges[e];
        delete state.ratings[e];
        state.waitlist = state.waitlist.filter(w => w.email !== e);
        save();
    }

    function snapshot() {
        const flags = {};
        FLAGS.forEach(f => { flags[f] = flag(f); });
        return {
            announcement: state.announcement, flags, blocked: Object.keys(state.blocked),
            limits: state.limits, schedule: state.schedule,
            errors: state.errors, feedback: state.feedback,
            waitlist: state.waitlist, about: about(), launchMail: launchMailOn(), rating: rating()
        };
    }

    return {
        load, flag, setFlag, setAnnouncement, setBlocked, setLimit, isBlocked, limitFor,
        setSchedule, takeDue, upcoming, logError, addFeedback, removeFeedback, forget, snapshot,
        joinWaitlist, removeWaitlist, launchMailOn, setLaunchMail, pendingWaitlist, markSent, badge, markBadgeSent, claimBadge, rate, rating, setAbout, about,
        announcement: () => state.announcement,
        flush: () => writing
    };
}

// Rutas. "deps" trae lo que vive en server.js.
function registerAdminTools(app, { tools, deps }) {
    const { ensureAuth, ensureAdmin, jsonSmall, storage, isRateLimited } = deps;
    const admin = [ensureAuth, ensureAdmin, jsonSmall];
    const reply = (res, ok, error) => ok
        ? res.json({ ok: true, ...tools.snapshot() })
        : res.status(400).json({ ok: false, error });

    app.get("/api/admin/tools", ensureAuth, ensureAdmin, async (req, res) => {
        try {
            res.json({ ok: true, ...tools.snapshot(), daily: await storage.adminDaily(14) });
        } catch (e) {
            console.error("Admin:", e.message);
            res.status(500).json({ ok: false, error: "No se pudo leer la información." });
        }
    });

    app.post("/api/admin/announcement", ...admin, (req, res) => {
        tools.setAnnouncement(req.body && req.body.text);
        reply(res, true);
    });

    app.post("/api/admin/flags", ...admin, (req, res) => {
        const b = req.body || {};
        reply(res, tools.setFlag(b.name, b.enabled), "Interruptor no válido.");
    });

    app.post("/api/admin/account", ...admin, (req, res) => {
        const b = req.body || {};
        const who = String(b.email || "").trim().toLowerCase();
        if (who === String(req.user.email).toLowerCase()) {
            return reply(res, false, "No puedes limitar tu propia cuenta.");
        }
        const ok = typeof b.blocked === "boolean"
            ? tools.setBlocked(who, b.blocked)
            : tools.setLimit(who, b.limit);
        reply(res, ok, "Datos no válidos.");
    });

    app.post("/api/admin/schedule", ...admin, (req, res) => {
        const b = req.body || {};
        const body = {
            message: b.message, details: b.details, minutes: b.minutes
        };
        reply(res, tools.setSchedule(b.at, body), "Elige una hora futura (máximo 30 días).");
    });

    app.post("/api/admin/feedback/delete", ...admin, (req, res) => {
        tools.removeFeedback(String((req.body || {}).id || ""));
        reply(res, true);
    });

    app.post("/api/admin/waitlist/delete", ...admin, (req, res) => {
        tools.removeWaitlist((req.body || {}).email);
        reply(res, true);
    });

    app.post("/api/admin/launch-mail", ...admin, (req, res) => {
        tools.setLaunchMail((req.body || {}).enabled);
        reply(res, true);
    });

    // Prueba: te lo envías a ti antes del gran día.
    app.post("/api/admin/launch-mail/test", ...admin, async (req, res) => {
        if (await isRateLimited("launchtest:" + req.user.email, 3)) {
            return res.status(429).json({ ok: false, error: "Espera un momento." });
        }
        try {
            await deps.sendLaunchTest(req.user.email);
            res.json({ ok: true, ...tools.snapshot() });
        } catch (e) {
            console.error("Prueba de correo:", e.message);
            res.status(502).json({ ok: false, error: "No se pudo enviar: revisa la configuración de correo." });
        }
    });

    app.post("/api/admin/about", ...admin, (req, res) => {
        tools.setAbout(req.body || {});
        reply(res, true);
    });

    // Público: se usa desde la pantalla de cuenta regresiva, sin sesión.
    app.post("/api/waitlist", jsonSmall, async (req, res) => {
        if (await isRateLimited("waitlist:" + req.ip, 5)) {
            return res.status(429).json({ ok: false, error: "Espera un momento e intenta de nuevo." });
        }
        if (!tools.joinWaitlist((req.body || {}).email)) {
            return res.status(400).json({ ok: false, error: "Escribe un correo válido." });
        }
        res.json({ ok: true });
    });

    app.post("/api/feedback", ensureAuth, jsonSmall, async (req, res) => {
        if (await isRateLimited("feedback:" + req.user.email, 3)) {
            return res.status(429).json({ ok: false, error: "Espera un momento antes de enviar otro." });
        }
        const b = req.body || {};
        if (!tools.addFeedback(req.user.email, b.text, b.kind)) {
            return res.status(400).json({ ok: false, error: "Escribe tu comentario." });
        }
        res.json({ ok: true });
    });
}

module.exports = { createAdminTools, registerAdminTools, redact };
