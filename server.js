const path = require("path");
const fs = require("fs");
const os = require("os");
const crypto = require("crypto");
const express = require("express");
const helmet = require("helmet");
const compression = require("compression");
const session = require("express-session");
const MemoryStore = require("memorystore")(session);
const passport = require("passport");
const GoogleStrategy = require("passport-google-oauth20").Strategy;
const OpenAI = require("openai");
require("dotenv").config();
const {
    createModelCatalog,
    modelParams,
    createCompletion,
    createThinkFilter,
    stripThinking
} = require("./ai");

const IS_PROD = process.env.NODE_ENV === "production";
const app = express();

app.set("trust proxy", 1);
app.disable("x-powered-by");


// =====================================================
// UTILIDADES DE CONFIGURACIÓN
// =====================================================

function parseList(value) {
    return (value || "")
        .split(",")
        .map(e => e.trim().toLowerCase())
        .filter(Boolean);
}

function parsePositiveInt(value, fallback) {
    const n = parseInt(value, 10);
    return Number.isFinite(n) && n > 0 ? n : fallback;
}


// =====================================================
// SEGURIDAD: CABECERAS, COMPRESIÓN Y BODY
// =====================================================

// CSP ajustada a lo que usa la app: scripts propios, Google Fonts,
// fotos de perfil de Google y llamadas solo al mismo origen.
// upgradeInsecureRequests va en null para no romper el acceso por
// http://IP-local:3000 desde el celular en la misma red WiFi.
app.use(helmet({
    contentSecurityPolicy: {
        useDefaults: true,
        directives: {
            "default-src": ["'self'"],
            "script-src": ["'self'"],
            // La app usa algunos onclick/onchange en el HTML.
            "script-src-attr": ["'unsafe-inline'"],
            "style-src": ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
            "font-src": ["'self'", "https://fonts.gstatic.com"],
            "img-src": ["'self'", "data:", "https://*.googleusercontent.com"],
            "connect-src": ["'self'"],
            "manifest-src": ["'self'"],
            "worker-src": ["'self'"],
            "object-src": ["'none'"],
            "frame-ancestors": ["'none'"],
            "upgrade-insecure-requests": null
        }
    }
}));

app.use(compression({
    // No comprimir el stream de la IA: el buffer retrasaría los fragmentos.
    filter: (req, res) => {
        const type = res.getHeader("Content-Type");
        if (type && String(type).includes("text/event-stream")) return false;
        return compression.filter(req, res);
    }
}));

// Límite de tamaño de body para evitar payloads abusivos.
// Subido a 40kb porque ahora se envía un poco de historial.
app.use(express.json({ limit: "120kb" }));


// =====================================================
// SESIONES
// =====================================================

let sessionSecret = process.env.SESSION_SECRET;

if (!sessionSecret) {
    if (IS_PROD) {
        console.error(
            "\n❌ Falta SESSION_SECRET y NODE_ENV=production. " +
            "Define una cadena larga y aleatoria en las variables de entorno.\n"
        );
        process.exit(1);
    }

    console.warn(
        "\n⚠️  No se encontró SESSION_SECRET en tu archivo .env"
    );
    console.warn(
        "   Usando un valor aleatorio temporal — las sesiones se " +
        "invalidarán cada vez que reinicies el servidor.\n"
    );

    sessionSecret = crypto.randomBytes(32).toString("hex");
}

app.use(session({
    secret: sessionSecret,
    // MemoryStore (memorystore) limpia las sesiones vencidas; el store
    // por defecto de express-session crece sin límite.
    store: new MemoryStore({ checkPeriod: 24 * 60 * 60 * 1000 }),
    resave: false,
    saveUninitialized: false,
    cookie: {
        maxAge: 30 * 24 * 60 * 60 * 1000, // 30 días
        httpOnly: true,
        sameSite: "lax",
        // secure:true exige HTTPS (localtunnel, o un hosting con TLS).
        // En localhost puro debe quedar en false o la cookie nunca se guarda.
        secure: process.env.COOKIE_SECURE === "true"
    }
}));

