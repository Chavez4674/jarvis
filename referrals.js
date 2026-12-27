// =====================================================
// PUNTOS POR INVITAR
//
// Cada cuenta tiene un código. Se gana 1 punto cuando una persona NUEVA crea
// su cuenta con ese código y usa JARVIS (manda al menos un mensaje). Compartir
// o descargar por sí solo no da puntos: se podría repetir sin límite.
// Los puntos se gastan en la tienda (ITEMS). Los premios de plan tienen un tope
// cada 30 días (REFERRAL_MAX_REDEEMS).
// =====================================================

const crypto = require("crypto");

const CODE_RE = /^[A-Z2-9]{8}$/;
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const DAY = 24 * 60 * 60 * 1000;

// Premios de la tienda. Cambia aquí precios, días o nombres.
const ITEMS = [
    { id: "mensajes", cost: 2, name: "Recarga de mensajes", detail: "Restablece tu límite de uso al instante.", reset: "messages" },
    { id: "busquedas", cost: 1, name: "Recarga de búsquedas", detail: "Restablece tus búsquedas web al instante.", reset: "search" },
    { id: "pro3", cost: 5, name: "3 días de Jarvis Pro", detail: "Para probar Pro.", plan: "pro", days: 3 },
    { id: "pro7", cost: 10, name: "7 días de Jarvis Pro", detail: "Una semana completa.", plan: "pro", days: 7 },
    { id: "ultra3", cost: 20, name: "3 días de Ultra Max", detail: "Sin límite de uso ni búsquedas.", plan: "premium", days: 3 },
    { id: "pro30", cost: 35, name: "30 días de Jarvis Pro", detail: "Un mes completo.", plan: "pro", days: 30 }
];

function intEnv(env, name, fallback) {
    const n = parseInt(env[name], 10);
    return Number.isFinite(n) && n > 0 ? n : fallback;
}

// Gmail ignora puntos y "+algo": sin esto una sola persona serviría de 100 "amigos".
function normalizeEmail(email) {
    let [user, domain] = String(email || "").trim().toLowerCase().split("@");
    if (!domain) return "";
    user = user.split("+")[0];
    if (domain === "googlemail.com") domain = "gmail.com";
    if (domain === "gmail.com") user = user.replace(/\./g, "");
    return user + "@" + domain;
}

