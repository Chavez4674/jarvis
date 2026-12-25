/* =====================================================
   JARVIS 2.0 — mejoras estilo Claude
   - Panel lateral de artefactos (Vista previa / Código)
   - Editar mensajes enviados y versiones ‹ 1/2 ›
   - Razonamiento visible ("Pensando…") y escritura suave
   - Pantalla de inicio con saludo y tarjetas de sugerencias
   - Proyectos: carpetas de chats con instrucciones y archivos

   Se carga al final (después de files.js) y se conecta con el
   resto mediante window.JX y envolviendo funciones globales.
   Todo el contenido se pinta con textContent (sin innerHTML con datos).
===================================================== */

(function () {

"use strict";

const JX = window.JX = window.JX || {};

function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
}

// Iconos de línea (constantes fijas, sin datos del usuario).
const ICONS = {
    edit:    '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
    copy:    '<rect x="9" y="9" width="11" height="11" rx="2.5"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/>',
    left:    '<path d="M15 6l-6 6 6 6"/>',
    right:   '<path d="M9 6l6 6-6 6"/>',
    close:   '<path d="M6 6l12 12M18 6L6 18"/>',
    code:    '<path d="M8 8l-5 4 5 4M16 8l5 4-5 4M14 4l-4 16"/>',
    doc:     '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
    web:     '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
    down:    '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
    spark:   '<path d="M12 2.5l1.9 6.2 6.1 1.8-6.1 1.9L12 18.6l-1.9-6.2L4 10.5l6.1-1.8z"/><path d="M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z"/>',
    chevron: '<path d="M6 9l6 6 6-6"/>',
    folder:  '<path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    plus:    '<path d="M12 5v14M5 12h14"/>',
    trash:   '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
    clip:    '<path d="M21 11.5l-8.6 8.6a5 5 0 0 1-7.1-7.1l8.6-8.6a3.3 3.3 0 0 1 4.7 4.7l-8.6 8.6a1.7 1.7 0 0 1-2.4-2.4l7.9-7.9"/>',
    quiz:    '<path d="M9 9a3 3 0 1 1 4 2.8c-.6.3-1 .9-1 1.6V14M12 17.5h.01"/><circle cx="12" cy="12" r="9"/>',
    bulb:    '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V16h5v-.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3z"/>',
    sun:     '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    expand:  '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'
};

function icon(name, cls) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("class", "ic" + (cls ? " " + cls : ""));
    svg.innerHTML = ICONS[name] || "";
    return svg;
}

function iconButton(name, label, cls, onClick) {
    const b = el("button", cls || "c2Btn");
    b.type = "button";
    b.setAttribute("aria-label", label);
    b.title = label;
    b.appendChild(icon(name));
    if (onClick) b.addEventListener("click", onClick);
    return b;
}

function textButton(name, label, cls, onClick) {
    const b = el("button", cls || "c2Btn");
    b.type = "button";
    if (name) b.appendChild(icon(name));
    b.appendChild(el("span", "lbl", label));
    if (onClick) b.addEventListener("click", onClick);
    return b;
}

const toast = msg => (JX.toast ? JX.toast(msg) : alert(msg));

function lsGet(key, fallback) {
    try {
        const v = localStorage.getItem(key);
        return v === null ? fallback : JSON.parse(v);
    } catch (e) { return fallback; }
}

function lsSet(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
}

const WIDE = window.matchMedia("(min-width: 1100px)");

let messageSeq = 0;
function messageId(messageEl) {
    if (!messageEl.dataset.mid) messageEl.dataset.mid = "m" + (++messageSeq);
    return messageEl.dataset.mid;
}


/* =====================================================
   1. RAZONAMIENTO VISIBLE ("Pensando…")
===================================================== */

const SHOW_THINKING_KEY = "jarvis_show_thinking";

JX.showThinking = () => lsGet(SHOW_THINKING_KEY, true) === true;

JX.thinkBox = function (body) {

    const message = body.parentNode;
    const box = el("details", "thinkBox live");
    const summary = el("summary", "thinkSum");
    const spark = el("span", "thinkSpark");
    spark.appendChild(icon("spark"));
    const label = el("span", "thinkLabel", "Pensando…");
    const preview = el("span", "thinkPreview");
    const chev = el("span", "thinkChev");
    chev.appendChild(icon("chevron"));
    summary.append(spark, label, preview, chev);

    const content = el("div", "thinkText");
    box.append(summary, content);
    message.insertBefore(box, body);

    const start = Date.now();
    let text = "";
    let done = false;

    const seconds = () => Math.max(1, Math.round((Date.now() - start) / 1000));

    const timer = setInterval(function () {
        if (!done) label.textContent = "Pensando… " + seconds() + " s";
    }, 1000);

    return {
        add(piece) {
            if (done) return;
            text += piece;
            if (text.length > 20000) text = text.slice(-20000);
            content.textContent = text;
            // La última frase del razonamiento se ve como adelanto.
            const last = text.trim().split(/\n+/).pop() || "";
            preview.textContent = last.length > 90 ? "…" + last.slice(-90) : last;
        },
        finish() {
            if (done) return;
            done = true;
            clearInterval(timer);
            box.classList.remove("live");
            preview.textContent = "";
            if (!text.trim()) { box.remove(); return; }
            label.textContent = "Pensó durante " + seconds() + " s";
        }
    };
};


/* =====================================================
   2. ESCRITURA SUAVE: cursor mientras llega el texto
===================================================== */

