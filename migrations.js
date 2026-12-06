// =====================================================
// MIGRACIONES DE LA BASE DE DATOS (Postgres)
//
// Cada migración se aplica UNA sola vez y queda registrada en la tabla
// schema_migrations. Para cambiar el esquema más adelante, agrega una
// migración nueva al final con el siguiente id; NO edites las anteriores.
//
// Las migraciones 1-3 usan IF NOT EXISTS, así que son seguras en una base
// que ya tenía las tablas creadas por la versión anterior de db.js.
// =====================================================

const migrations = [
    {
        id: 1,
        name: "sesiones, estado (kv) y chats",
        sql: `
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
        `
    },
    {
        id: 2,
        name: "usuarios",
        sql: `
            CREATE TABLE IF NOT EXISTS users (
                email          TEXT PRIMARY KEY,
                google_id      TEXT,
                name           TEXT,
                photo          TEXT,
                first_login_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                last_login_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
                login_count    INTEGER NOT NULL DEFAULT 1
            );
        `
    },
    {
        id: 3,
        name: "contadores de uso (cuotas diarias)",
        sql: `
            CREATE TABLE IF NOT EXISTS usage_counters (
                key   TEXT NOT NULL,
                day   DATE NOT NULL,
                count INTEGER NOT NULL DEFAULT 0,
                PRIMARY KEY (key, day)
            );
            CREATE INDEX IF NOT EXISTS usage_counters_day_idx ON usage_counters (day);
        `
    },
    {
        id: 4,
        name: "planes de usuario (gratis, pro, ilimitado)",
        sql: `
            ALTER TABLE users ADD COLUMN IF NOT EXISTS plan TEXT NOT NULL DEFAULT 'free';
            ALTER TABLE users ADD COLUMN IF NOT EXISTS plan_expires_at TIMESTAMPTZ;
        `
    }
];

// Número fijo para el candado de Postgres: evita que dos instancias del
// servidor migren al mismo tiempo cuando arrancan a la vez.
const MIGRATION_LOCK_ID = 727274;

// `client` debe ser una conexión única (pool.connect()), no el pool:
// el candado y las transacciones viven en una sola conexión.
async function runMigrations(client, list = migrations, log = () => {}) {

    await client.query("SELECT pg_advisory_lock($1)", [MIGRATION_LOCK_ID]);

    try {

        await client.query(`
            CREATE TABLE IF NOT EXISTS schema_migrations (
                id         INTEGER PRIMARY KEY,
                name       TEXT NOT NULL,
                applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
            )
        `);

        const done = await client.query("SELECT id FROM schema_migrations");
        const applied = new Set(done.rows.map(r => Number(r.id)));
        const pending = [...list]
            .sort((a, b) => a.id - b.id)
            .filter(m => !applied.has(m.id));

        for (const m of pending) {

            await client.query("BEGIN");

            try {
                await client.query(m.sql);
                await client.query(
                    "INSERT INTO schema_migrations (id, name) VALUES ($1, $2)",
                    [m.id, m.name]
                );
                await client.query("COMMIT");
            } catch (error) {
                await client.query("ROLLBACK").catch(() => {});
                error.message = `Migración ${m.id} (${m.name}): ${error.message}`;
                throw error;
            }

            log(`Migración ${m.id} aplicada: ${m.name}`);
        }

        return pending.length;

    } finally {
        await client.query("SELECT pg_advisory_unlock($1)", [MIGRATION_LOCK_ID])
            .catch(() => {});
    }
}

module.exports = { migrations, runMigrations };
