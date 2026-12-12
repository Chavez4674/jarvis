# JARVIS 4.2

Asistente virtual con voz e IA (web, PWA y app Android).

## Funciones

- Chat con IA por voz y texto, con respuesta en streaming.
- **Historial de chats** (pestaña *Chats*): se guarda en tu cuenta (base de datos)
  o, sin sesión, en el dispositivo. Se puede reabrir, borrar y exportar.
- **Detener y regenerar** respuestas; **copiar** respuestas y bloques de código.
- **Compartir / exportar** la conversación (hoja de compartir del teléfono, o `.txt`).
- **Instrucciones personalizadas** y personalidades: JARVIS, Amigable, Formal,
  Profesor, Conciso y Original.
- **Archivos y fotos** (📎, arrastrar y soltar, o pegar con Ctrl+V): hasta 4 fotos y 12 archivos por
  mensaje, con miniaturas y botón para quitar cada uno. Lee PDF (hasta 5 MB), Word (.docx),
  Excel (.xlsx), PowerPoint (.pptx), texto y código.
- **Archivos .zip** (hasta 30 MB): se abren en el navegador; JARVIS ve la estructura de carpetas y el
  contenido de los archivos de texto/código (omite node_modules, .git y binarios) y hasta 2 fotos.
- **Páginas web de nivel profesional**: al pedir una página, JARVIS recibe una guía de diseño
  (tipografía, paleta, secciones, animaciones, responsive) y pone **imágenes de IA** con
  `<img src="ai:descripción">`. Se generan con Cloudflare (`PAGE_IMAGE_DAILY_LIMIT`, 30 al día por
  usuario) o, sin Cloudflare, con Pollinations. La vista previa corre en `/sandbox.html` (aislada,
  con JavaScript, fuentes y CDN) y la descarga incluye las imágenes.
- **Búsqueda web** opcional para datos actuales (requiere clave de Tavily o Brave).
- Modo manos libres por voz, aviso y pantalla **sin conexión**, pantalla de carga
  cuando el servidor está despertando.
- Atajos de la app (*Nuevo chat*, *Hablar*) y **compartir texto hacia JARVIS**
  desde otras apps de Android.

- **Herramientas**: la IA decide sola cuándo calcular, consultar el clima (Open-Meteo)
  o buscar en internet (esto último envía la consulta a Tavily o Brave).
- **Dos modos de voz**:
  - **Dictar con el micrófono**: toca el micrófono del cuadro de escribir, habla, y con ✓ el texto pasa al
    cuadro (sin enviarse, para que lo revises); con ✕ se descarta. Por defecto usa el reconocimiento del
    navegador (mejor en Chrome). Si configuras `STT_API_KEY`, el audio se graba y se transcribe en tu servidor:
    onda de voz real, texto en vivo mientras hablas (se transcribe por frases), mejor precisión y también
    funciona en Firefox y Safari (ver `.env.example`).
  - **Manos libres**: es un modo aparte, **apagado por defecto**; se enciende con su botón junto al cuadro de
    escribir (y se acuerda de tu elección). Encendido, di "Jarvis" y habla con él por voz; responde hablando y
    sigue escuchando. Solo funciona con la app abierta. Mientras dictas, el modo manos libres se pausa y se
    reanuda al terminar.
  - El micrófono **nunca se abre solo**: si el manos libres está apagado, escribir y enviar no lo activa, y al
    tocarlo escucha una sola orden (no se reabre cuando Jarvis termina de responder).
- **Cuadro de escribir de varias líneas**: crece solo con el texto (hasta unas 6 líneas). En computadora,
  **Enter** envía y **Shift+Enter** hace salto de línea; en el celular, Enter hace salto de línea y se envía con la flecha.
- **Esfuerzo "Alto"**: reservado a planes de pago (gasta más y tarda más). El servidor lo valida, así que no se
  puede saltar desde la app. `HIGH_EFFORT_MIN_PLAN` cambia el plan mínimo.