JX.streamCaret = function (body, on) {

    if (!body) return;

    body.querySelectorAll(".c2Caret").forEach(n => n.remove());
    body.classList.toggle("streaming", Boolean(on));

    if (!on) {
        // Al terminar: abre el artefacto recién creado (pantallas anchas).
        maybeAutoOpen(body);
        return;
    }

    // El cursor va al final del último bloque con texto.
    let target = body.lastElementChild;
    while (target && target.lastElementChild && !/^(STRONG|SPAN|CODE)$/.test(target.tagName)) {
        target = target.lastElementChild;
    }
    if (target && !target.closest(".artCard")) target.appendChild(el("span", "c2Caret"));
};


/* =====================================================
   3. PANEL DE ARTEFACTOS
===================================================== */

const LANG_NAMES = {
    html: "HTML", css: "CSS", js: "JavaScript", javascript: "JavaScript", ts: "TypeScript",
    typescript: "TypeScript", py: "Python", python: "Python", java: "Java", c: "C", cpp: "C++",
    cs: "C#", csharp: "C#", php: "PHP", sql: "SQL", json: "JSON", svg: "SVG", xml: "XML",
    bash: "Bash", sh: "Bash", go: "Go", rust: "Rust", kotlin: "Kotlin", swift: "Swift",
    markdown: "Markdown", md: "Markdown", jsx: "React", tsx: "React"
};

const EXT = {
    html: "html", css: "css", js: "js", javascript: "js", ts: "ts", typescript: "ts", py: "py",
    python: "py", java: "java", c: "c", cpp: "cpp", cs: "cs", csharp: "cs", php: "php", sql: "sql",
    json: "json", svg: "svg", xml: "xml", bash: "sh", sh: "sh", go: "go", rust: "rs",
    kotlin: "kt", swift: "swift", markdown: "md", md: "md", jsx: "jsx", tsx: "tsx"
};

const MIN_LINES = 15;          // código más largo que esto va al panel
const MIN_LINES_PREVIEW = 6;   // HTML/SVG: con poco ya vale la pena previsualizar

function slug(t, fallback) {
    return (String(t || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
        .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40)) || fallback;
}

function artifactFromCode(lang, code) {
    const key = String(lang || "").toLowerCase();
    const isHtml = key === "html" || (!key && /^\s*<(!doctype|html)/i.test(code));
    const isSvg = key === "svg" || (/^\s*<svg[\s>]/i.test(code) && (key === "xml" || !key));
    const lines = code.split("\n").length;
    let title = (code.match(/<title>([^<]{1,80})<\/title>/i) || [])[1];
    if (!title) {
        title = isHtml ? "Página web" : isSvg ? "Imagen SVG"
            : "Código " + (LANG_NAMES[key] || (key ? key.toUpperCase() : ""));
    }
    return {
        kind: isHtml ? "html" : isSvg ? "svg" : "code",
        lang: isHtml ? "html" : isSvg ? "svg" : key,
        title: title.trim(),
        content: code,
        lines
    };
}

function artifactSubtitle(a) {
    if (a.kind === "doc") {
        const words = a.content.trim().split(/\s+/).filter(Boolean).length;
        return "Documento · " + words + " palabras";
    }
    const name = a.kind === "html" ? "Página web" : a.kind === "svg" ? "SVG"
        : (LANG_NAMES[a.lang] || "Código");
    return name + " · " + a.lines + " líneas";
}

function fileName(a) {
    if (a.kind === "doc") return slug(a.title, "documento") + ".md";
    if (a.kind === "html") return slug(a.title, "pagina") + ".html";
    if (a.kind === "svg") return slug(a.title, "imagen") + ".svg";
    return slug(a.title.replace(/^Código\s*/i, "codigo-"), "codigo") + "." + (EXT[a.lang] || "txt");
}

