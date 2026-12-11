/* =====================================================
   GALERÍA DE IMÁGENES
   Guarda las imágenes que crea JARVIS en este navegador
   (IndexedDB, hasta 60 por cuenta) para verlas, descargarlas,
   crear variaciones o borrarlas. Todo se pinta con
   textContent (sin innerHTML con datos).
===================================================== */

(function () {

    const DB_NAME = "jarvis-galeria";
    const STORE = "imagenes";
    const MAX_PER_USER = 60;

    let dbPromise = null;

    function openDb() {
        if (dbPromise) return dbPromise;
        dbPromise = new Promise(function (resolve, reject) {
            if (!window.indexedDB) return reject(new Error("Este navegador no puede guardar imágenes."));
            const req = indexedDB.open(DB_NAME, 1);
            req.onupgradeneeded = function () {
                const store = req.result.createObjectStore(STORE, { keyPath: "id" });
                store.createIndex("owner", "owner");
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
        });
        dbPromise.catch(() => { dbPromise = null; });
        return dbPromise;
    }

    function tx(mode, work) {
        return openDb().then(db => new Promise(function (resolve, reject) {
            const t = db.transaction(STORE, mode);
            const request = work(t.objectStore(STORE));
            t.oncomplete = () => resolve(request ? request.result : undefined);
            t.onerror = t.onabort = () => reject(t.error);
        }));
    }

    // Cada cuenta ve solo sus imágenes (si no hay sesión, "local").
    function owner() {
        try {
            return (currentUser && (currentUser.email || currentUser.id || currentUser.name)) || "local";
        } catch (e) {
            return "local";
        }
    }

    function list() {
        const me = owner();
        return tx("readonly", store => store.getAll()).then(rows =>
            (rows || []).filter(r => r.owner === me).sort((a, b) => b.ts - a.ts));
    }

    function add(item) {
        if (!item || !item.url) return Promise.resolve();
        const record = {
            id: Date.now() + "-" + Math.random().toString(36).slice(2, 8),
            owner: owner(),
            prompt: String(item.prompt || "").slice(0, 1000),
            url: item.url,
            ts: Date.now()
        };
        return tx("readwrite", store => store.put(record))
            .then(list)
            .then(rows => Promise.all(rows.slice(MAX_PER_USER).map(r => remove(r.id))))
            .catch(function (e) { console.warn("Galería:", e && e.message); });
    }

    function remove(id) {
        return tx("readwrite", store => store.delete(id));
    }

    function clearAll() {
        return list().then(rows => Promise.all(rows.map(r => remove(r.id))));
    }

    // ---------- Pantalla ----------

    function el(tag, cls, text) {
        const n = document.createElement(tag);
        if (cls) n.className = cls;
        if (text !== undefined) n.textContent = text;
        return n;
    }

    function button(label, onClick, cls) {
        const b = el("button", cls || "fileBtn", label);
        b.type = "button";
        b.addEventListener("click", onClick);
        return b;
    }

    let overlay = null;

    function close() {
        if (overlay) overlay.remove();
        overlay = null;
        document.removeEventListener("keydown", onKey);
    }

    function onKey(e) {
        if (e.key === "Escape") close();
    }

    function open() {
        if (overlay) return;

        overlay = el("div", "galBox");
        overlay.setAttribute("role", "dialog");
        overlay.setAttribute("aria-modal", "true");
        overlay.setAttribute("aria-label", "Mis imágenes");

        const head = el("div", "galHead");
        const title = el("h3", "", "Mis imágenes");
        const clearBtn = button("Borrar todo", function () {
            if (!window.confirm("¿Borrar todas las imágenes de la galería? No se puede deshacer.")) return;
            clearAll().then(showGrid);
        });
        head.append(title, clearBtn, button("Cerrar", close));

        const body = el("div", "galBody");
        overlay.append(head, body);
        document.body.appendChild(overlay);
        document.addEventListener("keydown", onKey);

        function showGrid() {
            body.textContent = "";
            clearBtn.style.display = "";
            list().then(function (rows) {
                title.textContent = "Mis imágenes" + (rows.length ? " (" + rows.length + ")" : "");
                if (!rows.length) {
                    clearBtn.style.display = "none";
                    body.append(el("div", "galEmpty",
                        "Aún no has creado imágenes. Dile a JARVIS: «crea una imagen de un gato astronauta»."));
                    return;
                }
                const grid = el("div", "galGrid");
                rows.forEach(function (row) {
                    const thumb = el("button", "galThumb");
                    thumb.type = "button";
                    thumb.setAttribute("aria-label", "Abrir imagen: " + row.prompt.slice(0, 80));
                    const img = el("img");
                    img.loading = "lazy";
                    img.alt = "";
                    img.src = row.url;
                    thumb.append(img);
                    thumb.addEventListener("click", () => showOne(row));
                    grid.append(thumb);
                });
                body.append(grid, el("p", "muted galNote",
                    "Se guardan en este dispositivo (hasta " + MAX_PER_USER + "). Si limpias los datos del navegador, se pierden."));
            }).catch(function (e) {
                body.textContent = "";
                body.append(el("div", "galEmpty", e.message || "No pude abrir la galería."));
            });
        }

        function showOne(row) {
            title.textContent = "Imagen";
            clearBtn.style.display = "none";
            body.textContent = "";

            const view = el("div", "galView");
            const slot = el("div", "genSlot");
            if (window.JXImg) JXImg.show(slot, row.prompt, row.url, { noScroll: true });
            view.append(slot, el("div", "galPrompt", row.prompt));

            const actions = el("div", "fileRow");
            actions.append(
                button("← Volver", showGrid),
                button("🗑 Eliminar", function () {
                    remove(row.id).then(showGrid);
                })
            );
            body.append(actions, view);
        }

        showGrid();
    }

    window.JXGallery = { open, add, list, remove };

})();
