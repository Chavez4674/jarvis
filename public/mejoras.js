/* =====================================================
   MEJORAS DE JARVIS
   - Aviso "te quedan X mensajes hoy"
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

    /* ---------- Aviso de mensajes restantes ---------- */

    const chip = $("quotaChip");

    function showQuota(left, max) {
        if (!chip || !Number.isFinite(left) || !Number.isFinite(max) || max <= 0) return;

        chip.hidden = false;
        chip.classList.toggle("out", left <= 0);
        chip.classList.toggle("low", left > 0 && (left <= 5 || left <= max * 0.1));

        if (left <= 0) chip.textContent = "Llegaste al límite de mensajes de hoy";
        else if (left === 1) chip.textContent = "Te queda 1 mensaje hoy";
        else chip.textContent = "Te quedan " + left + " mensajes hoy";

        chip.title = "Límite diario: " + max + " mensajes";
    }

    window.JXQuota = {
        // Lee los encabezados que manda /api/chat.
        fromResponse: function (res) {
            try {
                const left = parseInt(res.headers.get("X-Messages-Left"), 10);
                const max = parseInt(res.headers.get("X-Messages-Max"), 10);
                if (Number.isFinite(left) && Number.isFinite(max)) showQuota(left, max);
            } catch (e) { /* aviso opcional */ }
        },
        // Lee el cuerpo de un error 429 por cuota.
        fromError: function (data) {
            if (data && data.quota) showQuota(Number(data.quota.left), Number(data.quota.max));
        },
        refresh: async function () {
            try {
                const me = await api("/api/billing/me");
                showQuota(me.usage.messagesMax - me.usage.messages, me.usage.messagesMax);
            } catch (e) { /* sin sesión: no se muestra */ }
        }
    };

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
                ? "🔔 Recordatorios con aviso push activados: sonarán aunque cierres la app."
                : "🔕 Activa los avisos push para que tus recordatorios suenen con la app cerrada.";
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
