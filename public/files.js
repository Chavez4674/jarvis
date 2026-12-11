/* =====================================================
   Descargas (Word, PDF, texto, código), vista previa de
   páginas web e imágenes generadas.
===================================================== */

const EXTENSIONS = {
    html: "pagina.html", css: "estilos.css", javascript: "script.js", js: "script.js",
    python: "programa.py", py: "programa.py", java: "Main.java", sql: "consulta.sql",
    json: "datos.json", csv: "datos.csv", c: "programa.c", cpp: "programa.cpp",
    csharp: "Programa.cs", php: "script.php"
};

function download(name, content, type) {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function smallButton(label, onClick) {
    const b = node("button", "fileBtn", label);
    b.type = "button";
    b.addEventListener("click", onClick);
    return b;
}

// Botones de cada bloque de código (los llama renderMessageBody).
function codeActions(bar, lang, code) {
    const key = lang.toLowerCase();
    bar.appendChild(smallButton("Descargar", () =>
        download(EXTENSIONS[key] || "codigo.txt", code, "text/plain;charset=utf-8")));
    if (key === "html") {
        bar.appendChild(smallButton("Vista previa", () => preview(code)));
    }
}

// Aislada: puede ejecutar el JavaScript de la página (juegos, calculadoras),
// pero sin acceso a la app, a tu sesión ni a otras pestañas.
function preview(html) {
    const overlay = node("div", "previewBox");
    const close = smallButton("Cerrar vista previa", () => overlay.remove());
    const frame = window.JXPage ? JXPage.frame(html) : document.createElement("iframe");
    if (!window.JXPage) {
        frame.setAttribute("sandbox", "allow-scripts");
        frame.srcdoc = html;
    }
    overlay.append(close, frame);
    document.body.appendChild(overlay);
}

// El DOM se arma con textContent, así que innerHTML aquí es seguro.
function documentHtml(text) {
    const box = document.createElement("div");
    renderMessageBody(box, text);
    box.querySelectorAll(".codeBar").forEach(n => n.remove());
    return '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Documento</title><style>' +
        "body{font-family:Calibri,Arial,sans-serif;line-height:1.5;white-space:pre-wrap}" +
        ".msgTitle{font-weight:bold;font-size:16pt}table{border-collapse:collapse;white-space:normal}" +
        "th,td{border:1px solid #888;padding:4px 8px}pre{background:#f2f2f2;padding:8px;white-space:pre-wrap}" +
        "</style></head><body>" + box.innerHTML + "</body></html>";
}

// PDF directo (pdf.js, sin librerías). Si algo falla, se cae al
// "Guardar como PDF" del propio teléfono o computadora.
function savePdf(text, name) {
    try {
        download((name || "documento") + ".pdf", JXPdf.buildPdf(text), "application/pdf");
    } catch (e) {
        printPdf(text);
    }
}

function printPdf(text) {
    const frame = document.createElement("iframe");
    frame.style.cssText = "position:fixed;width:0;height:0;border:0";
    frame.srcdoc = documentHtml(text);
    frame.onload = () => {
        frame.contentWindow.print();
        setTimeout(() => frame.remove(), 60000);
    };
    document.body.appendChild(frame);
}

(function () {

    const decorate = window.JX && JX.decorate;

    window.JX = window.JX || {};
    JX.decorate = function (body, full) {
        if (decorate) decorate.apply(this, arguments);

        // Documento o página pedidos: tarjeta con descargas en vez del texto.
        const kind = fileActive() ? fileKind : null;
        fileKind = null;
        fileBody = null;
        if (kind === "page" && pageCard(body, full)) return;
        if (kind === "doc" && String(full).trim().length >= 160 && docCard(body, full)) return;
        if (kind) baseRender(body, full);   // no era un archivo: se muestra normal

        // Respuestas cortas ("hola", "listo") no necesitan botones.
        if (String(full).trim().length < 160) return;
        const row = node("div", "fileRow");
        row.append(
            smallButton("⬇ Word", () => download("documento.docx", JXDocs.buildDocx(full), "application/vnd.openxmlformats-officedocument.wordprocessingml.document")),
            smallButton("⬇ PDF", () => savePdf(full, "documento")),
            smallButton("⬇ Texto", () => download("documento.txt", full, "text/plain;charset=utf-8"))
        );
        const csv = JXDocs.tablesToCsv(full);
        if (csv) row.append(smallButton("⬇ Excel", () => download("tabla.csv", csv, "text/csv;charset=utf-8")));
        body.parentNode.appendChild(row);
    };

    // ---------- Tarjeta de archivo ----------
    // Cuando piden un documento o una página, el texto no se muestra en el
    // chat: se arma una tarjeta con los botones de descarga.

    const VERB = "(?:haz(?:me)?|hacer|crea(?:r|me)?|cr[eé]ame|genera(?:r|me)?|gen[eé]rame|escribe(?:me)?|escr[ií]beme|redacta(?:r|me)?|red[aá]ctame|elabora(?:r|me)?|elab[oó]rame|prepara(?:r|me)?|prep[aá]rame|arma(?:r|me)?|[aá]rmame|dise[nñ]a(?:r|me)?|dise[nñ]ame|necesito|quiero|quisiera|dame|d[aá]me|p[aá]same|programa(?:r|me)?|progr[aá]mame)";
    const DOC_RE = new RegExp("\\b" + VERB + "\\b[^.?!]{0,60}\\b(documento|informe|carta|ensayo|curr[ií]culum|cv|reporte|presentaci[oó]n|plantilla|contrato|monograf[ií]a|acta|oficio|memorando|cotizaci[oó]n|factura|word|pdf|excel)\\b|\\b(en|como|para)\\s+(word|pdf|excel|documento)\\b", "i");
    const PAGE_RE = new RegExp("\\b" + VERB + "\\b[^.?!]{0,60}\\b(p[aá]gina|sitio\\s+web|web|landing|html|app|aplicaci[oó]n|juego|calculadora|portafolio)\\b", "i");

    let fileKind = null;      // "doc" | "page" mientras se arma la respuesta
    let fileBody = null;
    let fileSince = 0;

    function detectKind(text) {
        const t = String(text || "");
        if (PAGE_RE.test(t)) return "page";
        if (DOC_RE.test(t)) return "doc";
        return null;
    }

    const baseAsk = askAI;
    askAI = function (text) {
        imgTurn = IMG_WORD.test(String(text || ""));
        imgTurnAt = Date.now();
        fileKind = detectKind(text);
        fileBody = null;
        fileSince = Date.now();
        return baseAsk.apply(this, arguments);
    };

    const fileActive = () => Boolean(fileKind) && Date.now() - fileSince < 5 * 60 * 1000;

    // Petición de imagen: mientras se crea no se lee nada (ni en español ni en
    // inglés); solo al terminar se dice "Imagen creada".
    const IMG_WORD = /\b(im[aá]genes?|fotos?|fotograf[ií]as?|dibuj\w*|ilustraci[oó]n|logo(tipo)?s?|[ií]cono|avatar|banner|sticker|portada|caricatura|retrato|p[oó]ster|poster|wallpaper)\b/i;
    let imgTurn = false;
    let imgTurnAt = 0;
    const imgTurnActive = () => imgTurn && Date.now() - imgTurnAt < 3 * 60 * 1000;

    JX.silentSpeech = () => fileActive() || imgTurnActive();

    // Mientras llega la respuesta, en vez del texto se muestra el avance.
    const baseRender = renderMessageBody;
    renderMessageBody = function (body, text) {
        if (fileActive() && body.isConnected && (!fileBody || fileBody === body)) {
            fileBody = body;
            const words = String(text).trim().split(/\s+/).filter(Boolean).length;
            body.textContent = (fileKind === "page" ? "Creando tu página… " : "Preparando tu documento… ") +
                words + " palabras";
            return;
        }
        return baseRender.apply(this, arguments);
    };

    const slug = (t, fallback) => (String(t || "").toLowerCase()
        .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40)) || fallback;

    function cardBox(icon, title, subtitle) {
        const box = node("div", "fileCard");
        const head = node("div", "fileCardHead");
        const iconBox = node("span", "fileCardIcon");
        const DOC = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/></svg>';
        const WEB = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>';
        iconBox.innerHTML = icon === "🌐" ? WEB : DOC;   // constantes fijas
        head.append(iconBox);
        const info = node("div", "fileCardInfo");
        info.append(node("strong", "", title), node("small", "", subtitle));
        head.append(info);
        box.append(head);
        return box;
    }

    function pageCard(body, full) {
        const m = full.match(/```html[^\n]*\n([\s\S]*?)(?:```|$)/i);
        if (!m) return false;
        const code = m[1].trim();
        const title = (code.match(/<title>([^<]{1,80})<\/title>/i) || [])[1] || "Página web";
        const intro = full.replace(/```html[^\n]*\n[\s\S]*?(?:```|$)/i, "").replace(/\n{3,}/g, "\n\n").trim();

        body.textContent = "";
        if (intro) {
            const p = node("div", "");
            baseRender(p, intro.slice(0, 500));
            body.append(p);
        }
        const box = cardBox("🌐", title, "Página web · " + Math.max(1, Math.round(code.length / 1024)) + " KB");
        const row = node("div", "fileRow");
        row.append(
            smallButton("👁 Vista previa", () => preview(code)),
            smallButton("⬇ Descargar", () => (window.JXPage ? JXPage.finalize(code) : Promise.resolve(code))
                .catch(() => code)
                .then(html => download(slug(title, "pagina") + ".html", html, "text/html;charset=utf-8"))),
            smallButton("Copiar código", e => copyText(code, e.currentTarget))
        );
        box.append(row);
        body.append(box);
        return true;
    }

    function docCard(body, full) {
        const heading = (full.match(/^\s{0,3}#{1,3}\s+(.+)$/m) || [])[1];
        const title = (heading || "Documento").replace(/[*_`]/g, "").trim().slice(0, 80);
        const words = full.trim().split(/\s+/).filter(Boolean).length;
        const name = slug(title, "documento");

        body.textContent = "";
        const box = cardBox("📄", title, "Documento · " + words + " palabras");
        const row = node("div", "fileRow");
        row.append(
            smallButton("⬇ Word", () => download(name + ".docx", JXDocs.buildDocx(full), "application/vnd.openxmlformats-officedocument.wordprocessingml.document")),
            smallButton("⬇ PDF", () => savePdf(full, name)),
            smallButton("⬇ Texto", () => download(name + ".txt", full, "text/plain;charset=utf-8"))
        );
        const csv = JXDocs.tablesToCsv(full);
        if (csv) row.append(smallButton("⬇ Excel", () => download(name + ".csv", csv, "text/csv;charset=utf-8")));

        const view = document.createElement("details");
        view.className = "fileView";
        view.append(node("summary", "", "Ver contenido"));
        const text = node("div", "");
        baseRender(text, full);
        view.append(text);

        box.append(row, view);
        body.append(box);
        return true;
    }

    JX.codeBar = codeActions;

    // ---------- Imágenes ----------

    // "genera una imagen de...", "quiero una foto de...", "necesito un logo de...",
    // "puedes dibujar un gato", "imagen de un perro".
    const IMAGE_RE = /^\s*(?:jarvis[\s,]+)?(?:(?:por favor[\s,]+)?(?:puedes|podr[ií]as|quiero|quisiera|necesito|me\s+(?:haces|puedes\s+hacer|generas|creas))\s+(?:que\s+)?)?(?:genera(?:r|me)?|gen[eé]rame|crea(?:r|me)?|cr[eé]ame|haz(?:me)?|hacer|dibuja(?:r|me)?|dib[uú]jame|dise[nñ]a(?:r|me)?|una?)\s+(?:(?:una?\s+)?(?:imagen|foto|fotograf[ií]a|dibujo|ilustraci[oó]n|logo|logotipo|[ií]cono|icon|avatar|banner|sticker|calcoman[ií]a|portada|caricatura|retrato|p[oó]ster|poster|wallpaper|fondo de pantalla|fondo)\b|(?<=dibuja\s|dibujar\s|dibújame\s|dibujame\s|diseña\s|diseñame\s))\s*(.*)$/i;

    const IMAGE_DONE = "Imagen creada. Aquí está.";

    async function createImage(command, prompt) {
        addMessage("user", command);
        cancelSpeech();   // mientras se crea la imagen no se lee nada
        const body = addMessage("jarvis", "Creando la imagen…");
        try {
            const res = await fetch("/api/image", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ prompt })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data.image) {
                throw new Error(data.error || "No pude crear la imagen.");
            }
            body.textContent = "";
            const img = node("img", "genImage");
            img.alt = prompt;
            img.onload = scrollMessages;
            img.src = data.image;
            const link = node("a", "fileBtn", "⬇ Descargar imagen");
            link.href = data.image;
            link.download = "imagen-jarvis." + (/image\/png/.test(data.image) ? "png" : "jpg");
            body.append(img, link);
            speak(IMAGE_DONE);
        } catch (e) {
            body.textContent = e.message;
            speak(e.message);
        }
    }

    // ---------- Imágenes pedidas a la IA en la conversación ----------
    // La IA responde con [[imagen: descripción en inglés]] y aquí se crea.
    const MARK_TEST = /\[\[\s*imagen\s*:/i;
    const MARK_SPLIT = /(\[\[\s*imagen\s*:[^\]]{3,600}\]\])/i;
    const genCache = new Map();
    let askedAt = 0;

    async function fetchImage(prompt) {
        if (genCache.has(prompt)) return genCache.get(prompt);
        const job = fetch("/api/image", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ prompt })
        }).then(async res => {
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data.image) throw new Error(data.error || "No pude crear la imagen.");
            return data.image;
        });
        genCache.set(prompt, job);
        job.catch(() => genCache.delete(prompt));
        return job;
    }

    function imageSlot(prompt) {
        const box = node("div", "genSlot");
        const run = async function () {
            if (box.dataset.state === "busy" || box.dataset.state === "done") return;
            box.dataset.state = "busy";
            box.textContent = "";
            box.append(node("div", "genWait", "Creando la imagen…"));
            try {
                const url = await fetchImage(prompt);
                box.textContent = "";
                const img = node("img", "genImage");
                img.alt = prompt;
                img.onload = () => typeof scrollMessages === "function" && scrollMessages();
                img.src = url;
                const link = node("a", "fileBtn", "⬇ Descargar imagen");
                link.href = url;
                link.download = "imagen-jarvis." + (/image\/png/.test(url) ? "png" : "jpg");
                box.append(img, link);
                box.dataset.state = "done";
                if (imgTurnActive()) speak(IMAGE_DONE);
            } catch (e) {
                box.dataset.state = "";
                box.textContent = "";
                box.append(node("small", "genErr", e.message), smallButton("Reintentar", run));
                if (imgTurnActive()) speak(e.message);
            }
        };
        box._run = run;
        box.append(smallButton("🎨 Crear imagen", run));
        return box;
    }

    function mountImageSlots(body) {
        const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
        const found = [];
        while (walker.nextNode()) if (MARK_TEST.test(walker.currentNode.nodeValue)) found.push(walker.currentNode);
        found.forEach(function (n) {
            const frag = document.createDocumentFragment();
            n.nodeValue.split(MARK_SPLIT).forEach(function (part) {
                const m = part.match(/^\[\[\s*imagen\s*:\s*([^\]]+)\]\]$/i);
                frag.append(m ? imageSlot(m[1].trim()) : document.createTextNode(part));
            });
            n.replaceWith(frag);
        });
    }

    const renderBase2 = renderMessageBody;
    renderMessageBody = function (body, text) {
        const out = renderBase2.apply(this, arguments);
        if (body && MARK_TEST.test(String(text || ""))) mountImageSlots(body);
        return out;
    };

    const askBase2 = askAI;
    askAI = function () {
        askedAt = Date.now();
        return askBase2.apply(this, arguments);
    };

    const decorateBase2 = JX.decorate;
    JX.decorate = function (body) {
        if (decorateBase2) decorateBase2.apply(this, arguments);
        // Solo en respuestas nuevas (no al abrir chats viejos) se crea sola.
        const msgs = document.querySelectorAll("#messages .message");
        const last = msgs[msgs.length - 1];
        if (body && last && last.contains(body) && Date.now() - askedAt < 3 * 60 * 1000) {
            const slots = body.querySelectorAll(".genSlot");
            slots.forEach(s => s._run && s._run());
            // Pidió una imagen pero la IA solo contestó con texto: se lee normal.
            if (imgTurnActive() && !slots.length) {
                imgTurn = false;
                const t = (body.innerText || "").trim();
                if (t) speak(t);
            }
        }
    };

    const base = processCommand;

    processCommand = function (text) {
        const m = text.match(IMAGE_RE);
        // Con un archivo o foto adjunta, la petición va a la IA junto con el adjunto.
        if (m && m[1].trim().length > 2 && !hook("hasAttachment")) {
            // "una imagen de un gato" → "un gato"
            return createImage(text, text.replace(/^\s*jarvis[\s,]+/i, "").replace(IMAGE_RE, "$1").replace(/^(de|del)\s+/i, ""));
        }
        // Documentos y páginas se escriben completos, no en formato de voz.
        if (/\b(documento|informe|carta|ensayo|curr[ií]culum|cv|reporte|presentaci[oó]n|word|pdf|excel|tabla|p[aá]gina|sitio web|landing|html|app|aplicaci[oó]n|juego|calculadora|c[oó]digo|script|programa)\b/i.test(text)) {
            inputVia = "text";
        }
        return base(text);
    };

})();
