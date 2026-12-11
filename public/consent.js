/* Casilla "Acepto" del inicio de sesión.
   - Bloquea "Continuar con Google" y "Continuar con correo" hasta marcarla.
   - Recuerda en este dispositivo que se aceptó.
   - Cuando la persona ya inició sesión, envía la aceptación al servidor
     (/api/consent) para que quede registrada con correo, versión y fecha. */
(function () {
    "use strict";

    // Debe ser igual a LEGAL_VERSION en legal.js (lo verifica una prueba).
    var LEGAL_VERSION = "2026-12";
    var KEY = "jarvis_terms";

    var box = document.getElementById("termsCheck");
    var wrap = document.getElementById("consentBox");
    var hint = document.getElementById("consentHint");
    if (!box || !wrap || !hint) return;

    function read() {
        try {
            var r = JSON.parse(localStorage.getItem(KEY) || "null");
            return r && typeof r === "object" ? r : null;
        } catch (e) { return null; }
    }
    function write(rec) {
        try {
            if (rec) localStorage.setItem(KEY, JSON.stringify(rec));
            else localStorage.removeItem(KEY);
        } catch (e) { /* almacenamiento no disponible */ }
    }

    var saved = read();
    if (saved && saved.version === LEGAL_VERSION) box.checked = true;

    function needConsent() {
        hint.hidden = false;
        wrap.classList.add("needs");
        box.focus();
    }

    box.addEventListener("change", function () {
        hint.hidden = true;
        wrap.classList.remove("needs");
        write(box.checked
            ? { version: LEGAL_VERSION, at: new Date().toISOString(), synced: false }
            : null);
    });

    // Fase de captura: corre antes que los manejadores de account.js.
    document.addEventListener("click", function (e) {
        var link = e.target && e.target.closest ? e.target.closest("a.googleBtn[href]") : null;
        if (link && !box.checked) {
            e.preventDefault();
            e.stopPropagation();
            needConsent();
        }
    }, true);

    document.addEventListener("submit", function (e) {
        if (e.target && e.target.id === "emailLogin" && !box.checked) {
            e.preventDefault();
            e.stopImmediatePropagation();
            needConsent();
        }
    }, true);

    // ---- Enviar la aceptación al servidor tras iniciar sesión ----
    function syncToServer() {
        var rec = read();
        if (!rec || rec.synced || !window.fetch) return;

        fetch("/api/me", { credentials: "same-origin" })
            .then(function (r) { return r.json(); })
            .then(function (me) {
                if (!me || !me.authenticated) return null;   // aún sin sesión
                return fetch("/api/consent", {
                    method: "POST",
                    credentials: "same-origin",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ version: rec.version, clientAt: rec.at })
                }).then(function (r) {
                    if (r.ok) { rec.synced = true; write(rec); }
                    else if (r.status === 409) { write(null); }   // versión vieja: pedir de nuevo
                });
            })
            .catch(function () { /* se reintenta en la próxima carga */ });
    }

    syncToServer();
})();
