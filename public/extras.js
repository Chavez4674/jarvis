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
   ADJUNTOS: foto, PDF y texto
========================= */

const pending = { image:null, doc:null, name:"" };

const TEXT_EXT = /\.(txt|md|csv|json|js|ts|py|html|css|log|xml|yml|yaml|java|c|cpp|cs|sql)$/i;

function renderChip(){

    const chip = $("attachChip");

    const has = pending.image || pending.doc;

    chip.classList.toggle("hidden",!has);

    if(!has)
        return;

    const thumb = $("attachThumb");

    if(pending.image){

        thumb.src = pending.image;
        thumb.hidden = false;
        $("attachIcon").hidden = true;

    }else{

        thumb.hidden = true;
        $("attachIcon").hidden = false;

    }

    $("attachName").textContent =
        pending.image ? "Foto adjunta" : pending.doc.name;

}

function clearAttachment(){

    pending.image = null;
    pending.doc = null;

    renderChip();

}

$("attachClear").addEventListener("click",clearAttachment);

JX.hasAttachment = () => Boolean(pending.image || pending.doc);

JX.fileToBase64 = file => fileToBase64(file);

JX.projectId = () => chatProjectId;

JX.defaultPrompt = () =>
    pending.image ? "Describe esta imagen." : "Resume este documento.";

JX.getAttachment = function(){

    const out = {};

    if(regenImage){

        out.image = regenImage;
        lastSentImage = regenImage;
        regenImage = null;

    }else if(pending.image){

        out.image = pending.image;
        lastSentImage = pending.image;

    }else{

        lastSentImage = null;

    }

    if(pending.doc){

        out.document = { name:pending.doc.name, text:pending.doc.text };

    }

    return out;

};

// La foto se envía una sola vez; el documento se queda activo.
JX.afterSend = function(){

    if(pending.image){

        pending.image = null;

        renderChip();

    }

};

// Miniatura / etiqueta dentro de la burbuja del usuario.
JX.decorateUser = function(body){

    if(!body || !body.parentNode)
        return;

    pendingUserEl = body;

    if(pending.image){

        const img = document.createElement("img");

        img.className = "msgImg";
        img.alt = "Foto enviada";
        img.src = pending.image;

        body.parentNode.appendChild(img);

    }

    if(pending.doc){

        const tag = document.createElement("div");

        tag.className = "msgDoc";
        tag.textContent = pending.doc.name;

        body.parentNode.appendChild(tag);

    }

};

async function imageToDataUrl(file){

    let bitmap = null;

    try{

        bitmap = await createImageBitmap(
            file,
            { imageOrientation:"from-image" }
        );

    }catch(e){

        const url = await new Promise(function(resolve,reject){

            const reader = new FileReader();

            reader.onload = () => resolve(reader.result);
            reader.onerror = reject;
            reader.readAsDataURL(file);

        });

        const img = new Image();

        img.src = url;

        await img.decode();

        bitmap = img;

    }

    const width = bitmap.width || bitmap.naturalWidth;
    const height = bitmap.height || bitmap.naturalHeight;

    const scale = Math.min(1,1024 / Math.max(width,height));

    const canvas = document.createElement("canvas");

    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);

    const ctx = canvas.getContext("2d");

    // Fondo blanco por si la imagen tiene transparencia (PNG).
    ctx.fillStyle = "#fff";
    ctx.fillRect(0,0,canvas.width,canvas.height);

    ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);

    let quality = 0.8;

    let out = canvas.toDataURL("image/jpeg",quality);

    while(out.length > 1300000 && quality > 0.4){

        quality -= 0.1;

        out = canvas.toDataURL("image/jpeg",quality);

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

async function handleFile(file){

    if(!currentUser){

        toast("Inicia sesión con Google para usar fotos y documentos.");

        return;

    }

    // --- Foto ---
    if(file.type.startsWith("image/")){

        if(JX.status && JX.status.vision === false){

            toast("La lectura de fotos no está activada en este servidor.");

            return;

        }

        try{

            pending.image = await imageToDataUrl(file);
            pending.doc = null;

            renderChip();

            toast("Foto lista. Escribe qué quieres saber o toca enviar.");

        }catch(e){

            toast("No pude leer esa imagen.");

        }

        return;

    }

    // --- PDF ---
    if(file.type === "application/pdf" || /\.pdf$/i.test(file.name)){

        if(file.size > 5 * 1024 * 1024){

            toast("El PDF es demasiado grande (máximo 5 MB).");

            return;

        }

        toast("Leyendo el PDF...");

        try{

            const response = await fetch("/api/extract",{
                method:"POST",
                headers:JSON_HEADERS,
                body:JSON.stringify({
                    name:file.name,
                    data:await fileToBase64(file)
                })
            });

            const data = await response.json();

            if(!data.ok){

                toast(data.error || "No pude leer ese PDF.");

                return;

            }

            pending.doc = { name:file.name, text:data.text };
            pending.image = null;

            renderChip();

            toast(
                data.truncated
                    ? "PDF listo (usaré solo el inicio por su tamaño)."
                    : "PDF listo. Pregúntame sobre él."
            );

        }catch(e){

            toast("No pude subir el PDF. Revisa tu conexión.");

        }

        return;

    }

    // --- Texto / código ---
    if(file.type.startsWith("text/") || TEXT_EXT.test(file.name)){

        if(file.size > 300 * 1024){

            toast("El archivo es demasiado grande (máximo 300 KB).");

            return;

        }

        const text = await file.text();

        if(text.includes("\u0000")){

            toast("Ese archivo no parece de texto.");

            return;

        }

        pending.doc = { name:file.name, text:text.slice(0,20000) };
        pending.image = null;

        renderChip();

        toast("Archivo listo. Pregúntame sobre él.");

        return;

    }

    toast("Formato no compatible. Usa una foto, un PDF o un archivo de texto.");

}

$("attachBtn").addEventListener("click",() => $("fileInput").click());

$("fileInput").addEventListener("change",function(){

    const file = this.files && this.files[0];

    this.value = "";

    if(file)
        handleFile(file);

});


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
