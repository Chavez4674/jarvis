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
const MAX_PROJECTS_PER_USER = 20;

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
        usage: new Map(),     // "email|día|tipo" -> contador
        windows: new Map(),   // email -> { start, used } (uso por ventana de horas)
        rates: new Map(),     // clave -> { start, count } (peticiones por minuto)
        memory: new Map(),    // email -> Map(clave -> valor)
        push: new Map(),      // endpoint -> suscripción push
        reminders: new Map(), // email -> Map(id -> recordatorio)
        projects: new Map(),  // email -> Map(id -> proyecto)
        codes: new Map(),     // email -> código de acceso por correo
        connectors: new Map(),   // email -> Map(proveedor -> conector)
        connectorLog: new Map(), // email -> [eventos]
        consents: new Map(),     // "email|versión" -> aceptación de términos
        refCodes: new Map(),     // email -> código de invitación
        referrals: new Map(),    // huella del invitado -> email de quien invitó
        redeems: new Map()       // "email|número de canje" -> { email, item, cost, at }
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

                -- Uso por consumo: ventana de N horas desde el primer mensaje.
                CREATE TABLE IF NOT EXISTS usage_window (
                    user_email   TEXT PRIMARY KEY,
                    window_start BIGINT NOT NULL,
                    used         INTEGER NOT NULL DEFAULT 0
                );

                -- Control de frecuencia (peticiones por minuto): compartido entre instancias.
                CREATE TABLE IF NOT EXISTS rate_limits (
                    key          TEXT PRIMARY KEY,
                    window_start BIGINT NOT NULL,
                    count        INTEGER NOT NULL DEFAULT 0
                );

                CREATE TABLE IF NOT EXISTS user_memory (
                    user_email TEXT NOT NULL,
                    key        TEXT NOT NULL,
                    value      TEXT NOT NULL,
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                    PRIMARY KEY (user_email, key)
                );

                CREATE TABLE IF NOT EXISTS push_subs (
                    endpoint   TEXT PRIMARY KEY,
                    user_email TEXT NOT NULL,
                    p256dh     TEXT NOT NULL,
                    auth       TEXT NOT NULL,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
                );
                CREATE INDEX IF NOT EXISTS push_subs_user_idx ON push_subs (user_email);

                CREATE TABLE IF NOT EXISTS reminders (
                    user_email TEXT NOT NULL,
                    id         TEXT NOT NULL,
                    label      TEXT NOT NULL,
                    due_at     BIGINT NOT NULL,
                    sent       BOOLEAN NOT NULL DEFAULT false,
                    PRIMARY KEY (user_email, id)
                );
                CREATE INDEX IF NOT EXISTS reminders_due_idx ON reminders (due_at) WHERE sent = false;

                -- Proyectos: carpetas de chats con instrucciones y archivos propios.
                CREATE TABLE IF NOT EXISTS projects (
                    id           TEXT NOT NULL,
                    user_email   TEXT NOT NULL,
                    name         TEXT NOT NULL,
                    instructions TEXT NOT NULL DEFAULT '',
                    files        JSONB NOT NULL DEFAULT '[]',
                    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
                    PRIMARY KEY (user_email, id)
                );

                -- Perfil que el usuario llena al entrar por primera vez.
                ALTER TABLE users ADD COLUMN IF NOT EXISTS display_name TEXT;
                ALTER TABLE users ADD COLUMN IF NOT EXISTS birth_date   DATE;
                ALTER TABLE users ADD COLUMN IF NOT EXISTS occupation   TEXT;
                ALTER TABLE users ADD COLUMN IF NOT EXISTS about        TEXT;
                ALTER TABLE users ADD COLUMN IF NOT EXISTS onboarded    BOOLEAN NOT NULL DEFAULT false;

                -- Códigos de acceso enviados por correo (solo se guarda su hash).
                CREATE TABLE IF NOT EXISTS email_codes (
                    email      TEXT PRIMARY KEY,
                    code_hash  TEXT NOT NULL,
                    expires_at TIMESTAMPTZ NOT NULL,
                    attempts   INTEGER NOT NULL DEFAULT 0,
                    sent_at    TIMESTAMPTZ NOT NULL DEFAULT now()
                );

                -- Chats: proyecto al que pertenecen y versiones de mensajes editados.
                ALTER TABLE chats ADD COLUMN IF NOT EXISTS project_id TEXT;
                ALTER TABLE chats ADD COLUMN IF NOT EXISTS versions JSONB;
                -- Resumen de lo hablado antes (ver summary.js).
                ALTER TABLE chats ADD COLUMN IF NOT EXISTS summary        TEXT;
                ALTER TABLE chats ADD COLUMN IF NOT EXISTS summary_upto   INTEGER NOT NULL DEFAULT 0;
                ALTER TABLE chats ADD COLUMN IF NOT EXISTS summary_anchor TEXT;

                -- Cuándo confirmó el usuario su correo con el código. Las cuentas
                -- anteriores a este cambio quedan en NULL y deben verificarse.
                ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMPTZ;

                -- Conectores (GitHub, etc.): el token se guarda CIFRADO (AES-256-GCM).
                CREATE TABLE IF NOT EXISTS connectors (
                    user_email   TEXT NOT NULL,
                    provider     TEXT NOT NULL,
                    token_enc    TEXT NOT NULL,
                    label        TEXT,
                    enabled      BOOLEAN NOT NULL DEFAULT true,
                    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
                    last_used_at TIMESTAMPTZ,
                    PRIMARY KEY (user_email, provider)
                );

                -- Registro de lo que JARVIS consultó (sin el contenido).
                CREATE TABLE IF NOT EXISTS connector_log (
                    id         BIGSERIAL PRIMARY KEY,
                    user_email TEXT NOT NULL,
                    provider   TEXT NOT NULL,
                    tool       TEXT NOT NULL,
                    summary    TEXT,
                    ok         BOOLEAN NOT NULL,
                    at         TIMESTAMPTZ NOT NULL DEFAULT now()
                );
                CREATE INDEX IF NOT EXISTS connector_log_user ON connector_log (user_email, at DESC);

                -- Registro de que la persona aceptó los Términos y la Privacidad.
                -- Solo guarda correo, versión y fechas (sin IP ni datos del dispositivo).
                CREATE TABLE IF NOT EXISTS referral_codes (
                    user_email TEXT PRIMARY KEY,
                    code       TEXT NOT NULL UNIQUE
                );
                CREATE TABLE IF NOT EXISTS referrals (
                    invited_hash  TEXT PRIMARY KEY,
                    inviter_email TEXT NOT NULL,
                    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
                );
                CREATE TABLE IF NOT EXISTS referral_redeems (
                    user_email TEXT NOT NULL,
                    n          INTEGER NOT NULL,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                    PRIMARY KEY (user_email, n)
                );
                ALTER TABLE referral_redeems ADD COLUMN IF NOT EXISTS item TEXT NOT NULL DEFAULT 'pro7';
                ALTER TABLE referral_redeems ADD COLUMN IF NOT EXISTS cost INTEGER NOT NULL DEFAULT 5;

                CREATE TABLE IF NOT EXISTS consents (
                    id          BIGSERIAL PRIMARY KEY,
                    user_email  TEXT NOT NULL,
                    version     TEXT NOT NULL,
                    accepted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                    client_at   TIMESTAMPTZ,
                    UNIQUE (user_email, version)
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
                    count: c.messages.length,
                    projectId: c.projectId || null
                }));
        }

        const r = await pool.query(
            `SELECT id, title, updated_at, project_id, jsonb_array_length(messages) AS count
             FROM chats WHERE user_email = $1
             ORDER BY updated_at DESC LIMIT $2`,
            [email, MAX_CHATS_PER_USER]
        );

        return r.rows.map(row => ({
            id: row.id,
            title: row.title,
            updatedAt: new Date(row.updated_at).getTime(),
            count: Number(row.count),
            projectId: row.project_id || null
        }));
    }

    async function getChat(email, id) {

        if (!usePg()) {
            const map = mem.chats.get(email);
            const c = map && map.get(id);
            return c ? {
                id: c.id, title: c.title, updatedAt: c.updatedAt, messages: c.messages,
                versions: c.versions || null, projectId: c.projectId || null
            } : null;
        }

        const r = await pool.query(
            "SELECT id, title, messages, versions, project_id, updated_at FROM chats WHERE user_email = $1 AND id = $2",
            [email, id]
        );

        const row = r.rows[0];
        return row
            ? {
                id: row.id,
                title: row.title,
                updatedAt: new Date(row.updated_at).getTime(),
                messages: row.messages,
                versions: row.versions || null,
                projectId: row.project_id || null
            }
            : null;
    }

    async function saveChat(email, chat) {

        const messages = chat.messages.slice(-MAX_MESSAGES_PER_CHAT);

        if (!usePg()) {

            let map = mem.chats.get(email);
            if (!map) { map = new Map(); mem.chats.set(email, map); }

            const prev = map.get(chat.id);

            map.set(chat.id, {
                id: chat.id,
                title: chat.title,
                messages,
                versions: chat.versions || null,
                projectId: chat.projectId || null,
                updatedAt: Date.now(),
                // El resumen no lo manda el cliente: se conserva el que había.
                summary: prev ? prev.summary || null : null,
                summaryUpto: prev ? prev.summaryUpto || 0 : 0,
                summaryAnchor: prev ? prev.summaryAnchor || null : null
            });

            if (map.size > MAX_CHATS_PER_USER) {
                const oldest = [...map.values()].sort((a, b) => a.updatedAt - b.updatedAt)[0];
                map.delete(oldest.id);
            }

            return;
        }

        await pool.query(
            `INSERT INTO chats (id, user_email, title, messages, versions, project_id, updated_at)
             VALUES ($1, $2, $3, $4, $5, $6, now())
             ON CONFLICT (user_email, id)
             DO UPDATE SET title = EXCLUDED.title, messages = EXCLUDED.messages,
                           versions = EXCLUDED.versions, project_id = EXCLUDED.project_id,
                           updated_at = now()`,
            [chat.id, email, chat.title, JSON.stringify(messages),
             chat.versions ? JSON.stringify(chat.versions) : null, chat.projectId || null]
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

    // Mensajes + resumen guardado (para armar el contexto de la IA).
    async function getChatContext(email, id) {

        if (!usePg()) {
            const map = mem.chats.get(email);
            const c = map && map.get(id);
            return c ? {
                messages: c.messages,
                summary: c.summary || "",
                upto: c.summaryUpto || 0,
                anchor: c.summaryAnchor || null
            } : null;
        }

        const r = await pool.query(
            "SELECT messages, summary, summary_upto, summary_anchor FROM chats WHERE user_email = $1 AND id = $2",
            [email, id]
        );

        const row = r.rows[0];

        return row ? {
            messages: row.messages,
            summary: row.summary || "",
            upto: row.summary_upto || 0,
            anchor: row.summary_anchor || null
        } : null;
    }

    // Guarda el resumen sin tocar updated_at (no cambia el orden de la lista).
    async function saveSummary(email, id, { summary, upto, anchor }) {

        if (!usePg()) {
            const map = mem.chats.get(email);
            const c = map && map.get(id);
            if (c) {
                c.summary = summary;
                c.summaryUpto = upto;
                c.summaryAnchor = anchor;
            }
            return;
        }

        await pool.query(
            `UPDATE chats SET summary = $3, summary_upto = $4, summary_anchor = $5
             WHERE user_email = $1 AND id = $2`,
            [email, id, summary, upto, anchor]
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

    // ---------- Proyectos ----------

    function projectSummary(p) {
        return {
            id: p.id,
            name: p.name,
            instructions: p.instructions,
            files: (p.files || []).map(f => ({ name: f.name, chars: String(f.text || "").length })),
            updatedAt: p.updatedAt
        };
    }

    async function listProjects(email) {
        if (!usePg()) {
            const map = mem.projects.get(email);
            if (!map) return [];
            return [...map.values()].sort((a, b) => b.updatedAt - a.updatedAt).map(projectSummary);
        }
        const r = await pool.query(
            `SELECT id, name, instructions, files, updated_at FROM projects
             WHERE user_email = $1 ORDER BY updated_at DESC LIMIT $2`,
            [email, MAX_PROJECTS_PER_USER]
        );
        return r.rows.map(row => projectSummary({
            id: row.id, name: row.name, instructions: row.instructions,
            files: row.files, updatedAt: new Date(row.updated_at).getTime()
        }));
    }

    // Proyecto completo (con el texto de los archivos).
    async function getProject(email, id) {
        if (!usePg()) {
            const map = mem.projects.get(email);
            const p = map && map.get(id);
            return p ? { ...p, files: p.files.slice() } : null;
        }
        const r = await pool.query(
            "SELECT id, name, instructions, files, updated_at FROM projects WHERE user_email = $1 AND id = $2",
            [email, id]
        );
        const row = r.rows[0];
        return row ? {
            id: row.id, name: row.name, instructions: row.instructions,
            files: row.files || [], updatedAt: new Date(row.updated_at).getTime()
        } : null;
    }

    // Devuelve false si el usuario ya llegó al máximo de proyectos.
    async function saveProject(email, p) {
        if (!usePg()) {
            let map = mem.projects.get(email);
            if (!map) { map = new Map(); mem.projects.set(email, map); }
            if (!map.has(p.id) && map.size >= MAX_PROJECTS_PER_USER) return false;
            map.set(p.id, { id: p.id, name: p.name, instructions: p.instructions, files: p.files, updatedAt: Date.now() });
            return true;
        }
        const exists = await pool.query(
            "SELECT 1 FROM projects WHERE user_email = $1 AND id = $2", [email, p.id]);
        if (!exists.rows.length) {
            const n = await pool.query("SELECT count(*)::int AS n FROM projects WHERE user_email = $1", [email]);
            if (n.rows[0].n >= MAX_PROJECTS_PER_USER) return false;
        }
        await pool.query(
            `INSERT INTO projects (id, user_email, name, instructions, files, updated_at)
             VALUES ($1, $2, $3, $4, $5, now())
             ON CONFLICT (user_email, id)
             DO UPDATE SET name = EXCLUDED.name, instructions = EXCLUDED.instructions,
                           files = EXCLUDED.files, updated_at = now()`,
            [p.id, email, p.name, p.instructions, JSON.stringify(p.files)]
        );
        return true;
    }

    // Borra el proyecto; sus chats se conservan, pero quedan sin proyecto.
    async function deleteProject(email, id) {
        if (!usePg()) {
            const map = mem.projects.get(email);
            if (map) map.delete(id);
            const chats = mem.chats.get(email);
            if (chats) for (const c of chats.values()) if (c.projectId === id) c.projectId = null;
            return;
        }
        await pool.query("DELETE FROM projects WHERE user_email = $1 AND id = $2", [email, id]);
        await pool.query("UPDATE chats SET project_id = NULL WHERE user_email = $1 AND project_id = $2", [email, id]);
    }

    async function deleteAllProjects(email) {
        if (!usePg()) { mem.projects.delete(email); return; }
        await pool.query("DELETE FROM projects WHERE user_email = $1", [email]);
    }

    // ---------- Usuarios ----------

    async function upsertUser(u) {
        const email = String(u.email || "").toLowerCase();
        if (!email) return;
        if (!usePg()) {
            const prev = mem.users.get(email) || { createdAt: Date.now() };
            mem.users.set(email, {
                ...prev, email,
                name: u.name || prev.name, photo: u.photo || prev.photo,
                googleId: u.googleId || prev.googleId, lastLogin: Date.now()
            });
            return;
        }
        // Entrar con código por correo no trae nombre ni foto: se conservan
        // los que dejó Google (COALESCE).
        await pool.query(
            `INSERT INTO users (email, google_id, name, photo) VALUES ($1, $2, $3, $4)
             ON CONFLICT (email) DO UPDATE
             SET google_id = COALESCE(EXCLUDED.google_id, users.google_id),
                 name = COALESCE(EXCLUDED.name, users.name),
                 photo = COALESCE(EXCLUDED.photo, users.photo),
                 last_login = now()`,
            [email, u.googleId || null, u.name || null, u.photo || null]
        );
    }

    // Fecha en que se creó la cuenta (para la insignia de fundador).
    async function getUserCreatedAt(email) {
        email = String(email || "").toLowerCase();
        if (!usePg()) {
            const u = mem.users.get(email);
            return (u && u.createdAt) || null;
        }
        const r = await pool.query("SELECT created_at FROM users WHERE email = $1", [email]);
        return r.rows[0] ? new Date(r.rows[0].created_at).getTime() : null;
    }

    // ---------- Invitaciones y puntos ----------

    async function getReferralCode(email) {
        if (!usePg()) return mem.refCodes.get(email) || null;
        const r = await pool.query("SELECT code FROM referral_codes WHERE user_email = $1", [email]);
        return r.rows[0] ? r.rows[0].code : null;
    }

    async function saveReferralCode(email, code) {
        if (!usePg()) {
            if (!mem.refCodes.has(email) && ![...mem.refCodes.values()].includes(code)) mem.refCodes.set(email, code);
            return;
        }
        await pool.query(
            "INSERT INTO referral_codes (user_email, code) VALUES ($1, $2) ON CONFLICT DO NOTHING", [email, code]);
    }

    async function findReferrer(code) {
        if (!usePg()) {
            const found = [...mem.refCodes].find(x => x[1] === code);
            return found ? found[0] : null;
        }
        const r = await pool.query("SELECT user_email FROM referral_codes WHERE code = $1", [code]);
        return r.rows[0] ? r.rows[0].user_email : null;
    }

    async function addReferral(invitedHash, inviter) {
        if (!usePg()) {
            if (mem.referrals.has(invitedHash)) return false;
            mem.referrals.set(invitedHash, inviter);
            return true;
        }
        const r = await pool.query(
            "INSERT INTO referrals (invited_hash, inviter_email) VALUES ($1, $2) ON CONFLICT DO NOTHING",
            [invitedHash, inviter]);
        return r.rowCount > 0;
    }

    async function countReferrals(email) {
        if (!usePg()) return [...mem.referrals.values()].filter(x => x === email).length;
        const r = await pool.query("SELECT count(*) AS n FROM referrals WHERE inviter_email = $1", [email]);
        return Number(r.rows[0].n);
    }

    async function listRedeems(email) {
        if (!usePg()) return [...mem.redeems.values()].filter(x => x.email === email);
        const r = await pool.query(
            "SELECT item, cost, created_at FROM referral_redeems WHERE user_email = $1", [email]);
        return r.rows.map(x => ({ item: x.item, cost: x.cost, at: new Date(x.created_at).getTime() }));
    }

    async function addRedeem(email, n, item, cost) {
        if (!usePg()) {
            const key = email + "|" + n;
            if (mem.redeems.has(key)) return false;
            mem.redeems.set(key, { email, item, cost, at: Date.now() });
            return true;
        }
        const r = await pool.query(
            "INSERT INTO referral_redeems (user_email, n, item, cost) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING",
            [email, n, item, cost]);
        return r.rowCount > 0;
    }

    async function removeRedeem(email, n) {
        if (!usePg()) { mem.redeems.delete(email + "|" + n); return; }
        await pool.query("DELETE FROM referral_redeems WHERE user_email = $1 AND n = $2", [email, n]);
    }

    // Recarga de la tienda: borra la ventana vigente de mensajes o de búsquedas.
    async function resetUsageWindow(email, kind) {
        const key = kind === "search" ? searchKey(email) : email;
        if (!usePg()) { mem.windows.delete(key); return; }
        await pool.query("DELETE FROM usage_window WHERE user_email = $1", [key]);
    }

    // Al borrar la cuenta se van su código y sus puntos. La huella de quien fue
    // invitado se conserva (sin correo) para que no vuelva a contar.
    async function clearReferrals(email) {
        if (!usePg()) {
            mem.refCodes.delete(email);
            for (const [hash, inviter] of mem.referrals) if (inviter === email) mem.referrals.set(hash, "");
            return;
        }
        await pool.query("DELETE FROM referral_codes WHERE user_email = $1", [email]);
        await pool.query("UPDATE referrals SET inviter_email = '' WHERE inviter_email = $1", [email]);
    }

    // ---------- Verificación de correo ----------

    async function markEmailVerified(email) {
        email = String(email || "").toLowerCase();
        if (!email) return;
        if (!usePg()) {
            const prev = mem.users.get(email) || { email, createdAt: Date.now() };
            mem.users.set(email, { ...prev, emailVerifiedAt: Date.now() });
            return;
        }
        await pool.query(
            `INSERT INTO users (email, email_verified_at) VALUES ($1, now())
             ON CONFLICT (email) DO UPDATE SET email_verified_at = now()`,
            [email]
        );
    }

    async function isEmailVerified(email) {
        email = String(email || "").toLowerCase();
        if (!usePg()) {
            const u = mem.users.get(email);
            return Boolean(u && u.emailVerifiedAt);
        }
        const r = await pool.query("SELECT email_verified_at FROM users WHERE email = $1", [email]);
        return Boolean(r.rows[0] && r.rows[0].email_verified_at);
    }

    // ---------- Perfil ----------

    function isoDate(d) {
        if (!d) return null;
        if (typeof d === "string") return d.slice(0, 10);
        // pg devuelve DATE como Date a medianoche local: se arma a mano.
        const pad = n => String(n).padStart(2, "0");
        return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
    }

    async function getProfile(email) {
        email = String(email || "").toLowerCase();
        if (!usePg()) {
            const u = mem.users.get(email);
            if (!u) return null;
            return {
                name: u.displayName || null, googleName: u.name || null, photo: u.photo || null,
                birthDate: u.birthDate || null, occupation: u.occupation || null,
                about: u.about || null, onboarded: Boolean(u.onboarded)
            };
        }
        const r = await pool.query(
            `SELECT display_name, name, photo, birth_date, occupation, about, onboarded
             FROM users WHERE email = $1`, [email]);
        const row = r.rows[0];
        if (!row) return null;
        return {
            name: row.display_name || null, googleName: row.name || null, photo: row.photo || null,
            birthDate: isoDate(row.birth_date), occupation: row.occupation || null,
            about: row.about || null, onboarded: row.onboarded === true
        };
    }

    async function saveProfile(email, p) {
        email = String(email || "").toLowerCase();
        if (!usePg()) {
            const prev = mem.users.get(email) || { email, createdAt: Date.now() };
            mem.users.set(email, {
                ...prev, displayName: p.name, birthDate: p.birthDate,
                occupation: p.occupation, about: p.about, onboarded: true
            });
            return;
        }
        await pool.query(
            `INSERT INTO users (email, display_name, birth_date, occupation, about, onboarded)
             VALUES ($1, $2, $3, $4, $5, true)
             ON CONFLICT (email) DO UPDATE
             SET display_name = EXCLUDED.display_name, birth_date = EXCLUDED.birth_date,
                 occupation = EXCLUDED.occupation, about = EXCLUDED.about, onboarded = true`,
            [email, p.name, p.birthDate, p.occupation, p.about]
        );
    }

    // ---------- Códigos de acceso por correo ----------

    async function saveEmailCode(email, codeHash, expiresAt) {
        if (!usePg()) {
            mem.codes.set(email, { codeHash, expiresAt, attempts: 0, sentAt: Date.now() });
            return;
        }
        await pool.query(
            `INSERT INTO email_codes (email, code_hash, expires_at, attempts, sent_at)
             VALUES ($1, $2, to_timestamp($3 / 1000.0), 0, now())
             ON CONFLICT (email) DO UPDATE
             SET code_hash = EXCLUDED.code_hash, expires_at = EXCLUDED.expires_at,
                 attempts = 0, sent_at = now()`,
            [email, codeHash, expiresAt]
        );
    }

    async function getEmailCode(email) {
        if (!usePg()) {
            const c = mem.codes.get(email);
            return c ? { ...c } : null;
        }
        const r = await pool.query(
            "SELECT code_hash, expires_at, attempts, sent_at FROM email_codes WHERE email = $1", [email]);
        const row = r.rows[0];
        return row ? {
            codeHash: row.code_hash,
            expiresAt: new Date(row.expires_at).getTime(),
            attempts: row.attempts,
            sentAt: new Date(row.sent_at).getTime()
        } : null;
    }

    async function countEmailCodeAttempt(email) {
        if (!usePg()) {
            const c = mem.codes.get(email);
            if (c) c.attempts++;
            return;
        }
        await pool.query("UPDATE email_codes SET attempts = attempts + 1 WHERE email = $1", [email]);
    }

    async function deleteEmailCode(email) {
        if (!usePg()) { mem.codes.delete(email); return; }
        await pool.query("DELETE FROM email_codes WHERE email = $1", [email]);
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

    // Momento (ms desde 1970) en que cambia el día de cuota: la próxima
    // medianoche de El Salvador (la misma zona que usa dayKey).
    function nextResetAt(now = Date.now()) {
        const parts = new Intl.DateTimeFormat("en-GB", {
            timeZone: "America/El_Salvador", hourCycle: "h23",
            hour: "2-digit", minute: "2-digit", second: "2-digit"
        }).formatToParts(new Date(now));
        const get = t => parseInt(parts.find(p => p.type === t).value, 10);
        const sinceMidnight = ((get("hour") * 60 + get("minute")) * 60 + get("second")) * 1000 + (now % 1000);
        return now - sinceMidnight + 24 * 60 * 60 * 1000;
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
        // La columna "count" es INTEGER (int4): un tope mayor (p. ej. Number.MAX_SAFE_INTEGER)
        // hace que Postgres falle con "out of range for type integer".
        max = Math.min(Number(max) || 0, 2147483647);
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

    // ---------- Uso por ventana de horas (consumo) ----------
    //
    // Una fila por usuario: cuándo empezó su ventana y cuántas unidades lleva.
    // Si la ventana ya venció, la siguiente operación la reinicia en "now".

    function rowWindow(r) {
        return r ? { start: Number(r.window_start), used: Number(r.used) } : null;
    }

    // Ventana actual o null (no la reinicia).
    async function getWindow(email) {
        if (!usePg()) {
            const w = mem.windows.get(email);
            return w ? { start: w.start, used: w.used } : null;
        }
        const r = await pool.query(
            "SELECT window_start, used FROM usage_window WHERE user_email = $1", [email]);
        return rowWindow(r.rows[0]);
    }

    // Abre una ventana nueva si no hay o si ya venció. Devuelve la vigente.
    async function startWindow(email, windowMs, now = Date.now()) {
        if (!usePg()) {
            const w = mem.windows.get(email);
            if (!w || now - w.start >= windowMs) mem.windows.set(email, { start: now, used: 0 });
            return getWindow(email);
        }
        await pool.query(
            `INSERT INTO usage_window (user_email, window_start, used) VALUES ($1, $2, 0)
             ON CONFLICT (user_email) DO UPDATE SET window_start = EXCLUDED.window_start, used = 0
             WHERE usage_window.window_start <= $3`,
            [email, now, now - windowMs]);
        return getWindow(email);
    }

    // Suma unidades a la ventana vigente (o abre una nueva). Atómico en Postgres.
    async function addWindowUsage(email, units, windowMs, now = Date.now()) {
        units = Math.max(0, Math.round(Number(units) || 0));
        if (!usePg()) {
            const w = mem.windows.get(email);
            if (!w || now - w.start >= windowMs) mem.windows.set(email, { start: now, used: units });
            else w.used += units;
            return getWindow(email);
        }
        const r = await pool.query(
            `INSERT INTO usage_window (user_email, window_start, used) VALUES ($1, $2, $4)
             ON CONFLICT (user_email) DO UPDATE SET
                window_start = CASE WHEN usage_window.window_start <= $3
                                    THEN EXCLUDED.window_start ELSE usage_window.window_start END,
                used = CASE WHEN usage_window.window_start <= $3
                            THEN EXCLUDED.used ELSE usage_window.used + EXCLUDED.used END
             RETURNING window_start, used`,
            [email, now, now - windowMs, units]);
        return rowWindow(r.rows[0]);
    }

    // ---------- Búsquedas web por ventana de horas ----------
    //
    // Misma mecánica que el uso por consumo, pero contando búsquedas. Se guarda
    // en la tabla usage_window con la clave "search:<correo>" (no mezcla con la
    // ventana de consumo del mismo usuario).

    function searchKey(email) {
        return "search:" + email;
    }

    // Ventana de búsquedas vigente o null (no la reinicia).
    async function getSearchWindow(email) {
        return getWindow(searchKey(email));
    }

    // Suma 1 búsqueda solo si no supera "max" en la ventana vigente (la abre si
    // venció). Atómico en Postgres. Devuelve { ok, start, used }.
    async function consumeSearchWindow(email, max, windowMs, now = Date.now()) {
        const key = searchKey(email);
        max = Number(max) || 0;
        const w = await startWindow(key, windowMs, now);
        if (!usePg()) {
            const m = mem.windows.get(key);
            if (m.used >= max) return { ok: false, start: m.start, used: m.used };
            m.used += 1;
            return { ok: true, start: m.start, used: m.used };
        }
        const r = await pool.query(
            `UPDATE usage_window SET used = used + 1
             WHERE user_email = $1 AND used < $2
             RETURNING window_start, used`, [key, Math.min(max, 2147483647)]);
        if (!r.rowCount) return { ok: false, start: w.start, used: w.used };
        return { ok: true, start: Number(r.rows[0].window_start), used: Number(r.rows[0].used) };
    }

    // ---------- Control de frecuencia (peticiones por ventana corta) ----------
    //
    // Suma 1 a la clave y devuelve cuántas peticiones lleva en la ventana vigente.
    // Si la ventana venció, empieza otra en 1. Atómico en Postgres, así que vale
    // con varias instancias del servidor y no se pierde al reiniciar.
    async function hitRateLimit(key, windowMs, now = Date.now()) {
        key = String(key).slice(0, 200);
        if (!usePg()) {
            const e = mem.rates.get(key);
            if (!e || now - e.start >= windowMs) {
                mem.rates.set(key, { start: now, count: 1 });
                return 1;
            }
            e.count += 1;
            return e.count;
        }
        const r = await pool.query(
            `INSERT INTO rate_limits (key, window_start, count) VALUES ($1, $2, 1)
             ON CONFLICT (key) DO UPDATE SET
                window_start = CASE WHEN rate_limits.window_start <= $3
                                    THEN EXCLUDED.window_start ELSE rate_limits.window_start END,
                count = CASE WHEN rate_limits.window_start <= $3
                             THEN 1 ELSE rate_limits.count + 1 END
             RETURNING count`,
            [key, now, now - windowMs]);
        return Number(r.rows[0].count);
    }

    // Borra las ventanas vencidas (llamar de vez en cuando).
    async function purgeRateLimits(windowMs, now = Date.now()) {
        if (!usePg()) {
            for (const [k, e] of mem.rates) if (now - e.start >= windowMs) mem.rates.delete(k);
            return;
        }
        await pool.query("DELETE FROM rate_limits WHERE window_start <= $1", [now - windowMs]);
    }

    // ---------- Memoria del usuario (datos que JARVIS recuerda) ----------

    async function listMemory(email) {
        if (!usePg()) {
            const m = mem.memory.get(email);
            return m ? Array.from(m, ([key, value]) => ({ key, value })) : [];
        }
        const r = await pool.query(
            "SELECT key, value FROM user_memory WHERE user_email = $1 ORDER BY key", [email]);
        return r.rows.map(x => ({ key: x.key, value: x.value }));
    }

    async function setMemory(email, key, value) {
        if (!usePg()) {
            if (!mem.memory.has(email)) mem.memory.set(email, new Map());
            mem.memory.get(email).set(key, value);
            return;
        }
        await pool.query(
            `INSERT INTO user_memory (user_email, key, value) VALUES ($1, $2, $3)
             ON CONFLICT (user_email, key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
            [email, key, value]);
    }

    async function deleteMemory(email, key) {
        if (!usePg()) {
            const m = mem.memory.get(email);
            if (m) m.delete(key);
            return;
        }
        await pool.query("DELETE FROM user_memory WHERE user_email = $1 AND key = $2", [email, key]);
    }

    async function clearMemory(email) {
        if (!usePg()) { mem.memory.delete(email); return; }
        await pool.query("DELETE FROM user_memory WHERE user_email = $1", [email]);
    }

    // ---------- Conectores (tokens cifrados) ----------

    const MAX_CONNECTOR_LOG = 100;

    function connectorRow(r) {
        return r ? {
            provider: r.provider, tokenEnc: r.tokenEnc, label: r.label || "",
            enabled: r.enabled !== false, createdAt: r.createdAt, lastUsedAt: r.lastUsedAt || null
        } : null;
    }

    async function getConnector(email, provider) {
        if (!usePg()) {
            const m = mem.connectors.get(email);
            return connectorRow(m && m.get(provider));
        }
        const r = await pool.query(
            "SELECT provider, token_enc, label, enabled, created_at, last_used_at FROM connectors WHERE user_email = $1 AND provider = $2",
            [email, provider]);
        const x = r.rows[0];
        return x ? connectorRow({
            provider: x.provider, tokenEnc: x.token_enc, label: x.label, enabled: x.enabled,
            createdAt: new Date(x.created_at).getTime(),
            lastUsedAt: x.last_used_at ? new Date(x.last_used_at).getTime() : null
        }) : null;
    }

    async function listConnectors(email) {
        if (!usePg()) {
            const m = mem.connectors.get(email);
            return m ? [...m.values()].map(connectorRow) : [];
        }
        const r = await pool.query(
            "SELECT provider, token_enc, label, enabled, created_at, last_used_at FROM connectors WHERE user_email = $1 ORDER BY provider",
            [email]);
        return r.rows.map(x => connectorRow({
            provider: x.provider, tokenEnc: x.token_enc, label: x.label, enabled: x.enabled,
            createdAt: new Date(x.created_at).getTime(),
            lastUsedAt: x.last_used_at ? new Date(x.last_used_at).getTime() : null
        }));
    }

    async function saveConnector(email, provider, { tokenEnc, label }) {
        if (!usePg()) {
            if (!mem.connectors.has(email)) mem.connectors.set(email, new Map());
            mem.connectors.get(email).set(provider, {
                provider, tokenEnc, label: label || "", enabled: true, createdAt: Date.now(), lastUsedAt: null
            });
            return;
        }
        await pool.query(
            `INSERT INTO connectors (user_email, provider, token_enc, label) VALUES ($1, $2, $3, $4)
             ON CONFLICT (user_email, provider) DO UPDATE
             SET token_enc = EXCLUDED.token_enc, label = EXCLUDED.label, enabled = true, created_at = now(), last_used_at = NULL`,
            [email, provider, tokenEnc, label || ""]);
    }

    async function setConnectorEnabled(email, provider, enabled) {
        if (!usePg()) {
            const m = mem.connectors.get(email);
            const c = m && m.get(provider);
            if (c) c.enabled = Boolean(enabled);
            return Boolean(c);
        }
        const r = await pool.query(
            "UPDATE connectors SET enabled = $3 WHERE user_email = $1 AND provider = $2",
            [email, provider, Boolean(enabled)]);
        return r.rowCount > 0;
    }

    async function touchConnector(email, provider) {
        if (!usePg()) {
            const m = mem.connectors.get(email);
            const c = m && m.get(provider);
            if (c) c.lastUsedAt = Date.now();
            return;
        }
        await pool.query(
            "UPDATE connectors SET last_used_at = now() WHERE user_email = $1 AND provider = $2",
            [email, provider]);
    }

    async function deleteConnector(email, provider) {
        if (!usePg()) {
            const m = mem.connectors.get(email);
            return Boolean(m && m.delete(provider));
        }
        const r = await pool.query(
            "DELETE FROM connectors WHERE user_email = $1 AND provider = $2", [email, provider]);
        return r.rowCount > 0;
    }

    async function logConnector(email, provider, tool, summary, ok) {
        const text = String(summary || "").slice(0, 200);
        if (!usePg()) {
            const list = mem.connectorLog.get(email) || [];
            list.unshift({ provider, tool, summary: text, ok: Boolean(ok), at: Date.now() });
            mem.connectorLog.set(email, list.slice(0, MAX_CONNECTOR_LOG));
            return;
        }
        await pool.query(
            "INSERT INTO connector_log (user_email, provider, tool, summary, ok) VALUES ($1, $2, $3, $4, $5)",
            [email, provider, tool, text, Boolean(ok)]);
        await pool.query(
            `DELETE FROM connector_log WHERE user_email = $1 AND id NOT IN
             (SELECT id FROM connector_log WHERE user_email = $1 ORDER BY at DESC, id DESC LIMIT $2)`,
            [email, MAX_CONNECTOR_LOG]);
    }

    async function listConnectorLog(email, limit = 20) {
        if (!usePg()) return (mem.connectorLog.get(email) || []).slice(0, limit);
        const r = await pool.query(
            "SELECT provider, tool, summary, ok, at FROM connector_log WHERE user_email = $1 ORDER BY at DESC, id DESC LIMIT $2",
            [email, limit]);
        return r.rows.map(x => ({
            provider: x.provider, tool: x.tool, summary: x.summary || "", ok: x.ok, at: new Date(x.at).getTime()
        }));
    }

    async function clearConnectors(email) {
        if (!usePg()) { mem.connectors.delete(email); mem.connectorLog.delete(email); return; }
        await pool.query("DELETE FROM connectors WHERE user_email = $1", [email]);
        await pool.query("DELETE FROM connector_log WHERE user_email = $1", [email]);
    }

    // ---------- Notificaciones push y recordatorios ----------

    async function savePushSub(email, sub) {
        if (!usePg()) {
            mem.push.set(sub.endpoint, { email, endpoint: sub.endpoint, p256dh: sub.p256dh, auth: sub.auth });
            return;
        }
        await pool.query(
            `INSERT INTO push_subs (endpoint, user_email, p256dh, auth) VALUES ($1, $2, $3, $4)
             ON CONFLICT (endpoint) DO UPDATE
             SET user_email = EXCLUDED.user_email, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth`,
            [sub.endpoint, email, sub.p256dh, sub.auth]);
    }

    async function deletePushSub(endpoint) {
        if (!usePg()) { mem.push.delete(endpoint); return; }
        await pool.query("DELETE FROM push_subs WHERE endpoint = $1", [endpoint]);
    }

    async function listPushSubs(email) {
        if (!usePg()) return Array.from(mem.push.values()).filter(x => x.email === email);
        const r = await pool.query(
            "SELECT endpoint, p256dh, auth FROM push_subs WHERE user_email = $1", [email]);
        return r.rows;
    }

    async function upsertReminder(email, r) {
        if (!usePg()) {
            if (!mem.reminders.has(email)) mem.reminders.set(email, new Map());
            mem.reminders.get(email).set(r.id, { email, id: r.id, label: r.label, when: r.when, sent: false });
            return;
        }
        await pool.query(
            `INSERT INTO reminders (user_email, id, label, due_at) VALUES ($1, $2, $3, $4)
             ON CONFLICT (user_email, id) DO UPDATE
             SET label = EXCLUDED.label, due_at = EXCLUDED.due_at, sent = false`,
            [email, r.id, r.label, r.when]);
    }

    async function deleteReminder(email, id) {
        if (!usePg()) {
            const m = mem.reminders.get(email);
            if (m) m.delete(id);
            return;
        }
        await pool.query("DELETE FROM reminders WHERE user_email = $1 AND id = $2", [email, id]);
    }

    async function clearReminders(email) {
        if (!usePg()) { mem.reminders.delete(email); return; }
        await pool.query("DELETE FROM reminders WHERE user_email = $1", [email]);
    }

    async function listReminders(email) {
        if (!usePg()) {
            const m = mem.reminders.get(email);
            return m ? Array.from(m.values()).filter(x => !x.sent) : [];
        }
        const r = await pool.query(
            "SELECT id, label, due_at FROM reminders WHERE user_email = $1 AND sent = false ORDER BY due_at",
            [email]);
        return r.rows.map(x => ({ id: x.id, label: x.label, when: Number(x.due_at) }));
    }

    // Recordatorios vencidos que todavía no se han enviado.
    async function dueReminders(now) {
        if (!usePg()) {
            const out = [];
            for (const m of mem.reminders.values()) {
                for (const r of m.values()) if (!r.sent && r.when <= now) out.push({ ...r });
            }
            return out;
        }
        const r = await pool.query(
            "SELECT user_email, id, label, due_at FROM reminders WHERE sent = false AND due_at <= $1 LIMIT 200",
            [now]);
        return r.rows.map(x => ({ email: x.user_email, id: x.id, label: x.label, when: Number(x.due_at) }));
    }

    async function markReminderSent(email, id) {
        if (!usePg()) {
            const m = mem.reminders.get(email);
            if (m && m.has(id)) m.get(id).sent = true;
            return;
        }
        await pool.query("UPDATE reminders SET sent = true WHERE user_email = $1 AND id = $2", [email, id]);
    }

    // ---------- Panel de administración ----------

    async function adminOverview() {
        const day = dayKey();
        if (!usePg()) {
            let messages = 0, searches = 0;
            for (const [k, v] of mem.usage) {
                const [email, d, kind] = k.split("|");
                if (d !== day || email === "__global__") continue;
                if (kind === "messages") messages += v;
                if (kind === "searches") searches += v;
            }
            const activeSubs = Array.from(mem.subs.values())
                .filter(s => subActive(s.status, s.currentPeriodEnd, s.provider)).length;
            return {
                users: mem.users.size, activeSubs, messagesToday: messages, searchesToday: searches,
                payments: mem.payments.length
            };
        }
        const [u, s, m, p] = await Promise.all([
            pool.query("SELECT count(*)::int AS n FROM users"),
            pool.query("SELECT status, current_period_end, provider FROM subscriptions"),
            pool.query(
                `SELECT kind, COALESCE(sum(count),0)::int AS n FROM usage
                 WHERE day = $1 AND user_email <> '__global__' GROUP BY kind`, [day]),
            pool.query("SELECT count(*)::int AS n FROM payments")
        ]);
        const byKind = {};
        m.rows.forEach(x => { byKind[x.kind] = x.n; });
        return {
            users: u.rows[0].n,
            activeSubs: s.rows.filter(x => subActive(x.status, x.current_period_end, x.provider)).length,
            messagesToday: byKind.messages || 0,
            searchesToday: byKind.searches || 0,
            payments: p.rows[0].n
        };
    }

    // Mensajes y usuarios activos por día (para las gráficas del panel).
    async function adminDaily(days = 14) {
        const zone = new Intl.DateTimeFormat("en-CA", { timeZone: "America/El_Salvador" });
        const keys = [];
        for (let i = days - 1; i >= 0; i--) keys.push(zone.format(new Date(Date.now() - i * 86400000)));
        const out = keys.map(day => ({ day, messages: 0, users: 0 }));
        const add = (day, n) => {
            const row = out[keys.indexOf(day)];
            if (row && n > 0) { row.messages += n; row.users += 1; }
        };
        if (!usePg()) {
            for (const [k, v] of mem.usage) {
                const [email, day, kind] = k.split("|");
                if (email !== "__global__" && kind === "messages") add(day, v);
            }
            return out;
        }
        const r = await pool.query(
            `SELECT day::text AS day, count FROM usage
             WHERE kind = 'messages' AND user_email <> '__global__' AND day::text >= $1`, [keys[0]]);
        r.rows.forEach(x => add(x.day, x.count));
        return out;
    }

    async function adminListUsers(limit = 100) {
        const day = dayKey();
        if (!usePg()) {
            return Array.from(mem.users.values())
                .sort((a, b) => (b.lastLogin || 0) - (a.lastLogin || 0))
                .slice(0, limit)
                .map(u => {
                    const s = mem.subs.get(u.email);
                    return {
                        email: u.email, name: u.name || null,
                        createdAt: u.createdAt || null, lastLogin: u.lastLogin || null,
                        plan: s && subActive(s.status, s.currentPeriodEnd, s.provider) ? s.plan : "free",
                        messagesToday: mem.usage.get(u.email + "|" + day + "|messages") || 0
                    };
                });
        }
        const r = await pool.query(
            `SELECT u.email, u.name, u.created_at, u.last_login,
                    s.plan, s.status, s.current_period_end, s.provider,
                    COALESCE(g.count, 0) AS messages_today
             FROM users u
             LEFT JOIN subscriptions s ON s.user_email = u.email
             LEFT JOIN usage g ON g.user_email = u.email AND g.day = $1 AND g.kind = 'messages'
             ORDER BY u.last_login DESC LIMIT $2`, [day, limit]);
        return r.rows.map(x => ({
            email: x.email, name: x.name,
            createdAt: new Date(x.created_at).getTime(),
            lastLogin: new Date(x.last_login).getTime(),
            plan: x.plan && subActive(x.status, x.current_period_end, x.provider) ? x.plan : "free",
            messagesToday: Number(x.messages_today)
        }));
    }

    async function adminListPayments(limit = 100) {
        if (!usePg()) {
            return mem.payments.slice(-limit).reverse().map(p => ({
                email: p.email, plan: p.plan || null, amountCents: p.amountCents || null,
                currency: p.currency || null, provider: p.provider || null,
                event: p.event || null, createdAt: p.createdAt
            }));
        }
        const r = await pool.query(
            `SELECT user_email, plan, amount_cents, currency, provider, event, created_at
             FROM payments ORDER BY created_at DESC LIMIT $1`, [limit]);
        return r.rows.map(x => ({
            email: x.user_email, plan: x.plan, amountCents: x.amount_cents, currency: x.currency,
            provider: x.provider, event: x.event, createdAt: new Date(x.created_at).getTime()
        }));
    }

    // ---------- Consentimiento (Términos y Privacidad) ----------

    // Guarda la aceptación de una versión. Devuelve true si es nueva y false
    // si ya estaba registrada (la primera fecha es la que cuenta).
    async function recordConsent(email, version, clientAt) {
        const when = clientAt instanceof Date && !isNaN(clientAt) ? clientAt : null;
        if (!usePg()) {
            const key = email + "|" + version;
            if (mem.consents.has(key)) return false;
            mem.consents.set(key, { email, version, acceptedAt: Date.now(), clientAt: when ? when.getTime() : null });
            return true;
        }
        const r = await pool.query(
            `INSERT INTO consents (user_email, version, client_at) VALUES ($1, $2, $3)
             ON CONFLICT (user_email, version) DO NOTHING`,
            [email, version, when]
        );
        return r.rowCount > 0;
    }

    async function listConsents(email) {
        if (!usePg()) {
            return [...mem.consents.values()]
                .filter(c => c.email === email)
                .map(c => ({ version: c.version, acceptedAt: c.acceptedAt }))
                .sort((a, b) => b.acceptedAt - a.acceptedAt);
        }
        const r = await pool.query(
            "SELECT version, accepted_at FROM consents WHERE user_email = $1 ORDER BY accepted_at DESC",
            [email]
        );
        return r.rows.map(x => ({ version: x.version, acceptedAt: new Date(x.accepted_at).getTime() }));
    }

    // Borra la cuenta; los pagos, los contadores de uso y el registro de
    // aceptación de términos se conservan.
    async function deleteAccount(email) {
        await deleteAllChats(email);
        await deleteAllProjects(email);
        await clearMemory(email);
        await clearReminders(email);
        await clearConnectors(email);
        await clearReferrals(email);
        if (!usePg()) {
            for (const [ep, sub] of mem.push) if (sub.email === email) mem.push.delete(ep);
            mem.users.delete(email);
            mem.subs.delete(email);
            return;
        }
        await pool.query("DELETE FROM push_subs WHERE user_email = $1", [email]);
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
        getChatContext,
        saveSummary,
        saveChat,
        deleteChat,
        deleteAllChats,
        listProjects, getProject, saveProject, deleteProject,
        getProfile, saveProfile,
        markEmailVerified, isEmailVerified,
        saveEmailCode, getEmailCode, countEmailCodeAttempt, deleteEmailCode,
        upsertUser, getUserCreatedAt,
        getReferralCode, saveReferralCode, findReferrer, addReferral,
        countReferrals, listRedeems, addRedeem, removeRedeem, resetUsageWindow,
        getSubscription,
        setSubscription,
        recordPayment,
        listPayments,
        recordConsent,
        listConsents,
        getUsage,
        nextResetAt,
        getWindow, startWindow, addWindowUsage,
        getSearchWindow, consumeSearchWindow,
        hitRateLimit, purgeRateLimits,
        consumeUsage,
        listMemory, setMemory, deleteMemory, clearMemory,
        getConnector, listConnectors, saveConnector, setConnectorEnabled, touchConnector,
        deleteConnector, logConnector, listConnectorLog, clearConnectors,
        savePushSub, deletePushSub, listPushSubs,
        upsertReminder, deleteReminder, clearReminders, listReminders,
        dueReminders, markReminderSent,
        adminOverview, adminDaily, adminListUsers, adminListPayments,
        MAX_MESSAGES_PER_CHAT
    };
}

module.exports = { createStorage };
