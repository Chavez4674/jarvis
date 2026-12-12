/* =====================================================
   JARVIS 4.2 - EXTRAS
   Historial de chats, adjuntos (foto, PDF, texto), búsqueda web,
   detener/regenerar, compartir, aviso sin conexión y atajos.

   Se carga DESPUÉS de app.js y se conecta con él mediante
   window.JX (ver la función hook() en app.js).
===================================================== */

(function(){

"use strict";

const JX = window.JX = window.JX || {};


/* =========================
   AVISOS (toast)
========================= */

let toastTimer = null;

function toast(message){

    let el = $("toast");

    if(!el){

        el = document.createElement("div");
        el.id = "toast";
        el.className = "toast";
        el.setAttribute("role","status");
        document.body.appendChild(el);

    }

    el.textContent = message;
    el.classList.add("show");

    clearTimeout(toastTimer);

    toastTimer = setTimeout(
        () => el.classList.remove("show"),
        3200
    );

}

JX.toast = toast;

// Lo usa el menú lateral (sidebar.js): este archivo es un bloque privado.
JX.chats = {
    list: () => store.list(),
    remove: id => store.remove(id),
    open: id => openChat(id),
    getCurrentId: () => currentChatId,
    clearCurrentId: () => { currentChatId = null; },
    // Para editar mensajes y cambiar de versión (claude2.js).
    editAt: (index,text) => editAt(index,text),
    switchVersion: (index,dir) => switchVersion(index,dir),
    versionInfo: index => versionInfo(index),
    logAt: index => chatLog[index],
    getProjectId: () => chatProjectId,
    setProjectId: id => { chatProjectId = id || null; if(chatLog.length) schedulePersist(); }
};


// Id del chat actual (se crea si hace falta). app.js lo manda con cada mensaje
// para que el servidor ubique el resumen de lo hablado antes en este chat.
JX.chatId = () => currentChatId || (currentChatId = newId());


/* =========================
   ESTADO DEL SERVIDOR
========================= */

JX.status = null;

fetch("/api/status",{ cache:"no-store" })
    .then(r => r.json())
    .then(data => {

        JX.status = data;

        renderWeb();

    })
    .catch(() => {});


/* =========================
   HISTORIAL DE CHATS
========================= */

let chatLog = [];          // conversación completa (se guarda)
let currentChatId = null;
let saveTimer = null;
let chatVersions = {};     // versiones de mensajes editados (ver editAt)
let chatTitle = null;      // título puesto por la IA
let chatProjectId = null;  // proyecto al que pertenece el chat
let pendingUserEl = null;  // burbuja del último mensaje enviado

const LOCAL_KEY = "jarvis_chats";

function newId(){

    return "c" +
        Date.now().toString(36) +
        Math.random().toString(36).slice(2,8);

}

function localLoad(){

    try{

        const value =
            JSON.parse(localStorage.getItem(LOCAL_KEY) || "[]");

        return Array.isArray(value) ? value : [];

    }catch(e){

        return [];

    }

}

function localSave(list){

    let data = list.slice(0,20);

    while(true){

        try{

            localStorage.setItem(LOCAL_KEY,JSON.stringify(data));

            return;

        }catch(e){

            // Sin espacio: soltamos el chat más viejo y reintentamos.
            if(data.length <= 1)
                return;

            data = data.slice(0,-1);

        }

    }

}

const JSON_HEADERS = { "Content-Type":"application/json" };

/*
   Con sesión iniciada los chats viven en el servidor (base de datos);
   sin sesión, en este dispositivo (localStorage).
*/

const store = {

    async list(){

        if(currentUser){

            const response = await fetch("/api/chats");

            if(!response.ok)
                throw new Error("http "+response.status);

            const data = await response.json();

            JX.serverPersistent = data.persistent;

            return data.chats || [];

        }

        return localLoad()
            .sort((a,b) => b.updatedAt - a.updatedAt)
            .map(c => ({
                id:c.id,
                title:c.title,
                updatedAt:c.updatedAt,
                count:c.messages.length,
                projectId:c.projectId || null
            }));

    },

    async get(id){

        if(currentUser){

            const response =
                await fetch("/api/chats/"+encodeURIComponent(id));

            const data = await response.json();

            return data.ok ? data.chat : null;

        }

        return localLoad().find(c => c.id === id) || null;

    },

    async save(id,title,messages,extra){

        extra = extra || {};

        if(currentUser){

            await fetch(
                "/api/chats/"+encodeURIComponent(id),
                {
                    method:"PUT",
                    headers:JSON_HEADERS,
                    body:JSON.stringify({
                        title,
                        messages,
                        versions:extra.versions || undefined,
                        projectId:extra.projectId || undefined
                    })
                }
            );

            return;

        }

        const list = localLoad().filter(c => c.id !== id);

        // En el dispositivo se guardan los últimos 60 mensajes; si se
        // recorta, las versiones ya no cuadran y se descartan.
        list.unshift({
            id,
            title,
            updatedAt:Date.now(),
            messages:messages.slice(-60),
            versions:messages.length <= 60 ? extra.versions || null : null,
            projectId:extra.projectId || null
        });

        localSave(list);

    },

    async remove(id){

        if(currentUser){

            await fetch(
                "/api/chats/"+encodeURIComponent(id),
                { method:"DELETE" }
            );

            return;

        }

        localSave(localLoad().filter(c => c.id !== id));

    },

    async clearAll(){

        if(currentUser){

            await fetch("/api/chats",{ method:"DELETE" });

            return;

        }

        try{
            localStorage.removeItem(LOCAL_KEY);
        }catch(e){}

    }

};


async function persistNow(){

    if(!chatLog.length)
        return;

    if(!currentChatId)
        currentChatId = newId();

    const first = chatLog.find(m => m.role === "user");

    const title = chatTitle ||
        (first ? first.content : "Conversación")
        .replace(/\s+/g," ")
        .trim()
        .slice(0,50) || "Conversación";

    try{

        await store.save(currentChatId,title,chatLog,{
            versions:Object.keys(chatVersions).length ? chatVersions : null,
            projectId:chatProjectId
        });

    }catch(e){

        console.log("Guardar chat:",e);

    }

}

function schedulePersist(){

    clearTimeout(saveTimer);

    saveTimer = setTimeout(persistNow,500);

}

// Si la app pasa a segundo plano, guardamos ya.
document.addEventListener("visibilitychange",function(){

    if(document.visibilityState === "hidden"){

        clearTimeout(saveTimer);

        persistNow();

    }

});

// app.js llama a esto cuando termina un intercambio con la IA.
JX.onExchange = function(userText,assistantText){

    chatLog.push(
        { role:"user", content:userText },
        { role:"assistant", content:assistantText }
    );

    if(chatLog.length > 200){

        const cut = chatLog.length - 200;

        chatLog = chatLog.slice(cut);

        // Las versiones van por posición: se corren o se descartan.
        const moved = {};

        Object.keys(chatVersions).forEach(function(k){
            if(+k - cut >= 0) moved[+k - cut] = chatVersions[k];
        });

        chatVersions = moved;

    }

    // La burbuja del usuario queda marcada con su posición en el chat
    // (para el botón Editar y las flechas de versiones).
    if(pendingUserEl && pendingUserEl.isConnected){

        tagUser(pendingUserEl.closest(".message"),chatLog.length - 2);

    }

    pendingUserEl = null;

    schedulePersist();

    autoTitle(userText,assistantText);

};

// newChat() (ui.js) llama a esto.
JX.resetChat = function(){

    clearTimeout(saveTimer);

    chatLog = [];

    chatVersions = {};

    chatTitle = null;

    chatProjectId = (JX.projects && JX.projects.activeId()) || null;

    currentChatId = null;

    clearAttachment();

};


/* =========================
   TÍTULO AUTOMÁTICO (IA)
========================= */

function autoTitle(userText,assistantText){

    if(!currentUser || chatTitle || chatLog.length !== 2)
        return;

    const chatId = currentChatId;

    fetch("/api/title",{
        method:"POST",
        headers:JSON_HEADERS,
        body:JSON.stringify({ user:userText, reply:assistantText })
    })
        .then(r => r.ok ? r.json() : null)
        .then(function(data){

            if(!data || !data.title)
                return;

            // Si el usuario ya cambió de chat, no se toca.
            if(chatId && chatId !== currentChatId)
                return;

            chatTitle = data.title;

            schedulePersist();

            setTimeout(function(){
                if(window.JXSidebar) JXSidebar.refresh();
            },900);

        })
        .catch(() => {});

}


/* =========================
   EDITAR MENSAJES Y VERSIONES
   Cada mensaje editado guarda las ramas anteriores:
   chatVersions[i] = { active, list:[ { messages, versions }, ... ] }
   donde i es la posición del mensaje del usuario en chatLog.
========================= */

const MAX_VERSIONS = 10;

function tagUser(messageEl,index){

    if(!messageEl)
        return;

    messageEl.dataset.log = String(index);

    hook("userTagged",messageEl,index);

}

function versionInfo(index){

    const entry = chatVersions[index];

    return entry
        ? { active:entry.active, total:entry.list.length }
        : { active:0, total:1 };

}

// Rama actual desde la posición i (con sus propias versiones internas).
function snapshotTail(i){

    const nested = {};

    Object.keys(chatVersions).forEach(function(k){
        if(+k > i) nested[k] = chatVersions[k];
    });

    return {
        messages:chatLog.slice(i),
        versions:Object.keys(nested).length ? nested : null
    };

}

function dropVersionsAfter(i){

    Object.keys(chatVersions).forEach(function(k){
        if(+k > i) delete chatVersions[k];
    });

}

function rebuildHistory(){

    let recent = chatLog.slice(-MAX_CLIENT_HISTORY);

    while(recent.length && recent[0].role !== "user")
        recent = recent.slice(1);

    chatHistory = recent;

}

// Vuelve a dibujar el chat completo desde chatLog.
function renderLog(){

    JX.restoring = true;

    try{
        paintLog();
    }finally{
        JX.restoring = false;
    }

}

function paintLog(){

    document.querySelectorAll(".message").forEach(m => m.remove());

    let lastUser = "";

    chatLog.forEach(function(m,index){

        const body = addMessage(
            m.role === "user" ? "user" : "jarvis",
            m.content
        );

        if(m.role === "user"){

            lastUser = m.content;

            tagUser(body.parentNode,index);

        }else{

            JX.decorate(body,m.content,[],lastUser);

        }

    });

    scrollMessages();

}

JX.renderLog = renderLog;

function editAt(index,text){

    text = String(text || "").trim();

    if(!text || document.body.classList.contains("busy"))
        return false;

    if(!chatLog[index] || chatLog[index].role !== "user")
        return false;

    let entry = chatVersions[index];

    if(entry){

        entry.list[entry.active] = snapshotTail(index);

    }else{

        entry = chatVersions[index] = { active:0, list:[snapshotTail(index)] };

    }

    dropVersionsAfter(index);

    chatLog = chatLog.slice(0,index);

    // La nueva rama se llena cuando llegue la respuesta (onExchange).
    entry.list.push({ messages:[], versions:null });

    if(entry.list.length > MAX_VERSIONS)
        entry.list.shift();

    entry.active = entry.list.length - 1;

    rebuildHistory();

    renderLog();

    // Se envía como un mensaje nuevo, siempre a la IA.
    inputVia = "text";

    const body = addMessage("user",text);

    pendingUserEl = body;

    askAI(text);

    return true;

}

function switchVersion(index,dir){

    const entry = chatVersions[index];

    if(!entry || document.body.classList.contains("busy"))
        return;

    const next = entry.active + dir;

    if(next < 0 || next >= entry.list.length)
        return;

    const current = snapshotTail(index);

    dropVersionsAfter(index);

    const target = entry.list[next];

    // Una rama vacía (la respuesta falló) no se guarda como versión.
    if(current.messages.length){

        entry.list[entry.active] = current;
        entry.active = next;

    }else{

        entry.list.splice(entry.active,1);
        entry.active = entry.list.indexOf(target);

    }

    chatLog = chatLog.slice(0,index).concat(target.messages);

    Object.assign(chatVersions,target.versions || {});

    // La rama activa vive en chatLog; aquí queda vacía para no duplicarla.
    entry.list[entry.active] = { messages:[], versions:null };

    if(entry.list.length < 2)
        delete chatVersions[index];

    rebuildHistory();

    renderLog();

    schedulePersist();

}


function formatDate(ms){

    try{

        return new Date(ms).toLocaleString(
            "es-SV",
            { day:"2-digit", month:"short", hour:"2-digit", minute:"2-digit" }
        );

    }catch(e){

        return "";

    }

}

let deleteArmed = null;

JX.renderHistory = async function(){

    const list = $("historyList");
    const info = $("historyInfo");

    list.textContent = "";

    info.textContent = "Cargando...";

    if(window.jxSkeleton)
        window.jxSkeleton(list,4);

    let chats = [];

    try{

        chats = await store.list();

        list.textContent = "";

    }catch(e){

        list.textContent = "";

        info.textContent = "No pude cargar tus chats. Revisa tu conexión.";

        return;

    }

    if(!currentUser){

        info.textContent =
            "Guardados solo en este dispositivo. Inicia sesión para tenerlos en tu cuenta.";

    }else if(JX.serverPersistent === false){

        info.textContent =
            "⚠️ El servidor no tiene base de datos: estos chats se perderán si se reinicia.";

    }else{

        info.textContent = "Guardados en tu cuenta.";

    }

    if(!chats.length){

        const empty = document.createElement("div");

        empty.className = "card muted";

        empty.textContent =
            "Todavía no tienes conversaciones guardadas. Habla con JARVIS y aparecerán aquí.";

        list.appendChild(empty);

        return;

    }

    chats.forEach(function(chat){

        const row = document.createElement("div");

        row.className = "card row chatRow";

        const open = document.createElement("button");

        open.type = "button";

        open.className = "chatOpen";

        const title = document.createElement("strong");

        title.textContent = chat.title;

        const meta = document.createElement("span");

        meta.className = "muted";

        meta.textContent =
            formatDate(chat.updatedAt) + " · " +
            Math.ceil(chat.count/2) + " intercambios";

        open.append(title,meta);

        open.addEventListener("click",() => openChat(chat.id));

        const del = document.createElement("button");

        del.type = "button";

        del.className = "chatDel";

        del.textContent = "✕";

        del.setAttribute("aria-label","Borrar chat");

        del.addEventListener("click",async function(){

            // Primer toque: pide confirmación; segundo: borra.
            if(deleteArmed !== chat.id){

                deleteArmed = chat.id;

                del.textContent = "¿Borrar?";

                del.classList.add("armed");

                setTimeout(function(){

                    if(deleteArmed === chat.id){

                        deleteArmed = null;
                        del.textContent = "✕";
                        del.classList.remove("armed");

                    }

                },3000);

                return;

            }

            deleteArmed = null;

            try{

                await store.remove(chat.id);

                if(chat.id === currentChatId)
                    currentChatId = null;

            }catch(e){

                toast("No pude borrarlo.");

            }

            JX.renderHistory();

        });

        row.append(open,del);

        list.appendChild(row);

    });

};

async function openChat(id){

    let chat = null;

    try{

        chat = await store.get(id);

    }catch(e){}

    if(!chat || !Array.isArray(chat.messages)){

        toast("No pude abrir ese chat.");

        return;

    }

    newChat();   // limpia pantalla, voz y respuestas en curso

    currentChatId = chat.id;

    chatLog = chat.messages.slice();

    chatVersions =
        chat.versions && typeof chat.versions === "object" ? chat.versions : {};

    chatTitle = null;

    chatProjectId = chat.projectId || null;

    if(JX.projects)
        JX.projects.setActive(chatProjectId,{ keepChat:true });

    rebuildHistory();

    renderLog();

    showView("home");

    setState("JARVIS","Chat recuperado. Puedes continuar.");

    scrollMessages();

}


/* =========================
   ACCIONES DEL MENSAJE: copiar, regenerar, fuentes
========================= */

let lastUserText = "";
let lastSentImage = null;
let regenImage = null;

function refreshRegen(){

    const all = document.querySelectorAll(".message");

    const last = all[all.length - 1];

    document.querySelectorAll(".regenBtn").forEach(function(btn){

        btn.hidden = btn.closest(".message") !== last;

    });

    const share = $("shareBtn");

    if(share)
        share.hidden = all.length === 0;

}

new MutationObserver(refreshRegen)
    .observe($("messages"),{ childList:true });

function regenerate(){

    if(document.body.classList.contains("busy"))
        return;

    const messages = document.querySelectorAll(".message");

    const last = messages[messages.length - 1];

    if(!last || !last.classList.contains("jarvis") || !lastUserText)
        return;

    regenImage = lastSentImage;

    // Si la última respuesta está guardada, regenerar crea otra versión
    // (flechas ‹ 1/2 ›) en lugar de borrar la anterior.
    const index = chatLog.length - 2;

    if(
        last.previousElementSibling &&
        last.previousElementSibling.dataset.log === String(index) &&
        chatLog[index] && chatLog[index].role === "user" &&
        editAt(index,chatLog[index].content)
    ){
        return;
    }

    last.remove();

    // Quitamos la respuesta anterior del historial y del chat guardado.
    if(chatHistory.length >= 2)
        chatHistory = chatHistory.slice(0,-2);

    if(chatLog.length >= 2)
        chatLog = chatLog.slice(0,-2);

    askAI(lastUserText);

}

JX.decorate = function(body,full,sources,userText){

    const message = body.parentNode;

    if(!message)
        return;

    lastUserText = userText;

    if(Array.isArray(sources) && sources.length){

        const box = document.createElement("div");

        box.className = "sources";

        const label = document.createElement("span");

        label.textContent = "Fuentes:";

        box.appendChild(label);

        sources.forEach(function(source){

            // Solo enlaces http(s) (el servidor ya los filtra también).
            if(!/^https?:\/\//i.test(source.url))
                return;

            const a = document.createElement("a");

            a.href = source.url;
            a.target = "_blank";
            a.rel = "noopener noreferrer";
            a.textContent = source.site || source.title;

            box.appendChild(a);

        });

        message.appendChild(box);

    }

    const bar = document.createElement("div");

    bar.className = "msgActions";

    const copy = document.createElement("button");

    copy.type = "button";
    copy.innerHTML = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2.5"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/></svg><span class="lbl">Copiar</span>';
    copy.addEventListener("click",() => copyText(full,copy));

    const regen = document.createElement("button");

    regen.type = "button";
    regen.className = "regenBtn";
    regen.innerHTML = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 0 0-14.5-4.5L4 8M4 4v4h4M4 13a8 8 0 0 0 14.5 4.5L20 16M20 20v-4h-4"/></svg><span class="lbl">Regenerar</span>';
    regen.addEventListener("click",regenerate);

    bar.append(copy,regen);

    message.appendChild(bar);

    refreshRegen();

};


/* =========================
   DETENER
========================= */

$("stopBtn").addEventListener("click",function(){

    if(aiAbort){

        aiAbort.userStopped = true;

        try{
            aiAbort.abort();
        }catch(e){}

    }else if(document.body.classList.contains("speaking")){

        beginSpeechReset();

    }

});


/* =========================
   COMPARTIR / EXPORTAR
========================= */

function transcript(){

    let source = chatLog;

    if(!source.length){

        source = [...document.querySelectorAll(".message")].map(el => ({
            role: el.classList.contains("user") ? "user" : "assistant",
            content: (el.querySelector(".body") || {}).textContent || ""
        }));

    }

    const lines = [
        "Conversación con JARVIS",
        new Date().toLocaleString("es-SV"),
        ""
    ];

    source.forEach(function(m){

        lines.push(
            (m.role === "user" ? "Tú" : "JARVIS") + ": " + m.content,
            ""
        );

    });

    return lines.join("\n");

}

async function shareChat(){

    if(!document.querySelector(".message")){

        toast("No hay nada que compartir todavía.");

        return;

    }

    const text = transcript();

    // 1) Hoja de compartir del teléfono (WhatsApp, Drive, correo...).
    if(navigator.share){

        try{

            await navigator.share({
                title:"Conversación con JARVIS",
                text
            });

            return;

        }catch(e){

            if(e && e.name === "AbortError")
                return;

        }

    }

    // 2) Descargar como archivo de texto.
    try{

        const blob = new Blob([text],{ type:"text/plain;charset=utf-8" });

        const url = URL.createObjectURL(blob);

        const a = document.createElement("a");

        a.href = url;
        a.download = "conversacion-jarvis.txt";

        document.body.appendChild(a);
        a.click();
        a.remove();

        setTimeout(() => URL.revokeObjectURL(url),2000);

        toast("Conversación descargada.");

        return;

    }catch(e){}

    // 3) Copiar al portapapeles.
    try{

        await navigator.clipboard.writeText(text);

        toast("Conversación copiada.");

    }catch(e){

        toast("No pude compartir la conversación.");

    }

}

$("shareBtn").addEventListener("click",shareChat);


/* =========================
   ADJUNTOS: varias fotos, PDF, Word, Excel, PowerPoint,
   texto/código y archivos .zip (se leen en el navegador)
========================= */

const MAX_IMAGES = 4;
const MAX_DOCS = 12;
const MAX_DOC_TOTAL = 40000;     // caracteres que se mandan a la IA (igual que el servidor)
const MAX_FILE_CHARS = 15000;    // por archivo
const MAX_ZIP_BYTES = 30 * 1024 * 1024;
const MAX_ENTRY_BYTES = 3 * 1024 * 1024;

const pending = { images:[], docs:[] };

const TEXT_EXT = /\.(txt|md|markdown|csv|tsv|json|jsonc|js|mjs|cjs|jsx|ts|tsx|py|html?|css|scss|sass|less|log|xml|svg|yml|yaml|toml|ini|cfg|conf|env\.example|java|kt|kts|swift|c|h|cpp|hpp|cc|cs|go|rs|rb|php|lua|dart|r|sql|sh|bash|bat|ps1|vue|svelte|astro|gradle|properties|gitignore|dockerfile|makefile|tex|srt|vtt)$/i;
const SKIP_IN_ZIP = /(^|\/)(__MACOSX|node_modules|\.git|\.next|\.cache|dist|build|vendor|\.idea|\.vscode)\/|(^|\/)\.DS_Store$|\.(lock|map|min\.js|min\.css)$|package-lock\.json$/i;
const IMG_EXT = /\.(jpe?g|png|webp|gif|bmp|heic|heif|avif)$/i;

function fmtSize(bytes){
    if(bytes < 1024) return bytes + " B";
    if(bytes < 1048576) return Math.round(bytes / 1024) + " KB";
    return (bytes / 1048576).toFixed(1) + " MB";
}

const ICONS = {
    doc:'<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
    zip:'<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M10 5h1M10 8h1M10 11h1M10 14h1v3h-1z"/>',
    code:'<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M10 12l-2 2 2 2M14 12l2 2-2 2"/>'
};

function svgIcon(kind){
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns,"svg");
    svg.setAttribute("viewBox","0 0 24 24");
    svg.setAttribute("class","ic");
    svg.setAttribute("aria-hidden","true");
    svg.innerHTML = ICONS[kind] || ICONS.doc;   // constantes fijas
    return svg;
}

function renderChip(){

    const tray = $("attachChip");

    if(!tray)
        return;

    const total = pending.images.length + pending.docs.length;

    tray.classList.toggle("hidden",total === 0);
    tray.textContent = "";

    if(!total)
        return;

    function chip(item,isImage,index){

        const box = document.createElement("div");
        box.className = "attachItem" + (isImage ? " isImage" : "") + (item.loading ? " loading" : "");

        if(isImage){

            const img = document.createElement("img");
            img.src = item.url;
            img.alt = item.name || "Foto";
            box.appendChild(img);

        }else{

            const iconBox = document.createElement("span");
            iconBox.className = "attachKind " + (item.kind || "doc");
            iconBox.appendChild(svgIcon(item.kind));
            box.appendChild(iconBox);

            const info = document.createElement("span");
            info.className = "attachInfo";

            const name = document.createElement("strong");
            name.textContent = item.name;

            const meta = document.createElement("small");
            meta.textContent = item.loading ? "Leyendo…" : item.meta || "";

            info.append(name,meta);
            box.appendChild(info);

        }

        const x = document.createElement("button");
        x.type = "button";
        x.className = "attachX";
        x.setAttribute("aria-label","Quitar " + (item.name || "adjunto"));
        x.textContent = "×";
        x.addEventListener("click",function(){
            (isImage ? pending.images : pending.docs).splice(index,1);
            renderChip();
        });
        box.appendChild(x);

        return box;

    }

    pending.images.forEach((item,i) => tray.appendChild(chip(item,true,i)));
    pending.docs.forEach((item,i) => tray.appendChild(chip(item,false,i)));

}

function clearAttachment(){

    pending.images = [];
    pending.docs = [];

    renderChip();

}

JX.hasAttachment = () => pending.images.length > 0 || pending.docs.some(d => !d.loading);

JX.fileToBase64 = file => fileToBase64(file);

JX.projectId = () => chatProjectId;

JX.defaultPrompt = function(){

    if(pending.images.length && !pending.docs.length)
        return pending.images.length > 1 ? "Describe estas imágenes." : "Describe esta imagen.";

    if(pending.docs.some(d => d.kind === "zip"))
        return "Revisa el contenido de este archivo .zip y explícame qué es y cómo está organizado.";

    return pending.docs.length > 1 ? "Resume estos archivos." : "Resume este documento.";

};

// Todos los documentos viajan juntos como uno solo (el servidor pone el tope).
function combinedDocument(){

    const docs = pending.docs.filter(d => !d.loading && d.text);

    if(!docs.length)
        return null;

    if(docs.length === 1)
        return { name:docs[0].name, text:docs[0].text.slice(0,MAX_DOC_TOTAL) };

    let text = "";

    docs.forEach(function(d){
        text += "\n\n===== ARCHIVO: " + d.name + " =====\n" + d.text;
    });

    return {
        name:docs.length + " archivos (" + docs.map(d => d.name).join(", ").slice(0,90) + ")",
        text:text.trim().slice(0,MAX_DOC_TOTAL)
    };

}

JX.getAttachment = function(){

    const out = {};

    let images = [];

    if(regenImage){

        images = regenImage;
        regenImage = null;

    }else{

        images = pending.images.map(i => i.url);

    }

    lastSentImage = images.length ? images : null;

    if(images.length){

        out.images = images;
        out.image = images[0];

    }

    const doc = combinedDocument();

    if(doc)
        out.document = doc;

    return out;

};

// Fotos y documentos se envían una sola vez, junto con la petición:
// después de enviar, la bandeja queda vacía (no se quedan ahí).
// Solo se conservan los que todavía se están leyendo.
JX.afterSend = function(){

    const stillLoading = pending.docs.filter(d => d.loading);

    if(pending.images.length || pending.docs.length !== stillLoading.length){

        pending.images = [];
        pending.docs = stillLoading;

        renderChip();

    }

};

// Miniaturas / etiquetas dentro de la burbuja del usuario.
JX.decorateUser = function(body){

    if(!body || !body.parentNode)
        return;

    pendingUserEl = body;

    if(pending.images.length){

        const grid = document.createElement("div");
        grid.className = "msgImgs n" + pending.images.length;

        pending.images.forEach(function(item){

            const img = document.createElement("img");
            img.className = "msgImg";
            img.alt = item.name || "Foto enviada";
            img.src = item.url;
            grid.appendChild(img);

        });

        body.parentNode.appendChild(grid);

    }

    pending.docs.filter(d => !d.loading).forEach(function(d){

        const tag = document.createElement("div");
        tag.className = "msgDoc";
        tag.textContent = (d.kind === "zip" ? "🗜 " : "📄 ") + d.name;
        body.parentNode.appendChild(tag);

    });

};

async function imageToDataUrl(file){

    let bitmap = null;

    try{

        bitmap = await createImageBitmap(
            file,
            { imageOrientation:"from-image" }
        );

    }catch(e){

        const url = URL.createObjectURL(file);

        try{

            const img = new Image();
            img.src = url;
            await img.decode();
            bitmap = img;

        }finally{

            setTimeout(() => URL.revokeObjectURL(url),1000);

        }

    }

    const width = bitmap.width || bitmap.naturalWidth;
    const height = bitmap.height || bitmap.naturalHeight;

    // 1568 px: suficiente para leer texto en capturas de pantalla.
    const scale = Math.min(1,1568 / Math.max(width,height));

    const canvas = document.createElement("canvas");

    canvas.width = Math.max(1,Math.round(width * scale));
    canvas.height = Math.max(1,Math.round(height * scale));

    const ctx = canvas.getContext("2d");

    // Fondo blanco por si la imagen tiene transparencia (PNG).
    ctx.fillStyle = "#fff";
    ctx.fillRect(0,0,canvas.width,canvas.height);

    ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);

    let quality = 0.85;

    let out = canvas.toDataURL("image/jpeg",quality);

    // ~900 mil caracteres por foto: así 4 fotos caben en el límite de la IA (~4 MB por mensaje).
    while(out.length > 900000 && quality > 0.35){

        quality -= 0.1;

        out = canvas.toDataURL("image/jpeg",quality);

    }

    if(out.length > 900000){

        canvas.width = Math.round(canvas.width * 0.7);
        canvas.height = Math.round(canvas.height * 0.7);
        canvas.getContext("2d").drawImage(bitmap,0,0,canvas.width,canvas.height);
        out = canvas.toDataURL("image/jpeg",0.7);

    }

    return out;

}

function fileToBase64(file){

    return new Promise(function(resolve,reject){

        const reader = new FileReader();

        reader.onload = function(){

            resolve(String(reader.result).split(",")[1] || "");

        };

        reader.onerror = reject;

        reader.readAsDataURL(file);

    });

}

/* ---------- Lector de .zip (sin librerías: DecompressionStream) ---------- */

async function inflateRaw(bytes,limit){

    if(typeof DecompressionStream !== "function")
        throw new Error("Tu navegador no puede abrir archivos .zip. Actualízalo.");

    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    const reader = stream.getReader();
    const chunks = [];
    let size = 0;

    while(true){

        const { done, value } = await reader.read();

        if(done)
            break;

        size += value.length;

        // Protección contra "bombas zip".
        if(size > limit){
            reader.cancel().catch(() => {});
            throw new Error("too-big");
        }

        chunks.push(value);

    }

    const out = new Uint8Array(size);
    let at = 0;
    chunks.forEach(c => { out.set(c,at); at += c.length; });

    return out;

}

async function readZip(file){

    const buf = new Uint8Array(await file.arrayBuffer());
    const view = new DataView(buf.buffer);

    // Fin del directorio central (firma 0x06054b50), buscando desde el final.
    let eocd = -1;

    for(let i = buf.length - 22; i >= Math.max(0,buf.length - 65557); i--){
        if(view.getUint32(i,true) === 0x06054b50){ eocd = i; break; }
    }

    if(eocd < 0)
        throw new Error("Ese .zip está dañado o no es un .zip.");

    const count = view.getUint16(eocd + 10,true);
    let ptr = view.getUint32(eocd + 16,true);
    const decoder = new TextDecoder("utf-8");
    const entries = [];

    for(let n = 0; n < count && ptr + 46 <= buf.length; n++){

        if(view.getUint32(ptr,true) !== 0x02014b50)
            break;

        const flags = view.getUint16(ptr + 8,true);
        const method = view.getUint16(ptr + 10,true);
        const compSize = view.getUint32(ptr + 20,true);
        const size = view.getUint32(ptr + 24,true);
        const nameLen = view.getUint16(ptr + 28,true);
        const extraLen = view.getUint16(ptr + 30,true);
        const commentLen = view.getUint16(ptr + 32,true);
        const local = view.getUint32(ptr + 42,true);
        const name = decoder.decode(buf.subarray(ptr + 46,ptr + 46 + nameLen));

        entries.push({ name, flags, method, compSize, size, local, dir:name.endsWith("/") });

        ptr += 46 + nameLen + extraLen + commentLen;

    }

    async function data(entry,limit){

        if(entry.flags & 1)
            throw new Error("encrypted");

        if(entry.size > limit)
            throw new Error("too-big");

        const l = entry.local;
        const start = l + 30 + view.getUint16(l + 26,true) + view.getUint16(l + 28,true);
        const raw = buf.subarray(start,start + entry.compSize);

        if(entry.method === 0)
            return raw;

        if(entry.method === 8)
            return inflateRaw(raw,limit);

        throw new Error("method");

    }

    return { entries, data };

}

function looksBinary(bytes){

    const n = Math.min(bytes.length,8000);

    for(let i = 0; i < n; i++)
        if(bytes[i] === 0) return true;

    return false;

}

function xmlText(xml,paragraphTag){

    return xml
        .replace(new RegExp("</" + paragraphTag + ">","g"),"\n")
        .replace(/<w:tab\/>/g,"\t")
        .replace(/<w:br\/>/g,"\n")
        .replace(/<[^>]+>/g,"")
        .replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&quot;/g,"\"").replace(/&apos;/g,"'").replace(/&amp;/g,"&")
        .replace(/\n{3,}/g,"\n\n")
        .trim();

}

