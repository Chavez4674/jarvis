// =====================================================
// BÚSQUEDA WEB para respuestas con datos actuales.
//
// Proveedores oficiales (ambos tienen plan gratuito):
//   - Tavily: TAVILY_API_KEY   (https://tavily.com)
//   - Brave:  BRAVE_API_KEY    (https://brave.com/search/api)
// Si no hay ninguna clave, la función queda desactivada.
// =====================================================

const TIMEOUT_MS = 8000;
const MAX_RESULTS = 5;
const MAX_SNIPPET = 400;

function clip(text, max) {
    const t = String(text || "").replace(/\s+/g, " ").trim();
    return t.length > max ? t.slice(0, max - 1) + "…" : t;
}

function safeUrl(value) {
    try {
        const u = new URL(String(value));
        return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : "";
    } catch (e) {
        return "";
    }
}

function siteName(url) {
    try {
        return new URL(url).hostname.replace(/^www\./, "");
    } catch (e) {
        return "";
    }
}

function normalize(items) {
    const out = [];
    const seen = new Set();

    for (const item of items) {
        const url = safeUrl(item.url);
        if (!url || seen.has(url)) continue;
        seen.add(url);
        out.push({
            title: clip(item.title || siteName(url), 120),
            url,
            site: siteName(url),
            snippet: clip(item.snippet, MAX_SNIPPET)
        });
        if (out.length >= MAX_RESULTS) break;
    }

    return out;
}

function createSearch(env) {

    const tavilyKey = env.TAVILY_API_KEY;
    const braveKey = env.BRAVE_API_KEY;

    const provider = tavilyKey ? "tavily" : (braveKey ? "brave" : null);

    async function request(url, options) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
        try {
            const res = await fetch(url, { ...options, signal: controller.signal });
            if (!res.ok) {
                throw new Error("HTTP " + res.status);
            }
            return await res.json();
        } finally {
            clearTimeout(timer);
        }
    }

    async function run(query) {

        const q = clip(query, 300);

        if (provider === "tavily") {

            const base = env.SEARCH_BASE_URL || "https://api.tavily.com";

            const data = await request(base + "/search", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "Authorization": "Bearer " + tavilyKey
                },
                body: JSON.stringify({
                    query: q,
                    max_results: MAX_RESULTS,
                    search_depth: "basic"
                })
            });

            return normalize((data.results || []).map(r => ({
                title: r.title,
                url: r.url,
                snippet: r.content
            })));
        }

        if (provider === "brave") {

            const base = env.SEARCH_BASE_URL || "https://api.search.brave.com";

            const data = await request(
                base + "/res/v1/web/search?count=" + MAX_RESULTS +
                "&q=" + encodeURIComponent(q),
                {
                    headers: {
                        "Accept": "application/json",
                        "X-Subscription-Token": braveKey
                    }
                }
            );

            return normalize(((data.web && data.web.results) || []).map(r => ({
                title: r.title,
                url: r.url,
                snippet: r.description
            })));
        }

        return [];
    }

    return {
        enabled: Boolean(provider),
        provider,
        run
    };
}

module.exports = { createSearch };