function saveFile(name, content, type) {
    if (typeof download === "function") return download(name, content, type);
    const url = URL.createObjectURL(new Blob([content], { type }));
    const a = el("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
}

// ---------- Estructura del panel ----------

const panel = el("aside", "artPanel");
panel.setAttribute("aria-label", "Artefacto");
panel.setAttribute("aria-hidden", "true");

const artHead = el("div", "artHead");
const artTitleBox = el("div", "artTitleBox");
const artIcon = el("span", "artIcon");
const artTitle = el("strong", "artTitle");
const artSub = el("small", "artSub");
const artTitleText = el("div", "artTitleText");
artTitleText.append(artTitle, artSub);
artTitleBox.append(artIcon, artTitleText);

const artTabs = el("div", "artTabs");
artTabs.setAttribute("role", "tablist");
const tabPreview = el("button", "artTab", "Vista previa");
const tabCode = el("button", "artTab", "Código");
[tabPreview, tabCode].forEach(t => { t.type = "button"; t.setAttribute("role", "tab"); });
artTabs.append(tabPreview, tabCode);

const artTools = el("div", "artTools");
const btnCopy = iconButton("copy", "Copiar", "c2Btn");
const btnDown = iconButton("down", "Descargar", "c2Btn");
const btnWide = iconButton("expand", "Pantalla completa", "c2Btn artWideBtn");
const btnClose = iconButton("close", "Cerrar", "c2Btn");
artTools.append(btnCopy, btnDown, btnWide, btnClose);

const artVer = el("div", "artVer");
artVer.hidden = true;
const verPrev = el("button", "c2Btn artVerBtn", "‹");
const verNext = el("button", "c2Btn artVerBtn", "›");
const verLabel = el("span", "artVerLabel");
[verPrev, verNext].forEach(b => (b.type = "button"));
verPrev.setAttribute("aria-label", "Versión anterior");
verNext.setAttribute("aria-label", "Versión siguiente");
artVer.append(verPrev, verLabel, verNext);
let versionState = { list: [], index: -1 };

artHead.append(artTitleBox, artVer, artTabs, artTools);

const artBody = el("div", "artBody");
const artExtra = el("div", "artExtra");
panel.append(artHead, artBody, artExtra);
document.body.appendChild(panel);

const artBackdrop = el("div", "artBackdrop");
artBackdrop.addEventListener("click", () => closeArtifact(true));
document.body.appendChild(artBackdrop);

// <versions>
// Versiones de un artefacto: los de la misma clase y el mismo título, en
// el orden de la conversación. Si dos son idénticos se cuenta una sola vez.
function artifactVersions(entries, cur) {
    const norm = t => String(t || "").trim().toLowerCase();
    const list = entries
        .filter(e => e.order >= 0 && e.a.kind === cur.kind && norm(e.a.title) === norm(cur.title))
        .sort((x, y) => x.order - y.order || x.sub - y.sub);
    const out = [];
    list.forEach(function (e) {
        const last = out[out.length - 1];
        if (last && last.a.content === e.a.content) return;
        out.push(e);
    });
    return out;
}
// </versions>

let current = null;      // artefacto abierto
let currentKey = null;   // de qué mensaje/bloque salió (para actualizarlo en vivo)
let currentTab = "preview";

function hasPreview(a) {
    return a.kind === "html" || a.kind === "svg" || a.kind === "doc";
}

function renderCodeView(code) {
    const pre = el("pre", "artCode");
    const lines = code.split("\n");
    lines.forEach(function (line, i) {
        const row = el("span", "artLine");
        row.appendChild(el("span", "artNum", String(i + 1)));
        row.appendChild(el("span", "artSrc", line || " "));
        pre.appendChild(row);
    });
    return pre;
}

function renderPreview(a) {

    if (a.kind === "doc") {
        const page = el("div", "artDoc");
        const inner = el("div", "artDocInner body");
        renderMessageBody(inner, a.content);
        page.appendChild(inner);
        return page;
    }

    // Páginas: vista previa completa (JavaScript, fuentes, CDN e imágenes de IA),
    // aislada en /sandbox.html, sin acceso a la app ni a tu sesión.
    if (a.kind === "html" && window.JXPage) {
        return JXPage.frame(a.content, {
            className: "artFrame",
            title: "Vista previa de " + a.title,
            resolve: !a.live
        });
    }

    const frame = document.createElement("iframe");
    frame.className = "artFrame";
    frame.setAttribute("sandbox", "allow-scripts allow-modals allow-forms");
    frame.setAttribute("title", "Vista previa de " + a.title);
    frame.srcdoc = a.kind === "svg"
        ? '<!DOCTYPE html><html><head><meta charset="utf-8"><style>html,body{margin:0;height:100%;display:grid;place-items:center;background:#fff}svg{max-width:100%;max-height:100vh}</style></head><body>' + a.content + "</body></html>"
        : a.content;
    return frame;
}

function paint() {

    if (!current) return;

    const a = current;
    const canPreview = hasPreview(a);
    if (!canPreview) currentTab = "code";

    artIcon.textContent = "";
    artIcon.appendChild(icon(a.kind === "doc" ? "doc" : a.kind === "code" ? "code" : "web"));
    artTitle.textContent = a.title;
    artSub.textContent = artifactSubtitle(a) + (a.live ? " · escribiendo…" : "");

    // Versiones (‹ v2 de 3 ›): mismo artefacto editado en varios mensajes.
    const order = new Map();
    document.querySelectorAll("#messages .message").forEach((m, i) => order.set(m.dataset.mid, i));
    const entries = [];
    artifactsByKey.forEach(function (art, key) {
        const parts = key.split(":");
        entries.push({ key, a: art, order: order.has(parts[0]) ? order.get(parts[0]) : -1, sub: parseInt(parts[1], 10) || 99 });
    });
    const list = artifactVersions(entries, a);
    let at = list.findIndex(e => e.key === currentKey);
    if (at < 0) at = list.findIndex(e => e.a.content === a.content);
    versionState = { list, index: at };
    artVer.hidden = list.length < 2 || at < 0 || Boolean(a.live);
    verLabel.textContent = "v" + (at + 1) + " de " + list.length;
    verPrev.disabled = at <= 0;
    verNext.disabled = at < 0 || at >= list.length - 1;

    artTabs.hidden = !canPreview;
    tabCode.textContent = a.kind === "doc" ? "Markdown" : "Código";
    tabPreview.classList.toggle("on", currentTab === "preview");
    tabCode.classList.toggle("on", currentTab === "code");
    tabPreview.setAttribute("aria-selected", String(currentTab === "preview"));
    tabCode.setAttribute("aria-selected", String(currentTab === "code"));

    artBody.textContent = "";
    artBody.appendChild(currentTab === "preview" && canPreview ? renderPreview(a) : renderCodeView(a.content));

    // Documentos: también a Word y PDF (se generan en el navegador).
    artExtra.textContent = "";
    if (a.kind === "doc" && window.JXDocs) {
        const name = slug(a.title, "documento");
        artExtra.append(
            textButton("down", "Word", "c2Pill", () => saveFile(name + ".docx", JXDocs.buildDocx(a.content),
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document")),
            textButton("down", "PDF", "c2Pill", () => (typeof savePdf === "function" ? savePdf(a.content, name) : null))
        );
    }
    artExtra.hidden = !artExtra.childElementCount;
}

function openArtifact(a, key, opts) {
    const same = current && key && key === currentKey;
    current = a;
    currentKey = key || null;
    if (!same || (opts && opts.preview)) currentTab = hasPreview(a) && !a.live ? "preview" : "code";
    paint();
    panel.classList.add("open");
    panel.setAttribute("aria-hidden", "false");
    document.body.classList.add("artOpen");
    markCards();
}

// Mensajes cuyo panel cerró el usuario: no se vuelve a abrir solo.
const dismissed = new Set();

function closeArtifact(evt) {
    if (evt && currentKey) dismissed.add(currentKey.split(":")[0]);
    panel.classList.remove("open", "wide");
    panel.setAttribute("aria-hidden", "true");
    document.body.classList.remove("artOpen", "artWide");
    current = null;
    currentKey = null;
    artBody.textContent = "";
    markCards();
}

JX.openArtifact = openArtifact;
JX.closeArtifact = closeArtifact;

function goVersion(step) {
    const e = versionState.list[versionState.index + step];
    if (e) openArtifact(e.a, e.key, { preview: true });
}
verPrev.addEventListener("click", () => goVersion(-1));
verNext.addEventListener("click", () => goVersion(1));

tabPreview.addEventListener("click", () => { currentTab = "preview"; paint(); });
tabCode.addEventListener("click", () => { currentTab = "code"; paint(); });
btnClose.addEventListener("click", () => closeArtifact(true));
btnWide.addEventListener("click", function () {
    document.body.classList.toggle("artWide", panel.classList.toggle("wide"));
});
btnCopy.addEventListener("click", () => current && copyText(current.content, btnCopy));
btnDown.addEventListener("click", function () {
    if (!current) return;
    const type = current.kind === "html" ? "text/html" : current.kind === "svg" ? "image/svg+xml" : "text/plain";
    const a = current;
    if (a.kind === "html" && window.JXPage && JXPage.prompts(a.content).length) {
        // Con las imágenes de IA ya dentro del archivo.
        btnDown.disabled = true;
        JXPage.finalize(a.content)
            .then(html => saveFile(fileName(a), html, type + ";charset=utf-8"))
            .catch(() => saveFile(fileName(a), a.content, type + ";charset=utf-8"))
            .finally(() => (btnDown.disabled = false));
        return;
    }
    saveFile(fileName(current), current.content, type + ";charset=utf-8");
});
document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && panel.classList.contains("open") && !document.querySelector(".settings.show")) closeArtifact(true);
});

