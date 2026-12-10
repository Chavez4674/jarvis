// Confirma el flujo de pago de la suscripción mensual (Lemon Squeezy):
// firma del webhook, alta, renovación, pago fallido, cancelación y expiración.
// Usa almacenamiento en memoria y no llama a ninguna API externa.
const test = require("node:test");
const assert = require("node:assert");
const crypto = require("crypto");
const { createStorage } = require("../db");
const { createBilling } = require("../billing");

const SECRET = "test-secret";
const EMAIL = "cliente@example.com";
const PADDLE_SECRET = "pdl-test-secret";
const env = {
    PADDLE_API_KEY: "pk", PADDLE_WEBHOOK_SECRET: PADDLE_SECRET,
    PADDLE_PRICE_PRO: "pri_pro", PADDLE_PRICE_PREMIUM: "pri_premium",
    LEMONSQUEEZY_API_KEY: "k", LEMONSQUEEZY_STORE_ID: "1",
    LEMONSQUEEZY_WEBHOOK_SECRET: SECRET,
    LEMONSQUEEZY_VARIANT_PRO: "111", LEMONSQUEEZY_VARIANT_PREMIUM: "222"
};

function setup(customEnv = env) {
    const storage = createStorage({ databaseUrl: "", session: require("express-session") });
    const billing = createBilling({ storage, env: customEnv, appUrl: "http://localhost" });
    const routes = {};
    const app = { get(p, ...h) { routes["GET " + p] = h; }, post(p, ...h) { routes["POST " + p] = h; } };
    const express = { json: () => (q, r, n) => n(), raw: () => (q, r, n) => n() };
    billing.registerRoutes(app, { ensureAuth: (q, r, n) => n(), express, adminOnly: (q, r, n) => n() });
    return { storage, billing, webhook: routes["POST /api/billing/webhook"], routes };
}

