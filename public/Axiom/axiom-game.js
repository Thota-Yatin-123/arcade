// =====================================
// AXIOM — GAMEPLAY ENGINE & TERMINAL
// =====================================

const canvas = document.getElementById("game-canvas");
const ctx = canvas.getContext("2d");
const bootCanvas = document.getElementById("boot-canvas");
const terminalUI = document.getElementById("terminal-ui");
const output = document.getElementById("terminal-output");
const input = document.getElementById("terminal-input");

const sleep = ms => new Promise(r => setTimeout(r, ms));

// ── MC DIALOG (Pokemon style queue) ──
const mcDialog = document.getElementById("mc-dialog");
const mcText = document.getElementById("mc-text");

let dialogQueue = [];
let isTyping = false;
let dialogActive = false;
let typeInterval = null;

function mcSays(lines) {
    if (!Array.isArray(lines)) lines = [lines];
    dialogQueue = [...lines];
    dialogActive = true;
    mcDialog.classList.remove("hidden");
    input.disabled = true; // Lock the terminal while talking
    
    showNextLine();
}

let currentTypingText = "";

function showNextLine() {
    if (dialogQueue.length === 0) {
        mcDialog.classList.add("hidden");
        dialogActive = false;
        input.disabled = false;
        input.focus();
        return;
    }

    currentTypingText = dialogQueue.shift();
    mcText.textContent = "";
    mcDialog.classList.remove("ready");
    isTyping = true;
    let i = 0;

    clearInterval(typeInterval);
    typeInterval = setInterval(() => {
        mcText.textContent += currentTypingText[i];
        i++;
        if (i >= currentTypingText.length) {
            clearInterval(typeInterval);
            isTyping = false;
            mcDialog.classList.add("ready"); // Shows the blinking arrow
        }
    }, 25);
}

function advanceDialog() {
    if (!dialogActive) return;

    if (isTyping) {
        // Skip the typing animation and show the full line instantly
        clearInterval(typeInterval);
        mcText.textContent = currentTypingText;
        isTyping = false;
        mcDialog.classList.add("ready");
    } else {
        // Move to the next line
        showNextLine();
    }
}

// Global listener for Enter to advance dialog
window.addEventListener("keydown", (e) => {
    if (dialogActive && e.key === "Enter") {
        e.preventDefault(); // Stop it from submitting terminal input
        advanceDialog();
    }
});

// =====================================
// VIEWPORT HELPERS (fullscreen + Retina safe)
// =====================================
// The browser's reported viewport can lag behind the real one while macOS
// animates into fullscreen, and `resize` fires before the animation settles.
// So we never trust a single measurement: canvases re-measure every frame
// (and for ~1.5s after any resize/fullscreen event) and only resize when
// width, height or devicePixelRatio actually changed.

function getViewportSize() {
    const de = document.documentElement;
    const vv = window.visualViewport;
    let w = Math.max(window.innerWidth || 0, de.clientWidth || 0, vv ? vv.width : 0);
    let h = Math.max(window.innerHeight || 0, de.clientHeight || 0, vv ? vv.height : 0);

    // Near fullscreen, innerHeight can under-report (notch / safe area /
    // mid-animation). Overshooting is clipped by overflow:hidden;
    // undershooting is the visible gap at the bottom.
    const sw = window.screen ? window.screen.width : 0;
    const sh = window.screen ? window.screen.height : 0;
    if (document.fullscreenElement || (sh && Math.abs(sh - h) <= 120 && sw && Math.abs(sw - w) <= 120)) {
        w = Math.max(w, sw);
        h = Math.max(h, sh);
    }

    return { w: Math.ceil(w), h: Math.ceil(h) };
}

function getDpr() {
    return Math.min(Math.max(window.devicePixelRatio || 1, 1), 3);
}