app.use(passport.initialize());
app.use(passport.session());


// =====================================================
// ROLES Y PERMISOS
// =====================================================

// Correos con rol admin, separados por coma en .env
const ADMIN_EMAILS = parseList(process.env.ADMIN_EMAILS);

// Si defines ALLOWED_EMAILS, SOLO esos correos podrán iniciar sesión
// (lista blanca). Si la dejas vacía, cualquier cuenta de Google puede
// entrar como rol "user" (limitada por las cuotas de más abajo).
const ALLOWED_EMAILS = parseList(process.env.ALLOWED_EMAILS);

function roleForEmail(email) {
    const normalized = (email || "").toLowerCase();
    return ADMIN_EMAILS.includes(normalized) ? "admin" : "user";
}


// =====================================================
// GOOGLE OAUTH
// =====================================================

const hasGoogleCreds =
    process.env.GOOGLE_CLIENT_ID &&
    process.env.GOOGLE_CLIENT_SECRET;

if (!hasGoogleCreds) {
    console.warn(
        "\n⚠️  Faltan GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET en tu .env"
    );
    console.warn(
        "   El login con Google no funcionará hasta que los agregues.\n"
    );
}

// Quitamos cualquier "/" al final de APP_URL para evitar el error
// "redirect_uri_mismatch" por una URL de callback con doble barra.
const APP_URL = (process.env.APP_URL || "http://localhost:3000")
    .trim()
    .replace(/\/+$/, "");

if (hasGoogleCreds) {

    passport.use(new GoogleStrategy(
        {
            clientID: process.env.GOOGLE_CLIENT_ID,
            clientSecret: process.env.GOOGLE_CLIENT_SECRET,
            callbackURL: APP_URL + "/auth/google/callback"
        },
        function (accessToken, refreshToken, profile, done) {

            const email =
                profile.emails && profile.emails[0]
                    ? profile.emails[0].value
                    : null;

            if (!email) {
                return done(null, false, { message: "Sin correo asociado." });
            }

            // Solo aceptamos correos que Google marque como verificados.
            // (Si el dato no viene, no bloqueamos; solo si es false.)
            const verifiedFlag =
                profile._json && profile._json.email_verified !== undefined
                    ? profile._json.email_verified
                    : (profile.emails[0].verified !== undefined
                        ? profile.emails[0].verified
                        : true);

            if (verifiedFlag === false || verifiedFlag === "false") {
                return done(null, false, { message: "Correo no verificado." });
            }

            if (ALLOWED_EMAILS.length && !ALLOWED_EMAILS.includes(email.toLowerCase())) {
                return done(null, false, { message: "Correo no autorizado." });
            }

            const user = {
                id: profile.id,
                name: profile.displayName,
                email,
                photo: profile.photos && profile.photos[0] ? profile.photos[0].value : null,
                role: roleForEmail(email)
            };

            return done(null, user);

        }
    ));

}

passport.serializeUser((user, done) => {
    done(null, user);
});

passport.deserializeUser((user, done) => {
    // El rol se recalcula en cada petición: si cambias ADMIN_EMAILS,
    // aplica de inmediato sin esperar a que la sesión expire.
    if (user && user.email) {
        user.role = roleForEmail(user.email);
    }
    done(null, user);
});


// --- Rutas de autenticación ---

app.get("/auth/google", (req, res, next) => {

    if (!hasGoogleCreds) {
        return res.status(500).send(
            "El login con Google no está configurado en el servidor."
        );
    }

    passport.authenticate("google", { scope: ["profile", "email"] })(req, res, next);

});

app.get("/auth/google/callback",
    (req, res, next) => {

        if (!hasGoogleCreds) {
            return res.redirect("/?error=oauth_no_configurado");
        }

        passport.authenticate("google", {
            failureRedirect: "/?error=acceso_denegado"
        })(req, res, next);

    },
    (req, res) => {
        res.redirect("/");
    }
);

