# JARVIS 4.3

Asistente virtual con voz e IA (web, PWA y app Android).

## Funciones

- Chat con IA por voz y texto, con respuesta en streaming.
- **Historial de chats** (pestaña *Chats*): se guarda en tu cuenta (base de datos)
  o, sin sesión, en el dispositivo. Se puede reabrir, borrar y exportar.
- **Detener y regenerar** respuestas; **copiar** respuestas y bloques de código.
- **Compartir / exportar** la conversación (hoja de compartir del teléfono, o `.txt`).
- **Instrucciones personalizadas** y personalidades: JARVIS, Amigable, Formal,
  Profesor, Conciso y Original.
- **Fotos**: adjunta o toma una foto y pregúntale a JARVIS (📎).
- **Documentos**: PDF (hasta 5 MB) o archivos de texto/código; JARVIS responde sobre ellos.
- **Búsqueda web** opcional para datos actuales (requiere clave de Tavily o Brave).
- Modo manos libres por voz, aviso y pantalla **sin conexión**, pantalla de carga
  cuando el servidor está despertando.
- Atajos de la app (*Nuevo chat*, *Hablar*) y **compartir texto hacia JARVIS**
  desde otras apps de Android.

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

### Qué guarda la base de datos

| Tabla | Contenido |
| --- | --- |
| `sessions` | Sesiones de inicio de sesión (30 días). |
| `chats` | Historial de chats por usuario. |
| `kv` | Estado de la app (modo mantenimiento). |
| `users` | Quién inició sesión: correo, nombre, foto, primer y último acceso, cantidad de accesos, y su plan (con fecha de vencimiento opcional). El rol de admin no se guarda: sale de `ADMIN_EMAILS`. |
| `usage_counters` | Mensajes y búsquedas web usados por día, por usuario y en total. Un reinicio ya no devuelve la cuota. |
| `schema_migrations` | Qué migraciones ya se aplicaron. |

Solo el límite por minuto sigue en memoria, porque es una ventana de 60 segundos.

## Planes

| Plan | Mensajes por minuto | Mensajes por día | Búsquedas web por día |
| --- | --- | --- | --- |
| **Gratis** (todos por defecto) | 15 | 150 | 30 |
| **Pro** (de paga) | 40 | 600 | 100 |
| **Ilimitado** (de paga) | 120 (solo antiabuso) | sin tope | sin tope |
| **Admin** (`ADMIN_EMAILS`) | 60 | 1000 | 200 |

Los números son los valores por defecto y se cambian con variables de entorno
(ver `.env.example`: `DAILY_LIMIT_PRO`, `RATE_LIMIT_UNLIMITED`, etc.).
El tope global diario (`DAILY_LIMIT_GLOBAL`) solo frena al plan Gratis: quien
paga no se queda sin servicio porque los usuarios gratis agotaron el día.

### Cómo darle un plan a alguien

**Opción 1: variables de entorno** (la más simple; en Render, *Environment*).
Pon sus correos en `PRO_EMAILS` o `UNLIMITED_EMAILS`, separados por coma, y
reinicia. Manda sobre cualquier otra cosa y no necesita base de datos.

**Opción 2: API de admin** (se guarda en la base, y el plan puede vencer).
Con tu sesión de admin iniciada, abre la consola del navegador en la app
(F12 > Consola) y pega:

```js
fetch("/api/admin/plan", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ email: "cliente@gmail.com", plan: "pro", days: 30 })
}).then(r => r.json()).then(console.log)
```

- `plan`: `"free"`, `"pro"` o `"unlimited"`. Con `"free"` se le quita el plan de paga.
- `days` (opcional): cuántos días dura. Sin él, no vence. Al vencer vuelve a Gratis.
- Funciona aunque la persona todavía no haya iniciado sesión.
- Si la respuesta trae `effectivePlan` distinto de `plan`, una variable de
  entorno (`PRO_EMAILS`, `UNLIMITED_EMAILS` o `ADMIN_EMAILS`) lo está tapando.

Para ver los usuarios y sus planes: `fetch("/api/admin/users").then(r => r.json()).then(console.log)`.

`/api/me` ahora devuelve el plan de quien inició sesión (`plan.label` y sus
límites), listo para mostrarlo en la interfaz.

> **El cobro no está integrado.** La app aplica los límites de cada plan, pero
> no cobra: cuando alguien pague (transferencia, PayPal, etc.), le asignas el
> plan con una de las dos opciones. Se puede conectar un cobro automático
> (por ejemplo Stripe) más adelante.

### Migraciones

El esquema vive en `migrations.js` y se aplica solo al arrancar el servidor;
cada migración corre una sola vez. Para cambiar una tabla, agrega una migración
nueva al final de la lista con el siguiente `id` (no edites las anteriores).
Es seguro sobre una base que ya tenía las tablas de la versión anterior.

### Base de datos en tu computadora

```
docker compose up -d db
# en tu .env:
# DATABASE_URL=postgres://jarvis:jarvis@localhost:5432/jarvis
npm start
```

Pruebas (no necesitan base de datos): `npm test`.

## Variables de entorno

Ver `.env.example`. Las nuevas: `DATABASE_URL`, `DATABASE_SSL`, `KEEP_ALIVE`, `AI_VISION_MODEL`,
`TAVILY_API_KEY` / `BRAVE_API_KEY`, `SEARCH_LIMIT_USER`, y las de los planes
(`PRO_EMAILS`, `UNLIMITED_EMAILS`, `*_PRO`, `RATE_LIMIT_UNLIMITED`).

## App Android (APK/AAB)

La app es una PWA empaquetada con PWABuilder. El archivo
`/.well-known/assetlinks.json` se sirve desde `server.js`.

Los **atajos** y **compartir hacia JARVIS** están declarados en `manifest.json`,
pero Android solo los toma al **generar de nuevo el paquete** en PWABuilder con
una versión nueva. Mantén la misma clave de firma (`signing.keystore`) y **nunca**
la subas a este repositorio.