// La vista previa de files.js (botón "Vista previa") ahora abre el panel.
window.preview = function (html) {
    openArtifact(artifactFromCode("html", String(html)), null);
};

// ---------- Tarjetas en el chat ----------

const artifactsByKey = new Map();

function markCards() {
    document.querySelectorAll(".artCard").forEach(function (card) {
        card.classList.toggle("active", Boolean(currentKey) && card.dataset.key === currentKey);
    });
}

function artifactCard(a, key, live) {

    const card = el("button", "artCard" + (live ? " live" : ""));
    card.type = "button";
    card.dataset.key = key;

    const ic = el("span", "artCardIcon");
    ic.appendChild(icon(a.kind === "doc" ? "doc" : a.kind === "code" ? "code" : "web"));

    const info = el("span", "artCardInfo");
    info.append(
        el("strong", "", a.title),
        el("small", "", live ? "Escribiendo… " + a.lines + " líneas" : artifactSubtitle(a) + " · toca para abrir")
    );

    card.append(ic, info, el("span", "artCardGo", live ? "" : "Abrir"));
    card.addEventListener("click", function () {
        const latest = artifactsByKey.get(key) || a;
        if (currentKey === key && panel.classList.contains("open")) closeArtifact(true);
        else openArtifact(latest, key);
    });

    if (key === currentKey) card.classList.add("active");
    return card;
}

// Después de dibujar un mensaje del chat, el código largo se
// convierte en una tarjeta que abre el panel.
const baseRender = renderMessageBody;

renderMessageBody = function (body, text) {
    baseRender.apply(this, arguments);
    enhance(body, text);
};

