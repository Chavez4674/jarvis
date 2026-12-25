/* =====================================================
   Avisos del admin, guía de inicio, comentarios, invitar
   y apuntes en PDF. Todo se pinta con textContent.
===================================================== */

window.JXCommunity = (function () {

    let banner = null;
    let shown = "";
    let dialogBox = null;

    function el(tag, cls, text) {
        const n = document.createElement(tag);
        if (cls) n.className = cls;
        if (text !== undefined) n.textContent = text;
        return n;
    }

    function button(text, onClick) {
        const b = el("button", "memBtn", text);
        b.type = "button";
        b.addEventListener("click", onClick);
        return b;
    }

    function read(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
    function write(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }

    function toast(text) {
        if (typeof window.toast === "function") window.toast(text);
        else if (window.JX && JX.toast) JX.toast(text);
    }

    // data: respuesta de /api/status (llega cada pocos segundos).
    function update(data) {
        const soon = data.upcomingMaintenance;
        const note = data.announcement;
        let id = "";
        let text = "";

        if (soon) {
            const mins = Math.max(1, Math.ceil((soon.at - data.now) / 60000));
            id = "m" + soon.at;
            text = "🛠️ Habrá mantenimiento en " + mins + " min. Termina lo que estés haciendo.";
        } else if (note && read("jarvis_aviso") !== note.id) {
            id = note.id;
            text = "📢 " + note.text;
        }

        if (!text) {
            if (banner) banner.remove();
            banner = null;
            shown = "";
            return;
        }
        if (banner && shown === id + text) return;

        if (banner) banner.remove();
        banner = el("div", "cmBanner");
        banner.setAttribute("role", "status");
        const close = el("button", "cmClose", "✕");
        close.type = "button";
        close.setAttribute("aria-label", "Cerrar aviso");
        close.addEventListener("click", function () {
            if (soon) return banner.classList.add("hidden");
            write("jarvis_aviso", id);
            banner.remove();
            banner = null;
        });
        banner.append(el("span", "", text), close);
        document.body.appendChild(banner);
        shown = id + text;
    }

    function close() {
        if (dialogBox) dialogBox.remove();
        dialogBox = null;
    }

    function dialog(title) {
        close();
        dialogBox = el("div", "qzOverlay");
        dialogBox.setAttribute("role", "dialog");
        dialogBox.setAttribute("aria-modal", "true");
        dialogBox.setAttribute("aria-label", title);
        const card = el("div", "qzCard");
        const x = el("button", "qzClose", "✕");
        x.type = "button";
        x.setAttribute("aria-label", "Cerrar");
        x.addEventListener("click", close);
        card.append(x, el("h3", "", title));
        dialogBox.appendChild(card);
        document.body.appendChild(dialogBox);
        return card;
    }

    function feedback() {
        const card = dialog("Enviar comentario");
        const form = el("form", "cmForm");
        const kind = el("select");
        kind.setAttribute("aria-label", "Tipo");
        [["sugerencia", "Sugerencia"], ["queja", "Queja"], ["error", "Algo falló"]].forEach(function (k) {
            const o = el("option", "", k[1]);
            o.value = k[0];
            kind.appendChild(o);
        });
        const text = el("textarea");
        text.rows = 4;
        text.maxLength = 1000;
        text.required = true;
        text.placeholder = "Cuéntame qué pasó o qué te gustaría.";
        text.setAttribute("aria-label", "Comentario");
        const msg = el("p", "muted", "Lo lee el administrador junto con tu correo.");
        msg.setAttribute("role", "status");
        const go = el("button", "memBtn", "Enviar");
        form.append(kind, text, msg, go);
        form.addEventListener("submit", async function (e) {
            e.preventDefault();
            go.disabled = true;
            try {
                const res = await fetch("/api/feedback", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ kind: kind.value, text: text.value })
                });
                const data = await res.json().catch(() => ({}));
                if (res.ok) { close(); toast("¡Gracias! Comentario enviado."); return; }
                msg.textContent = data.error || "No se pudo enviar.";
            } catch (err) {
                msg.textContent = "Revisa tu conexión e intenta de nuevo.";
            }
            go.disabled = false;
        });
        card.appendChild(form);
    }

    async function invite() {
        const url = location.origin + "/";
        if (navigator.share) {
            try {
                await navigator.share({ title: "JARVIS", text: "Te invito a estudiar con JARVIS.", url });
                return;
            } catch (e) {
                if (e && e.name === "AbortError") return;
            }
        }
        try {
            await navigator.clipboard.writeText(url);
            toast("Enlace copiado. Pégalo donde quieras.");
        } catch (e) {
            const card = dialog("Invitar a un amigo");
            card.appendChild(el("p", "cmLink", url));
        }
    }

    const STEPS = [
        ["Pregunta lo que quieras", "Escribe o toca el micrófono. Puedes adjuntar fotos de tus tareas y archivos PDF."],
        ["Estudia con ayuda", "Escribe «Hazme un cuestionario de…» o activa el modo Tutor en Ajustes."],
        ["Tu opinión cuenta", "En el menú puedes enviar comentarios, invitar a un amigo y descargar tus apuntes."],
        ["Recuerda", "JARVIS es una IA y puede equivocarse. Comprueba lo importante."]
    ];

    function guide(step) {
        const i = step || 0;
        const card = dialog(STEPS[i][0]);
        card.append(el("p", "cmStep", STEPS[i][1]), el("p", "muted", (i + 1) + " de " + STEPS.length));
        card.appendChild(button(i + 1 < STEPS.length ? "Siguiente" : "¡Entendido!", function () {
            if (i + 1 < STEPS.length) guide(i + 1); else close();
        }));
    }

    function notes() {
        const text = typeof transcript === "function" && document.querySelector(".message") ? transcript() : "";
        if (!text) return toast("Abre una conversación para descargar tus apuntes.");
        savePdf(text, "apuntes-jarvis");
    }

    // La guía sale una sola vez, cuando ya no está la pantalla de bienvenida.
    function firstVisit() {
        const user = typeof currentUser !== "undefined" ? currentUser : null;
        if (!user) return;
        const key = "jarvis_guia_" + user.email;
        const busy = document.body.classList.contains("onboarding") ||
            document.querySelector(".onboard, .qzOverlay, #splash:not(.hidden)") ||
            !document.getElementById("maintenanceScreen").classList.contains("hidden");
        if (read(key) || busy) return;
        write(key, "1");
        guide(0);
    }

    setTimeout(function tick() {
        firstVisit();
        setTimeout(tick, 4000);
    }, 4000);

    document.addEventListener("keydown", e => { if (e.key === "Escape") close(); });

    return { update, feedback, invite, guide, notes };

})();
