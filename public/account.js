/* =====================================================
   CUENTA: inicio con código por correo + pantalla de bienvenida
   - Login: "Continuar con Google" o escribir tu correo y recibir un
     código de 6 dígitos (como Claude).
   - Bienvenida: nombre, fecha de nacimiento, qué te describe mejor y
     algo sobre ti. JARVIS lo usa para adaptar sus respuestas.
   - Ajustes > "Editar perfil" vuelve a abrir el formulario.
   Todo se pinta con textContent (sin innerHTML con datos).
===================================================== */

(function () {

"use strict";

const JX = window.JX = window.JX || {};
const $id = id => document.getElementById(id);

function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
}

async function postJson(url, body, method) {
    const res = await fetch(url, {
        method: method || "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok && data.ok !== false, status: res.status, data };
}


/* =========================
   1. LOGIN CON CÓDIGO
========================= */

const mainBox = $id("loginMain");
const emailForm = $id("emailLogin");
const emailInput = $id("loginEmail");
const codeForm = $id("codeStep");
const codeInput = $id("codeInput");
const boxes = Array.from(document.querySelectorAll("#codeBoxes span"));
const resendBtn = $id("codeResend");
const msg = $id("loginMsg");
const emailToggle = $id("emailToggle");

// El correo queda escondido tras "Usar mi correo"; Google va primero.
if (emailToggle) {
    emailToggle.addEventListener("click", () => {
        emailForm.classList.remove("collapsed");
        emailToggle.setAttribute("aria-expanded", "true");
        emailToggle.hidden = true;
        emailInput.focus();
    });
}

let email = "";
let resendTimer = 0;

function say(text, kind) {
    if (!msg) return;
    msg.textContent = text || "";
    msg.className = "loginMsg" + (text ? " show" : "") + (kind ? " " + kind : "");
}

function busy(button, on, label) {
    if (!button) return;
    if (on) {
        button.dataset.label = button.textContent;
        button.textContent = label;
    } else if (button.dataset.label) {
        button.textContent = button.dataset.label;
    }
    button.disabled = on;
}

function startCountdown(seconds) {
    clearInterval(resendTimer);
    let left = Math.max(0, seconds | 0);
    const paint = () => {
        resendBtn.disabled = left > 0;
        resendBtn.textContent = left > 0 ? "Reenviar en " + left + " s" : "Reenviar código";
    };
    paint();
    resendTimer = setInterval(() => {
        left--;
        paint();
        if (left <= 0) clearInterval(resendTimer);
    }, 1000);
}

function paintBoxes() {
    const v = codeInput.value;
    boxes.forEach((b, i) => {
        b.textContent = v[i] || "";
        b.classList.toggle("filled", Boolean(v[i]));
        b.classList.toggle("cursor", i === Math.min(v.length, 5) && document.activeElement === codeInput);
    });
}

function showCodeStep() {
    mainBox.hidden = true;
    codeForm.hidden = false;
    $id("codeEmail").textContent = email;
    codeInput.value = "";
    paintBoxes();
    setTimeout(() => codeInput.focus(), 60);
}

function showEmailStep() {
    clearInterval(resendTimer);
    codeForm.hidden = true;
    mainBox.hidden = false;
    if (emailToggle) emailToggle.click();
    say("");
    emailInput.focus();
}

async function requestCode(button) {
    say("");
    busy(button, true, "Enviando…");
    const r = await postJson("/auth/email/start", { email });
    busy(button, false);
    if (!r.ok) {
        say(r.data.error || "No pude enviar el código.", "error");
        if (r.data.wait) {
            showCodeStep();
            startCountdown(r.data.wait);
        }
        return false;
    }
    showCodeStep();
    startCountdown(r.data.wait || 60);
    return true;
}

if (emailForm) {

    emailForm.addEventListener("submit", function (e) {
        e.preventDefault();
        const value = emailInput.value.trim().toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value)) {
            say("Escribe un correo válido.", "error");
            emailInput.focus();
            return;
        }
        email = value;
        requestCode(emailForm.querySelector("button"));
    });

    codeInput.addEventListener("input", function () {
        this.value = this.value.replace(/\D/g, "").slice(0, 6);
        paintBoxes();
        say("");
        if (this.value.length === 6) verify();
    });
    codeInput.addEventListener("focus", paintBoxes);
    codeInput.addEventListener("blur", paintBoxes);
    $id("codeBoxes").addEventListener("click", () => codeInput.focus());

    codeForm.addEventListener("submit", function (e) {
        e.preventDefault();
        verify();
    });

    resendBtn.addEventListener("click", async function () {
        if (await requestCode(null)) say("Te enviamos un código nuevo.", "ok");
    });

    $id("codeBack").addEventListener("click", showEmailStep);
}

let verifying = false;

async function verify() {
    const code = codeInput.value;
    if (code.length !== 6 || verifying) {
        if (code.length !== 6) say("Escribe los 6 dígitos.", "error");
        return;
    }
    verifying = true;
    const button = $id("codeVerify");
    busy(button, true, "Verificando…");
    const r = await postJson("/auth/email/verify", { email, code });
    verifying = false;
    if (r.ok) {
        say("¡Listo! Entrando…", "ok");
        // Se recarga para arrancar la app ya con sesión (cookies nuevas).
        location.replace("/");
        return;
    }
    busy(button, false);
    say(r.data.error || "Código incorrecto.", "error");
    codeForm.classList.remove("shake");
    void codeForm.offsetWidth;
    codeForm.classList.add("shake");
    codeInput.value = "";
    paintBoxes();
    codeInput.focus();
    if (r.data.expired) startCountdown(0);
}

// --- Autorrelleno del código ---
// Lee 6 dígitos del portapapeles (si el navegador lo permite) y verifica solo.
function fillFromText(text) {
    const m = String(text || "").match(/(?:^|\D)(\d{6})(?:\D|$)/);
    if (!m || codeForm.hidden || verifying) return false;
    codeInput.value = m[1];
    paintBoxes();
    verify();
    return true;
}

async function tryClipboard() {
    if (codeForm.hidden || !navigator.clipboard || !navigator.clipboard.readText) return false;
    try { return fillFromText(await navigator.clipboard.readText()); } catch (e) { return false; }
}

if (codeForm) {
    // Al volver de la app de correo, intenta rellenar con lo copiado.
    document.addEventListener("visibilitychange", function () {
        if (!document.hidden) tryClipboard();
    });
    codeInput.addEventListener("paste", function (e) {
        const text = (e.clipboardData && e.clipboardData.getData("text")) || "";
        if (fillFromText(text)) e.preventDefault();
    });
    const pasteBtn = $id("codePaste");
    if (pasteBtn) pasteBtn.addEventListener("click", async function () {
        if (!(await tryClipboard())) say("Copia el código del correo y vuelve a tocar “Pegar código”.", "error");
    });
}

// Enlace del correo (/?e=correo&c=123456): inicia sesión con un toque.
async function magicLink() {
    const params = new URLSearchParams(location.search);
    const e = (params.get("e") || "").trim().toLowerCase();
    const c = (params.get("c") || "").replace(/\D/g, "");
    if (!e || c.length !== 6) return false;
    history.replaceState({}, document.title, location.pathname);   // el código no queda en la URL
    email = e;
    showCodeStep();
    codeInput.value = c;
    paintBoxes();
    say("Verificando…", "ok");
    await verify();
    return true;
}

// Si el servidor no puede enviar correos, se oculta la opción.
JX.loginOptions = function (data) {
    if (emailForm && data && data.emailLogin === false) {
        emailForm.hidden = true;
        if (emailToggle) emailToggle.hidden = true;
    }
    // Entró con Google pero su cuenta aún no verificó el correo:
    // abrimos directo el paso del código y lo enviamos sin que escriba nada.
    if (emailForm && data && data.pendingEmail && data.emailLogin !== false && codeForm.hidden) {
        email = data.pendingEmail;
        emailInput.value = email;
        requestCode(null);
    }
};

if (emailForm) magicLink();


/* =========================
   2. BIENVENIDA / PERFIL
========================= */

const ICON_PATHS = {
    "Estudiante": '<path d="M2 9l10-5 10 5-10 5z"/><path d="M6 11v5c2.5 2 9.5 2 12 0v-5"/>',
    "Ingeniero/a": '<path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    "Desarrollador/a": '<path d="M8 8l-5 4 5 4M16 8l5 4-5 4M14 4l-4 16"/>',
    "Docente": '<path d="M3 5h18v11H3z"/><path d="M8 20h8M12 16v4"/>',
    "Diseñador/a": '<path d="M12 3a9 9 0 1 0 0 18c1 0 1.5-.7 1.5-1.5 0-.4-.2-.8-.4-1.1-.3-.3-.4-.6-.4-1 0-.8.7-1.5 1.5-1.5H16a5 5 0 0 0 5-5c0-4.4-4-8-9-8z"/><circle cx="7.5" cy="11.5" r="1"/><circle cx="10.5" cy="7.5" r="1"/><circle cx="15" cy="8" r="1"/>',
    "Profesional de la salud": '<path d="M12 21s-7-4.4-9.5-9A5.5 5.5 0 0 1 12 6a5.5 5.5 0 0 1 9.5 6c-2.5 4.6-9.5 9-9.5 9z"/>',
    "Emprendedor/a": '<path d="M4 20l6-6M14 4l6 6-8 8-6-6z"/><path d="M15 9l-6 6"/>',
    "Investigador/a": '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>',
    "Otro": '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>'
};

const DETAIL_HINT = {
    "Estudiante": "¿Qué estudias? Ej: bachillerato, Ingeniería en Sistemas",
    "Ingeniero/a": "¿Qué rama? Ej: civil, industrial, sistemas",
    "Desarrollador/a": "¿Con qué trabajas? Ej: web, móvil, datos",
    "Docente": "¿Qué enseñas? Ej: matemática en secundaria",
    "Diseñador/a": "¿De qué tipo? Ej: gráfico, UX, interiores",
    "Profesional de la salud": "¿Tu área? Ej: enfermería, medicina",
    "Emprendedor/a": "¿De qué es tu negocio?",
    "Investigador/a": "¿Tu campo de investigación?",
    "Otro": "Cuéntanos a qué te dedicas"
};

function svgIcon(paths) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    svg.innerHTML = paths;   // constantes fijas de este archivo
    return svg;
}