// Sizes a canvas to the full viewport in CSS px and to device px for the
// backing store. Returns true if anything changed.
function fitCanvas(cv, view) {
    const size = getViewportSize();
    const dpr = getDpr();
    if (size.w === view.w && size.h === view.h && dpr === view.dpr) return false;

    view.w = size.w;
    view.h = size.h;
    view.dpr = dpr;

    cv.style.position = "fixed";
    cv.style.top = "0";
    cv.style.left = "0";
    cv.style.width = view.w + "px";
    cv.style.height = view.h + "px";
    cv.width = Math.ceil(view.w * dpr);   // resizing clears the canvas + resets ctx state
    cv.height = Math.ceil(view.h * dpr);
    return true;
}

// ── Boot Sequence (Binary Rain) ──────

function createMatrixRain(cv, options = {}) {
    const fontSize = options.fontSize || 16;
    const fps      = options.fps      || 30;
    const color    = options.color    || "#5ac47a";
    const fade     = options.fade !== undefined ? options.fade : 0.08;
    const chars    = options.chars    || "01";
    const interval = 1000 / fps;

    const rctx = cv.getContext("2d");
    const view = { w: 0, h: 0, dpr: 0 };
    let drops = [];
    let rafId = 0;
    let running = false;
    let lastTime = 0;

    function randomStart() {
        return -Math.random() * (view.h / fontSize);
    }

    function sync() {
        if (!fitCanvas(cv, view)) return false;

        rctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
        rctx.fillStyle = "#000";
        rctx.fillRect(0, 0, view.w, view.h);
        rctx.font = fontSize + "px monospace";
        rctx.textBaseline = "top";

        const columns = Math.ceil(view.w / fontSize);
        if (columns > drops.length) {
            for (let i = drops.length; i < columns; i++) drops[i] = randomStart();
        } else {
            drops.length = columns;
        }
        return true;
    }

    function draw() {
        rctx.fillStyle = "rgba(0, 0, 0, " + fade + ")";
        rctx.fillRect(0, 0, view.w, view.h);

        rctx.fillStyle = color;
        for (let i = 0; i < drops.length; i++) {
            const y = drops[i] * fontSize;
            if (y > -fontSize) {
                const ch = chars[Math.floor(Math.random() * chars.length)];
                rctx.fillText(ch, i * fontSize, y);
            }
            // Only recycle once the glyph is completely below the bottom edge,
            // so the final row is always painted.
            if (y > view.h && Math.random() > 0.975) {
                drops[i] = 0;
            }
            drops[i]++;
        }
    }

    function frame(t) {
        if (!running) return;
        rafId = requestAnimationFrame(frame);
        sync();
        if (t - lastTime < interval) return;
        lastTime = t;
        draw();
    }

    return {
        start() {
            if (running) return;
            running = true;
            sync();
            rafId = requestAnimationFrame(frame);
        },
        stop() {
            running = false;
            cancelAnimationFrame(rafId);
        },
        sync
    };
}

function startBootSequence() {
    // The rain engine measures the viewport itself, so no double-rAF dance needed.
    const rain = createMatrixRain(bootCanvas, {
        fontSize: 16,
        fps: 30,
        color: "#5ac47a",
        fade: 0.08,
        chars: "01"
    });
    rain.start();

    setTimeout(() => {
        bootCanvas.classList.add("fade-out");

        // Keep animating during the fade-out so it never freezes mid-frame
        // (or shows a gap if the user toggles fullscreen right now).
        setTimeout(() => {
            rain.stop();
            bootCanvas.remove();
            terminalUI.classList.remove("hidden");
            boot();
        }, 1000);
    }, 2500);
}

// ── Game canvas sizing ───────────────

const gameView = { w: 0, h: 0, dpr: 0 };

// Platforms are defined in CSS pixels; the ground is rebuilt on every resize.
const platforms = [
    { x: 0, y: 0, width: 0, height: 50 },        // ground (sized in syncGameCanvas)
    { x: 200, y: 500, width: 200, height: 20 },
    { x: 500, y: 400, width: 200, height: 20 },
    { x: 800, y: 300, width: 200, height: 20 }
];

function syncGameCanvas() {
    if (!fitCanvas(canvas, gameView)) return false;

    const ground = platforms[0];
    ground.x = 0;
    ground.y = gameView.h - ground.height;
    ground.width = gameView.w;
    return true;
}