// addMessage() dibuja antes de insertar el mensaje en la página, así que
// esto se repite en decorate (ya con el mensaje dentro del chat).
function enhance(body, text) {

    const message = body && body.closest && body.closest("#messages .message");
    if (!message || message.classList.contains("user")) return;

    const raw = String(text);
    const open = (raw.match(/```/g) || []).length % 2 === 1;   // bloque aún sin cerrar
    // Tarjetas ya hechas cuentan para la posición, así la clave no cambia.
    const blocks = body.querySelectorAll(":scope > .codeBlock, :scope > .artCard");
    const mid = messageId(message);

    blocks.forEach(function (block, i) {

        if (block.classList.contains("artCard")) return;

        const code = (block.querySelector("code") || {}).textContent || "";
        const lang = ((block.querySelector(".codeBar span") || {}).textContent || "").replace(/^código$/, "");
        const a = artifactFromCode(lang, code);
        const big = a.lines >= MIN_LINES || (a.kind !== "code" && a.lines >= MIN_LINES_PREVIEW);

        if (!big) return;

        const key = mid + ":" + i;
        const live = open && i === blocks.length - 1;
        a.live = live;
        artifactsByKey.set(key, a);
        block.replaceWith(artifactCard(a, key, live));

        // En pantallas anchas el panel se abre mientras JARVIS escribe (como Claude).
        if (live && WIDE.matches && currentKey !== key && !dismissed.has(mid) &&
            !liveOpened.has(key) && message === lastMessage()) {
            liveOpened.add(key);
            openArtifact(a, key);
        }

        // Si ese artefacto está abierto, se actualiza en vivo.
        if (currentKey === key) {
            current = a;
            if (live) currentTab = "code";
            paint();
            const pre = artBody.querySelector(".artCode");
            if (live && pre) artBody.scrollTop = artBody.scrollHeight;
        }
    });
}

const autoOpened = new WeakSet();
const liveOpened = new Set();

// Al terminar la respuesta se muestra el último artefacto, ya en Vista previa.
function maybeAutoOpen(body) {

    if (!WIDE.matches || autoOpened.has(body)) return;
    autoOpened.add(body);

    const message = body.closest(".message");
    if (!message || dismissed.has(message.dataset.mid)) return;

    const cards = body.querySelectorAll(".artCard");
    const last = cards[cards.length - 1];
    if (!last) return;

    const a = artifactsByKey.get(last.dataset.key);
    if (a) {
        a.live = false;
        openArtifact(a, last.dataset.key, { preview: true });
    }
}

// Documentos y páginas que arma files.js: botón "Abrir" en su tarjeta.
const baseDecorate = JX.decorate;

JX.decorate = function (body, full) {

    if (baseDecorate) baseDecorate.apply(this, arguments);

    const text = String(full || "");
    const message = body && body.parentNode;
    if (!message || !message.isConnected) return;

    enhance(body, text);

    const mid = messageId(message);
    const fileCard = body.querySelector(".fileCard");

    if (fileCard) {
        const page = text.match(/```html[^\n]*\n([\s\S]*?)(?:```|$)/i);
        const a = page
            ? artifactFromCode("html", page[1].trim())
            : docArtifact(text, (fileCard.querySelector("strong") || {}).textContent);
        const key = mid + ":card";
        artifactsByKey.set(key, a);
        // Las páginas ya traen "Vista previa" (abre el panel); los documentos no.
        if (!page) {
            const row = fileCard.querySelector(".fileRow") || fileCard;
            const openBtn = textButton(null, "Abrir en el panel", "fileBtn artOpenBtn", () => openArtifact(a, key));
            row.insertBefore(openBtn, row.firstChild);
        }
        if (WIDE.matches && message === lastMessage() && !JX.restoring && !dismissed.has(mid)) {
            openArtifact(a, key, { preview: true });
        }
        return;
    }

    // Respuestas largas con estructura de documento: se pueden abrir como documento.
    const headings = (text.match(/^\s{0,3}#{1,3}\s+\S/gm) || []).length;
    if (text.length > 1500 && headings >= 3 && !body.querySelector(".artCard")) {
        const a = docArtifact(text);
        const key = mid + ":doc";
        artifactsByKey.set(key, a);
        const row = message.querySelector(".msgActions");
        if (row) {
            row.appendChild(textButton("doc", "Abrir como documento", "", () => openArtifact(a, key)));
        }
    }
};

function docArtifact(text, title) {
    const heading = (text.match(/^\s{0,3}#{1,3}\s+(.+)$/m) || [])[1];
    return {
        kind: "doc",
        lang: "md",
        title: String(title || heading || "Documento").replace(/[*_`#]/g, "").trim().slice(0, 80),
        content: text.replace(/```html[^\n]*\n[\s\S]*?(?:```|$)/i, "").trim() || text,
        lines: text.split("\n").length
    };
}

function lastMessage() {
    const all = document.querySelectorAll("#messages .message");
    return all[all.length - 1];
}

// Al cambiar de chat, el panel se cierra.
const baseNewChat = newChat;
newChat = function () {
    closeArtifact();
    return baseNewChat.apply(this, arguments);
};


/* =====================================================
   4. EDITAR MENSAJES Y VERSIONES ‹ 1/2 ›
===================================================== */

JX.userTagged = function (messageEl, index) {

    if (!messageEl || !JX.chats) return;

    const old = messageEl.querySelector(".userActions");
    if (old) old.remove();

    const bar = el("div", "userActions");
    const info = JX.chats.versionInfo(index);

    if (info.total > 1) {
        const nav = el("span", "verNav");
        const prev = iconButton("left", "Versión anterior", "c2Btn verBtn", () => JX.chats.switchVersion(index, -1));
        const next = iconButton("right", "Versión siguiente", "c2Btn verBtn", () => JX.chats.switchVersion(index, 1));
        prev.disabled = info.active === 0;
        next.disabled = info.active === info.total - 1;
        nav.append(prev, el("span", "verCount", (info.active + 1) + "/" + info.total), next);
        bar.appendChild(nav);
    }

    bar.appendChild(iconButton("edit", "Editar mensaje", "c2Btn", () => startEdit(messageEl, index)));
    bar.appendChild(iconButton("copy", "Copiar mensaje", "c2Btn", function () {
        const m = JX.chats.logAt(index);
        copyText(m ? m.content : "", this);
    }));

    messageEl.appendChild(bar);
};

function startEdit(messageEl, index) {

    if (document.body.classList.contains("busy")) {
        toast("Espera a que JARVIS termine de responder.");
        return;
    }

    const m = JX.chats.logAt(index);
    if (!m || messageEl.classList.contains("editing")) return;

    messageEl.classList.add("editing");

    const box = el("div", "editBox");
    const area = el("textarea", "editArea");
    area.value = m.content;
    area.rows = Math.min(10, Math.max(2, m.content.split("\n").length));
    area.setAttribute("aria-label", "Editar mensaje");

    const row = el("div", "editRow");
    const hint = el("span", "editHint", "Se creará una nueva versión de la conversación desde aquí.");
    const cancel = textButton(null, "Cancelar", "c2Pill", stop);
    const send = textButton(null, "Enviar", "c2Pill primary", submit);
    row.append(hint, cancel, send);
    box.append(area, row);
    messageEl.appendChild(box);

    area.focus();
    area.setSelectionRange(area.value.length, area.value.length);

    area.addEventListener("keydown", function (e) {
        if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); }
        if (e.key === "Escape") { e.stopPropagation(); stop(); }
    });

    function stop() {
        messageEl.classList.remove("editing");
        box.remove();
    }

    function submit() {
        const text = area.value.trim();
        if (!text) return;
        stop();
        if (!JX.chats.editAt(index, text)) toast("No pude editar ese mensaje.");
    }
}


/* =====================================================
   5. PANTALLA DE INICIO: saludo y sugerencias
===================================================== */

function firstName() {
    const saved = typeof recall === "function" ? recall("userName") : "";
    if (saved) return String(saved);
    const user = typeof currentUser !== "undefined" ? currentUser : null;
    return user && user.name ? String(user.name).split(/\s+/)[0] : "";
}

