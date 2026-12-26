
/* =====================================================
   JARVIS 4.2
===================================================== */

const $ = id =>
    document.getElementById(id);


/*
   Conexión con extras.js (historial, adjuntos, etc.). Si extras.js
   no cargó, las llamadas simplemente no hacen nada.
*/
function hook(name){

    const fn = window.JX && window.JX[name];

    return typeof fn === "function"
        ? fn.apply(null,Array.prototype.slice.call(arguments,1))
        : undefined;

}


// Copia texto al portapapeles y avisa en el propio botón.
function copyText(text,button){

    function done(ok){

        if(!button)
            return;

        const target = button.querySelector(".lbl") || button;

        const original = button.dataset.label || target.textContent;

        button.dataset.label = original;

        target.textContent = ok ? "¡Copiado!" : "No se pudo";

        setTimeout(() => target.textContent = original,1500);

    }

    if(navigator.clipboard && navigator.clipboard.writeText){

        navigator.clipboard.writeText(text)
            .then(() => done(true))
            .catch(() => done(legacyCopy(text)));

        return;

    }

    done(legacyCopy(text));

}

function legacyCopy(text){

    try{

        const area = document.createElement("textarea");

        area.value = text;
        area.style.position = "fixed";
        area.style.opacity = "0";

        document.body.appendChild(area);
        area.select();

        const ok = document.execCommand("copy");

        area.remove();

        return ok;

    }catch(e){

        return false;

    }

}


/* =========================
   AUTENTICACIÓN
========================= */

let currentUser = null;


function hideSplash(){

    const splash = $("splash");

    if(!splash)
        return;

    clearInterval(window.__splashTick);

    splash.classList.add("out");

    setTimeout(() => splash.classList.add("hidden"),350);

}


async function checkAuth(){

    // En el plan gratis de Render el servidor duerme y la primera visita
    // tarda; mientras tanto mostramos una pantalla de carga con mensaje.
    const slow = setTimeout(function(){

        const msg = $("splashMsg");

        if(msg){

            const started = Date.now();

            const paint = function(){
                msg.textContent =
                    "Despertando el servidor... puede tardar hasta 30 segundos (" +
                    Math.round((Date.now() - started) / 1000) + " s)";
            };

            paint();

            window.__splashTick = setInterval(paint,1000);
        }

    },3500);

    const wait = new AbortController();

    const giveUp = setTimeout(() => wait.abort(),75000);

    try{

        const response =
            await fetch("/api/me",{ signal:wait.signal });

        const data =
            await response.json();

        if(data.authenticated){

            currentUser = data.user;

            showApp();

            // Primera vez: pantalla de bienvenida para llenar el perfil (account.js).
            if(data.needsProfile)
                hook("needsProfile");

        }else{

            showLogin();

            hook("loginOptions",data);

        }

    }catch(e){

        console.log(
            "Auth:",
            e
        );

        // Si /api/me no existe (por ejemplo corriendo el HTML
        // suelto sin el servidor), dejamos usar la app igual
        // en vez de bloquear al usuario con una pantalla rota.
        showApp();

    }

    clearTimeout(slow);

    clearTimeout(giveUp);

    hideSplash();

    // El chequeo de mantenimiento va DESPUÉS de saber el rol del
    // usuario (currentUser), porque un admin debe poder pasar aunque
    // el mantenimiento esté activo.
    checkMaintenance().then(watchMaintenance);

}


// Con la app abierta, pregunta cada pocos segundos: al activarse el
// mantenimiento, el usuario pasa a esa pantalla sin recargar.
function watchMaintenance(){

    setInterval(function(){
        if(!document.hidden) checkMaintenance();
    }, 5000);

    // Al volver a la pestaña o a la app se comprueba de inmediato.
    document.addEventListener("visibilitychange", function(){
        if(!document.hidden) checkMaintenance();
    });

}


/* =========================
   MODO MANTENIMIENTO
========================= */

let maintenanceActive = false;

/*
   Info del creador. Por defecto el texto de abajo; si el servidor
   define CREATOR_INFO, /api/status la devuelve y se usa esa.
*/
let creatorInfo =
    "Fui creado por Jason Chavez, estudiante de segundo año de Desarrollo de Software, en el Instituto Nacional de Usulután.";


async function checkMaintenance(){

    try{

        const response =
            await fetch("/api/status");

        const data =
            await response.json();

        maintenanceActive =
            !!data.maintenance;

        if(window.JXMaintenance)
            window.JXMaintenance.update(data);

        if(window.JXCommunity)
            window.JXCommunity.update(data);

        neuralVoice = data.tts === true;
        serverStt = data.transcribe === true;

        if(
            typeof data.creator === "string" &&
            data.creator.trim()
        ){

            creatorInfo =
                data.creator.trim();

        }

    }catch(e){

        // Si /api/status no responde, se conserva el último estado
        // conocido (al abrir la app es "sin mantenimiento").

    }

    applyMaintenanceUI();

    if(currentUser && currentUser.role === "admin"){

        $("adminToggle").style.display =
            "flex";

        $("maintenanceSwitch").checked =
            maintenanceActive;

    }

}


let loginHiddenByMaintenance = false;

function applyMaintenanceUI(){

    const isAdmin =
        currentUser &&
        currentUser.role === "admin";

    // "Soy administrador": deja ver el login aunque haya mantenimiento.
    const adminLogin =
        !currentUser &&
        window.JXMaintenance &&
        window.JXMaintenance.adminLogin;

    if(maintenanceActive && !isAdmin && !adminLogin){

        // Se recuerda si estaba en el login para devolverlo al terminar.
        if(!$("loginScreen").classList.contains("hidden"))
            loginHiddenByMaintenance = true;

        $("maintenanceScreen").classList.remove(
            "hidden"
        );

        $("loginScreen").classList.add(
            "hidden"
        );

        stopListening();

    }else{

        $("maintenanceScreen").classList.add(
            "hidden"
        );

        if(loginHiddenByMaintenance && !currentUser)
            $("loginScreen").classList.remove("hidden");

        loginHiddenByMaintenance = false;

    }

    $("maintenanceBanner").classList.toggle(
        "show",
        maintenanceActive && isAdmin
    );

}


async function toggleMaintenance(enabled){

    try{

        const response =
            await fetch(
                "/api/maintenance",
                {
                    method:"POST",

                    headers:{
                        "Content-Type":
                            "application/json"
                    },

                    body:JSON.stringify({
                        enabled
                    })
                }
            );

        const data =
            await response.json();

        if(!data.ok){

            $("maintenanceSwitch").checked =
                !enabled;

            answer(
                "No pude cambiar el modo mantenimiento: "+
                (data.error || "error desconocido")
            );

            return;

        }

        maintenanceActive =
            data.maintenance;

        if(window.JXMaintenance)
            window.JXMaintenance.update(data);

        applyMaintenanceUI();

        answer(
            maintenanceActive
            ? "Modo mantenimiento activado. Solo los administradores podrán usar la IA."
            : "Modo mantenimiento desactivado. El sistema vuelve a estar disponible para todos."
        );

    }catch(e){

        $("maintenanceSwitch").checked =
            !enabled;

        answer(
            "No pude conectar con el servidor para cambiar el modo mantenimiento."
        );

    }

}


function showLogin(){

    $("loginScreen").classList.remove(
        "hidden"
    );

    const params =
        new URLSearchParams(
            window.location.search
        );

    if(params.get("error")){

        if(params.get("error") === "verifica_correo"){

            $("loginError").textContent =
                "Para proteger tu cuenta, ahora debes verificar tu correo: " +
                "te enviamos un código de 6 dígitos a tu correo.";

        }

        $("loginError").classList.add(
            "show"
        );

    }

}


function continueWithoutLogin(){

    currentUser = null;

    showApp();

}


/* =========================
   MODELOS DE IA
========================= */

function showModelInfo(){

    const name = settings.model || "COMMAND ENGINE";

    $("modelInfo").textContent = name;

    const label = $("modelBtnLabel");

    if(label)
        label.textContent = displayModelName(settings.model) || "Modelo";

    // Junto al nombre se muestra el esfuerzo (si el modelo lo soporta).
    const eff = $("modelBtnEffort");

    if(eff){

        const on = modelSupportsEffort(settings.model);

        eff.hidden = !on;
        eff.textContent = on ? EFFORT_LABEL[currentEffort()] : "";

    }

}


/* Estado del selector de modelo (el menú junto al cuadro de escritura). */
let modelCatalog = { models:[], allowed:[], tiers:{}, def:"", reasoning:[], defaultEffort:"low", descriptions:{}, highEffort:true };

const EFFORT_LABEL = { low:"Bajo", medium:"Medio", high:"Alto" };

const EFFORT_DESC = {
    low:"Respuestas más rápidas",
    medium:"Equilibrio entre velocidad y calidad",
    high:"Razona más a fondo; tarda más"
};

const MODEL_PLAN_NAME = { pro:"Jarvis Pro", premium:"Jarvis Ultra Max" };

// Vista del menú: main (modelo actual) | models (todos) | effort (esfuerzo).
let modelView = "main";


// "openai/gpt-oss-120b" -> "gpt-oss-120b" (solo para mostrar).
function displayModelName(id){

    return String(id || "").split("/").pop();

}

function modelDesc(id){

    // Texto propio del modelo (MODEL_DESCRIPTIONS en el servidor); si no hay, uno genérico.
    const own = modelCatalog.descriptions && modelCatalog.descriptions[id];

    if(typeof own === "string" && own) return own;

    return modelSupportsEffort(id)
        ? "Razona antes de responder"
        : "Respuestas rápidas";

}

// "Esfuerzo" (cuánto razona el modelo) solo existe en modelos de razonamiento.
function modelSupportsEffort(id){

    return !!id && modelCatalog.reasoning.includes(id);

}

function currentEffort(){

    let level = EFFORT_LABEL[settings.effort]
        ? settings.effort
        : (EFFORT_LABEL[modelCatalog.defaultEffort] ? modelCatalog.defaultEffort : "low");

    // "Alto" es solo para planes de pago: si el plan bajó, se muestra y usa "Medio".
    if(level === "high" && !modelCatalog.highEffort) level = "medium";

    return level;

}

function selectEffort(level){

    if(!EFFORT_LABEL[level]) return;

    if(level === "high" && !modelCatalog.highEffort){
        openPlansFromMenu();
        return;
    }

    settings.effort = level;

    safeSet("jarvis_settings", settings);

    showModelInfo();

    modelView = "main";
    renderModelMenu();

}


function closeModelMenu(){

    modelView = "main";

    const menu = $("modelMenu");
    const btn  = $("modelBtn");

    if(menu) menu.hidden = true;
    if(btn)  btn.setAttribute("aria-expanded","false");

}


function toggleModelMenu(){

    const menu = $("modelMenu");
    const btn  = $("modelBtn");

    if(!menu || !btn) return;

    const open = menu.hidden;

    modelView = "main";

    if(open) renderModelMenu();

    menu.hidden = !open;
    btn.setAttribute("aria-expanded", String(open));

}


// Elige un modelo permitido y lo guarda al instante (ya no hace falta ir a Configuración).
function selectModel(id){

    if(!modelCatalog.allowed.includes(id)) return;

    settings.model = id;

    safeSet("jarvis_settings", settings);

    showModelInfo();
    closeModelMenu();

}


/* ---- piezas del menú (todo con textContent, nunca innerHTML) ---- */

function mEl(tag, cls, text){

    const e = document.createElement(tag);

    if(cls) e.className = cls;
    if(text != null) e.textContent = text;

    return e;

}

function mIcon(path, cls){

    const NS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(NS, "svg");

    svg.setAttribute("viewBox","0 0 24 24");
    svg.setAttribute("class", cls);
    svg.setAttribute("aria-hidden","true");

    const p = document.createElementNS(NS, "path");
    p.setAttribute("d", path);
    svg.appendChild(p);

    return svg;

}

const ICON_CHECK = "M5 12.5l4.5 4.5L19 7";
const ICON_NEXT  = "M9 6l6 6-6 6";
const ICON_BACK  = "M15 6l-6 6 6 6";

function mItem(opts){

    const b = mEl("button",
        "modelItem" + (opts.locked ? " locked" : "") + (opts.active ? " active" : ""));

    b.type = "button";

    const text = mEl("span","modelText");
    text.appendChild(mEl("span","modelName",opts.title));

    if(opts.desc)
        text.appendChild(mEl("span","modelDesc",opts.desc));

    b.appendChild(text);

    if(opts.right) b.appendChild(opts.right);

    b.addEventListener("click", opts.onClick);

    return b;

}