// Word, PowerPoint y Excel también son .zip por dentro.
async function readOffice(file){

    const zip = await readZip(file);
    const dec = new TextDecoder("utf-8");
    const get = async name => {
        const e = zip.entries.find(x => x.name === name);
        return e ? dec.decode(await zip.data(e,MAX_ENTRY_BYTES * 3)) : "";
    };
    const num = s => parseInt((s.match(/(\d+)\.xml$/) || [])[1] || "0",10);

    if(/\.docx$/i.test(file.name))
        return xmlText(await get("word/document.xml"),"w:p");

    if(/\.pptx$/i.test(file.name)){

        const slides = zip.entries
            .filter(e => /^ppt\/slides\/slide\d+\.xml$/.test(e.name))
            .sort((a,b) => num(a.name) - num(b.name));

        let out = "";

        for(const s of slides)
            out += "\n\n--- Diapositiva " + num(s.name) + " ---\n" +
                xmlText(dec.decode(await zip.data(s,MAX_ENTRY_BYTES)),"a:p");

        return out.trim();

    }

    // .xlsx: celdas de cada hoja separadas por tabulaciones.
    const shared = [];
    const sst = await get("xl/sharedStrings.xml");

    (sst.match(/<si>[\s\S]*?<\/si>/g) || []).forEach(si => shared.push(xmlText(si,"si")));

    const sheets = zip.entries
        .filter(e => /^xl\/worksheets\/sheet\d+\.xml$/.test(e.name))
        .sort((a,b) => num(a.name) - num(b.name));

    let out = "";

    for(const s of sheets){

        const xml = dec.decode(await zip.data(s,MAX_ENTRY_BYTES * 3));
        const rows = xml.match(/<row[\s\S]*?<\/row>/g) || [];

        out += "\n\n--- Hoja " + num(s.name) + " ---\n";

        rows.slice(0,800).forEach(function(row){

            const cells = (row.match(/<c [^>]*?(?:\/>|>[\s\S]*?<\/c>)/g) || []).map(function(c){

                const v = (c.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
                const inline = (c.match(/<t[^>]*>([\s\S]*?)<\/t>/) || [])[1];

                if(/t="s"/.test(c) && v !== undefined)
                    return shared[parseInt(v,10)] || "";

                return xmlText(v !== undefined ? v : inline || "","x");

            });

            out += cells.join("\t") + "\n";

        });

    }

    return out.trim();

}

async function readZipFile(file,item){

    const zip = await readZip(file);
    const dec = new TextDecoder("utf-8",{ fatal:false });
    const files = zip.entries.filter(e => !e.dir && !SKIP_IN_ZIP.test(e.name));

    const tree = files.slice(0,300).map(e => "- " + e.name + " (" + fmtSize(e.size) + ")").join("\n");

    let text = "Archivo .zip \"" + file.name + "\" con " + files.length + " archivos" +
        (zip.entries.length !== files.length ? " (se omitieron carpetas como node_modules o .git)" : "") +
        ".\n\nESTRUCTURA:\n" + tree + (files.length > 300 ? "\n- …" : "") + "\n\nCONTENIDO:";

    let read = 0;
    let skipped = 0;
    let imagesAdded = 0;

    // Primero lo más útil: README, configuración y código fuente cortos.
    const score = e => (/readme/i.test(e.name) ? 0 : /package\.json|requirements|\.(html?|py|js|ts)$/i.test(e.name) ? 1 : 2) * 1e7 + e.size;

    for(const e of files.slice().sort((a,b) => score(a) - score(b))){

        if(text.length >= MAX_DOC_TOTAL - 500){ skipped++; continue; }

        try{

            if(IMG_EXT.test(e.name) && pending.images.length < MAX_IMAGES && imagesAdded < 2 && e.size < 8 * 1024 * 1024){

                const bytes = await zip.data(e,8 * 1024 * 1024);
                const url = await imageToDataUrl(new Blob([bytes]));
                pending.images.push({ url, name:e.name.split("/").pop() });
                imagesAdded++;
                continue;

            }

            if(/\.(docx|pptx|xlsx)$/i.test(e.name) && e.size < MAX_ENTRY_BYTES * 3){

                const bytes = await zip.data(e,MAX_ENTRY_BYTES * 3);
                const inner = await readOffice(new File([bytes],e.name));
                text += "\n\n===== " + e.name + " =====\n" + inner.slice(0,MAX_FILE_CHARS);
                read++;
                continue;

            }

            if(!TEXT_EXT.test(e.name) && !/(^|\/)(readme|license|dockerfile|makefile|procfile)[^/]*$/i.test(e.name)){
                skipped++;
                continue;
            }

            const bytes = await zip.data(e,MAX_ENTRY_BYTES);

            if(looksBinary(bytes)){ skipped++; continue; }

            let content = dec.decode(bytes);

            if(content.length > MAX_FILE_CHARS)
                content = content.slice(0,MAX_FILE_CHARS) + "\n[… archivo recortado …]";

            text += "\n\n===== " + e.name + " =====\n" + content;
            read++;

        }catch(err){

            skipped++;

        }

    }

    item.meta = fmtSize(file.size) + " · " + files.length + " archivos · " + read + " leídos" +
        (imagesAdded ? " · " + imagesAdded + " fotos" : "");

    if(!read && !imagesAdded)
        throw new Error("No encontré archivos de texto o código dentro del .zip.");

    if(skipped)
        text += "\n\n(Se omitieron " + skipped + " archivos binarios, muy grandes o por espacio.)";

    return text.slice(0,MAX_DOC_TOTAL);

}

/* ---------- Agregar archivos ---------- */

async function addDocument(file,kind,reader){

    if(pending.docs.length >= MAX_DOCS){
        toast("Máximo " + MAX_DOCS + " archivos por mensaje.");
        return;
    }

    const item = { name:file.name, kind, loading:true, meta:fmtSize(file.size), text:"" };

    pending.docs.push(item);
    renderChip();

    try{

        item.text = String(await reader(item) || "").replace(/\u0000/g,"").trim();

        if(!item.text)
            throw new Error("No encontré texto en " + file.name + ".");

        item.loading = false;

    }catch(e){

        pending.docs.splice(pending.docs.indexOf(item),1);
        toast(e.message && e.message.length < 140 ? e.message : "No pude leer " + file.name + ".");

    }

    renderChip();

}

async function handleFile(file){

    const name = file.name || "archivo";

    // --- Foto ---
    if((file.type || "").startsWith("image/") || IMG_EXT.test(name)){

        if(JX.status && JX.status.vision === false){
            toast("La lectura de fotos no está activada en este servidor.");
            return;
        }

        if(pending.images.length >= MAX_IMAGES){
            toast("Máximo " + MAX_IMAGES + " fotos por mensaje.");
            return;
        }

        if(file.size > 25 * 1024 * 1024){
            toast("La foto es demasiado grande (máximo 25 MB).");
            return;
        }

        try{

            pending.images.push({ url:await imageToDataUrl(file), name });
            renderChip();

        }catch(e){

            toast("No pude leer la imagen " + name + ".");

        }

        return;

    }

    // --- ZIP ---
    if(/\.zip$/i.test(name) || /zip/.test(file.type || "")){

        if(file.size > MAX_ZIP_BYTES){
            toast("El .zip es demasiado grande (máximo 30 MB).");
            return;
        }

        return addDocument(file,"zip",item => readZipFile(file,item));

    }

    // --- Word / PowerPoint / Excel ---
    if(/\.(docx|pptx|xlsx)$/i.test(name)){

        if(file.size > 20 * 1024 * 1024){
            toast("El archivo es demasiado grande (máximo 20 MB).");
            return;
        }

        return addDocument(file,"doc",async item => {
            const text = await readOffice(file);
            return text.length > MAX_FILE_CHARS * 2 ? text.slice(0,MAX_FILE_CHARS * 2) + "\n[… recortado …]" : text;
        });

    }

    // --- PDF (el texto se extrae en el servidor) ---
    if(file.type === "application/pdf" || /\.pdf$/i.test(name)){

        if(file.size > 5 * 1024 * 1024){
            toast("El PDF es demasiado grande (máximo 5 MB).");
            return;
        }

        return addDocument(file,"doc",async item => {

            let response;

            try{
                response = await fetch("/api/extract",{
                    method:"POST",
                    headers:JSON_HEADERS,
                    body:JSON.stringify({ name, data:await fileToBase64(file) })
                });
            }catch(e){
                throw new Error("No pude subir el PDF. Revisa tu conexión.");
            }

            const data = await response.json().catch(() => ({}));

            if(!data.ok)
                throw new Error(data.error || "No pude leer ese PDF.");

            item.meta = fmtSize(file.size) + (data.pages ? " · " + data.pages + " págs." : "") +
                (data.truncated ? " · solo el inicio" : "");

            return data.text;

        });

    }

    // --- Texto / código ---
    if((file.type || "").startsWith("text/") || TEXT_EXT.test(name) || /json|xml|javascript/.test(file.type || "")){

        if(file.size > 2 * 1024 * 1024){
            toast("El archivo es demasiado grande (máximo 2 MB).");
            return;
        }

        return addDocument(file,"code",async () => {

            const bytes = new Uint8Array(await file.arrayBuffer());

            if(looksBinary(bytes))
                throw new Error(name + " no parece un archivo de texto.");

            const text = new TextDecoder("utf-8").decode(bytes);

            return text.length > MAX_FILE_CHARS * 2 ? text.slice(0,MAX_FILE_CHARS * 2) + "\n[… recortado …]" : text;

        });

    }

    toast("No puedo leer \"" + name + "\". Usa fotos, PDF, Word, Excel, PowerPoint, texto, código o .zip.");

}

async function handleFiles(list){

    const files = Array.from(list || []).filter(Boolean);

    if(!files.length)
        return;

    if(!currentUser){
        toast("Inicia sesión con Google para usar fotos y archivos.");
        return;
    }

    for(const file of files)
        await handleFile(file);

    if(pending.images.length || pending.docs.length){

        toast(files.length > 1 ? files.length + " archivos listos. Escribe qué quieres hacer." : "Listo. Escribe qué quieres saber o toca enviar.");

        // Abre la barra de texto para escribir la pregunta.
        const write = $("writeRow");
        if(write && !write.classList.contains("show") && typeof toggleWrite === "function")
            toggleWrite();

    }

}

JX.handleFiles = handleFiles;

$("attachBtn").addEventListener("click",() => $("fileInput").click());

$("fileInput").addEventListener("change",function(){

    const files = Array.from(this.files || []);

    this.value = "";

    handleFiles(files);

});

// Pegar fotos o archivos (Ctrl+V / mantener presionado > Pegar).
document.addEventListener("paste",function(e){

    const files = Array.from((e.clipboardData && e.clipboardData.files) || []);

    if(!files.length)
        return;

    e.preventDefault();
    handleFiles(files);

});

// Arrastrar y soltar en cualquier parte de la app.
(function(){

    let depth = 0;

    const zone = document.createElement("div");
    zone.className = "dropZone";
    zone.setAttribute("aria-hidden","true");

    const card = document.createElement("div");
    card.className = "dropCard";
    card.appendChild(svgIcon("zip"));

    const title = document.createElement("strong");
    title.textContent = "Suelta tus archivos aquí";

    const sub = document.createElement("small");
    sub.textContent = "Fotos, PDF, Word, Excel, PowerPoint, código o .zip";

    card.append(title,sub);
    zone.appendChild(card);
    document.body.appendChild(zone);

    const hasFiles = e => Array.from((e.dataTransfer && e.dataTransfer.types) || []).includes("Files");

    window.addEventListener("dragenter",function(e){
        if(!hasFiles(e)) return;
        e.preventDefault();
        depth++;
        zone.classList.add("show");
    });

    window.addEventListener("dragover",function(e){
        if(!hasFiles(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
    });

    window.addEventListener("dragleave",function(e){
        if(!hasFiles(e)) return;
        depth = Math.max(0,depth - 1);
        if(!depth) zone.classList.remove("show");
    });

    window.addEventListener("drop",function(e){
        if(!hasFiles(e)) return;
        e.preventDefault();
        depth = 0;
        zone.classList.remove("show");
        handleFiles(e.dataTransfer.files);
    });

})();


/* =========================
   BÚSQUEDA WEB
========================= */

function renderWeb(){

    const button = $("webToggle");

    if(!button)
        return;

    const available = Boolean(
        JX.status && JX.status.search && currentUser
    );

    button.hidden = !available;

    button.classList.toggle("on",Boolean(settings.web));

    const label = "Búsqueda web " + (settings.web ? "activada" : "apagada");

    button.setAttribute("aria-label",label);
    button.setAttribute("aria-pressed",String(Boolean(settings.web)));
    button.title = label;

}

JX.webOn = () => Boolean(
    settings.web && JX.status && JX.status.search && currentUser
);

$("webToggle").addEventListener("click",function(){

    settings.web = !settings.web;

    safeSet("jarvis_settings",settings);

    renderWeb();

    toast(settings.web ? "Búsqueda web activada" : "Búsqueda web apagada");

});

// showApp() (app.js) llama a esto cuando ya se sabe quién es el usuario.
JX.onAuth = function(){

    renderWeb();

};


/* =========================
   SIN CONEXIÓN
========================= */

function updateOnline(){

    $("offlineBanner").classList.toggle("show",!navigator.onLine);

}

window.addEventListener("online",function(){

    updateOnline();

    toast("Conexión recuperada.");

});

window.addEventListener("offline",updateOnline);

updateOnline();


/* =========================
   BORRAR HISTORIAL (ajustes)
========================= */

let clearArmed = false;

$("clearHistoryBtn").addEventListener("click",async function(){

    const button = this;

    if(!clearArmed){

        clearArmed = true;

        button.textContent = "Toca otra vez para confirmar";

        setTimeout(function(){

            clearArmed = false;

            button.textContent = "Borrar mi historial de chats";

        },3500);

        return;

    }

    clearArmed = false;

    button.textContent = "Borrar mi historial de chats";

    try{

        await store.clearAll();

        JX.resetChat();

        toast("Historial borrado.");

        if($("view-history").classList.contains("active"))
            JX.renderHistory();

    }catch(e){

        toast("No pude borrar el historial.");

    }

});


/* =========================
   DESCARGAR MIS DATOS (JSON)
========================= */

(function exportData(){

    const button = $("exportDataBtn");

    if(!button) return;

    button.addEventListener("click", async function(){

        if(!currentUser){
            toast("Inicia sesión para descargar tus datos.");
            return;
        }

        button.disabled = true;

        try{

            const res = await fetch("/api/export");

            if(!res.ok){
                const data = await res.json().catch(function(){ return {}; });
                toast(data.error || "No pude descargar tus datos.");
                return;
            }

            const blob = await res.blob();
            const url = URL.createObjectURL(blob);
            const link = document.createElement("a");

            link.href = url;
            link.download = "jarvis-mis-datos-" +
                new Date().toISOString().slice(0,10) + ".json";

            document.body.appendChild(link);
            link.click();
            link.remove();

            setTimeout(function(){ URL.revokeObjectURL(url); },2000);

            toast("Tus datos se descargaron.");

        }catch(e){

            toast("Sin conexión: no pude descargar tus datos.");

        }finally{

            button.disabled = false;

        }

    });

})();


/* =========================
   ATAJOS Y COMPARTIR HACIA JARVIS
   (manifest: shortcuts y share_target)
========================= */

(function launchParams(){

    const params = new URLSearchParams(window.location.search);

    const action = params.get("action");

    const shared = [
        params.get("title"),
        params.get("text"),
        params.get("url")
    ]
        .filter(Boolean)
        .join(" ")
        .slice(0,4000);

    // Texto compartido desde otra app: solo se pone en el cuadro,
    // nunca se envía solo.
    if(shared){

        $("writeRow").classList.add("show");

        $("input").value = shared;
        $("input").dispatchEvent(new Event("input"));

        setTimeout(() => $("input").focus(),600);

        toast("Texto recibido. Revísalo y toca enviar.");

    }

    if(action === "new"){

        $("writeRow").classList.add("show");

        setTimeout(() => $("input").focus(),600);

    }

    if(action === "talk"){

        // Esperamos a que termine el saludo de voz y probamos el micrófono.
        // Si el navegador lo bloquea (pide un toque), queda listo para tocar.
        let tries = 0;

        const timer = setInterval(function(){

            tries++;

            if(!ttsSpeaking && tries > 2){

                clearInterval(timer);

                toggleListening();

            }else if(tries > 20){

                clearInterval(timer);

            }

        },500);

    }

})();


refreshRegen();

renderChip();

})();
