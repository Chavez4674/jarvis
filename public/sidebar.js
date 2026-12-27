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
        close:  '<path d="M6 6l12 12M18 6L6 18"/>',
        globe:  '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
        help:   '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.4"/><path d="M12 17h.01"/>',
        upgrade:'<circle cx="12" cy="12" r="9"/><path d="M12 16.5v-9M8 11l4-4 4 4"/>',
        apps:   '<rect x="2.5" y="4" width="14" height="10" rx="1.5"/><path d="M6 18h7"/><rect x="15.5" y="9" width="6" height="11" rx="1.5"/>',
        logout: '<path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4"/><path d="M15 16l4-4-4-4M19 12H9"/>',
        chevron:'<path d="M9 6l6 6-6 6"/>',
        back:   '<path d="M15 6l-6 6 6 6"/>',
        check:  '<path d="M5 12.5l4.5 4.5L19 7"/>',
        keys:   '<rect x="2.5" y="6" width="19" height="12" rx="2.5"/><path d="M6.5 10h.01M10 10h.01M14 10h.01M17.5 10h.01M7 14h10"/>',
        shield: '<path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z"/>',
        info:   '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
        image:  '<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="9" cy="10" r="1.6"/><path d="M21 16l-5-5-8 8"/>',
        search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
        download:'<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
        invite: '<circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0 1 14 0M19 8v6M16 11h6"/>',
        comment:'<path d="M21 12a8 8 0 0 1-8 8H4l2-3a8 8 0 1 1 15-5z"/>',
        more:   '<path d="M5 12h.01M12 12h.01M19 12h.01" style="stroke-width:3"/>'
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
        item("memory", "Memoria", function () { showView("memory"); }, null, "memory"),
        item("image", "Imágenes", function () { if (window.JXGallery) window.JXGallery.open(); })
    );
    nav.append(item("plug", "Conectores", function () { showView("connectors"); }, null, "connectors"));
    // Lo que se usa poco va dentro de "Más", para que el menú no se vea lleno.
    const extra = el("div", "sbExtra");
    extra.id = "sbExtra";
    if (typeof window.openPlans === "function" || document.querySelector('script[src="billing.js"]')) {
        extra.append(item("plan", "Mi plan", function () {
            if (typeof window.openPlans === "function") window.openPlans();
        }));
    }
    // Ayuda, comentarios, invitación y apuntes (community.js).
    [["download", "Descargar apuntes (PDF)", "notes"], ["invite", "Tienda de puntos", "invite"],
     ["comment", "Enviar comentario", "feedback"], ["help", "Cómo usar JARVIS", "guide"]].forEach(function (x) {
        extra.append(item(x[0], x[1], function () {
            if (x[2] === "invite" && window.JXReferrals) return window.JXReferrals.open();
            if (window.JXCommunity) window.JXCommunity[x[2]]();
        }));
    });
    const moreBtn = el("button", "sbItem sbMore");
    moreBtn.type = "button";
    moreBtn.setAttribute("aria-controls", "sbExtra");
    const moreIc = el("span", "sbIcon");
    moreIc.appendChild(icon("more"));
    const moreCaret = el("span", "sbCaret");
    moreCaret.appendChild(icon("chevron"));
    moreBtn.append(moreIc, el("span", "sbLabel", "Más"), moreCaret);

    function setMore(open) {
        extra.hidden = !open;
        moreBtn.setAttribute("aria-expanded", String(open));
    }
    let moreSaved = false;
    try { moreSaved = localStorage.getItem("jx.menuMore") === "1"; } catch (e) { /* opcional */ }
    setMore(moreSaved);
    moreBtn.addEventListener("click", function () {
        setMore(extra.hidden);
        try { localStorage.setItem("jx.menuMore", extra.hidden ? "0" : "1"); } catch (e) { /* opcional */ }
    });
    nav.append(item("info", "Acerca de", function () { showAbout(); }));
    nav.append(item("plan", "Calificar JARVIS", function () { showRating(); }, "sbRate"));
    nav.append(moreBtn, extra);
    // Solo visible para administradores (el servidor protege el panel).
    const adminItem = item("shield", "Panel de admin", function () { location.href = "/admin.html"; });
    adminItem.classList.add("hidden");
    nav.append(adminItem);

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

    // Opciones y chats recientes comparten un solo desplazamiento.
    const scroll = el("div", "sbScroll");
    scroll.append(nav, recentsTitle, list);
    side.append(top, newBtn, searchBox, scroll, foot, logos);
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

        closeMenu();
        foot.textContent = "";

        const user = typeof currentUser !== "undefined" ? currentUser : null;
        adminItem.classList.toggle("hidden", !(user && user.role === "admin"));

        if (!user) {
            userPlanId = null;
            const a = el("a", "sbItem sbLogin");
            a.href = "/auth/google";
            const uic = el("span", "sbIcon");
            uic.appendChild(icon("user"));
            a.append(uic, el("span", "sbLabel", "Iniciar sesión con Google"));
            foot.append(item("gear", "Configuración", function () { openSettings(); }), a);
            return;
        }

        const row = el("button", "sbUser" + (user.founder ? " founder" : ""));
        row.type = "button";
        row.setAttribute("aria-label", "Menú de tu cuenta");
        row.setAttribute("aria-haspopup", "menu");
        row.setAttribute("aria-expanded", "false");

        if (user.photo) {
            const img = el("img");
            img.src = user.photo;
            img.alt = "";
            img.referrerPolicy = "no-referrer";
            row.appendChild(img);
        } else {
            row.appendChild(el("span", "sbAvatar", (user.name || "?").charAt(0).toUpperCase()));
        }

        // Nombre · Plan ⌄ (el plan llega de /api/billing/me)
        const info = el("span", "sbUserInfo");
        const planTag = el("span", "sbUserPlan", planLabel(user.role === "admin" ? "admin" : (userPlanId || "free")));
        info.append(
            el("span", "sbUserName", user.name || user.email || ""),
            planTag
        );
        if (user.founder) info.appendChild(el("span", "sbFounder", "🏅 Fundador 2027"));
        const caret = el("span", "sbUserCaret");
        caret.appendChild(icon("chevron"));
        row.append(info, caret);
        loadPlan(planTag);

        row.addEventListener("click", function (e) {
            e.stopPropagation();
            menuOpen() ? closeMenu() : openMenu(row, user);
        });
        foot.appendChild(row);

        if (user.founderPending) {
            const claim = el("button", "sbClaim", "🏅 Reclama tu insignia");
            claim.type = "button";
            claim.addEventListener("click", async function () {
                claim.disabled = true;
                try {
                    const res = await fetch("/api/insignia/enviar", {
                        method: "POST", headers: { "Content-Type": "application/json" }, body: "{}"
                    });
                    const data = await res.json().catch(() => ({}));
                    toast(res.ok ? "Te envié un correo a " + user.email + ". Ábrelo para reclamarla."
                        : data.error || "No pude enviar el correo.");
                } catch (e) {
                    toast("Sin conexión. Intenta de nuevo.");
                }
                claim.disabled = false;
            });
            foot.appendChild(claim);
        }
    }

    // Al volver a la app (después de reclamar en el correo) aparece sola.
    document.addEventListener("visibilitychange", async function () {
        if (document.hidden || typeof currentUser === "undefined" || !currentUser || !currentUser.founderPending) return;
        try {
            const data = await (await fetch("/api/me", { credentials: "same-origin" })).json();
            if (data.user && data.user.founder) {
                Object.assign(currentUser, { founder: true, founderPending: false });
                renderFoot();
                toast("🏅 ¡Ya eres Fundador 2027!");
            }
        } catch (e) { /* se verá al recargar */ }
    });

    // ---------- Plan activo (junto a tu nombre) ----------

    const PLAN_LABELS = { free: "Gratis", pro: "Pro", premium: "Ultra Max", admin: "Admin" };
    let userPlanId = null;

    function planLabel(id) { return PLAN_LABELS[id] || "Gratis"; }

    let planFetchedAt = 0;

    async function loadPlan(tag) {
        // El panel se repinta seguido; el plan se consulta como mucho cada minuto.
        if (userPlanId && Date.now() - planFetchedAt < 60000) return;
        planFetchedAt = Date.now();
        try {
            const res = await fetch("/api/billing/me", { credentials: "same-origin" });
            if (!res.ok) return;
            const data = await res.json();
            if (!data || !data.plan || !data.plan.id) return;
            userPlanId = data.plan.id;
            tag.textContent = planLabel(userPlanId);
            tag.title = data.plan.name || "";
        } catch (e) { /* sin conexión: se queda la etiqueta por defecto */ }
    }

    // ---------- Menú de la cuenta (al tocar tu foto) ----------
    //
    // Correo · Configuración · Idioma › · Ayuda › · Mejorar plan ·
    // Obtén apps y extensiones · Cerrar sesión

    const VOICE_LANGS = [
        ["es-SV", "Español (El Salvador)"],
        ["es-MX", "Español (México)"],
        ["es-ES", "Español (España)"],
        ["es-US", "Español (Estados Unidos)"],
        ["en-US", "English (US)"]
    ];

    function getLang() {
        try { return localStorage.getItem("jx.voiceLang") || "es-SV"; } catch (e) { return "es-SV"; }
    }

    function setLang(code) {
        try { localStorage.setItem("jx.voiceLang", code); } catch (e) { /* opcional */ }
    }

    function toast(text) {
        if (window.JX && JX.toast) JX.toast(text);
    }

    const menu = el("div", "pmMenu");
    menu.setAttribute("role", "menu");
    menu.hidden = true;
    foot.style.position = "relative";
    let menuAnchor = null;

    function menuOpen() { return !menu.hidden; }

    function menuItem(iconName, label, onClick, opts) {
        opts = opts || {};
        const b = el("button", "pmItem" + (opts.cls ? " " + opts.cls : ""));
        b.type = "button";
        b.setAttribute("role", "menuitem");
        const ic = el("span", "pmIcon");
        ic.appendChild(icon(iconName));
        b.append(ic, el("span", "pmLabel", label));
        if (opts.hint) b.appendChild(el("span", "pmHint", opts.hint));
        if (opts.sub) {
            const ch = el("span", "pmChevron");
            ch.appendChild(icon("chevron"));
            b.appendChild(ch);
        }
        b.addEventListener("click", function (e) { e.stopPropagation(); onClick(); });
        return b;
    }

    function sep() { return el("div", "pmSep"); }

    function showMain(user) {
        menu.textContent = "";
        menu.appendChild(el("div", "pmEmail", user.email || user.name || ""));
        menu.append(
            menuItem("gear", "Configuración", function () {
                closeMenu(); closeIfMobile(); openSettings();
            }, { hint: "Ctrl+,", cls: "hasHint" }),
            menuItem("globe", "Idioma", function () { showLang(user); }, { sub: true }),
            menuItem("help", "Ayuda", function () { showHelp(user); }, { sub: true }),
            sep(),
            menuItem("upgrade", (user.role === "admin" || userPlanId === "premium") ? "Mi plan" : "Mejorar plan", function () {
                closeMenu(); closeIfMobile();
                if (typeof window.openPlans === "function") window.openPlans();
            }),
            menuItem("apps", "Obtén apps y extensiones", function () {
                closeMenu(); closeIfMobile(); showAppsDialog();
            }),
            sep(),
            menuItem("logout", "Cerrar sesión", function () {
                closeMenu();
                if (typeof logout === "function") logout();
            })
        );
    }

    function subHeader(title, user) {
        const b = el("button", "pmBack");
        b.type = "button";
        b.appendChild(icon("back"));
        b.appendChild(el("span", null, title));
        b.addEventListener("click", function (e) { e.stopPropagation(); showMain(user); focusFirst(); });
        return b;
    }

    function showLang(user) {
        menu.textContent = "";
        menu.appendChild(subHeader("Idioma de voz", user));
        const current = getLang();
        VOICE_LANGS.forEach(function (l) {
            const b = menuItem(l[0] === current ? "check" : "globe", l[1], function () {
                setLang(l[0]);
                toast("JARVIS te escuchará y hablará en " + l[1] + ".");
                showLang(user);
            }, { cls: l[0] === current ? "on" : "" });
            b.setAttribute("role", "menuitemradio");
            b.setAttribute("aria-checked", String(l[0] === current));
            menu.appendChild(b);
        });
        focusFirst();
    }

    function showHelp(user) {
        menu.textContent = "";
        menu.append(
            subHeader("Ayuda", user),
            menuItem("keys", "Atajos de teclado", function () { closeMenu(); closeIfMobile(); showShortcuts(); }),
            menuItem("shield", "Política de privacidad", function () {
                closeMenu(); window.open("privacidad.html", "_blank", "noopener");
            }),
            menuItem("info", "Acerca de JARVIS", function () {
                closeMenu(); closeIfMobile();
                showAbout();
            })
        );
        focusFirst();
    }

    function focusFirst() {
        const f = menu.querySelector("button");
        if (f) f.focus();
    }

    function openMenu(anchor, user) {
        menuAnchor = anchor;
        showMain(user);
        if (!menu.parentNode) foot.appendChild(menu);
        menu.hidden = false;
        anchor.setAttribute("aria-expanded", "true");
        anchor.classList.add("open");
        focusFirst();
    }

    function closeMenu() {
        if (menu.hidden) return;
        menu.hidden = true;
        if (menuAnchor) {
            menuAnchor.setAttribute("aria-expanded", "false");
            menuAnchor.classList.remove("open");
        }
    }

    document.addEventListener("click", function (e) {
        if (menuOpen() && !menu.contains(e.target)) closeMenu();
    });
    document.addEventListener("keydown", function (e) {
        if (e.key === "Escape" && menuOpen()) {
            e.stopPropagation();
            closeMenu();
            if (menuAnchor) menuAnchor.focus();
        }
        // Ctrl+, (o Cmd+,) abre la configuración.
        if (e.key === "," && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            closeMenu();
            toggleSettings();
        }
    }, true);

    function openSettings() {
        const s = document.getElementById("settings");
        if (!s || !s.classList.contains("show")) toggleSettings();
    }

    // ---------- Ventanitas (atajos, acerca de, apps) ----------

    const dlg = el("div", "pmDialog");
    dlg.hidden = true;
    dlg.setAttribute("role", "dialog");
    dlg.setAttribute("aria-modal", "true");
    const dlgBox = el("div", "pmDialogBox");
    dlg.appendChild(dlgBox);
    dlg.addEventListener("click", function (e) { if (e.target === dlg) dlg.hidden = true; });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") dlg.hidden = true; });
    document.body.appendChild(dlg);

    function showDialog(title, lines, extra) {
        dlgBox.textContent = "";
        const x = el("button", "pmDialogClose");
        x.type = "button";
        x.setAttribute("aria-label", "Cerrar");
        x.appendChild(icon("close"));
        x.addEventListener("click", function () { dlg.hidden = true; });
        dlgBox.append(x, el("h3", "pmDialogTitle", title));
        (lines || []).forEach(function (l) {
            if (Array.isArray(l)) {
                const row = el("div", "pmKeyRow");
                row.append(el("span", null, l[1]), el("kbd", null, l[0]));
                dlgBox.appendChild(row);
            } else {
                dlgBox.appendChild(el("p", "pmDialogText", l));
            }
        });
        if (extra) dlgBox.appendChild(extra);
        dlg.hidden = false;
        x.focus();
    }

    // Acerca de: la app, la IA y el creador. Todo con textContent; el texto del
    // creador viene del servidor (CREATOR_INFO) y el nombre del modelo de los ajustes.
    function showAbout() {
        const box = el("div", "aboutBox");

        function section(title) {
            const s = el("section", "aboutSec");
            s.appendChild(el("h4", "aboutH", title));
            box.appendChild(s);
            return s;
        }

        // La app
        const head = el("div", "aboutHead");
        const appIcon = el("img", "aboutIcon");
        appIcon.src = "icon-192.png";
        appIcon.alt = "";
        const headText = el("div");
        headText.append(el("strong", "aboutName", "JARVIS"));
        const ver = el("small", "aboutVer", "Versión 4.2");
        headText.appendChild(ver);
        head.append(appIcon, headText);
        box.appendChild(head);

        const app = section("La app");
        app.append(
            el("p", "pmDialogText", "Asistente virtual con voz e inteligencia artificial. Habla con él diciendo \"Hola JARVIS\" o escribe tus órdenes."),
            el("p", "pmDialogText", "Funciona en el navegador, se puede instalar como app y también tiene versión para Android.")
        );

        // La IA
        const ai = section("La inteligencia artificial");
        const list = el("ul", "aboutList");
        [
            "Conversa por voz y por texto, con respuestas en tiempo real.",
            "Lee fotos, PDF, Word, Excel, PowerPoint y archivos .zip.",
            "Crea imágenes y páginas web completas.",
            "Busca en internet y consulta datos actuales cuando hace falta."
        ].forEach(t => list.appendChild(el("li", null, t)));
        ai.appendChild(list);
        let model = "";
        try { model = (typeof settings !== "undefined" && settings && settings.model) || ""; } catch (e) { /* sin ajustes */ }
        if (model) ai.appendChild(el("p", "aboutModel", "Modelo activo: " + model));
        ai.appendChild(el("p", "aboutNote", "Puede equivocarse: revisa los datos importantes."));

        if (typeof currentUser !== "undefined" && currentUser && currentUser.founder) {
            box.appendChild(el("p", "aboutModel", "🏅 Eres Fundador 2027: te uniste en el primer mes."));
        }

        // El creador
        const maker = section("El creador");
        const logos = el("div", "aboutLogos");
        ["logo-inu.png", "logo-2027.png"].forEach(function (src) {
            const img = el("img", "aboutLogo");
            img.src = src;
            img.alt = "Logo";
            logos.appendChild(img);
        });
        maker.appendChild(logos);
        let who = "";
        try { who = (typeof creatorInfo === "string" && creatorInfo) || ""; } catch (e) { /* sin dato */ }
        if (who) maker.appendChild(el("p", "pmDialogText", who));

        // Fundador y empresa: los escribe el admin en su panel.
        const facts = el("ul", "aboutList");
        const extraInfo = el("p", "pmDialogText");
        maker.append(facts, extraInfo);

        const privacy = el("a", "aboutLink", "Política de privacidad");
        privacy.href = "privacidad.html";
        privacy.target = "_blank";
        privacy.rel = "noopener";
        box.appendChild(privacy);

        showDialog("Acerca de JARVIS", [], box);

        // La versión real sale del servidor (package.json).
        fetch("/api/status").then(r => r.json()).then(function (d) {
            if (d && typeof d.version === "string" && d.version) ver.textContent = "Versión " + d.version;
            const a = (d && d.about) || {};
            [["Fundador", a.founder], ["Empresa creadora", a.company], ["Lanzamiento", "01/01/2027"]]
                .forEach(x => { if (x[1]) facts.appendChild(el("li", null, x[0] + ": " + x[1])); });
            extraInfo.textContent = a.details || "";
        }).catch(function () { /* se queda "4.2" */ });
    }

    // Calificación global con estrellas (promedio de todos los usuarios).
    function showRating() {
        const box = el("div", "rateBox");
        const score = el("div", "rateScore", "…");
        const total = el("p", "pmDialogText");
        const stars = el("div", "rateStars");
        stars.setAttribute("role", "group");
        stars.setAttribute("aria-label", "Tu calificación");
        const note = el("p", "pmDialogText");
        const user = typeof currentUser !== "undefined" ? currentUser : null;

        const buttons = [1, 2, 3, 4, 5].map(function (n) {
            const b = el("button", "rateStar", "★");
            b.type = "button";
            b.disabled = !user;
            b.setAttribute("aria-label", n + (n === 1 ? " estrella" : " estrellas"));
            b.addEventListener("click", async function () {
                try {
                    const res = await fetch("/api/rating", {
                        method: "POST", headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ stars: n })
                    });
                    const data = await res.json();
                    if (!res.ok) { note.textContent = data.error || "No se pudo guardar."; return; }
                    paint(data);
                    note.textContent = "¡Gracias! Puedes cambiarla cuando quieras.";
                } catch (e) {
                    note.textContent = "Sin conexión. Intenta de nuevo.";
                }
            });
            stars.appendChild(b);
            return b;
        });

        function paint(data) {
            paintRateLabel(data);
            score.textContent = data.count ? "★ " + data.average.toFixed(1) + " de 5" : "Sin calificaciones";
            total.textContent = data.count
                ? "Puntuación global · " + data.count + (data.count === 1 ? " voto" : " votos")
                : "Sé la primera persona en calificar.";
            buttons.forEach(function (b, i) {
                b.classList.toggle("on", i < data.mine);
                b.setAttribute("aria-pressed", String(i + 1 === data.mine));
            });
        }

        note.textContent = user ? "Toca las estrellas para dar tu voto." : "Inicia sesión para votar.";
        box.append(score, total, stars, note);
        showDialog("Calificar JARVIS", [], box);

        fetch("/api/rating").then(r => r.json()).then(paint)
            .catch(function () { score.textContent = "No disponible"; });
    }

    function showShortcuts() {
        showDialog("Atajos de teclado", [
            ["Ctrl + ,", "Abrir configuración"],
            ["Enter", "Enviar mensaje"],
            ["Shift + Enter", "Nueva línea"],
            ["Esc", "Cerrar menús y ventanas"]
        ]);
    }

    // Instalar como app (PWA). Chrome/Edge/Android avisan con beforeinstallprompt.
    let installPrompt = null;
    window.addEventListener("beforeinstallprompt", function (e) { e.preventDefault(); installPrompt = e; });
    window.addEventListener("appinstalled", function () { installPrompt = null; toast("JARVIS quedó instalado."); });

    function isInstalled() {
        return (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) ||
            window.navigator.standalone === true;
    }

    function showAppsDialog() {
        if (isInstalled()) {
            showDialog("Obtén apps y extensiones", ["Ya estás usando la app de JARVIS en este dispositivo. ✅"]);
            return;
        }
        const ua = navigator.userAgent || "";
        const ios = /iPhone|iPad|iPod/i.test(ua);
        const android = /Android/i.test(ua);

        const lines = ["Instala JARVIS como app: abre más rápido, en pantalla completa y con notificaciones."];
        let extra = null;

        if (installPrompt) {
            extra = el("button", "pmDialogBtn", "Instalar JARVIS");
            extra.type = "button";
            extra.addEventListener("click", async function () {
                const p = installPrompt;
                installPrompt = null;
                dlg.hidden = true;
                try { await p.prompt(); } catch (e) { /* el usuario lo cerró */ }
            });
        } else if (ios) {
            lines.push("En iPhone/iPad (Safari): toca Compartir ⬆️ y luego «Agregar a inicio».");
        } else if (android) {
            lines.push("En Android (Chrome): toca el menú ⋮ y luego «Instalar app» o «Agregar a la pantalla principal».");
        } else {
            lines.push("En la computadora (Chrome o Edge): haz clic en el ícono de instalar ⊕ de la barra de direcciones, o en el menú ⋮ → «Instalar JARVIS».");
        }
        showDialog("Obtén apps y extensiones", lines, extra);
    }

    // La puntuación global se ve también en el menú.
    function paintRateLabel(data) {
        const label = nav.querySelector("#sbRate .sbLabel");
        if (label) label.textContent = "Calificar JARVIS" + (data.count ? "  ★ " + data.average.toFixed(1) : "");
    }

    async function refresh() {
        renderFoot();
        fetch("/api/rating").then(r => r.json()).then(paintRateLabel).catch(function () {});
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
