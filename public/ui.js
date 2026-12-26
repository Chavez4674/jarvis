/* =====================================================
   INTERFAZ: pestañas, esfera de puntos y memoria
===================================================== */

function showView(name){

    document.querySelectorAll(".view").forEach(
        v => v.classList.toggle("active", v.id === "view-"+name)
    );

    document.querySelectorAll("nav button").forEach(
        b => b.classList.toggle("active", b.dataset.view === name)
    );

    if(name === "memory") renderMemory();

    if(name === "history") hook("renderHistory");

}


// La barra de escritura ya está siempre visible: solo se enfoca.
function toggleWrite(){

    $("writeRow").classList.add("show");
    $("input").focus();

}


function newChat(){

    // Cancela la respuesta en curso y empieza de cero.
    aiRequestId++;
    if(aiAbort) aiAbort.abort();
    if(window.speechSynthesis) beginSpeechReset();

    chatHistory = [];

    hook("resetChat");

    document.querySelectorAll(".message").forEach(m => m.remove());
    document.body.classList.remove("chat","thinking");
    showTyping(false);
    setState("JARVIS","Toca el micrófono o escribe");
    showView("home");

}


function beginSpeechReset(){

    finishSpeech(beginSpeech());

}


function updateGreeting(){

    const hour = new Date().getHours();

    const part =
        hour < 5 ? "Buenas noches" :
        hour < 12 ? "Buenos días" :
        hour < 19 ? "Buenas tardes" :
        "Buenas noches";

    // Tu nombre guardado o, si no, el de tu cuenta de Google (claude2.js).
    const name =
        recall("userName") ||
        (window.JX && JX.greetingName ? JX.greetingName() : "");

    $("greeting").textContent =
        part + (name ? ", " + name : "");

}


function renderMemory(){

    const list = $("memoryList");

    list.textContent = "";

    Object.keys(memory).forEach(function(key){

        const row = document.createElement("div");
        row.className = "card row memItem";

        const text = document.createElement("span");
        text.textContent =
            (key === "userName" ? "Tu nombre: " : "") + memory[key];

        const del = document.createElement("button");
        del.innerHTML = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
        del.className = "memDel";
        del.setAttribute("aria-label","Borrar");
        del.onclick = function(){
            delete memory[key];
            safeSet("jarvis_memory",memory);
            updateMemory();
            renderMemory();
            updateGreeting();
        };

        row.append(text,del);
        list.appendChild(row);

    });

}


// Al primer mensaje del usuario, la pantalla pasa a modo chat.
new MutationObserver(function(){

    if(document.querySelector(".message.user")){
        document.body.classList.add("chat");
    }

}).observe($("messages"),{ childList:true });


/* ---------- Esfera de puntos ---------- */

(function(){

    const canvas = $("orb");
    const ctx = canvas.getContext("2d");
    const COUNT = 700;
    const points = [];

    // Reparto uniforme sobre la esfera (espiral de Fibonacci).
    for(let i = 0; i < COUNT; i++){
        const y = 1 - (i / (COUNT - 1)) * 2;
        const r = Math.sqrt(1 - y * y);
        const a = i * Math.PI * (3 - Math.sqrt(5));
        points.push([Math.cos(a) * r, y, Math.sin(a) * r]);
    }

    const still =
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const now = { wave: .008, spin: .22, breathe: .01 };
    let angle = 0, last = 0;

    function draw(time){

        const size = canvas.clientWidth;

        if(size){

            const px = Math.round(size * (window.devicePixelRatio || 1));

            if(canvas.width !== px){
                canvas.width = canvas.height = px;
            }

            const state = document.body.classList;
            const t = still ? 0 : time / 1000;

            // La esfera reacciona según lo que hace JARVIS: al escuchar
            // respira, al pensar gira rápido y al hablar vibra como una voz.
            const mode =
                state.contains("speaking") ? "speaking" :
                state.contains("thinking") ? "thinking" :
                state.contains("listening") ? "listening" : "idle";
            const goal = {
                idle:      { wave: .008, spin: .22, breathe: .01 },
                listening: { wave: .05,  spin: .35, breathe: .09 },
                thinking:  { wave: .07,  spin: 2.2, breathe: .02 },
                speaking:  { wave: .2,   spin: .5,  breathe: .05 }
            }[mode];

            // Cambia poco a poco, sin saltos.
            const dt = last ? Math.min(.05, (time - last) / 1000) : 0;
            last = time;
            for(const key in now) now[key] += (goal[key] - now[key]) * Math.min(1, dt * 5);
            if(!still) angle += dt * now.spin;

            const voice = mode === "speaking"
                ? .55 + .45 * Math.abs(Math.sin(t * 9) * Math.sin(t * 3.7))
                : 1;
            const wave = now.wave * voice;
            const size_ = still ? 1 : 1 - now.breathe + now.breathe * Math.sin(t * 3.2);
            const cos = Math.cos(angle), sin = Math.sin(angle);
            const rgb = window.JXAccent || "110,225,245";

            ctx.clearRect(0,0,px,px);

            for(const [x,y,z] of points){

                const k = size_ * (1 + wave * Math.sin(t * 6 + y * 7 + x * 4));
                const rx = x * cos - z * sin;
                const rz = x * sin + z * cos;
                const depth = (rz + 1) / 2;

                ctx.fillStyle =
                    "rgba(" + rgb + "," + (.15 + depth * .75) + ")";

                ctx.beginPath();
                ctx.arc(
                    px/2 + rx * k * px * .4,
                    px/2 + y * k * px * .4,
                    px * (.0025 + depth * .0035),
                    0, 7
                );
                ctx.fill();

            }

        }

        requestAnimationFrame(draw);

    }

    requestAnimationFrame(draw);

})();


updateGreeting();
setInterval(updateGreeting, 5000);


// Ajustes: se cierra con Escape.
document.addEventListener("keydown",function(e){
    if(e.key === "Escape" && $("settings").classList.contains("show"))
        toggleSettings();
});
