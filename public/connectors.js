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
        return;
    }

    box.appendChild(el("p", null,
        "JARVIS puede consultar tus servicios, solo para leer y solo cuando tú se lo pidas. " +
        "Puedes pausar o desconectar cuando quieras."));

    info.providers.forEach(function (p) {
        box.appendChild(providerCard(p));
    });

    if (info.activity && info.activity.length) {
        box.appendChild(activityList(info.activity));
    }
}

function providerCard(p) {

    const card = el("div", "connCard");

    card.appendChild(el("strong", null, p.name));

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

})();
