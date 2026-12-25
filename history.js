// =====================================================
// HISTORIAL que se reenvía a la IA. La última respuesta con
// código o página viaja completa para poder editarla.
// =====================================================

const HAS_CODE = /```|<!doctype html|<html[\s>]/i;

function buildHistory(messages, { maxMessage, maxMessages, maxChars, maxCode }) {
    if (!Array.isArray(messages) || messages.length === 0) return null;

    const all = [];
    for (const m of messages) {
        if (!m || typeof m.content !== "string") return null;
        if (m.role !== "user" && m.role !== "assistant") return null;
        const text = m.content.trim();
        if (!text) continue;
        // Lo que escribe la persona se rechaza si es demasiado largo.
        if (m.role === "user" && text.length > maxMessage) return null;
        all.push({ role: m.role, content: text });
    }

    if (!all.length || all[all.length - 1].role !== "user") return null;

    let recent = all.slice(-maxMessages);
    while (recent.length > 1 && recent[0].role !== "user") recent = recent.slice(1);

    const code = recent.filter(m => m.role === "assistant" && HAS_CODE.test(m.content)).pop();
    recent = recent.map(m => ({
        role: m.role,
        content: m.content.slice(0, m === code ? maxCode : maxMessage),
        keep: m === code
    }));

    // El código no cuenta para el tope: si no, borraría la conversación que lo pidió.
    const size = () => recent.reduce((n, m) => n + (m.keep ? 0 : m.content.length), 0);
    while (recent.length > 1 && size() > maxChars) {
        recent = recent.slice(1);
        while (recent.length > 1 && recent[0].role !== "user") recent = recent.slice(1);
    }

    return recent.map(m => ({ role: m.role, content: m.content }));
}

// ¿La última respuesta de la IA fue una página web?
function lastWasPage(history) {
    const last = history.filter(m => m.role === "assistant").pop();
    return Boolean(last) && /```html|<!doctype html|<html[\s>]/i.test(last.content);
}

module.exports = { buildHistory, lastWasPage };
