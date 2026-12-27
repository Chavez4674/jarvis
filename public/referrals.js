/* Tienda de puntos. Todo se pinta con textContent. */
window.JXReferrals = (function () {
    const KEY = "jarvis_ref";
    function read() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
    function write(v) { try { v ? localStorage.setItem(KEY, v) : localStorage.removeItem(KEY); } catch (e) {} }

    // Quien llega con ?ref=CODIGO lo conserva hasta que su cuenta cuente.
    const fromUrl = (new URLSearchParams(location.search).get("ref") || "").toUpperCase();
    if (/^[A-Z2-9]{8}$/.test(fromUrl)) write(fromUrl);

    // Campo del inicio de sesión: se guarda y se usa cuando la cuenta ya exista.
    const field = document.getElementById("inviteCode");
    if (field) {
        const hint = document.getElementById("inviteHint");
        const show = function () {
            const v = field.value;
            hint.textContent = !v ? ""
                : /^[A-Z2-9]{8}$/.test(v) ? "Código guardado. Se aplica al crear tu cuenta nueva."
                : "El código tiene 8 letras y números.";
        };
        field.value = read() || "";
        show();
        field.addEventListener("input", function () {
            field.value = field.value.toUpperCase().replace(/[^A-Z2-9]/g, "");
            write(/^[A-Z2-9]{8}$/.test(field.value) ? field.value : null);
            show();
        });
    }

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
        else if (data.result === "pending" || data.result === "noaccount") write(code);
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
        const share = button("📤 Invitar a mis amigos", async function () {
            if (navigator.share) {
                try { await navigator.share({ title: "JARVIS", text: "Prueba JARVIS. Mi código: " + s.code, url: s.link }); return; }
                catch (e) { if (e.name === "AbortError") return; }
            }
            try { await navigator.clipboard.writeText(s.link); msg.textContent = "Enlace copiado."; }
            catch (e) { msg.textContent = s.link; }
        });
        share.className = "memBtn invShare";

        // Resumen: puntos, amigos que ya contaron y avance al siguiente premio.
        const hero = el("div", "invHero");
        const next = s.items.filter(function (i) { return i.cost > s.points; })
            .sort(function (a, b) { return a.cost - b.cost; })[0];
        const bar = el("progress");
        bar.max = next ? next.cost : 1;
        bar.value = next ? s.points : 1;
        bar.setAttribute("aria-label", "Avance al siguiente premio");
        hero.append(
            el("div", "invPoints", String(s.points)),
            el("div", "muted", s.points === 1 ? "punto disponible" : "puntos disponibles"),
            bar,
            el("div", "muted", next ? (next.cost - s.points === 1 ? "Te falta 1 punto" : "Te faltan " + (next.cost - s.points) + " puntos") + " para: " + next.name
                : "Ya puedes canjear cualquier premio"),
            el("div", "invFriends", "👥 Amigos que ya contaron: " + s.invited)
        );

        const copy = button("Copiar", async function () {
            try { await navigator.clipboard.writeText(s.code); msg.textContent = "Código copiado."; }
            catch (e) { msg.textContent = "Tu código es " + s.code; }
        });
        const codeBox = el("div", "invCode");
        codeBox.append(el("strong", "", s.code), copy);

        const steps = el("ol", "invSteps");
        ["Comparte tu enlace o tu código.",
         "Tu amigo crea su cuenta y verifica su correo.",
         "Manda su primer mensaje y ganas 1 punto."].forEach(function (x) { steps.appendChild(el("li", "", x)); });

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
            hero, share, codeBox, steps,
            el("h4", "", "Canjea tus puntos"), shop,
            el("p", "muted", "¿Te invitaron? Escribe su código:"), input, use
        );
        msg.scrollIntoView({ block: "nearest" });
    }

    return { open };
})();
