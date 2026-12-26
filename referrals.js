// =====================================================
// PUNTOS POR INVITAR
//
// Cada cuenta tiene un código. Se gana 1 punto cuando una persona NUEVA crea
// su cuenta con ese código y usa JARVIS (manda al menos un mensaje). Compartir
// o descargar por sí solo no da puntos: se podría repetir sin límite.
// Con REFERRAL_GOAL puntos (5) se canjean REFERRAL_REWARD_DAYS días (7) de Pro.
// =====================================================

const crypto = require("crypto");

const CODE_RE = /^[A-Z2-9]{8}$/;
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const DAY = 24 * 60 * 60 * 1000;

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
    const goal = intEnv(env, "REFERRAL_GOAL", 5);
    const days = intEnv(env, "REFERRAL_REWARD_DAYS", 7);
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
        const redeemed = await storage.countRedeems(email);
        return {
            code: await codeFor(email),
            invited, redeemed, goal, days, maxRedeems,
            points: Math.max(0, invited - redeemed * goal)
        };
    }

    // result: ok | pending (aún no usa JARVIS) | invalid | self | old | used
    async function claim(email, rawCode) {
        const code = String(rawCode || "").trim().toUpperCase();
        if (!CODE_RE.test(code)) return "invalid";
        const inviter = await storage.findReferrer(code);
        if (!inviter) return "invalid";
        if (normalizeEmail(inviter) === normalizeEmail(email)) return "self";
        const created = await storage.getUserCreatedAt(email);
        if (!created || Date.now() - created > newMs) return "old";
        const used = await storage.getWindow(email);
        if (!used || !(used.used > 0)) return "pending";
        if (!await storage.addReferral(fingerprint(email), inviter)) return "used";
        // Al completar la meta, el premio se aplica solo en la cuenta de quien invitó.
        await redeem(inviter).catch(e => console.error("Premio por invitar:", e.message));
        return "ok";
    }

    // result: ok | points | max | plan
    async function redeem(email) {
        const s = await status(email);
        if (s.points < goal) return { result: "points" };
        if (s.redeemed >= maxRedeems) return { result: "max" };
        const sub = await storage.getSubscription(email);
        // No se pisa un plan pagado ni un Ultra Max: solo se suma a un Pro regalado.
        if (sub && sub.active && !(sub.provider === "manual" && sub.plan === "pro")) return { result: "plan" };
        // El número de canje es único: dos toques a la vez dan un solo premio.
        if (!await storage.addRedeem(email, s.redeemed + 1)) return { result: "points" };
        const from = sub && sub.active ? sub.currentPeriodEnd : Date.now();
        const until = from + days * DAY;
        await storage.setSubscription(email,
            { plan: "pro", status: "active", provider: "manual", currentPeriodEnd: until });
        return { result: "ok", until };
    }

    return { status, claim, redeem };
}

const MESSAGES = {
    invalid: "Ese código no existe.",
    self: "No puedes usar tu propio código.",
    old: "El código solo sirve para cuentas nuevas.",
    used: "Tu cuenta ya contó para una invitación.",
    pending: "Envía tu primer mensaje a JARVIS para activar la invitación.",
    points: "Todavía no tienes suficientes puntos.",
    max: "Ya alcanzaste el máximo de canjes.",
    plan: "Ya tienes un plan activo. Canjea tus puntos cuando termine."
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
        const result = await referrals.claim(owner(req), (req.body || {}).code);
        res.json({ ok: result === "ok", result, error: MESSAGES[result] });
    });

    route("post", "/api/referrals/redeem", 5, async (req, res) => {
        const r = await referrals.redeem(owner(req));
        res.json({ ok: r.result === "ok", ...r, error: MESSAGES[r.result] });
    });
}

module.exports = { createReferrals, registerReferrals, normalizeEmail };