- **Descripciones de modelos**: en el menú de modelos puedes mostrar textos propios con `MODEL_DESCRIPTIONS`
  (un JSON por modelo, ver `.env.example`).
- **Límites por minuto en la base de datos**: el control de frecuencia ya no se pierde al reiniciar y funciona con
  varias instancias del servidor (tabla `rate_limits`; sin base de datos usa la memoria).
- **Voz neuronal** opcional y de pago (`TTS_API_KEY`).

- **Límite de uso cada 5 horas**: el uso se mide por consumo (un mensaje largo, una foto o un modelo potente gastan más) y solo se muestra el porcentaje ("Uso: 42%"). Al llegar al 100% aparece la ventana "Sigue con JARVIS" con la hora de reinicio y los planes.
- **Memoria entre chats**: JARVIS aprende lo que dices de ti ("me llamo...", "vivo en...", "me gusta...")
  y lo usa en todos tus chats. En la pestaña *Memoria* puedes ver, agregar y borrar datos, borrar todo
  o apagar la función.
- **Panel de admin** (`/admin.html`, solo rol admin): usuarios, plan, uso del día, pagos y activación
  manual de planes. Datos desde `/api/admin/overview`, `/api/admin/users` y `/api/admin/payments`.
- **Logos animados** en la pantalla de carga, el login y el menú lateral (`public/logo-inu.png` y
  `public/logo-2027.png`; cámbialos por otros archivos con el mismo nombre).

- **Resumen del día** ("buenos días"; cambia la ciudad con "mi ciudad es ...").
- **Recordatorios** ("recuérdame estudiar en 10 minutos", "mis recordatorios"). Con las claves
  `VAPID_*` configuradas y los avisos push activados en Ajustes, suenan aunque la app esté cerrada;
  sin ellas, solo con la app abierta.
- **Modo estudio** ("hazme un cuestionario de ...").
- **Borrar cuenta** y política de privacidad (`/privacidad.html`) desde Ajustes.

- **Archivos**: descarga respuestas como Word (.docx real), PDF, texto y Excel (CSV, si hay una tabla),
  y el código como archivo. Las páginas HTML tienen vista previa con JavaScript (aislada de tu sesión).
  Todo se genera en el navegador: no gasta tokens ni servidor.
- **PDF directo**: el botón "⬇ PDF" genera un archivo PDF real en el navegador (títulos, listas, tablas,
  código, acentos y número de página), sin abrir el diálogo de impresión y sin gastar tokens.
- **Imágenes** ("genera una imagen de ..."), con `CLOUDFLARE_ACCOUNT_ID` y `CLOUDFLARE_API_TOKEN`.

## Pruebas y evaluaciones

- `npm test`: pruebas automáticas (login con código, prompt de la IA, versiones del panel). No gastan tokens.
- `npm run evals`: manda ~23 preguntas típicas a tu modelo (formato, exactitud, honestidad, no adular,
  temas sensibles, seguridad, idioma, código) y revisa las respuestas. Úsalo antes y después de cambiar
  el modelo o el prompt (`prompt.js`) para ver si mejoró o empeoró. `npm run evals:dry` valida los casos sin gastar.
  Agrega tus propios casos en `evals/cases.json`.
- Panel de artefactos: si JARVIS edita una página o documento en varios mensajes, el panel muestra
  `‹ v2 de 3 ›` para volver a versiones anteriores.

## Ahorro de tokens

Para cuidar el plan gratis de la API, JARVIS reenvía solo 6 mensajes de historial, limita la
longitud de las respuestas (más amplia solo al crear documentos o páginas), usa razonamiento
`low` y ofrece calculadora/clima/búsqueda solo cuando el mensaje las necesita. Todo se ajusta
con variables (ver `.env.example`).

## Puesta en marcha

```
cp .env.example .env     # rellena tus claves
npm install
npm start
```

Requiere Node 20 o superior.