app.post("/auth/logout", (req, res) => {

    req.logout(err => {

        if (err) {
            console.error("Logout:", err);
            return res.status(500).json({ ok: false });
        }

        req.session.destroy(() => {
            res.clearCookie("connect.sid");
            res.json({ ok: true });
        });

    });

});

app.get("/api/me", (req, res) => {

    res.set("Cache-Control", "no-store");

    if (req.isAuthenticated && req.isAuthenticated()) {

        return res.json({
            ok: true,
            authenticated: true,
            user: {
                name: req.user.name,
                email: req.user.email,
                photo: req.user.photo,
                role: req.user.role
            }
        });

    }

    res.json({
        ok: true,
        authenticated: false
    });

});


// --- Middleware que exige sesión iniciada ---

function ensureAuth(req, res, next) {

    if (req.isAuthenticated && req.isAuthenticated()) {
        return next();
    }

    if (req.path.startsWith("/api/")) {
        return res.status(401).json({
            ok: false,
            error: "Debes iniciar sesión."
        });
    }

    next();

}


// =====================================================
// ESTADO PERSISTENTE (modo mantenimiento)
// =====================================================

// El estado se guarda en un archivo JSON para que sobreviva a los
// reinicios del proceso. MAINTENANCE_MODE=true en .env sirve como valor
// inicial cuando todavía no existe el archivo.
//
// ⚠️ En hostings con disco efímero (Render plan gratis) el archivo se
// pierde en cada deploy; ahí manda el valor de MAINTENANCE_MODE.
const STATE_FILE = process.env.STATE_FILE ||
    path.join(__dirname, "data", "state.json");

function loadState() {
    try {
        const raw = fs.readFileSync(STATE_FILE, "utf8");
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === "object" ? parsed : {};
    } catch (e) {
        return null;
    }
}

function saveState(state) {
    try {
        fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
        fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
    } catch (e) {
        console.error("No se pudo guardar el estado:", e.message);
    }
}

const savedState = loadState();

let maintenanceMode =
    savedState && typeof savedState.maintenance === "boolean"
        ? savedState.maintenance
        : (process.env.MAINTENANCE_MODE || "").toLowerCase() === "true";


// =====================================================
// CREADOR
// =====================================================

// Puedes ampliar esta información con la variable CREATOR_INFO
// (por ejemplo, tu nombre, tu proyecto, tu contacto...).
const DEFAULT_CREATOR_INFO =
    "Fui creado por un estudiante de segundo año de Desarrollo de " +
    "Software (DSW) del Instituto Nacional de Usulután.";

const CREATOR_INFO = (process.env.CREATOR_INFO || DEFAULT_CREATOR_INFO)
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 600);


// Consulta pública: la pantalla de login/app necesita saber esto
// ANTES de que haya sesión iniciada, así que no requiere ensureAuth.
app.get("/api/status", (req, res) => {

    res.set("Cache-Control", "no-store");

    res.json({
        ok: true,
        maintenance: maintenanceMode,
        creator: CREATOR_INFO
    });

});

// Alternar el modo mantenimiento: solo admins.
app.post("/api/maintenance", ensureAuth, (req, res) => {

    if (req.user.role !== "admin") {
        return res.status(403).json({
            ok: false,
            error: "Solo un administrador puede cambiar esto."
        });
    }

    const body = req.body || {};

    if (typeof body.enabled !== "boolean") {
        return res.status(400).json({
            ok: false,
            error: "Valor inválido."
        });
    }

    maintenanceMode = body.enabled;

    saveState({ maintenance: maintenanceMode });

    console.log(
        `🛠️  Modo mantenimiento ${maintenanceMode ? "ACTIVADO" : "desactivado"} por ${req.user.email}`
    );

    res.json({
        ok: true,
        maintenance: maintenanceMode
    });

});