function mRight(label, icon){

    const r = mEl("span","modelRight");

    if(label) r.appendChild(mEl("span", "", label));
    if(icon)  r.appendChild(icon);

    return r;

}

function goView(view){

    modelView = view;
    renderModelMenu();

}

function mBack(title){

    const b = mEl("button","modelBack");

    b.type = "button";
    b.appendChild(mIcon(ICON_BACK,"modelChev"));
    b.appendChild(mEl("span","",title));
    b.addEventListener("click", function(){ goView("main"); });

    return b;

}

function openPlansFromMenu(){

    closeModelMenu();

    if(typeof window.openPlans === "function")
        window.openPlans();

}


function renderModelMenu(){

    const menu = $("modelMenu");

    if(!menu) return;

    menu.textContent = "";

    const { models, allowed, tiers } = modelCatalog;

    const hasLocked = models.some(id => !allowed.includes(id));

    /* --- Vista: todos los modelos --- */
    if(modelView === "models"){

        menu.appendChild(mBack("Modelos"));

        // Primero los disponibles; después los bloqueados, con candado.
        models.filter(id => allowed.includes(id))
            .concat(models.filter(id => !allowed.includes(id)))
            .forEach(function(id){

                const locked = !allowed.includes(id);
                const active = !locked && id === settings.model;

                menu.appendChild(mEl("div","modelSep"));

                menu.appendChild(mItem({
                    title:(locked ? "🔒 " : "") + displayModelName(id),
                    desc:locked ? "" : modelDesc(id),
                    locked,
                    active,
                    right:locked
                        ? mRight("", mEl("span","modelTag",MODEL_PLAN_NAME[tiers[id]] || "Jarvis Pro"))
                        : active ? mIcon(ICON_CHECK,"modelTick") : null,
                    onClick:function(){

                        if(locked) openPlansFromMenu();
                        else selectModel(id);

                    }
                }));

            });

        return;

    }

    /* --- Vista: esfuerzo --- */
    if(modelView === "effort"){

        menu.appendChild(mBack("Esfuerzo"));

        Object.keys(EFFORT_LABEL).forEach(function(level){

            const active = level === currentEffort();
            const locked = level === "high" && !modelCatalog.highEffort;

            menu.appendChild(mEl("div","modelSep"));

            menu.appendChild(mItem({
                title:(locked ? "🔒 " : "") + EFFORT_LABEL[level],
                desc:EFFORT_DESC[level],
                locked,
                active,
                right:locked
                    ? mRight("", mEl("span","modelTag","Jarvis Pro"))
                    : active ? mIcon(ICON_CHECK,"modelTick") : null,
                onClick:function(){ selectEffort(level); }
            }));

        });

        return;

    }

    /* --- Vista principal: modelo actual + Esfuerzo + Más modelos --- */
    menu.appendChild(mItem({
        title:displayModelName(settings.model) || "Modelo",
        desc:modelDesc(settings.model),
        active:true,
        right:mIcon(ICON_CHECK,"modelTick"),
        onClick:closeModelMenu
    }));

    if(modelSupportsEffort(settings.model)){

        menu.appendChild(mEl("div","modelSep"));

        menu.appendChild(mItem({
            title:"Esfuerzo",
            right:mRight(EFFORT_LABEL[currentEffort()], mIcon(ICON_NEXT,"modelChev")),
            onClick:function(){ goView("effort"); }
        }));

    }

    if(models.length > 1){

        menu.appendChild(mEl("div","modelSep"));

        menu.appendChild(mItem({
            title:"Más modelos",
            right:mRight("", mIcon(ICON_NEXT,"modelChev")),
            onClick:function(){ goView("models"); }
        }));

    }

    if(hasLocked){

        menu.appendChild(mEl("div","modelSep"));

        const note = mEl("p","modelNote","Los modelos con candado se desbloquean con un plan de pago. ");
        const more = mEl("button","","Ver planes");

        more.type = "button";
        more.addEventListener("click", openPlansFromMenu);
        note.appendChild(more);

        menu.appendChild(note);

    }

}


// Cierra el menú al tocar fuera o con Escape.
document.addEventListener("click", function(e){

    const menu = $("modelMenu");
    const btn  = $("modelBtn");

    if(!menu || menu.hidden) return;

    // El menú se redibuja al cambiar de vista y el elemento tocado ya no está en el DOM:
    // se mira la ruta original del evento, no e.target.
    const path = typeof e.composedPath === "function" ? e.composedPath() : [];

    const inside = path.length
        ? path.includes(menu) || path.includes(btn)
        : menu.contains(e.target) || btn.contains(e.target);

    if(!inside)
        closeModelMenu();

});

document.addEventListener("keydown", function(e){

    if(e.key === "Escape") closeModelMenu();

});

document.addEventListener("DOMContentLoaded", function(){

    const btn = $("modelBtn");

    if(btn) btn.addEventListener("click", toggleModelMenu);

});


// Pide al servidor los modelos de la API conectada.
async function loadModels(){

    try{

        const response =
            await fetch("/api/models");

        const data =
            await response.json();

        if(!data.ok || !data.models.length)
            return;

        // El servidor dice cuáles permite el plan del usuario.
        const allowed = Array.isArray(data.allowed) ? data.allowed : data.models;

        modelCatalog = {
            models:data.models,
            allowed,
            tiers:data.tiers || {},
            def:data.default,
            reasoning:Array.isArray(data.reasoning) ? data.reasoning : [],
            defaultEffort:data.defaultEffort || "low",
            descriptions:(data.descriptions && typeof data.descriptions === "object") ? data.descriptions : {},
            highEffort:data.highEffort !== false
        };

        settings.model =
            allowed.includes(settings.model)
            ? settings.model
            : data.default;

        safeSet("jarvis_settings", settings);

        const btn = $("modelBtn");

        if(btn) btn.hidden = false;

        showModelInfo();

    }catch(e){

        console.log("Modelos:",e);

    }

}


function showApp(){

    if(currentUser){
        loadModels();
    }

    $("loginScreen").classList.add(
        "hidden"
    );

    if(currentUser){

        $("userBadge").style.display =
            "flex";

        $("logoutBtn").style.display =
            "block";

        $("loginBtn").style.display =
            "none";

        $("userPhoto").src =
            currentUser.photo || "";

        $("userName2").textContent =
            (currentUser.name || "")
            .split(" ")[0];

        const roleTag =
            $("userRole");

        roleTag.textContent =
            currentUser.role === "admin"
            ? "ADMIN"
            : "USER";

        roleTag.classList.toggle(
            "admin",
            currentUser.role === "admin"
        );

        if(!recall("userName")){

            remember(
                "userName",
                (currentUser.name || "")
                .split(" ")[0]
            );

        }

    }else{

        $("userBadge").style.display =
            "none";

        $("logoutBtn").style.display =
            "none";

        $("loginBtn").style.display =
            "block";

    }

    // Limpia el ?error=... de la URL sin recargar
    if(window.location.search){

        window.history.replaceState(
            {},
            document.title,
            window.location.pathname
        );

    }

    applyMaintenanceUI();

    hook("onAuth");

}


async function logout(){

    try{

        await fetch(
            "/auth/logout",
            { method:"POST" }
        );

    }catch(e){}

    window.location.reload();

}


/* =========================
   RELOJ HUD
========================= */

function updateClock(){

    const now = new Date();

    $("clockTime").textContent =
        now.toLocaleTimeString(
            "es-SV",
            { hour:"2-digit", minute:"2-digit", second:"2-digit" }
        );

    $("clockDate").textContent =
        now.toLocaleDateString(
            "es-SV",
            { weekday:"short", day:"2-digit", month:"short" }
        ).toUpperCase();

}

updateClock();
setInterval(updateClock, 1000);


/* =========================
   MEMORY
========================= */

/*
   Lectura/escritura segura de localStorage.
   Un valor corrupto (o el modo privado del navegador) ya no
   rompe toda la app al cargar.
*/

function safeParse(key){

    try{

        const value =
            JSON.parse(
                localStorage.getItem(key) || "{}"
            );

        return (
            value &&
            typeof value === "object" &&
            !Array.isArray(value)
        ) ? value : {};

    }catch(e){

        return {};

    }

}

function safeSet(key,value){

    try{

        localStorage.setItem(
            key,
            JSON.stringify(value)
        );

    }catch(e){

        console.log("Storage:",e);

    }

}

let memory =
    safeParse("jarvis_memory");

let settings =
    safeParse("jarvis_settings");


function remember(key,value){

    memory[key] = value;

    safeSet(
        "jarvis_memory",
        memory
    );

    updateMemory();

}


function recall(key){

    return memory[key];

}


function updateMemory(){

    const n = Object.keys(memory).length;

    $("memoryInfo").textContent =
        n + (n === 1 ? " recuerdo guardado" : " recuerdos guardados");

}


/* =========================
   CHAT
========================= */

function timeLabel(){

    return new Date().toLocaleTimeString(
        "es-SV",
        { hour:"2-digit", minute:"2-digit" }
    );

}


/*
   Limpia el markdown "en línea" para mostrarlo en el chat
   (negritas, encabezados, viñetas, links) pero CONSERVA el
   contenido de los bloques de código, que se dibujan aparte.
*/

