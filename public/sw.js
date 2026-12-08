/* =====================================================
   JARVIS 4.2 - Service Worker

   Estrategia: red primero, caché como respaldo (solo para los
   archivos estáticos de la app). NUNCA se cachean ni se interceptan
   /api/, /auth/ ni /health: así no puede aparecer una sesión o un
   estado de mantenimiento viejo cuando no hay conexión.
===================================================== */

const CACHE_NAME = "jarvis-4.3-v19";

const FILES_TO_CACHE = [
    "./",
    "./index.html",
    "./styles.css",
    "./app.js",
    "./ui.js",
    "./extras.js",
    "./billing.js",
    "./sidebar.js",
    "./features.js",
    "./docx.js",
    "./pdf.js",
    "./xmas.js",
    "./files.js",
    "./privacidad.html",
    "./offline.html",
    "./manifest.json",
    "./icon-any-192.png",
    "./icon-any-512.png"
];

const NEVER_CACHE_PREFIXES = [
    "/api/",
    "/auth/",
    "/health"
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
