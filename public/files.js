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
    const frame = document.createElement("iframe");
    frame.setAttribute("sandbox", "allow-scripts");
    frame.srcdoc = html;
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

// "Guardar como PDF" del propio teléfono o computadora.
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
        // Respuestas cortas ("hola", "listo") no necesitan botones.
        if (String(full).trim().length < 160) return;
        const row = node("div", "fileRow");
        row.append(
            smallButton("⬇ Word", () => download("documento.docx", JXDocs.buildDocx(full), "application/vnd.openxmlformats-officedocument.wordprocessingml.document")),
            smallButton("⬇ PDF", () => printPdf(full)),
            smallButton("⬇ Texto", () => download("documento.txt", full, "text/plain;charset=utf-8"))
        );
        const csv = JXDocs.tablesToCsv(full);
        if (csv) row.append(smallButton("⬇ Excel", () => download("tabla.csv", csv, "text/csv;charset=utf-8")));
        body.parentNode.appendChild(row);
    };

    JX.codeBar = codeActions;

    // ---------- Imágenes ----------

    // "genera una imagen de...", "quiero una foto de...", "necesito un logo de...",
    // "puedes dibujar un gato", "imagen de un perro".
    const IMAGE_RE = /^\s*(?:jarvis[\s,]+)?(?:(?:por favor[\s,]+)?(?:puedes|podr[ií]as|quiero|quisiera|necesito|me\s+(?:haces|puedes\s+hacer|generas|creas))\s+(?:que\s+)?)?(?:genera(?:r|me)?|gen[eé]rame|crea(?:r|me)?|cr[eé]ame|haz(?:me)?|hacer|dibuja(?:r|me)?|dib[uú]jame|dise[nñ]a(?:r|me)?|una?)\s+(?:(?:una?\s+)?(?:imagen|foto|dibujo|ilustraci[oó]n|logo|logotipo|p[oó]ster|poster|wallpaper|fondo de pantalla)\b|(?<=dibuja\s|dibujar\s|dibújame\s|dibujame\s|diseña\s|diseñame\s))\s*(.*)$/i;

    async function createImage(command, prompt) {
        addMessage("user", command);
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
            link.download = "imagen-jarvis.jpg";
            body.append(img, link);
            speak("Aquí está tu imagen.");
        } catch (e) {
            body.textContent = e.message;
            speak(e.message);
        }
    }

    const base = processCommand;

    processCommand = function (text) {
        const m = text.match(IMAGE_RE);
        if (m && m[1].trim().length > 2) {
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