function cleanInline(text){

    return text
        .replace(/\*\*(.*?)\*\*/g, "$1")
        .replace(/(^|[\s(])\*(?!\s)(.*?)\*(?=[\s).,;:!?]|$)/g, "$1$2")
        .replace(/__(.*?)__/g, "$1")
        .replace(/`([^`\n]*)`/g, "$1")
        .replace(/^#{1,6}\s+/gm, "")
        .replace(/^[ \t]*[-*+]\s+/gm, "• ")
        .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");

}


/*
   Dibuja el cuerpo de un mensaje SIN innerHTML:
   todo entra como textContent, así que no hay riesgo de XSS.
*/

function node(tag,cls,text){
    const el = document.createElement(tag);
    if(cls) el.className = cls;
    if(text !== undefined) el.textContent = text;
    return el;
}

// Texto con **negritas**.
function addInline(parent,text){
    text.split(/\*\*([^\n]+?)\*\*/).forEach(function(piece,i){
        if(piece)
            parent.appendChild(node(i % 2 ? "strong" : "span","",cleanInline(piece)));
    });
}

function renderRich(body,part){

    const lines = part.replace(/^\n+|\s+$/g,"").split(/\r?\n/);
    let block = null;

    for(let i=0;i<lines.length;i++){

        const line = lines[i];
        const heading = line.match(/^#{1,6}\s+(.*)$/);

        if(/^\s*\|.*\|\s*$/.test(line)){

            const wrap = node("div","tableWrap");
            const table = node("table");

            for(;i<lines.length && /^\s*\|.*\|\s*$/.test(lines[i]);i++){
                if(/^[\s|:-]+$/.test(lines[i]))
                    continue;
                const row = node("tr");
                lines[i].trim().slice(1,-1).split("|").forEach(function(cell){
                    const td = node(table.rows.length ? "td" : "th");
                    addInline(td,cell.trim());
                    row.appendChild(td);
                });
                table.appendChild(row);
            }

            i--;
            wrap.appendChild(table);
            body.appendChild(wrap);
            block = null;

        }else if(heading){

            const title = node("div","msgTitle");
            addInline(title,heading[1]);
            body.appendChild(title);
            block = null;

        }else{

            if(!block){
                block = node("span");
                body.appendChild(block);
            }else{
                block.appendChild(document.createTextNode("\n"));
            }

            addInline(block,line);

        }

    }

}

function renderMessageBody(body,text){

    body.textContent = "";

    String(text)
        .split("```")
        .forEach(function(part,index){

            if(index % 2 === 1){

                const langMatch =
                    part.match(/^([a-zA-Z0-9+#_-]*)\n/);

                const codeText =
                    part
                    .replace(/^[a-zA-Z0-9+#_-]*\n/,"")
                    .replace(/\n$/,"");

                const wrap =
                    document.createElement("div");

                wrap.className = "codeBlock";

                const bar =
                    document.createElement("div");

                bar.className = "codeBar";

                const lang =
                    document.createElement("span");

                lang.textContent =
                    (langMatch && langMatch[1]) || "código";

                const copy =
                    document.createElement("button");

                copy.type = "button";

                copy.textContent = "Copiar";

                copy.addEventListener(
                    "click",
                    () => copyText(codeText,copy)
                );

                bar.append(lang,copy);
                hook("codeBar",bar,lang.textContent,codeText);

                const pre =
                    document.createElement("pre");

                const code =
                    document.createElement("code");

                code.textContent = codeText;

                pre.appendChild(code);

                wrap.append(bar,pre);

                body.appendChild(wrap);

            }else{

                renderRich(body,part);

            }

        });

}


function scrollMessages(){

    $("messages").scrollTop =
        $("messages").scrollHeight;

}


function addMessage(type,text){

    const div =
        document.createElement("div");

    div.className =
        "message "+type;

    const who =
        document.createElement("span");

    who.className = "who";

    who.textContent =
        type === "user" ? "TÚ" : "JARVIS";

    const time =
        document.createElement("span");

    time.className = "time";

    time.textContent = timeLabel();

    who.appendChild(time);

    div.appendChild(who);

    const body =
        document.createElement("div");

    body.className = "body";

    div.appendChild(body);

    renderMessageBody(body,text);

    $("messages").insertBefore(
        div,
        $("typingIndicator")
    );

    scrollMessages();

    return body;

}


function showTyping(show){

    $("typingIndicator").classList.toggle(
        "show",
        show
    );

    if(show){

        $("messages").scrollTop =
            $("messages").scrollHeight;

    }

}


/* =========================
   VOICE BARS (equalizador visual del orbe)
========================= */

function buildVoiceBars(){

    const container =
        $("voiceBars");

    const count = 28;

    const radius = 95;

    for(let i=0;i<count;i++){

        const angle =
            (360/count)*i;

        const wrap =
            document.createElement("div");

        wrap.className =
            "barWrap";

        wrap.style.transform =
            "rotate("+angle+"deg) translateY(-"+radius+"px)";

        const bar =
            document.createElement("div");

        bar.className =
            "bar";

        /*
           Duración y delay aleatorios por barra para que el
           equalizador se vea orgánico (como una onda de voz
           real) en vez de moverse todo en bloque y sincronizado.
        */

        bar.style.animationDuration =
            (0.55 + Math.random()*0.55)+"s";

        bar.style.animationDelay =
            (Math.random()*0.6)+"s";

        wrap.appendChild(bar);

        container.appendChild(wrap);

    }

}


/* =========================
   VOICE (reconocimiento)
========================= */

let recognition = null;

let listening = false;

// Dictado del cuadro de escritura activo: pausa el modo "Jarvis" / manos libres.
let dictating = false;
let serverStt = false;   // el servidor transcribe el dictado (STT_API_KEY)

let autoListen = false;

let ttsSpeaking = false;

let restartTimer = null;


function setupVoice(){

    const SpeechRecognition =
        window.SpeechRecognition ||
        window.webkitSpeechRecognition;

    if(!SpeechRecognition){

        $("stateTitle").textContent =
            "VOZ LIMITADA";

        $("stateSub").textContent =
            "Usa Chrome en Android";

        return;

    }

    recognition =
        new SpeechRecognition();

    recognition.lang =
        voiceLang();

    /*
       IMPORTANTE: continuous=false.

       En modo continuo, cuando el reconocimiento se
       reinicia (por ejemplo después de que JARVIS
       termina de hablar) el navegador a veces arrastra
       resultados de la sesión anterior o dispara
       onresult con índices que no calzan, y eso es lo
       que provocaba que se duplicaran palabras o
       frases. En modo NO continuo, cada sesión escucha
       UNA sola frase, la entrega completa y se cierra
       sola; nosotros la reabrimos automáticamente
       (ver onend) si el modo escucha sigue activo. Es
       más lento a nivel técnico pero mucho más estable.
    */

    recognition.continuous =
        false;

    recognition.interimResults =
        false;


    recognition.onstart =
        function(){

            listening = true;

            if(wantBeep && !ttsSpeaking){
                wantBeep = false;
                beep();
            }

            document.body.classList.add(
                "listening"
            );

            $("mic").classList.add(
                "active"
            );

            if(!ttsSpeaking)
                setState(
                "ESCUCHANDO",
                "Estoy esperando tu orden..."
            );

        };


    recognition.onend =
        function(){

            listening = false;

            document.body.classList.remove(
                "listening"
            );

            $("mic").classList.remove(
                "active"
            );

            /*
               No reiniciamos aquí si JARVIS está
               hablando: el reinicio real ocurre
               cuando termina de hablar (ver speak()).
               Así evitamos que intente arrancar el
               reconocimiento dos veces a la vez, que
               es lo que causaba el bloqueo del
               micrófono.
            */

            if(keepListening() && !ttsSpeaking){

                clearTimeout(restartTimer);

                restartTimer =
                    setTimeout(
                        startListening,
                        600
                    );

            }

        };


    recognition.onerror =
        function(event){

            console.log(
                "Voice:",
                event.error
            );

            // Sin permiso no se reintenta en bucle.
            if(
                event.error === "not-allowed" ||
                event.error === "service-not-allowed"
            ){
                micBlocked = true;
                autoListen = false;
            }

        };


    recognition.onresult =
        function(event){

            /*
               Ignoramos cualquier resultado que
               llegue mientras JARVIS está hablando.
               Sin esto, el micrófono puede captar la
               propia voz de JARVIS (por el altavoz)
               y procesarla como si fuera una orden
               nueva, haciendo que "lea otras cosas".
            */

            if(ttsSpeaking){
                return;
            }

            /*
               Solo procesamos resultados FINALES. Con
               continuous=false + interimResults=false
               cada sesión entrega como mucho un
               resultado final, así que ya no hace falta
               recorrer por resultIndex.
            */

            let finalText = "";

            for(
                let i=0;
                i<event.results.length;
                i++
            ){

                if(event.results[i].isFinal){

                    finalText +=
                        event.results[i][0]
                        .transcript;

                }

            }

            finalText =
                finalText.trim();

            if(finalText){

                processVoice(finalText);

            }

        };

}


function startListening(){

    if(!recognition)
        return;

    /*
       Si ya está escuchando o JARVIS está
       hablando, no intentamos arrancar de nuevo.
       Llamar a start() sobre un reconocimiento que
       ya está activo lanza un error (InvalidState)
       que antes se tragaba en silencio y dejaba el
       micrófono "colgado" (icono activo pero sin
       funcionar realmente).
    */

    if(listening || ttsSpeaking || dictating)
        return;

    // Con la app en segundo plano no se escucha.
    if(document.hidden)
        return;

    try{

        recognition.start();

    }catch(e){

        console.log(
            "No se pudo iniciar el micrófono:",
            e
        );

    }

}


function stopListening(){

    autoListen = false;

    clearTimeout(restartTimer);

    if(recognition){

        try{
            recognition.stop();
        }catch(e){}

    }

}


function toggleListening(){

    if(!recognition){

        speak(
            "El reconocimiento de voz no está disponible."
        );

        return;

    }

    micBlocked = false;

    // El toque permite reproducir audio en el navegador.
    audioReady();
    wantBeep = !(listening && autoListen) || ttsSpeaking;

    // Ya escuchaba "Jarvis": suena de inmediato.
    if(listening && !autoListen && !ttsSpeaking){
        wantBeep = false;
        autoListen = true;
        beep();
        return;
    }

    // Tocar el micrófono mientras habla: se calla y te escucha.
    if(ttsSpeaking){

        interruptSpeech();
        autoListen = true;
        startListening();

    }else if(listening && autoListen){

        stopListening();

    }else{

        autoListen = true;

        startListening();

    }

}



/* =========================
   DICTADO (micrófono del cuadro de escritura)
========================= */

/*
   Al tocar el micrófono, la barra pasa a modo dictado: arriba se ve lo que se
   va entendiendo, en medio una onda con el nivel de la voz, y a la derecha
   ✕ cancela y ✓ pasa el texto al cuadro de escribir (sin enviarlo).

   Usa su propio reconocimiento (continuo y con resultados parciales) y pausa
   el modo "Jarvis" / manos libres mientras dura; al terminar lo reanuda.
*/

let dictRec = null;
let dictBase = "";          // texto de sesiones anteriores (el navegador cierra la sesión tras un silencio)
let dictText = "";          // todo lo dictado hasta ahora
let dictFinishing = null;   // null | "accept" | "cancel" mientras se cierra
let dictTimer = null;
let dictTries = 0;
let dictFast = 0;           // sesiones que se cierran al instante (algo falla)
let dictStartedAt = 0;
let dictStatus = "";        // mensaje mientras no hay texto (dictado en el servidor)
const dictSrv = { on:false, seg:null, mime:"", stream:null, timer:0, tick:0, sid:0, parts:[], pending:0, queue:Promise.resolve(), warned:false };


function dictToast(message){

    if(window.JX && JX.toast)
        JX.toast(message);

}

// Une los resultados de una sesión. Android a veces entrega resultados
// acumulados ("hola", "hola qué", "hola qué tal"): se queda con el más largo.
function dictSessionText(results){

    let out = "";

    for(let i = 0; i < results.length; i++){

        const part = String(results[i][0].transcript || "").trim();

        if(!part) continue;

        const a = out.toLowerCase();
        const b = part.toLowerCase();

        if(out && b.startsWith(a))      out = part;
        else if(out && a.startsWith(b)) continue;
        else                            out += (out ? " " : "") + part;

    }

    return out;

}

function dictRender(){

    const box = $("dictText");

    if(!box) return;

    box.textContent = dictText || dictStatus;
    box.scrollTop = box.scrollHeight;

}


/* ---- onda de voz ---- */

const WAVE_STEP_MS = 55;   // una muestra nueva cada 55 ms
const WAVE_COL = 6;        // px por muestra

const wave = {
    raf:0, last:0, samples:[], active:false, until:0,
    ctx:null, color:"#8493a1", dpr:1, w:0, h:0,
    stream:null, ac:null, an:null, buf:null
};

function waveSize(){

    const c = $("dictWave");

    if(!c) return;

    const r = c.getBoundingClientRect();

    wave.dpr = window.devicePixelRatio || 1;
    wave.w = Math.max(1, Math.round(r.width));
    wave.h = Math.max(1, Math.round(r.height));

    c.width = wave.w * wave.dpr;
    c.height = wave.h * wave.dpr;

}

// Nivel 0..1 de la voz en este instante.
function waveLevel(now){

    if(wave.an){

        wave.an.getByteTimeDomainData(wave.buf);

        let sum = 0;

        for(let i = 0; i < wave.buf.length; i++){
            const v = (wave.buf[i] - 128) / 128;
            sum += v * v;
        }

        const rms = Math.sqrt(sum / wave.buf.length);

        return rms < 0.015 ? 0 : Math.min(1, rms * 6);

    }

    // Sin acceso directo al audio (móviles): la onda se anima según lo que
    // el navegador va reconociendo.
    return (wave.active || now < wave.until) ? 0.3 + Math.random() * 0.7 : 0;

}

function waveDraw(){

    const g = wave.ctx;

    if(!g) return;

    g.setTransform(wave.dpr, 0, 0, wave.dpr, 0, 0);
    g.clearRect(0, 0, wave.w, wave.h);

    g.strokeStyle = wave.color;
    g.lineCap = "round";
    g.lineWidth = 2;

    const cols = Math.max(1, Math.floor((wave.w - 4) / WAVE_COL));
    const n = wave.samples.length;
    const cy = wave.h / 2;

    // La muestra más nueva va a la derecha; lo que aún no se ha hablado son puntos.
    for(let k = 0; k < cols; k++){

        const idx = n - 1 - k;
        const level = idx >= 0 ? wave.samples[idx] : 0;
        const h = Math.max(1.5, level * (wave.h - 4));
        const x = wave.w - 3 - k * WAVE_COL;

        g.beginPath();
        g.moveTo(x, cy - h / 2);
        g.lineTo(x, cy + h / 2);
        g.stroke();

    }

}

function waveFrame(now){

    wave.raf = requestAnimationFrame(waveFrame);

    if(now - wave.last < WAVE_STEP_MS) return;

    wave.last = now;

    const cols = Math.max(1, Math.floor((wave.w - 4) / WAVE_COL));

    wave.samples.push(waveLevel(now));

    // El volumen de la voz mueve el brillo de la barra y del botón ✓ (variable CSS --lvl).
    const cur = wave.samples[wave.samples.length - 1] || 0;
    wave.lvl = Math.max(cur, (wave.lvl || 0) * 0.6);

    const dictBar = $("composerBar");

    if(dictBar) dictBar.style.setProperty("--lvl", wave.lvl.toFixed(2));

    if(wave.samples.length > cols)
        wave.samples.splice(0, wave.samples.length - cols);

    waveDraw();

}

async function waveStart(given){

    const c = $("dictWave");

    if(!c) return;

    wave.ctx = c.getContext ? c.getContext("2d") : null;
    wave.color = getComputedStyle(c).color || wave.color;
    wave.samples = [];
    wave.last = 0;
    wave.active = false;
    wave.until = 0;

    waveSize();
    waveDraw();

    cancelAnimationFrame(wave.raf);
    wave.raf = requestAnimationFrame(waveFrame);

    // Solo en escritorio: en móviles abrir el micrófono por segunda vez
    // suele romper el reconocimiento de voz.
    const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || "");

    // Con dictado en el servidor la app ya abrió el micrófono y lo comparte (también en móvil).
    if(!given && (mobile || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia))
        return;

    try{

        const stream = given || await navigator.mediaDevices.getUserMedia({ audio:true });

        if(!dictating){
            stream.getTracks().forEach(t => t.stop());
            return;
        }

        const AC = window.AudioContext || window.webkitAudioContext;
        const ac = new AC();
        const an = ac.createAnalyser();

        an.fftSize = 512;
        ac.createMediaStreamSource(stream).connect(an);

        wave.stream = stream;
        wave.ac = ac;
        wave.an = an;
        wave.buf = new Uint8Array(an.fftSize);

    }catch(e){

        // Sin onda real: se queda la animada.

    }

}

function waveStop(){

    cancelAnimationFrame(wave.raf);
    wave.raf = 0;

    if(wave.stream)
        wave.stream.getTracks().forEach(t => t.stop());

    if(wave.ac){
        try{ wave.ac.close(); }catch(e){}
    }

    wave.stream = wave.ac = wave.an = wave.buf = null;

}


/* ---- reconocimiento del dictado ---- */

function dictBegin(){

    if(!dictating) return;

    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;

    if(!SR) return;

    const r = new SR();

    r.lang = voiceLang();
    r.continuous = true;
    r.interimResults = true;
    r.maxAlternatives = 1;

    dictRec = r;
    dictStartedAt = Date.now();

    r.onresult = function(event){

        if(dictRec !== r) return;

        dictText = (dictBase + " " + dictSessionText(event.results)).trim();

        dictRender();

        wave.until = performance.now() + 700;

    };

    r.onspeechstart = function(){ wave.active = true; };
    r.onspeechend   = function(){ wave.active = false; };

    r.onerror = function(event){

        if(dictRec !== r) return;

        console.log("Dictado:", event.error);

        if(event.error === "not-allowed" || event.error === "service-not-allowed"){

            micBlocked = true;
            dictToast("Permite el micrófono para poder dictar.");
            dictClose(false);

        }else if(event.error === "audio-capture"){

            dictToast("No se detecta ningún micrófono.");
            dictClose(false);

        }else if(event.error === "network"){

            dictToast("Sin conexión: el dictado necesita internet.");
            dictClose(true);

        }

        // "no-speech" y "aborted": lo resuelve onend.

    };

    r.onend = function(){

        if(dictRec !== r) return;

        if(dictFinishing){
            dictCommit();
            return;
        }

        if(!dictating) return;

        // El navegador cierra la sesión tras un silencio largo: se reabre conservando el texto.
        dictFast = (Date.now() - dictStartedAt < 1000) ? dictFast + 1 : 0;

        if(dictFast >= 5){
            dictToast("No se pudo usar el micrófono.");
            dictClose(true);
            return;
        }

        dictBase = dictText;

        clearTimeout(dictTimer);
        dictTimer = setTimeout(dictBegin, 250);

    };

    try{

        r.start();

    }catch(e){

        if(dictTries++ < 3){
            dictTimer = setTimeout(dictBegin, 300);
        }else{
            dictToast("No se pudo usar el micrófono.");
            dictClose(false);
        }

    }

}


/* ---- dictado con transcripción en el servidor ----
   Graba con MediaRecorder y manda el audio, por segmentos, a /api/transcribe
   (el texto aparece mientras hablas).
   Da onda real también en móvil y funciona en navegadores sin
   SpeechRecognition (Firefox, Safari...). Solo se usa si el servidor lo ofrece. */

const DICT_SRV_MAX_MS = 300000;   // tope de grabación: 5 minutos

function dictSrvSupported(){

    return serverStt &&
        typeof window.MediaRecorder === "function" &&
        !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);

}

function dictSrvMime(){

    const list = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];

    for(const m of list){
        try{ if(MediaRecorder.isTypeSupported(m)) return m; }catch(e){}
    }

    return "";

}

/* Texto en vivo: la grabación se corta en segmentos (en una pausa de voz, o a los
   12 s como mucho) y cada segmento se transcribe por separado, en orden. Así el
   texto aparece mientras hablas y el costo crece en línea recta, no al cuadrado.
   Los segmentos en los que no se oyó voz no se envían. */

const SEG_MIN_MS = 3000;       // un segmento dura al menos esto antes de cortarse en una pausa
const SEG_MAX_MS = 12000;      // y como mucho esto
const SEG_PAUSE_MS = 600;      // pausa de voz que cuenta como fin de frase
const SEG_LEVEL = 0.02;        // volumen mínimo (0 a 1) para considerar que hay voz

function dictSrvLevel(){

    if(!wave.an || !wave.buf) return null;

    wave.an.getByteTimeDomainData(wave.buf);

    let peak = 0;

    for(let i = 0; i < wave.buf.length; i++){
        const v = Math.abs(wave.buf[i] - 128) / 128;
        if(v > peak) peak = v;
    }

    return peak;

}

function dictSrvStatus(){

    if(!dictSrv.on) return;

    dictStatus = dictFinishing || dictSrv.pending ? "Transcribiendo…" : "Escuchando…";

    dictRender();

}

function dictSrvSegment(){

    const stream = dictSrv.stream;

    if(!stream || !dictSrv.on) return;

    const chunks = [];
    let rec;

    try{

        rec = dictSrv.mime
            ? new MediaRecorder(stream, { mimeType:dictSrv.mime })
            : new MediaRecorder(stream);

        rec.ondataavailable = function(ev){
            if(ev.data && ev.data.size) chunks.push(ev.data);
        };

        rec.start();

    }catch(e){

        dictToast("No se pudo usar el micrófono.");
        dictClose(false);
        return;

    }

    dictSrv.seg = { rec, chunks, heard:false, startedAt:Date.now(), lastVoice:Date.now() };

}

// Cierra el segmento actual (lo envía) y, si se sigue grabando, abre otro.
function dictSrvCut(){

    const seg = dictSrv.seg;

    if(!seg) return;

    dictSrv.seg = null;

    seg.rec.onstop = function(){ dictSrvSend(seg); };

    try{
        if(seg.rec.state !== "inactive") seg.rec.stop();
        else dictSrvSend(seg);
    }catch(e){
        dictSrvSend(seg);
    }

    if(dictSrv.on && !dictFinishing) dictSrvSegment();

}

function dictSrvTick(){

    const seg = dictSrv.seg;

    if(!seg || !dictSrv.on || dictFinishing) return;

    const now = Date.now();
    const level = dictSrvLevel();

    // Sin medidor de volumen: segmentos fijos de 8 s.
    if(level === null){
        seg.heard = true;
        if(now - seg.startedAt >= 8000) dictSrvCut();
        return;
    }

    if(level >= SEG_LEVEL){
        seg.heard = true;
        seg.lastVoice = now;
    }

    const age = now - seg.startedAt;

    if(age >= SEG_MAX_MS || (seg.heard && age >= SEG_MIN_MS && now - seg.lastVoice >= SEG_PAUSE_MS))
        dictSrvCut();

}

async function dictSrvTranscribe(blob){

    const lang = String(voiceLang() || "es").slice(0, 2);

    const response = await fetch("/api/transcribe?lang=" + encodeURIComponent(lang), {
        method:"POST",
        headers:{ "Content-Type":blob.type || "audio/webm" },
        body:blob
    });

    const data = await response.json().catch(() => ({}));

    if(!response.ok || !data.ok){

        const error = new Error(data.error || "HTTP " + response.status);
        error.status = response.status;
        throw error;

    }

    return String(data.text || "").trim();

}

function dictSrvSend(seg){

    if(!seg.heard) return;

    const blob = new Blob(seg.chunks, { type:dictSrv.mime || "audio/webm" });

    if(blob.size < 800) return;

    const sid = dictSrv.sid;
    const idx = dictSrv.parts.length;

    dictSrv.parts.push("");
    dictSrv.pending++;
    dictSrvStatus();

    dictSrv.queue = dictSrv.queue
        .then(() => sid === dictSrv.sid ? dictSrvTranscribe(blob) : "")
        .then(function(text){

            if(sid !== dictSrv.sid) return;

            dictSrv.parts[idx] = text;
            dictText = dictSrv.parts.join(" ").replace(/\s+/g, " ").trim();

        })
        .catch(function(error){

            if(sid !== dictSrv.sid) return;

            if(!dictSrv.warned){
                dictSrv.warned = true;
                dictToast(error && error.status === 429
                    ? (error.message || "Límite de dictado alcanzado.")
                    : "No se pudo transcribir una parte del audio.");
            }

        })
        .then(function(){

            if(sid !== dictSrv.sid) return;

            dictSrv.pending--;
            dictSrvStatus();

        });

}

async function dictSrvBegin(){

    let stream;

    try{

        stream = await navigator.mediaDevices.getUserMedia({ audio:true });

    }catch(e){

        micBlocked = true;
        dictToast(e && e.name === "NotFoundError"
            ? "No se detecta ningún micrófono."
            : "Permite el micrófono para poder dictar.");
        dictClose(false);
        return;

    }

    // Se canceló mientras se pedía el permiso.
    if(!dictating || !dictSrv.on){
        stream.getTracks().forEach(t => t.stop());
        return;
    }

    dictSrv.mime = dictSrvMime();
    dictSrv.stream = stream;

    // La onda (y el medidor de pausas) usan este mismo micrófono.
    await waveStart(stream);

    if(!dictating || !dictSrv.on) return;

    wave.active = true;

    dictSrvSegment();

    if(!dictSrv.seg) return;

    dictSrvStatus();

    clearInterval(dictSrv.tick);
    dictSrv.tick = setInterval(dictSrvTick, 150);

    clearTimeout(dictSrv.timer);
    dictSrv.timer = setTimeout(function(){ dictClose(true); }, DICT_SRV_MAX_MS);

}

// accept=true: transcribe lo que falta y conserva el texto; false: descarta todo.
async function dictSrvClose(accept){

    clearTimeout(dictSrv.timer);
    clearInterval(dictSrv.tick);

    const seg = dictSrv.seg;

    dictSrv.seg = null;

    if(!accept){

        // Lo que siga en camino se ignora (cambia la sesión).
        if(seg){
            seg.rec.onstop = null;
            try{ if(seg.rec.state !== "inactive") seg.rec.stop(); }catch(e){}
        }

        dictText = "";
        dictSrvReset();
        dictCommit();
        return;

    }

    dictSrvStatus();

    // Se cierra el último segmento y se espera a que se envíe.
    await new Promise(function(done){

        if(!seg) return done();

        seg.rec.onstop = function(){ dictSrvSend(seg); done(); };

        try{
            if(seg.rec.state !== "inactive") seg.rec.stop();
            else { dictSrvSend(seg); done(); }
        }catch(e){
            dictSrvSend(seg);
            done();
        }

    });

    await dictSrv.queue;

    dictText = dictSrv.parts.join(" ").replace(/\s+/g, " ").trim();

    if(!dictText && !dictSrv.warned)
        dictToast("No se entendió nada. Inténtalo de nuevo.");

    dictSrvReset();
    dictCommit();

}

function dictSrvReset(){

    clearTimeout(dictSrv.timer);
    clearInterval(dictSrv.tick);

    if(dictSrv.seg){
        dictSrv.seg.rec.onstop = null;
        try{ if(dictSrv.seg.rec.state !== "inactive") dictSrv.seg.rec.stop(); }catch(e){}
    }

    if(dictSrv.stream){
        dictSrv.stream.getTracks().forEach(t => t.stop());
    }

    dictSrv.sid++;
    dictSrv.on = false;
    dictSrv.seg = null;
    dictSrv.stream = null;
    dictSrv.parts = [];
    dictSrv.pending = 0;
    dictSrv.queue = Promise.resolve();
    dictSrv.warned = false;
    dictStatus = "";

}


function startDictation(){

    if(dictating) return;

    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const useServer = dictSrvSupported();

    if(!SR && !useServer){

        dictToast("El dictado por voz no está disponible en este navegador.");
        return;

    }

    // Si Jarvis está hablando, se calla para no captar su propia voz.
    if(ttsSpeaking)
        interruptSpeech();

    dictating = true;
    micBlocked = false;
    autoListen = false;
    dictBase = "";
    dictText = "";
    dictFinishing = null;
    dictTries = 0;
    dictFast = 0;

    clearTimeout(restartTimer);

    // Solo puede haber un reconocimiento activo: se pausa el modo "Jarvis".
    const wasListening = !!(recognition && listening);

    if(recognition){
        try{ recognition.abort(); }catch(e){}
    }

    $("composerBar").classList.remove("dictBack");
    $("composerBar").classList.add("dictating");

    if(useServer){

        dictSrv.on = true;
        dictStatus = "Abriendo micrófono…";
        dictRender();
        dictSrvBegin();
        return;

    }

    dictRender();
    waveStart();

    clearTimeout(dictTimer);
    dictTimer = setTimeout(dictBegin, wasListening ? 350 : 0);

}


// accept=true: conserva lo dictado; false: lo descarta.
function dictClose(accept){

    if(!dictating || dictFinishing) return;

    dictFinishing = accept ? "accept" : "cancel";

    clearTimeout(dictTimer);

    if(dictSrv.on){
        dictSrvClose(accept);
        return;
    }

    const r = dictRec;

    if(!r){
        dictCommit();
        return;
    }

    try{

        if(accept) r.stop();   // entrega lo último que alcanzó a oír
        else       r.abort();

    }catch(e){

        dictCommit();
        return;

    }

    // onend suele llegar en menos de medio segundo; si no, se cierra igual.
    dictTimer = setTimeout(dictCommit, accept ? 900 : 300);

}


function dictCommit(){

    if(!dictating) return;

    clearTimeout(dictTimer);

    const accept = dictFinishing === "accept";
    const text = dictText.trim();

    if(dictRec){

        dictRec.onresult = dictRec.onend = dictRec.onerror = null;
        dictRec.onspeechstart = dictRec.onspeechend = null;

        try{ dictRec.abort(); }catch(e){}

        dictRec = null;

    }

    dictating = false;
    dictFinishing = null;

    waveStop();

    const dictBar = $("composerBar");

    dictBar.classList.remove("dictating");
    dictBar.style.removeProperty("--lvl");
    wave.lvl = 0;

    // Los controles normales vuelven con una entrada suave.
    dictBar.classList.add("dictBack");
    setTimeout(function(){ dictBar.classList.remove("dictBack"); }, 320);

    if(accept && text){

        const input = $("input");
        const current = input.value.trim();

        input.value = current ? current + " " + text : text;
        growInput();
        input.focus();

        try{ input.setSelectionRange(input.value.length, input.value.length); }catch(e){}

    }

    // Se reanuda el modo "Jarvis" / manos libres si estaba activo.
    setTimeout(function(){

        if(keepListening())
            startListening();

    }, 500);

}


(function setupDictation(){

    const cancel = $("dictCancel");
    const ok = $("dictOk");

    if(cancel) cancel.addEventListener("click", function(){ dictClose(false); });
    if(ok)     ok.addEventListener("click", function(){ dictClose(true); });

    document.addEventListener("keydown", function(e){

        if(!dictating) return;

        if(e.key === "Escape"){
            e.preventDefault();
            dictClose(false);
        }else if(e.key === "Enter"){
            e.preventDefault();
            dictClose(true);
        }

    });

    // Con la app en segundo plano el micrófono se corta: se conserva lo dictado.
    document.addEventListener("visibilitychange", function(){

        if(document.hidden) dictClose(true);

    });

    window.addEventListener("resize", function(){

        if(dictating){ waveSize(); waveDraw(); }

    });

})();


/* =========================
   SPEECH
========================= */

/*
   Los navegadores cargan la lista de voces
   de forma asíncrona. Si llamamos a
   getVoices() apenas arranca la página,
   casi siempre devuelve una lista vacía y
   terminamos usando la voz por defecto
   (robótica/genérica) en vez de una voz
   real en español. Por eso guardamos la
   lista en cuanto el navegador avisa que
   ya está lista.
*/

let cachedVoices = [];

function loadVoices(){

    cachedVoices =
        speechSynthesis.getVoices();

}

if(window.speechSynthesis){

    loadVoices();

    speechSynthesis.onvoiceschanged =
        loadVoices;

}


// Idioma de voz elegido en el menú de la cuenta (Idioma ›). Por defecto es-SV.
function voiceLang(){

    try{
        return localStorage.getItem("jx.voiceLang") || "es-SV";
    }catch(e){
        return "es-SV";
    }

}


function pickSpanishVoice(){

    if(!cachedVoices.length)
        return null;

    const prefix =
        voiceLang().slice(0,2).toLowerCase();

    const spanishVoices =
        cachedVoices.filter(
            v =>
            v.lang &&
            v.lang
            .toLowerCase()
            .startsWith(prefix)
        );

    if(!spanishVoices.length)
        return null;

    /*
       Preferimos una voz masculina real
       (por nombre conocido) en vez de la
       primera voz en español disponible,
       que muchas veces es femenina o muy
       robótica.
    */

    const malePattern =
        /male|hombre|jorge|diego|pablo|carlos|javier|enrique|juan|miguel|mateo|leo|david|guy|mark|daniel/i;

    const male =
        spanishVoices.find(
            v => malePattern.test(v.name)
        );

    if(male)
        return male;

    /*
       Si no hay ninguna que matchee por
       nombre, preferimos una voz de
       Google/Microsoft en español latino
       (suelen sonar más naturales que las
       voces del sistema).
    */

    const natural =
        spanishVoices.find(
            v =>
            /google|microsoft/i.test(v.name)
        );

    return natural || spanishVoices[0];

}


function stripMarkdown(text){

    return text

        // negrita/cursiva: **texto** *texto* __texto__ _texto_
        .replace(/\*\*(.*?)\*\*/g, "$1")
        .replace(/\*(.*?)\*/g, "$1")
        .replace(/__(.*?)__/g, "$1")
        .replace(/_(.*?)_/g, "$1")

        // código en línea o bloques
        .replace(/```[\s\S]*?```/g, "")
        .replace(/`([^`]*)`/g, "$1")

        // encabezados tipo ## Título
        .replace(/^#{1,6}\s+/gm, "")

        // viñetas de listas
        .replace(/^[\s]*[-*+]\s+/gm, "")

        // links markdown [texto](url)
        .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")

        // asteriscos o guiones sueltos que hayan quedado
        .replace(/[*_#]/g, "")

        .trim();

}


/*
   Token de turno de habla.

   ESTE ES EL FIX DEL BUG PRINCIPAL:

   Antes, cada llamada a speak() hacía
   speechSynthesis.cancel() para cortar la frase
   anterior. Pero esa frase interrumpida disparaba
   igual su propio onerror/onend, y ese callback
   viejo terminaba apagando "ttsSpeaking" y
   reactivando el micrófono AUNQUE la frase nueva
   ya estuviera sonando por el altavoz. Resultado:
   el micrófono se encendía y apagaba solo, se
   escuchaba a sí mismo y todo se volvía inestable.

   Con este token, solo el callback de la ÚLTIMA
   frase pedida puede tocar el estado del micrófono.
   Cualquier callback de una frase vieja e
   interrumpida se ignora.
*/

let speechToken = 0;


/* =========================
   MANOS LIBRES: "JARVIS" E INTERRUPCIÓN
========================= */

// Manos libres: apagado por defecto; solo se enciende si el usuario lo activa.
let wakeOn = false;
try{ wakeOn = localStorage.getItem("jarvis_handsfree") === "true"; }catch(e){}
let micBlocked = false;   // permiso del micrófono negado

// Sonido corto cuando ya te está escuchando.
let wantBeep = false;
let beepContext = null;

function audioReady(){
    const Context = window.AudioContext || window.webkitAudioContext;
    if(!Context)
        return null;
    beepContext = beepContext || new Context();
    if(beepContext.state === "suspended")
        beepContext.resume().catch(() => {});
    return beepContext;
}

function beep(){
    const ctx = audioReady();
    if(!ctx)
        return;
    const tone = ctx.createOscillator();
    const gain = ctx.createGain();
    const now = ctx.currentTime;
    tone.frequency.value = 880;
    gain.gain.setValueAtTime(0.15,now);
    gain.gain.exponentialRampToValueAtTime(0.001,now + 0.15);
    tone.connect(gain).connect(ctx.destination);
    tone.start(now);
    tone.stop(now + 0.15);
}

// El teléfono a veces escribe "Yarvis", "Jarbis", "Harvis"...
function fixName(text){
    return String(text).replace(/(^|[^\p{L}])(?:j|y|ll|h|ch|g)[aáe]r[vb]i[sz]?(?![\p{L}])/giu,"$1Jarvis");
}
let armedUntil = 0;       // tras decir solo "Jarvis"

function keepListening(){
    return !micBlocked && !dictating && (autoListen || wakeOn);
}

const STOP_RE = /^(jarvis )?(para|detente|silencio|callate|basta|alto)( jarvis)?$/;

function interruptSpeech(){

    speechToken++;
    cancelSpeech();
    ttsSpeaking = false;
    document.body.classList.remove("speaking");

}

function setupHandsFree(){

    const button = $("wakeToggle");

    function paint(){
        const label = "Manos libres " + (wakeOn ? "activado" : "apagado");
        button.setAttribute("aria-label",label);
        button.title = label;
        button.setAttribute("aria-pressed",String(wakeOn));
        button.classList.toggle("on",wakeOn);

        // La ayuda del inicio no debe prometer "Hola JARVIS" si el manos libres está apagado.
        const sub = $("stateSub");

        if(sub && /Hola JARVIS|toca el micr/i.test(sub.textContent))
            sub.textContent = wakeOn
                ? 'Di "Hola JARVIS" para comenzar'
                : "Escribe o toca el micrófono para comenzar";
    }

    button.addEventListener("click",function(){

        wakeOn = !wakeOn;
        micBlocked = false;
        try{ localStorage.setItem("jarvis_handsfree",String(wakeOn)); }catch(e){}
        paint();
        if(window.JX && JX.toast)
            JX.toast(wakeOn ? "Manos libres activado" : "Manos libres apagado");

        if(keepListening()){
            startListening();
        }else if(recognition){
            try{ recognition.stop(); }catch(e){}
        }

    });

    button.hidden = !recognition;
    paint();

    // Algunos navegadores piden un toque antes de abrir el micrófono.
    document.addEventListener("pointerdown",function(){
        audioReady();
        micBlocked = false;
        if(keepListening())
            startListening();
    },{ once:true });

    document.addEventListener("visibilitychange",function(){

        if(document.hidden){
            if(recognition && listening){
                try{ recognition.stop(); }catch(e){}
            }
        }else if(keepListening()){
            startListening();
        }

    });

    if(wakeOn)
        startListening();

}


/* =========================
   VOZ NEURONAL (si el servidor la tiene)
========================= */

let neuralVoice = false;
let currentAudio = null;
let stopAudio = null;

function cancelSpeech(){

    if(window.speechSynthesis){
        speechSynthesis.cancel();
    }

    if(stopAudio){
        stopAudio();
    }

}

async function fetchVoice(text){

    try{

        const response = await fetch("/api/tts",{
            method:"POST",
            headers:{ "Content-Type":"application/json" },
            body:JSON.stringify({ text })
        });

        return response.ok ? await response.blob() : null;

    }catch(e){
        return null;
    }

}

// Resuelve true si sonó (o se interrumpió); false para usar la voz del teléfono.
function playVoice(blob){

    return new Promise(function(resolve){

        const url = URL.createObjectURL(blob);
        currentAudio = new Audio(url);

        function done(ok){
            URL.revokeObjectURL(url);
            stopAudio = null;
            resolve(ok);
        }

        stopAudio = function(){
            currentAudio.pause();
            done(true);
        };

        currentAudio.onended = () => done(true);
        currentAudio.onerror = () => done(false);
        currentAudio.play().catch(() => done(false));

    });

}


/*
   speechClean(): deja SOLO lo que se puede pronunciar.

   Lo que JARVIS escribe en el chat no cambia; esto solo afecta a lo
   que dice en voz alta. Hace tres cosas:
   1) Quita lo que no se debe leer: bloques de código, enlaces y emojis.
   2) Convierte símbolos útiles en palabras (% → "por ciento",
      $5 → "5 dólares", 20°C → "20 grados Celsius", 2+3 → "2 más 3"...).
   3) Elimina cualquier otro símbolo, para que nunca diga "asterisco",
      "numeral" o "guion bajo". Solo quedan letras, números y la
      puntuación básica que da las pausas (. , ; : ? ! ¿ ¡).
*/

function speechClean(text){

    let t = String(text);

    // 1) código y enlaces
    t = t
        .replace(/```[\s\S]*?(```|$)/g," ")
        .replace(/https?:\/\/\S+|www\.\S+/gi," ");

    // 2) símbolos con significado → palabras
    //    (antes de quitar el markdown, que borra asteriscos)
    t = t
        // snake_case: "mi_archivo" se lee "mi archivo", no "miarchivo"
        .replace(/([\p{L}\p{N}])_+(?=[\p{L}\p{N}])/gu,"$1 ")
        .replace(/(\d)\s?[×*]\s?(\d)/g,"$1 por $2")
        .replace(/(\d)\s?x\s?(\d)/gi,"$1 por $2")
        .replace(/\$\s?(\d(?:[\d.,]*\d)?)/g,"$1 dólares")
        .replace(/€\s?(\d(?:[\d.,]*\d)?)/g,"$1 euros")
        .replace(/(\d)\s?%/g,"$1 por ciento")
        .replace(/%/g," por ciento ")
        .replace(/°\s?C\b/g," grados Celsius")
        .replace(/°\s?F\b/g," grados Fahrenheit")
        .replace(/°/g," grados ")
        .replace(/&/g," y ")
        .replace(/(\d)\s?\+\s?(\d)/g,"$1 más $2")
        .replace(/\s\+\s/g," más ")
        .replace(/÷/g," entre ")
        .replace(/=/g," igual a ")
        .replace(/(^|\s)[-−–]\s?(\d)/g,"$1menos $2")
        .replace(/(\d)\s?[-–]\s?(\d)/g,"$1 a $2");

    // markdown (negritas, encabezados, viñetas, links)
    t = stripMarkdown(t);

    // 3) emojis y símbolos
    t = t
        .replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu," ")
        // cada salto de línea sin puntuación pasa a ser una pausa
        .replace(/([^.!?:;,\s])[ \t]*\n+/g,"$1. ")
        // solo letras, números, espacios y puntuación de pausa
        .replace(/[^\p{L}\p{N}\s.,;:?!¿¡]/gu," ");

    // limpieza final de espacios y puntuación repetida
    return t
        .replace(/\s+/g," ")
        .replace(/\s+([.,;:?!])/g,"$1")
        .replace(/([.,;:?!])(\s*[.,;:])+/g,"$1")
        .replace(/^[\s.,;:]+/,"")
        .trim();

}


/*
   Un "turno de habla" agrupa una o varias frases que JARVIS dice
   seguidas (por ejemplo, las que llegan una a una desde el streaming
   de la IA). El micrófono solo se reactiva cuando TODAS las frases
   del turno terminaron y el turno fue cerrado con endSpeech().
*/

function beginSpeech(){

    const turn = {
        token: ++speechToken,
        pending: 0,
        done: false
    };

    cancelSpeech();

    ttsSpeaking = true;

    clearTimeout(restartTimer);

    // El micrófono se apaga mientras JARVIS habla.
    if(recognition && listening){

        try{
            recognition.abort();
        }catch(e){}

    }

    document.body.classList.add(
        "speaking"
    );

    return turn;

}


function finishSpeech(turn){

    // Ignoramos turnos viejos/interrumpidos.
    if(turn.token !== speechToken)
        return;

    ttsSpeaking = false;

    document.body.classList.remove(
        "speaking"
    );

    setState(
        "JARVIS",
        "Esperando siguiente orden..."
    );

    if(keepListening()){

        clearTimeout(restartTimer);

        restartTimer =
            setTimeout(
                startListening,
                400
            );

    }

}


function speakPart(turn,text){

    // Turno interrumpido: no se dice nada más.
    if(!window.speechSynthesis || turn.token !== speechToken)
        return;

    const cleanText =
        speechClean(text);

    // Si no queda nada pronunciable, no se dice nada.
    if(!/[\p{L}\p{N}]/u.test(cleanText))
        return;

    const u =
        new SpeechSynthesisUtterance(
            cleanText
        );

    u.lang =
        voiceLang();

    u.rate =
        .95;

    u.pitch =
        .85;

    const voice =
        pickSpanishVoice();

    if(voice)
        u.voice = voice;

    turn.pending++;

    function partEnded(){

        if(turn.token !== speechToken)
            return;

        turn.pending--;

        if(turn.done && turn.pending <= 0){

            finishSpeech(turn);

        }

    }

    u.onend = partEnded;
    u.onerror = partEnded;


    if(!neuralVoice || !currentUser || cleanText.length > 800){
        speechSynthesis.speak(u);
        return;
    }

    // Se pide el audio ya, pero se reproduce en orden.
    const audio = fetchVoice(cleanText);

    turn.chain = (turn.chain || Promise.resolve()).then(async function(){

        const blob = await audio;

        if(turn.token !== speechToken)
            return;

        if(blob && await playVoice(blob)){
            partEnded();
        }else if(turn.token === speechToken){
            speechSynthesis.speak(u);
        }

    });

}


function endSpeech(turn){

    turn.done = true;

    if(turn.pending <= 0){

        finishSpeech(turn);

    }

}


function speak(text){

    if(!window.speechSynthesis)
        return;

    const turn =
        beginSpeech();

    speakPart(turn,text);

    endSpeech(turn);

}


function answer(text){

    document.body.classList.remove(
        "thinking"
    );

    showTyping(false);

    addMessage(
        "jarvis",
        text
    );

    setState(
        "HABLANDO",
        "JARVIS está respondiendo..."
    );

    speak(text);

}


/* =========================
   STATE
========================= */

function setState(title,sub){

    $("stateTitle").textContent =
        title;

    $("stateSub").textContent =
        sub;

}


/* =====================================================
   INTENT ENGINE
===================================================== */

/*
   normalize(): minúsculas y sin espacios sobrantes (conserva
   acentos y ñ, para los textos que se guardan o se buscan).

   fold(): además quita acentos y signos. Se usa SOLO para comparar,
   así "¿Qué hora es?" y "que hora es" se reconocen igual y no
   dependemos de \b con letras acentuadas (JavaScript no las trata
   como parte de una palabra).
*/

function normalize(text){

    return text
        .toLowerCase()
        .trim();

}

function fold(text){

    return normalize(text)
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g,"")
        .replace(/[¿?¡!.,;:]+/g," ")
        .replace(/\s+/g," ")
        .trim();

}

function cleanQuery(text){

    return text
        .replace(/[.,;:!?¿¡\s]+$/,"")
        .trim();

}

function titleCase(word){

    return word.charAt(0).toUpperCase() + word.slice(1);

}


const OPEN_TARGETS = {

    "youtube":      { type:"open", url:"https://www.youtube.com",   name:"YouTube" },
    "google":       { type:"open", url:"https://www.google.com",    name:"Google" },
    "google maps":  { type:"open", url:"https://maps.google.com",   name:"Google Maps" },
    "maps":         { type:"open", url:"https://maps.google.com",   name:"Google Maps" },
    "instagram":    { type:"open", url:"https://www.instagram.com", name:"Instagram" },
    "gmail":        { type:"open", url:"https://mail.google.com",   name:"Gmail" },
    "whatsapp":     { type:"whatsapp" }

};

const NAME_STOP_WORDS = new Set([
    "y","e","que","pero","para","asi","soy","tengo","vivo",
    "estoy","quiero","porque","necesito","hoy"
]);


/*
   Los comandos locales solo se activan con frases CLARAS.
   Todo lo demás (preguntas abiertas) va a la IA. Antes, palabras
   sueltas como "tiempo", "dia", "carga" o "hola" capturaban
   preguntas que debía contestar la IA.
*/

function detectIntent(command){

    const raw = normalize(command);   // conserva acentos/ñ
    const c   = fold(command);        // solo para comparar


    /* CREADOR (primero, para que "hola, quién te creó" funcione) */

    if(
        /\bquien te (creo|hizo|programo|desarrollo|diseno|invento|construyo|armo)\b/.test(c) ||
        /\bquien (creo|hizo|programo|desarrollo|diseno|invento|construyo|armo) (a |este |esta |el |al )?(jarvis|asistente|app|aplicacion|programa|sistema)\b/.test(c) ||
        /\bquien (es|fue) (tu|el) (creador|programador|desarrollador|autor|dueno)\b/.test(c) ||
        /\b(tu|su) (creador|programador|desarrollador|autor)\b/.test(c) ||
        /\bquien esta detras de (ti|jarvis)\b/.test(c) ||
        /\bde quien eres (obra|creacion)\b/.test(c)
    ){

        return { type:"creator" };

    }


    /* MANTENIMIENTO (solo admins; el servidor lo vuelve a validar).
       Se revisa primero "desactivar": contiene la palabra "activa". */

    if(
        /\b(desactiva|desactivar|quita|quitar|apaga|apagar)\s+(el\s+)?(modo\s+)?mantenimiento\b/.test(c)
    ){

        return { type:"maintenance_off" };

    }

    if(
        /\b(activa|activar|enciende|encender|pon|poner)\s+(el\s+)?(modo\s+)?mantenimiento\b/.test(c) ||
        /\bmodo mantenimiento (activa|activar|on)\b/.test(c)
    ){

        return { type:"maintenance_on" };

    }


    /* DETENER ESCUCHA */

    if(
        /\b(deja|para|pare)\s+de\s+escuchar\b/.test(c) ||
        /\bdetente\b/.test(c)
    ){

        return { type:"stop" };

    }


    /* YOUTUBE */

    let yt =
        raw.match(/^(?:busca|buscar|pon|poner|reproduce|reproducir)\s+(.+?)\s+en\s+youtube[.!?\s]*$/);

    if(yt){

        return {
            type:"youtube_search",
            query:cleanQuery(yt[1])
        };

    }

    yt =
        raw.match(/(?:busca|buscar|pon|poner|reproduce|reproducir)\b.*?\byoutube\s+(.+)/);

    if(yt){

        return {
            type:"youtube_search",
            query:cleanQuery(yt[1])
        };

    }

    yt =
        raw.match(/^youtube\s+(.+)/);

    if(yt){

        return {
            type:"youtube_search",
            query:cleanQuery(yt[1])
        };

    }


    /* GOOGLE */

    let g =
        raw.match(/^(?:busca|buscar)\s+(.+?)\s+en\s+google[.!?\s]*$/);

    if(!g){

        g =
            raw.match(/^(?:busca|buscar|google)\s+(?:en\s+google\s+)?(.+)/);

    }

    if(g){

        return {
            type:"google_search",
            query:cleanQuery(g[1])
        };

    }


    /* ABRIR APPS / SITIOS */

    const open =
        c.match(/\b(?:abre|abrir|abreme|abrime)\s+(?:la\s+)?(?:app\s+de\s+|aplicacion\s+de\s+)?(google maps|maps|youtube|whatsapp|instagram|gmail|google)\b/);

    if(open){

        return OPEN_TARGETS[open[1]];

    }


    /* NOMBRE */

    if(
        /\bcomo me llamo\b/.test(c) ||
        /\bcual es mi nombre\b/.test(c)
    ){

        return { type:"recall_name" };

    }

    const nm =
        raw.match(/(?:me llamo|mi nombre es)\s+([\p{L}][\p{L}'-]*(?:\s+[\p{L}][\p{L}'-]*){0,2})/u);

    if(nm){

        const keep = [];

        for(const word of nm[1].split(/\s+/)){

            if(NAME_STOP_WORDS.has(fold(word)))
                break;

            keep.push(titleCase(word));

        }

        if(keep.length){

            return {
                type:"remember_name",
                name:keep.join(" ")
            };

        }

    }


    /* MEMORIA */

    const rem =
        raw.match(/recuerda que\s+(.+)/);

    if(rem){

        return {
            type:"remember",
            text:cleanQuery(rem[1])
        };

    }

    if(/\bque recuerdas\b/.test(c)){

        return { type:"memory" };

    }

    if(
        /\bolvida todo\b/.test(c) ||
        /\bborra (tu|la) memoria\b/.test(c)
    ){

        return { type:"clear_memory" };

    }


    /* MODO OSCURO / RECARGAR */

    if(
        /\bmodo oscuro\b/.test(c) ||
        /\bactiva(r)? (el )?oscuro\b/.test(c)
    ){

        return { type:"dark" };

    }

    if(
        /\breinicia jarvis\b/.test(c) ||
        /\brecarga(r)? (la )?(pagina|app|aplicacion)\b/.test(c) ||
        /^recarga(r)?$/.test(c)
    ){

        return { type:"reload" };

    }


    /* HORA */

    if(
        /\bque hora (es|son|tenemos)\b/.test(c) ||
        /\b(dime|dame|di|decime)\s+la\s+hora\b/.test(c) ||
        /\bhora actual\b/.test(c) ||
        /^(la )?hora$/.test(c)
    ){

        return { type:"time" };

    }


    /* FECHA */

    if(
        /\bque (dia|fecha) (es|estamos|tenemos)\b/.test(c) ||
        /\bque dia de la semana\b/.test(c) ||
        /\ba cuanto estamos\b/.test(c) ||
        /\b(dime|dame|di|decime)\s+la\s+fecha\b/.test(c) ||
        /\b(fecha|dia) de hoy\b/.test(c) ||
        /^(la )?fecha$/.test(c)
    ){

        return { type:"date" };

    }


    /* BATERÍA */

    if(
        /\b(cuanta|cuanto|que) (bateria|carga)\b/.test(c) ||
        /\bnivel de (la )?(bateria|carga)\b/.test(c) ||
        /\bestado de (la )?bateria\b/.test(c) ||
        /\bbateria (me )?(queda|tengo)\b/.test(c) ||
        /\bbateria (del|de mi) (telefono|celular|movil|dispositivo)\b/.test(c) ||
        /^(la )?bateria$/.test(c)
    ){

        return { type:"battery" };

    }


    /* SALUDO: solo si el mensaje ES un saludo corto.
       Antes, "hola, explícame la fotosíntesis" se quedaba en el saludo. */

    if(
        /^(hola|buenas|buenos dias|buenas tardes|buenas noches|hey|ey|saludos|que tal)( jarvis| amigo| a todos| como estas| que tal)?$/.test(c)
    ){

        return { type:"greeting" };

    }


    return {
        type:"ai"
    };

}


/* =====================================================
   EXECUTE INTENT
===================================================== */

function executeIntent(intent){

    switch(intent.type){

        case "time":

            const time =
                new Date()
                .toLocaleTimeString(
                    "es-SV",
                    {
                        hour:"2-digit",
                        minute:"2-digit"
                    }
                );

            answer(
                "Son las "+time.replace(/\.$/,"")+"."
            );

            break;


        case "date":

            const date =
                new Date()
                .toLocaleDateString(
                    "es-SV",
                    {
                        weekday:"long",
                        day:"numeric",
                        month:"long",
                        year:"numeric"
                    }
                );

            answer(
                "Hoy es "+date+"."
            );

            break;


        case "battery":

            getBattery();

            break;


        case "youtube_search":

            answer(
                "Buscando "+intent.query+
                " en YouTube."
            );

            setTimeout(
                function(){

                    window.open(
                        "https://www.youtube.com/results?search_query="+
                        encodeURIComponent(
                            intent.query
                        ),
                        "_blank"
                    );

                },
                700
            );

            break;


        case "google_search":

            answer(
                "Buscando "+intent.query+
                " en Google."
            );

            setTimeout(
                function(){

                    window.open(
                        "https://www.google.com/search?q="+
                        encodeURIComponent(
                            intent.query
                        ),
                        "_blank"
                    );

                },
                700
            );

            break;


        case "open":

            answer(
                "Abriendo "+intent.name+"."
            );

            setTimeout(
                function(){

                    window.open(
                        intent.url,
                        "_blank"
                    );

                },
                700
            );

            break;


        case "whatsapp":

            answer(
                "Intentando abrir WhatsApp."
            );

            setTimeout(
                function(){

                    window.location.href =
                        "whatsapp://";

                },
                700
            );

            break;


        case "remember_name":

            remember(
                "userName",
                intent.name
            );

            answer(
                "Entendido. Recordaré que te llamas "+
                intent.name+"."
            );

            break;


        case "recall_name":

            const userName =
                recall("userName");

            answer(
                userName
                ? "Te llamas "+userName+"."
                : "Todavía no me has dicho tu nombre."
            );

            break;


        case "remember":

            const key =
                "nota_"+Date.now();

            remember(
                key,
                intent.text
            );

            answer(
                "Lo recordaré durante el uso de esta aplicación."
            );

            break;


        case "memory":

            const values =
                Object.values(memory);

            if(values.length){

                answer(
                    "Recuerdo: "+
                    values.join(". ")
                );

            }else{

                answer(
                    "Mi memoria está vacía."
                );

            }

            break;


        case "clear_memory":

            memory = {};

            chatHistory = [];

            try{
                localStorage.removeItem(
                    "jarvis_memory"
                );
            }catch(e){}

            updateMemory();

            answer(
                "Mi memoria local ha sido borrada."
            );

            break;


        case "stop":

            stopListening();

            answer(
                "Modo escucha desactivado."
            );

            break;


        case "dark":

            document.body.style.background =
                "#000000";

            answer(
                "Modo oscuro activado."
            );

            break;


        case "reload":

            answer(
                "Reiniciando JARVIS."
            );

            setTimeout(
                function(){

                    location.reload();

                },
                900
            );

            break;


        case "greeting":

            const n =
                recall("userName");

            answer(
                n
                ? "Hola "+n+". ¿Qué necesitas?"
                : "Hola. ¿Qué necesitas?"
            );

            break;


        case "creator":

            answer(
                creatorInfo
            );

            break;


        case "maintenance_on":

            if(currentUser && currentUser.role === "admin"){

                toggleMaintenance(true);

            }else{

                answer(
                    "Solo un administrador puede activar el modo mantenimiento."
                );

            }

            break;


        case "maintenance_off":

            if(currentUser && currentUser.role === "admin"){

                toggleMaintenance(false);

            }else{

                answer(
                    "Solo un administrador puede desactivar el modo mantenimiento."
                );

            }

            break;


        case "ai":

            askAI(
                currentCommand
            );

            break;

    }

}


/* =====================================================
   PROCESS COMMAND
===================================================== */

let currentCommand = "";


function processCommand(text){

    currentCommand =
        text;

    const userBody =
        addMessage(
            "user",
            text
        );

    hook("decorateUser",userBody);

    const intent =
        detectIntent(text);

    // Con una foto o documento adjunto, siempre va a la IA.
    if(intent.type === "ai" || hook("hasAttachment")){

        askAI(text);

    }else{

        executeIntent(intent);

    }

}


/* =====================================================
   VOICE
===================================================== */

let lastVoiceText = "";

let lastVoiceTime = 0;


// Cómo llegó el último mensaje: "voice" (micrófono) o "text" (teclado).
// El servidor lo usa para dar el formato correcto a la respuesta.
let inputVia = "voice";

function processVoice(text){

    text = fixName(text);

    const command =
        normalize(text);

    /*
       Anti-duplicado: si por cualquier motivo el
       reconocimiento entrega la MISMA frase dos veces
       en menos de 2.5s (por ejemplo, un reinicio que se
       solapa con la sesión anterior), la segunda vez la
       ignoramos en vez de procesarla como una orden
       nueva.
    */

    const now =
        Date.now();

    if(
        command === lastVoiceText &&
        (now - lastVoiceTime) < 2500
    ){

        return;

    }

    lastVoiceText = command;

    lastVoiceTime = now;

    const heard = fold(command);

    // "Para", "silencio"...: ya se calló, no hay nada que preguntar.
    if(STOP_RE.test(heard))
        return;

    const called = /\bjarvis\b/.test(heard);

    // "Jarvis" solo (u "oye Jarvis"): espera la orden.
    if(/^((hola|oye|hey) )?jarvis$/.test(heard)){
        armedUntil = now + 8000;
        wantBeep = true;
        answer("Sí. Estoy escuchando.");
        return;
    }

    if(!autoListen && !called && now > armedUntil)
        return;

    armedUntil = 0;

    // El micrófono que tocó el usuario escucha una sola orden. Al terminar
    // de responder no se reabre solo (eso es el modo manos libres).
    if(!wakeOn)
        autoListen = false;

    // Quita la llamada del principio de la orden.
    text = text.replace(/^\s*(?:(?:hola|oye|hey)[\s,]+)?jarvis[\s,.:!]*/i,"") || text;

    inputVia = "voice";

    processCommand(text);

}


/* =====================================================
   TEXT
===================================================== */

function sendText(){

    let text =
        $("input")
        .value
        .trim();

    // Solo un adjunto, sin texto: usamos una petición por defecto.
    if(!text && hook("hasAttachment")){

        text = hook("defaultPrompt");

    }

    if(!text)
        return;

    $("input").value = "";
    growInput();

    // Escribir no activa el micrófono: solo se abre si el usuario lo toca o
    // tiene el modo manos libres encendido.
    autoListen = false;

    inputVia = "text";

    processCommand(text);

}


// El cuadro de escribir crece solo con el texto (hasta unas 6 líneas).
function growInput(){

    const el = $("input");

    if(!el) return;

    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 176) + "px";

}

$("input").addEventListener("input", growInput);

// En el celular Enter hace salto de línea (se envía con la flecha); en
// computadora Enter envía y Shift+Enter hace salto de línea.
const touchKeyboard = window.matchMedia && matchMedia("(pointer: coarse)").matches;

if(touchKeyboard) $("input").setAttribute("enterkeyhint", "enter");

$("input").addEventListener(
    "keydown",
    function(event){

        if(event.key !== "Enter" || event.shiftKey || event.isComposing || touchKeyboard)
            return;

        event.preventDefault();

        sendText();

    }
);



/* =====================================================
   BATTERY
===================================================== */

async function getBattery(){

    if(!navigator.getBattery){

        answer(
            "Tu navegador no permite consultar la batería."
        );

        return;

    }

    try{

        const battery =
            await navigator.getBattery();

        const level =
            Math.round(
                battery.level*100
            );

        updateBatteryBadge(level);

        answer(
            "La batería está al "+
            level+" por ciento."
        );

    }catch(e){

        answer(
            "No pude consultar la batería."
        );

    }

}


function updateBatteryBadge(level){

    const badge = $("battery");

    badge.textContent =
        level+"%";

    badge.classList.remove("warn","critical");

    if(level <= 15){

        badge.classList.add("critical");

    }else if(level <= 30){

        badge.classList.add("warn");

    }

}


/* =====================================================
   IA
===================================================== */

/*
   Historial de la conversación con la IA (solo en memoria).
   Se envía junto con cada mensaje para que JARVIS recuerde de qué
   se estaba hablando. El servidor lo vuelve a validar y recortar.
*/

const MAX_CLIENT_HISTORY = 10;

let chatHistory = [];

let aiRequestId = 0;

let aiAbort = null;


function getProfile(){

    const personalitySelect =
        $("personality");

    return {

        userName:
            String(
                recall("userName") ||
                settings.userName ||
                ""
            ),

        personality:
            settings.personality ||
            (personalitySelect ? personalitySelect.value : "") ||
            "jarvis",

        custom:
            String(settings.custom || "")

    };

}


function stopThinking(){

    document.body.classList.remove(
        "thinking"
    );

    showTyping(false);

}


function rememberExchange(userText,assistantText){

    chatHistory.push(
        { role:"user", content:userText },
        { role:"assistant", content:assistantText }
    );

    if(chatHistory.length > MAX_CLIENT_HISTORY){

        chatHistory =
            chatHistory.slice(-MAX_CLIENT_HISTORY);

    }

    // extras.js guarda la conversación completa (historial de chats).
    hook("onExchange",userText,assistantText);

}


async function askAI(text){

    if(navigator.onLine === false){

        answer(
            "Estás sin conexión a internet. La inteligencia artificial necesita conexión, pero mis comandos locales siguen funcionando."
        );

        return;

    }

    // Si había una respuesta en curso, la cancelamos.
    if(aiAbort){

        try{
            aiAbort.abort();
        }catch(e){}

    }

    const requestId = ++aiRequestId;

    const controller = new AbortController();

    aiAbort = controller;

    // Muestra el botón "Detener" mientras la IA trabaja.
    document.body.classList.add("busy");

    document.body.classList.add(
        "thinking"
    );

    showTyping(true);

    setState(
        "IA ACTIVA",
        "JARVIS está pensando..."
    );


    // ¿Sigue vigente esta petición (no la reemplazó otra)?
    const isCurrent = () => requestId === aiRequestId;


    let turn = null;          // turno de voz (streaming)
    let body = null;          // burbuja del mensaje
    let full = "";            // texto completo recibido
    let speakBuf = "";        // texto pendiente de decir
    let inCode = false;       // dentro de un bloque ``` (no se lee)
    let usedModel = "";       // modelo que contestó
    let sources = [];         // fuentes de la búsqueda web (si hubo)
    let usedConnectors = [];  // conectores (Notion, GitHub…) de los que salieron datos
    let think = null;         // desplegable "Pensando..." (si el modelo razona)
    let shown = 0;            // caracteres ya dibujados (escritura suave)
    let revealFrame = 0;


    // Escritura suave: el texto aparece a ritmo constante en lugar de a
    // saltos; si se acumula mucho, acelera para no quedarse atrás.
    function revealStep(){

        revealFrame = 0;

        if(!body || !body.isConnected)
            return;

        const pending = full.length - shown;

        if(pending > 0){

            shown += Math.max(2, Math.ceil(pending / 10));

            if(shown > full.length)
                shown = full.length;

            renderMessageBody(body,full.slice(0,shown));

            hook("streamCaret",body,true);

            scrollMessages();

        }

        if(shown < full.length)
            revealFrame = requestAnimationFrame(revealStep);

    }

    // Dibuja de golpe lo que falte (al terminar, detener o fallar).
    function flushReveal(){

        if(revealFrame)
            cancelAnimationFrame(revealFrame);

        revealFrame = 0;

        if(body && shown < full.length){

            shown = full.length;

            renderMessageBody(body,full);

        }

        hook("streamCaret",body,false);

        if(think)
            think.finish();

    }


    // Crea la burbuja de JARVIS (con el razonamiento, la respuesta o ambos).
    function ensureBody(){

        if(body)
            return;

        stopThinking();

        body =
            addMessage("jarvis","");

        if(usedModel){

            body.parentNode
                .querySelector(".who")
                .title = usedModel;

            body.parentNode
                .querySelector(".time")
                .textContent += " · "+usedModel;

        }

    }


    // Aviso mientras JARVIS consulta un conector ("Consultando Notion…").
    function onTool(tool){

        if(!tool || typeof tool.name !== "string")
            return;

        ensureBody();

        hook("connectorChip",body,tool);

        if(tool.state === "start")
            setState(
                "CONSULTANDO",
                "Consultando "+tool.name+"..."
            );

        scrollMessages();

    }


    function onThink(piece){

        ensureBody();

        if(!think)
            think = hook("thinkBox",body) || null;

        if(think)
            think.add(piece);

        setState(
            "PENSANDO",
            "JARVIS está razonando..."
        );

    }


    function flushSpeech(final){

        if(!turn)
            return;

        if(final){

            // Si quedó un marcador sin cerrar, no se lee.
            speakBuf = speakBuf.replace(/\[\[\s*imagen[^\]]*$/i,"");

            if(speakBuf.trim())
                speakPart(turn,speakBuf);

            speakBuf = "";

            return;

        }

        // Hablamos hasta la última frase completa, pero sin
        // trocear de más: mínimo ~30 caracteres por bloque.
        const re = /[.!?…]+(?=\s)|\n/g;

        // Un marcador [[imagen: ...]] a medio llegar se espera completo.
        const openMark = speakBuf.search(/\[\[?\s*(?:imagen[^\]]*)?$/i);
        const readable = openMark >= 0 ? speakBuf.slice(0,openMark) : speakBuf;

        let cut = -1;
        let m;

        while((m = re.exec(readable)) !== null){

            cut = m.index + m[0].length;

        }

        if(cut >= 30){

            speakPart(
                turn,
                speakBuf.slice(0,cut)
            );

            speakBuf =
                speakBuf.slice(cut);

        }

    }


    function onDelta(piece){

        if(!full){

            ensureBody();

            if(think)
                think.finish();

            setState(
                "HABLANDO",
                "JARVIS está respondiendo..."
            );

            if(window.speechSynthesis){

                turn = beginSpeech();

            }

        }

        full += piece;

        if(!revealFrame)
            revealFrame = requestAnimationFrame(revealStep);

        // Lo que está dentro de ``` no se lee en voz alta.
        piece.split("```").forEach(function(part,index){

            if(index > 0)
                inCode = !inCode;

            if(!inCode && !hook("silentSpeech"))
                speakBuf += part;

        });

        // El marcador [[imagen: ...]] (descripción en inglés) nunca se lee.
        speakBuf = speakBuf.replace(/\[\[\s*imagen\s*:[^\]]*\]\]/gi,"");

        flushSpeech(false);

    }


    function closeVoiceTurn(){

        if(turn){

            flushSpeech(true);

            endSpeech(turn);

        }else{

            setState(
                "JARVIS",
                "Esperando siguiente orden..."
            );

        }

    }


    // Foto / documento adjuntos y búsqueda web (ver extras.js).
    const att = hook("getAttachment") || {};

    const webSearch = hook("webOn") === true;

    hook("afterSend");

    try{

        const response =
            await fetch(
                "/api/chat",
                {
                    method:"POST",

                    headers:{
                        "Content-Type":
                            "application/json"
                    },

                    body:JSON.stringify({
                        messages:
                            chatHistory.concat([
                                {
                                    role:"user",
                                    content:text
                                }
                            ]),
                        stream:true,
                        model:settings.model || "",
                        effort:modelSupportsEffort(settings.model) ? currentEffort() : undefined,
                        profile:getProfile(),
                        inputMode:inputVia,
                        image:att.images ? undefined : att.image || undefined,
                        images:att.images || undefined,
                        document:att.document || undefined,
                        webSearch:webSearch || undefined,
                        projectId:hook("projectId") || undefined,
                        chatId:hook("chatId") || undefined,
                        showThinking:hook("showThinking") === true || undefined
                    }),

                    signal:controller.signal
                }
            );

        if(!isCurrent())
            return;

        // Aviso de uso (porcentaje de la ventana de 5 h).
        if(window.JXQuota)
            JXQuota.fromResponse(response);

        if(response.status === 401){

            stopThinking();

            if(currentUser){

                answer(
                    "Tu sesión expiró. Vuelve a iniciar sesión."
                );

                setTimeout(
                    () => location.reload(),
                    2500
                );

            }else{

                answer(
                    "Para usar la inteligencia artificial necesitas iniciar sesión con Google. Los demás comandos (hora, batería, búsquedas, memoria, etc.) funcionan sin cuenta."
                );

            }

            return;

        }

        if(response.status === 503){

            stopThinking();

            maintenanceActive = true;

            applyMaintenanceUI();

            // Trae el tiempo estimado y los detalles.
            checkMaintenance();

            answer(
                "JARVIS está en mantenimiento en este momento. Vuelve a intentarlo más tarde."
            );

            return;

        }

        const contentType =
            response.headers.get("content-type") || "";


        // Respuestas de error o respuesta normal (sin stream) en JSON.
        if(!contentType.includes("text/event-stream")){

            let data = null;

            try{
                data = await response.json();
            }catch(e){}

            if(!isCurrent())
                return;

            stopThinking();

            if(response.ok && data && data.ok && data.text){

                if(data.usage && window.JXQuota && JXQuota.fromUsage)
                    JXQuota.fromUsage(data.usage);

                rememberExchange(text,data.text);

                answer(data.text);

            }else if(
                data &&
                data.error &&
                (response.status === 429 || response.status === 504)
            ){

                if(window.JXQuota)
                    JXQuota.fromError(data);

                answer(
                    window.JXQuota && JXQuota.message
                        ? JXQuota.message(data)
                        : data.error
                );

            }else if(data && data.error){

                // Error del servidor con motivo (falta API key, plan, proveedor de IA caído...):
                // se muestra el motivo real en vez del mensaje genérico.
                console.log("IA:",response.status,data.error);

                answer(
                    "⚠️ " + data.error +
                    " (código " + response.status + ")"
                );

            }else{

                throw new Error(
                    "IA no disponible (HTTP " + response.status + ")"
                );

            }

            return;

        }


        // --- Respuesta en streaming ---

        const reader =
            response.body.getReader();

        const decoder =
            new TextDecoder();

        let buffer = "";
        let finished = false;
        let streamError = null;

        while(true){

            const chunk =
                await reader.read();

            if(!isCurrent()){

                try{
                    reader.cancel();
                }catch(e){}

                return;

            }

            if(chunk.done)
                break;

            buffer +=
                decoder.decode(
                    chunk.value,
                    { stream:true }
                );

            let end;

            while((end = buffer.indexOf("\n\n")) !== -1){

                const eventText =
                    buffer.slice(0,end);

                buffer =
                    buffer.slice(end + 2);

                const line =
                    eventText
                    .split("\n")
                    .find(l => l.startsWith("data:"));

                if(!line)
                    continue;

                let payload;

                try{

                    payload =
                        JSON.parse(
                            line.slice(5).trim()
                        );

                }catch(e){

                    continue;

                }

                if(payload.model){

                    usedModel = payload.model;

                }else if(Array.isArray(payload.sources)){

                    sources = payload.sources;

                }else if(payload.tool && typeof payload.tool === "object"){

                    onTool(payload.tool);

                }else if(Array.isArray(payload.used)){

                    usedConnectors = payload.used;

                }else if(typeof payload.t === "string"){

                    onDelta(payload.t);

                }else if(typeof payload.r === "string"){

                    onThink(payload.r);

                }else if(payload.error){

                    streamError = payload.error;

                }else if(payload.usage && typeof payload.usage === "object"){

                    // Uso actualizado tras la respuesta (porcentaje de la ventana de 5 h).
                    if(window.JXQuota && JXQuota.fromUsage)
                        JXQuota.fromUsage(payload.usage);

                }else if(payload.done){

                    finished = true;

                }

            }

        }

        if(!isCurrent())
            return;

        flushReveal();

        if(!full){

            // No llegó ningún texto (quizá solo razonamiento).
            if(body)
                body.parentNode.remove();

            stopThinking();

            answer(
                streamError ||
                "No pude obtener una respuesta de la IA. Inténtalo de nuevo."
            );

            return;

        }

        closeVoiceTurn();

        if(finished && !streamError){

            rememberExchange(text,full);

            hook("connectorSources",body,usedConnectors);

            hook("decorate",body,full,sources,text);

        }else{

            addMessage(
                "jarvis",
                "⚠️ La respuesta se cortó antes de terminar."
            );

        }

    }catch(error){

        // El usuario pulsó "Detener": conservamos lo que ya llegó.
        if(controller.userStopped){

            flushReveal();

            stopThinking();

            if(turn){

                cancelSpeech();

                finishSpeech(turn);

            }else{

                setState(
                    "JARVIS",
                    "Esperando siguiente orden..."
                );

            }

            if(full){

                rememberExchange(text,full+" …");

                hook("connectorSources",body,usedConnectors);

            hook("decorate",body,full,sources,text);

            }

            return;

        }

        if(!isCurrent())
            return;

        console.log(
            "IA:",
            error
        );

        stopThinking();

        flushReveal();

        if(body){

            closeVoiceTurn();

            addMessage(
                "jarvis",
                "⚠️ Se perdió la conexión a mitad de la respuesta."
            );

            return;

        }

        answer(
            navigator.onLine === false
                ? "Parece que no tienes conexión a internet. Mis comandos locales siguen funcionando; vuelve a intentarlo cuando regrese la señal."
                : "No pude comunicarme con el módulo de inteligencia artificial. Mis comandos locales siguen funcionando."
        );

    }finally{

        if(aiAbort === controller){

            aiAbort = null;

            document.body.classList.remove("busy");

        }

    }

}


/* =====================================================
   SETTINGS
===================================================== */

function toggleSettings(){

    $("settings")
        .classList
        .toggle("show");

}


function saveSettings(){

    const userName =
        $("name")
        .value
        .trim();

    const personality =
        $("personality")
        .value;

    // El modelo se elige en el menú junto al cuadro de escritura.
    const model =
        settings.model ||
        "";

    const custom =
        $("custom")
        .value
        .trim()
        .slice(0,500);

    settings = {
        userName,
        personality,
        model,
        custom,
        web:settings.web,
        effort:settings.effort
    };

    showModelInfo();

    safeSet(
        "jarvis_settings",
        settings
    );

    if(userName){

        remember(
            "userName",
            userName
        );

    }

    answer(
        "Configuración guardada."
    );

    toggleSettings();

}


/* =====================================================
   INITIALIZE
===================================================== */

function initialize(){

    checkAuth();

    updateMemory();

    buildVoiceBars();

    if(settings.userName){

        $("name").value =
            settings.userName;

    }

    if(settings.personality){

        $("personality").value =
            settings.personality;

    }

    if(settings.custom){

        $("custom").value =
            settings.custom;

    }

    setupVoice();

    setupHandsFree();

    // Al arrancar solo se actualiza el indicador, sin mensaje en el chat.
    if(navigator.getBattery){
        navigator.getBattery()
            .then(b => updateBatteryBadge(Math.round(b.level*100)))
            .catch(() => {});
    }

    // Sin saludo hablado al entrar: la app arranca en silencio.

}


initialize();


/* =====================================================
   SERVICE WORKER
===================================================== */

if(
    "serviceWorker" in navigator
){

    navigator.serviceWorker
        .register("sw.js")
        .catch(
            error =>
                console.log(
                    "SW:",
                    error
                )
        );

}

