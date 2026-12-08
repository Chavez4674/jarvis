/* =====================================================
   PDF real, generado en el navegador (sin librerías, sin
   gastar tokens ni servidor). Convierte el texto de la
   respuesta (Markdown simple) en un PDF con texto
   seleccionable: títulos, listas, tablas, código y citas.
   Usa las fuentes estándar de PDF (Helvetica y Courier),
   así que el archivo es muy liviano.
===================================================== */

(function (root) {

    // Anchos de Helvetica (1000 unidades por em) de los códigos 32 a 255.
    const WIDTHS = {"r":[278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584,761,556,556,222,556,333,1000,556,556,333,1000,667,333,1000,556,611,556,556,222,222,333,333,350,556,1000,333,1000,500,333,944,556,500,667,278,333,556,556,556,556,260,556,333,737,370,556,584,333,737,333,400,584,333,333,333,556,537,278,333,333,365,556,834,834,834,611,667,667,667,667,667,667,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,500,556,556,556,556,278,278,278,278,556,556,556,556,556,556,556,584,611,556,556,556,556,500,556,500],"b":[278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584,761,556,611,278,556,500,1000,556,556,333,1000,667,333,1000,611,611,611,611,278,278,500,500,350,556,1000,333,1000,556,333,944,611,500,667,278,333,556,556,556,556,280,556,333,737,370,556,584,333,737,333,400,584,333,333,333,611,556,278,333,333,365,556,834,834,834,611,722,722,722,722,722,722,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,556,556,556,556,556,278,278,278,278,611,611,611,611,611,611,611,584,611,611,611,611,611,556,611,556],"i":[278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584,761,556,556,222,556,333,1000,556,556,333,1000,667,333,1000,556,611,556,556,222,222,333,333,350,556,1000,333,1000,500,333,944,556,500,667,278,333,556,556,556,556,260,556,333,737,370,556,584,333,737,333,400,584,333,333,333,556,537,278,333,333,365,556,834,834,834,611,667,667,667,667,667,667,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,500,556,556,556,556,278,278,278,278,556,556,556,556,556,556,556,584,611,556,556,556,556,500,556,500],"bi":[278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584,761,556,611,278,556,500,1000,556,556,333,1000,667,333,1000,611,611,611,611,278,278,500,500,350,556,1000,333,1000,556,333,944,611,500,667,278,333,556,556,556,556,280,556,333,737,370,556,584,333,737,333,400,584,333,333,333,611,556,278,333,333,365,556,834,834,834,611,722,722,722,722,722,722,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,556,556,556,556,556,278,278,278,278,611,611,611,611,611,611,611,584,611,611,611,611,611,556,611,556]};

    const PAGE_W = 595.28, PAGE_H = 841.89, M = 56, CW = PAGE_W - 2 * M;
    const FOOT = 26;                       // espacio reservado al pie de página
    const FONT = { r: "F1", b: "F2", i: "F3", bi: "F4", c: "F5" };

    // ---------- Texto → códigos WinAnsi ----------

    const CP1252 = {
        "€": 128, "‚": 130, "ƒ": 131, "„": 132, "…": 133, "†": 134, "‡": 135, "ˆ": 136,
        "‰": 137, "Š": 138, "‹": 139, "Œ": 140, "Ž": 142, "‘": 145, "’": 146, "“": 147,
        "”": 148, "•": 149, "–": 150, "—": 151, "˜": 152, "™": 153, "š": 154, "›": 155,
        "œ": 156, "ž": 158, "Ÿ": 159
    };
    const SWAP = {
        "→": "->", "←": "<-", "↔": "<->", "≥": ">=", "≤": "<=", "≠": "!=", "−": "-",
        "≈": "~", "✓": "", "✔": "", "✅": "", "★": "*", "☆": "*", "▪": "-", "◦": "-",
        "\u00a0": " ", "\u2009": " ", "\u202f": " ", "\u200b": "", "\t": "    "
    };
    const DROP = /[\u{1F000}-\u{1FFFF}\u2190-\u21FF\u2300-\u23FF\u2600-\u27BF\u2B00-\u2BFF\uFE00-\uFE0F\u200D\u20E3\u0300-\u036F]/u;

    function toCodes(str) {
        const out = [];
        for (const ch of String(str)) {
            if (ch in SWAP) { for (const c of SWAP[ch]) out.push(c.charCodeAt(0)); continue; }
            const cp = ch.codePointAt(0);
            if ((cp >= 32 && cp <= 126) || (cp >= 160 && cp <= 255)) { out.push(cp); continue; }
            if (ch in CP1252) { out.push(CP1252[ch]); continue; }
            if (cp < 32 || DROP.test(ch)) continue;
            // Letra con acento fuera de Latin-1 (ā, ő...): su letra base.
            const base = ch.normalize("NFD")[0];
            out.push(base && base.charCodeAt(0) >= 32 && base.charCodeAt(0) <= 126 ? base.charCodeAt(0) : 63);
        }
        return out;
    }

    function cw(code, f, size) {
        if (f === "c") return 0.6 * size;
        const w = WIDTHS[f][code - 32];
        return (w === undefined ? 556 : w) * size / 1000;
    }

    const width = (codes, f, size) => codes.reduce((n, c) => n + cw(c, f, size), 0);

    // ---------- Markdown en línea → piezas con fuente ----------

    function mix(base, add) {
        const b = base.includes("b") || add === "b";
        const i = base.includes("i") || add === "i";
        return b && i ? "bi" : b ? "b" : i ? "i" : "r";
    }

    function runs(text, base) {
        text = String(text).replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, "$1 ($2)");
        const out = [];
        const re = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*\s][^*]*\*|_[^_\s][^_]*_)/g;
        let last = 0, m;
        while ((m = re.exec(text))) {
            if (m.index > last) out.push({ t: text.slice(last, m.index), f: base });
            const t = m[0];
            if (t.startsWith("**")) out.push({ t: t.slice(2, -2), f: mix(base, "b") });
            else if (t.startsWith("`")) out.push({ t: t.slice(1, -1), f: "c" });
            else out.push({ t: t.slice(1, -1), f: mix(base, "i") });
            last = m.index + t.length;
        }
        if (last < text.length) out.push({ t: text.slice(last), f: base });
        return out;
    }

    // Piezas → palabras y espacios (para poder cortar líneas).
    function tokens(rs) {
        const out = [];
        for (const r of rs) {
            const codes = toCodes(r.t);
            let cur = [];
            const flush = () => { if (cur.length) out.push({ codes: cur, f: r.f, sp: false }); cur = []; };
            for (const c of codes) {
                if (c === 32) { flush(); out.push({ codes: [32], f: r.f, sp: true }); }
                else cur.push(c);
            }
            flush();
        }
        return out;
    }

    function wrap(toks, size, maxW) {
        const lines = [];
        let cur = [], curW = 0;
        const push = () => {
            while (cur.length && cur[cur.length - 1].sp) curW -= cur.pop().w;
            lines.push({ p: cur, w: curW });
            cur = []; curW = 0;
        };
        for (const t of toks) {
            const w = width(t.codes, t.f, size);
            if (t.sp) { if (cur.length) { cur.push({ ...t, w }); curW += w; } continue; }
            if (curW + w <= maxW + 0.01) { cur.push({ ...t, w }); curW += w; continue; }
            if (cur.length) push();
            if (w <= maxW) { cur.push({ ...t, w }); curW = w; continue; }
            // Palabra más larga que la línea: se corta por letras.
            let part = [], pw = 0;
            for (const c of t.codes) {
                const x = cw(c, t.f, size);
                if (pw + x > maxW && part.length) {
                    cur = [{ codes: part, f: t.f, w: pw }]; curW = pw; push();
                    part = []; pw = 0;
                }
                part.push(c); pw += x;
            }
            cur = [{ codes: part, f: t.f, w: pw }]; curW = pw;
        }
        if (cur.length || !lines.length) push();
        return lines;
    }

    // ---------- Escritura de la página ----------

    const num = n => (Math.round(n * 100) / 100).toString();

    function pdfString(codes) {
        let s = "";
        for (const c of codes) {
            if (c === 40 || c === 41 || c === 92) s += "\\" + String.fromCharCode(c);
            else if (c < 32 || c > 126) s += "\\" + ("00" + c.toString(8)).slice(-3);
            else s += String.fromCharCode(c);
        }
        return "(" + s + ")";
    }

    function buildPdfBytes(text, title) {

        const pages = [];
        let page = null, y = 0;

        function newPage() { page = []; pages.push(page); y = PAGE_H - M; }
        function ensure(h) { if (!page || y - h < M + FOOT) newPage(); }
        const atTop = () => y >= PAGE_H - M - 0.5;

        function drawLine(line, x, size, lead, color, f0) {
            ensure(lead);
            y -= lead;
            const base = y + (lead - size) / 2 + size * 0.22;
            let px = x;
            if (color) page.push(color + " rg");
            for (const piece of line.p) {
                if (!piece.sp) {
                    page.push("BT /" + FONT[piece.f] + " " + num(size) + " Tf " + num(px) + " " + num(base) +
                        " Td " + pdfString(piece.codes) + " Tj ET");
                }
                px += piece.w;
            }
            if (color) page.push("0 g");
            return { pg: page, base };
        }

        function paragraph(rs, { size = 11, lead = 15.5, x = M, maxW = CW, color = null, after = 6 } = {}) {
            const lines = wrap(tokens(rs), size, maxW);
            let first = null;
            lines.forEach((l, k) => {
                // Evita una línea suelta al final de la página.
                if (k === 0 && lines.length > 1) ensure(lead * 2);
                const pos = drawLine(l, x, size, lead, color);
                if (!first) first = pos;
            });
            y -= after;
            return first;
        }

        function heading(textLine, level) {
            const size = [0, 20, 16, 13][level], lead = size * 1.3;
            if (!atTop()) y -= level === 1 ? 10 : 8;
            ensure(lead + 44);
            const lines = wrap(tokens(runs(textLine.replace(/\*\*/g, ""), "b")), size, CW);
            lines.forEach(l => drawLine(l, M, size, lead, "0.12 0.22 0.39"));
            if (level === 1) {
                y -= 2;
                page.push("0.75 G 0.8 w " + num(M) + " " + num(y) + " m " + num(M + CW) + " " + num(y) + " l S 0 G");
                y -= 5;
            } else y -= 4;
        }

        function codeBlock(codeLines) {
            const size = 9, lead = 12, pad = 5;
            const maxW = CW - 2 * pad;
            y -= 2;
            for (const raw of codeLines) {
                const wrapped = wrap([{ codes: toCodes(raw), f: "c", sp: false }], size, maxW);
                for (const l of wrapped) {
                    ensure(lead);
                    page.push("0.945 g " + num(M) + " " + num(y - lead) + " " + num(CW) + " " + num(lead) + " re f 0 g");
                    drawLine(l, M + pad, size, lead);
                }
            }
            y -= 8;
        }

        function table(rows) {
            const cols = Math.max(...rows.map(r => r.length));
            const size = 9.5, lead = 12.5, pad = 4;
            const cell = rows.map((r, ri) => Array.from({ length: cols }, (_, c) =>
                tokens(runs(r[c] || "", ri === 0 ? "b" : "r"))));

            const nat = new Array(cols).fill(0), min = new Array(cols).fill(0);
            cell.forEach(r => r.forEach((toks, c) => {
                const total = toks.reduce((n, t) => n + width(t.codes, t.f, size), 0);
                const word = toks.reduce((n, t) => t.sp ? n : Math.max(n, width(t.codes, t.f, size)), 0);
                nat[c] = Math.max(nat[c], total + 2 * pad);
                min[c] = Math.max(min[c], Math.min(word, 80) + 2 * pad);
            }));

            let colW;
            const sumNat = nat.reduce((a, b) => a + b, 0);
            const sumMin = min.reduce((a, b) => a + b, 0);
            if (sumNat <= CW) colW = nat;
            else if (sumMin >= CW) colW = min.map(w => w * CW / sumMin);
            else {
                const extra = CW - sumMin, want = sumNat - sumMin;
                colW = min.map((w, c) => w + (nat[c] - min[c]) * extra / want);
            }

            y -= 2;
            cell.forEach((r, ri) => {
                const wrapped = r.map((toks, c) => wrap(toks, size, colW[c] - 2 * pad));
                const h = Math.max(...wrapped.map(l => l.length)) * lead + 2 * pad;
                ensure(Math.min(h, PAGE_H - 2 * M - FOOT));
                const top = y;
                let x = M;
                wrapped.forEach((lines, c) => {
                    if (ri === 0) page.push("0.906 g " + num(x) + " " + num(top - h) + " " + num(colW[c]) + " " + num(h) + " re f 0 g");
                    page.push("0.55 G 0.5 w " + num(x) + " " + num(top - h) + " " + num(colW[c]) + " " + num(h) + " re S 0 G");
                    y = top - pad;
                    lines.forEach(l => drawLine(l, x + pad, size, lead));
                    x += colW[c];
                });
                y = top - h;
            });
            y -= 10;
        }

        // ---------- Recorrido del Markdown ----------

        const isRow = l => /^\s*\|.*\|\s*$/.test(l);
        const isSep = l => /^\s*\|[\s:|-]+\|\s*$/.test(l) && l.includes("-");
        const cells = l => l.trim().replace(/^\||\|$/g, "").split("|").map(c => c.trim());

        const lines = String(text).replace(/\r/g, "").split("\n");
        let docTitle = "";
        newPage();

        for (let i = 0; i < lines.length;) {
            const line = lines[i];

            if (/^\s*```/.test(line)) {
                const code = [];
                i++;
                while (i < lines.length && !/^\s*```/.test(lines[i])) code.push(lines[i++]);
                i++;
                codeBlock(code.length ? code : [" "]);
                continue;
            }

            if (isRow(line)) {
                const rows = [];
                while (i < lines.length && isRow(lines[i])) {
                    if (!isSep(lines[i])) rows.push(cells(lines[i]));
                    i++;
                }
                if (rows.length) table(rows);
                continue;
            }

            const h = line.match(/^\s{0,3}(#{1,6})\s+(.*)$/);
            const ul = line.match(/^(\s*)[-*•]\s+(.*)$/);
            const ol = line.match(/^(\s*)(\d+)[.)]\s+(.*)$/);

            if (h) {
                if (!docTitle) docTitle = h[2].replace(/[*_`]/g, "");
                heading(h[2], Math.min(h[1].length, 3));
            } else if (ul || ol) {
                const depth = Math.floor((ul ? ul[1] : ol[1]).length / 2);
                const x = M + 8 + depth * 16;
                const mark = ul ? [149] : toCodes(ol[2] + ".");
                const first = paragraph(runs(ul ? ul[2] : ol[3], "r"), { x: x + 16, maxW: CW - (x - M) - 16, after: 3 });
                // La viñeta o el número va en la primera línea del ítem.
                first.pg.push("BT /" + FONT.r + " 11 Tf " + num(x) + " " + num(first.base) + " Td " + pdfString(mark) + " Tj ET");
            } else if (/^\s*>\s?/.test(line)) {
                const quote = [];
                while (i < lines.length && /^\s*>\s?/.test(lines[i])) quote.push(lines[i++].replace(/^\s*>\s?/, ""));
                const top = y, pg = page;
                paragraph(runs(quote.join(" "), "i"), { x: M + 14, maxW: CW - 14, color: "0.33 0.33 0.33", after: 6 });
                if (pg === page) pg.push("0.75 G 2 w " + num(M + 4) + " " + num(top) + " m " + num(M + 4) + " " + num(y + 6) + " l S 0 G 1 w");
                continue;
            } else if (/^\s*([-*_])\1{2,}\s*$/.test(line)) {
                y -= 4; ensure(8);
                page.push("0.75 G 0.8 w " + num(M) + " " + num(y) + " m " + num(M + CW) + " " + num(y) + " l S 0 G");
                y -= 8;
            } else if (line.trim()) {
                paragraph(runs(line.trim(), "r"));
            } else if (!atTop()) {
                y -= 3;
            }
            i++;
        }

        // ---------- Pie de página ----------

        pages.forEach((p, k) => {
            const label = toCodes("Página " + (k + 1) + " de " + pages.length);
            const w = width(label, "r", 8);
            p.push("0.55 g BT /F1 8 Tf " + num((PAGE_W - w) / 2) + " " + num(M - 8) + " Td " + pdfString(label) + " Tj ET 0 g");
        });

        // ---------- Objetos del PDF ----------

        const objs = [];                                  // objs[n] = texto del objeto n+1
        const add = s => objs.push(s) && objs.length;
        const first = 10;                                  // primer objeto de página

        add("<< /Type /Catalog /Pages 2 0 R >>");
        add("<< /Type /Pages /Count " + pages.length + " /Kids [" +
            pages.map((_, k) => (first + 2 * k) + " 0 R").join(" ") + "] >>");
        ["Helvetica", "Helvetica-Bold", "Helvetica-Oblique", "Helvetica-BoldOblique", "Courier"].forEach(n =>
            add("<< /Type /Font /Subtype /Type1 /BaseFont /" + n + " /Encoding /WinAnsiEncoding >>"));
        const d = new Date(), p2 = n => ("0" + n).slice(-2);
        const stamp = "D:" + d.getFullYear() + p2(d.getMonth() + 1) + p2(d.getDate()) + p2(d.getHours()) + p2(d.getMinutes()) + p2(d.getSeconds());
        add("<< /Title " + pdfString(toCodes((title || docTitle || "Documento").trim())) + " /Producer (JARVIS) /Creator (JARVIS) /CreationDate (" + stamp + ") >>");
        add("<< /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R /F4 6 0 R /F5 7 0 R >> >>");

        pages.forEach((p, k) => {
            const stream = p.join("\n");
            add("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + PAGE_W + " " + PAGE_H + "] /Resources 9 0 R /Contents " + (first + 2 * k + 1) + " 0 R >>");
            add("<< /Length " + stream.length + " >>\nstream\n" + stream + "\nendstream");
        });

        let out = "%PDF-1.4\n";
        const offsets = [];
        objs.forEach((o, n) => { offsets.push(out.length); out += (n + 1) + " 0 obj\n" + o + "\nendobj\n"; });
        const xref = out.length;
        out += "xref\n0 " + (objs.length + 1) + "\n0000000000 65535 f \n" +
            offsets.map(o => ("0000000000" + o).slice(-10) + " 00000 n \n").join("") +
            "trailer\n<< /Size " + (objs.length + 1) + " /Root 1 0 R /Info 8 0 R >>\nstartxref\n" + xref + "\n%%EOF";

        // Todo el archivo es ASCII (los acentos van en octal), un byte por carácter.
        const bytes = new Uint8Array(out.length);
        for (let k = 0; k < out.length; k++) bytes[k] = out.charCodeAt(k) & 255;
        return bytes;
    }

    function buildPdf(text, title) {
        return new Blob([buildPdfBytes(text, title)], { type: "application/pdf" });
    }

    const api = { buildPdf, buildPdfBytes };

    if (typeof module !== "undefined" && module.exports) module.exports = api;
    else root.JXPdf = api;

})(typeof window !== "undefined" ? window : globalThis);