function createReferrals({ storage, secret, env = process.env }) {
    const maxRedeems = intEnv(env, "REFERRAL_MAX_REDEEMS", 4);
    const newMs = intEnv(env, "REFERRAL_NEW_DAYS", 7) * DAY;

    // Del invitado solo se guarda una huella, no su correo.
    const fingerprint = email => crypto.createHmac("sha256", secret)
        .update("invitado:" + normalizeEmail(email)).digest("hex");

    async function codeFor(email) {
        for (let i = 0; i < 5; i++) {
            const existing = await storage.getReferralCode(email);
            if (existing) return existing;
            const code = Array.from({ length: 8 }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join("");
            await storage.saveReferralCode(email, code);
        }
        throw new Error("no se pudo crear el código");
    }

    async function status(email) {
        const invited = await storage.countReferrals(email);
        const list = await storage.listRedeems(email);
        const spent = list.reduce((sum, x) => sum + x.cost, 0);
        const recentPlans = list.filter(x => Date.now() - x.at < 30 * DAY &&
            ITEMS.some(i => i.id === x.item && i.plan)).length;
        return {
            code: await codeFor(email),
            invited, redeemed: list.length, recentPlans, maxRedeems,
            points: Math.max(0, invited - spent),
            items: ITEMS.map(({ id, cost, name, detail }) => ({ id, cost, name, detail }))
        };
    }

    // result: ok | noaccount | pending (aún no usa JARVIS) | invalid | self | old | used
    // "verified" es true cuando la sesión ya entró con un correo comprobado.
    async function claim(email, rawCode, { verified = false } = {}) {
        const code = String(rawCode || "").trim().toUpperCase();
        if (!CODE_RE.test(code)) return "invalid";
        const inviter = await storage.findReferrer(code);
        if (!inviter) return "invalid";
        if (normalizeEmail(inviter) === normalizeEmail(email)) return "self";
        const created = await storage.getUserCreatedAt(email);
        // Sin cuenta creada y correo comprobado no hay punto.
        if (!created || !(verified || await storage.isEmailVerified(email))) return "noaccount";
        if (Date.now() - created > newMs) return "old";
        const used = await storage.getWindow(email);
        if (!used || !(used.used > 0)) return "pending";
        return await storage.addReferral(fingerprint(email), inviter) ? "ok" : "used";
    }

    // result: ok | item | points | max | plan | full
    async function redeem(email, itemId) {
        const item = ITEMS.find(i => i.id === itemId);
        if (!item) return { result: "item" };
        const s = await status(email);
        if (s.points < item.cost) return { result: "points" };

        let apply, until;
        if (item.plan) {
            if (s.recentPlans >= maxRedeems) return { result: "max" };
            const sub = await storage.getSubscription(email);
            // No se pisa un plan pagado ni de otro nivel: solo se suman días
            // a un premio del mismo plan.
            const active = sub && sub.active;
            if (active && !(sub.provider === "manual" && sub.plan === item.plan)) {
                return { result: "plan" };
            }
            until = (active ? sub.currentPeriodEnd : Date.now()) + item.days * DAY;
            apply = () => storage.setSubscription(email,
                { plan: item.plan, status: "active", provider: "manual", currentPeriodEnd: until });
        } else {
            // No se cobra una recarga si no hay nada gastado que restablecer.
            const key = item.reset === "search" ? "search:" + email : email;
            const w = await storage.getWindow(key);
            if (!w || !(w.used > 0)) return { result: "full" };
            apply = () => storage.resetUsageWindow(email, item.reset);
        }

        // El número de canje es único: dos toques a la vez cobran un solo premio.
        const n = s.redeemed + 1;
        if (!await storage.addRedeem(email, n, item.id, item.cost)) return { result: "points" };
        try {
            await apply();
        } catch (e) {
            await storage.removeRedeem(email, n);
            throw e;
        }
        return { result: "ok", until, name: item.name };
    }

    return { status, claim, redeem };
}

const MESSAGES = {
    invalid: "Ese código no existe.",
    noaccount: "Primero crea tu cuenta y verifica tu correo.",
    self: "No puedes usar tu propio código.",
    old: "El código solo sirve para cuentas nuevas.",
    used: "Tu cuenta ya contó para una invitación.",
    pending: "Envía tu primer mensaje a JARVIS para activar la invitación.",
    points: "Todavía no tienes suficientes puntos.",
    max: "Ya alcanzaste el máximo de premios de plan de este mes.",
    plan: "Ya tienes un plan activo. Puedes canjear este premio cuando termine.",
    item: "Ese premio no existe.",
    full: "No has gastado nada todavía, así que no hace falta recargar."
};

function registerReferrals(app, { referrals, deps }) {
    const { ensureAuth, jsonSmall, isRateLimited, downloadUrl } = deps;
    const owner = req => String(req.user.email).toLowerCase();

    const route = (method, path, max, handler) => app[method](path, ensureAuth, jsonSmall, async (req, res) => {
        res.set("Cache-Control", "no-store");
        try {
            if (await isRateLimited("ref:" + path + ":" + owner(req), max)) {
                return res.status(429).json({ ok: false, error: "Espera un momento." });
            }
            await handler(req, res);
        } catch (e) {
            console.error("Invitaciones:", e.message);
            res.status(500).json({ ok: false, error: "Algo falló. Intenta de nuevo." });
        }
    });

    route("get", "/api/referrals", 30, async (req, res) => {
        const s = await referrals.status(owner(req));
        res.json({ ok: true, ...s, link: downloadUrl + "?ref=" + s.code });
    });

    route("post", "/api/referrals/claim", 10, async (req, res) => {
        const result = await referrals.claim(owner(req), (req.body || {}).code,
            { verified: req.user.ev === true });
        res.json({ ok: result === "ok", result, error: MESSAGES[result] });
    });

    route("post", "/api/referrals/redeem", 5, async (req, res) => {
        const r = await referrals.redeem(owner(req), (req.body || {}).item);
        res.json({ ok: r.result === "ok", ...r, error: MESSAGES[r.result] });
    });
}

module.exports = { createReferrals, registerReferrals, normalizeEmail };
