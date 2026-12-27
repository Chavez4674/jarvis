/* Tienda de puntos. Todo se pinta con textContent. */
window.JXReferrals = (function () {
    const KEY = "jarvis_ref";
    function read() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
    function write(v) { try { v ? localStorage.setItem(KEY, v) : localStorage.removeItem(KEY); } catch (e) {} }

    // Quien llega con ?ref=CODIGO lo conserva hasta que su cuenta cuente.
    const fromUrl = (new URLSearchParams(location.search).get("ref") || "").toUpperCase();
    if (/^[A-Z2-9]{8}$/.test(fromUrl)) write(fromUrl);

    function el(tag, cls, text) {
        const n = document.createElement(tag);
        if (cls) n.className = cls;
        if (text !== undefined) n.textContent = text;
        return n;
    }

    async function api(path, body) {
        const res = await fetch(path, body ? {
            method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
        } : undefined);
        return res.json();
    }

    async function claim(code) {
        const data = await api("/api/referrals/claim", { code });
        // Si ya contó o nunca podrá contar, no se vuelve a intentar.
        if (["ok", "invalid", "self", "old", "used"].includes(data.result)) write(null);
        else if (data.result === "pending") write(code);
        return data;
    }

    function retry() {
        const code = read();
        if (code) claim(code).catch(function () {});
    }
    setTimeout(retry, 5000);
    setInterval(retry, 60000);

    // La página de descarga abre los puntos con ?puntos=1.
    if (new URLSearchParams(location.search).has("puntos")) setTimeout(function () { open(); }, 3000);

    let box = null;
    function close() { if (box) box.remove(); box = null; }

    async function open() {
        close();
        box = el("div", "qzOverlay");
        box.setAttribute("role", "dialog");
        box.setAttribute("aria-modal", "true");
        box.setAttribute("aria-label", "Tienda de puntos");
        const card = el("div", "qzCard refCard");
        const x = el("button", "qzClose", "✕");
        x.type = "button";
        x.setAttribute("aria-label", "Cerrar");
        x.addEventListener("click", close);
        const msg = el("p", "muted");
        msg.setAttribute("role", "status");
        card.append(x, el("h3", "", "Tienda de puntos"), msg);
        box.appendChild(card);
        document.body.appendChild(box);

        let s;
        try { s = await api("/api/referrals"); } catch (e) {}
        if (!s || !s.ok) { msg.textContent = (s && s.error) || "Inicia sesión y revisa tu conexión."; return; }

        const button = function (text, fn) {
            const b = el("button", "memBtn", text);
            b.type = "button";
            b.addEventListener("click", fn);
            return b;
        };
        const share = button("Compartir mi enlace", async function () {
            if (navigator.share) {
                try { await navigator.share({ title: "JARVIS", text: "Prueba JARVIS. Mi código: " + s.code, url: s.link }); return; }
                catch (e) { if (e.name === "AbortError") return; }
            }
            try { await navigator.clipboard.writeText(s.link); msg.textContent = "Enlace copiado."; }
            catch (e) { msg.textContent = s.link; }
        });
        const points = el("h4", "", "Tus puntos: " + s.points);
        const shop = el("div");
        s.items.forEach(function (item) {
            const row = el("div", "shopItem");
            const info = el("div");
            info.append(el("strong", "", item.name), el("span", "muted", item.detail));
            const b = button(item.cost + (item.cost === 1 ? " punto" : " puntos"), async function () {
                if (!confirm("¿Canjear " + item.cost + " punto(s) por " + item.name + "?")) return;
                b.disabled = true;
                const r = await api("/api/referrals/redeem", { item: item.id }).catch(function () { return {}; });
                const text = r.ok ? "¡Listo! Canjeaste " + item.name + ". Vuelve a abrir la app para verlo."
                    : r.error || "No se pudo canjear.";
                if (r.ok) await open();
                const status = box && box.querySelector("[role=status]");
                if (status) { status.textContent = text; status.scrollIntoView({ block: "nearest" }); }
                b.disabled = false;
            });
            b.setAttribute("aria-label", item.name + ": " + item.cost + " puntos");
            b.disabled = s.points < item.cost;
            row.append(info, b);
            shop.appendChild(row);
        });

        const input = el("input");
        input.maxLength = 8;
        input.placeholder = "Código de quien te invitó";
        input.setAttribute("aria-label", input.placeholder);
        input.value = read() || "";
        const use = button("Usar código", async function () {
            const r = await claim(input.value.trim().toUpperCase()).catch(function () { return {}; });
            msg.textContent = r.ok ? "¡Invitación registrada!" : r.error || "No se pudo registrar.";
        });

        card.append(
            points, shop,
            el("h4", "", "Gana puntos"),
            el("p", "", "1 punto por cada persona nueva que cree su cuenta con tu código y use JARVIS."),
            el("p", "cmLink", "Tu código: " + s.code),
            share, el("p", "muted", "¿Te invitaron?"), input, use
        );
    }

    return { open };
})();
