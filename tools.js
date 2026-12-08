// =====================================================
// HERRAMIENTAS que la IA decide usar sola:
// calculadora, clima (Open-Meteo, sin clave) y búsqueda web.
// =====================================================

// ---------- Calculadora (sin eval) ----------

const FUNCS = {
    sqrt: Math.sqrt, abs: Math.abs, round: Math.round, floor: Math.floor,
    ceil: Math.ceil, ln: Math.log, log: Math.log10,
    sin: Math.sin, cos: Math.cos, tan: Math.tan      // en radianes
};

function calculate(expression) {

    const src = String(expression || "").replace(/\s+/g, "");
    if (!src || src.length > 300) throw new Error("Expresión inválida.");

    const tokens = src.match(/\d+(\.\d+)?|\.\d+|[a-z]+|\*\*|[-+*/^%()]/gi);
    if (!tokens || tokens.join("") !== src) throw new Error("Expresión inválida.");

    let i = 0;
    const peek = () => tokens[i];
    const take = () => tokens[i++];

    function expr() {
        let v = term();
        while (peek() === "+" || peek() === "-") {
            v = take() === "+" ? v + term() : v - term();
        }
        return v;
    }

    function term() {
        let v = unary();
        while (peek() === "*" || peek() === "/" || peek() === "%") {
            const op = take();
            const r = unary();
            v = op === "*" ? v * r : op === "/" ? v / r : v % r;
        }
        return v;
    }

    // -2^2 = -4: la potencia va antes que el signo.
    function unary() {
        if (peek() === "-") { take(); return -unary(); }
        if (peek() === "+") { take(); return unary(); }
        const base = atom();
        if (peek() === "^" || peek() === "**") { take(); return base ** unary(); }
        return base;
    }

    function atom() {
        const t = take();
        if (t === "(") {
            const v = expr();
            if (take() !== ")") throw new Error("Falta un paréntesis.");
            return v;
        }
        if (/^[\d.]/.test(t || "")) return Number(t);
        const name = String(t || "").toLowerCase();
        if (name === "pi") return Math.PI;
        if (Object.hasOwn(FUNCS, name) && peek() === "(") return FUNCS[name](atom());
        throw new Error("Expresión inválida.");
    }

    const result = expr();
    if (i !== tokens.length || !Number.isFinite(result)) {
        throw new Error("No se puede calcular.");
    }
    // Quita el ruido de coma flotante (0.1+0.2).
    return Number(result.toPrecision(15));
}

// ---------- Clima ----------

async function getJson(url) {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error("HTTP " + res.status);
    return res.json();
}

async function weather(place) {
    const name = String(place || "").trim().slice(0, 80);
    if (!name) throw new Error("Falta el lugar.");

    const geo = await getJson(
        "https://geocoding-api.open-meteo.com/v1/search?count=1&language=es&name=" +
        encodeURIComponent(name));
    const p = geo.results && geo.results[0];
    if (!p) return { error: "No encontré ese lugar. Prueba solo con la ciudad." };

    const data = await getJson(
        "https://api.open-meteo.com/v1/forecast?latitude=" + p.latitude +
        "&longitude=" + p.longitude + "&timezone=auto&forecast_days=3" +
        "&current=temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,wind_speed_10m" +
        "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max");

    return {
        lugar: [p.name, p.admin1, p.country].filter(Boolean).join(", "),
        fuente: "Open-Meteo",
        nota: "weather_code usa la tabla WMO; temperaturas en °C, viento en km/h.",
        actual: data.current,
        dias: data.daily
    };
}

// ---------- Definiciones y ejecución ----------

function def(name, description, param) {
    return {
        type: "function",
        function: {
            name,
            description,
            parameters: {
                type: "object",
                properties: { [param]: { type: "string" } },
                required: [param]
            }
        }
    };
}

// webSearch: función async (query) -> resultados, o null si no hay búsqueda.
function createToolbox({ webSearch }) {

    const definitions = [
        def("calculator",
            "Calcula con exactitud. Operadores + - * / % ^ y paréntesis; sqrt, log, ln, sin, cos, tan, pi. Punto decimal, sin separador de miles.",
            "expression"),
        def("weather", "Clima actual y pronóstico de 3 días de una ciudad.", "place")
    ];

    if (webSearch) {
        definitions.push(def("web_search",
            "Busca en internet. Úsala solo para datos actuales o que cambian: noticias, precios, resultados, cargos, lanzamientos.",
            "query"));
    }

    async function run(name, rawArgs) {
        try {
            const args = JSON.parse(rawArgs || "{}");
            if (name === "calculator") return JSON.stringify({ result: calculate(args.expression) });
            if (name === "weather") return JSON.stringify(await weather(args.place));
            if (name === "web_search" && webSearch) return JSON.stringify(await webSearch(String(args.query || "")));
            return JSON.stringify({ error: "Herramienta desconocida." });
        } catch (error) {
            return JSON.stringify({ error: error.message || "La herramienta falló." });
        }
    }

    return { definitions, run };
}

module.exports = { createToolbox, calculate };
