/* =====================================================
   JARVIS — páginas web creadas por la IA
   - Vista previa completa (JavaScript, fuentes, librerías) en
     /sandbox.html, aislada de la sesión.
   - Imágenes de IA: la página trae <img src="ai:descripción"> o
     url('ai:...'); aquí se generan (Cloudflare desde el servidor, o
     Pollinations como respaldo) y se ponen dentro de la página.
===================================================== */

(function () {

    "use strict";

    const AI_RE = /(\bsrc\s*=\s*["']|\burl\(\s*["']?)ai:([^"'()<>]{3,500})/gi;
    const MAX_SERVER = 6;

    const decode = t => String(t)
        .replace(/&amp;/g, "&").replace(/&quot;/g, "\"").replace(/&#39;/g, "'")
        .replace(/&lt;/g, "<").replace(/&gt;/g, ">").trim();

    function prompts(html) {
        const out = [];
        String(html || "").replace(AI_RE, function (m, pre, p) {
            const key = decode(p);
            if (!out.includes(key)) out.push(key);
            return m;
        });
        return out;
    }

    function hash(text) {
        let h = 2166136261;
        for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
        return h >>> 0;
    }

    // Degradado mientras se crea la imagen (y si falla).
    function placeholder(prompt, loading) {
        const h = hash(prompt) % 360;
        const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 800" preserveAspectRatio="xMidYMid slice">' +
            '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">' +
            '<stop offset="0" stop-color="hsl(' + h + ',45%,72%)"/>' +
            '<stop offset="1" stop-color="hsl(' + ((h + 50) % 360) + ',50%,42%)"/></linearGradient>' +
            '<linearGradient id="s" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/>' +
            '<stop offset=".5" stop-color="#fff" stop-opacity=".28"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>' +
            '<rect width="1200" height="800" fill="url(#g)"/>' +
            (loading ? '<rect width="600" height="800" fill="url(#s)"><animate attributeName="x" from="-600" to="1200" dur="1.6s" repeatCount="indefinite"/></rect>' : "") +
            '</svg>';
        return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
    }

    function pollinations(prompt) {
        return "https://image.pollinations.ai/prompt/" +
            encodeURIComponent(prompt + ", professional photography, high quality") +
            "?width=1280&height=853&nologo=true&seed=" + (hash(prompt) % 100000);
    }

    // ---------- Caché (memoria + IndexedDB) ----------

    const memory = new Map();
    let dbPromise = null;

    function db() {
        if (dbPromise) return dbPromise;
        dbPromise = new Promise(function (resolve) {
            try {
                const req = indexedDB.open("jarvis-page-images", 1);
                req.onupgradeneeded = () => req.result.createObjectStore("img");
                req.onsuccess = () => resolve(req.result);
                req.onerror = () => resolve(null);
            } catch (e) { resolve(null); }
        });
        return dbPromise;
    }

    async function cacheGet(key) {
        if (memory.has(key)) return memory.get(key);
        const d = await db();
        if (!d) return null;
        return new Promise(function (resolve) {
            try {
                const r = d.transaction("img").objectStore("img").get(key);
                r.onsuccess = () => { if (r.result) memory.set(key, r.result); resolve(r.result || null); };
                r.onerror = () => resolve(null);
            } catch (e) { resolve(null); }
        });
    }

    async function cacheSet(key, value) {
        memory.set(key, value);
        const d = await db();
        if (!d) return;
        try { d.transaction("img", "readwrite").objectStore("img").put(value, key); } catch (e) { /* sin espacio */ }
    }

    // ---------- Generación ----------

    const inflight = new Map();
    let serverOff = false;

    async function generate(list) {
        const result = {};
        const todo = [];

        for (const p of list) {
            const hit = await cacheGet(p);
            if (hit) result[p] = hit;
            else if (inflight.has(p)) result[p] = await inflight.get(p);
            else todo.push(p);
        }

        if (!todo.length) return result;

        const forServer = serverOff ? [] : todo.slice(0, MAX_SERVER);
        let resolveAll;
        const job = new Promise(r => (resolveAll = r));
        todo.forEach(p => inflight.set(p, job.then(map => map[p])));

        const made = {};
        if (forServer.length) {
            try {
                const res = await fetch("/api/page-images", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ prompts: forServer })
                });
                const data = await res.json().catch(() => ({}));
                if (res.status === 503) serverOff = true;
                if (data.ok && Array.isArray(data.images)) {
                    forServer.forEach((p, i) => { if (data.images[i]) made[p] = data.images[i]; });
                }
            } catch (e) { /* sin conexión: respaldo */ }
        }

        for (const p of todo) {
            const url = made[p] || pollinations(p);
            result[p] = url;
            // Solo se guardan las creadas por el servidor (las otras son enlaces).
            if (made[p]) await cacheSet(p, url);
            else memory.set(p, url);
        }

        resolveAll(result);
        todo.forEach(p => inflight.delete(p));
        return result;
    }

    // Si una imagen no carga, se ve un degradado en vez de un ícono roto.
    function withFallback(html) {
        const script = "<script>document.addEventListener('error',function(e){var t=e.target;" +
            "if(t&&t.tagName==='IMG'&&!t.dataset.jxf){t.dataset.jxf='1';t.src=" +
            JSON.stringify(placeholder("x", false)) + ";}},true);<\/script>";
        if (/<head[^>]*>/i.test(html)) return html.replace(/<head[^>]*>/i, m => m + script);
        return script + html;
    }

    function apply(html, map, loading) {
        return String(html).replace(AI_RE, function (m, pre, p) {
            const key = decode(p);
            return pre + (map[key] || placeholder(key, loading));
        });
    }

    // HTML final (para descargar): con las imágenes ya creadas.
    async function finalize(html) {
        const list = prompts(html);
        if (!list.length) return html;
        const map = await generate(list);
        return withFallback(apply(html, map, false));
    }

    // ---------- Vista previa ----------

    const frames = new Map();   // iframe -> HTML que debe mostrar

    window.addEventListener("message", function (e) {
        if (!e.data || e.data.type !== "jx-sandbox-ready") return;
        for (const [f, html] of frames) {
            if (!f.isConnected && f.contentWindow !== e.source) { frames.delete(f); continue; }
            if (f.contentWindow === e.source) {
                e.source.postMessage({ type: "jx-render", html }, "*");
                return;
            }
        }
    });

    // Cada versión recarga /sandbox.html, que avisa "listo" y recibe la página.
    function load(f, html) {
        frames.set(f, html);
        f.src = "/sandbox.html?v=" + Date.now().toString(36);
    }

    // Devuelve el iframe al instante; las imágenes se ponen cuando estén.
    function frame(html, opts) {
        opts = opts || {};
        const f = document.createElement("iframe");
        f.setAttribute("sandbox", opts.sandbox || "allow-scripts allow-modals allow-forms allow-popups");
        f.setAttribute("allow", "fullscreen");
        if (opts.className) f.className = opts.className;
        if (opts.title) f.title = opts.title;

        const list = prompts(html);
        const ready = list.length && list.every(p => memory.has(p));
        const map = {};
        if (ready) list.forEach(p => (map[p] = memory.get(p)));

        load(f, withFallback(apply(html, map, !ready)));

        if (list.length && !ready && opts.resolve !== false) {
            generate(list).then(function (m) {
                if (f.isConnected) load(f, withFallback(apply(html, m, false)));
            });
        }
        return f;
    }

    window.JXPage = { prompts, frame, finalize, placeholder };

})();