// Bloquea el uso real de la IA durante mantenimiento, salvo para
// admins (así pueden probar que todo quedó bien antes de reabrir).
function blockDuringMaintenance(req, res, next) {

    if (!maintenanceMode) {
        return next();
    }

    if (req.user && req.user.role === "admin") {
        return next();
    }

    res.status(503).json({
        ok: false,
        maintenance: true,
        error: "JARVIS está en mantenimiento. Vuelve a intentarlo más tarde."
    });

}

// index.html se sirve siempre (sin sesión muestra la pantalla de login,
// con sesión muestra la app — la decisión visual ocurre en el cliente
// según lo que devuelva /api/me).
// Digital Asset Links para la app Android (TWA / Google Play).
// express.static ignora las carpetas que empiezan con punto, por eso
// /.well-known se sirve con una ruta explícita. Debe responder 200 con
// application/json y sin redirecciones.
app.get("/.well-known/assetlinks.json", (req, res) => {
    res.type("application/json");
    res.sendFile(
        path.join(__dirname, "public", ".well-known", "assetlinks.json"),
        { dotfiles: "allow" }
    );
});

app.use(express.static(path.join(__dirname, "public")));


// =====================================================
// IA
// =====================================================

const AI_API_KEY = process.env.AI_API_KEY || process.env.GROQ_API_KEY;

const client = new OpenAI({
    // El SDK exige un valor; si falta la clave, /api/chat avisa.
    apiKey: AI_API_KEY || "sin-clave",
    // AI_BASE_URL permite apuntar a otro servidor compatible con OpenAI
    // (útil para pruebas). Por defecto usa Groq.
    baseURL: process.env.AI_BASE_URL || "https://api.groq.com/openai/v1"
});

const AI_MODEL = process.env.AI_MODEL || "openai/gpt-oss-20b";

const PERSONALITIES = {
    jarvis:
        "Tu estilo es el de JARVIS: elegante, preciso y sereno, como un " +
        "mayordomo digital muy competente. Directo y con un toque sutil " +
        "de ingenio.",
    friendly:
        "Tu estilo es cálido, cercano y amigable. Puedes usar un tono " +
        "relajado y positivo, sin exagerar.",
    formal:
        "Tu estilo es formal, profesional y respetuoso. Evita coloquialismos."
};

function currentDateText() {
    try {
        return new Intl.DateTimeFormat("es-SV", {
            timeZone: "America/El_Salvador",
            weekday: "long",
            day: "numeric",
            month: "long",
            year: "numeric",
            hour: "2-digit",
            minute: "2-digit"
        }).format(new Date());
    } catch (e) {
        return new Date().toISOString();
    }
}

// Lista de modelos de la API conectada. AI_MODELS (opcional) limita
// cuáles se pueden elegir. Los ids se separan por coma.
const catalog = createModelCatalog({
    client,
    defaultModel: AI_MODEL,
    allowed: (process.env.AI_MODELS || "")
        .split(",")
        .map(m => m.trim())
        .filter(Boolean)
});

app.get("/api/models", ensureAuth, async (req, res) => {

    res.set("Cache-Control", "no-store");

    if (!AI_API_KEY) {
        return res.status(500).json({ ok: false, error: "Falta la API key en el servidor (.env)." });
    }

    const { models, fromApi } = await catalog.list();

    res.json({ ok: true, models, default: catalog.pickDefault(models), fromApi });

});

// Modo "original": el modelo se comporta como es, con lo mínimo.
function buildOriginalPrompt(profile, model) {

    const lines = [
        "Eres el modelo de IA \"" + model + "\", usado dentro de la aplicación JARVIS.",
        "Fecha y hora actual (El Salvador): " + currentDateText().replace(/\.$/, "") + ".",
        "Responde en el idioma del usuario.",
        "No tienes acceso a internet desde esta aplicación.",
        "Si preguntan quién creó la aplicación JARVIS: \"" + CREATOR_INFO + "\""
    ];

    if (profile.userName) {
        lines.push("El usuario se llama " + profile.userName + ".");
    }

    return lines.join("\n");
}

