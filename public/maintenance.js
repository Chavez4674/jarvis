/* =====================================================
   PANTALLA DE MANTENIMIENTO: cuenta regresiva, detalles
   y comprobación automática. Se pinta con textContent.
===================================================== */

window.JXMaintenance = (function () {

    let info = null;
    let active = false;
    let offset = 0;          // reloj del servidor menos el del dispositivo
    let clockTimer = null;

    const api = { adminLogin: false, update };

    function $(id) { return document.getElementById(id); }

    function when(ms) {
        return ms
            ? new Date(ms).toLocaleString("es-SV", { weekday: "short", hour: "numeric", minute: "2-digit" })
            : "Por confirmar";
    }

    function left(ms) {
        const s = Math.ceil(ms / 1000);
        const d = Math.floor(s / 86400);
        const pad = n => String(n).padStart(2, "0");
        const hms = pad(Math.floor(s / 3600) % 24) + ":" + pad(Math.floor(s / 60) % 60) + ":" + pad(s % 60);
        return d ? d + " d " + hms : hms;
    }

    function fullDate(ms) {
        return new Date(ms).toLocaleString("es-SV", {
            weekday: "long", day: "numeric", month: "long", year: "numeric",
            hour: "numeric", minute: "2-digit"
        });
    }

    function tick() {
        const until = info && info.until;
        const now = Date.now() + offset;
        const remaining = until ? until - now : 0;

        if (info && info.launch) {
            $("mtLabel").textContent = "Falta";
            $("mtCount").textContent = "¡Ya casi!";
            $("mtCount").classList.toggle("hidden", remaining > 0);
            $("mtUnits").classList.toggle("hidden", remaining <= 0);
            const s = Math.max(0, Math.ceil(remaining / 1000));
            const pad = n => String(n).padStart(2, "0");
            $("mtD").textContent = Math.floor(s / 86400);
            $("mtH").textContent = pad(Math.floor(s / 3600) % 24);
            $("mtM").textContent = pad(Math.floor(s / 60) % 60);
            $("mtS").textContent = pad(s % 60);
        } else {

        $("mtCount").classList.remove("hidden");
        $("mtUnits").classList.add("hidden");

        $("mtLabel").textContent = !until
            ? "Tiempo estimado"
            : remaining > 0 ? "Tiempo restante estimado" : "Está tardando un poco más";

        $("mtCount").textContent = !until
            ? "Por confirmar"
            : remaining > 0 ? left(remaining) : "Ya casi";
        }

        const start = info && info.startedAt;
        const showBar = Boolean(until && start && until > start);
        $("mtTrack").classList.toggle("hidden", !showBar);
        if (showBar) {
            const done = Math.min(1, Math.max(0, (now - start) / (until - start)));
            $("mtFill").style.width = Math.round(done * 100) + "%";
        }
    }

    function paint() {
        const launch = Boolean(info && info.launch);
        $("mtTitle").textContent = launch
            ? "JARVIS ESTARÁ DISPONIBLE EL " + new Date(info.until).toLocaleDateString("es-SV",
                { day: "2-digit", month: "2-digit", year: "2-digit" })
            : "JARVIS EN MANTENIMIENTO";
        $("mtTimes").classList.toggle("hidden", launch);
        $("mtWait").classList.toggle("hidden", !launch);
        $("mtMessage").textContent = launch
            ? "El " + fullDate(info.until) + (info.message ? " — " + info.message : "")
            : (info && info.message) || "El sistema está recibiendo actualizaciones en este momento.";
        $("mtStart").textContent = info && info.startedAt ? when(info.startedAt) : "—";
        $("mtEnd").textContent = when(info && info.until);

        const list = $("mtDetails");
        list.textContent = "";
        ((info && info.details) || []).forEach(function (d) {
            const li = document.createElement("li");
            li.textContent = d;
            list.appendChild(li);
        });
        $("mtDetailsBox").classList.toggle("hidden", !list.children.length);
        tick();
    }

    // data: respuesta de /api/status o de /api/maintenance.
    function update(data) {
        active = Boolean(data && data.maintenance);
        info = (data && data.maintenanceInfo) || null;
        offset = data && data.now ? data.now - Date.now() : 0;

        clearInterval(clockTimer);
        clockTimer = null;

        if (!active) {
            api.adminLogin = false;
            return;
        }

        paint();
        clockTimer = setInterval(tick, 1000);
    }

    function recheck() {
        // checkMaintenance vive en app.js.
        if (typeof window.checkMaintenance === "function") return window.checkMaintenance();
    }

    document.addEventListener("DOMContentLoaded", function () {
        $("mtWait").addEventListener("submit", async function (ev) {
            ev.preventDefault();
            const msg = $("mtWaitMsg");
            const button = this.querySelector("button");
            button.disabled = true;
            try {
                const res = await fetch("/api/waitlist", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ email: $("mtEmail").value })
                });
                const data = await res.json().catch(() => ({}));
                msg.textContent = res.ok ? "✅ ¡Listo! Quedaste en la lista."
                    : data.error || "No pude guardar tu correo. Intenta de nuevo.";
            } catch (e) {
                msg.textContent = "Sin conexión. Intenta de nuevo.";
            }
            button.disabled = false;
        });

        $("mtCheck").addEventListener("click", async function () {
            this.disabled = true;
            this.textContent = "Comprobando…";
            await recheck();
            this.textContent = "Comprobar ahora";
            this.disabled = false;
        });

        $("mtAdmin").addEventListener("click", function () {
            api.adminLogin = true;
            $("maintenanceScreen").classList.add("hidden");
            $("loginScreen").classList.remove("hidden");
        });
    });

    return api;

})();
