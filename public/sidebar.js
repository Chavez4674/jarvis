/* =====================================================
   MENÚ LATERAL (estilo ChatGPT)
   - Móvil: panel que se desliza desde la izquierda (☰).
   - Escritorio ancho: panel fijo a la izquierda.
   Todo se pinta con textContent (sin innerHTML con datos).
===================================================== */

(function () {

    const DESKTOP = window.matchMedia("(min-width: 900px)");

    function el(tag, cls, text) {
        const n = document.createElement(tag);
        if (cls) n.className = cls;
        if (text !== undefined) n.textContent = text;
        return n;
    }

    function item(icon, label, onClick, id) {
        const b = el("button", "sbItem");
        b.type = "button";
        if (id) b.id = id;
        b.append(el("span", "sbIcon", icon), el("span", "sbLabel", label));
        b.addEventListener("click", function () { onClick(); closeIfMobile(); });
        return b;
    }

    // ---------- Estructura ----------

    const backdrop = el("div", "sbBackdrop");
    const side = el("aside", "sidebar");
    side.id = "sidebar";
    side.setAttribute("aria-label", "Menú");

    const top = el("div", "sbTop");
    const brand = el("div", "sbBrand", "JARVIS");
    const logos = el("div", "sbLogos");
    ["logo-inu.png", "logo-2027.png"].forEach(function (src, i) {
        const img = el("img", "jxLogo l" + (i + 1));
        img.src = src;
        img.alt = "";
        img.setAttribute("aria-hidden", "true");
        logos.appendChild(img);
    });
    const brandBox = el("div");
    brandBox.append(brand, logos);
    top.appendChild(brandBox);
    const closeBtn = el("button", "sbClose", "✕");
    closeBtn.type = "button";
    closeBtn.setAttribute("aria-label", "Cerrar menú");
    top.appendChild(closeBtn);

    const newBtn = item("✎", "Nuevo chat", function () { newChat(); });
    newBtn.classList.add("sbNew");

    const search = el("input", "sbSearch");
    search.type = "search";
    search.placeholder = "Buscar chats";
    search.setAttribute("aria-label", "Buscar chats");
    search.autocomplete = "off";

    const nav = el("div", "sbNav");
    nav.append(
        item("◉", "Inicio", function () { showView("home"); }),
        item("☰", "Hoy", function () { showView("today"); }),
        item("◈", "Memoria", function () { showView("memory"); })
    );
    if (typeof window.openPlans === "function" || document.querySelector('script[src="billing.js"]')) {
        nav.append(item("⭐", "Mi plan", function () {
            if (typeof window.openPlans === "function") window.openPlans();
        }));
    }

    const recentsTitle = el("div", "sbSection", "Recientes");
    const list = el("div", "sbList");

    const foot = el("div", "sbFoot");

    side.append(top, newBtn, search, nav, recentsTitle, list, foot);
    document.body.append(backdrop, side);

    // ---------- Abrir / cerrar ----------

    const menuBtn = document.getElementById("menuBtn");

    function isOpen() { return document.body.classList.contains("sbOpen"); }

    function open() {
        document.body.classList.add("sbOpen");
        if (menuBtn) menuBtn.setAttribute("aria-expanded", "true");
        refresh();
    }

    function close() {
        document.body.classList.remove("sbOpen");
        if (menuBtn) menuBtn.setAttribute("aria-expanded", "false");
    }

    function closeIfMobile() { if (!DESKTOP.matches) close(); }

    if (menuBtn) menuBtn.addEventListener("click", function () { isOpen() ? close() : open(); });
    closeBtn.addEventListener("click", close);
    backdrop.addEventListener("click", close);
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") close(); });
    DESKTOP.addEventListener("change", function () { close(); refresh(); });

    // Deslizar hacia la izquierda sobre el panel lo cierra.
    let startX = null;
    side.addEventListener("touchstart", function (e) { startX = e.touches[0].clientX; }, { passive: true });
    side.addEventListener("touchend", function (e) {
        if (startX !== null && startX - e.changedTouches[0].clientX > 70) close();
        startX = null;
    }, { passive: true });

    // ---------- Lista de chats ----------

    // extras.js expone JX.chats; si aún no cargó, se usa una versión vacía.
    function api() {
        return (window.JX && JX.chats) || {
            list: async () => [], remove: async () => {}, open: async () => {},
            getCurrentId: () => null, clearCurrentId: () => {}
        };
    }

    let chats = [];
    let armed = null;

    function renderList() {

        list.textContent = "";

        const q = search.value.trim().toLowerCase();
        const shown = chats.filter(c => !q || String(c.title).toLowerCase().includes(q));

        if (!shown.length) {
            list.appendChild(el("div", "sbEmpty",
                chats.length ? "Sin resultados." : "Todavía no tienes chats guardados."));
            return;
        }

        shown.forEach(function (chat) {

            const row = el("div", "sbChat" + (chat.id === api().getCurrentId() ? " active" : ""));

            const open = el("button", "sbChatOpen", chat.title);
            open.type = "button";
            open.title = chat.title;
            open.addEventListener("click", async function () {
                await api().open(chat.id);
                renderList();
                closeIfMobile();
            });

            const del = el("button", "sbChatDel", "✕");
            del.type = "button";
            del.setAttribute("aria-label", "Borrar chat");
            del.addEventListener("click", async function () {
                if (armed !== chat.id) {
                    armed = chat.id;
                    del.textContent = "¿Borrar?";
                    del.classList.add("armed");
                    setTimeout(function () {
                        if (armed === chat.id) { armed = null; del.textContent = "✕"; del.classList.remove("armed"); }
                    }, 3000);
                    return;
                }
                armed = null;
                try {
                    await api().remove(chat.id);
                    if (chat.id === api().getCurrentId()) api().clearCurrentId();
                } catch (e) {
                    if (window.JX && JX.toast) JX.toast("No pude borrarlo.");
                }
                refresh();
            });

            row.append(open, del);
            list.appendChild(row);
        });
    }

    search.addEventListener("input", renderList);

    // ---------- Usuario (parte de abajo) ----------

    function renderFoot() {

        foot.textContent = "";

        const user = typeof currentUser !== "undefined" ? currentUser : null;

        if (!user) {
            const a = el("a", "sbItem sbLogin");
            a.href = "/auth/google";
            a.append(el("span", "sbIcon", "👤"), el("span", "sbLabel", "Iniciar sesión con Google"));
            foot.appendChild(a);
            return;
        }

        const row = el("button", "sbUser");
        row.type = "button";
        row.setAttribute("aria-label", "Cuenta y ajustes");

        if (user.photo) {
            const img = el("img");
            img.src = user.photo;
            img.alt = "";
            img.referrerPolicy = "no-referrer";
            row.appendChild(img);
        } else {
            row.appendChild(el("span", "sbAvatar", (user.name || "?").charAt(0).toUpperCase()));
        }

        const info = el("span", "sbUserInfo");
        info.append(
            el("span", "sbUserName", user.name || user.email || ""),
            el("span", "sbUserRole", user.role === "admin" ? "ADMIN" : "Cuenta")
        );
        row.appendChild(info);
        row.appendChild(el("span", "sbGear", "⚙"));

        row.addEventListener("click", function () { closeIfMobile(); toggleSettings(); });
        foot.appendChild(row);
    }

    async function refresh() {
        renderFoot();
        try {
            chats = await api().list();
        } catch (e) {
            chats = [];
        }
        renderList();
    }

    // Se actualiza al terminar un intercambio (el guardado tarda un instante).
    if (typeof JX !== "undefined" && JX.onExchange) {
        const orig = JX.onExchange;
        JX.onExchange = function () {
            orig.apply(this, arguments);
            setTimeout(refresh, 2500);
        };
    }

    // Al saber quién es el usuario (login), se actualiza el panel.
    if (typeof JX !== "undefined") {
        const origAuth = JX.onAuth;
        JX.onAuth = function () {
            if (origAuth) origAuth.apply(this, arguments);
            refresh();
        };
    }

    // Tras iniciar sesión / cargar la app.
    [800, 2500, 6000].forEach(t => setTimeout(refresh, t));
    document.addEventListener("visibilitychange", function () {
        if (document.visibilityState === "visible") refresh();
    });

    window.JXSidebar = { open, close, refresh };
})();