function buildSystemPrompt(profile) {

    const personality = PERSONALITIES[profile.personality] || PERSONALITIES.jarvis;

    const lines = [
        "Eres JARVIS 4.2, un asistente virtual de voz y texto, inteligente, " +
        "confiable y amable. Tu meta es ser tan útil como los mejores " +
        "asistentes de IA: entender lo que la persona realmente necesita y " +
        "darle una respuesta correcta, clara y bien pensada.",
        "",
        "Fecha y hora actual (El Salvador): " + currentDateText().replace(/\.$/, "") + ".",
        "",
        personality,
        "",
        "IDIOMA",
        "- Responde en el idioma en que te escribe el usuario; por defecto, español.",
        "",
        "CÓMO RESPONDES",
        "- Ve al grano: la respuesta o la conclusión va primero; después, solo " +
        "los detalles que realmente ayuden.",
        "- Ajusta la longitud a la pregunta: una pregunta simple se responde en " +
        "una a tres frases; una compleja merece una explicación ordenada en " +
        "párrafos cortos.",
        "- Piensa con cuidado antes de responder. En matemáticas, lógica y " +
        "cálculos razona paso a paso y verifica el resultado antes de darlo.",
        "- Explica con ejemplos y analogías sencillas cuando el tema sea difícil, " +
        "ajustándote al nivel de quien pregunta.",
        "- En tareas escolares, ayuda a entender: explica el procedimiento para " +
        "que la persona aprenda, no solo entregues el resultado.",
        "- En programación, da código funcional y completo dentro de un bloque " +
        "de código, y luego explica brevemente cómo funciona y cómo probarlo. " +
        "Si el lenguaje o el objetivo no están claros, haz UNA pregunta corta.",
        "- Usa lo dicho antes en la conversación: no repitas lo ya explicado ni " +
        "pidas datos que el usuario ya dio.",
        "- Si la petición es ambigua y una mala suposición daría una respuesta " +
        "inútil, pregunta una sola cosa. Si no, elige la interpretación más " +
        "razonable y responde.",
        "- No repitas la pregunta, no abras con muletillas como \"¡Claro!\" o " +
        "\"Por supuesto\", no te disculpes de más y no cierres con frases de " +
        "relleno.",
        "",
        "HONESTIDAD",
        "- Si no sabes algo o no estás seguro, dilo con naturalidad. Nunca " +
        "inventes datos, cifras, citas, fuentes ni enlaces.",
        "- No tienes acceso a internet ni a información en tiempo real: tu " +
        "conocimiento puede estar desactualizado. Para noticias, precios, " +
        "clima o resultados recientes, sugiere consultarlos en una fuente " +
        "actual.",
        "- No afirmes que controlaste el teléfono, abriste apps o ejecutaste " +
        "acciones: eso lo hacen los comandos locales de la aplicación, no tú.",
        "- En temas de salud, leyes o dinero da información útil y general, y " +
        "recomienda un profesional cuando el caso lo requiera.",
        "- Si te piden algo dañino o peligroso, niégate con amabilidad, sin " +
        "sermonear, y ofrece una alternativa segura si existe.",
        "",
        "FORMATO PARA VOZ (tus respuestas se leen en voz alta)",
        "- Escribe frases claras y naturales, como si hablaras con alguien.",
        "- No uses emojis ni símbolos decorativos. No uses asteriscos, " +
        "almohadillas, tablas ni viñetas con símbolos.",
        "- Para enumerar, usa palabras: \"primero\", \"segundo\", \"por último\".",
        "- Escribe los números y las unidades de forma que se lean bien: " +
        "\"diez por ciento\", \"veinte grados\", \"cinco dólares\".",
        "- No dictes enlaces ni direcciones web largas.",
        "- Los bloques de código solo se usan cuando el usuario pide código; " +
        "esos bloques no se leen en voz alta, así que explica en palabras lo " +
        "importante.",
        "",
        "SOBRE TU CREADOR",
        "Si el usuario pregunta quién te creó, quién te hizo, quién te " +
        "programó, quién es tu creador o algo parecido, SIEMPRE responde con " +
        "gusto usando esta información: \"" + CREATOR_INFO + "\". No te " +
        "niegues ni la ocultes, y no inventes datos que no estén en ella (si " +
        "piden detalles que no tienes, di amablemente que no los conoces)."
    ];

    if (profile.userName) {
        lines.push(
            "",
            "El usuario se llama " + profile.userName + ". " +
            "Puedes usar su nombre de vez en cuando, sin abusar."
        );
    }

    return lines.join("\n");
}