// After any resize / fullscreen event, keep re-checking for ~1.5s so we land
// on the FINAL viewport size even if the browser reports it late.
let settleToken = 0;
function settleViewport(frames = 90) {
    const token = ++settleToken;
    let n = 0;
    (function tick() {
        if (token !== settleToken) return;
        if (syncGameCanvas() && !state.running) render();
        if (++n < frames) requestAnimationFrame(tick);
    })();
}

window.addEventListener("resize", () => settleViewport());
window.addEventListener("orientationchange", () => settleViewport());
document.addEventListener("fullscreenchange", () => settleViewport());
document.addEventListener("webkitfullscreenchange", () => settleViewport());
if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", () => settleViewport());
}

// ── Game State ───────────────────────

const player = {
    x: 100, y: 100, width: 30, height: 30,
    vx: 0, vy: 0, speed: 5, jumpPower: -12, grounded: false
};

const physics = { gravity: 0.5, friction: 0.8 };

const state = {
    running: false, // Game is paused until 'run' is typed
    zeroG: false,
    hp: 100,
    axioms: 0,
    maxAxioms: 3
};

const keys = {};

syncGameCanvas();

// ── Terminal Logic ───────────────────

function print(text, className = "") {
    const line = document.createElement("div");
    line.className = `line ${className}`;
    line.textContent = text;
    output.appendChild(line);
    output.scrollTop = output.scrollHeight;
}

async function handleCommand(raw) {
    const cmd = raw.trim().toLowerCase();
    if (!cmd) return;

    print(`axiom@build:~$ ${raw}`, "command");
    input.value = "";

    // Commands
    if (cmd === "help") {
        print("Available commands:", "dim");
        print("  run             start the simulation", "dim");
        print("  status          check system vitals", "dim");
        print("  axiom           toggle Zero-G physics", "dim");
        print("  clear           clear terminal output", "dim");
        print("  exit            return to Arcade", "dim");
        print("  quit            force quit the kernel", "dim");
    }
    else if (cmd === "run") {
        if (state.running) {
            print("System is already running.", "error");
        } else {
            state.running = true;
            document.body.classList.add("game-running");
            print("Starting physics engine...", "success");
            print("Use A/D to move, SPACE to jump.", "dim");
            print("Type 'axiom' to toggle gravity.", "dim");
            gameLoop();
        }
    }
    else if (cmd === "status") {
        print(`HP: ${state.hp}/100`, "accent");
        print(`AXIOMS FOUND: ${state.axioms}/${state.maxAxioms}`, "accent");
        print(`GRAVITY: ${state.zeroG ? "0.1 (ZERO-G)" : "0.5 (NORMAL)"}`, "accent");
    }
    else if (cmd === "axiom") {
        if (!state.running) {
            print("Error: Cannot modify physics while system is offline. Type 'run' first.", "error");
        } else {
            state.zeroG = !state.zeroG;
            if (state.zeroG) {
                print("AXIOM APPLIED: Gravity reduced. Player float enabled.", "success");
            } else {
                print("AXIOM REMOVED: Normal gravity restored.", "dim");
            }
        }
    }
    else if (cmd === "clear") {
        output.innerHTML = "";
    }
    else if (cmd === "exit") {
        window.location.href = "../index.html";
    }
    else if (cmd === "quit") {
        print("Attempting to force quit process...", "dim");
        await sleep(700);
        print("ERROR: PERMISSION DENIED.", "error");
        print("You do not have Admin privileges to terminate the kernel.", "error");
        await sleep(600);
        mcSays([
            "Damn it. I'm just a tester. They gave me debug tools to test physics, but the kernel is locked to admins.",
            "I can't force quit. I need to find Admin access.",
            "Let's run the simulation and see if I can find an exploit in the test level."
        ]);
    }
    else {
        print(`command not found: ${cmd}`, "error");
        print("Type 'help' for a list of commands.", "dim");
    }
}

input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !dialogActive) {
        handleCommand(input.value);
    }
});

// ── Physics & Input ──────────────────

window.addEventListener("keydown", (e) => keys[e.code] = true);
window.addEventListener("keyup", (e) => keys[e.code] = false);