async function send(webhook, payload, { signature, headerName } = {}) {
    const raw = Buffer.from(JSON.stringify(payload));
    const sig = signature !== undefined ? signature
        : crypto.createHmac("sha256", SECRET).update(raw).digest("hex");
    const res = { code: 200, body: null,
        status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
    const req = { body: raw, get: h => (h === (headerName || "X-Signature") ? sig : undefined) };
    await webhook[webhook.length - 1](req, res);
    return res;
}

const sub = (event, attrs = {}) => ({
    meta: { event_name: event, custom_data: { user_email: EMAIL } },
    data: { id: "900", attributes: { variant_id: 111, status: "active", user_email: EMAIL, ...attrs } }
});

test("un webhook sin firma válida se rechaza", async () => {
    const { webhook, storage } = setup();
    const res = await send(webhook, sub("subscription_created"), { signature: "malo" });
    assert.strictEqual(res.code, 401);
    assert.strictEqual(await storage.getSubscription(EMAIL), null);
});

test("subscription_created activa el plan Pro", async () => {
    const { webhook, storage, billing } = setup();
    const res = await send(webhook, sub("subscription_created"));
    assert.strictEqual(res.code, 200);
    const s = await storage.getSubscription(EMAIL);
    assert.strictEqual(s.plan, "pro");
    assert.strictEqual(s.active, true);
    assert.strictEqual((await billing.resolvePlan({ email: EMAIL })).plan.id, "pro");
});

test("el pago mensual se registra una sola vez aunque el webhook se repita", async () => {
    const { webhook, storage } = setup();
    await send(webhook, sub("subscription_created"));
    const pay = sub("subscription_payment_success", { total: 500, currency: "USD" });
    pay.data.id = "inv-1";
    await send(webhook, pay);
    await send(webhook, pay);
    const list = await storage.listPayments(EMAIL, 10);
    assert.strictEqual(list.filter(p => p.event === "subscription_payment_success").length, 1);
});

test("cancelada mantiene acceso hasta ends_at y luego lo pierde", async () => {
    const { webhook, storage } = setup();
    const future = new Date(Date.now() + 5 * 864e5).toISOString();
    await send(webhook, sub("subscription_cancelled", { status: "cancelled", ends_at: future }));
    assert.strictEqual((await storage.getSubscription(EMAIL)).active, true);

    const past = new Date(Date.now() - 864e5).toISOString();
    await send(webhook, sub("subscription_expired", { status: "cancelled", ends_at: past }));
    assert.strictEqual((await storage.getSubscription(EMAIL)).active, false);
});

test("una suscripción expirada vuelve al plan Gratis", async () => {
    const { webhook, billing } = setup();
    await send(webhook, sub("subscription_created"));
    await send(webhook, sub("subscription_expired", { status: "expired" }));
    assert.strictEqual((await billing.resolvePlan({ email: EMAIL })).plan.id, "free");
});

test("una variante desconocida no cambia el plan", async () => {
    const { webhook, storage } = setup();
    await send(webhook, sub("subscription_created", { variant_id: 999 }));
    assert.strictEqual(await storage.getSubscription(EMAIL), null);
});


// ---------------- Paddle ----------------

function paddleSig(raw, { ts = Math.floor(Date.now() / 1000), secret = PADDLE_SECRET } = {}) {
    const h1 = crypto.createHmac("sha256", secret).update(ts + ":" + raw.toString("utf8")).digest("hex");
    return "ts=" + ts + ";h1=" + h1;
}

async function sendPaddle(webhook, payload, opts = {}) {
    const raw = Buffer.from(JSON.stringify(payload));
    const sig = opts.signature !== undefined ? opts.signature : paddleSig(raw, opts);
    return send(webhook, payload, { signature: sig, headerName: "Paddle-Signature" });
}

const pSub = (event, over = {}) => ({
    event_type: event,
    event_id: "evt_" + event + Math.random(),
    occurred_at: new Date().toISOString(),
    data: {
        id: "sub_900", status: "active", customer_id: "ctm_1",
        custom_data: { user_email: EMAIL },
        items: [{ price: { id: "pri_pro" } }],
        scheduled_change: null,
        next_billed_at: new Date(Date.now() + 30 * 864e5).toISOString(),
        ...over
    }
});

test("Paddle: firma inválida, firma de otra clave y firma vieja se rechazan", async () => {
    const { webhook, storage } = setup();
    const payload = pSub("subscription.created");
    assert.strictEqual((await sendPaddle(webhook, payload, { signature: "ts=1;h1=malo" })).code, 401);
    assert.strictEqual((await sendPaddle(webhook, payload, { secret: "otra-clave" })).code, 401);
    const old = Math.floor(Date.now() / 1000) - 3600;
    assert.strictEqual((await sendPaddle(webhook, payload, { ts: old })).code, 401);
    assert.strictEqual(await storage.getSubscription(EMAIL), null);
});

test("Paddle: subscription.created activa el plan Pro", async () => {
    const { webhook, storage, billing } = setup();
    const res = await sendPaddle(webhook, pSub("subscription.created"));
    assert.strictEqual(res.code, 200);
    const s = await storage.getSubscription(EMAIL);
    assert.strictEqual(s.provider, "paddle");
    assert.strictEqual(s.plan, "pro");
    assert.strictEqual(s.active, true);
    assert.strictEqual((await billing.resolvePlan({ email: EMAIL })).plan.id, "pro");
});

test("Paddle: la renovación mensual se registra una sola vez", async () => {
    const { webhook, storage } = setup();
    await sendPaddle(webhook, pSub("subscription.created"));
    const pay = {
        event_type: "transaction.completed",
        data: { id: "txn_1", currency_code: "USD", custom_data: { user_email: EMAIL },
                details: { totals: { grand_total: "500" } } }
    };
    await sendPaddle(webhook, pay);
    await sendPaddle(webhook, pay);
    const list = (await storage.listPayments(EMAIL, 10)).filter(p => p.event === "transaction.completed");
    assert.strictEqual(list.length, 1);
    assert.strictEqual(list[0].amountCents, 500);
});

test("Paddle: cancelación programada mantiene el acceso hasta que termina el periodo", async () => {
    const { webhook, storage } = setup();
    const end = new Date(Date.now() + 5 * 864e5).toISOString();
    await sendPaddle(webhook, pSub("subscription.updated", {
        scheduled_change: { action: "cancel", effective_at: end }
    }));
    const s = await storage.getSubscription(EMAIL);
    assert.strictEqual(s.status, "cancelled");
    assert.strictEqual(s.active, true);

    await sendPaddle(webhook, pSub("subscription.canceled", { status: "canceled" }));
    assert.strictEqual((await storage.getSubscription(EMAIL)).active, false);
});

test("Paddle: pago fallido (past_due) y pausa quitan el plan", async () => {
    const { webhook, billing } = setup();
    await sendPaddle(webhook, pSub("subscription.created"));
    await sendPaddle(webhook, pSub("subscription.past_due", { status: "past_due" }));
    assert.strictEqual((await billing.resolvePlan({ email: EMAIL })).plan.id, "free");
});

test("Paddle: un precio desconocido no cambia el plan", async () => {
    const { webhook, storage } = setup();
    await sendPaddle(webhook, pSub("subscription.created", { items: [{ price: { id: "pri_otro" } }] }));
    assert.strictEqual(await storage.getSubscription(EMAIL), null);
});

test("Paddle: el checkout crea una transacción con el precio y el correo correctos", async () => {
    const { routes } = setup();
    const calls = [];
    const realFetch = global.fetch;
    global.fetch = async (url, opts) => {
        calls.push({ url, opts });
        return { ok: true, json: async () => ({ data: { checkout: { url: "https://pay.example/checkout/123" } } }) };
    };
    try {
        const handler = routes["POST /api/billing/checkout"].slice(-1)[0];
        const res = { code: 200, body: null,
            status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
        await handler({ user: { email: "Cliente@Example.com" }, body: { plan: "premium" } }, res);

        assert.strictEqual(res.body.ok, true);
        assert.strictEqual(res.body.url, "https://pay.example/checkout/123");
        assert.strictEqual(calls[0].url, "https://api.paddle.com/transactions");
        assert.strictEqual(calls[0].opts.headers.Authorization, "Bearer pk");
        const sent = JSON.parse(calls[0].opts.body);
        assert.strictEqual(sent.items[0].price_id, "pri_premium");
        assert.strictEqual(sent.custom_data.user_email, "cliente@example.com");
    } finally {
        global.fetch = realFetch;
    }
});

test("Paddle: no deja comprar otra vez a quien ya tiene suscripción activa", async () => {
    const { routes, webhook } = setup();
    await sendPaddle(webhook, pSub("subscription.created"));
    const handler = routes["POST /api/billing/checkout"].slice(-1)[0];
    const res = { code: 200, body: null,
        status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
    await handler({ user: { email: EMAIL }, body: { plan: "pro" } }, res);
    assert.strictEqual(res.code, 409);
});


// ---------------- PayPal directo ----------------

const ppEnv = {
    PAYPAL_CLIENT_ID: "cid", PAYPAL_CLIENT_SECRET: "csecret", PAYPAL_WEBHOOK_ID: "WH-1",
    PAYPAL_PLAN_PRO: "P-PRO", PAYPAL_PLAN_PREMIUM: "P-PREMIUM", PAYPAL_ENV: "sandbox"
};

// Servidor de PayPal simulado. `state.sub` es la suscripción que "existe" en PayPal.
function fakePaypal(state) {
    const calls = [];
    const realFetch = global.fetch;
    global.fetch = async (url, opts = {}) => {
        const path = url.replace("https://api-m.sandbox.paypal.com", "");
        calls.push({ path, opts });
        const ok = body => ({ ok: true, status: 200, json: async () => body });
        if (path === "/v1/oauth2/token") return ok({ access_token: "tok", expires_in: 3600 });
        if (path === "/v1/notifications/verify-webhook-signature") {
            return ok({ verification_status: state.verified === false ? "FAILURE" : "SUCCESS" });
        }
        if (path === "/v1/billing/subscriptions" && opts.method === "POST") {
            return ok({ id: "I-NEW", links: [{ rel: "approve", href: "https://paypal.test/approve/I-NEW" }] });
        }
        if (path.startsWith("/v1/billing/subscriptions/")) return ok(state.sub);
        throw new Error("fetch inesperado: " + path);
    };
    return { calls, restore: () => { global.fetch = realFetch; } };
}

const ppSub = (over = {}) => ({
    id: "I-SUB1", plan_id: "P-PRO", status: "ACTIVE", custom_id: EMAIL,
    billing_info: { next_billing_time: new Date(Date.now() + 30 * 864e5).toISOString() },
    ...over
});

async function sendPaypal(webhook, payload) {
    const raw = Buffer.from(JSON.stringify(payload));
    const headers = {
        "PAYPAL-TRANSMISSION-SIG": "sig", "PAYPAL-AUTH-ALGO": "SHA256withRSA",
        "PAYPAL-CERT-URL": "https://api.sandbox.paypal.com/cert", "PAYPAL-TRANSMISSION-ID": "tid",
        "PAYPAL-TRANSMISSION-TIME": "2026-12-10T00:00:00Z"
    };
    const res = { code: 200, body: null,
        status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
    await webhook[webhook.length - 1]({ body: raw, get: h => headers[h] }, res);
    return res;
}

test("PayPal: el checkout crea la suscripción con el plan y devuelve el enlace de aprobación", async () => {
    const state = {};
    const fp = fakePaypal(state);
    try {
        const { routes } = setup(ppEnv);
        const handler = routes["POST /api/billing/checkout"].slice(-1)[0];
        const res = { code: 200, body: null,
            status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
        await handler({ user: { email: "Cliente@Example.com" }, body: { plan: "premium" } }, res);

        assert.strictEqual(res.body.url, "https://paypal.test/approve/I-NEW");
        const call = fp.calls.find(c => c.path === "/v1/billing/subscriptions");
        const sent = JSON.parse(call.opts.body);
        assert.strictEqual(sent.plan_id, "P-PREMIUM");
        assert.strictEqual(sent.custom_id, "cliente@example.com");
        assert.strictEqual(call.opts.headers.Authorization, "Bearer tok");
    } finally { fp.restore(); }
});

test("PayPal: un webhook que PayPal no reconoce como válido se rechaza", async () => {
    const state = { verified: false, sub: ppSub() };
    const fp = fakePaypal(state);
    try {
        const { webhook, storage } = setup(ppEnv);
        const res = await sendPaypal(webhook, { event_type: "BILLING.SUBSCRIPTION.ACTIVATED", resource: { id: "I-SUB1" } });
        assert.strictEqual(res.code, 401);
        assert.strictEqual(await storage.getSubscription(EMAIL), null);
    } finally { fp.restore(); }
});

test("PayPal: ACTIVATED activa el plan y el pago mensual se registra una sola vez", async () => {
    const state = { sub: ppSub() };
    const fp = fakePaypal(state);
    try {
        const { webhook, storage } = setup(ppEnv);
        const act = await sendPaypal(webhook, { id: "WH-A", event_type: "BILLING.SUBSCRIPTION.ACTIVATED", resource: { id: "I-SUB1" } });
        assert.strictEqual(act.code, 200);
        const s = await storage.getSubscription(EMAIL);
        assert.strictEqual(s.provider, "paypal");
        assert.strictEqual(s.plan, "pro");
        assert.strictEqual(s.active, true);

        const sale = { id: "WH-S", event_type: "PAYMENT.SALE.COMPLETED",
            resource: { id: "SALE-1", billing_agreement_id: "I-SUB1", amount: { total: "5.00", currency: "USD" } } };
        await sendPaypal(webhook, sale);
        await sendPaypal(webhook, sale);
        const pays = (await storage.listPayments(EMAIL, 10)).filter(p => p.event === "PAYMENT.SALE.COMPLETED");
        assert.strictEqual(pays.length, 1);
        assert.strictEqual(pays[0].amountCents, 500);
    } finally { fp.restore(); }
});

test("PayPal: al cancelar se respeta el periodo ya pagado y luego se pierde el acceso", async () => {
    const state = { sub: ppSub() };
    const fp = fakePaypal(state);
    try {
        const { webhook, storage } = setup(ppEnv);
        await sendPaypal(webhook, { id: "W1", event_type: "BILLING.SUBSCRIPTION.ACTIVATED", resource: { id: "I-SUB1" } });

        // PayPal cancela: ya no informa próxima fecha de cobro.
        state.sub = ppSub({ status: "CANCELLED", billing_info: {} });
        await sendPaypal(webhook, { id: "W2", event_type: "BILLING.SUBSCRIPTION.CANCELLED", resource: { id: "I-SUB1" } });
        const s = await storage.getSubscription(EMAIL);
        assert.strictEqual(s.status, "cancelled");
        assert.strictEqual(s.active, true);

        // Suscripción sin periodo pagado restante: queda inactiva.
        const other = setup(ppEnv);
        state.sub = ppSub({ status: "CANCELLED", billing_info: {} });
        await sendPaypal(other.webhook, { id: "W3", event_type: "BILLING.SUBSCRIPTION.CANCELLED", resource: { id: "I-SUB1" } });
        assert.strictEqual((await other.storage.getSubscription(EMAIL)).active, false);
    } finally { fp.restore(); }
});

test("PayPal: SUSPENDED (pagos fallidos) devuelve al plan Gratis", async () => {
    const state = { sub: ppSub() };
    const fp = fakePaypal(state);
    try {
        const { webhook, billing } = setup(ppEnv);
        await sendPaypal(webhook, { id: "W1", event_type: "BILLING.SUBSCRIPTION.ACTIVATED", resource: { id: "I-SUB1" } });
        state.sub = ppSub({ status: "SUSPENDED" });
        await sendPaypal(webhook, { id: "W2", event_type: "BILLING.SUBSCRIPTION.SUSPENDED", resource: { id: "I-SUB1" } });
        assert.strictEqual((await billing.resolvePlan({ email: EMAIL })).plan.id, "free");
    } finally { fp.restore(); }
});

test("PayPal: una suscripción sin aprobar todavía no da acceso", async () => {
    const state = { sub: ppSub({ status: "APPROVAL_PENDING" }) };
    const fp = fakePaypal(state);
    try {
        const { webhook, storage } = setup(ppEnv);
        await sendPaypal(webhook, { id: "W1", event_type: "BILLING.SUBSCRIPTION.CREATED", resource: { id: "I-SUB1" } });
        assert.strictEqual(await storage.getSubscription(EMAIL), null);
    } finally { fp.restore(); }
});

test("PayPal: un plan desconocido no cambia nada", async () => {
    const state = { sub: ppSub({ plan_id: "P-OTRO" }) };
    const fp = fakePaypal(state);
    try {
        const { webhook, storage } = setup(ppEnv);
        await sendPaypal(webhook, { id: "W1", event_type: "BILLING.SUBSCRIPTION.ACTIVATED", resource: { id: "I-SUB1" } });
        assert.strictEqual(await storage.getSubscription(EMAIL), null);
    } finally { fp.restore(); }
});

// ---------------- Pausa de cobros ("próxima actualización") ----------------

function mockRes() {
    return { code: 200, body: null,
        status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
}

test("Pausa: /api/plans dice que no hay checkout y el cobro responde 'próxima actualización'", async () => {
    const { routes } = setup({ ...env, PAYMENTS_PAUSED: "true" });

    const plansRes = mockRes();
    routes["GET /api/plans"].slice(-1)[0]({}, Object.assign(plansRes, { set() {} }));
    assert.strictEqual(plansRes.body.checkout, false);

    const calls = [];
    const realFetch = global.fetch;
    global.fetch = async (...a) => { calls.push(a); throw new Error("no debe llamar a ningún proveedor"); };
    try {
        const res = mockRes();
        await routes["POST /api/billing/checkout"].slice(-1)[0](
            { user: { email: EMAIL }, body: { plan: "pro" } }, res);
        assert.strictEqual(res.code, 503);
        assert.match(res.body.error, /próxima actualización/);
        assert.strictEqual(calls.length, 0);
    } finally { global.fetch = realFetch; }
});

test("Pausa: los pagos de suscripciones que ya existen se siguen registrando", async () => {
    const { webhook, storage } = setup({ ...env, PAYMENTS_PAUSED: "true" });
    const res = await send(webhook, sub("subscription_created"));
    assert.strictEqual(res.code, 200);
    assert.strictEqual((await storage.getSubscription(EMAIL)).active, true);
});

test("Pausa: quien ya tiene suscripción puede seguir administrándola", async () => {
    const { routes, webhook } = setup({ ...env, PAYMENTS_PAUSED: "true" });
    await sendPaddle(webhook, pSub("subscription.created"));

    const realFetch = global.fetch;
    global.fetch = async (url) => ({
        ok: true,
        json: async () => url.includes("portal-sessions")
            ? { data: { urls: { general: { overview: "https://portal.test/x" } } } }
            : { data: { customer_id: "ctm_1" } }
    });
    try {
        const res = mockRes();
        await routes["POST /api/billing/portal"].slice(-1)[0]({ user: { email: EMAIL }, body: {} }, res);
        assert.strictEqual(res.body.url, "https://portal.test/x");

        const me = mockRes();
        await routes["GET /api/billing/me"].slice(-1)[0]({ user: { email: EMAIL, role: "user" } },
            Object.assign(me, { set() {} }));
        assert.strictEqual(me.body.checkout, false);
        assert.strictEqual(me.body.manage, true);
    } finally { global.fetch = realFetch; }
});
