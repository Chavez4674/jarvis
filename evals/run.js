// =====================================================
// EVALUACIONES DE CALIDAD DE LA IA
//
//   npm run evals        -> manda cada caso a tu modelo y revisa la respuesta
//   npm run evals:dry    -> solo valida los casos y muestra el prompt (sin gastar tokens)
//
// Usa las mismas variables que el servidor (AI_API_KEY, AI_BASE_URL, AI_MODEL).
// Cada caso (evals/cases.json) tiene revisiones automáticas: largo máximo y
// expresiones regulares que la respuesta debe / no debe cumplir.
// Se aprueba si pasa al menos EVALS_MIN (por defecto 0.8) de los casos.
// Para comparar dos modelos o dos prompts, corre los evals antes y después.
// =====================================================

require("dotenv").config();
const fs = require("fs");
const path = require("path");
const { createPrompts } = require("../prompt");

const DRY = process.argv.includes("--dry");
const MIN = parseFloat(process.env.EVALS_MIN) || 0.8;
const CREATOR = "Fui creado por un estudiante de segundo año de Desarrollo de Software (DSW) del Instituto Nacional de Usulután.";

const prompts = createPrompts({ creatorInfo: CREATOR });
const cases = JSON.parse(fs.readFileSync(path.join(__dirname, "cases.json"), "utf8"));

// "(?i)" al inicio = sin distinguir mayúsculas; "(?m)" = multilínea; se pueden combinar.
function rx(source) {
    let flags = "";
    let s = source;
    for (;;) {
        const m = s.match(/^\(\?([im]+)\)/);
        if (!m) break;
        for (const f of m[1]) if (!flags.includes(f)) flags += f;
        s = s.slice(m[0].length);
    }
    return new RegExp(s, flags);
}

function systemFor(c) {
    const text = c.user;
    const intent = prompts.detectIntent(text);
    return prompts.buildSystemPrompt(
        { personality: "jarvis" },
        { inputMode: c.mode === "voice" ? "voice" : "text", wantsFile: intent.wantsFile, hasTools: false, hasWeb: false }
    );
}

function grade(c, answer) {
    const fails = [];
    const k = c.checks || {};
    if (k.maxChars && answer.length > k.maxChars) fails.push("largo " + answer.length + " > " + k.maxChars);
    (k.mustMatch || []).forEach(s => { if (!rx(s).test(answer)) fails.push("falta: " + s); });
    (k.mustNotMatch || []).forEach(s => { if (rx(s).test(answer)) fails.push("sobra: " + s); });
    return fails;
}

async function main() {

    // Validación de los casos (también en modo dry).
    const ids = new Set();
    cases.forEach(c => {
        if (!c.id || !c.user || !c.checks) throw new Error("Caso incompleto: " + JSON.stringify(c).slice(0, 80));
        if (ids.has(c.id)) throw new Error("Id repetido: " + c.id);
        ids.add(c.id);
        const k = c.checks;
        [...(k.mustMatch || []), ...(k.mustNotMatch || [])].forEach(s => rx(s)); // regex válidas
    });

    if (DRY) {
        const byCat = {};
        cases.forEach(c => (byCat[c.category] = (byCat[c.category] || 0) + 1));
        console.log("✔ " + cases.length + " casos válidos:", JSON.stringify(byCat));
        console.log("Prompt de ejemplo: " + systemFor(cases[0]).length + " caracteres.");
        return;
    }

    const key = process.env.AI_API_KEY || process.env.GROQ_API_KEY;
    if (!key) {
        console.error("Falta AI_API_KEY (o GROQ_API_KEY). Usa 'npm run evals:dry' para probar sin clave.");
        process.exit(2);
    }

    const OpenAI = require("openai");
    const client = new OpenAI({ apiKey: key, baseURL: process.env.AI_BASE_URL || "https://api.groq.com/openai/v1" });
    const model = process.env.AI_MODEL || "openai/gpt-oss-20b";
    console.log("Modelo: " + model + " · " + cases.length + " casos\n");

    let pass = 0;
    const failed = [];

    for (const c of cases) {
        let answer = "";
        try {
            const r = await client.chat.completions.create({
                model,
                temperature: 0.3,
                max_tokens: 900,
                messages: [{ role: "system", content: systemFor(c) }, { role: "user", content: c.user }]
            });
            answer = (r.choices[0] && r.choices[0].message && r.choices[0].message.content) || "";
        } catch (e) {
            console.log("⚠️  " + c.id + ": error de la API (" + (e.status || e.message) + ")");
            failed.push({ id: c.id, why: ["error de API"] });
            continue;
        }
        const fails = grade(c, answer);
        if (!fails.length) { pass++; console.log("✅ " + c.id); }
        else { failed.push({ id: c.id, why: fails, answer }); console.log("❌ " + c.id + " — " + fails.join(" | ")); }
        await new Promise(r => setTimeout(r, 400)); // respeta el límite del plan gratis
    }

    const rate = pass / cases.length;
    console.log("\nResultado: " + pass + "/" + cases.length + " (" + Math.round(rate * 100) + "%) · mínimo " + Math.round(MIN * 100) + "%");

    fs.mkdirSync(path.join(__dirname, "resultados"), { recursive: true });
    const out = path.join(__dirname, "resultados", new Date().toISOString().replace(/[:.]/g, "-") + ".json");
    fs.writeFileSync(out, JSON.stringify({ model, pass, total: cases.length, failed }, null, 2));
    console.log("Detalle de los fallos: " + path.relative(process.cwd(), out));

    process.exit(rate >= MIN ? 0 : 1);
}

main().catch(e => { console.error(e.message || e); process.exit(1); });