// ui.js pinta el saludo; aquí solo se le da el nombre de la cuenta de Google
// cuando el usuario no ha dicho cómo se llama.
JX.greetingName = firstName;
updateGreeting();

function prefill(text) {
    const row = document.getElementById("writeRow");
    const input = document.getElementById("input");
    if (!row || !input) return;
    row.classList.add("show");
    input.value = text;
    input.dispatchEvent(new Event("input"));
    input.focus();
    input.setSelectionRange(text.length, text.length);
}

const SUGGESTIONS = [
    { icon: "clip", title: "Resume un PDF", sub: "Adjunta un documento y te lo explico",
      run: () => { const b = document.getElementById("attachBtn"); if (b) b.click(); } },
    { icon: "quiz", title: "Hazme un cuestionario", sub: "Practica cualquier tema",
      run: () => prefill("Hazme un cuestionario de ") },
    { icon: "web", title: "Crea una página web", sub: "Con vista previa en el panel",
      run: () => prefill("Crea una página web de ") },
    { icon: "bulb", title: "Explícame un tema", sub: "Paso a paso y con ejemplos",
      run: () => prefill("Explícame paso a paso ") },
    { icon: "clip", title: "Explica mi tarea", sub: "Sube una foto del ejercicio",
      run: () => {
          prefill("Explícame esta tarea paso a paso ");
          const b = document.getElementById("attachBtn");
          if (b) b.click();
      } },
    { icon: "bulb", title: "Mi proyecto de software", sub: "Idea, base de datos y código",
      run: () => prefill("Ayúdame con mi proyecto de software sobre ") }
];

const hero = document.querySelector("#view-home .hero");
const welcome = el("div", "welcome");
const projPill = el("button", "projPill");
projPill.type = "button";
projPill.hidden = true;
const grid = el("div", "suggestGrid");

SUGGESTIONS.forEach(function (s, i) {
    const card = el("button", "suggestCard");
    card.type = "button";
    card.style.animationDelay = (0.05 + i * 0.06) + "s";
    const ic = el("span", "suggestIcon");
    ic.appendChild(icon(s.icon));
    const txt = el("span", "suggestText");
    txt.append(el("strong", "", s.title), el("small", "", s.sub));
    card.append(ic, txt);
    card.addEventListener("click", s.run);
    grid.appendChild(card);
});

// Solo cuatro a la vista; el resto, con "Ver más".
const moreBtn = el("button", "moreBtn", "Ver más");
moreBtn.type = "button";
moreBtn.setAttribute("aria-expanded", "false");
moreBtn.addEventListener("click", function () {
    const open = grid.classList.toggle("all");
    moreBtn.textContent = open ? "Ver menos" : "Ver más";
    moreBtn.setAttribute("aria-expanded", String(open));
});

welcome.append(projPill, grid, moreBtn);
if (hero) hero.insertAdjacentElement("afterend", welcome);


/* =====================================================
   6. PROYECTOS
===================================================== */

const ACTIVE_KEY = "jarvis_project";
let projectList = [];          // resumen: { id, name, instructions, files:[{name,chars}] }
let activeProject = lsGet(ACTIVE_KEY, null);

const loggedIn = () => typeof currentUser !== "undefined" && Boolean(currentUser);

function newProjectId() {
    return "p" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

async function apiJson(url, options) {
    const res = await fetch(url, options);
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok === false) throw new Error(data.error || "Error " + res.status);
    return data;
}

async function loadProjects() {
    if (!loggedIn()) { projectList = []; return projectList; }
    try {
        projectList = (await apiJson("/api/projects")).projects || [];
    } catch (e) {
        projectList = [];
    }
    if (activeProject && !projectList.some(p => p.id === activeProject)) {
        setActive(null, { keepChat: true });
    }
    paintActive();
    return projectList;
}

function projectName(id) {
    const p = projectList.find(x => x.id === id);
    return p ? p.name : "";
}

function setActive(id, opts) {
    activeProject = id || null;
    lsSet(ACTIVE_KEY, activeProject);
    if (!(opts && opts.keepChat)) {
        newChat();   // el chat nuevo queda dentro del proyecto (resetChat)
    } else if (JX.chats && opts && opts.attach) {
        JX.chats.setProjectId(activeProject);
    }
    paintActive();
}

JX.projects = {
    activeId: () => activeProject,
    setActive,
    reload: loadProjects
};

// Chip del proyecto activo sobre la caja de texto y en la pantalla de inicio.
const controls = document.querySelector("#view-home .controls");
const projChip = el("div", "projChip");
projChip.hidden = true;
const projChipName = el("button", "projChipName");
projChipName.type = "button";
projChipName.addEventListener("click", () => openProjectsView(activeProject));
const projChipX = iconButton("close", "Salir del proyecto", "c2Btn projChipX", () => setActive(null));
projChip.append(projChipName, projChipX);
if (controls) controls.insertBefore(projChip, controls.firstChild);

projPill.addEventListener("click", () => openProjectsView(activeProject));

function paintActive() {
    const name = activeProject ? projectName(activeProject) : "";
    const on = Boolean(activeProject && name);
    projChip.hidden = !on;
    projPill.hidden = !on;
    projChipName.textContent = "";
    projPill.textContent = "";
    if (on) {
        projChipName.append(icon("folder"), el("span", "", name));
        projPill.append(icon("folder"), el("span", "", "Proyecto: " + name));
    }
    document.body.classList.toggle("inProject", on);
}

// ---------- Vista "Proyectos" ----------

const view = el("section", "view projectsView");
view.id = "view-projects";
const main = document.querySelector("main");
if (main) main.appendChild(view);

let editing = null;   // proyecto abierto en el editor (completo, con archivos)

