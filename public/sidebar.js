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

    const ICONS = {
        edit:   '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
        home:   '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
        today:  '<rect x="3" y="4.5" width="18" height="16" rx="2.5"/><path d="M3 9.5h18M8 3v3M16 3v3"/>',
        memory: '<path d="M9.5 3a3.5 3.5 0 0 0-3.4 4.3A3.6 3.6 0 0 0 4 10.6a3.4 3.4 0 0 0 1.3 2.7A3.6 3.6 0 0 0 7 19.5a3 3 0 0 0 5-1.7V5.2A2.4 2.4 0 0 0 9.5 3z"/><path d="M14.5 3a3.5 3.5 0 0 1 3.4 4.3 3.6 3.6 0 0 1 2.1 3.3 3.4 3.4 0 0 1-1.3 2.7 3.6 3.6 0 0 1-1.7 6.2 3 3 0 0 1-5-1.7"/>',
        plan:   '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
        user:   '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
        gear:   '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3h0a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5h0a1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8v0a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
        plug:   '<path d="M9 2v6M15 2v6"/><path d="M6 8h12v4a6 6 0 0 1-12 0z"/><path d="M12 18v4"/>',
        chev:   '<path d="M6 9l6 6 6-6"/>',
        close:  '<path d="M6 6l12 12M18 6L6 18"/>',
        search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>'
    };

    function icon(name, cls) {
        const NS = "http://www.w3.org/2000/svg";
        const svg = document.createElementNS(NS, "svg");
        svg.setAttribute("viewBox", "0 0 24 24");
        svg.setAttribute("aria-hidden", "true");
        svg.setAttribute("class", "ic" + (cls ? " " + cls : ""));
        svg.innerHTML = ICONS[name] || "";   // constantes de arriba, sin datos de usuario
        return svg;
    }

    function item(iconName, label, onClick, id, view) {
        const b = el("button", "sbItem");
        b.type = "button";
        if (id) b.id = id;
        if (view) b.dataset.view = view;
        const ic = el("span", "sbIcon");
        ic.appendChild(icon(iconName));
        b.append(ic, el("span", "sbLabel", label));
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
    top.appendChild(brand);
    const closeBtn = el("button", "sbClose");
    closeBtn.appendChild(icon("close"));
    closeBtn.type = "button";
    closeBtn.setAttribute("aria-label", "Cerrar menú");
    top.appendChild(closeBtn);

    const newBtn = item("edit", "Nuevo chat", function () { newChat(); });
    newBtn.classList.add("sbNew");

    const search = el("input", "sbSearch");
    search.type = "search";
    search.placeholder = "Buscar chats";
    search.setAttribute("aria-label", "Buscar chats");
    search.autocomplete = "off";
    const searchBox = el("div", "sbSearchBox");
    searchBox.append(icon("search", "sbSearchIc"), search);

    const nav = el("div", "sbNav");
    nav.append(
        item("home", "Inicio", function () { showView("home"); }, null, "home"),
        item("today", "Hoy", function () { showView("today"); }, null, "today"),
        item("memory", "Memoria", function () { showView("memory"); }, null, "memory")
    );
    if (typeof window.openPlans === "function" || document.querySelector('script[src="billing.js"]')) {
        nav.append(item("plan", "Mi plan", function () {
            if (typeof window.openPlans === "function") window.openPlans();
        }));
    }


    // ---------- Conectores (se despliega al tocar) ----------

    const connWrap = el("div", "sbConn");
    const connBtn = el("button", "sbItem sbConnBtn");
    connBtn.type = "button";
    connBtn.setAttribute("aria-expanded", "false");
    connBtn.setAttribute("aria-controls", "sbConnList");
    const connIc = el("span", "sbIcon");
    connIc.appendChild(icon("plug"));
    const connChev = el("span", "sbChev");
    connChev.appendChild(icon("chev"));
    connBtn.append(connIc, el("span", "sbLabel", "Conectores"), connChev);

    const connList = el("div", "sbConnList");
    connList.id = "sbConnList";
    connList.hidden = true;
    connWrap.append(connBtn, connList);
    nav.appendChild(connWrap);

    let connOpen = false;

    function connRow(id, name, badge, onClick, soon) {
        const row = el("button", "sbConnItem" + (soon ? " soon" : ""));
        row.type = "button";
        const cat = window.JX && JX.connectorsCatalog;
        if (cat && cat.icon) {
            const img = cat.icon(id);
            img.width = 20;
            img.height = 20;
            row.appendChild(img);
        }
        row.appendChild(el("span", "sbConnName", name));
        if (badge) row.appendChild(el("span", "sbConnBadge", badge));
        if (soon) {
            row.setAttribute("aria-disabled", "true");
        } else {
            row.addEventListener("click", onClick);
        }
        return row;
    }

    async function renderConnectors() {

        connList.textContent = "";

        const cat = window.JX && JX.connectorsCatalog;
        const user = typeof currentUser !== "undefined" ? currentUser : null;
        let providers = [];

        if (user) {
            try {
                const res = await fetch("/api/connectors");
                const data = await res.json().catch(function () { return {}; });
                if (res.ok && data.available && Array.isArray(data.providers)) providers = data.providers;
            } catch (e) { /* sin red: solo se muestran los próximamente */ }
        }

        function goSettings() {
            closeIfMobile();
            if (typeof toggleSettings === "function") toggleSettings();
            setTimeout(function () {
                const target = document.getElementById("connectorsSettings");
                if (target && target.scrollIntoView) target.scrollIntoView({ behavior: "smooth", block: "start" });
            }, 350);
        }

        providers.forEach(function (p) {
            const badge = p.connected ? (p.enabled ? "Activo" : "En pausa") : "Conectar";
            connList.appendChild(connRow(p.id, p.name, badge, goSettings, false));
        });

        if (!user && !providers.length) {
            connList.appendChild(el("div", "sbEmpty", "Inicia sesión para conectar servicios."));
        }

        connList.appendChild(el("div", "sbConnTitle", "Próximamente"));

        ((cat && cat.SOON) || []).forEach(function (p) {
            connList.appendChild(connRow(p.id, p.name, "Próximamente", null, true));
        });
    }

    connBtn.addEventListener("click", function () {
        connOpen = !connOpen;
        connList.hidden = !connOpen;
        connBtn.setAttribute("aria-expanded", String(connOpen));
        connWrap.classList.toggle("open", connOpen);
        if (connOpen) renderConnectors();
    });

    const recentsTitle = el("div", "sbSection", "Recientes");
    const list = el("div", "sbList");

    const foot = el("div", "sbFoot");

    const logos = el("div", "sbLogos");
    ["logo-inu.png", "logo-2027.png"].forEach(function (src) {
        const img = el("img", "sbLogoImg");
        img.src = src;
        img.alt = "";
        img.setAttribute("aria-hidden", "true");
        img.loading = "lazy";
        logos.appendChild(img);
    });

    side.append(top, newBtn, searchBox, nav, recentsTitle, list, foot, logos);
    document.body.append(backdrop, side);

    // ---------- Abrir / cerrar ----------

    const menuBtn = document.getElementById("menuBtn");

    function isOpen() { return document.body.classList.contains("sbOpen"); }

    function markActive(name) {
        if (!name) {
            const v = document.querySelector(".view.active");
            name = v ? v.id.replace("view-", "") : "home";
        }
        nav.querySelectorAll(".sbItem[data-view]").forEach(function (b) {
            b.classList.toggle("active", b.dataset.view === name);
        });
    }

    const origShowView = window.showView;
    if (typeof origShowView === "function") {
        window.showView = function (name) {
            origShowView.apply(this, arguments);
            markActive(name);
        };
    }

    function open() {
        document.body.classList.add("sbOpen");
        markActive();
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

            const del = el("button", "sbChatDel");
            del.appendChild(icon("close"));
            del.type = "button";
            del.setAttribute("aria-label", "Borrar chat");
            del.addEventListener("click", async function () {
                if (armed !== chat.id) {
                    armed = chat.id;
                    del.textContent = "¿Borrar?";
                    del.classList.add("armed");
                    setTimeout(function () {
                        if (armed === chat.id) { armed = null; del.textContent = ""; del.appendChild(icon("close")); del.classList.remove("armed"); }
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
            const uic = el("span", "sbIcon");
            uic.appendChild(icon("user"));
            a.append(uic, el("span", "sbLabel", "Iniciar sesión con Google"));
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
        const gear = el("span", "sbGear");
        gear.appendChild(icon("gear"));
        row.appendChild(gear);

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
