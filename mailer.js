// =====================================================
// ENVÍO DE CORREOS (códigos de inicio de sesión)
//
// Elige el proveedor según las variables de entorno:
//   1. RESEND_API_KEY  -> API de Resend (https://resend.com), sin dependencias.
//   2. BREVO_API_KEY   -> API de Brevo (https://brevo.com). Permite enviar
//      desde tu Gmail sin tener dominio, y funciona en Render gratis.
//   3. SMTP_HOST / SMTP_USER / SMTP_PASS -> cualquier SMTP, incluido Gmail
//      con una "contraseña de aplicación" (usa el paquete nodemailer).
//   4. Nada configurado -> fuera de producción el código se escribe en la
//      consola (para probar); en producción no se puede enviar.
// =====================================================

function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[c]);
}

function codeEmail(code, minutes, link) {
    const subject = "Tu código de JARVIS: " + code;
    const text =
        "Tu código para entrar a JARVIS es: " + code + "\n\n" +
        (link ? "O entra con un toque (abre el enlace en el mismo dispositivo):\n" + link + "\n\n" : "") +
        "Vence en " + minutes + " minutos. Si no lo pediste, ignora este correo.";
    const html = `<!DOCTYPE html>
<html lang="es"><body style="margin:0;padding:0;background:#090c10;font-family:Arial,Helvetica,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#090c10;padding:32px 12px">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:440px;background:#0f1419;border:1px solid #1f2a33;border-radius:18px">
<tr><td style="padding:32px 28px 8px;text-align:center">
<div style="font-size:24px;letter-spacing:8px;font-weight:bold;color:#6ee1f5">JARVIS</div>
</td></tr>
<tr><td style="padding:8px 28px 0;text-align:center;color:#cfd8de;font-size:16px;line-height:1.5">
Usa este código para entrar:
</td></tr>
<tr><td style="padding:18px 28px;text-align:center">
<div style="display:inline-block;padding:14px 22px;border-radius:12px;background:#06101a;border:1px solid #1d3a4a;
font-size:34px;letter-spacing:10px;font-weight:bold;color:#ffffff;font-family:'Courier New',monospace">${escapeHtml(code)}</div>
</td></tr>
${link ? `<tr><td style="padding:0 28px 18px;text-align:center"><a href="${escapeHtml(link)}" style="display:inline-block;padding:13px 26px;border-radius:12px;background:#6ee1f5;color:#06101a;font-weight:bold;font-size:16px;text-decoration:none">Entrar a JARVIS</a></td></tr>` : ""}
<tr><td style="padding:0 28px 30px;text-align:center;color:#8a96a0;font-size:13px;line-height:1.5">
Vence en ${minutes} minutos. Si no fuiste tú, ignora este correo:<br>nadie puede entrar sin el código.
</td></tr>
</table>
</td></tr></table>
</body></html>`;
    return { subject, text, html };
}

function launchEmail(url) {
    const subject = "¡JARVIS ya está disponible! 🎉";
    const text = "¡Feliz 2027! JARVIS ya está disponible. Entra aquí: " + url +
        "\n\nRecibes este correo porque tocaste «Avísame». Es el único que te enviaremos por ese motivo.";
    const html = `<!DOCTYPE html>
<html lang="es"><body style="margin:0;padding:32px 12px;background:#090c10;font-family:Arial,Helvetica,sans-serif;text-align:center">
<div style="max-width:440px;margin:0 auto;padding:32px 28px;background:#0f1419;border:1px solid #1f2a33;border-radius:18px">
<div style="font-size:24px;letter-spacing:8px;font-weight:bold;color:#6ee1f5">JARVIS</div>
<p style="color:#ffffff;font-size:20px;font-weight:bold">¡Feliz 2027! Ya estamos disponibles</p>
<p style="color:#cfd8de;font-size:15px;line-height:1.5">Tu asistente para estudiar y crear. Entra en enero y sé Fundador 2027.</p>
<p><a href="${escapeHtml(url)}" style="display:inline-block;padding:13px 26px;border-radius:12px;background:#6ee1f5;color:#06101a;font-weight:bold;font-size:16px;text-decoration:none">Entrar a JARVIS</a></p>
<p style="color:#8a96a0;font-size:12px;line-height:1.5">Recibes este correo porque tocaste «Avísame».<br>Es el único que te enviaremos por ese motivo.</p>
</div></body></html>`;
    return { subject, text, html };
}

