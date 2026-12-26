/* Pantalla especial 2027: fuegos artificiales el 1 de enero, una sola vez
   por dispositivo. Para probarla cualquier día: abre la app con ?fuegos=1 */
(function () {
    "use strict";
    const KEY = "jx.fuegos2027";
    const forced = /[?&]fuegos=1/.test(location.search);

    function seen() {
        try { return localStorage.getItem(KEY) === "1"; } catch (e) { return false; }
    }
    function isDay() {
        const d = new Date();
        return d.getFullYear() === 2027 && d.getMonth() === 0 && d.getDate() === 1;
    }
    // Solo con la app a la vista: sin carga, login ni pantalla de espera.
    function free() {
        return ["splash", "loginScreen", "maintenanceScreen"].every(function (id) {
            const n = document.getElementById(id);
            return !n || n.classList.contains("hidden");
        });
    }

    function show() {
        try { localStorage.setItem(KEY, "1"); } catch (e) { /* opcional */ }

        const box = document.createElement("div");
        box.className = "fx2027";
        box.setAttribute("role", "status");
        const canvas = document.createElement("canvas");
        const text = document.createElement("div");
        text.className = "fxText";
        const big = document.createElement("b");
        big.textContent = "¡Feliz 2027!";
        const small = document.createElement("span");
        small.textContent = "JARVIS ya está aquí";
        text.append(big, small);
        box.append(canvas, text);
        document.body.appendChild(box);

        let raf = 0;
        function end() {
            cancelAnimationFrame(raf);
            box.remove();
        }
        box.addEventListener("click", end);
        setTimeout(end, 7000);

        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

        const ctx = canvas.getContext("2d");
        const W = canvas.width = window.innerWidth;
        const H = canvas.height = window.innerHeight;
        const colors = ["#6ee1f5", "#ffd23f", "#5ee6a0", "#b79bff", "#ff7a8e", "#ffffff"];
        let sparks = [];
        let last = 0;

        function burst() {
            const x = W * (.15 + Math.random() * .7);
            const y = H * (.12 + Math.random() * .45);
            const color = colors[Math.floor(Math.random() * colors.length)];
            for (let i = 0; i < 60; i++) {
                const a = Math.PI * 2 * i / 60;
                const v = 1.5 + Math.random() * 3.5;
                sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, color });
            }
        }

        function draw(time) {
            if (time - last > 420) { last = time; burst(); }
            ctx.clearRect(0, 0, W, H);
            sparks = sparks.filter(s => s.life > 0);
            sparks.forEach(function (s) {
                s.x += s.vx; s.y += s.vy; s.vy += .045; s.vx *= .985; s.life -= .014;
                ctx.globalAlpha = Math.max(0, s.life);
                ctx.fillStyle = s.color;
                ctx.beginPath();
                ctx.arc(s.x, s.y, 2.2, 0, 7);
                ctx.fill();
            });
            raf = requestAnimationFrame(draw);
        }
        burst();
        raf = requestAnimationFrame(draw);
    }

    if (!forced && (seen() || Date.now() > new Date(2027, 0, 2).getTime())) return;
    const timer = setInterval(function () {
        if ((forced || isDay()) && free()) {
            clearInterval(timer);
            show();
        }
    }, 1500);
})();
