/* =====================================================
   JARVIS 4.2 - Service Worker

   Estrategia: red primero, caché como respaldo (solo para los
   archivos estáticos de la app). NUNCA se cachean ni se interceptan
   /api/, /auth/ ni /health: así no puede aparecer una sesión o un
   estado de mantenimiento viejo cuando no hay conexión.
===================================================== */

const CACHE_NAME = "jarvis-4.7-v33";

const FILES_TO_CACHE = [
    "./",
    "./index.html",
    "./styles.css",
    "./app.js",
    "./ui.js",
    "./extras.js",
    "./billing.js",
    "./sidebar.js",
    "./theme.js",
    "./fx.js",
    "./features.js",
    "./quiz.js",
    "./community.js",
    "./referrals.js",
    "./docx.js",
    "./pdf.js",
    "./mejoras.js",
    "./logo-inu.png",
    "./logo-2027.png",
    "./pages.js",
    "./files.js",
    "./galeria.js",
    "./claude2.js",
    "./account.js",
    "./connectors.js",
    "./maintenance.js",
    "./maintenance-presets.js",
    "./claude2.css",
    "./privacidad.html",
    "./terminos.html",
    "./legal.css",
    "./consent.js",
    "./offline.html",
    "./manifest.json",
    "./icon-any-192.png",
    "./icon-any-512.png"
];

const NEVER_CACHE_PREFIXES = [
    "/api/",
    "/auth/",
    "/insignia",
    "/health",
    "/admin",        // panel de admin: nunca se guarda en el dispositivo
    "/sandbox.html"   // vista previa de páginas: siempre de la red, con su propia CSP
];


self.addEventListener("install", event => {

    event.waitUntil(
        caches
            .open(CACHE_NAME)
            .then(cache => cache.addAll(FILES_TO_CACHE))
    );

    self.skipWaiting();

});


self.addEventListener("activate", event => {

    event.waitUntil(
        caches
            .keys()
            .then(keys =>
                Promise.all(
                    keys
                        .filter(key => key !== CACHE_NAME)
                        .map(key => caches.delete(key))
                )
            )
    );

    self.clients.claim();

});


self.addEventListener("fetch", event => {

    const request = event.request;

    if(request.method !== "GET"){
        return;
    }

    const url = new URL(request.url);

    // Solo archivos del mismo origen (no Google Fonts, fotos, etc.).
    if(url.origin !== self.location.origin){
        return;
    }

    // Rutas dinámicas: siempre directo a la red, sin caché.
    if(NEVER_CACHE_PREFIXES.some(p => url.pathname.startsWith(p))){
        return;
    }

    event.respondWith(

        fetch(request)

            .then(response => {

                // Solo guardamos respuestas correctas.
                if(response && response.ok && response.type === "basic"){

                    const copy = response.clone();

                    caches
                        .open(CACHE_NAME)
                        .then(cache => cache.put(request, copy));

                }

                return response;

            })

            .catch(() =>
                // ignoreSearch: así "/?action=talk" o "/?text=..." también
                // encuentran la página guardada cuando no hay internet.
                caches
                    .match(request,{ ignoreSearch:true })
                    .then(cached =>
                        cached ||
                        (request.mode === "navigate"
                            ? caches.match("./index.html")
                                .then(page => page || caches.match("./offline.html"))
                            : undefined)
                    )
                    .then(found => found || new Response("",{ status:504 }))
            )

    );

});


/* =====================================================
   Notificaciones push (recordatorios con la app cerrada)
===================================================== */

self.addEventListener("push", event => {

    let data = {};
    try { data = event.data ? event.data.json() : {}; } catch (e) {}

    const title = data.title || "JARVIS";
    const body = data.body || "Tienes un recordatorio.";

    event.waitUntil(
        self.clients.matchAll({ type: "window", includeUncontained: false }).then(list => {
            // Si la app está abierta y a la vista, ella misma avisa: no se duplica.
            const visible = list.some(c => c.visibilityState === "visible");
            if (visible) return;
            return self.registration.showNotification(title, {
                body,
                icon: "icon-any-192.png",
                badge: "icon-any-192.png",
                tag: data.id ? "rem-" + data.id : "jarvis-reminder",
                vibrate: [300, 150, 300],
                data: { url: data.url || "/" }
            });
        })
    );

});

self.addEventListener("notificationclick", event => {

    event.notification.close();
    const target = (event.notification.data && event.notification.data.url) || "/";

    event.waitUntil(
        self.clients.matchAll({ type: "window" }).then(list => {
            for (const c of list) {
                if ("focus" in c) return c.focus();
            }
            return self.clients.openWindow(target);
        })
    );

});