function badgeEmail(url) {
    const subject = "🏅 Reclama tu insignia Fundador 2027";
    const text = "¡Gracias por estar desde el principio! Reclama tu insignia Fundador 2027 aquí: " + url;
    const html = `<!DOCTYPE html>
<html lang="es"><body style="margin:0;padding:32px 12px;background:#090c10;font-family:Arial,Helvetica,sans-serif;text-align:center">
<div style="max-width:440px;margin:0 auto;padding:32px 28px;background:#0f1419;border:1px solid #1f2a33;border-radius:18px">
<div style="font-size:56px">🏅</div>
<p style="color:#ffd23f;font-size:22px;font-weight:bold">Fundador 2027</p>
<p style="color:#cfd8de;font-size:15px;line-height:1.5">Estuviste en JARVIS desde el principio. Reclama tu insignia:</p>
<p><a href="${escapeHtml(url)}" style="display:inline-block;padding:13px 26px;border-radius:12px;background:#ffd23f;color:#06101a;font-weight:bold;font-size:16px;text-decoration:none">Reclamar insignia</a></p>
<p style="color:#8a96a0;font-size:12px">No compartas este enlace: es solo para tu cuenta.</p>
</div></body></html>`;
    return { subject, text, html };
}

function createMailer(env) {

    const from = env.EMAIL_FROM || (env.SMTP_USER ? "JARVIS <" + env.SMTP_USER + ">" : "");
    const production = env.NODE_ENV === "production";

    let provider = "none";
    if (env.RESEND_API_KEY) provider = "resend";
    else if (env.BREVO_API_KEY) provider = "brevo";
    else if (env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS) provider = "smtp";

    let transport = null;

    function smtpTransport() {
        if (transport) return transport;
        let nodemailer;
        try {
            nodemailer = require("nodemailer");
        } catch (e) {
            throw new Error("Falta instalar nodemailer (npm install).");
        }
        const port = parseInt(env.SMTP_PORT, 10) || 465;
        transport = nodemailer.createTransport({
            host: env.SMTP_HOST,
            port,
            secure: port === 465,
            auth: { user: env.SMTP_USER, pass: env.SMTP_PASS }
        });
        return transport;
    }

    async function send(to, message) {

        if (provider === "resend") {
            const res = await fetch("https://api.resend.com/emails", {
                method: "POST",
                headers: {
                    "Authorization": "Bearer " + env.RESEND_API_KEY,
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({ from, to: [to], ...message }),
                signal: AbortSignal.timeout(15000)
            });
            if (!res.ok) {
                const detail = await res.text().catch(() => "");
                throw new Error("Resend " + res.status + " " + detail.slice(0, 200));
            }
            return;
        }

        if (provider === "brevo") {
            const m = /^\s*(.*?)\s*<([^>]+)>\s*$/.exec(from);
            const sender = m ? { name: m[1] || "JARVIS", email: m[2] } : { name: "JARVIS", email: from.trim() };
            const res = await fetch("https://api.brevo.com/v3/smtp/email", {
                method: "POST",
                headers: {
                    "api-key": env.BREVO_API_KEY,
                    "Content-Type": "application/json",
                    "Accept": "application/json"
                },
                body: JSON.stringify({
                    sender,
                    to: [{ email: to }],
                    subject: message.subject,
                    htmlContent: message.html,
                    textContent: message.text
                }),
                signal: AbortSignal.timeout(15000)
            });
            if (!res.ok) {
                const detail = await res.text().catch(() => "");
                throw new Error("Brevo " + res.status + " " + detail.slice(0, 200));
            }
            return;
        }

        if (provider === "smtp") {
            await smtpTransport().sendMail({ from, to, ...message });
            return;
        }

        throw new Error("No hay proveedor de correo configurado.");
    }

    return {
        provider,
        // Sin proveedor solo se puede "enviar" fuera de producción (a la consola).
        available: provider !== "none" || !production,

        async sendLoginCode(to, code, minutes, link) {
            if (provider === "none") {
                if (production) throw new Error("No hay proveedor de correo configurado.");
                console.log("📧 [modo desarrollo] Código para " + to + ": " + code);
                return;
            }
            await send(to, codeEmail(code, minutes, link));
        },

        async sendLaunch(to, url) {
            if (provider === "none") {
                if (production) throw new Error("No hay proveedor de correo configurado.");
                console.log("📧 [modo desarrollo] Aviso de lanzamiento para " + to);
                return;
            }
            await send(to, launchEmail(url));
        },

        async sendBadge(to, url) {
            if (provider === "none") {
                if (production) throw new Error("No hay proveedor de correo configurado.");
                console.log("📧 [modo desarrollo] Insignia para " + to + " -> " + url);
                return;
            }
            await send(to, badgeEmail(url));
        }
    };
}

module.exports = { createMailer, codeEmail, launchEmail };
