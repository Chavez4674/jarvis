// =====================================================
// INSIGNIA "FUNDADOR 2027" Y CALIFICACIÓN CON ESTRELLAS
//
// La insignia se envía al correo; la persona la reclama desde el enlace
// y entonces aparece en la app. La calificación global es el promedio
// de las estrellas que da cada usuario (un voto por cuenta).
// =====================================================

const crypto = require("crypto");
const express = require("express");

// 1 de febrero de 2027, 00:00 en El Salvador.
const FOUNDER_UNTIL = Date.parse("2027-02-01T00:00:00-06:00");

function esc(s) {
    return String(s).replace(/[&<>"']/g, c => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[c]);
}

function createBadges({ tools, mailer, storage, secret, url }) {
    const sign = email => crypto.createHmac("sha256", secret)
        .update("fundador2027:" + email).digest("hex");

    function valid(email, token) {
        const a = Buffer.from(sign(email));
        const b = Buffer.from(String(token || ""));
        return a.length === b.length && crypto.timingSafeEqual(a, b);
    }

    const claimUrl = email =>
        url + "/insignia?correo=" + encodeURIComponent(email) + "&t=" + sign(email);

    async function eligible(email) {
        const createdAt = await storage.getUserCreatedAt(email);
        return Boolean(createdAt) && createdAt < FOUNDER_UNTIL;
    }

    async function send(email) {
        await mailer.sendBadge(email, claimUrl(email));
        tools.markBadgeSent(email);
    }

    // Lo que necesita /api/me. La primera vez que un fundador entra, se le
    // envía el correo solo (sin hacer esperar a la app).
    async function status(email) {
        email = String(email).toLowerCase();
        if (tools.badge(email).claimedAt) return { founder: true, founderPending: false };
        if (!await eligible(email)) return { founder: false, founderPending: false };
        if (!tools.badge(email).sentAt) {
            tools.markBadgeSent(email);
            send(email).catch(e => {
                console.error("Correo de insignia:", e.message);
                tools.logError("correo-insignia", e.message);
            });
        }
        return { founder: false, founderPending: true };
    }

    return { valid, claimUrl, eligible, send, status };
}

function page(title, body) {
    return `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<meta name="referrer" content="no-referrer"><title>${esc(title)}</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#090c10;color:#eef3f6;font-family:system-ui,Arial,sans-serif;text-align:center;padding:20px}
main{max-width:360px;padding:30px 24px;background:#12171e;border:1px solid #2a3440;border-radius:20px}
.medal{font-size:64px}h1{font-size:22px;color:#ffd23f}p{color:#a9b6c2;line-height:1.5}
button,a.btn{display:inline-block;border:0;border-radius:12px;background:#ffd23f;color:#090c10;font:700 16px system-ui;padding:13px 24px;text-decoration:none;cursor:pointer}</style></head>
<body><main><div class="medal">🏅</div><h1>${esc(title)}</h1>${body}</main></body></html>`;
}

function registerBadges(app, { badges, tools, deps }) {
    const { ensureAuth, jsonSmall, isRateLimited, url } = deps;
    const invalid = res => res.status(400).send(page("Enlace no válido",
        `<p>Pide un correo nuevo desde la app.</p><a class="btn" href="${esc(url)}">Ir a JARVIS</a>`));
    const done = res => res.send(page("¡Insignia reclamada!",
        `<p>Ya eres <strong>Fundador 2027</strong>. La verás en la app, debajo de tu nombre.</p><a class="btn" href="${esc(url)}">Abrir JARVIS</a>`));

    // Se reclama con un botón (POST): así un lector automático de correos
    // no la reclama solo por abrir el enlace.
    app.get("/insignia", (req, res) => {
        res.set("Cache-Control", "no-store");
        const email = String(req.query.correo || "").toLowerCase();
        const t = String(req.query.t || "");
        if (!badges.valid(email, t)) return invalid(res);
        if (tools.badge(email).claimedAt) return done(res);
        res.send(page("Fundador 2027", `<p>Esta insignia es para <strong>${esc(email)}</strong>.</p>
<form method="post" action="/insignia"><input type="hidden" name="correo" value="${esc(email)}">
<input type="hidden" name="t" value="${esc(t)}"><button type="submit">Reclamar mi insignia</button></form>`));
    });

    app.post("/insignia", express.urlencoded({ extended: false, limit: "2kb" }), async (req, res) => {
        res.set("Cache-Control", "no-store");
        const b = req.body || {};
        const email = String(b.correo || "").toLowerCase();
        try {
            if (!badges.valid(email, b.t) || !await badges.eligible(email)) return invalid(res);
            tools.claimBadge(email);
            done(res);
        } catch (e) {
            console.error("Reclamar insignia:", e.message);
            res.status(500).send(page("Algo falló", "<p>Intenta de nuevo en un momento.</p>"));
        }
    });

    app.post("/api/insignia/enviar", ensureAuth, jsonSmall, async (req, res) => {
        const email = String(req.user.email).toLowerCase();
        if (await isRateLimited("badge:" + email, 2)) {
            return res.status(429).json({ ok: false, error: "Espera un momento antes de pedirlo otra vez." });
        }
        try {
            if (!await badges.eligible(email)) {
                return res.status(403).json({ ok: false, error: "La insignia es para cuentas creadas hasta el 31/01/27." });
            }
            await badges.send(email);
            res.json({ ok: true });
        } catch (e) {
            console.error("Correo de insignia:", e.message);
            res.status(502).json({ ok: false, error: "No pude enviar el correo. Intenta más tarde." });
        }
    });

    app.get("/api/rating", (req, res) => {
        res.set("Cache-Control", "no-store");
        res.json({ ok: true, ...tools.rating(req.user && req.user.email) });
    });

    app.post("/api/rating", ensureAuth, jsonSmall, async (req, res) => {
        if (await isRateLimited("rating:" + req.user.email, 10)) {
            return res.status(429).json({ ok: false, error: "Espera un momento." });
        }
        if (!tools.rate(req.user.email, (req.body || {}).stars)) {
            return res.status(400).json({ ok: false, error: "Elige de 1 a 5 estrellas." });
        }
        res.json({ ok: true, ...tools.rating(req.user.email) });
    });
}

module.exports = { createBadges, registerBadges, FOUNDER_UNTIL };
