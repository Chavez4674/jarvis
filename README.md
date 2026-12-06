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
| `users` | Quién inició sesión: correo, nombre, foto, primer y último acceso, cantidad de accesos. El rol no se guarda: sale de `ADMIN_EMAILS`. |
| `usage_counters` | Mensajes y búsquedas web usados por día, por usuario y en total. Un reinicio ya no devuelve la cuota. |
| `schema_migrations` | Qué migraciones ya se aplicaron. |

Solo el límite por minuto (`RATE_LIMIT_*`) sigue en memoria, porque es una
ventana de 60 segundos.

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
`TAVILY_API_KEY` / `BRAVE_API_KEY`, `SEARCH_LIMIT_USER`.

## App Android (APK/AAB)

La app es una PWA empaquetada con PWABuilder. El archivo
`/.well-known/assetlinks.json` se sirve desde `server.js`.

Los **atajos** y **compartir hacia JARVIS** están declarados en `manifest.json`,
pero Android solo los toma al **generar de nuevo el paquete** en PWABuilder con
una versión nueva. Mantén la misma clave de firma (`signing.keystore`) y **nunca**
la subas a este repositorio.
