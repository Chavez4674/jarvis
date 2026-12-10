/* =====================================================
   CONECTORES: pantalla propia (menú lateral → Conectores).
   - Lista de conectores (disponibles y "Próximamente").
   - Al tocar uno se abre su pantalla: qué hace, cómo conectarlo
     paso a paso, y administrarlo (pausar, cambiar token, desconectar).
   Todo se pinta con textContent (sin innerHTML con datos).
   El token solo viaja hacia el servidor; nunca regresa.
===================================================== */

(function () {

"use strict";

const JX = window.JX = window.JX || {};
const main = document.querySelector("main");

if (!main) return;

function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
}

function note(text) {
    if (typeof toast === "function") toast(text);
}

async function call(url, method, body) {
    const res = await fetch(url, {
        method: method || "GET",
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined
    });
    const data = await res.json().catch(function () { return {}; });
    return { ok: res.ok && data.ok !== false, data: data };
}

function ago(ms) {
    const s = Math.max(0, Math.floor((Date.now() - ms) / 1000));
    if (s < 60) return "hace un momento";
    if (s < 3600) return "hace " + Math.floor(s / 60) + " min";
    if (s < 86400) return "hace " + Math.floor(s / 3600) + " h";
    return "hace " + Math.floor(s / 86400) + " d";
}

// Íconos propios (dibujos sencillos) como imágenes data: (la política de
// seguridad ya permite data: en img-src, y así no se usa innerHTML).
const ICONS = {
    github: "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><path fill='#e6edf3' d='M12 .3a12 12 0 0 0-3.8 23.4c.6.1.8-.3.8-.6v-2c-3.3.7-4-1.6-4-1.6-.6-1.4-1.4-1.8-1.4-1.8-1-.7.1-.7.1-.7 1.2.1 1.8 1.2 1.8 1.2 1 1.8 2.8 1.3 3.5 1 0-.8.4-1.3.7-1.6-2.7-.3-5.5-1.3-5.5-5.9 0-1.3.5-2.4 1.2-3.2 0-.4-.5-1.6.2-3.200 0 0 1-.3 3.300 1.200a11.500 11.500 0 0 1 6 0c2.300-1.500 3.300-1.200 3.300-1.200.7 1.700.2 2.900.1 3.200.8.800 1.200 1.900 1.200 3.200 0 4.600-2.800 5.600-5.500 5.900.4.400.8 1.100.8 2.200v3.300c0 .3.2.7.8.6A12 12 0 0 0 12 .3'/></svg>",
    gmail: "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><rect x='2' y='4.500' width='20' height='15' rx='2.500' fill='#fff'/><path d='M2.500 7l9.500 7 9.500-7' fill='none' stroke='#ea4335' stroke-width='2.200' stroke-linejoin='round'/><path d='M4.500 19V7.500M19.500 19V7.500' stroke='#ea4335' stroke-width='2.200' stroke-linecap='round'/></svg>",
    gdrive: "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><path fill='#0f9d58' d='M8.500 3L1.500 15 5 21 12 9z'/><path fill='#fbbc04' d='M8.500 3h7l7 12h-7z'/><path fill='#4285f4' d='M5 21l3.500-6h14L19 21z'/></svg>",
    gcalendar: "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><rect x='3' y='3.500' width='18' height='17.500' rx='3' fill='#fff'/><path fill='#4285f4' d='M3 7a3.500 3.500 0 0 1 3.500-3.500h11A3.500 3.500 0 0 1 21 7v1.500H3z'/><text x='12' y='18' text-anchor='middle' font-family='Arial,sans-serif' font-weight='700' font-size='9' fill='#4285f4'>31</text></svg>",
    notion: "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><rect x='3' y='3' width='18' height='18' rx='3' fill='#fff'/><rect x='3' y='3' width='18' height='18' rx='3' fill='none' stroke='#111' stroke-width='1.600'/><text x='12' y='17.200' text-anchor='middle' font-family='Georgia,serif' font-weight='700' font-size='13' fill='#111'>N</text></svg>",
    slack: "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><rect x='9.500' y='2' width='3.500' height='9' rx='1.750' fill='#36c5f0'/><rect x='13' y='9.500' width='9' height='3.500' rx='1.750' fill='#2eb67d'/><rect x='11' y='13' width='3.500' height='9' rx='1.750' fill='#ecb22e'/><rect x='2' y='11' width='9' height='3.500' rx='1.750' fill='#e01e5a'/></svg>"
};

// Conectores planeados. Aún no hacen nada: solo se muestran como "Próximamente".
const SOON = [
    { id: "gmail", name: "Gmail", description: "Lee y resume tus correos." },
    { id: "gdrive", name: "Google Drive", description: "Busca y lee tus documentos." },
    { id: "gcalendar", name: "Google Calendar", description: "Consulta tu agenda." }
];

function icon(id, size) {
    const img = document.createElement("img");
    img.className = "connIcon";
    img.alt = "";
    img.width = size || 28;
    img.height = size || 28;
    img.setAttribute("aria-hidden", "true");
    if (ICONS[id]) img.src = "data:image/svg+xml;utf8," + encodeURIComponent(ICONS[id]);
    return img;
}

function statusOf(p) {
    if (!p.connected) return "";
    return p.enabled ? "Activo" : "En pausa";
}

// ---------- Pantalla propia ----------

const view = el("section", "view connectorsView");
view.id = "view-connectors";
main.appendChild(view);

let screen = { name: "list", id: null };
let showForm = false;      // formulario de token abierto en la pantalla de detalle
let armedDelete = false;   // "toca otra vez" para desconectar

const baseShowView = window.showView;
window.showView = function (name) {
    baseShowView.apply(this, arguments);
    if (name === "connectors") renderScreen();
};

function openConnectors(id) {
    screen = id ? { name: "detail", id: id } : { name: "list", id: null };
    showForm = false;
    armedDelete = false;
    showView("connectors");
}

JX.openConnectors = openConnectors;

async function load() {
    if (typeof currentUser === "undefined" || !currentUser) return { guest: true };
    try {
        const r = await call("/api/connectors");
        if (!r.ok) return { error: true };
        return { info: r.data };
    } catch (e) {
        return { error: true };
    }
}

async function renderScreen() {

    const data = await load();

    // Si el usuario ya salió de la pantalla mientras cargaba, no se pinta.
    if (!view.classList.contains("active")) return;

    view.textContent = "";

    if (screen.name === "detail" && data.info) {
        const p = data.info.providers.find(function (x) { return x.id === screen.id; });
        if (p) { renderDetail(p, data.info); return; }
        screen = { name: "list", id: null };
    }

    renderList(data);
}

// ---------- Lista ----------

function tile(p, soon) {

    const b = el("button", "connTile" + (soon ? " connSoon" : ""));
    b.type = "button";
    b.appendChild(icon(p.id, 40));

    const text = el("span", "connTileText");
    text.appendChild(el("strong", null, p.name));
    text.appendChild(el("span", "connTileDesc", p.description));
    b.appendChild(text);

    const badge = soon ? "Próximamente" : statusOf(p);
    if (badge) b.appendChild(el("span", "connBadge" + (badge === "Activo" ? " on" : ""), badge));

    if (soon) {
        b.setAttribute("aria-disabled", "true");
    } else {
        b.addEventListener("click", function () { openConnectors(p.id); });
    }
    return b;
}

function renderList(data) {

    view.appendChild(el("h2", null, "Conectores"));
    view.appendChild(el("p", "muted connIntro",
        "Conecta tus servicios para que JARVIS los consulte. Es solo lectura, " +
        "solo cuando tú se lo pidas, y puedes pausar o desconectar cuando quieras."));

    if (data.guest) {
        view.appendChild(el("p", "connNotice", "Inicia sesión para conectar tus servicios."));
    } else if (data.error || !data.info) {
        view.appendChild(el("p", "connNotice", "No pude cargar tus conectores. Intenta de nuevo en un momento."));
    } else if (!data.info.available) {
        view.appendChild(el("p", "connNotice", "Los conectores no están activados en este servidor todavía."));
    } else {
        const grid = el("div", "connGrid");
        data.info.providers.forEach(function (p) { grid.appendChild(tile(p, false)); });
        view.appendChild(grid);
    }

    view.appendChild(el("h3", "connSoonTitle", "Próximamente"));
    const soon = el("div", "connGrid");
    SOON.forEach(function (p) { soon.appendChild(tile(p, true)); });
    view.appendChild(soon);

    if (data.info && data.info.available && data.info.activity && data.info.activity.length) {
        view.appendChild(activityList(data.info.activity));
    }
}

// ---------- Detalle de un conector ----------

function renderDetail(p, info) {

    const back = el("button", "connBack", "‹ Conectores");
    back.type = "button";
    back.addEventListener("click", function () { openConnectors(); });
    view.appendChild(back);

    const head = el("div", "connDetailHead");
    head.appendChild(icon(p.id, 56));
    const title = el("div");
    title.appendChild(el("h2", null, p.name));
    const st = statusOf(p);
    if (st) title.appendChild(el("span", "connBadge" + (st === "Activo" ? " on" : ""), st));
    head.appendChild(title);
    view.appendChild(head);

    view.appendChild(el("p", "connIntro", p.description));

    if (!info.available) {
        view.appendChild(el("p", "connNotice", "Los conectores no están activados en este servidor todavía."));
        return;
    }

    if (p.connected) {
        view.appendChild(manageCard(p));
        if (showForm) view.appendChild(stepsCard(p, "Cambiar token"));
    } else {
        view.appendChild(stepsCard(p, "Cómo conectarlo"));
    }

    view.appendChild(safetyNote());
}

function safetyNote() {
    const box = el("div", "connCard");
    box.appendChild(el("strong", null, "Tu privacidad"));
    const list = el("ul");
    [
        "Solo lectura: JARVIS no puede escribir, borrar ni enviar nada.",
        "Solo consulta cuando tú se lo pides en el chat.",
        "El token se guarda cifrado y no vuelve a mostrarse.",
        "Puedes pausarlo o desconectarlo cuando quieras."
    ].forEach(function (t) { list.appendChild(el("li", null, t)); });
    box.appendChild(list);
    return box;
}

function stepsCard(p, title) {

    const card = el("div", "connCard");
    card.appendChild(el("strong", null, title));

    const steps = el("ol", "connSteps");
    p.help.steps.forEach(function (s) { steps.appendChild(el("li", null, s)); });
    card.appendChild(steps);

    const link = el("a", "memBtn", "Abrir " + p.name + " para crear el token");
    link.href = p.help.url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    card.appendChild(link);

    const form = el("form", "connForm");

    const input = document.createElement("input");
    input.type = "password";
    input.placeholder = p.tokenHint;
    input.autocomplete = "off";
    input.spellcheck = false;
    input.maxLength = 300;
    input.setAttribute("aria-label", "Token de " + p.name);
    form.appendChild(input);

    const send = el("button", "memBtn primary", "Conectar " + p.name);
    send.type = "submit";
    form.appendChild(send);

    if (p.connected) {
        const cancel = el("button", "memBtn", "Cancelar");
        cancel.type = "button";
        cancel.addEventListener("click", function () { showForm = false; renderScreen(); });
        form.appendChild(cancel);
    }

    form.addEventListener("submit", async function (e) {
        e.preventDefault();
        const token = input.value.trim();
        if (!token) { note("Pega tu token primero."); return; }
        send.disabled = true;
        send.textContent = "Comprobando…";
        const r = await call("/api/connectors/" + p.id, "PUT", { token: token });
        input.value = "";
        if (r.ok) {
            showForm = false;
            note(p.name + " conectado como " + r.data.label + ".");
            renderScreen();
        } else {
            send.disabled = false;
            send.textContent = "Conectar " + p.name;
            note(r.data.error || "No pude conectar.");
        }
    });

    card.appendChild(form);
    return card;
}

function manageCard(p) {

    const card = el("div", "connCard");
    card.appendChild(el("strong", null, "Conectado como " + p.label));

    const row = el("label", "connRow");
    const check = document.createElement("input");
    check.type = "checkbox";
    check.checked = p.enabled;
    check.addEventListener("change", async function () {
        check.disabled = true;
        const r = await call("/api/connectors/" + p.id + "/enabled", "PUT", { enabled: check.checked });
        if (!r.ok) note(r.data.error || "No pude cambiar eso.");
        renderScreen();
    });
    row.appendChild(check);
    row.appendChild(el("span", null, " Permitir que JARVIS lo use"));
    card.appendChild(row);

    if (p.lastUsedAt) card.appendChild(el("p", null, "Última consulta: " + ago(p.lastUsedAt)));

    const swap = el("button", "memBtn", "Cambiar token");
    swap.type = "button";
    swap.addEventListener("click", function () { showForm = true; renderScreen(); });
    card.appendChild(swap);

    const remove = el("button", "memBtn danger",
        armedDelete ? "Toca otra vez para desconectar" : "Desconectar y borrar el token");
    remove.type = "button";
    remove.addEventListener("click", async function () {
        if (!armedDelete) {
            armedDelete = true;
            remove.textContent = "Toca otra vez para desconectar";
            setTimeout(function () {
                if (armedDelete) { armedDelete = false; renderScreen(); }
            }, 3500);
            return;
        }
        armedDelete = false;
        const r = await call("/api/connectors/" + p.id, "DELETE");
        note(r.ok ? p.name + " desconectado." : (r.data.error || "No pude desconectar."));
        renderScreen();
    });
    card.appendChild(remove);

    return card;
}

function activityList(items) {

    const wrap = el("div", "connActivity");
    wrap.appendChild(el("strong", null, "Actividad reciente"));

    const list = el("ul");
    items.slice(0, 10).forEach(function (a) {
        list.appendChild(el("li", null,
            (a.ok ? "✓ " : "✗ ") + a.tool + (a.summary ? " · " + a.summary : "") + " · " + ago(a.at)));
    });
    wrap.appendChild(list);

    return wrap;
}

// ---------- Acceso desde Ajustes ----------

const box = document.getElementById("connectorsSettings");

function renderSettingsLink() {

    if (!box) return;
    box.textContent = "";

    if (typeof currentUser === "undefined" || !currentUser) return;

    box.appendChild(el("h3", null, "CONECTORES"));
    box.appendChild(el("p", null, "Conecta GitHub, Notion, Slack y más para que JARVIS los consulte."));

    const open = el("button", "memBtn", "Abrir conectores");
    open.type = "button";
    open.addEventListener("click", function () {
        const s = document.getElementById("settings");
        if (s && s.classList.contains("show") && typeof toggleSettings === "function") toggleSettings();
        openConnectors();
    });
    box.appendChild(open);
}

// Se pinta al iniciar sesión (encadena con los demás scripts).
const baseAuth = JX.onAuth;

JX.onAuth = function () {
    if (typeof baseAuth === "function") baseAuth.apply(null, arguments);
    renderSettingsLink();
    if (view.classList.contains("active")) renderScreen();
};

JX.renderConnectors = renderScreen;

// ---------- Avisos dentro del chat ----------

// Muestra "Consultando Notion…" dentro de la burbuja de JARVIS y lo
// cambia a "Consultó Notion" (o "No pude consultar Notion") al terminar.
JX.connectorChip = function (body, tool) {

    const message = body && body.parentNode;
    if (!message || !tool || typeof tool.name !== "string") return;

    let box = message.querySelector(".connNotes");
    if (!box) {
        box = el("div", "connNotes");
        message.insertBefore(box, body);
    }

    let chip = null;
    box.querySelectorAll(".connChip").forEach(function (c) {
        if (c.dataset.tid === String(tool.id)) chip = c;
    });
    if (!chip) {
        chip = el("div", "connChip");
        chip.dataset.tid = String(tool.id);
        chip.appendChild(icon(tool.provider, 16));
        chip.appendChild(el("span", "connChipText"));
        box.appendChild(chip);
    }

    if (tool.state === "start") {
        chip.dataset.detail = tool.detail ? String(tool.detail).slice(0, 80) : "";
    }
    const detail = chip.dataset.detail ? " · " + chip.dataset.detail : "";

    const text = chip.querySelector(".connChipText");
    chip.classList.remove("working", "ok", "fail");

    if (tool.state === "done") {
        chip.classList.add("ok");
        text.textContent = "Consultó " + tool.name + detail;
    } else if (tool.state === "error") {
        chip.classList.add("fail");
        text.textContent = "No pude consultar " + tool.name;
    } else {
        chip.classList.add("working");
        text.textContent = "Consultando " + tool.name + "…" + detail;
    }
};

// Al final de la respuesta: de qué conector salieron los datos.
JX.connectorSources = function (body, used) {

    const message = body && body.parentNode;
    if (!message || !Array.isArray(used) || !used.length) return;

    const box = el("div", "sources connSources");
    box.appendChild(el("span", null, "Fuente:"));

    used.forEach(function (u) {
        if (!u || typeof u.name !== "string") return;
        const chip = el("span", "connSrc");
        chip.appendChild(icon(u.id, 14));
        chip.appendChild(el("span", null, u.name + (u.label ? " · " + u.label : "")));
        box.appendChild(chip);
    });

    message.appendChild(box);
};

})();