function isColliding(r1, r2) {
    return (
        r1.x < r2.x + r2.width && r1.x + r1.width > r2.x &&
        r1.y < r2.y + r2.height && r1.y + r1.height > r2.y
    );
}

function update() {
    if (!state.running) return;

    // Horizontal Movement
    if (keys["ArrowLeft"] || keys["KeyA"]) player.vx -= player.speed;
    if (keys["ArrowRight"] || keys["KeyD"]) player.vx += player.speed;

    // Jump
    if ((keys["Space"] || keys["ArrowUp"] || keys["KeyW"]) && player.grounded) {
        player.vy = player.jumpPower;
        player.grounded = false;
    }

    // Gravity (Axiom modified)
    player.vx *= physics.friction;
    if (state.zeroG) {
        player.vy += physics.gravity * 0.15;
        player.vx *= 0.95;
    } else {
        player.vy += physics.gravity;
    }

    // Collision Detection
    player.grounded = false;

    player.x += player.vx;
    for (let p of platforms) {
        if (isColliding(player, p)) {
            if (player.vx > 0) player.x = p.x - player.width;
            else if (player.vx < 0) player.x = p.x + p.width;
            player.vx = 0;
        }
    }

    player.y += player.vy;
    for (let p of platforms) {
        if (isColliding(player, p)) {
            if (player.vy > 0) {
                player.y = p.y - player.height;
                player.vy = 0;
                player.grounded = true;
            } else if (player.vy < 0) {
                player.y = p.y + p.height;
                player.vy = 0;
            }
        }
    }

    // Keep in bounds
    if (player.x < 0) player.x = 0;
    if (player.x + player.width > gameView.w) player.x = gameView.w - player.width;

    // Fall off screen respawn
    if (player.y > gameView.h) {
        player.x = 100;
        player.y = 100;
        player.vx = 0;
        player.vy = 0;
    }
}

function render() {
    const W = gameView.w;
    const H = gameView.h;

    // Draw in CSS pixels; the transform maps them onto the Retina backing store.
    ctx.setTransform(gameView.dpr, 0, 0, gameView.dpr, 0, 0);

    // Clear screen
    ctx.fillStyle = "#0a0a0f";
    ctx.fillRect(0, 0, W, H);

    // Draw grid
    ctx.strokeStyle = "#ffffff05";
    ctx.lineWidth = 1;
    for (let i = 0; i < W; i += 50) {
        ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, H); ctx.stroke();
    }
    for (let i = 0; i < H; i += 50) {
        ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(W, i); ctx.stroke();
    }

    // Draw platforms
    ctx.strokeStyle = "#5ac47a";
    ctx.fillStyle = "rgba(90, 196, 122, 0.1)";
    ctx.lineWidth = 2;
    for (let p of platforms) {
        ctx.fillRect(p.x, p.y, p.width, p.height);
        ctx.strokeRect(p.x, p.y, p.width, p.height);
    }

    // Draw Player
    const pColor = state.zeroG ? "#5ac47a" : "#a786ff";
    ctx.fillStyle = pColor;
    ctx.shadowColor = pColor;
    ctx.shadowBlur = 15;
    ctx.fillRect(player.x, player.y, player.width, player.height);
    ctx.shadowBlur = 0;

    // Player outline
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 1;
    ctx.strokeRect(player.x, player.y, player.width, player.height);
}

function gameLoop() {
    syncGameCanvas();   // follow fullscreen / DPR changes every frame
    update();
    render();
    requestAnimationFrame(gameLoop);
}

// ── Terminal Boot ────────────────────

async function boot() {
    await sleep(500);
    print("AXIOM OS v0.1 // QA ENVIRONMENT", "accent");
    print("Type 'help' for a list of commands.", "dim");
    print("");
    syncGameCanvas();
    render();

    // The MC reacts to being trapped inside the build
    await sleep(900);
    mcSays([
        "What the hell... I'm inside the build?",
        "The screen cracked and pulled me in.",
        "Thank god the devs left the QA debug terminal active.",
        "I'm just a tester, but maybe I can force quit the app.",
        "I'll try `quit`."
    ]);
}

// Kick off the matrix rain boot sequence instead of going straight to terminal
startBootSequence();