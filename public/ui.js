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


function toggleWrite(){

    if($("writeRow").classList.toggle("show")){
        $("input").focus();
    }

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
        hour < 12 ? "Buenos días" :
        hour < 19 ? "Buenas tardes" :
        "Buenas noches";

    const name = recall("userName");

    $("greeting").textContent =
        part + (name ? ", " + name : "") + ".";

}


function renderMemory(){

    const list = $("memoryList");

    list.textContent = "";

    Object.keys(memory).forEach(function(key){

        const row = document.createElement("div");
        row.className = "card row";

        const text = document.createElement("span");
        text.textContent =
            (key === "userName" ? "Tu nombre: " : "") + memory[key];

        const del = document.createElement("button");
        del.textContent = "✕";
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

    function draw(time){

        const size = canvas.clientWidth;

        if(size){

            const px = Math.round(size * (window.devicePixelRatio || 1));

            if(canvas.width !== px){
                canvas.width = canvas.height = px;
            }

            const state = document.body.classList;
            const t = still ? 0 : time / 1000;

            // La esfera reacciona según lo que hace JARVIS.
            const wave =
                state.contains("speaking") ? .09 :
                state.contains("listening") ? .06 :
                state.contains("thinking") ? .03 : .008;

            const spin = t * (state.contains("thinking") ? 1.1 : .22);
            const cos = Math.cos(spin), sin = Math.sin(spin);

            ctx.clearRect(0,0,px,px);

            // En Navidad la esfera es un adorno: puntos rojos, dorados y verdes.
            const xm = document.documentElement.classList.contains("xmas");
            const XC = ["255,92,108","255,217,120","98,232,150"];
            let n = 0;

            for(const [x,y,z] of points){

                const k = 1 + wave * Math.sin(t * 6 + y * 7 + x * 4);
                const rx = x * cos - z * sin;
                const rz = x * sin + z * cos;
                const depth = (rz + 1) / 2;

                ctx.fillStyle =
                    "rgba(" + (xm ? XC[n++ % 3] : "110,225,245") + "," + (.15 + depth * .75) + ")";

                ctx.beginPath();
                ctx.arc(
                    px/2 + rx * k * px * .43,
                    px/2 + y * k * px * .43,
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


/* Tema navideño del login. La fecha y el modo de prueba (?navidad=1)
   se deciden en xmas.js; aquí solo se refleja en la pantalla de login. */
(function () {
    const screen = document.getElementById("loginScreen");
    if (screen && document.documentElement.classList.contains("xmas")) {
        screen.classList.add("xmas");
    }
})();
