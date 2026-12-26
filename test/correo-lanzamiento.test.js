const test = require("node:test");
const assert = require("node:assert");
const { createAdminTools } = require("../admin-tools");
const { createLaunchMail, LAUNCH_AT } = require("../launch-mail");
const { createMailer, launchEmail } = require("../mailer");

function setup(at, fail) {
    const tools = createAdminTools({ storage: { setKV: async () => {}, getKV: async () => null } });
    tools.joinWaitlist("a@x.com");
    tools.joinWaitlist("b@x.com");
    const sent = [];
    const mailer = { sendLaunch: async to => { if (fail) throw new Error("límite"); sent.push(to); } };
    const clock = { t: at };
    const mail = createLaunchMail({ tools, mailer, url: "https://x", now: () => clock.t });
    return { tools, sent, mail, clock };
}

test("no envía antes del 1 de enero ni con la pantalla de espera puesta", async () => {
    const early = setup(LAUNCH_AT - 1000);
    assert.strictEqual(await early.mail.tick(false), 0);
    const blocked = setup(LAUNCH_AT + 1000);
    assert.strictEqual(await blocked.mail.tick(true), 0);
});

test("envía una sola vez a cada correo", async () => {
    const s = setup(LAUNCH_AT + 1000);
    assert.strictEqual(await s.mail.tick(false), 2);
    assert.strictEqual(await s.mail.tick(false), 0);
    assert.deepStrictEqual(s.sent, ["a@x.com", "b@x.com"]);
});

test("se puede apagar, y si falla no marca como enviado", async () => {
    const off = setup(LAUNCH_AT + 1000);
    off.tools.setLaunchMail(false);
    assert.strictEqual(await off.mail.tick(false), 0);
    const bad = setup(LAUNCH_AT + 1000, true);
    assert.strictEqual(await bad.mail.tick(false), 0);
    assert.strictEqual(bad.tools.pendingWaitlist().length, 2);
});

test("el correo lleva el enlace a la app", () => {
    assert.match(launchEmail("https://jarvis.example").html, /href="https:\/\/jarvis\.example"/);
    assert.strictEqual(typeof createMailer({}).sendLaunch, "function");
});
