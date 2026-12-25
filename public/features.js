/* =====================================================
   Resumen del día, recordatorios y modo estudio.
   Envuelve processCommand: lo que no es de aquí sigue igual.
===================================================== */

(function () {

    const base = processCommand;

    function load(key, fallback) {
        try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch (e) { return fallback; }
    }
    function store(key, value) {
        try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
    }

    // minúsculas, sin acentos, conservando los ":" de las horas
    function plain(text) {
        return String(text).toLowerCase()
            .normalize("NFD").replace(/[̀-ͯ]/g, "")
            .replace(/\b([ap])\.\s?m\.?/g, "$1m")
            .replace(/[¿?¡!,;]/g, " ")
            .replace(/\.(?!\d)/g, " ")
            .replace(/\s+/g, " ").trim();
    }

    // ---------- Recordatorios ----------

    let reminders = load("jarvis_reminders", []);
    if (!Array.isArray(reminders)) reminders = [];

    const NUM = { un: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, diez: 10, quince: 15, veinte: 20, treinta: 30, media: 0.5 };
    const IN_RE = /\b(?:en|de|dentro de) (\d+|un|una|dos|tres|cuatro|cinco|diez|quince|veinte|treinta|media) (segundos?|minutos?|horas?)\b/;
    const AT_RE = /\b(manana )?a las? (\d{1,2})(?::(\d{2})| y (media|cuarto))?(?: ?(am|pm|de la manana|de la tarde|de la noche))?( manana)?\b/;

    function parseReminder(t, now) {
        if (!/\b(recuerdame|recordarme|alarma|temporizador|avisame|despiertame)\b/.test(t)) return null;

        let when, match;

        if ((match = t.match(IN_RE))) {
            const n = NUM[match[1]] || Number(match[1]);
            const unit = match[2][0] === "s" ? 1000 : match[2][0] === "m" ? 60000 : 3600000;
            when = now + n * unit;
        } else if ((match = t.match(AT_RE))) {
            let hour = Number(match[2]);
            const minute = match[3] ? Number(match[3]) : match[4] === "media" ? 30 : match[4] ? 15 : 0;
            const part = match[5] || "";
            const tomorrow = Boolean(match[1] || match[6]);
            if (hour > 23 || minute > 59) return null;
            if (/pm|tarde|noche/.test(part) && hour < 12) hour += 12;
            if (/am|de la manana/.test(part) && hour === 12) hour = 0;

            const date = new Date(now);
            date.setHours(hour, minute, 0, 0);
            if (tomorrow) {
                date.setDate(date.getDate() + 1);
            } else {
                // Sin "am/pm": la próxima vez que el reloj marque esa hora.
                if (date.getTime() <= now && !part && hour < 12) date.setHours(hour + 12);
                if (date.getTime() <= now) { date.setDate(date.getDate() + 1); date.setHours(hour); }
            }
            when = date.getTime();
        } else {
            return null;
        }

        const label = t.replace(match[0], " ")
            .replace(/\b(jarvis|recuerdame|recordarme|avisame|despiertame|pon|ponme|crea|una?|alarma|temporizador|recordatorio|por favor|manana)\b/g, " ")
            .replace(/\s+/g, " ").trim()
            .replace(/^(que|de|para) /, "");

        return { when, label: label || "es la hora" };
    }

    function clock(when) {
        return new Date(when).toLocaleString("es-SV", { weekday: "long", hour: "numeric", minute: "2-digit" });
    }

    function checkReminders() {
        const now = Date.now();
        const due = reminders.filter(r => r.when <= now);
        if (!due.length) return;

        reminders = reminders.filter(r => r.when > now);
        store("jarvis_reminders", reminders);
        due.forEach(r => { if (window.JXRemind) JXRemind.remove(r.id); });

        const text = "Recordatorio: " + due.map(r => r.label).join(". ") + ".";
        answer(text);
        if (navigator.vibrate) navigator.vibrate([300, 150, 300]);
        if (window.Notification && Notification.permission === "granted" && navigator.serviceWorker) {
            navigator.serviceWorker.ready
                .then(reg => reg.showNotification("JARVIS", { body: text, icon: "icon-any-192.png" }))
                .catch(() => {});
        }
    }

    setInterval(checkReminders, 5000);

    // ---------- Comandos ----------

    function local(text, reply) {
        addMessage("user", text);
        answer(reply);
    }

    // Muestra lo que dijo el usuario, pero manda a la IA la instrucción completa.
    function ai(text, prompt) {
        currentCommand = text;
        hook("decorateUser", addMessage("user", text));
        askAI(prompt);
    }

    processCommand = function (text) {
        const t = plain(text);
        let m;

        const reminder = parseReminder(t, Date.now());
        if (reminder) {
            // Recupera acentos y eñes del texto original.
            const original = {};
            (String(text).toLowerCase().match(/\p{L}+/gu) || []).forEach(w => { original[plain(w)] = w; });
            reminder.label = reminder.label.split(" ").map(w => original[w] || w).join(" ");
            reminder.id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
            reminders.push(reminder);
            store("jarvis_reminders", reminders);
            if (window.JXRemind) JXRemind.upsert(reminder);
            if (window.Notification && Notification.permission === "default") {
                Notification.requestPermission();
            }
            return local(text, "Listo. Te aviso el " + clock(reminder.when) + ": " + reminder.label +
                ". Si activaste los avisos push en Ajustes, sonará aunque cierres la app.");
        }

        if (/^(jarvis )?(mis recordatorios|que recordatorios tengo|ver recordatorios)$/.test(t)) {
            return local(text, reminders.length
                ? reminders.slice().sort((a, b) => a.when - b.when).map(r => clock(r.when) + ": " + r.label).join(". ") + "."
                : "No tienes recordatorios.");
        }

        if (/^(jarvis )?(borra|elimina|cancela) (mis |los |todos los |todas las )?(recordatorios|alarmas)$/.test(t)) {
            reminders = [];
            store("jarvis_reminders", reminders);
            if (window.JXRemind) JXRemind.clear();
            return local(text, "Borré tus recordatorios.");
        }

        if ((m = t.match(/^mi ciudad es (.{2,40})$/))) {
            store("jarvis_city", m[1]);
            return local(text, "Anotado. Usaré " + m[1] + " para el clima.");
        }

        if (/^(jarvis )?(buenos dias|resumen del dia|dame (el|mi) resumen( del dia)?)( jarvis)?$/.test(t)) {
            return ai(text, "Buenos días. Dame mi resumen del día, breve: la fecha, el clima de hoy en " +
                load("jarvis_city", "San Salvador") + " y tres noticias de hoy de El Salvador. " +
                "Si no puedes consultar las noticias, dilo.");
        }

        if (/^(jarvis )?(repasar?|repasemos) (lo que falle|mis errores)$/.test(t)) {
            if (window.JXQuiz) return JXQuiz.review();
        }

        if (/^(jarvis )?(mis cuestionarios|mis puntajes)$/.test(t)) {
            if (window.JXQuiz) return JXQuiz.home();
        }

        if (/\b(hazme un (cuestionario|examen|quiz)|modo estudio|preguntame sobre)\b/.test(t)) {
            if (hook("hasAttachment")) {
                return ai(text, text + ". Escribe 5 preguntas numeradas sobre el documento o la foto, " +
                    "sin las respuestas. Cuando conteste, corrígeme una por una.");
            }
            // Escrito: cuestionario con puntaje en pantalla. Por voz sigue hablado.
            if (window.JXQuiz && inputVia !== "voice") {
                const topic = String(text).replace(/^.*?(cuestionario|examen|quiz|modo estudio|preg[uú]ntame sobre)\s*(de|sobre)?\s*/i, "");
                return JXQuiz.open(topic);
            }
            // Por voz, las respuestas no deben exigir decir "Jarvis".
            if (inputVia === "voice") autoListen = true;
            return ai(text, text + ". Hazme un cuestionario de 5 preguntas, de una en una. " +
                "Espera mi respuesta, corrígela brevemente y pasa a la siguiente. Al final dame la nota.");
        }

        return base(text);
    };

    window.parseReminder = parseReminder;

    // ---------- Borrar cuenta y privacidad ----------

    const anchor = document.getElementById("clearHistoryBtn");

    if (anchor) {
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "save";
        remove.style.marginTop = "9px";
        remove.textContent = "Borrar mi cuenta";

        remove.addEventListener("click", async function () {
            if (!confirm("Se borrarán tu cuenta, tus chats y tus datos de este dispositivo. ¿Continuar?")) return;
            try {
                const res = await fetch("/api/account", { method: "DELETE" });
                const data = await res.json().catch(() => ({}));
                if (!res.ok) return alert(data.error || "Inicia sesión para borrar tu cuenta.");
                Object.keys(localStorage)
                    .filter(k => k.startsWith("jarvis"))
                    .forEach(k => localStorage.removeItem(k));
                location.reload();
            } catch (e) {
                alert("No se pudo borrar la cuenta. Revisa tu conexión.");
            }
        });

        const link = document.createElement("a");
        link.href = "privacidad.html";
        link.textContent = "Política de privacidad";
        link.style.cssText = "display:block;margin-top:10px;color:inherit;text-align:center";

        anchor.after(remove, link);
    }

})();