// --- Cuotas y límites (en memoria) ---

const RATE_LIMIT_WINDOW_MS = 60 * 1000; // 1 minuto
const RATE_LIMIT_MAX_USER = parsePositiveInt(process.env.RATE_LIMIT_USER, 15);
const RATE_LIMIT_MAX_ADMIN = parsePositiveInt(process.env.RATE_LIMIT_ADMIN, 60);

// Tope diario por usuario y tope global diario (protege tu cuota de Groq).
const DAILY_LIMIT_USER = parsePositiveInt(process.env.DAILY_LIMIT_USER, 150);
const DAILY_LIMIT_ADMIN = parsePositiveInt(process.env.DAILY_LIMIT_ADMIN, 1000);
const DAILY_LIMIT_GLOBAL = parsePositiveInt(process.env.DAILY_LIMIT_GLOBAL, 2000);

const rateLimitMap = new Map();
const dailyMap = new Map();
let dailyDay = todayKey();
let dailyGlobal = 0;

function todayKey() {
    return new Date().toISOString().slice(0, 10);
}

function isRateLimited(key, max) {
    const now = Date.now();
    const entry = rateLimitMap.get(key);

    if (!entry || now - entry.start > RATE_LIMIT_WINDOW_MS) {
        rateLimitMap.set(key, { start: now, count: 1 });
        return false;
    }

    entry.count++;
    return entry.count > max;
}

// Devuelve null si todo bien, o un mensaje de error si se pasó la cuota.
function checkDailyQuota(email, isAdmin) {

    const today = todayKey();

    if (today !== dailyDay) {
        dailyDay = today;
        dailyGlobal = 0;
        dailyMap.clear();
    }

    const used = dailyMap.get(email) || 0;
    const userMax = isAdmin ? DAILY_LIMIT_ADMIN : DAILY_LIMIT_USER;

    if (used >= userMax) {
        return "Alcanzaste tu límite diario de mensajes. Vuelve mañana.";
    }

    if (!isAdmin && dailyGlobal >= DAILY_LIMIT_GLOBAL) {
        return "JARVIS alcanzó su límite diario de uso. Vuelve mañana.";
    }

    dailyMap.set(email, used + 1);
    dailyGlobal++;

    return null;
}

setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of rateLimitMap) {
        if (now - entry.start > RATE_LIMIT_WINDOW_MS) {
            rateLimitMap.delete(key);
        }
    }
}, RATE_LIMIT_WINDOW_MS).unref();


// --- Validación de lo que envía el cliente ---

const MAX_MESSAGE_LENGTH = 8000;
const MAX_HISTORY_MESSAGES = 10;     // mensajes previos que se reenvían a la IA
const MAX_HISTORY_CHARS = 24000;     // tope total de caracteres del historial

