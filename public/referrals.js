/* Puntos por invitar. Todo se pinta con textContent. */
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
        box.setAttribute("aria-label", "Invita y gana");
        const card = el("div", "qzCard refCard");
        const x = el("button", "qzClose", "✕");
        x.type = "button";
        x.setAttribute("aria-label", "Cerrar");
        x.addEventListener("click", close);
        const msg = el("p", "muted");
        msg.setAttribute("role", "status");
        card.append(x, el("h3", "", "Invita y gana"), msg);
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
        const redeem = button("Canjear " + s.goal + " puntos por " + s.days + " días de Pro", async function () {
            redeem.disabled = true;
            const r = await api("/api/referrals/redeem", {}).catch(function () { return {}; });
            if (r.ok) { msg.textContent = "¡Listo! Ya tienes Jarvis Pro. Vuelve a abrir la app para verlo."; return; }
            msg.textContent = r.error || "No se pudo canjear.";
            redeem.disabled = false;
        });
        redeem.disabled = s.points < s.goal;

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
            el("h4", "", "Tus puntos: " + s.points),
            el("p", "", "Ganas 1 punto por cada persona nueva que cree su cuenta con tu código y use JARVIS. Con " + s.goal + " puntos, Pro se activa solo en tu cuenta."),
            el("p", "cmLink", "Tu código: " + s.code),
            share, redeem, el("p", "muted", "¿Te invitaron?"), input, use
        );
    }

    return { open };
})();
