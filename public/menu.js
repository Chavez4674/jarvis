/* =====================================================
   MENÚ LATERAL, USO DIARIO Y PLANES
===================================================== */

function toggleDrawer(open){

    $("drawer").classList.toggle("show", open);
    $("drawerBack").classList.toggle("show", open);

    if(open){
        refreshUsage();
        renderRecents();
    }

}

async function refreshUsage(){

    const box = $("usageBox");

    if(!currentUser){
        box.hidden = true;
        return;
    }

    try{

        const res = await fetch("/api/usage");
        const data = await res.json();
        const u = data.usage;

        if(!u) return;

        const pct = Math.min(100, Math.round(u.used / u.limit * 100));
        const fill = $("usageFill");

        $("usageText").textContent = u.used + " / " + u.limit;
        fill.style.width = pct + "%";
        fill.className = pct >= 100 ? "full" : pct >= 80 ? "warn" : "";
        box.hidden = false;

        const admin = u.plan === "admin";
        $("dPlan").textContent = admin ? "Admin" : "Plan Gratis";
        $("upgradeBtn").classList.toggle("hide", admin);

    }catch(e){}

}

function syncProfile(){

    $("dName").textContent =
        currentUser ? (currentUser.name || "Usuario") : "Invitado";

    const photo = $("dPhoto");

    photo.hidden = !(currentUser && currentUser.photo);

    if(!photo.hidden) photo.src = currentUser.photo;

}

async function renderRecents(){

    const list = $("drawerRecents");

    list.textContent = "";

    let chats = [];

    try{
        chats = await store.list();
    }catch(e){}

    if(!chats.length){

        const empty = document.createElement("div");
        empty.className = "muted";
        empty.textContent = "Aún no tienes chats.";
        list.appendChild(empty);
        return;

    }

    chats.slice(0, 12).forEach(function(chat){

        const b = document.createElement("button");
        b.type = "button";
        b.textContent = chat.title;
        b.onclick = function(){
            toggleDrawer(false);
            openChat(chat.id);
        };
        list.appendChild(b);

    });

}

async function openPlans(){

    toggleDrawer(false);

    $("plansModal").hidden = false;

    const list = $("plansList");

    list.textContent = "Cargando...";

    let plans = [];

    try{
        const res = await fetch("/api/plans");
        plans = (await res.json()).plans || [];
    }catch(e){
        list.textContent = "No pude cargar los planes. Revisa tu conexión.";
        return;
    }

    $("plansNote").textContent =
        "El plan Gratis incluye hasta " + plans[0].daily + " mensajes por día.";

    list.textContent = "";

    plans.forEach(function(plan, i){

        const card = document.createElement("div");
        card.className = "planCard" + (i === 0 ? " current" : "");

        const h = document.createElement("h3");
        const n = document.createElement("span");
        const p = document.createElement("span");

        n.textContent = plan.name;
        p.className = "planPrice";
        p.textContent = plan.price ? "$" + plan.price + "/" + plan.period : "$0";
        h.append(n, p);

        const daily = document.createElement("div");
        daily.className = "muted";
        daily.textContent = plan.daily ? plan.daily + " mensajes por día" : "Mensajes sin límite";

        const ul = document.createElement("ul");

        plan.features.forEach(function(f){
            const li = document.createElement("li");
            li.textContent = f;
            ul.appendChild(li);
        });

        card.append(h, daily, ul);

        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "save";

        if(i === 0){
            btn.textContent = "Plan actual";
            btn.disabled = true;
        }else{
            btn.textContent = "Elegir " + plan.name;
            btn.onclick = function(){
                toast("Los pagos estarán disponibles pronto.");
            };
        }

        card.appendChild(btn);
        list.appendChild(card);

    });

}

function closePlans(){
    $("plansModal").hidden = true;
}

document.addEventListener("keydown", function(e){
    if(e.key === "Escape"){
        toggleDrawer(false);
        closePlans();
    }
});

// Actualiza perfil y uso al iniciar y cada vez que llega un mensaje.
let usageTimer = null;

new MutationObserver(function(){
    clearTimeout(usageTimer);
    usageTimer = setTimeout(refreshUsage, 1500);
}).observe($("messages"), { childList:true });

setTimeout(function(){ syncProfile(); refreshUsage(); }, 1500);
setInterval(syncProfile, 5000);