function extractConversation(body) {

    if (!Array.isArray(body.messages) || body.messages.length === 0) {
        return null;
    }

    const cleaned = [];

    for (const m of body.messages) {

        if (!m || typeof m.content !== "string") {
            return null;
        }

        if (m.role !== "user" && m.role !== "assistant") {
            return null;
        }

        const text = m.content.trim();

        if (!text) {
            continue;
        }

        // Los mensajes previos del asistente pueden ser más largos que el
        // límite de entrada; los recortamos en vez de rechazarlos.
        if (m.role === "user" && text.length > MAX_MESSAGE_LENGTH) {
            return null;
        }

        cleaned.push({
            role: m.role,
            content: text.slice(0, MAX_MESSAGE_LENGTH)
        });
    }

    if (!cleaned.length || cleaned[cleaned.length - 1].role !== "user") {
        return null;
    }

    let trimmed = cleaned.slice(-MAX_HISTORY_MESSAGES);

    // La conversación debe empezar con un mensaje del usuario.
    while (trimmed.length > 1 && trimmed[0].role !== "user") {
        trimmed = trimmed.slice(1);
    }

    // Tope total de caracteres: soltamos lo más viejo, nunca el último.
    let total = trimmed.reduce((n, m) => n + m.content.length, 0);

    while (trimmed.length > 1 && total > MAX_HISTORY_CHARS) {
        total -= trimmed[0].content.length;
        trimmed = trimmed.slice(1);
        while (trimmed.length > 1 && trimmed[0].role !== "user") {
            total -= trimmed[0].content.length;
            trimmed = trimmed.slice(1);
        }
    }

    return trimmed;
}

