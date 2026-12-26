// =====================================================
// CORREO DE LANZAMIENTO: el 1 de enero de 2027 avisa a quienes
// tocaron "Avísame". Cada correo se envía una sola vez.
// =====================================================

const LAUNCH_AT = Date.parse("2027-01-01T00:00:00-06:00"); // El Salvador
const WINDOW_MS = 7 * 24 * 60 * 60 * 1000;  // después de una semana ya no se envía
const BATCH = 20;
const RETRY_MS = 10 * 60 * 1000;

function createLaunchMail({ tools, mailer, url, now = Date.now }) {
    let running = false;
    let waitUntil = 0;

    // blocked: true mientras siga la pantalla de espera o mantenimiento.
    async function tick(blocked) {
        const t = now();
        if (running || blocked || t < waitUntil) return 0;
        if (t < LAUNCH_AT || t > LAUNCH_AT + WINDOW_MS || !tools.launchMailOn()) return 0;
        const batch = tools.pendingWaitlist().slice(0, BATCH);
        if (!batch.length) return 0;

        running = true;
        let sent = 0;
        try {
            for (const who of batch) {
                await mailer.sendLaunch(who, url);
                tools.markSent(who);
                sent++;
            }
        } catch (e) {
            // Límite diario del proveedor o caída: se reintenta más tarde.
            waitUntil = t + RETRY_MS;
            console.error("Correo de lanzamiento:", e.message);
            tools.logError("correo-lanzamiento", e.message);
        } finally {
            running = false;
        }
        return sent;
    }

    return { tick };
}

module.exports = { createLaunchMail, LAUNCH_AT };
