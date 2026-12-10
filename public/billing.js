/* =====================================================
   PLANES: pantalla "Mi plan" (consumo, planes y pago)
   Todo se pinta con textContent (sin innerHTML con datos).
===================================================== */

(function () {

    function el(tag, cls, text) {
        const n = document.createElement(tag);
        if (cls) n.className = cls;
        if (text !== undefined) n.textContent = text;
        return n;
    }

    function bar(label, used, max) {
        const wrap = el("div", "bl-row");
        wrap.appendChild(el("div", "bl-label", label + ": " + used + " / " + max));
        const track = el("div", "bl-track");
        const fill = el("div", "bl-fill");
        fill.style.width = Math.min(100, max ? (used / max) * 100 : 0) + "%";
        track.appendChild(fill);
        wrap.appendChild(track);
        return wrap;
    }

    async function api(path, options) {
        const res = await fetch(path, options);
        const data = await res.json().catch(() => ({}));
        if (!res.ok || data.ok === false) throw new Error(data.error || "Error");
        return data;
    }

    async function startCheckout(plan, btn) {
        btn.disabled = true;
        try {
            const out = await api("/api/billing/checkout", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ plan })
            });
            window.location.href = out.url;
        } catch (e) {
            btn.disabled = false;
            alert(e.message);
        }
    }

    async function openPortal(btn) {
        btn.disabled = true;
        try {
            const out = await api("/api/billing/portal", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: "{}"
            });
            window.location.href = out.url;
        } catch (e) {
            btn.disabled = false;
            alert(e.message);
        }
    }

    async function render(box) {

        if (window.jxSkeleton) window.jxSkeleton(box, 3);
        else box.textContent = "Cargando…";

        let plans, me;
        try {
            plans = await api("/api/plans");
            me = await api("/api/billing/me");
        } catch (e) {
            box.textContent = "Inicia sesión para ver tu plan.";
            return;
        }

        box.textContent = "";

        box.appendChild(el("h3", null, "Mi plan: " + me.plan.name));

        const sub = me.subscription;
        if (sub && sub.active && sub.currentPeriodEnd) {
            const d = new Date(sub.currentPeriodEnd).toLocaleDateString();
            box.appendChild(el("p", "bl-dim",
                (sub.status === "cancelled" ? "Cancelado; activo hasta " : "Se renueva / vence el ") + d));
        }

        box.appendChild(bar("Mensajes hoy", me.usage.messages, me.usage.messagesMax));
        box.appendChild(bar("Búsquedas web hoy", me.usage.searches, me.usage.searchesMax));

        const list = el("div", "bl-plans");

        plans.plans.forEach(p => {
            const card = el("div", "bl-card" + (p.id === me.plan.id ? " current" : ""));
            card.appendChild(el("div", "bl-name", p.name));
            card.appendChild(el("div", "bl-price", p.priceUsd ? "$" + p.priceUsd + " / mes" : "Gratis"));
            card.appendChild(el("div", "bl-dim", p.dailyMessages + " mensajes/día · " + p.dailySearches + " búsquedas/día"));
            p.features.forEach(f => card.appendChild(el("div", "bl-feat", "✓ " + f)));

            if (p.id === me.plan.id) {
                card.appendChild(el("div", "bl-tag", "Plan actual"));
            } else if (p.priceUsd > 0 && me.plan.id !== "admin" &&
                !(sub && ["lemonsqueezy", "paddle", "paypal"].includes(sub.provider) &&
                  (sub.status === "active" || sub.status === "on_trial"))) {
                const b = el("button", "save", "Elegir " + p.name);
                b.type = "button";
                if (!plans.checkout) { b.disabled = true; b.textContent = "Próxima actualización"; }
                b.onclick = () => startCheckout(p.id, b);
                card.appendChild(b);
            }
            list.appendChild(card);
        });

        box.appendChild(list);

        if (!plans.checkout) {
            box.appendChild(el("p", "bl-dim", "Los pagos estarán disponibles en la próxima actualización."));
        }

        // "manage" no depende de la pausa de cobros nuevos (si el servidor es viejo, cae a "checkout").
        const canManage = me.manage !== undefined ? me.manage : me.checkout;
        if (sub && sub.provider !== "manual" && canManage && sub.active) {
            const m = el("button", "save", "Administrar suscripción");
            m.type = "button";
            m.onclick = () => openPortal(m);
            box.appendChild(m);
        }

        if (me.payments.length) {
            box.appendChild(el("h4", null, "Pagos recientes"));
            me.payments.forEach(p => {
                const amount = p.amountCents ? (p.amountCents / 100).toFixed(2) + " " + (p.currency || "") : "";
                box.appendChild(el("div", "bl-dim",
                    new Date(p.createdAt).toLocaleDateString() + " · " + (p.plan || "") + " " + amount));
            });
        }

        const close = el("button", "save", "Cerrar");
        close.type = "button";
        close.style.marginTop = "12px";
        close.onclick = () => overlay.classList.add("hidden");
        box.appendChild(close);
    }

    const overlay = el("div", "bl-overlay hidden");
    const box = el("div", "bl-box");
    overlay.appendChild(box);
    overlay.addEventListener("click", e => { if (e.target === overlay) overlay.classList.add("hidden"); });
    document.body.appendChild(overlay);

    function open() {
        overlay.classList.remove("hidden");
        render(box);
    }

    // Botón dentro de Ajustes.
    const anchor = document.getElementById("clearHistoryBtn");
    if (anchor && anchor.parentNode) {
        const btn = el("button", "save", "Mi plan y suscripción");
        btn.type = "button";
        btn.style.marginTop = "9px";
        btn.onclick = open;
        anchor.parentNode.insertBefore(btn, anchor);
    }

    // Al volver del pago.
    if (new URLSearchParams(location.search).get("billing") === "ok") {
        history.replaceState(null, "", location.pathname);
        setTimeout(open, 800);
    }

    window.openPlans = open;
})();