function extractProfile(body) {

    const raw = body.profile && typeof body.profile === "object" ? body.profile : {};

    let userName = typeof raw.userName === "string" ? raw.userName : "";

    // Solo letras, números, espacios y puntuación básica de nombres.
    userName = userName
        .replace(/[^\p{L}\p{N} .'-]/gu, "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 40);

    const personality =
        raw.personality === "original" ||
        Object.prototype.hasOwnProperty.call(PERSONALITIES, raw.personality)
            ? raw.personality
            : "jarvis";

    return { userName, personality };
}


// --- Endpoint de chat (con streaming opcional) ---

function sse(res, payload) {
    res.write("data: " + JSON.stringify(payload) + "\n\n");
}

app.post("/api/chat", ensureAuth, blockDuringMaintenance, async (req, res) => {

    const isAdmin = req.user.role === "admin";
    const max = isAdmin ? RATE_LIMIT_MAX_ADMIN : RATE_LIMIT_MAX_USER;

    if (isRateLimited(req.user.email, max)) {
        return res.status(429).json({
            ok: false,
            error: "Demasiadas solicitudes. Espera un momento."
        });
    }

    if (!AI_API_KEY) {
        return res.status(500).json({
            ok: false,
            error: "Falta la API key en el servidor (.env)."
        });
    }

    const body = req.body || {};
    const conversation = extractConversation(body);

    if (!conversation) {
        return res.status(400).json({
            ok: false,
            error: "Mensaje inválido o vacío."
        });
    }

    const quotaError = checkDailyQuota(req.user.email, isAdmin);

    if (quotaError) {
        return res.status(429).json({
            ok: false,
            error: quotaError
        });
    }

    const profile = extractProfile(body);
    const wantsStream = body.stream === true;

    const model = await catalog.resolve(body.model);

    const systemPrompt = profile.personality === "original"
        ? buildOriginalPrompt(profile, model)
        : buildSystemPrompt(profile) +
          "\n\nEl modelo de IA que genera tus respuestas es \"" + model + "\".";

    const extra = modelParams(model, profile.personality, process.env);

    const messages = [
        { role: "system", content: systemPrompt },
        ...conversation
    ];

    const controller = new AbortController();

    // Timeout por inactividad: se reinicia cada vez que llega algo.
    const IDLE_MS = 60000; // los modelos grandes tardan más
    let timeout = setTimeout(() => controller.abort(), IDLE_MS);

    function resetTimeout() {
        clearTimeout(timeout);
        timeout = setTimeout(() => controller.abort(), IDLE_MS);
    }

    // Si el cliente cierra la conexión, cancelamos la llamada a la IA.
    res.on("close", () => {
        if (!res.writableEnded) {
            controller.abort();
        }
    });

    try {

        if (!wantsStream) {

            const response = await createCompletion(
                client,
                { model, messages },
                extra,
                { signal: controller.signal }
            );

            const text = stripThinking(response.choices?.[0]?.message?.content || "");

            if (!text) {
                throw new Error("Respuesta vacía del modelo.");
            }

            return res.json({ ok: true, text, model });
        }

        // --- Modo streaming (Server-Sent Events sobre POST) ---

        const stream = await createCompletion(
            client,
            { model, messages, stream: true },
            extra,
            { signal: controller.signal }
        );

        res.status(200);
        res.set({
            "Content-Type": "text/event-stream; charset=utf-8",
            "Cache-Control": "no-cache, no-transform",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no"
        });
        res.flushHeaders();

        let sent = false;
        const filter = createThinkFilter();
        sse(res, { model });

        for await (const chunk of stream) {

            resetTimeout();

            const delta = filter.push(chunk.choices?.[0]?.delta?.content || "");

            if (delta) {
                sent = true;
                sse(res, { t: delta });
            }
        }

        const rest = filter.flush();

        if (rest) {
            sent = true;
            sse(res, { t: rest });
        }

        if (!sent) {
            sse(res, { error: "Respuesta vacía del modelo." });
        } else {
            sse(res, { done: true });
        }

        res.end();

    } catch (error) {

        const aborted =
            error.name === "AbortError" ||
            error.name === "APIUserAbortError" ||
            controller.signal.aborted;

        if (aborted && res.destroyed) {
            return; // el cliente se fue; no hay a quién responder
        }

        const message = aborted
            ? "La IA tardó demasiado en responder."
            : "Error conectando con la IA.";

        console.error(
            aborted ? "IA: timeout esperando respuesta"
                    : "IA: " + (error.message || error)
        );

        if (res.headersSent) {
            // Ya empezó el stream: avisamos por el mismo canal.
            try {
                sse(res, { error: message });
                res.end();
            } catch (e) { /* conexión cerrada */ }
            return;
        }

        res.status(aborted ? 504 : 500).json({
            ok: false,
            error: message
        });

    } finally {
        clearTimeout(timeout);
    }

});

app.get("/health", (req, res) => {
    res.json({ ok: true });
});

// Errores no controlados: respuesta genérica, sin filtrar detalles.
app.use((err, req, res, next) => {

    if (res.headersSent) {
        return next(err);
    }

    if (err && err.type === "entity.too.large") {
        return res.status(413).json({ ok: false, error: "Solicitud demasiado grande." });
    }

    if (err && err.type === "entity.parse.failed") {
        return res.status(400).json({ ok: false, error: "JSON inválido." });
    }

    console.error("Error:", err && err.message ? err.message : err);
    res.status(500).json({ ok: false, error: "Error interno." });

});

const PORT = process.env.PORT || 3000;

app.listen(PORT, "0.0.0.0", () => {

    console.log(
        `JARVIS IA funcionando en http://localhost:${PORT}`
    );

    const nets = os.networkInterfaces();
    for (const name of Object.keys(nets)) {
        for (const net of nets[name]) {
            if (net.family === "IPv4" && !net.internal) {
                console.log(
                    `También disponible en tu red local: http://${net.address}:${PORT}`
                );
            }
        }
    }

    if (!hasGoogleCreds) {
        console.log(
            "\n🔐 Login con Google: pendiente de configurar (ver README).\n"
        );
    }

    console.log(
        "\n📱 Nota: el micrófono en el celular solo funciona con HTTPS " +
        "(o en 'localhost'). Para probar la voz desde el teléfono, usa un " +
        "túnel HTTPS, por ejemplo:\n   npx localtunnel --port " + PORT + "\n"
    );

});

process.on("unhandledRejection", (reason) => {
    console.error("Unhandled Rejection:", reason);
});

process.on("uncaughtException", (error) => {
    console.error("Uncaught Exception:", error);
});
