// =====================================================
// EXTRACCIÓN DE TEXTO DE PDF (para "pregúntale a tu documento")
// Usa pdfjs-dist (versión actual, con isEvalSupported desactivado).
// Solo se lee el texto; no se dibuja nada.
// =====================================================

const MAX_PAGES = 60;
const MAX_CHARS = 20000;
const TIMEOUT_MS = 25000;

let pdfjsPromise = null;

function loadPdfjs() {
    if (!pdfjsPromise) {
        pdfjsPromise = import("pdfjs-dist/legacy/build/pdf.mjs");
    }
    return pdfjsPromise;
}

async function extractPdfText(buffer) {

    // Un PDF de verdad empieza con %PDF.
    if (buffer.length < 8 || buffer.slice(0, 5).toString("latin1") !== "%PDF-") {
        const error = new Error("El archivo no parece un PDF.");
        error.code = "NOT_PDF";
        throw error;
    }

    const pdfjs = await loadPdfjs();

    const task = pdfjs.getDocument({
        data: new Uint8Array(buffer),
        isEvalSupported: false,
        useSystemFonts: false,
        disableFontFace: true,
        useWorkerFetch: false,
        verbosity: 0
    });

    let timer;

    const work = (async () => {

        const pdf = await task.promise;
        const pages = Math.min(pdf.numPages, MAX_PAGES);

        let text = "";

        for (let i = 1; i <= pages && text.length < MAX_CHARS; i++) {
            const page = await pdf.getPage(i);
            const content = await page.getTextContent();
            const line = content.items.map(it => it.str || "").join(" ");
            text += line.replace(/[ \t]+/g, " ").trim() + "\n\n";
        }

        const total = pdf.numPages;
        text = text.replace(/\n{3,}/g, "\n\n").trim();

        const truncated = text.length > MAX_CHARS || total > pages;

        return {
            text: text.slice(0, MAX_CHARS),
            pages: total,
            truncated
        };
    })();

    const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => {
            const error = new Error("El PDF tardó demasiado en leerse.");
            error.code = "TIMEOUT";
            reject(error);
        }, TIMEOUT_MS);
    });

    try {
        return await Promise.race([work, timeout]);
    } finally {
        clearTimeout(timer);
        try { await task.destroy(); } catch (e) { /* ya cerrado */ }
    }
}

module.exports = { extractPdfText, MAX_CHARS };