const baseShowView = window.showView;
window.showView = function (name) {
    baseShowView.apply(this, arguments);
    if (name === "projects" && !editing) renderProjectList();
};

function openProjectsView(id) {
    editing = null;
    showView("projects");
    if (id) openProject(id);
}

JX.openProjects = openProjectsView;

async function renderProjectList() {

    view.textContent = "";
    const head = el("div", "projHead");
    head.append(el("h2", "", "Proyectos"));
    const add = textButton("plus", "Nuevo proyecto", "c2Pill primary", () => editProject(null));
    head.appendChild(add);
    view.appendChild(head);

    view.appendChild(el("p", "muted projIntro",
        "Agrupa chats con instrucciones y archivos propios. Todo lo que pongas aquí, " +
        "JARVIS lo tiene en cuenta en cada chat del proyecto."));

    if (!loggedIn()) {
        add.disabled = true;
        const card = el("div", "card muted", "Inicia sesión con Google para crear proyectos.");
        view.appendChild(card);
        return;
    }

    const list = el("div", "projList");
    view.appendChild(list);
    if (window.jxSkeleton) window.jxSkeleton(list, 3);

    await loadProjects();
    list.textContent = "";

    if (!projectList.length) {
        const empty = el("div", "projEmpty");
        const ic = el("span", "projEmptyIcon");
        ic.appendChild(icon("folder"));
        empty.append(ic, el("strong", "", "Todavía no tienes proyectos"),
            el("span", "muted", "Por ejemplo: “Tareas de mate” con tus PDFs y la instrucción “explícame paso a paso”."));
        list.appendChild(empty);
        return;
    }

    projectList.forEach(function (p, i) {
        const card = el("button", "projCard" + (p.id === activeProject ? " active" : ""));
        card.type = "button";
        card.style.animationDelay = (i * 0.04) + "s";
        const ic = el("span", "projCardIcon");
        ic.appendChild(icon("folder"));
        const info = el("span", "projCardInfo");
        info.append(
            el("strong", "", p.name),
            el("small", "", (p.instructions ? p.instructions.slice(0, 90) : "Sin instrucciones") +
                " · " + p.files.length + (p.files.length === 1 ? " archivo" : " archivos"))
        );
        card.append(ic, info);
        card.addEventListener("click", () => openProject(p.id));
        list.appendChild(card);
    });
}

async function openProject(id) {
    try {
        const data = await apiJson("/api/projects/" + encodeURIComponent(id));
        editProject(data.project);
    } catch (e) {
        toast("No pude abrir el proyecto.");
        renderProjectList();
    }
}

async function editProject(project) {

    const isNew = !project;
    editing = project
        ? { id: project.id, name: project.name, instructions: project.instructions, files: project.files.slice() }
        : { id: newProjectId(), name: "", instructions: "", files: [] };

    view.textContent = "";

    const back = textButton("left", "Proyectos", "c2Link", () => { editing = null; renderProjectList(); });
    view.appendChild(back);

    const head = el("div", "projHead");
    head.appendChild(el("h2", "", isNew ? "Nuevo proyecto" : editing.name));
    view.appendChild(head);

    const form = el("div", "projForm");

    const nameLabel = el("label", "projLabel", "Nombre");
    const name = el("input");
    name.maxLength = 60;
    name.placeholder = "Ej: Tareas de mate";
    name.value = editing.name;
    nameLabel.appendChild(name);

    const instLabel = el("label", "projLabel", "Instrucciones del proyecto");
    const inst = el("textarea");
    inst.maxLength = 4000;
    inst.rows = 4;
    inst.placeholder = "Ej: Soy estudiante de bachillerato. Explícame paso a paso y con ejemplos, y revisa mis ejercicios sin darme la respuesta de una vez.";
    inst.value = editing.instructions;
    instLabel.appendChild(inst);

    // Archivos
    const filesBox = el("div", "projFiles");
    const filesHead = el("div", "projFilesHead");
    filesHead.append(el("span", "projLabelText", "Archivos del proyecto"));
    const fileInput = el("input");
    fileInput.type = "file";
    fileInput.hidden = true;
    fileInput.multiple = true;
    fileInput.accept = ".pdf,application/pdf,.txt,.md,.csv,.json,.js,.ts,.py,.html,.css,.xml,.yml,.yaml,.java,.c,.cpp,.cs,.sql,text/*";
    const addFile = textButton("plus", "Agregar", "c2Pill", () => fileInput.click());
    filesHead.append(addFile, fileInput);
    const fileList = el("div", "projFileList");
    filesBox.append(filesHead, fileList,
        el("small", "muted", "PDF o archivos de texto. JARVIS los lee en cada chat del proyecto."));

    function paintFiles() {
        fileList.textContent = "";
        if (!editing.files.length) {
            fileList.appendChild(el("div", "projFileEmpty muted", "Sin archivos todavía."));
            return;
        }
        editing.files.forEach(function (f, i) {
            const row = el("div", "projFile");
            const ic = el("span", "projFileIcon");
            ic.appendChild(icon("doc"));
            const chars = (f.text || "").length;
            const info = el("span", "projFileInfo");
            info.append(el("strong", "", f.name), el("small", "", Math.max(1, Math.round(chars / 1000)) + " mil caracteres"));
            const del = iconButton("trash", "Quitar archivo", "c2Btn", function () {
                editing.files.splice(i, 1);
                paintFiles();
            });
            row.append(ic, info, del);
            fileList.appendChild(row);
        });
    }
    paintFiles();

    fileInput.addEventListener("change", async function () {
        const files = Array.from(this.files || []);
        this.value = "";
        for (const file of files) {
            if (editing.files.length >= 10) { toast("Máximo 10 archivos por proyecto."); break; }
            try {
                const text = await readProjectFile(file);
                if (text) {
                    editing.files.push({ name: file.name, text });
                    paintFiles();
                }
            } catch (e) {
                toast(e.message || "No pude leer " + file.name);
            }
        }
    });

    const actions = el("div", "projActions");
    const save = textButton(null, isNew ? "Crear proyecto" : "Guardar cambios", "c2Pill primary", doSave);
    actions.appendChild(save);

    form.append(nameLabel, instLabel, filesBox, actions);
    view.appendChild(form);

    if (!isNew) {
        // Chats del proyecto + empezar uno nuevo.
        const start = textButton("plus", "Nuevo chat en este proyecto", "c2Pill primary projStart", function () {
            setActive(editing.id);
            editing = null;
            showView("home");
        });
        view.insertBefore(start, form);

        const chatsBox = el("div", "projChats");
        chatsBox.appendChild(el("h3", "", "Chats del proyecto"));
        const chatList = el("div", "projChatList");
        chatsBox.appendChild(chatList);
        view.appendChild(chatsBox);
        paintProjectChats(chatList, editing.id);

        const del = textButton("trash", "Borrar proyecto", "c2Pill danger", async function () {
            if (!del.classList.contains("armed")) {
                del.classList.add("armed");
                del.querySelector(".lbl").textContent = "¿Seguro? Toca otra vez";
                setTimeout(() => {
                    del.classList.remove("armed");
                    del.querySelector(".lbl").textContent = "Borrar proyecto";
                }, 3000);
                return;
            }
            try {
                await apiJson("/api/projects/" + encodeURIComponent(editing.id), { method: "DELETE" });
                if (activeProject === editing.id) setActive(null, { keepChat: true });
                toast("Proyecto borrado. Sus chats se conservan.");
                editing = null;
                renderProjectList();
            } catch (e) {
                toast("No pude borrarlo.");
            }
        });
        view.appendChild(del);
    } else {
        setTimeout(() => name.focus(), 50);
    }

    async function doSave() {
        editing.name = name.value.trim();
        editing.instructions = inst.value.trim();
        if (!editing.name) { toast("Ponle un nombre al proyecto."); name.focus(); return; }
        save.disabled = true;
        try {
            await apiJson("/api/projects/" + encodeURIComponent(editing.id), {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(editing)
            });
            await loadProjects();
            toast(isNew ? "Proyecto creado." : "Cambios guardados.");
            const id = editing.id;
            editing = null;
            openProject(id);
        } catch (e) {
            toast(e.message || "No pude guardar el proyecto.");
        } finally {
            save.disabled = false;
        }
    }
}

