// =====================================================
// PLANES DE PAGO, CUOTAS POR PLAN Y COBROS
//
// Proveedor de cobro: Lemon Squeezy (actúa como intermediario de venta,
// útil si Stripe no está disponible en tu país). Todo el estado
// (suscripciones, pagos, uso diario) se guarda en la base de datos.
//
// Sin LEMONSQUEEZY_* configurado, los planes funcionan igual pero solo se
// pueden activar manualmente desde el panel de admin (POST
// /api/billing/admin/grant), por ejemplo tras una transferencia.
// =====================================================

const crypto = require("crypto");
const { PLANS, PAID_PLAN_IDS, getPlan, effectivePlanId, publicPlans } = require("./plans");

const LS_API = "https://api.lemonsqueezy.com/v1";

function createBilling({ storage, env, appUrl }) {

    const API_KEY = (env.LEMONSQUEEZY_API_KEY || "").trim();
    const STORE_ID = (env.LEMONSQUEEZY_STORE_ID || "").trim();
    const WEBHOOK_SECRET = (env.LEMONSQUEEZY_WEBHOOK_SECRET || "").trim();
    const VARIANTS = {
        pro: (env.LEMONSQUEEZY_VARIANT_PRO || "").trim(),
        premium: (env.LEMONSQUEEZY_VARIANT_PREMIUM || "").trim()
    };
    const GLOBAL_LIMIT = parseInt(env.DAILY_LIMIT_GLOBAL, 10) > 0
        ? parseInt(env.DAILY_LIMIT_GLOBAL, 10) : 2000;

    const checkoutEnabled = Boolean(API_KEY && STORE_ID && VARIANTS.pro && VARIANTS.premium);
    const webhookEnabled = Boolean(WEBHOOK_SECRET);

    const planByVariant = {};
    for (const id of PAID_PLAN_IDS) {
        if (VARIANTS[id]) planByVariant[VARIANTS[id]] = id;
    }

    // ---------- Plan y cuotas ----------

    async function resolvePlan(user) {
        const email = String(user.email || "").toLowerCase();
        const subscription = await storage.getSubscription(email);
        const planId = effectivePlanId({ role: user.role, subscription });
        return { plan: getPlan(planId), subscription };
    }

    // Devuelve null si puede enviar un mensaje, o el texto del error.
    async function consumeMessage(user) {
        const email = String(user.email || "").toLowerCase();
        const { plan } = await resolvePlan(user);

        const used = await storage.getUsage(email, "messages");
        if (used >= plan.dailyMessages) {
            return plan.id === "free"
                ? "Alcanzaste tu límite diario del plan Gratis. Mejora a Pro o vuelve mañana."
                : "Alcanzaste tu límite diario de mensajes. Vuelve mañana.";
        }

        // El tope global solo protege tu API de usuarios del plan Gratis.
        if (plan.id === "free") {
            const ok = await storage.consumeUsage("__global__", "messages", GLOBAL_LIMIT);
            if (!ok) return "JARVIS alcanzó su límite diario de uso. Vuelve mañana o mejora tu plan.";
        }

        const ok = await storage.consumeUsage(email, "messages", plan.dailyMessages);
        return ok ? null : "Alcanzaste tu límite diario de mensajes. Vuelve mañana.";
    }

    // Mensajes usados / permitidos hoy (para el aviso "te quedan X").
    async function messageQuota(user) {
        const email = String(user.email || "").toLowerCase();
        const { plan } = await resolvePlan(user);
        const used = await storage.getUsage(email, "messages");
        return { used, max: plan.dailyMessages, left: Math.max(0, plan.dailyMessages - used), plan: plan.id };
    }

    async function refundMessage(user) {
        const { plan } = await resolvePlan(user);
        if (plan.id === "free") await storage.refundUsage("__global__", "messages");
        await storage.refundUsage(String(user.email || "").toLowerCase(), "messages");
    }

    // true si todavía puede hacer una búsqueda web.
    async function consumeSearch(user) {
        const email = String(user.email || "").toLowerCase();
        const { plan } = await resolvePlan(user);
        return storage.consumeUsage(email, "searches", plan.dailySearches);
    }

    // ---------- Lemon Squeezy ----------

    async function ls(path, options = {}) {
        const res = await fetch(LS_API + path, {
            ...options,
            headers: {
                Accept: "application/vnd.api+json",
                "Content-Type": "application/vnd.api+json",
                Authorization: "Bearer " + API_KEY,
                ...(options.headers || {})
            }
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
            const detail = json && json.errors && json.errors[0] && json.errors[0].detail;
            throw new Error("Lemon Squeezy " + res.status + (detail ? ": " + detail : ""));
        }
        return json;
    }

    function verifySignature(rawBody, signature) {
        if (!webhookEnabled || !signature) return false;
        const expected = crypto.createHmac("sha256", WEBHOOK_SECRET).update(rawBody).digest("hex");
        const a = Buffer.from(expected, "utf8");
        const b = Buffer.from(String(signature), "utf8");
        return a.length === b.length && crypto.timingSafeEqual(a, b);
    }

    // Traduce el estado de Lemon Squeezy al nuestro.
    function mapStatus(s) {
        if (s === "active" || s === "on_trial") return s;
        if (s === "cancelled") return "cancelled";   // sigue activa hasta ends_at
        return "inactive";                           // expired, past_due, paused, unpaid
    }

    async function handleWebhook(payload) {

        const event = payload && payload.meta && payload.meta.event_name;
        const custom = (payload && payload.meta && payload.meta.custom_data) || {};
        const data = payload && payload.data;
        const attrs = (data && data.attributes) || {};
        const email = String(custom.user_email || attrs.user_email || "").toLowerCase();

        if (!event || !data || !email) return;

        if (event.startsWith("subscription_payment_")) {
            // Factura de suscripción (pago correcto, fallido o reembolsado).
            const sub = await storage.getSubscription(email);
            await storage.recordPayment({
                email,
                plan: sub ? sub.plan : null,
                amountCents: attrs.total,
                currency: attrs.currency,
                provider: "lemonsqueezy",
                providerRef: String(data.id),
                event
            });
            return;
        }

        if (event.startsWith("subscription_")) {

            const plan = planByVariant[String(attrs.variant_id)];
            if (!plan) {
                console.error("Webhook: variante desconocida", attrs.variant_id);
                return;
            }

            const status = mapStatus(attrs.status);
            const end = attrs.ends_at || attrs.renews_at || null;

            // El aviso de una suscripción vieja no debe quitar la nueva.
            const current = await storage.getSubscription(email);
            const stale = current && current.active && current.providerSubId &&
                current.providerSubId !== String(data.id) &&
                status !== "active" && status !== "on_trial";

            if (!stale) {
                await storage.setSubscription(email, {
                    plan,
                    status,
                    provider: "lemonsqueezy",
                    providerSubId: String(data.id),
                    currentPeriodEnd: end
                });
            }

            await storage.recordPayment({
                email, plan, provider: "lemonsqueezy",
                providerRef: String(data.id) + ":" + (attrs.updated_at || Date.now()),
                event
            });
        }
    }

    // ---------- Rutas ----------

    function registerRoutes(app, { ensureAuth, express, adminOnly }) {

        const json = express.json({ limit: "20kb" });

        app.get("/api/plans", (req, res) => {
            res.set("Cache-Control", "no-store");
            res.json({ ok: true, plans: publicPlans(), checkout: checkoutEnabled });
        });

        app.get("/api/billing/me", ensureAuth, async (req, res) => {
            res.set("Cache-Control", "no-store");
            try {
                const email = req.user.email.toLowerCase();
                const { plan, subscription } = await resolvePlan(req.user);
                const [messages, searches, payments] = await Promise.all([
                    storage.getUsage(email, "messages"),
                    storage.getUsage(email, "searches"),
                    storage.listPayments(email, 10)
                ]);
                res.json({
                    ok: true,
                    plan: { id: plan.id, name: plan.name },
                    subscription: subscription && {
                        plan: subscription.plan,
                        provider: subscription.provider,
                        status: subscription.status,
                        active: subscription.active,
                        currentPeriodEnd: subscription.currentPeriodEnd
                    },
                    usage: {
                        messages, messagesMax: plan.dailyMessages,
                        searches, searchesMax: plan.dailySearches
                    },
                    payments,
                    checkout: checkoutEnabled
                });
            } catch (e) {
                console.error("billing/me:", e.message);
                res.status(500).json({ ok: false, error: "No se pudo leer tu plan." });
            }
        });

        app.post("/api/billing/checkout", ensureAuth, json, async (req, res) => {

            const planId = req.body && req.body.plan;

            if (!PAID_PLAN_IDS.includes(planId)) {
                return res.status(400).json({ ok: false, error: "Plan inválido." });
            }
            if (!checkoutEnabled) {
                return res.status(503).json({ ok: false, error: "Los pagos aún no están configurados." });
            }

            try {
                const email = req.user.email.toLowerCase();

                // Con una suscripción que se renueva, un segundo pago cobraría doble.
                const current = await storage.getSubscription(email);
                if (current && current.provider === "lemonsqueezy" &&
                    (current.status === "active" || current.status === "on_trial")) {
                    return res.status(409).json({ ok: false,
                        error: "Ya tienes una suscripción. Cambia de plan en \"Administrar suscripción\"." });
                }

                const out = await ls("/checkouts", {
                    method: "POST",
                    body: JSON.stringify({
                        data: {
                            type: "checkouts",
                            attributes: {
                                checkout_data: { email, custom: { user_email: email } },
                                product_options: { redirect_url: appUrl + "/?billing=ok" }
                            },
                            relationships: {
                                store: { data: { type: "stores", id: STORE_ID } },
                                variant: { data: { type: "variants", id: VARIANTS[planId] } }
                            }
                        }
                    })
                });
                res.json({ ok: true, url: out.data.attributes.url });
            } catch (e) {
                console.error("checkout:", e.message);
                res.status(502).json({ ok: false, error: "No se pudo crear el pago. Intenta más tarde." });
            }
        });

        // Enlace al portal del cliente (cambiar tarjeta, cancelar).
        app.post("/api/billing/portal", ensureAuth, json, async (req, res) => {
            try {
                const sub = await storage.getSubscription(req.user.email.toLowerCase());
                if (!checkoutEnabled || !sub || !sub.providerSubId || sub.provider !== "lemonsqueezy") {
                    return res.status(404).json({ ok: false, error: "No tienes una suscripción para administrar." });
                }
                const out = await ls("/subscriptions/" + encodeURIComponent(sub.providerSubId));
                res.json({ ok: true, url: out.data.attributes.urls.customer_portal });
            } catch (e) {
                console.error("portal:", e.message);
                res.status(502).json({ ok: false, error: "No se pudo abrir el portal." });
            }
        });

        // Webhook: cuerpo CRUDO para poder verificar la firma.
        app.post("/api/billing/webhook",
            express.raw({ type: "*/*", limit: "200kb" }),
            async (req, res) => {

                const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from("");

                if (!verifySignature(raw, req.get("X-Signature"))) {
                    return res.status(401).json({ ok: false });
                }

                try {
                    await handleWebhook(JSON.parse(raw.toString("utf8")));
                    res.json({ ok: true });
                } catch (e) {
                    console.error("webhook:", e.message);
                    // 500 hace que el proveedor reintente.
                    res.status(500).json({ ok: false });
                }
            });

        // Activación manual (transferencias, cortesías, soporte). Solo admin.
        app.post("/api/billing/admin/grant", ensureAuth, adminOnly, json, async (req, res) => {

            const b = req.body || {};
            const email = String(b.email || "").trim().toLowerCase();
            const days = Math.min(Math.max(parseInt(b.days, 10) || 30, 1), 3650);

            if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
                return res.status(400).json({ ok: false, error: "Correo inválido." });
            }

            if (b.plan === "free") {
                await storage.setSubscription(email, { plan: "pro", status: "inactive", provider: "manual" });
                return res.json({ ok: true, email, plan: "free" });
            }

            if (!PAID_PLAN_IDS.includes(b.plan)) {
                return res.status(400).json({ ok: false, error: "Plan inválido." });
            }

            const end = Date.now() + days * 24 * 60 * 60 * 1000;
            await storage.setSubscription(email, {
                plan: b.plan, status: "active", provider: "manual", currentPeriodEnd: end
            });
            await storage.recordPayment({
                email, plan: b.plan, provider: "manual",
                providerRef: "grant:" + Date.now(), event: "manual_grant"
            });
            res.json({ ok: true, email, plan: b.plan, until: new Date(end).toISOString() });
        });
    }

    return { registerRoutes, resolvePlan, refundMessage, consumeMessage, consumeSearch, messageQuota, checkoutEnabled };
}

module.exports = { createBilling };
