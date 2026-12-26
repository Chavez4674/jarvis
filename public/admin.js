/* =====================================================
   PANEL DE ADMINISTRACIÓN (solo rol admin)
   Todo se pinta con textContent (sin innerHTML con datos).
===================================================== */

(function () {

    function $(id) { return document.getElementById(id); }

    function el(tag, cls, text) {
        const n = document.createElement(tag);
        if (cls) n.className = cls;
        if (text !== undefined) n.textContent = text;
        return n;
    }

    async function api(path, options) {
        const res = await fetch(path, options);
        const data = await res.json().catch(() => ({}));
        if (!res.ok || data.ok === false) {
            const e = new Error(data.error || "Error");
            e.status = res.status;
            throw e;
        }
        return data;
    }

    function date(ms) {
        return ms ? new Date(ms).toLocaleString("es-SV", { dateStyle: "short", timeStyle: "short" }) : "—";
    }

    function money(cents, cur) {
        if (cents == null) return "—";
        return (cents / 100).toFixed(2) + " " + (cur || "USD").toUpperCase();
    }

    function table(box, headers, rows, empty) {
        box.textContent = "";
        if (!rows.length) {
            box.appendChild(el("p", "empty", empty));
            return;
        }
        const t = el("table");
        const head = el("tr");
        headers.forEach(h => head.appendChild(el("th", null, h)));
        t.appendChild(el("thead")).appendChild(head);
        const body = el("tbody");
        rows.forEach(function (cells) {
            const tr = el("tr");
            cells.forEach(function (c) {
                const td = el("td");
                if (c && c.node) td.appendChild(c.node);
                else if (c && c.tag) td.appendChild(el("span", "tag " + c.tag, c.text));
                else td.textContent = c == null ? "—" : String(c);
                tr.appendChild(td);
            });
            body.appendChild(tr);
        });
        t.appendChild(body);
        box.appendChild(t);
    }

    function stat(label, value, icon) {
        const d = el("div", "stat");
        const ic = el("i", "statIcon", icon || "");
        ic.setAttribute("aria-hidden", "true");
        d.append(ic, el("b", null, String(value)), el("span", null, label));
        return d;
    }

    function skeleton(id, rows) {
        if (window.jxSkeleton) window.jxSkeleton($(id), rows);
    }

    function post(path, body) {
        return api(path, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body)
        });
    }

    function fail(e) {
        $("status").className = "err";
        $("status").textContent = e.status === 401 || e.status === 403
            ? "Inicia sesión con una cuenta de administrador."
            : e.message;
    }

    // ---------- Pestañas ----------
    const tabs = Array.from(document.querySelectorAll("[data-tab]"));

    function openTab(name) {
        if (!tabs.some(t => t.dataset.tab === name)) name = "resumen";
        tabs.forEach(function (t) {
            const on = t.dataset.tab === name;
            t.setAttribute("aria-selected", String(on));
            $("tab-" + t.dataset.tab).classList.toggle("hidden", !on);
        });
        history.replaceState(null, "", "#" + name);
    }

    tabs.forEach(t => t.addEventListener("click", () => openTab(t.dataset.tab)));

    // ---------- Usuarios ----------
    let users = [];
    let usersFailed = false;

    function userLink(email) {
        const b = el("button", "pick", email);
        b.type = "button";
        b.addEventListener("click", function () {
            $("gEmail").value = email;
            $("grantForm").scrollIntoView({ behavior: "smooth" });
            $("gPlan").focus();
        });
        return { node: b };
    }

    function paintUsers() {
        const q = $("uSearch").value.trim().toLowerCase();
        const plan = $("uPlan").value;
        const list = users.filter(u =>
            (!plan || u.plan === plan) &&
            (!q || (u.email + " " + (u.name || "")).toLowerCase().includes(q)));

        table($("users"),
            ["Correo", "Nombre", "Plan", "Mensajes hoy", "Último acceso", "Registro"],
            list.map(u => [
                userLink(u.email), u.name, { tag: u.plan, text: u.plan }, u.messagesToday,
                date(u.lastLogin), date(u.createdAt)
            ]),
            usersFailed ? "No se pudo leer los usuarios."
                : users.length ? "Ningún usuario coincide." : "Todavía no hay usuarios.");
    }

    $("uSearch").addEventListener("input", paintUsers);
    $("uPlan").addEventListener("change", paintUsers);

    // ---------- Mantenimiento ----------
    let maintenance = false;

    const presets = window.JX_MAINTENANCE_PRESETS || [];
    const custom = $("mPreset").options[0];
    presets.forEach(function (p) {
        const o = el("option", null, p.label);
        o.value = p.id;
        $("mPreset").insertBefore(o, custom);
    });

    function fill(message, details) {
        $("mMessage").value = message;
        $("mDetails").value = details.join("\n");
    }

    // Qué motivo de la lista coincide con lo escrito (o "Personalizado").
    function matchPreset() {
        const found = presets.find(p =>
            p.message === $("mMessage").value && p.details.join("\n") === $("mDetails").value);
        $("mPreset").value = found ? found.id : "custom";
    }

    $("mPreset").addEventListener("change", function () {
        const p = presets.find(x => x.id === $("mPreset").value);
        if (p) return fill(p.message, p.details);
        fill("", []);
        $("mMessage").focus();
    });

    $("mMessage").addEventListener("input", matchPreset);
    $("mDetails").addEventListener("input", matchPreset);

    function paintMaintenance(data, fillForm) {
        maintenance = Boolean(data.maintenance);
        const info = data.maintenanceInfo || {};
        $("mState").textContent = !maintenance
            ? "🟢 JARVIS está disponible para todos."
            : info.launch
              ? "⏳ Mostrando la pantalla de activación hasta " + date(info.until)
              : "🛠️ En mantenimiento desde " + date(info.startedAt) +
              (info.until ? " · regreso estimado " + date(info.until) : " · sin hora de regreso");
        $("mSave").textContent = maintenance ? "Guardar cambios" : "Activar mantenimiento";
        $("mOff").classList.toggle("hidden", !maintenance);
        $("mKeep").hidden = !maintenance;
        $("mMinutes").value = maintenance ? "keep" : "30";
        if (fillForm) {
            // Apagado: viene elegido el primer motivo, listo para activar.
            if (!maintenance && presets[0]) fill(presets[0].message, presets[0].details);
            else fill(info.message || "", info.details || []);
            matchPreset();
        }
    }

    async function setMaintenance(enabled) {
        const body = { enabled };
        if (enabled) {
            body.message = $("mMessage").value;
            body.details = $("mDetails").value.split("\n").map(s => s.trim()).filter(Boolean);
            if ($("mMinutes").value !== "keep") body.minutes = Number($("mMinutes").value);
        }
        $("mSave").disabled = $("mOff").disabled = true;
        try {
            const out = await post("/api/maintenance", body);
            $("status").textContent = "";
            paintMaintenance(out, false);
        } catch (e) {
            fail(e);
        }
        $("mSave").disabled = $("mOff").disabled = false;
    }

    $("mForm").addEventListener("submit", function (ev) {
        ev.preventDefault();
        if (!maintenance && !confirm("¿Activar el mantenimiento? Los usuarios no podrán usar JARVIS.")) return;
        setMaintenance(true);
    });

    $("mOff").addEventListener("click", () => setMaintenance(false));

    async function showLaunch(button, at, message) {
        if (!confirm("¿Mostrar la pantalla a todos hasta " + date(at) + "?")) return;
        button.disabled = true;
        try {
            const out = await post("/api/maintenance", { enabled: true, launchAt: at, message });
            $("status").textContent = "";
            paintMaintenance(out, false);
            window.scrollTo(0, 0);
        } catch (e) {
            fail(e);
            window.scrollTo(0, 0);
        }
        button.disabled = false;
    }

    $("lShow").addEventListener("click", function () {
        const at = new Date($("lAt").value).getTime();
        if (!at) { $("lAt").focus(); return; }
        showLaunch(this, at, $("lText").value);
    });

    $("lNewYear").addEventListener("click", function () {
        const at = new Date(2027, 0, 1).getTime(); // 1 de enero, 00:00
        if (at <= Date.now()) { fail(new Error("El 01/01/27 ya pasó: elige otra fecha.")); return; }
        showLaunch(this, at, $("lText").value.trim() ||
            "Estamos preparando todo para ti. ¡Feliz Año Nuevo y nos vemos pronto!");
    });

    // ---------- Sistema ----------
    function items(id, lines, empty) {
        const box = $(id);
        box.textContent = "";
        (lines.length ? lines : [empty]).forEach(l => box.appendChild(el("li", null, l)));
    }

    function paintSystem(s, m) {
        const flag = (name, on) => (on ? "✅ " : "⚪ ") + name + (on ? "" : " (apagado)");
        items("services", s ? [
            "Versión " + (s.version || "—"),
            flag("Base de datos", s.persistent),
            flag("Búsqueda web", s.search),
            flag("Fotos (visión)", s.vision),
            flag("Voz neuronal", s.tts),
            flag("Dictado en el servidor", s.transcribe)
        ] : [], "No se pudo leer el estado.");

        items("models", m ? (m.models || []).map(id =>
            id + " · " + ((m.tiers && m.tiers[id]) || "free") + (id === m.default ? " · por defecto" : "")
        ) : [], "No se pudo leer los modelos.");
    }

    // ---------- Carga ----------
    let formFilled = false;

    async function load() {

        skeleton("users", 4);
        skeleton("payments", 3);

        let overview;
        try {
            overview = await api("/api/admin/overview");
        } catch (e) {
            fail(e);
            $("users").textContent = "";
            $("payments").textContent = "";
            return;
        }

        $("status").className = "";
        $("status").textContent = overview.persistent
            ? ""
            : "⚠️ Sin base de datos: estos datos se pierden al reiniciar el servidor.";

        const stats = $("stats");
        stats.textContent = "";
        stats.append(
            stat("Usuarios", overview.users, "👥"),
            stat("Suscripciones activas", overview.activeSubs, "⭐"),
            stat("Mensajes hoy", overview.messagesToday, "💬"),
            stat("Búsquedas web hoy", overview.searchesToday, "🔎"),
            stat("Pagos registrados", overview.payments, "💳"),
            stat("Avisos push", overview.push ? "Sí" : "No", "🔔")
        );
        api("/api/admin/tools")
            .then(d => {
                const r = d.rating || {};
                stats.append(
                    stat("En lista de espera", (d.waitlist || []).length, "⏳"),
                    stat("Puntuación (" + (r.count || 0) + " votos)", r.count ? r.average.toFixed(1) : "—", "⭐"));
            })
            .catch(() => {});

        const safe = p => api(p).catch(() => null);
        const [u, payments, status, models] = await Promise.all([
            safe("/api/admin/users?limit=500"),
            safe("/api/admin/payments?limit=200"),
            safe("/api/status"),
            safe("/api/models")
        ]);

        users = u ? u.items : [];
        usersFailed = !u;
        paintUsers();

        table($("payments"),
            ["Fecha", "Correo", "Plan", "Monto", "Proveedor", "Evento"],
            (payments ? payments.items : []).map(p => [
                date(p.createdAt), p.email, p.plan, money(p.amountCents, p.currency),
                p.provider, p.event
            ]),
            payments ? "Todavía no hay pagos." : "No se pudo leer los pagos.");

        if (status) {
            // El formulario solo se rellena la primera vez, para no borrar lo escrito.
            if (!formFilled) paintMaintenance(status, true);
            formFilled = true;
        }
        paintSystem(status, models);
    }

    $("reload").addEventListener("click", load);

    $("grantForm").addEventListener("submit", async function (ev) {
        ev.preventDefault();
        const btn = $("gBtn");
        const msg = $("msg");
        if ($("gPlan").value === "free" && !confirm("¿Quitar el plan a " + $("gEmail").value + "?")) return;
        btn.disabled = true;
        msg.className = "";
        try {
            const out = await post("/api/billing/admin/grant", {
                email: $("gEmail").value,
                plan: $("gPlan").value,
                days: Number($("gDays").value) || 30
            });
            msg.textContent = "✅ Listo: " + out.email + " → " + out.plan;
            load();
        } catch (e) {
            msg.className = "err";
            msg.textContent = e.message;
        }
        btn.disabled = false;
    });

    // Para admin-tools.js.
    window.JXAdmin = { $, el, post, api, fail, date, table, openTab, reload: load };

    openTab(location.hash.slice(1));
    load();

})();
