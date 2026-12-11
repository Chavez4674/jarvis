/* =====================================================
   MEJORAS DE JARVIS
   - Aviso de uso (porcentaje, ventana de 5 h) y ventana de límite
   - Memoria entre chats (ver, agregar y borrar datos)
   - Recordatorios con notificaciones push (app cerrada)
   - Esqueletos de carga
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
        if (!res.ok || data.ok === false) throw new Error(data.error || "Error");
        return data;
    }

    function sendJson(method, body) {
        return {
            method,
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body || {})
        };
    }

    function user() {
        try { return typeof currentUser !== "undefined" ? currentUser : null; }
        catch (e) { return null; }
    }

    // Espera a que haya sesión (checkAuth puede tardar si el servidor duerme).
    function whenLoggedIn(cb) {
        let tries = 0;
        const t = setInterval(function () {
            if (user()) { clearInterval(t); cb(user()); }
            else if (++tries > 150) clearInterval(t);
        }, 800);
    }

    /* ---------- Esqueletos de carga ---------- */

    window.jxSkeleton = function (box, rows) {
        box.textContent = "";
        const wrap = el("div", "skel");
        wrap.setAttribute("aria-label", "Cargando");
        for (let i = 0; i < (rows || 3); i++) wrap.appendChild(el("i"));
        box.appendChild(wrap);
    };

    /* ---------- Aviso de uso (porcentaje, ventana de 5 h) ---------- */
    // - El uso se mide por consumo (tamaño del mensaje, fotos, modelo), no por
    //   número de mensajes. Solo se muestra el porcentaje.
    // - Chip bajo el chat: "Uso: 42%" (resaltado desde el 80%).
    // - Al 90%: aviso con la hora de reinicio.
    // - Al 100%: ventana "Sigue con JARVIS" (estilo de la app) con cuenta atrás
    //   y los planes para mejorar.

    const chip = $("quotaChip");
    const banner = el("div", "quotaBanner");
    banner.hidden = true;
    banner.setAttribute("role", "status");
    banner.setAttribute("aria-live", "polite");
    if (chip && chip.parentNode) chip.parentNode.insertBefore(banner, chip);

    let last = null;          // { percent, limited, resetAt, plan, windowHours }
    let resetTimer = 0;
    let tickTimer = 0;

    function sameDay(a, b) { return a.toDateString() === b.toDateString(); }

    // Hora en el estilo "8:00 p.m." (los navegadores de 24 horas quedan como están).
    function clock(d) {
        return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })
            .replace(/\s*([ap])\.?\s*m\.?/i, function (m, x) { return " " + x.toLowerCase() + ".m."; });
    }

    // { when: "a las 8:00 p.m.", left: "en 3 h 20 min" }; null si no hay hora válida.
    function resetParts(resetAt) {
        if (!Number.isFinite(resetAt) || resetAt <= 0) return null;
        const d = new Date(resetAt);
        const now = new Date();
        const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
        const time = clock(d);
        const when = sameDay(d, now) ? "a las " + time
            : sameDay(d, tomorrow) ? "mañana a las " + time
            : d.toLocaleDateString("es", { weekday: "long" }) + " a las " + time;
        const mins = Math.ceil((resetAt - now.getTime()) / 60000);
        let left = "en unos segundos";
        if (mins >= 60) left = "en " + Math.floor(mins / 60) + " h" + (mins % 60 ? " " + (mins % 60) + " min" : "");
        else if (mins > 0) left = "en " + mins + " min";
        return { when: when, left: left };
    }

    function resetText(resetAt) {
        const r = resetParts(resetAt);
        return r ? r.when + " (" + r.left + ")" : "";
    }

    function wasDismissed(resetAt) {
        try { return localStorage.getItem("jx.quotaWarn") === String(resetAt); } catch (e) { return false; }
    }

    function dismiss(resetAt) {
        try { localStorage.setItem("jx.quotaWarn", String(resetAt)); } catch (e) { /* opcional */ }
    }

    function canUpgrade(plan) { return plan === "free" || plan === "pro"; }

    /* --- Ventana de límite alcanzado --- */

    const LM_PERKS = [
        ["⚡", "Mucho más uso en cada ventana de 5 horas"],
        ["🧠", "Acceso a los modelos de IA más potentes"],
        ["🔎", "Más búsquedas web en cada ventana"],
        ["🚀", "Prioridad cuando JARVIS está muy ocupado"]
    ];

    let lmOverlay = null;
    let lmTimer = 0;

    function buildLimitModal() {
        const overlay = el("div", "lmOverlay");
        overlay.hidden = true;
        overlay.setAttribute("role", "dialog");
        overlay.setAttribute("aria-modal", "true");
        overlay.setAttribute("aria-labelledby", "lmTitle");

        const box = el("div", "lmBox");
        const close = el("button", "lmClose", "×");
        close.type = "button";
        close.setAttribute("aria-label", "Cerrar");
        close.addEventListener("click", closeLimitModal);

        const head = el("div", "lmHead");
        const ring = el("div", "lmRing");
        ring.appendChild(el("span", null, "100%"));
        const title = el("h2", "lmTitle", "Sigue con Jarvis Pro");
        title.id = "lmTitle";
        head.append(ring, title, el("p", "lmSub", ""));

        const perks = el("ul", "lmPerks");
        LM_PERKS.forEach(function (p) {
            const li = el("li");
            li.append(el("span", "lmIco", p[0]), el("span", null, p[1]));
            perks.appendChild(li);
        });

        const plans = el("div", "lmPlans");
        const cta = el("button", "lmCta", "Mejorar plan");
        cta.type = "button";

        const links = el("div", "lmLinks");
        const all = el("button", "lmLink", "Ver todos los planes");
        all.type = "button";
        all.addEventListener("click", function () {
            closeLimitModal();
            if (typeof window.openPlans === "function") window.openPlans();
        });
        const later = el("button", "lmLink", "Ahora no");
        later.type = "button";
        later.addEventListener("click", closeLimitModal);
        links.append(all, el("span", "lmDot", "·"), later);

        box.append(close, head, perks, plans, cta, links,
            el("p", "lmFine", "Tu uso gratis se restablece cada 5 horas, contadas desde tu primer mensaje."));
        overlay.appendChild(box);
        overlay.addEventListener("click", function (e) { if (e.target === overlay) closeLimitModal(); });
        document.addEventListener("keydown", function (e) {
            if (e.key === "Escape" && !overlay.hidden) closeLimitModal();
        });
        document.body.appendChild(overlay);

        lmOverlay = { overlay, sub: head.querySelector(".lmSub"), title, perks, plans, cta };
        return lmOverlay;
    }

    function paintCountdown(resetAt) {
        const parts = resetParts(resetAt);
        lmOverlay.sub.textContent = parts
            ? "Llegaste a tu límite de uso. Vuelve a estar disponible " + parts.when + " (" + parts.left + "), o continúa ahora con un plan mejor."
            : "Llegaste a tu límite de uso. Se restablece en unas horas, o continúa ahora con un plan mejor.";
        if (Number.isFinite(resetAt) && resetAt > 0 && resetAt <= Date.now()) closeLimitModal();
    }

    async function fillPlans(plan) {
        const m = lmOverlay;
        m.plans.textContent = "";
        m.cta.hidden = true;
        m.perks.hidden = !canUpgrade(plan);
        m.title.textContent = canUpgrade(plan) ? "Sigue con " + (plan === "pro" ? "Jarvis Ultra Max" : "Jarvis Pro") : "Tomemos un respiro";
        if (!canUpgrade(plan)) return;

        let data;
        try {
            const res = await fetch("/api/plans");
            data = await res.json();
        } catch (e) { return; }
        const options = (data.plans || []).filter(function (p) {
            return p.priceUsd > 0 && (plan === "free" || p.id === "premium");
        });
        if (!options.length) return;

        let chosen = options[0].id;
        options.forEach(function (p, i) {
            const label = el("label", "lmPlan");
            const input = document.createElement("input");
            input.type = "radio";
            input.name = "lmPlan";
            input.value = p.id;
            input.checked = i === 0;
            const info = el("div", "lmInfo");
            const name = el("div", "lmName", p.name);
            if (p.unlimited) name.appendChild(el("span", "lmBadge", "Ilimitado"));
            else if (p.usageMultiplier > 1) name.appendChild(el("span", "lmBadge", p.usageMultiplier + "x uso"));
            info.append(name, el("div", "lmDesc", "Se factura mensualmente"));
            label.append(input, info, el("div", "lmPrice", "$" + p.priceUsd + "/mes"));
            input.addEventListener("change", function () { chosen = p.id; paintCta(); });
            m.plans.appendChild(label);
        });

        function paintCta() {
            const p = options.find(function (o) { return o.id === chosen; });
            m.cta.disabled = !data.checkout;
            m.cta.textContent = data.checkout
                ? "Mejorar a " + p.name + " por $" + p.priceUsd + "/mes"
                : "Pagos en la próxima actualización";
        }
        m.cta.onclick = function () {
            if (typeof window.jxStartCheckout === "function") window.jxStartCheckout(chosen, m.cta);
            else if (typeof window.openPlans === "function") { closeLimitModal(); window.openPlans(); }
        };
        paintCta();
        m.cta.hidden = false;
    }

    function openLimitModal(q) {
        const m = lmOverlay || buildLimitModal();
        const resetAt = Number(q && q.resetAt);
        paintCountdown(resetAt);
        clearInterval(lmTimer);
        lmTimer = setInterval(function () { paintCountdown(resetAt); }, 30000);
        fillPlans(q && q.plan || "free");
        m.overlay.hidden = false;
        document.body.classList.add("lmOpen");
        const btn = m.overlay.querySelector(".lmClose");
        if (btn) btn.focus();
    }

    function closeLimitModal() {
        if (!lmOverlay) return;
        lmOverlay.overlay.hidden = true;
        document.body.classList.remove("lmOpen");
        clearInterval(lmTimer);
    }

    /* --- Chip y aviso del 90% --- */

    function render() {

        if (!last) return;
        const { percent, resetAt, plan } = last;

        const out = last.limited || percent >= 100;
        const warn = !out && percent >= 90;
        const when = resetText(resetAt);

        if (chip) {
            chip.hidden = false;
            chip.classList.toggle("out", out);
            chip.classList.toggle("low", !out && percent >= 80);

            chip.textContent = out ? "Llegaste a tu límite de uso"
                : "Uso: " + percent + "%";

            chip.title = "Tu uso se restablece cada " + (last.windowHours || 5) + " horas" +
                (when ? ". Próximo reinicio " + when : ", contadas desde tu próximo mensaje");
        }

        banner.textContent = "";
        banner.classList.toggle("out", out);

        if (!out && !(warn && !wasDismissed(resetAt))) {
            banner.hidden = true;
            return;
        }

        const parts = resetParts(resetAt);
        const text = (out ? "Llegaste a tu límite de uso" : "Usaste el " + percent + "% de tu uso disponible") +
            (parts ? " · Se restablece " + parts.when : "");
        banner.appendChild(el("span", "quotaText", text));

        if (canUpgrade(plan)) {
            const up = el("button", "quotaBtn", "Mejorar plan");
            up.type = "button";
            up.addEventListener("click", function () {
                if (out) openLimitModal(last);
                else if (typeof window.openPlans === "function") window.openPlans();
            });
            banner.appendChild(up);
        }

        if (!out) {
            const close = el("button", "quotaClose", "×");
            close.type = "button";
            close.setAttribute("aria-label", "Cerrar aviso");
            close.addEventListener("click", function () {
                dismiss(resetAt);
                banner.hidden = true;
            });
            banner.appendChild(close);
        }

        banner.hidden = false;
    }

    function showQuota(q) {
        const percent = Number(q && q.percent);
        if (!Number.isFinite(percent)) return;

        const resetAt = Number(q.resetAt);
        last = {
            percent: Math.max(0, Math.min(100, Math.round(percent))),
            limited: q.limited === true || percent >= 100,
            resetAt: Number.isFinite(resetAt) && resetAt > 0 ? resetAt : 0,
            plan: q.plan || (last && last.plan) || "",
            windowHours: Number(q.windowHours) || 5
        };
        render();

        // Al llegar la hora de reinicio se vuelve a consultar; mientras, se repinta la cuenta atrás.
        clearTimeout(resetTimer);
        clearInterval(tickTimer);
        if (last.resetAt > Date.now()) {
            resetTimer = setTimeout(function () { window.JXQuota.refresh(); },
                Math.min(last.resetAt - Date.now() + 1500, 2147000000));
            tickTimer = setInterval(render, 60000);
        }
    }

    window.JXQuota = {
        // Encabezados que manda /api/chat (uso ANTES de este mensaje).
        fromResponse: function (res) {
            try {
                const p = res.headers.get("X-Usage-Percent");
                if (p !== null && p !== "") {
                    showQuota({
                        percent: Number(p),
                        resetAt: Number(res.headers.get("X-Usage-Reset")),
                        plan: res.headers.get("X-Usage-Plan"),
                        windowHours: Number(res.headers.get("X-Usage-Window-Hours"))
                    });
                }
            } catch (e) { /* aviso opcional */ }
        },
        // Uso actualizado DESPUÉS de la respuesta (evento "usage" o campo usage del JSON).
        fromUsage: function (q) {
            if (q) showQuota(q);
        },
        // Error 429 por límite: muestra la ventana de límite.
        fromError: function (data) {
            const q = data && data.quota;
            if (!q) return;
            showQuota(q);
            if (data.limitReached || q.limited) openLimitModal(q);
        },
        // Texto para el chat cuando el servidor rechaza por límite.
        message: function (data) {
            const base = String((data && data.error) || "");
            const q = data && data.quota;
            const when = q ? resetText(Number(q.resetAt)) : "";
            if (!when) return base;
            let head = base.replace(/\s*(?:o\s+)?(?:espera a que se restablezca|vuelve mañana)(?:\s+o\s+mejora tu plan)?\.?\s*$/i, "").trim();
            if (head && !/[.!?]$/.test(head)) head += ".";
            return (head ? head + " " : "") + "Se restablece " + when + ".";
        },
        openLimit: function () { openLimitModal(last || { plan: "free" }); },
        refresh: async function () {
            try {
                const me = await api("/api/billing/me");
                showQuota(Object.assign({ plan: me.plan && me.plan.id }, me.usage));
            } catch (e) { /* sin sesión: no se muestra */ }
        }
    };

    document.addEventListener("visibilitychange", function () {
        if (document.visibilityState === "visible" && last) render();
    });

    whenLoggedIn(function () { window.JXQuota.refresh(); });

    /* ---------- Memoria entre chats ---------- */

    const memBox = $("memBox");

    async function renderMemory() {
        if (!memBox) return;

        if (!user()) {
            memBox.textContent = "";
            memBox.append(
                el("h3", null, "LO QUE RECUERDO DE TI"),
                el("div", "memHint", "Inicia sesión para que JARVIS recuerde tu nombre, ciudad y gustos entre chats.")
            );
            return;
        }

        let data;
        try {
            window.jxSkeleton(memBox, 2);
            data = await api("/api/memory");
        } catch (e) {
            memBox.textContent = "No se pudo cargar tu memoria.";
            return;
        }

        memBox.textContent = "";
        memBox.appendChild(el("h3", null, "LO QUE RECUERDO DE TI"));
        memBox.appendChild(el("div", "memHint",
            "JARVIS aprende lo que le cuentas (\"me llamo...\", \"vivo en...\", \"me gusta...\") " +
            "y lo usa en todos tus chats. Puedes borrarlo cuando quieras."));

        const toggle = el("label", "memToggle");
        const box = el("input");
        box.type = "checkbox";
        box.checked = data.enabled;
        box.addEventListener("change", async function () {
            try {
                await api("/api/memory/enabled", sendJson("PUT", { enabled: box.checked }));
            } catch (e) {
                box.checked = !box.checked;
            }
        });
        toggle.append(box, el("span", null, "Recordar datos entre chats"));
        memBox.appendChild(toggle);

        if (!data.items.length) {
            memBox.appendChild(el("div", "memHint", "Todavía no recuerdo nada de ti."));
        }

        data.items.forEach(function (item) {
            const row = el("div", "memRow");
            const del = el("button", null, "✕");
            del.type = "button";
            del.setAttribute("aria-label", "Borrar " + item.label);
            del.addEventListener("click", async function () {
                del.disabled = true;
                try {
                    await api("/api/memory/" + encodeURIComponent(item.key), { method: "DELETE" });
                    row.remove();
                } catch (e) {
                    del.disabled = false;
                }
            });
            row.append(el("b", null, item.label), el("span", null, item.value), del);
            memBox.appendChild(row);
        });

        const add = el("div", "memAdd");
        const k = el("input");
        k.placeholder = "Dato (ej: Mascota)";
        k.maxLength = 30;
        k.setAttribute("aria-label", "Nombre del dato");
        const v = el("input");
        v.placeholder = "Valor (ej: Luna)";
        v.maxLength = 200;
        v.setAttribute("aria-label", "Valor del dato");
        const save = el("button", "memBtn", "Agregar");
        save.type = "button";
        save.addEventListener("click", async function () {
            if (!k.value.trim() || !v.value.trim()) return;
            save.disabled = true;
            try {
                await api("/api/memory", sendJson("PUT", { key: k.value, value: v.value }));
                renderMemory();
            } catch (e) {
                save.disabled = false;
                alert(e.message);
            }
        });
        add.append(k, v, save);
        memBox.appendChild(add);

        if (data.items.length) {
            const clear = el("button", "memBtn danger", "Borrar todo lo que recuerdas de mí");
            clear.type = "button";
            clear.style.marginTop = "10px";
            clear.addEventListener("click", async function () {
                if (!confirm("¿Borrar todos los datos que JARVIS recuerda de ti?")) return;
                try {
                    await api("/api/memory", { method: "DELETE" });
                    renderMemory();
                } catch (e) {
                    alert(e.message);
                }
            });
            memBox.appendChild(clear);
        }
    }

    const memView = $("view-memory");
    if (memView) {
        new MutationObserver(function () {
            if (memView.classList.contains("active")) renderMemory();
        }).observe(memView, { attributes: true, attributeFilter: ["class"] });
    }

    /* ---------- Notificaciones push y recordatorios ---------- */

    const swReady = ("serviceWorker" in navigator) ? navigator.serviceWorker.ready : null;
    const pushSupported = Boolean(swReady && "PushManager" in window && "Notification" in window);

    function urlBase64ToUint8Array(b64) {
        const pad = "=".repeat((4 - b64.length % 4) % 4);
        const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
        return Uint8Array.from(raw, c => c.charCodeAt(0));
    }

    async function currentSubscription() {
        if (!pushSupported) return null;
        const reg = await swReady;
        return reg.pushManager.getSubscription();
    }

    async function enablePush() {
        const info = await api("/api/push/key");
        if (!info.enabled || !info.key) throw new Error("Los avisos push no están activados en el servidor.");

        const permission = await Notification.requestPermission();
        if (permission !== "granted") throw new Error("Permiso de notificaciones denegado.");

        const reg = await swReady;
        const sub = await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(info.key)
        });
        await api("/api/push/subscribe", sendJson("POST", { subscription: sub.toJSON() }));
    }

    async function disablePush() {
        const sub = await currentSubscription();
        if (!sub) return;
        const endpoint = sub.endpoint;
        await sub.unsubscribe();
        await api("/api/push/unsubscribe", sendJson("POST", { endpoint })).catch(() => {});
    }

    // features.js avisa aquí cuando crea o cumple un recordatorio.
    window.JXRemind = {
        upsert: function (r) {
            if (!user() || !r || !r.id) return;
            fetch("/api/reminders/" + encodeURIComponent(r.id),
                sendJson("PUT", { label: r.label, when: r.when })).catch(function () {});
        },
        remove: function (id) {
            if (!user() || !id) return;
            fetch("/api/reminders/" + encodeURIComponent(id), { method: "DELETE" }).catch(function () {});
        },
        clear: function () {
            if (!user()) return;
            fetch("/api/reminders", { method: "DELETE" }).catch(function () {});
        }
    };

    async function renderExtrasSettings(u) {
        const box = $("extrasSettings");
        if (!box) return;
        box.textContent = "";

        box.appendChild(el("h3", null, "AVISOS Y PANEL"));

        // --- Push ---
        const note = el("p");
        const btn = el("button", "memBtn");
        btn.type = "button";

        async function paint() {
            btn.disabled = false;
            if (!pushSupported) {
                note.textContent = "Este navegador no permite notificaciones push.";
                btn.hidden = true;
                return;
            }
            let on = false;
            try { on = Boolean(await currentSubscription()) && Notification.permission === "granted"; }
            catch (e) { /* sin estado */ }

            note.textContent = on
                ? "Recordatorios con aviso push activados: sonarán aunque cierres la app."
                : "Activa los avisos push para que tus recordatorios suenen con la app cerrada.";
            btn.textContent = on ? "Desactivar avisos push" : "Activar avisos push";
            btn.onclick = async function () {
                btn.disabled = true;
                try {
                    if (on) await disablePush(); else await enablePush();
                } catch (e) {
                    alert(e.message);
                }
                paint();
            };
        }

        box.append(note, btn);
        paint();

        // --- Panel de admin ---
        if (u && u.role === "admin") {
            const link = el("a", "memBtn", "📊 Abrir panel de administración");
            link.href = "/admin.html";
            box.append(el("div"), link);
        }
    }

    whenLoggedIn(function (u) { renderExtrasSettings(u); });

})();
