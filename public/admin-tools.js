/* Panel de admin: gráficas, avisos, errores, bloqueos, programación,
   interruptores y comentarios. Todo se pinta con textContent. */
(function () {

    const A = window.JXAdmin;
    if (!A) return;
    const { $, el, post, api, fail, date, table } = A;

    function chart(id, daily, key) {
        const box = $(id);
        box.textContent = "";
        const max = Math.max(1, ...daily.map(d => d[key]));
        daily.forEach(function (d) {
            const col = el("div", "bar");
            col.title = d.day + ": " + d[key];
            const fill = el("i");
            fill.style.height = Math.round(d[key] / max * 75) + "%";
            col.append(el("span", null, d[key] || ""), fill, el("span", null, d.day.slice(8)));
            box.appendChild(col);
        });
    }

    function button(text, onClick) {
        const b = el("button", "memBtn", text);
        b.type = "button";
        b.addEventListener("click", onClick);
        return b;
    }

    async function send(path, body) {
        try {
            paint(await post(path, body));
            $("status").textContent = "";
            $("status").className = "";
            return true;
        } catch (e) {
            fail(e);
            window.scrollTo(0, 0);
            return false;
        }
    }

    function paintRestricted(data) {
        const list = $("restricted");
        list.textContent = "";
        const emails = new Set(data.blocked.concat(Object.keys(data.limits)));
        emails.forEach(function (email) {
            const blocked = data.blocked.includes(email);
            const li = el("li", null, email + " · " +
                (blocked ? "bloqueado" : data.limits[email] + " mensajes/día"));
            const row = el("div", "row");
            row.appendChild(button("Quitar", () => send("/api/admin/account",
                blocked ? { email, blocked: false } : { email, limit: 0 })));
            li.appendChild(row);
            list.appendChild(li);
        });
        if (!emails.size) list.appendChild(el("li", null, "Ninguna cuenta restringida."));
    }

    function paintFeedback(items) {
        const list = $("feedback");
        list.textContent = "";
        items.forEach(function (f) {
            const li = el("li");
            li.append(el("div", "muted", f.kind + " · " + f.email + " · " + date(f.at)), el("div", null, f.text));
            const row = el("div", "row");
            row.appendChild(button("Borrar", () => send("/api/admin/feedback/delete", { id: f.id })));
            li.appendChild(row);
            list.appendChild(li);
        });
        if (!items.length) list.appendChild(el("li", null, "Todavía no hay comentarios."));
    }

    let waiting = [];

    function paintWaitlist(items) {
        waiting = items.map(w => w.email);
        $("wCount").textContent = items.length;
        const list = $("waitlist");
        list.textContent = "";
        items.slice().reverse().forEach(function (w) {
            const li = el("li");
            li.append(el("div", null, w.email), el("div", "muted", date(w.at)));
            const row = el("div", "row");
            row.appendChild(button("Quitar", () => send("/api/admin/waitlist/delete", { email: w.email })));
            li.appendChild(row);
            list.appendChild(li);
        });
        if (!items.length) list.appendChild(el("li", null, "Todavía nadie."));
        $("wState").textContent = "Enviados: " + items.filter(w => w.sentAt).length + " de " + items.length;
    }

    function paintAbout(about) {
        [["abFounder", "founder"], ["abCompany", "company"], ["abDetails", "details"]].forEach(function (x) {
            if (document.activeElement !== $(x[0])) $(x[0]).value = about[x[1]] || "";
        });
    }

    $("wCopy").addEventListener("click", async function () {
        try {
            await navigator.clipboard.writeText(waiting.join(", "));
            this.textContent = "¡Copiados!";
        } catch (e) {
            prompt("Copia los correos:", waiting.join(", "));
        }
    });
    $("wAuto").addEventListener("change", async function () {
        if (!await send("/api/admin/launch-mail", { enabled: this.checked })) this.checked = !this.checked;
    });
    $("wTest").addEventListener("click", async function () {
        this.disabled = true;
        const ok = await send("/api/admin/launch-mail/test", {});
        this.textContent = ok ? "Enviado: revisa tu correo" : "No se pudo enviar";
        this.disabled = false;
    });
    $("aboutForm").addEventListener("submit", async function (ev) {
        ev.preventDefault();
        const ok = await send("/api/admin/about", {
            founder: $("abFounder").value, company: $("abCompany").value, details: $("abDetails").value
        });
        $("abState").textContent = ok ? "Guardado." : "No se pudo guardar.";
    });

    function paint(data) {
        if (data.daily) {
            chart("chartMessages", data.daily, "messages");
            chart("chartUsers", data.daily, "users");
        }
        $("aState").textContent = data.announcement
            ? "Publicado: " + data.announcement.text : "No hay ningún aviso publicado.";
        document.querySelectorAll("[data-flag]").forEach(c => { c.checked = data.flags[c.dataset.flag]; });
        $("sState").textContent = data.schedule
            ? "Programado para " + date(data.schedule.at) : "No hay nada programado.";
        $("sCancel").classList.toggle("hidden", !data.schedule);
        table($("errors"), ["Fecha", "Parte", "Modelo", "Usuario", "Error"],
            data.errors.map(e => [date(e.at), e.where, e.model, e.email, e.message]),
            "Sin errores registrados. 🎉");
        paintRestricted(data);
        paintFeedback(data.feedback);
        paintWaitlist(data.waitlist || []);
        $("wAuto").checked = data.launchMail !== false;
        paintAbout(data.about || {});
    }

    async function load() {
        try { paint(await api("/api/admin/tools")); } catch (e) { fail(e); }
    }

    $("reload").addEventListener("click", load);

    $("aForm").addEventListener("submit", function (ev) {
        ev.preventDefault();
        if ($("aText").value.trim()) send("/api/admin/announcement", { text: $("aText").value });
    });
    $("aClear").addEventListener("click", function () {
        $("aText").value = "";
        send("/api/admin/announcement", { text: "" });
    });

    document.querySelectorAll("[data-flag]").forEach(function (c) {
        c.addEventListener("change", async function () {
            if (!await send("/api/admin/flags", { name: c.dataset.flag, enabled: c.checked })) c.checked = !c.checked;
        });
    });

    $("sSave").addEventListener("click", function () {
        const at = new Date($("sAt").value).getTime();
        const minutes = $("mMinutes").value;
        send("/api/admin/schedule", {
            at: at || -1,
            message: $("mMessage").value,
            details: $("mDetails").value.split("\n").map(s => s.trim()).filter(Boolean),
            minutes: minutes === "keep" ? 30 : Number(minutes)
        });
    });
    $("sCancel").addEventListener("click", () => send("/api/admin/schedule", { at: 0 }));

    $("limitForm").addEventListener("submit", async function (ev) {
        ev.preventDefault();
        await send("/api/admin/account", { email: $("lEmail").value, limit: Number($("lMax").value || 0) });
    });
    $("lBlock").addEventListener("click", function () {
        const email = $("lEmail").value.trim();
        if (!$("lEmail").reportValidity() || !confirm("¿Bloquear a " + email + "?")) return;
        send("/api/admin/account", { email, blocked: true });
    });

    // Tocar un correo de la tabla también lo pone en este formulario.
    $("users").addEventListener("click", function (ev) {
        const pick = ev.target.closest(".pick");
        if (pick) $("lEmail").value = pick.textContent;
    });

    load();

})();