async function paintProjectChats(box, id) {
    box.textContent = "";
    let chats = [];
    try {
        chats = (await JX.chats.list()).filter(c => c.projectId === id);
    } catch (e) {}
    if (!chats.length) {
        box.appendChild(el("div", "muted", "Aún no hay chats en este proyecto."));
        return;
    }
    chats.forEach(function (c) {
        const row = el("button", "projChatRow", c.title);
        row.type = "button";
        row.addEventListener("click", async function () {
            editing = null;
            await JX.chats.open(c.id);
        });
        box.appendChild(row);
    });
}

async function readProjectFile(file) {

    if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) {
        if (file.size > 5 * 1024 * 1024) throw new Error("El PDF es demasiado grande (máximo 5 MB).");
        if (!JX.fileToBase64) throw new Error("No puedo leer PDFs aquí.");
        toast("Leyendo " + file.name + "…");
        const data = await apiJson("/api/extract", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name: file.name, data: await JX.fileToBase64(file) })
        });
        return String(data.text || "").slice(0, 60000);
    }

    if (file.size > 300 * 1024) throw new Error(file.name + " es demasiado grande (máximo 300 KB).");
    const text = await file.text();
    if (text.includes("\u0000")) throw new Error(file.name + " no parece un archivo de texto.");
    return text.slice(0, 60000);
}

// ---------- Menú lateral: entrada "Proyectos" ----------

function addSidebarItem() {
    const nav = document.querySelector(".sidebar .sbNav");
    if (!nav || nav.querySelector('[data-view="projects"]')) return;
    const b = el("button", "sbItem");
    b.type = "button";
    b.dataset.view = "projects";
    const ic = el("span", "sbIcon");
    ic.appendChild(icon("folder"));
    b.append(ic, el("span", "sbLabel", "Proyectos"));
    b.addEventListener("click", function () {
        openProjectsView(null);
        if (window.JXSidebar && !window.matchMedia("(min-width: 900px)").matches) JXSidebar.close();
    });
    const memoryItem = nav.querySelector('[data-view="memory"]');
    nav.insertBefore(b, memoryItem ? memoryItem.nextSibling : null);
}
addSidebarItem();

// Al iniciar sesión se cargan los proyectos.
const baseAuth = JX.onAuth;
JX.onAuth = function () {
    if (baseAuth) baseAuth.apply(this, arguments);
    loadProjects();
    updateGreeting();
};
[1200, 4000].forEach(t => setTimeout(() => { loadProjects(); updateGreeting(); }, t));


/* =====================================================
   7. AJUSTES: mostrar razonamiento
===================================================== */

(function addSetting() {
    const settings = document.getElementById("settings");
    const saveBtn = settings && settings.querySelector(".save.primary");
    if (!saveBtn) return;
    const row = el("div", "adminToggle c2Setting");
    const label = el("label", "", "Mostrar el razonamiento de la IA");
    label.htmlFor = "showThinking";
    const sw = el("div", "switch");
    const input = el("input");
    input.type = "checkbox";
    input.id = "showThinking";
    input.checked = JX.showThinking();
    input.addEventListener("change", () => lsSet(SHOW_THINKING_KEY, input.checked));
    sw.append(input, el("span", "slider"));
    row.append(label, sw);
    settings.insertBefore(row, saveBtn);
})();

})();
