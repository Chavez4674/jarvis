/* Casilla "Acepto" del inicio de sesión.
   Bloquea "Continuar con Google" y "Continuar con correo" hasta que se marque.
   Guarda en este dispositivo que la persona aceptó (no se envía al servidor). */
(function () {
    "use strict";

    var KEY = "jarvis_terms_v1";
    var box = document.getElementById("termsCheck");
    var wrap = document.getElementById("consentBox");
    var hint = document.getElementById("consentHint");
    if (!box || !wrap || !hint) return;

    try {
        if (localStorage.getItem(KEY)) box.checked = true;
    } catch (e) { /* almacenamiento no disponible */ }

    function needConsent() {
        hint.hidden = false;
        wrap.classList.add("needs");
        box.focus();
    }

    box.addEventListener("change", function () {
        hint.hidden = true;
        wrap.classList.remove("needs");
        try {
            if (box.checked) {
                localStorage.setItem(KEY, JSON.stringify({ version: 1, at: new Date().toISOString() }));
            } else {
                localStorage.removeItem(KEY);
            }
        } catch (e) { /* almacenamiento no disponible */ }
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
})();
