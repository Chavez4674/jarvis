// =====================================================
// PLANES DE PAGO, CUOTAS POR PLAN Y COBROS
//
// Proveedores de cobro (ambos actúan como intermediario de venta, útil si
// Stripe no está disponible en tu país):
//   - Paddle (PADDLE_*): acepta PayPal y tarjetas en el checkout.
//   - PayPal directo (PAYPAL_*): suscripciones de PayPal con tu propia cuenta
//     Business. Tú te encargas de los impuestos (PayPal no es intermediario).
//   - Lemon Squeezy (LEMONSQUEEZY_*): cierra el 31 de marzo de 2027. Se
//     mantiene para que las suscripciones que ya tienes sigan funcionando
//     hasta entonces. Los pagos NUEVOS van a Paddle si está configurado; si no,
//     a PayPal directo; y si tampoco, a Lemon Squeezy.
// Todo el estado (suscripciones, pagos, uso diario) se guarda en la base de datos.
//
// Sin PADDLE_* ni LEMONSQUEEZY_* configurado, los planes funcionan igual pero solo se
// pueden activar manualmente desde el panel de admin (POST
// /api/billing/admin/grant), por ejemplo tras una transferencia.
// =====================================================

const crypto = require("crypto");
const {
    PLANS, PAID_PLAN_IDS, getPlan, effectivePlanId, publicPlans,
    WINDOW_HOURS, WINDOW_MS, usageCost
} = require("./plans");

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

    const lsCheckoutEnabled = Boolean(API_KEY && STORE_ID && VARIANTS.pro && VARIANTS.premium);
    const webhookEnabled = Boolean(WEBHOOK_SECRET);

    // Paddle
    const PADDLE_KEY = (env.PADDLE_API_KEY || "").trim();
    const PADDLE_SECRET = (env.PADDLE_WEBHOOK_SECRET || "").trim();
    const PADDLE_API = String(env.PADDLE_ENV || "").trim().toLowerCase() === "sandbox"
        ? "https://sandbox-api.paddle.com" : "https://api.paddle.com";
    const PRICES = {
        pro: (env.PADDLE_PRICE_PRO || "").trim(),
        premium: (env.PADDLE_PRICE_PREMIUM || "").trim()
    };
    const paddleCheckoutEnabled = Boolean(PADDLE_KEY && PRICES.pro && PRICES.premium);
    const paddleWebhookEnabled = Boolean(PADDLE_SECRET);
    const PADDLE_TOLERANCE_SECONDS = 300;

    // PayPal directo (API de Suscripciones)
    const PP_ID = (env.PAYPAL_CLIENT_ID || "").trim();
    const PP_SECRET = (env.PAYPAL_CLIENT_SECRET || "").trim();
    const PP_WEBHOOK_ID = (env.PAYPAL_WEBHOOK_ID || "").trim();
    const PP_API = String(env.PAYPAL_ENV || "").trim().toLowerCase() === "sandbox"
        ? "https://api-m.sandbox.paypal.com" : "https://api-m.paypal.com";
    const PP_MANAGE_URL = (env.PAYPAL_MANAGE_URL || "https://www.paypal.com/myaccount/autopay/").trim();
    const PP_PLANS = {
        pro: (env.PAYPAL_PLAN_PRO || "").trim(),
        premium: (env.PAYPAL_PLAN_PREMIUM || "").trim()
    };
    const paypalCheckoutEnabled = Boolean(PP_ID && PP_SECRET && PP_PLANS.pro && PP_PLANS.premium);
    const paypalWebhookEnabled = Boolean(PP_ID && PP_SECRET && PP_WEBHOOK_ID);

    // PAYMENTS_PAUSED=true apaga solo los cobros NUEVOS (la app muestra "próxima
    // actualización"). Los avisos de pago y la gestión de las suscripciones que
    // ya existen siguen funcionando.
    const paymentsPaused = /^(1|true|yes|si|sí)$/i.test(String(env.PAYMENTS_PAUSED || "").trim());
    const COMING_SOON = "Los pagos llegarán en la próxima actualización.";

    // Orden de prioridad para los cobros nuevos: Paddle, PayPal directo, Lemon Squeezy.
    const checkoutEnabled = !paymentsPaused &&
        (paddleCheckoutEnabled || paypalCheckoutEnabled || lsCheckoutEnabled);

    // ¿Se pueden administrar suscripciones ya existentes? (independiente de la pausa)
    const manageEnabled = Boolean(PADDLE_KEY || (PP_ID && PP_SECRET) || lsCheckoutEnabled);

    const planByVariant = {};
    const planByPrice = {};
    const planByPaypalPlan = {};
    for (const id of PAID_PLAN_IDS) {
        if (VARIANTS[id]) planByVariant[VARIANTS[id]] = id;
        if (PRICES[id]) planByPrice[PRICES[id]] = id;
        if (PP_PLANS[id]) planByPaypalPlan[PP_PLANS[id]] = id;
    }

    // ---------- Plan y cuotas ----------

    async function resolvePlan(user) {
        const email = String(user.email || "").toLowerCase();
        const subscription = await storage.getSubscription(email);
        const planId = effectivePlanId({ role: user.role, subscription });
        return { plan: getPlan(planId), subscription };
    }

    // Uso por consumo con ventana de WINDOW_HOURS horas (ver plans.js).
    // Devuelve null si puede enviar un mensaje, o el texto del error.
    async function consumeMessage(user) {
        const email = String(user.email || "").toLowerCase();
        const { plan } = await resolvePlan(user);

        // La ventana arranca con el primer mensaje tras el último reinicio.
        const w = await storage.startWindow(email, WINDOW_MS);
        if (!plan.unlimited && w && w.used >= plan.usageBudget) {
            return plan.id === "free"
                ? "Llegaste al límite de uso del plan Gratis. Mejora tu plan o espera a que se restablezca."
                : "Llegaste a tu límite de uso. Espera a que se restablezca.";
        }

        // El tope global solo protege tu API de usuarios del plan Gratis.
        if (plan.id === "free") {
            const ok = await storage.consumeUsage("__global__", "messages", GLOBAL_LIMIT);
            if (!ok) return "JARVIS alcanzó su límite diario de uso. Vuelve mañana o mejora tu plan.";
        }

        // Contador de mensajes del día: solo estadística (panel de admin), no limita.
        await storage.consumeUsage(email, "messages", Number.MAX_SAFE_INTEGER);
        return null;
    }

    // Estado público del uso: solo porcentaje y hora de reinicio (nunca "te quedan X").
    function quotaFrom(plan, w, now = Date.now()) {
        // Plan ilimitado (Ultra Max): nunca se llena ni tiene hora de reinicio.
        if (plan.unlimited) {
            return { percent: 0, limited: false, plan: plan.id, resetAt: null,
                     windowHours: WINDOW_HOURS, unlimited: true };
        }
        const active = Boolean(w) && now - w.start < WINDOW_MS;
        const used = active ? w.used : 0;
        return {
            percent: Math.min(100, Math.round(used * 100 / plan.usageBudget)),
            limited: used >= plan.usageBudget,
            plan: plan.id,
            resetAt: active ? w.start + WINDOW_MS : null,   // null: empieza con el próximo mensaje
            windowHours: WINDOW_HOURS
        };
    }

    async function messageQuota(user) {
        const email = String(user.email || "").toLowerCase();
        const { plan } = await resolvePlan(user);
        return quotaFrom(plan, await storage.getWindow(email));
    }

    // Cobra lo que de verdad gastó el mensaje, ya con la respuesta.
    // usage = { inputTokens, outputTokens, images, toolCalls, modelTier }
    async function recordUsage(user, usage) {
        const email = String(user.email || "").toLowerCase();
        const { plan } = await resolvePlan(user);
        // Ilimitado: no se acumula nada (y evita desbordar la columna INTEGER).
        if (plan.unlimited) return quotaFrom(plan, null);
        const w = await storage.addWindowUsage(email, usageCost(usage), WINDOW_MS);
        return quotaFrom(plan, w);
    }

    // La IA falló: no se cobró consumo, solo se devuelven los contadores del día.
    async function refundMessage(user) {
        const { plan } = await resolvePlan(user);
        if (plan.id === "free") await storage.refundUsage("__global__", "messages");
        await storage.refundUsage(String(user.email || "").toLowerCase(), "messages");
    }

    // true si todavía puede hacer una búsqueda web.
    // El límite se reinicia cada WINDOW_HOURS horas desde la primera búsqueda
    // (no a medianoche). El plan ilimitado nunca se bloquea.
    async function consumeSearch(user) {
        const email = String(user.email || "").toLowerCase();
        const { plan } = await resolvePlan(user);

        if (!plan.unlimited) {
            const r = await storage.consumeSearchWindow(email, plan.windowSearches, WINDOW_MS);
            if (!r.ok) return false;
        }

        // Contador del día: solo estadística (panel de admin), no limita.
        await storage.consumeUsage(email, "searches", Number.MAX_SAFE_INTEGER);
        return true;
    }

    // Estado de las búsquedas de la ventana vigente (para "Mi plan").
    function searchStateFrom(plan, w, now = Date.now()) {
        if (plan.unlimited) {
            return { searches: 0, searchesMax: null, searchesUnlimited: true, searchesResetAt: null };
        }
        const active = Boolean(w) && now - w.start < WINDOW_MS;
        return {
            searches: active ? w.used : 0,
            searchesMax: plan.windowSearches,
            searchesUnlimited: false,
            searchesResetAt: active ? w.start + WINDOW_MS : null
        };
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

    // ---------- Paddle ----------

    async function paddle(path, options = {}) {
        const res = await fetch(PADDLE_API + path, {
            ...options,
            headers: {
                "Content-Type": "application/json",
                Authorization: "Bearer " + PADDLE_KEY,
                ...(options.headers || {})
            }
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
            const detail = json && json.error && json.error.detail;
            throw new Error("Paddle " + res.status + (detail ? ": " + detail : ""));
        }
        return json;
    }

    // Cabecera: "ts=1671552777;h1=<hex>". Se firma "{ts}:{cuerpo crudo}" con HMAC-SHA256.
    function verifyPaddleSignature(rawBody, header) {
        if (!paddleWebhookEnabled || !header) return false;

        let ts = "";
        const signatures = [];
        for (const part of String(header).split(";")) {
            const i = part.indexOf("=");
            if (i < 0) continue;
            const key = part.slice(0, i).trim();
            const value = part.slice(i + 1).trim();
            if (key === "ts") ts = value;
            if (key === "h1") signatures.push(value);
        }
        if (!/^\d+$/.test(ts) || signatures.length === 0) return false;

        // Evita que alguien reenvíe un webhook viejo capturado.
        if (Math.abs(Date.now() / 1000 - Number(ts)) > PADDLE_TOLERANCE_SECONDS) return false;

        const expected = Buffer.from(
            crypto.createHmac("sha256", PADDLE_SECRET)
                .update(ts + ":" + rawBody.toString("utf8"))
                .digest("hex"), "utf8");

        // Durante una rotación de clave Paddle puede mandar más de un h1.
        return signatures.some(sig => {
            const b = Buffer.from(sig, "utf8");
            return b.length === expected.length && crypto.timingSafeEqual(expected, b);
        });
    }

    // Estado de Paddle -> el nuestro. Una cancelación programada sigue activa
    // hasta que termina el periodo ya pagado.
    function mapPaddleStatus(data) {
        const s = data.status;
        const change = data.scheduled_change;
        if (s === "active" && change && change.action === "cancel") return "cancelled";
        if (s === "active") return "active";
        if (s === "trialing") return "on_trial";
        return "inactive";   // canceled, past_due, paused
    }

    // El correo viaja en custom_data; si faltara, se pide al cliente en Paddle.
    async function paddleEmail(data) {
        const custom = (data && data.custom_data) || {};
        const direct = String(custom.user_email || "").toLowerCase();
        if (direct) return direct;
        if (!data || !data.customer_id || !PADDLE_KEY) return "";
        const out = await paddle("/customers/" + encodeURIComponent(data.customer_id));
        return String((out.data && out.data.email) || "").toLowerCase();
    }

    async function handlePaddleWebhook(payload) {

        const event = payload && payload.event_type;
        const data = payload && payload.data;
        if (!event || !data) return;

        if (event === "transaction.completed" || event === "transaction.payment_failed") {
            const email = await paddleEmail(data);
            if (!email) return;
            const sub = await storage.getSubscription(email);
            const total = data.details && data.details.totals && data.details.totals.grand_total;
            await storage.recordPayment({
                email,
                plan: sub ? sub.plan : null,
                amountCents: total !== undefined ? parseInt(total, 10) : undefined,
                currency: data.currency_code,
                provider: "paddle",
                providerRef: String(data.id),
                event
            });
            return;
        }

        if (event.startsWith("subscription.")) {

            const email = await paddleEmail(data);
            if (!email) return;

            const item = data.items && data.items[0];
            const priceId = item && item.price && item.price.id;
            const plan = planByPrice[String(priceId)];
            if (!plan) {
                console.error("Webhook Paddle: precio desconocido", priceId);
                return;
            }

            const status = mapPaddleStatus(data);
            const change = data.scheduled_change;
            const end = (change && change.action === "cancel" && change.effective_at) ||
                (data.current_billing_period && data.current_billing_period.ends_at) ||
                data.next_billed_at || null;

            // El aviso de una suscripción vieja no debe quitar la nueva.
            const current = await storage.getSubscription(email);
            const stale = current && current.active && current.providerSubId &&
                current.providerSubId !== String(data.id) &&
                status !== "active" && status !== "on_trial";

            if (!stale) {
                await storage.setSubscription(email, {
                    plan,
                    status,
                    provider: "paddle",
                    providerSubId: String(data.id),
                    currentPeriodEnd: end
                });
            }

            await storage.recordPayment({
                email, plan, provider: "paddle",
                providerRef: String(data.id) + ":" + (payload.occurred_at || payload.event_id || Date.now()),
                event
            });
        }
    }

    // ---------- PayPal directo ----------

    let ppToken = null;
    let ppTokenExp = 0;

    async function paypalToken() {
        if (ppToken && Date.now() < ppTokenExp - 60000) return ppToken;
        const res = await fetch(PP_API + "/v1/oauth2/token", {
            method: "POST",
            headers: {
                Authorization: "Basic " + Buffer.from(PP_ID + ":" + PP_SECRET).toString("base64"),
                "Content-Type": "application/x-www-form-urlencoded"
            },
            body: "grant_type=client_credentials"
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json.access_token) throw new Error("PayPal auth " + res.status);
        ppToken = json.access_token;
        ppTokenExp = Date.now() + (Number(json.expires_in) || 300) * 1000;
        return ppToken;
    }

    async function paypal(path, options = {}) {
        const token = await paypalToken();
        const res = await fetch(PP_API + path, {
            ...options,
            headers: {
                "Content-Type": "application/json",
                Authorization: "Bearer " + token,
                ...(options.headers || {})
            }
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
            throw new Error("PayPal " + res.status + (json && json.message ? ": " + json.message : ""));
        }
        return json;
    }

    // PayPal no usa un secreto compartido: se le pregunta a PayPal si la firma es
    // válida. El evento se manda tal cual llegó (no re-serializado) para no
    // alterar los bytes firmados.
    async function verifyPaypalWebhook(rawBody, req) {
        if (!paypalWebhookEnabled) return false;
        const hdr = n => req.get(n) || "";
        const body = '{"auth_algo":' + JSON.stringify(hdr("PAYPAL-AUTH-ALGO")) +
            ',"cert_url":' + JSON.stringify(hdr("PAYPAL-CERT-URL")) +
            ',"transmission_id":' + JSON.stringify(hdr("PAYPAL-TRANSMISSION-ID")) +
            ',"transmission_sig":' + JSON.stringify(hdr("PAYPAL-TRANSMISSION-SIG")) +
            ',"transmission_time":' + JSON.stringify(hdr("PAYPAL-TRANSMISSION-TIME")) +
            ',"webhook_id":' + JSON.stringify(PP_WEBHOOK_ID) +
            ',"webhook_event":' + rawBody.toString("utf8") + "}";
        const out = await paypal("/v1/notifications/verify-webhook-signature", { method: "POST", body });
        return out.verification_status === "SUCCESS";
    }

    // Como en los otros proveedores, el estado real se lee de PayPal y no del
    // cuerpo del aviso: el webhook solo dice "algo cambió en esta suscripción".
    async function handlePaypalWebhook(payload) {

        const event = payload && payload.event_type;
        const r = (payload && payload.resource) || {};
        if (!event) return;

        let subId = null;
        if (event.startsWith("BILLING.SUBSCRIPTION.")) subId = r.id;
        else if (event.startsWith("PAYMENT.SALE.")) subId = r.billing_agreement_id;
        if (!subId) return;

        const sub = await paypal("/v1/billing/subscriptions/" + encodeURIComponent(subId));
        const email = String(sub.custom_id || "").toLowerCase();
        if (!email) return;

        const plan = planByPaypalPlan[String(sub.plan_id)];
        if (!plan) {
            console.error("Webhook PayPal: plan desconocido", sub.plan_id);
            return;
        }

        const providerSubId = String(sub.id || subId);
        const next = sub.billing_info && sub.billing_info.next_billing_time;
        const current = await storage.getSubscription(email);

        let status = null, end = null;

        if (sub.status === "ACTIVE") {
            status = "active"; end = next || null;
        } else if (sub.status === "CANCELLED") {
            // PayPal corta el cobro al cancelar; el periodo ya pagado se respeta.
            const kept = current && current.providerSubId === providerSubId ? current.currentPeriodEnd : null;
            const until = kept || (next ? new Date(next).getTime() : null);
            if (until && until > Date.now()) { status = "cancelled"; end = until; }
            else { status = "inactive"; }
        } else if (sub.status === "SUSPENDED" || sub.status === "EXPIRED") {
            status = "inactive";
        }
        // APPROVAL_PENDING / APPROVED: todavía no pagó, no se cambia nada.

        if (status) {
            // El aviso de una suscripción vieja no debe quitar la nueva.
            const stale = current && current.active && current.providerSubId &&
                current.providerSubId !== providerSubId &&
                status !== "active" && status !== "on_trial";

            if (!stale) {
                await storage.setSubscription(email, {
                    plan, status, provider: "paypal", providerSubId, currentPeriodEnd: end
                });
            }
        }

        if (event.startsWith("PAYMENT.SALE.")) {
            const total = r.amount && r.amount.total;
            await storage.recordPayment({
                email, plan, provider: "paypal",
                amountCents: total !== undefined ? Math.round(parseFloat(total) * 100) : undefined,
                currency: r.amount && r.amount.currency,
                providerRef: String(r.id),
                event
            });
        } else {
            await storage.recordPayment({
                email, plan, provider: "paypal",
                providerRef: providerSubId + ":" + (payload.id || payload.create_time || Date.now()),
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
                const [win, searchWin, payments] = await Promise.all([
                    storage.getWindow(email),
                    storage.getSearchWindow(email),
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
                        ...quotaFrom(plan, win),
                        ...searchStateFrom(plan, searchWin)
                    },
                    payments,
                    checkout: checkoutEnabled,
                    manage: manageEnabled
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
                return res.status(503).json({ ok: false, error: COMING_SOON });
            }

            try {
                const email = req.user.email.toLowerCase();

                // Con una suscripción que se renueva, un segundo pago cobraría doble.
                const current = await storage.getSubscription(email);
                if (current && ["lemonsqueezy", "paddle", "paypal"].includes(current.provider) &&
                    (current.status === "active" || current.status === "on_trial")) {
                    return res.status(409).json({ ok: false,
                        error: "Ya tienes una suscripción. Cambia de plan en \"Administrar suscripción\"." });
                }

                // Paddle tiene prioridad: Lemon Squeezy ya no acepta cobros nuevos tras su cierre.
                if (paddleCheckoutEnabled) {
                    const out = await paddle("/transactions", {
                        method: "POST",
                        body: JSON.stringify({
                            items: [{ price_id: PRICES[planId], quantity: 1 }],
                            custom_data: { user_email: email }
                        })
                    });
                    const url = out.data && out.data.checkout && out.data.checkout.url;
                    if (!url) throw new Error("Paddle no devolvió la URL del checkout (¿falta el 'default payment link'?)");
                    return res.json({ ok: true, url });
                }

                if (paypalCheckoutEnabled) {
                    const out = await paypal("/v1/billing/subscriptions", {
                        method: "POST",
                        headers: { Prefer: "return=representation" },
                        body: JSON.stringify({
                            plan_id: PP_PLANS[planId],
                            custom_id: email,
                            application_context: {
                                brand_name: "JARVIS",
                                user_action: "SUBSCRIBE_NOW",
                                shipping_preference: "NO_SHIPPING",
                                return_url: appUrl + "/?billing=ok",
                                cancel_url: appUrl + "/?billing=cancel"
                            }
                        })
                    });
                    const approve = (out.links || []).find(l => l.rel === "approve");
                    if (!approve || !approve.href) throw new Error("PayPal no devolvió el enlace de aprobación");
                    return res.json({ ok: true, url: approve.href });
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
                if (!sub || !sub.providerSubId) {
                    return res.status(404).json({ ok: false, error: "No tienes una suscripción para administrar." });
                }

                if (sub.provider === "paddle" && PADDLE_KEY) {
                    const s = await paddle("/subscriptions/" + encodeURIComponent(sub.providerSubId));
                    const portal = await paddle(
                        "/customers/" + encodeURIComponent(s.data.customer_id) + "/portal-sessions", {
                            method: "POST",
                            body: JSON.stringify({ subscription_ids: [sub.providerSubId] })
                        });
                    return res.json({ ok: true, url: portal.data.urls.general.overview });
                }

                // PayPal no tiene portal propio: el cliente administra o cancela
                // desde "Pagos automáticos" en su cuenta de PayPal.
                if (sub.provider === "paypal") {
                    return res.json({ ok: true, url: PP_MANAGE_URL });
                }

                if (sub.provider === "lemonsqueezy" && lsCheckoutEnabled) {
                    const out = await ls("/subscriptions/" + encodeURIComponent(sub.providerSubId));
                    return res.json({ ok: true, url: out.data.attributes.urls.customer_portal });
                }

                res.status(404).json({ ok: false, error: "No tienes una suscripción para administrar." });
            } catch (e) {
                console.error("portal:", e.message);
                res.status(502).json({ ok: false, error: "No se pudo abrir el portal." });
            }
        });

        // Webhook (misma URL para los tres proveedores): cuerpo CRUDO para
        // poder verificar la firma. Paddle manda "Paddle-Signature", PayPal
        // manda "PAYPAL-TRANSMISSION-SIG" y Lemon Squeezy manda "X-Signature".
        app.post("/api/billing/webhook",
            express.raw({ type: "*/*", limit: "200kb" }),
            async (req, res) => {

                const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from("");
                const isPaddle = Boolean(req.get("Paddle-Signature"));
                const isPaypal = !isPaddle && Boolean(req.get("PAYPAL-TRANSMISSION-SIG"));

                try {
                    let valid;
                    if (isPaddle) valid = verifyPaddleSignature(raw, req.get("Paddle-Signature"));
                    else if (isPaypal) valid = await verifyPaypalWebhook(raw, req);
                    else valid = verifySignature(raw, req.get("X-Signature"));

                    if (!valid) return res.status(401).json({ ok: false });

                    const payload = JSON.parse(raw.toString("utf8"));
                    if (isPaddle) await handlePaddleWebhook(payload);
                    else if (isPaypal) await handlePaypalWebhook(payload);
                    else await handleWebhook(payload);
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

    return {
        registerRoutes, resolvePlan, refundMessage, consumeMessage, recordUsage,
        consumeSearch, messageQuota, checkoutEnabled
    };
}

module.exports = { createBilling };
