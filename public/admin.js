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
            const p = el("p", "muted", empty);
            p.style.padding = "12px";
            box.appendChild(p);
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
                if (c && c.tag) td.appendChild(el("span", "tag " + c.tag, c.text));
                else td.textContent = c == null ? "—" : String(c);
                tr.appendChild(td);
            });
            body.appendChild(tr);
        });
        t.appendChild(body);
        box.appendChild(t);
    }

    function stat(label, value) {
        const d = el("div", "stat");
        d.append(el("b", null, String(value)), el("span", null, label));
        return d;
    }

    function skeleton(id, rows) {
        if (window.jxSkeleton) window.jxSkeleton($(id), rows);
    }

    async function load() {

        skeleton("users", 4);
        skeleton("payments", 3);

        let overview;
        try {
            overview = await api("/api/admin/overview");
        } catch (e) {
            $("status").className = "err";
            $("status").textContent = e.status === 401
                ? "Inicia sesión con una cuenta de administrador."
                : e.status === 403
                    ? "Solo para administradores."
                    : e.message;
            $("users").textContent = "";
            $("payments").textContent = "";
            return;
        }

        $("status").textContent = overview.persistent
            ? ""
            : "⚠️ Sin base de datos: estos datos se pierden al reiniciar el servidor.";

        const stats = $("stats");
        stats.textContent = "";
        stats.append(
            stat("Usuarios", overview.users),
            stat("Suscripciones activas", overview.activeSubs),
            stat("Mensajes hoy", overview.messagesToday),
            stat("Búsquedas web hoy", overview.searchesToday),
            stat("Pagos registrados", overview.payments),
            stat("Avisos push", overview.push ? "Activos" : "Apagados")
        );

        const [users, payments] = await Promise.all([
            api("/api/admin/users?limit=200").catch(() => ({ items: [] })),
            api("/api/admin/payments?limit=200").catch(() => ({ items: [] }))
        ]);

        table($("users"),
            ["Correo", "Nombre", "Plan", "Mensajes hoy", "Último acceso", "Registro"],
            users.items.map(u => [
                u.email, u.name, { tag: u.plan, text: u.plan }, u.messagesToday,
                date(u.lastLogin), date(u.createdAt)
            ]),
            "Todavía no hay usuarios.");

        table($("payments"),
            ["Fecha", "Correo", "Plan", "Monto", "Proveedor", "Evento"],
            payments.items.map(p => [
                date(p.createdAt), p.email, p.plan, money(p.amountCents, p.currency),
                p.provider, p.event
            ]),
            "Todavía no hay pagos.");
    }

    $("grantForm").addEventListener("submit", async function () {
        const btn = $("gBtn");
        const msg = $("msg");
        btn.disabled = true;
        msg.className = "";
        try {
            const out = await api("/api/billing/admin/grant", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    email: $("gEmail").value,
                    plan: $("gPlan").value,
                    days: Number($("gDays").value) || 30
                })
            });
            msg.textContent = "✅ Listo: " + out.email + " → " + out.plan;
            load();
        } catch (e) {
            msg.className = "err";
            msg.textContent = e.message;
        }
        btn.disabled = false;
    });

    load();

})();