## Para que NO se pierdan sesiones ni chats (Render)

1. En Render: **New > PostgreSQL** (plan Free).
2. Copia la **Internal Database URL**.
3. En tu servicio web > **Environment**, agrega `DATABASE_URL` con esa URL.
4. Guarda: el servidor se reinicia y crea las tablas solo.

Si `DATABASE_URL` no está definida, todo funciona igual pero en memoria
(se pierde al reiniciar). La pestaña *Chats* te avisa cuando pasa eso.

Los usuarios pueden borrar su historial desde Ajustes > *Borrar mi historial de chats*.

## Planes de pago

Planes: **Gratis**, **Jarvis Pro** y **Jarvis Ultra Max** (más **Admin** para los correos de `ADMIN_EMAILS`). El uso y las búsquedas web se restablecen cada 5 horas (`USAGE_WINDOW_HOURS`), no a medianoche. **Gratis** y **Jarvis Pro** tienen cupos distintos y **Jarvis Ultra Max** es ilimitado. Los límites se definen en `plans.js`.

Todo se guarda en la base de datos (tablas `users`, `subscriptions`, `payments` y `usage`), por lo que sobrevive a reinicios. **En producción `DATABASE_URL` es obligatoria** (`ALLOW_MEMORY=true` solo para pruebas).

- Cobro: Paddle (acepta PayPal), PayPal directo, o Lemon Squeezy (cierra el 31/03/2027); ver `.env.example`. Los cobros nuevos van a Paddle si está configurado; si no, a PayPal directo; y si no, a Lemon Squeezy. Las suscripciones existentes siguen funcionando con su proveedor original. Webhook (el mismo para los tres): `POST /api/billing/webhook` (firma verificada: `Paddle-Signature`, `PAYPAL-TRANSMISSION-SIG` o `X-Signature`).
- Activación manual (transferencias, cortesías), solo admin: `POST /api/billing/admin/grant` con `{ "email": "...", "plan": "pro", "days": 30 }`. Con `"plan": "free"` se desactiva.
- En la app: Ajustes > *Mi plan y suscripción*.
- ⚠️ Si publicas la app en Google Play, Google exige Play Billing para cobrar contenido digital dentro de la app.

## Seguridad de la IA

- **Moderación** (opcional): con `MODERATION=guard` u `openai` se revisa cada mensaje antes de gastar cuota. Solo se bloquea lo más grave; los mensajes de autolesión se dejan pasar y JARVIS responde con cuidado (ver `moderation.js` y `.env.example`). Si el filtro falla, el chat sigue.
- **Inyección de prompts**: documentos adjuntos, resultados de búsqueda y archivos de proyecto se encierran en bloques `DATOS_EXTERNOS` con un código aleatorio por petición, se les quitan marcadores falsos y, si traen frases como "ignora tus instrucciones", la IA recibe un aviso para no obedecerlas (ver `untrusted.js`). Es una capa más, no una garantía total.
- Pruebas: `npm test` (incluye `test/seguridad-flow.test.js`, que arranca el servidor contra una IA simulada) y `npm run evals`.

## Variables de entorno

Ver `.env.example`. Las nuevas: `LEMONSQUEEZY_*`, `PRO_*`, `PREMIUM_*`, `ALLOW_MEMORY`, `DATABASE_URL`, `KEEP_ALIVE`, `AI_VISION_MODEL`,
`TAVILY_API_KEY` / `BRAVE_API_KEY`, `SEARCH_LIMIT_USER`.

## App Android (APK/AAB)

La app es una PWA empaquetada con PWABuilder. El archivo
`/.well-known/assetlinks.json` se sirve desde `server.js`.

Los **atajos** y **compartir hacia JARVIS** están declarados en `manifest.json`,
pero Android solo los toma al **generar de nuevo el paquete** en PWABuilder con
una versión nueva. Mantén la misma clave de firma (`signing.keystore`) y **nunca**
la subas a este repositorio.
