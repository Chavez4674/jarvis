/* =====================================================
   CONECTORES (Ajustes): conectar GitHub en solo lectura,
   pausarlo, desconectarlo y ver qué consultó JARVIS.
   Todo se pinta con textContent (sin innerHTML con datos).
   El token solo viaja hacia el servidor; nunca regresa.
===================================================== */

(function () {

"use strict";

const JX = window.JX = window.JX || {};
const box = document.getElementById("connectorsSettings");

if (!box) return;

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
    { id: "gcalendar", name: "Google Calendar", description: "Consulta tu agenda." },
    { id: "notion", name: "Notion", description: "Consulta tus páginas y notas." },
    { id: "slack", name: "Slack", description: "Resume tus canales y mensajes." }
];

function icon(id) {
    const img = document.createElement("img");
    img.className = "connIcon";
    img.alt = "";
    img.width = 28;
    img.height = 28;
    img.setAttribute("aria-hidden", "true");
    if (ICONS[id]) img.src = "data:image/svg+xml;utf8," + encodeURIComponent(ICONS[id]);
    return img;
}

function head(id, name, badge) {
    const row = el("div", "connHead");
    row.appendChild(icon(id));
    row.appendChild(el("strong", null, name));
    if (badge) row.appendChild(el("span", "connBadge", badge));
    return row;
}

function soonCard(p) {
    const card = el("div", "connCard connSoon");
    card.setAttribute("aria-disabled", "true");
    card.appendChild(head(p.id, p.name, "Próximamente"));
    card.appendChild(el("p", null, p.description));
    return card;
}

let openForm = null;      // proveedor con el formulario abierto
let armedDelete = null;   // proveedor con "toca otra vez" activo

async function render() {

    box.textContent = "";

    if (typeof currentUser === "undefined" || !currentUser) return;

    let info;

    try {
        const r = await call("/api/connectors");
        if (!r.ok) return;
        info = r.data;
    } catch (e) {
        return;
    }

    box.appendChild(el("h3", null, "CONECTORES"));

    if (!info.available) {
        box.appendChild(el("p", null,
            "Los conectores no están activados en este servidor todavía."));
    } else {

        box.appendChild(el("p", null,
            "JARVIS puede consultar tus servicios, solo para leer y solo cuando tú se lo pidas. " +
            "Puedes pausar o desconectar cuando quieras."));

        info.providers.forEach(function (p) {
            box.appendChild(providerCard(p));
        });
    }

    box.appendChild(el("p", "connSoonTitle", "Próximamente"));

    SOON.forEach(function (p) {
        box.appendChild(soonCard(p));
    });

    if (info.available && info.activity && info.activity.length) {
        box.appendChild(activityList(info.activity));
    }
}

function providerCard(p) {

    const card = el("div", "connCard");

    card.appendChild(head(p.id, p.name, p.connected ? (p.enabled ? "Activo" : "En pausa") : ""));

    card.appendChild(el("p", null,
        p.connected
            ? "Conectado como " + p.label + (p.enabled ? "" : " (en pausa)")
            : p.description));

    if (p.connected) {

        const row = el("label", "connRow");
        const check = document.createElement("input");
        check.type = "checkbox";
        check.checked = p.enabled;
        check.addEventListener("change", async function () {
            check.disabled = true;
            const r = await call("/api/connectors/" + p.id + "/enabled", "PUT", { enabled: check.checked });
            if (!r.ok) note(r.data.error || "No pude cambiar eso.");
            render();
        });
        row.appendChild(check);
        row.appendChild(el("span", null, " Permitir que JARVIS lo use"));
        card.appendChild(row);

        if (p.lastUsedAt) {
            card.appendChild(el("p", null, "Última consulta: " + ago(p.lastUsedAt)));
        }

        const remove = el("button", "memBtn danger",
            armedDelete === p.id ? "Toca otra vez para desconectar" : "Desconectar y borrar el token");
        remove.type = "button";
        remove.addEventListener("click", async function () {
            if (armedDelete !== p.id) {
                armedDelete = p.id;
                remove.textContent = "Toca otra vez para desconectar";
                setTimeout(function () {
                    if (armedDelete === p.id) { armedDelete = null; render(); }
                }, 3500);
                return;
            }
            armedDelete = null;
            const r = await call("/api/connectors/" + p.id, "DELETE");
            note(r.ok ? p.name + " desconectado." : (r.data.error || "No pude desconectar."));
            render();
        });
        card.appendChild(remove);

        const swap = el("button", "memBtn", "Cambiar token");
        swap.type = "button";
        swap.addEventListener("click", function () { openForm = p.id; render(); });
        card.appendChild(swap);
    }

    if (!p.connected || openForm === p.id) {

        if (openForm === p.id) {
            card.appendChild(connectForm(p));
        } else {
            const open = el("button", "memBtn", "Conectar " + p.name);
            open.type = "button";
            open.addEventListener("click", function () { openForm = p.id; render(); });
            card.appendChild(open);
        }
    }

    return card;
}

function connectForm(p) {

    const form = el("form", "connForm");

    const steps = el("ol");
    p.help.steps.forEach(function (s) { steps.appendChild(el("li", null, s)); });
    form.appendChild(steps);

    const link = el("a", "memBtn", "Crear el token en " + p.name);
    link.href = p.help.url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    form.appendChild(link);

    const input = document.createElement("input");
    input.type = "password";
    input.placeholder = p.tokenHint;
    input.autocomplete = "off";
    input.spellcheck = false;
    input.maxLength = 300;
    input.setAttribute("aria-label", "Token de " + p.name);
    form.appendChild(input);

    form.appendChild(el("p", null,
        "Se guarda cifrado en el servidor y no vuelve a mostrarse. JARVIS solo hace consultas de lectura."));

    const send = el("button", "memBtn", "Conectar");
    send.type = "submit";
    form.appendChild(send);

    const cancel = el("button", "memBtn", "Cancelar");
    cancel.type = "button";
    cancel.addEventListener("click", function () { openForm = null; render(); });
    form.appendChild(cancel);

    form.addEventListener("submit", async function (e) {
        e.preventDefault();
        const token = input.value.trim();
        if (!token) { note("Pega tu token primero."); return; }
        send.disabled = true;
        send.textContent = "Comprobando…";
        const r = await call("/api/connectors/" + p.id, "PUT", { token: token });
        input.value = "";
        if (r.ok) {
            openForm = null;
            note(p.name + " conectado como " + r.data.label + ".");
            render();
        } else {
            send.disabled = false;
            send.textContent = "Conectar";
            note(r.data.error || "No pude conectar.");
        }
    });

    return form;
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

// Se pinta al iniciar sesión (encadena con los demás scripts).
const baseAuth = JX.onAuth;

JX.onAuth = function () {
    if (typeof baseAuth === "function") baseAuth.apply(null, arguments);
    render();
};

JX.renderConnectors = render;

// Para el menú lateral (sidebar.js): íconos y lista de "Próximamente".
JX.connectorsCatalog = { icon: icon, SOON: SOON, ago: ago };

})();
