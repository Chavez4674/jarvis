// =====================================================
// ALMACENAMIENTO: sesiones, historial de chats y estado
//
// - Con DATABASE_URL (Postgres, por ejemplo el gratuito de Render):
//   las sesiones y los chats sobreviven a reinicios y deploys.
// - Sin DATABASE_URL: todo queda en memoria, como antes (se pierde al
//   reiniciar). Sirve para desarrollar en tu computadora.
// =====================================================

const MAX_CHATS_PER_USER = 50;
const MAX_MESSAGES_PER_CHAT = 200;

function wantsSsl(url) {
    const forced = (process.env.DATABASE_SSL || "").toLowerCase();
    if (forced === "true") return true;
    if (forced === "false") return false;
    try {
        const host = new URL(url).hostname;
        // localhost y hosts internos sin punto (red privada de Render)
        // no usan SSL; los externos sí.
        return host !== "localhost" && host !== "127.0.0.1" && host.includes(".");
    } catch (e) {
        return false;
    }
}

function createStorage({ databaseUrl, session, poolFactory }) {

    const state = {
        kind: databaseUrl ? "postgres" : "memory",
        ok: !databaseUrl      // en memoria siempre está "listo"
    };

    // ---------- Implementación en memoria ----------

    const mem = {
        kv: new Map(),
        chats: new Map(),     // email -> Map(id -> chat)
        users: new Map(),     // email -> usuario
        subs: new Map(),      // email -> suscripción
        payments: [],         // historial de pagos
        usage: new Map()      // "email|día|tipo" -> contador
    };

    const memorySessions = new session.MemoryStore();

    // ---------- Implementación Postgres ----------

    let pool = null;

    if (databaseUrl) {

        if (poolFactory) {
            pool = poolFactory();
        } else {
            const { Pool } = require("pg");
            pool = new Pool({
                connectionString: databaseUrl,
                ssl: wantsSsl(databaseUrl) ? { rejectUnauthorized: false } : false,
                max: 5,
                idleTimeoutMillis: 30000,
                connectionTimeoutMillis: 10000
            });
        }

        pool.on && pool.on("error", e => {
            console.error("Postgres (pool):", e.message || e);
        });
    }

    const usePg = () => state.kind === "postgres" && state.ok;

    async function init() {

        if (!pool) {
            return state;
        }

        try {

            await pool.query(`
                CREATE TABLE IF NOT EXISTS sessions (
                    sid    TEXT PRIMARY KEY,
                    sess   JSONB NOT NULL,
                    expire TIMESTAMPTZ NOT NULL
                );
                CREATE INDEX IF NOT EXISTS sessions_expire_idx ON sessions (expire);

                CREATE TABLE IF NOT EXISTS kv (
                    key   TEXT PRIMARY KEY,
                    value JSONB NOT NULL
                );

                CREATE TABLE IF NOT EXISTS chats (
                    id         TEXT NOT NULL,
                    user_email TEXT NOT NULL,
                    title      TEXT NOT NULL,
                    messages   JSONB NOT NULL,
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                    PRIMARY KEY (user_email, id)
                );
                CREATE INDEX IF NOT EXISTS chats_user_idx ON chats (user_email, updated_at DESC);

                CREATE TABLE IF NOT EXISTS users (
                    email      TEXT PRIMARY KEY,
                    google_id  TEXT,
                    name       TEXT,
                    photo      TEXT,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                    last_login TIMESTAMPTZ NOT NULL DEFAULT now()
                );

                CREATE TABLE IF NOT EXISTS subscriptions (
                    user_email      TEXT PRIMARY KEY,
                    plan            TEXT NOT NULL,
                    status          TEXT NOT NULL,
                    provider        TEXT,
                    provider_sub_id TEXT,
                    current_period_end TIMESTAMPTZ,
                    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
                );

                CREATE TABLE IF NOT EXISTS payments (
                    id          BIGSERIAL PRIMARY KEY,
                    user_email  TEXT NOT NULL,
                    plan        TEXT,
                    amount_cents INTEGER,
                    currency    TEXT,
                    provider    TEXT,
                    provider_ref TEXT,
                    event       TEXT,
                    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
                );
                CREATE UNIQUE INDEX IF NOT EXISTS payments_ref_idx
                    ON payments (provider, provider_ref, event);
                CREATE INDEX IF NOT EXISTS payments_user_idx ON payments (user_email, created_at DESC);

                CREATE TABLE IF NOT EXISTS usage (
                    user_email TEXT NOT NULL,
                    day        DATE NOT NULL,
                    kind       TEXT NOT NULL,
                    count      INTEGER NOT NULL DEFAULT 0,
                    PRIMARY KEY (user_email, day, kind)
                );
            `);

            state.ok = true;
            console.log("🗄️  Almacenamiento: Postgres conectado (sesiones y chats persistentes).");

            // Limpieza de sesiones vencidas cada hora.
            setInterval(() => {
                pool.query("DELETE FROM sessions WHERE expire < now()")
                    .catch(e => console.error("Limpieza de sesiones:", e.message));
            }, 60 * 60 * 1000).unref();

        } catch (error) {

            state.ok = false;
            console.error(
                "❌ No se pudo conectar a Postgres; se usa memoria (todo se " +
                "perderá al reiniciar):", error.message || error
            );
        }

        return state;
    }

    // ---------- Store de sesiones (express-session) ----------

    function sessionStore() {

        class HybridStore extends session.Store {

            get(sid, cb) {
                if (!usePg()) return memorySessions.get(sid, cb);
                pool.query(
                    "SELECT sess FROM sessions WHERE sid = $1 AND expire > now()",
                    [sid]
                ).then(r => cb(null, r.rows[0] ? r.rows[0].sess : null))
                 .catch(cb);
            }

            set(sid, sess, cb) {
                if (!usePg()) return memorySessions.set(sid, sess, cb);
                const expire = sess && sess.cookie && sess.cookie.expires
                    ? new Date(sess.cookie.expires)
                    : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
                pool.query(
                    `INSERT INTO sessions (sid, sess, expire) VALUES ($1, $2, $3)
                     ON CONFLICT (sid) DO UPDATE SET sess = EXCLUDED.sess, expire = EXCLUDED.expire`,
                    [sid, JSON.stringify(sess), expire]
                ).then(() => cb && cb(null))
                 .catch(e => cb && cb(e));
            }

            destroy(sid, cb) {
                if (!usePg()) return memorySessions.destroy(sid, cb);
                pool.query("DELETE FROM sessions WHERE sid = $1", [sid])
                    .then(() => cb && cb(null))
                    .catch(e => cb && cb(e));
            }

            touch(sid, sess, cb) {
                if (!usePg()) return memorySessions.touch(sid, sess, cb);
                const expire = sess && sess.cookie && sess.cookie.expires
                    ? new Date(sess.cookie.expires)
                    : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
                pool.query("UPDATE sessions SET expire = $2 WHERE sid = $1", [sid, expire])
                    .then(() => cb && cb(null))
                    .catch(e => cb && cb(e));
            }
        }

        return new HybridStore();
    }

    // ---------- kv (estado de la app) ----------

    async function getKV(key) {
        if (!usePg()) return mem.kv.has(key) ? mem.kv.get(key) : null;
        const r = await pool.query("SELECT value FROM kv WHERE key = $1", [key]);
        return r.rows[0] ? r.rows[0].value : null;
    }

    async function setKV(key, value) {
        if (!usePg()) { mem.kv.set(key, value); return; }
        await pool.query(
            `INSERT INTO kv (key, value) VALUES ($1, $2)
             ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
            [key, JSON.stringify(value)]
        );
    }

    // ---------- Chats ----------

    async function listChats(email) {

        if (!usePg()) {
            const map = mem.chats.get(email);
            if (!map) return [];
            return [...map.values()]
                .sort((a, b) => b.updatedAt - a.updatedAt)
                .map(c => ({
                    id: c.id,
                    title: c.title,
                    updatedAt: c.updatedAt,
                    count: c.messages.length
                }));
        }

        const r = await pool.query(
            `SELECT id, title, updated_at, jsonb_array_length(messages) AS count
             FROM chats WHERE user_email = $1
             ORDER BY updated_at DESC LIMIT $2`,
            [email, MAX_CHATS_PER_USER]
        );

        return r.rows.map(row => ({
            id: row.id,
            title: row.title,
            updatedAt: new Date(row.updated_at).getTime(),
            count: Number(row.count)
        }));
    }

    async function getChat(email, id) {

        if (!usePg()) {
            const map = mem.chats.get(email);
            const c = map && map.get(id);
            return c ? { id: c.id, title: c.title, updatedAt: c.updatedAt, messages: c.messages } : null;
        }

        const r = await pool.query(
            "SELECT id, title, messages, updated_at FROM chats WHERE user_email = $1 AND id = $2",
            [email, id]
        );

        const row = r.rows[0];
        return row
            ? {
                id: row.id,
                title: row.title,
                updatedAt: new Date(row.updated_at).getTime(),
                messages: row.messages
            }
            : null;
    }

    async function saveChat(email, chat) {

        const messages = chat.messages.slice(-MAX_MESSAGES_PER_CHAT);

        if (!usePg()) {

            let map = mem.chats.get(email);
            if (!map) { map = new Map(); mem.chats.set(email, map); }

            map.set(chat.id, {
                id: chat.id,
                title: chat.title,
                messages,
                updatedAt: Date.now()
            });

            if (map.size > MAX_CHATS_PER_USER) {
                const oldest = [...map.values()].sort((a, b) => a.updatedAt - b.updatedAt)[0];
                map.delete(oldest.id);
            }

            return;
        }

        await pool.query(
            `INSERT INTO chats (id, user_email, title, messages, updated_at)
             VALUES ($1, $2, $3, $4, now())
             ON CONFLICT (user_email, id)
             DO UPDATE SET title = EXCLUDED.title, messages = EXCLUDED.messages, updated_at = now()`,
            [chat.id, email, chat.title, JSON.stringify(messages)]
        );

        // Mantiene solo los chats más recientes de cada usuario.
        await pool.query(
            `DELETE FROM chats WHERE user_email = $1 AND id NOT IN (
                SELECT id FROM chats WHERE user_email = $1
                ORDER BY updated_at DESC LIMIT $2
             )`,
            [email, MAX_CHATS_PER_USER]
        );
    }

    async function deleteChat(email, id) {
        if (!usePg()) {
            const map = mem.chats.get(email);
            if (map) map.delete(id);
            return;
        }
        await pool.query("DELETE FROM chats WHERE user_email = $1 AND id = $2", [email, id]);
    }

    async function deleteAllChats(email) {
        if (!usePg()) { mem.chats.delete(email); return; }
        await pool.query("DELETE FROM chats WHERE user_email = $1", [email]);
    }

    // ---------- Usuarios ----------

    async function upsertUser(u) {
        const email = String(u.email || "").toLowerCase();
        if (!email) return;
        if (!usePg()) {
            const prev = mem.users.get(email) || { createdAt: Date.now() };
            mem.users.set(email, { ...prev, email, name: u.name, photo: u.photo, googleId: u.id, lastLogin: Date.now() });
            return;
        }
        await pool.query(
            `INSERT INTO users (email, google_id, name, photo) VALUES ($1, $2, $3, $4)
             ON CONFLICT (email) DO UPDATE
             SET google_id = EXCLUDED.google_id, name = EXCLUDED.name,
                 photo = EXCLUDED.photo, last_login = now()`,
            [email, u.id || null, u.name || null, u.photo || null]
        );
    }

    // ---------- Suscripciones ----------

    function subActive(status, end, provider) {
        // Las activaciones manuales vencen en la fecha indicada.
        if (provider === "manual") return status === "active" && Boolean(end) && new Date(end).getTime() > Date.now();
        if (status === "active" || status === "on_trial") return true;
        // Cancelada pero con periodo pagado vigente.
        if (status === "cancelled" && end && new Date(end).getTime() > Date.now()) return true;
        return false;
    }

    async function getSubscription(email) {
        if (!usePg()) {
            const s = mem.subs.get(email);
            return s ? { ...s, active: subActive(s.status, s.currentPeriodEnd, s.provider) } : null;
        }
        const r = await pool.query("SELECT * FROM subscriptions WHERE user_email = $1", [email]);
        const row = r.rows[0];
        if (!row) return null;
        return {
            plan: row.plan,
            status: row.status,
            provider: row.provider,
            providerSubId: row.provider_sub_id,
            currentPeriodEnd: row.current_period_end ? new Date(row.current_period_end).getTime() : null,
            active: subActive(row.status, row.current_period_end, row.provider)
        };
    }

    async function setSubscription(email, s) {
        if (!usePg()) {
            mem.subs.set(email, { plan: s.plan, status: s.status, provider: s.provider || null,
                providerSubId: s.providerSubId || null,
                currentPeriodEnd: s.currentPeriodEnd ? new Date(s.currentPeriodEnd).getTime() : null });
            return;
        }
        await pool.query(
            `INSERT INTO subscriptions (user_email, plan, status, provider, provider_sub_id, current_period_end, updated_at)
             VALUES ($1, $2, $3, $4, $5, $6, now())
             ON CONFLICT (user_email) DO UPDATE
             SET plan = EXCLUDED.plan, status = EXCLUDED.status, provider = EXCLUDED.provider,
                 provider_sub_id = EXCLUDED.provider_sub_id,
                 current_period_end = EXCLUDED.current_period_end, updated_at = now()`,
            [email, s.plan, s.status, s.provider || null, s.providerSubId || null,
             s.currentPeriodEnd ? new Date(s.currentPeriodEnd) : null]
        );
    }

    // Devuelve false si el pago ya estaba registrado (webhooks repetidos).
    async function recordPayment(p) {
        if (!usePg()) {
            const key = [p.provider, p.providerRef, p.event].join("|");
            if (mem.payments.some(x => x.key === key)) return false;
            mem.payments.push({ ...p, key, createdAt: Date.now() });
            return true;
        }
        const r = await pool.query(
            `INSERT INTO payments (user_email, plan, amount_cents, currency, provider, provider_ref, event)
             VALUES ($1, $2, $3, $4, $5, $6, $7)
             ON CONFLICT (provider, provider_ref, event) DO NOTHING`,
            [p.email, p.plan || null, p.amountCents || null, p.currency || null,
             p.provider || null, p.providerRef || null, p.event || null]
        );
        return r.rowCount > 0;
    }

    async function listPayments(email, limit = 20) {
        if (!usePg()) {
            return mem.payments.filter(p => p.email === email).slice(-limit).reverse();
        }
        const r = await pool.query(
            `SELECT plan, amount_cents, currency, event, created_at FROM payments
             WHERE user_email = $1 ORDER BY created_at DESC LIMIT $2`, [email, limit]);
        return r.rows.map(x => ({ plan: x.plan, amountCents: x.amount_cents,
            currency: x.currency, event: x.event, createdAt: new Date(x.created_at).getTime() }));
    }

    // ---------- Uso diario (persistente) ----------

    function dayKey() {
        return new Intl.DateTimeFormat("en-CA", { timeZone: "America/El_Salvador" }).format(new Date());
    }

    async function getUsage(email, kind) {
        const day = dayKey();
        if (!usePg()) return mem.usage.get(email + "|" + day + "|" + kind) || 0;
        const r = await pool.query(
            "SELECT count FROM usage WHERE user_email = $1 AND day = $2 AND kind = $3",
            [email, day, kind]);
        return r.rows[0] ? r.rows[0].count : 0;
    }

    // Suma 1 solo si no supera "max". Atómico en Postgres. Devuelve true si se permitió.
    async function consumeUsage(email, kind, max) {
        const day = dayKey();
        if (!usePg()) {
            const key = email + "|" + day + "|" + kind;
            const used = mem.usage.get(key) || 0;
            if (used >= max) return false;
            mem.usage.set(key, used + 1);
            return true;
        }
        await pool.query(
            `INSERT INTO usage (user_email, day, kind, count) VALUES ($1, $2, $3, 0)
             ON CONFLICT DO NOTHING`, [email, day, kind]);
        const r = await pool.query(
            `UPDATE usage SET count = count + 1
             WHERE user_email = $1 AND day = $2 AND kind = $3 AND count < $4`,
            [email, day, kind, max]);
        return r.rowCount > 0;
    }

    // Devuelve un uso (cuando la IA falló).
    async function refundUsage(email, kind) {
        const day = dayKey();
        if (!usePg()) {
            const key = email + "|" + day + "|" + kind;
            if (mem.usage.get(key) > 0) mem.usage.set(key, mem.usage.get(key) - 1);
            return;
        }
        await pool.query(
            "UPDATE usage SET count = count - 1 WHERE user_email = $1 AND day = $2 AND kind = $3 AND count > 0",
            [email, day, kind]);
    }

    // Borra la cuenta; los pagos y contadores de uso se conservan.
    async function deleteAccount(email) {
        await deleteAllChats(email);
        if (!usePg()) {
            mem.users.delete(email);
            mem.subs.delete(email);
            return;
        }
        await pool.query("DELETE FROM users WHERE email = $1", [email]);
        await pool.query("DELETE FROM subscriptions WHERE user_email = $1", [email]);
        await pool.query("DELETE FROM sessions WHERE lower(sess->'passport'->'user'->>'email') = $1", [email]);
    }

    return {
        refundUsage,
        deleteAccount,
        state,
        get persistent() { return usePg(); },
        init,
        sessionStore,
        getKV,
        setKV,
        listChats,
        getChat,
        saveChat,
        deleteChat,
        deleteAllChats,
        upsertUser,
        getSubscription,
        setSubscription,
        recordPayment,
        listPayments,
        getUsage,
        consumeUsage,
        MAX_MESSAGES_PER_CHAT
    };
}

module.exports = { createStorage };
