/* =====================================================
   Temporada navideña: del 1 de diciembre al 6 de enero.
   Se carga en <head> para que la clase "xmas" de <html> ya
   esté puesta antes de pintar (sin parpadeo).

   Para probarla fuera de temporada: ?navidad=1
   (y ?navidad=0 para apagarla). La prueba se recuerda
   mientras dure la pestaña.
===================================================== */
(function () {
    const now = new Date();
    const season = now.getMonth() === 11 || (now.getMonth() === 0 && now.getDate() <= 6);

    let flag = new URLSearchParams(location.search).get("navidad");
    try {
        if (flag === "0" || flag === "1") sessionStorage.setItem("jx_navidad", flag);
        else flag = sessionStorage.getItem("jx_navidad");
    } catch (e) { /* sin almacenamiento: solo cuenta la fecha */ }

    const on = flag === "1" || (flag !== "0" && season);
    document.documentElement.classList.toggle("xmas", on);

    if (on) {
        const meta = document.querySelector('meta[name="theme-color"]');
        if (meta) meta.setAttribute("content", "#08140f");
    }
})();
