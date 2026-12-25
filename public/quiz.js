/* =====================================================
   CUESTIONARIOS con puntaje y repaso de errores.
   Se guarda en este dispositivo, separado por cuenta.
   Todo se pinta con textContent.
===================================================== */

window.JXQuiz = (function () {

    let box = null;
    let busy = false;

    function el(tag, cls, text) {
        const n = document.createElement(tag);
        if (cls) n.className = cls;
        if (text !== undefined) n.textContent = text;
        return n;
    }

    function key() {
        const u = typeof currentUser !== "undefined" ? currentUser : null;
        return "jarvis_quiz_" + ((u && u.email) || "invitado");
    }

    function load() {
        try {
            const d = JSON.parse(localStorage.getItem(key())) || {};
            return { history: d.history || [], missed: d.missed || [], last: d.last || null };
        } catch (e) {
            return { history: [], missed: [], last: null };
        }
    }

    function save(d) {
        try { localStorage.setItem(key(), JSON.stringify(d)); } catch (e) {}
    }

    function shuffle(list) {
        const a = list.slice();
        for (let i = a.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [a[i], a[j]] = [a[j], a[i]];
        }
        return a;
    }

    function close() {
        if (box) box.remove();
        box = null;
    }

    function screen(title) {
        close();
        box = el("div", "qzOverlay");
        box.setAttribute("role", "dialog");
        box.setAttribute("aria-modal", "true");
        box.setAttribute("aria-label", "Cuestionario");
        const card = el("div", "qzCard");
        const x = el("button", "qzClose", "✕");
        x.type = "button";
        x.setAttribute("aria-label", "Cerrar");
        x.addEventListener("click", close);
        card.append(x, el("h3", "", title));
        box.appendChild(card);
        document.body.appendChild(box);
        return card;
    }

    function button(text, onClick, cls) {
        const b = el("button", cls || "memBtn", text);
        b.type = "button";
        b.addEventListener("click", onClick);
        return b;
    }

    function run(topic, questions, review) {
        let i = 0;
        let score = 0;

        function show() {
            const q = questions[i];
            const card = screen((review ? "Repaso" : topic) + " · " + (i + 1) + " de " + questions.length);
            card.appendChild(el("p", "qzQuestion", q.q));
            const options = shuffle(q.options.map((text, n) => ({ text, ok: n === q.answer })));
            const buttons = options.map(function (o) {
                const b = button(o.text, function () { pick(o, b); }, "qzOption");
                card.appendChild(b);
                return b;
            });

            function pick(choice, chosen) {
                buttons.forEach((b, n) => {
                    b.disabled = true;
                    if (options[n].ok) b.classList.add("right");
                });
                const data = load();
                data.missed = data.missed.filter(m => m.q !== q.q);
                if (choice.ok) score++;
                else {
                    chosen.classList.add("wrong");
                    data.missed.unshift(Object.assign({ topic: q.topic || topic }, q));
                    data.missed = data.missed.slice(0, 40);
                }
                save(data);
                card.appendChild(el("p", "qzWhy", (choice.ok ? "¡Correcto! " : "No era esa. ") + q.why));
                card.appendChild(button(i + 1 < questions.length ? "Siguiente" : "Ver mi puntaje", function () {
                    i++;
                    if (i < questions.length) show(); else finish();
                }));
            }
        }

        function finish() {
            const data = load();
            if (!review) {
                data.history.unshift({ topic, score, total: questions.length, at: Date.now() });
                data.history = data.history.slice(0, 20);
                data.last = { topic, questions };
                save(data);
            }
            home("Sacaste " + score + " de " + questions.length);
        }

        show();
    }

    function home(title) {
        const data = load();
        const card = screen(title || "Mis cuestionarios");

        const form = el("form", "qzForm");
        const input = el("input");
        input.placeholder = "Tema nuevo (ej. fotosíntesis)";
        input.setAttribute("aria-label", "Tema");
        input.maxLength = 200;
        const go = el("button", "memBtn", "Crear");
        form.append(input, go);
        form.addEventListener("submit", function (e) {
            e.preventDefault();
            open(input.value);
        });
        card.appendChild(form);

        if (data.missed.length) {
            card.appendChild(button("Repasar lo que fallé (" + data.missed.length + ")", review));
        }
        if (data.last && typeof savePdf === "function") {
            card.appendChild(button("Último cuestionario en PDF", function () {
                savePdf(asText(data.last), "cuestionario");
            }));
        }
        if (data.history.length) {
            card.appendChild(el("h4", "", "Últimos puntajes"));
            const list = el("ul", "qzHistory");
            data.history.slice(0, 8).forEach(h =>
                list.appendChild(el("li", "", h.topic + " — " + h.score + "/" + h.total)));
            card.appendChild(list);
        }
    }

    function asText(last) {
        const letters = "abcd";
        const body = last.questions.map((q, n) =>
            (n + 1) + ". " + q.q + "\n" + q.options.map((o, i) => "   " + letters[i] + ") " + o).join("\n"));
        const answers = last.questions.map((q, n) => (n + 1) + ". " + letters[q.answer] + " — " + q.why);
        return "Cuestionario: " + last.topic + "\n\n" + body.join("\n\n") + "\n\nRespuestas\n" + answers.join("\n");
    }

    function review() {
        const missed = load().missed;
        if (!missed.length) return home("No tienes preguntas pendientes");
        run("Repaso", shuffle(missed).slice(0, 5), true);
    }

    async function open(topic) {
        const t = String(topic || "").trim();
        if (!t) return home();
        if (busy) return;
        busy = true;
        const card = screen("Preparando preguntas…");
        card.appendChild(el("p", "muted", t));
        const current = box;
        try {
            const res = await fetch("/api/quiz", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ topic: t })
            });
            const data = await res.json().catch(() => ({}));
            if (box !== current) return;                 // lo cerraron mientras cargaba
            if (!res.ok || !data.ok) {
                home(res.status === 401 ? "Inicia sesión para crear cuestionarios"
                    : data.error || "No se pudo crear el cuestionario");
                return;
            }
            run(data.topic, data.questions, false);
        } catch (e) {
            if (box === current) home("Revisa tu conexión e intenta de nuevo");
        } finally {
            busy = false;
        }
    }

    document.addEventListener("keydown", e => { if (e.key === "Escape") close(); });

    return { open, home, review, close };

})();