let overlay = null;

async function openOnboarding(opts) {

    opts = opts || {};
    if (overlay) return;

    let info = { profile: {}, occupations: Object.keys(ICON_PATHS).filter(k => k !== "Otro"), minAge: 13 };
    try {
        const res = await fetch("/api/profile");
        if (res.ok) info = await res.json();
    } catch (e) {}

    const saved = info.profile || {};
    const user = typeof currentUser !== "undefined" && currentUser ? currentUser : {};

    // Separa "Estudiante · Ingeniería" en opción + detalle.
    const occ = String(saved.occupation || "");
    const [occMain, ...occRest] = occ.split(" · ");
    const known = info.occupations.includes(occMain);

    const state = {
        // El nombre de Google sirve de sugerencia; la parte del correo no.
        name: saved.name || (user.name && user.email && user.name === user.email.split("@")[0]
            ? "" : String(user.name || "").split(/\s+/)[0]) || "",
        birthDate: saved.birthDate || "",
        choice: occ ? (known ? occMain : "Otro") : "",
        detail: occ ? (known ? occRest.join(" · ") : occ) : "",
        about: saved.about || ""
    };

    const editing = Boolean(opts.edit);
    let step = 0;

    overlay = el("div", "onboard");
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-label", editing ? "Editar perfil" : "Bienvenida");

    const card = el("div", "obCard");
    const top = el("div", "obTop");
    const back = el("button", "obBack", "‹ Atrás");
    back.type = "button";
    const dots = el("div", "obDots");
    const close = el("button", "obClose", editing ? "Cerrar" : "");
    close.type = "button";
    close.hidden = !editing;
    top.append(back, dots, close);

    const stage = el("div", "obStage");
    const error = el("div", "obError");
    error.setAttribute("role", "alert");
    const next = el("button", "obNext");
    next.type = "button";

    card.append(top, stage, error, next);
    overlay.appendChild(card);
    document.body.appendChild(overlay);
    document.body.classList.add("onboarding");
    requestAnimationFrame(() => overlay.classList.add("in"));

    const STEPS = [stepName, stepBirth, stepWork, stepAbout];
    STEPS.forEach(() => dots.appendChild(el("i")));

    back.addEventListener("click", () => go(step - 1));
    close.addEventListener("click", finish);
    next.addEventListener("click", advance);
    overlay.addEventListener("keydown", function (e) {
        if (e.key === "Enter" && !e.shiftKey && e.target.tagName !== "TEXTAREA") {
            e.preventDefault();
            advance();
        }
        if (e.key === "Escape" && editing) finish();
    });

    go(0);

    function go(n) {
        if (n < 0 || n >= STEPS.length) return;
        step = n;
        error.textContent = "";
        back.style.visibility = n === 0 ? "hidden" : "visible";
        Array.from(dots.children).forEach((d, i) => d.classList.toggle("on", i <= n));
        stage.textContent = "";
        const panel = el("div", "obStep");
        STEPS[n](panel);
        stage.appendChild(panel);
        next.textContent = n === STEPS.length - 1 ? (editing ? "Guardar" : "Empezar a usar JARVIS") : "Continuar";
        const first = panel.querySelector("input, textarea, button.obChoice.on, button.obChoice");
        if (first) setTimeout(() => first.focus(), 80);
    }

    function heading(panel, title, sub) {
        panel.append(el("h2", "obTitle", title));
        if (sub) panel.append(el("p", "obSub", sub));
    }

    function stepName(panel) {
        heading(panel,
            editing ? "Tu perfil" : "¡Hola! Soy JARVIS. ¿Cómo quieres que te llame?",
            "Así te saludaré y así te llamaré en las conversaciones.");
        const input = el("input", "obInput");
        input.maxLength = 40;
        input.autocomplete = "given-name";
        input.placeholder = "Tu nombre";
        input.value = state.name;
        input.addEventListener("input", () => { state.name = input.value; });
        panel.append(input);
    }

    function stepBirth(panel) {
        heading(panel, "¿Cuándo naciste?",
            "Lo uso para adaptar mis explicaciones a tu edad. No se lo muestro a nadie.");
        const input = el("input", "obInput obDate");
        input.type = "date";
        input.max = new Date().toISOString().slice(0, 10);
        input.min = "1900-01-01";
        input.value = state.birthDate;
        input.setAttribute("aria-label", "Fecha de nacimiento");
        input.addEventListener("input", () => { state.birthDate = input.value; });
        panel.append(input);
    }

    function stepWork(panel) {
        heading(panel, "¿Qué te describe mejor?", "Así uso ejemplos y un nivel que te sirvan.");
        const grid = el("div", "obGrid");
        const detail = el("input", "obInput obDetail");
        detail.maxLength = 50;
        detail.value = state.detail;
        detail.addEventListener("input", () => { state.detail = detail.value; });

        const choices = info.occupations.concat("Otro");
        choices.forEach(function (name) {
            const b = el("button", "obChoice" + (state.choice === name ? " on" : ""));
            b.type = "button";
            b.setAttribute("aria-pressed", String(state.choice === name));
            b.append(svgIcon(ICON_PATHS[name] || ICON_PATHS["Otro"]), el("span", "", name));
            b.addEventListener("click", function () {
                state.choice = name;
                grid.querySelectorAll(".obChoice").forEach(x => {
                    x.classList.toggle("on", x === b);
                    x.setAttribute("aria-pressed", String(x === b));
                });
                paintDetail();
                detail.focus();
            });
            grid.appendChild(b);
        });

        function paintDetail() {
            detail.hidden = !state.choice;
            detail.placeholder = (DETAIL_HINT[state.choice] || "") + (state.choice === "Otro" ? "" : " (opcional)");
        }
        paintDetail();
        panel.append(grid, detail);
    }

    function stepAbout(panel) {
        heading(panel, "¿Algo más que deba saber de ti?",
            "Opcional. Tus intereses, metas o cómo prefieres que te explique.");
        const area = el("textarea", "obInput obArea");
        area.maxLength = 500;
        area.rows = 4;
        area.placeholder = "Ej: Me gusta la robótica. Prefiero explicaciones cortas y con ejemplos.";
        area.value = state.about;
        area.addEventListener("input", () => { state.about = area.value; });
        panel.append(area);
    }

    function occupationText() {
        const d = state.detail.trim();
        if (state.choice === "Otro") return d;
        return d ? state.choice + " · " + d : state.choice;
    }

    function validate() {
        if (step === 0 && !state.name.trim()) return "Escribe cómo quieres que te llame.";
        if (step === 1) {
            if (!state.birthDate) return "Elige tu fecha de nacimiento.";
            const [y, m, d] = state.birthDate.split("-").map(Number);
            const now = new Date();
            let age = now.getFullYear() - y;
            if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) age--;
            if (age < 0 || age > 120) return "Revisa tu fecha de nacimiento.";
            if (age < info.minAge) return "JARVIS es para personas de " + info.minAge + " años o más.";
        }
        if (step === 2) {
            if (!state.choice) return "Elige una opción.";
            if (state.choice === "Otro" && !state.detail.trim()) return "Cuéntanos a qué te dedicas.";
        }
        return "";
    }

    async function advance() {
        const problem = validate();
        if (problem) {
            error.textContent = problem;
            card.classList.remove("shake");
            void card.offsetWidth;
            card.classList.add("shake");
            return;
        }
        if (step < STEPS.length - 1) return go(step + 1);

        next.disabled = true;
        next.textContent = "Guardando…";
        const r = await postJson("/api/profile", {
            name: state.name.trim(),
            birthDate: state.birthDate,
            occupation: occupationText(),
            about: state.about.trim()
        }, "PUT");
        next.disabled = false;

        if (!r.ok) {
            error.textContent = r.data.error || "No pude guardar tu perfil.";
            next.textContent = editing ? "Guardar" : "Empezar a usar JARVIS";
            if (r.data.tooYoung) go(1);
            return;
        }

        applyName(r.data.name || state.name.trim());
        if (JX.toast) JX.toast(editing ? "Perfil guardado." : "¡Bienvenido/a, " + (r.data.name || state.name.trim()) + "!");
        finish();
    }

    function finish() {
        overlay.classList.remove("in");
        document.body.classList.remove("onboarding");
        const gone = overlay;
        overlay = null;
        setTimeout(() => gone.remove(), 250);
    }
}

// El nombre nuevo se ve en el saludo, el menú y la memoria local.
function applyName(name) {
    if (typeof currentUser !== "undefined" && currentUser) currentUser.name = name;
    if (typeof remember === "function") {
        try { remember("userName", name); } catch (e) {}
    }
    const badge = $id("userName2");
    if (badge) badge.textContent = name;
    if (typeof updateGreeting === "function") updateGreeting();
    if (typeof hook === "function") hook("onAuth");
}

JX.needsProfile = () => openOnboarding({});
JX.editProfile = () => openOnboarding({ edit: true });


/* =========================
   3. AJUSTES: "Editar perfil"
========================= */

(function addProfileButton() {
    const settings = $id("settings");
    const saveBtn = settings && settings.querySelector(".save.primary");
    if (!saveBtn) return;
    const b = el("button", "save profileBtn", "Editar mi perfil");
    b.type = "button";
    b.addEventListener("click", function () {
        if (typeof currentUser === "undefined" || !currentUser) {
            if (JX.toast) JX.toast("Inicia sesión para tener un perfil.");
            return;
        }
        if (settings.classList.contains("show") && typeof toggleSettings === "function") toggleSettings();
        JX.editProfile();
    });
    settings.insertBefore(b, saveBtn);
})();

})();
