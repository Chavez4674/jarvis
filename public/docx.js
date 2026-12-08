/* =====================================================
   Word (.docx) real y Excel (CSV), generados en el navegador.
   Sin librerías y sin gastar tokens ni servidor: convierte el
   texto de la respuesta (Markdown simple) en un archivo.
===================================================== */

(function (root) {

    const enc = new TextEncoder();

    // ---------- ZIP (sin compresión) ----------

    let crcTable = null;

    function crc32(bytes) {
        if (!crcTable) {
            crcTable = new Uint32Array(256);
            for (let n = 0; n < 256; n++) {
                let c = n;
                for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
                crcTable[n] = c >>> 0;
            }
        }
        let c = 0xFFFFFFFF;
        for (let i = 0; i < bytes.length; i++) c = crcTable[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
        return (c ^ 0xFFFFFFFF) >>> 0;
    }

    function zip(files) {

        const chunks = [];
        const central = [];
        let offset = 0;

        const u16 = n => [n & 255, (n >>> 8) & 255];
        const u32 = n => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];

        for (const f of files) {
            const name = enc.encode(f.name);
            const data = enc.encode(f.content);
            const crc = crc32(data);

            const local = new Uint8Array([
                0x50, 0x4B, 0x03, 0x04, ...u16(20), ...u16(0x0800), ...u16(0),
                ...u16(0), ...u16(0x21), ...u32(crc), ...u32(data.length),
                ...u32(data.length), ...u16(name.length), ...u16(0)
            ]);

            chunks.push(local, name, data);

            central.push(new Uint8Array([
                0x50, 0x4B, 0x01, 0x02, ...u16(20), ...u16(20), ...u16(0x0800),
                ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc),
                ...u32(data.length), ...u32(data.length), ...u16(name.length),
                ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(offset)
            ]), name);

            offset += local.length + name.length + data.length;
        }

        const centralSize = central.reduce((n, c) => n + c.length, 0);

        chunks.push(...central, new Uint8Array([
            0x50, 0x4B, 0x05, 0x06, ...u16(0), ...u16(0), ...u16(files.length),
            ...u16(files.length), ...u32(centralSize), ...u32(offset), ...u16(0)
        ]));

        return new Blob(chunks, {
            type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        });
    }

    // ---------- Texto → XML de Word ----------

    const esc = s => String(s)
        .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");

    function run(text, o = {}) {
        if (!text) return "";
        const rpr =
            (o.bold ? "<w:b/>" : "") +
            (o.italic ? "<w:i/>" : "") +
            (o.code ? '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/><w:shd w:val="clear" w:color="auto" w:fill="EEEEEE"/>' : "");
        return "<w:r>" + (rpr ? "<w:rPr>" + rpr + "</w:rPr>" : "") +
            '<w:t xml:space="preserve">' + esc(text) + "</w:t></w:r>";
    }

    // **negrita**, *cursiva* o _cursiva_, `código`
    function inline(text, base = {}) {
        let out = "";
        const re = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*\s][^*]*\*|_[^_\s][^_]*_)/g;
        let last = 0, m;
        while ((m = re.exec(text))) {
            out += run(text.slice(last, m.index), base);
            const t = m[0];
            if (t.startsWith("**")) out += run(t.slice(2, -2), { ...base, bold: true });
            else if (t.startsWith("`")) out += run(t.slice(1, -1), { ...base, code: true });
            else out += run(t.slice(1, -1), { ...base, italic: true });
            last = m.index + t.length;
        }
        return out + run(text.slice(last), base);
    }

    function para(inner, { style, indent, keepNext } = {}) {
        const ppr =
            (style ? '<w:pStyle w:val="' + style + '"/>' : "") +
            (keepNext ? "<w:keepNext/>" : "") +
            (indent ? '<w:ind w:left="' + indent + '" w:hanging="360"/>' : "");
        return "<w:p>" + (ppr ? "<w:pPr>" + ppr + "</w:pPr>" : "") + inner + "</w:p>";
    }

    const isRow = l => /^\s*\|.*\|\s*$/.test(l);
    const isSep = l => /^\s*\|[\s:|-]+\|\s*$/.test(l) && l.includes("-");
    const cells = l => l.trim().replace(/^\||\|$/g, "").split("|").map(c => c.trim());

    function table(rows) {
        const cols = Math.max(...rows.map(r => r.length));
        const border = ["top", "left", "bottom", "right", "insideH", "insideV"]
            .map(b => '<w:' + b + ' w:val="single" w:sz="4" w:space="0" w:color="888888"/>').join("");
        const width = Math.floor(9000 / cols);
        return "<w:tbl><w:tblPr><w:tblW w:w=\"0\" w:type=\"auto\"/><w:tblBorders>" + border +
            "</w:tblBorders></w:tblPr><w:tblGrid>" +
            ('<w:gridCol w:w="' + width + '"/>').repeat(cols) + "</w:tblGrid>" +
            rows.map((r, i) => "<w:tr>" +
                Array.from({ length: cols }, (_, c) =>
                    '<w:tc><w:tcPr><w:tcW w:w="' + width + '" w:type="dxa"/>' +
                    (i === 0 ? '<w:shd w:val="clear" w:color="auto" w:fill="E7E6E6"/>' : "") +
                    "</w:tcPr>" + para(inline(r[c] || "", i === 0 ? { bold: true } : {})) + "</w:tc>"
                ).join("") + "</w:tr>").join("") +
            "</w:tbl>" + para("");
    }

    function bodyXml(text) {

        const lines = String(text).replace(/\r/g, "").split("\n");
        const out = [];
        let i = 0;

        while (i < lines.length) {

            const line = lines[i];

            // Bloque de código
            if (/^\s*```/.test(line)) {
                i++;
                while (i < lines.length && !/^\s*```/.test(lines[i])) {
                    out.push(para(run(lines[i] || " ", { code: true }), { style: "Code" }));
                    i++;
                }
                i++;
                continue;
            }

            // Tabla
            if (isRow(line)) {
                const rows = [];
                while (i < lines.length && isRow(lines[i])) {
                    if (!isSep(lines[i])) rows.push(cells(lines[i]));
                    i++;
                }
                if (rows.length) out.push(table(rows));
                continue;
            }

            const h = line.match(/^\s{0,3}(#{1,6})\s+(.*)$/);
            const ul = line.match(/^(\s*)[-*•]\s+(.*)$/);
            const ol = line.match(/^(\s*)(\d+)[.)]\s+(.*)$/);

            if (h) {
                const level = Math.min(h[1].length, 3);
                out.push(para(inline(h[2].replace(/\*\*/g, "")), { style: "Heading" + level, keepNext: true }));
            } else if (ul) {
                out.push(para(run("•\t") + inline(ul[2]), { indent: 360 + Math.floor(ul[1].length / 2) * 360 }));
            } else if (ol) {
                out.push(para(run(ol[2] + ".\t") + inline(ol[3]), { indent: 360 + Math.floor(ol[1].length / 2) * 360 }));
            } else if (/^\s*>\s?/.test(line)) {
                out.push(para(inline(line.replace(/^\s*>\s?/, ""), { italic: true }), { indent: 360 }));
            } else if (/^\s*([-*_])\1{2,}\s*$/.test(line)) {
                out.push('<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="999999"/></w:pBdr></w:pPr></w:p>');
            } else if (line.trim()) {
                out.push(para(inline(line.trim())));
            }

            i++;
        }

        return out.join("");
    }

    const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';

    const STYLES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles ' + NS + '>' +
        '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/>' +
        '<w:sz w:val="22"/><w:lang w:val="es-SV"/></w:rPr></w:rPrDefault>' +
        '<w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' +
        '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>' +
        [[1, 32], [2, 28], [3, 24]].map(([n, sz]) =>
            '<w:style w:type="paragraph" w:styleId="Heading' + n + '"><w:name w:val="heading ' + n + '"/>' +
            '<w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/>' +
            '<w:pPr><w:keepNext/><w:spacing w:before="240" w:after="120"/><w:outlineLvl w:val="' + (n - 1) + '"/></w:pPr>' +
            '<w:rPr><w:b/><w:color w:val="1F3864"/><w:sz w:val="' + sz + '"/></w:rPr></w:style>').join("") +
        '<w:style w:type="paragraph" w:styleId="Code"><w:name w:val="Code"/><w:basedOn w:val="Normal"/>' +
        '<w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/><w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/></w:pPr>' +
        '<w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/><w:sz w:val="20"/></w:rPr></w:style>' +
        '</w:styles>';

    function buildDocx(text, title) {
        const doc = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ' + NS + '><w:body>' +
            bodyXml(text) +
            '<w:sectPr><w:pgSz w:w="12240" w:h="15840"/>' +
            '<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr>' +
            "</w:body></w:document>";

        return zip([
            {
                name: "[Content_Types].xml",
                content: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
                    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
                    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
                    '<Default Extension="xml" ContentType="application/xml"/>' +
                    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
                    '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
                    "</Types>"
            },
            {
                name: "_rels/.rels",
                content: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
                    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
                    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
                    "</Relationships>"
            },
            {
                name: "word/_rels/document.xml.rels",
                content: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
                    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
                    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
                    "</Relationships>"
            },
            { name: "word/styles.xml", content: STYLES },
            { name: "word/document.xml", content: doc }
        ]);
    }

    // ---------- Tablas Markdown → CSV (abre en Excel) ----------

    function tablesToCsv(text) {
        const rows = String(text).replace(/\r/g, "").split("\n")
            .filter(l => isRow(l) && !isSep(l))
            .map(cells);
        if (!rows.length) return "";
        const q = c => /[",\n;]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c;
        return "\uFEFF" + rows.map(r => r.map(c => q(c.replace(/\*\*|`/g, ""))).join(",")).join("\r\n");
    }

    const api = { buildDocx, tablesToCsv, bodyXml, zip };

    if (typeof module !== "undefined" && module.exports) module.exports = api;
    else root.JXDocs = api;

})(typeof window !== "undefined" ? window : globalThis);
