/* Color a elegir (Ajustes → Color). Se guarda en este dispositivo.
   Se carga en <head> para pintar con el color desde el primer momento. */
(function () {
    "use strict";
    const COLORS = {
        celeste: "110,225,245",
        verde: "94,230,160",
        morado: "183,155,255",
        promo: "255,210,63"       // promoción 2027: amarillo sobre fondo azul
    };
    const KEY = "jx.color";

    function read() {
        try { return localStorage.getItem(KEY); } catch (e) { return null; }
    }

    function apply(name) {
        const color = Object.prototype.hasOwnProperty.call(COLORS, name) ? name : "celeste";
        document.documentElement.dataset.accent = color;
        window.JXAccent = COLORS[color];   // la esfera (ui.js) lo lee en cada cuadro
        return color;
    }

    const current = apply(read());

    document.addEventListener("DOMContentLoaded", function () {
        const select = document.getElementById("accentColor");
        if (!select) return;
        select.value = current;
        select.addEventListener("change", function () {
            const color = apply(select.value);
            try { localStorage.setItem(KEY, color); } catch (e) { /* opcional */ }
        });
    });
})();
