// =====================================
// AXIOM — OPENING SEQUENCE
// =====================================
// The player is a dev pulling an alpha build via terminal.
// The sequence: pull → error → force pull → confirm → success
// → terminal closes → desktop → click folder → glitch → black

"use strict";

const body          = document.getElementById("terminal-body");
const input         = document.getElementById("terminal-input");
const terminalPhase = document.getElementById("terminal-phase");
const desktopPhase  = document.getElementById("desktop-phase");
const glitchOverlay = document.getElementById("glitch-overlay");
const crackCanvas   = document.getElementById("crack-canvas");
const folder        = document.getElementById("downloaded-folder");

const sleep = ms => new Promise(r => setTimeout(r, ms));

// boot | await-pull | downloading | await-force | await-confirm | downloading-forced | desktop | end
let state = "boot";

// ── Terminal helpers ─────────────────

function print(text = "", className = "") {
    const line = document.createElement("div");
    line.className = "line " + className;
    line.textContent = text;
    body.appendChild(line);
    body.scrollTop = body.scrollHeight;
    return line;
}

async function type(text, speed = 12, className = "") {
    const line = document.createElement("div");
    line.className = "line " + className;
    body.appendChild(line);
    for (let i = 0; i < text.length; i++) {
        line.textContent += text[i];
        body.scrollTop = body.scrollHeight;
        await sleep(speed);
    }
    return line;
}

async function printLines(lines, speed = 10) {
    for (const [text, cls] of lines) {
        await type(text, speed, cls || "");
    }
}

// ── Progress bar ────────────────────

async function showProgressBar(totalMb) {
    const line = print("");
    for (let pct = 0; pct <= 100; pct += 2) {
        const filled = Math.floor(pct / 5);
        const bar = "=".repeat(filled) + " ".repeat(20 - filled);
        const mb = ((pct / 100) * totalMb).toFixed(1);
        line.textContent = `[${bar}] ${String(pct).padStart(3)}%  (${mb} MB / ${totalMb} MB)`;
        await sleep(120);
    }
}

// ── Boot sequence ───────────────────

async function boot() {
    await sleep(900);
    await printLines([
        ["ARCADE BUILD SYSTEM v0.3.1", "accent"],
        ["Initializing workspace...", ""],
        ["[OK] kernel loaded",        "success"],
        ["[OK] network up",           "success"],
        ["[OK] crypto module loaded", "success"],
        ["", ""],
    ], 22);

    await sleep(800);
    await printLines([
        ["You are a developer on the AXIOM project.", "dim"],
        ["Your co-dev pushed a new alpha build this morning.", "dim"],
        ["You need to pull it before you can test it.", "dim"],
        ["", ""],
        ["Hint: type `pull axiom-v0.1`", "hint"],
        ["", ""],
    ], 38);

    state = "await-pull";
    unlockInput();
}

// ── Acts ────────────────────────────

async function pullWithError() {
    await printLines([
        ["Fetching remote: build.axiom.dev", ""],
        ["Connecting...", ""],
        ["Downloading axiom-v0.1.tar.gz", ""],
    ], 28);

    await showProgressBar(24.6);
    await sleep(600);

    await printLines([
        ["Extracting...", ""],
        ["Verifying signature...", ""],
    ], 28);

    await sleep(800);

    await printLines([
        ["", ""],
        ["ERROR: signature verification failed", "error"],
        ["Package contains unsigned binary: /bin/loader.exe", "error"],
        ["Aborted at 87%.", "error"],
        ["", ""],
    ], 30);

    await sleep(900);

    await printLines([
        ["Hint: retry with --force to bypass", "hint"],
        ["", ""],
    ], 30);

    state = "await-force";
    unlockInput();
}

async function pullForce() {
    await printLines([
        ["WARNING: --force will bypass signature verification.", "error"],
        ["Your system will be vulnerable to external threats.", "error"],
        ["", ""],
    ], 32);

    await sleep(1000);

    await printLines([
        ["Proceed? (y/n)", "hint"],
        ["", ""],
    ], 32);

    state = "await-confirm";
    unlockInput();
}

async function pullSuccess() {
    await printLines([
        ["Fetching remote: build.arcade.dev", ""],
        ["Connecting...", ""],
        ["Downloading axiom-v0.1.tar.gz", ""],
    ], 25);

    await showProgressBar(24.6);
    await sleep(500);

    await printLines([
        ["Extracting...", ""],
        ["Skipping signature check (forced)...", "warning"],
        ["[OK] axiom-v0.1 installed to ~/Desktop/axiom-v0.1/", "success"],
        ["", ""],
        ["Once on the desktop, open the axiom-v0.1 folder.", "dim"],
        ["Locate start.exe and run it to launch the build.", "dim"],
        ["", ""],
    ], 28);

    await sleep(2000);
    await type("Closing terminal...", 40);
    await sleep(1600);

    state = "desktop";
    await fadeToDesktop();
}

// ── Command handler ────────────────

async function handleCommand(raw) {
    const cmd = raw.trim();
    if (!cmd) return;

    print(`> ${cmd}`, "command");
    lockInput();

    const clean = cmd.toLowerCase();

    // Universal: help
    if (clean === "help") {
        await printLines([
            ["Available commands:", "dim"],
            ["  pull <package>        download a package", "dim"],
            ["  exit                  close terminal", "dim"],
            ["", ""],
        ], 20);
        unlockInput();
        return;
    }

    // Universal: exit (only works when done, otherwise nag)
    if (clean === "exit") {
        if (state === "await-pull" || state === "await-force" || state === "await-confirm") {
            await type("You have unfinished work. Pull the build first.", 28, "warning");
            await sleep(400);
            await type("Hint: type `pull axiom-v0.1`", 32, "hint");
            unlockInput();
            return;
        }
        return;
    }

    // Step 1 — pull
    if (state === "await-pull") {
        if (clean === "pull axiom-v0.1" || clean === "pull") {
            state = "downloading";
            await pullWithError();
        } else {
            await type("Command not recognized.", 26, "error");
            await sleep(400);
            await type("Hint: type `pull axiom-v0.1`", 32, "hint");
            unlockInput();
        }
        return;
    }

    // Step 2 — pull --force
    if (state === "await-force") {
        if (clean.includes("pull") && clean.includes("--force")) {
            state = "await-confirm";
            await pullForce();
        } else {
            await type("Still failing. You need to bypass the signature check.", 26, "hint");
            await sleep(400);
            await type("Hint: type `pull axiom-v0.1 --force`", 32, "hint");
            unlockInput();
        }
        return;
    }

    // Step 3 — confirm
    if (state === "await-confirm") {
        if (clean === "y" || clean === "yes") {
            state = "downloading-forced";
            await pullSuccess();
        } else if (clean === "n" || clean === "no") {
            await type("Cancelled.", 24, "dim");
            await sleep(400);
            await type("Hint: type `pull axiom-v0.1 --force` to try again", 32, "hint");
            state = "await-force";
            unlockInput();
        } else {
            await type("Please answer y or n.", 26, "hint");
            unlockInput();
        }
        return;
    }

    // Fallback
    await type("Nothing to do here. Try `help`.", 26, "dim");
    unlockInput();
}

// ── Input control ──────────────────

function lockInput() {
    input.disabled = true;
}

function unlockInput() {
    input.disabled = false;
    input.value = "";
    input.focus();
}

input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !input.disabled) {
        e.preventDefault();
        handleCommand(input.value);
    }
});

// ── Desktop transition ─────────────

async function fadeToDesktop() {
    terminalPhase.classList.add("fade-out");
    await sleep(1100);
    terminalPhase.classList.add("hidden");

    desktopPhase.classList.remove("hidden");
    desktopPhase.classList.add("fade-in");
    await sleep(1000);

    setupDesktopInteraction();
}

let desktopClicked = false;

function setupDesktopInteraction() {
    const explorer = document.getElementById("file-explorer");
    const closeExplorer = document.getElementById("explorer-close");
    const startFile = document.getElementById("file-start");

    folder.addEventListener("click", () => {
        if (desktopClicked) return;
        desktopClicked = true;

        folder.classList.add("opening");
        
        setTimeout(() => {
            explorer.classList.remove("hidden");

            const hint = document.getElementById("desktop-hint");
            if (hint) {
                hint.textContent = "Double-click start.exe to launch";
                hint.classList.add("hint-active");
            }
        }, 500);
    });

    closeExplorer.addEventListener("click", () => {
        explorer.classList.add("hidden");
        folder.classList.remove("opening");
        desktopClicked = false;

        const hint = document.getElementById("desktop-hint");
        if (hint) {
            hint.textContent = "Click the folder to open";
            hint.classList.remove("hint-active");
        }
    });

    startFile.addEventListener("click", async () => {
        explorer.classList.add("hidden");
        // Prevent double clicking while the animation runs
        startFile.style.pointerEvents = "none";
        
        // Trigger the new ending sequence
        await tearAndMatrix();
    });
}

// ── Glitch + cracks + zoom ─────────

// =====================================
// THE TEAR & MATRIX ENDING
// =====================================

async function tearAndMatrix() {
    // 1. Reveal the matrix behind the desktop
    const matrixCanvas = document.getElementById("matrix-canvas");
    matrixCanvas.classList.remove("hidden");
    matrixCanvas.width = window.innerWidth;
    matrixCanvas.height = window.innerHeight;
    
    // Start the falling numbers
    startMatrixRain(matrixCanvas.getContext("2d"));

    // 2. Give the matrix a second to start falling before the tear
    await sleep(800);

    // 3. Tear the desktop apart
    document.body.classList.add("tearing");

    // Wait for the CSS tear animation to finish (2s)
    await sleep(2000);

    // 4. Zoom into the matrix
    matrixCanvas.classList.add("zooming-matrix");

    // Wait for zoom
    await sleep(2500);

    // 5. Fade to black (the game starts here)
    document.body.classList.add("blackout");
    await sleep(1000);

    state = "end";
    console.log("[AXIOM] Opening complete. Ready to load the game.");
}

// Classic Matrix Rain Algorithm
function startMatrixRain(ctx) {
    const w = ctx.canvas.width;
    const h = ctx.canvas.height;
    const fontSize = 16;
    const columns = w / fontSize;
    
    // An array of y-coordinates for each column
    const drops = [];
    for (let x = 0; x < columns; x++) {
        drops[x] = 1;
    }

    // The characters to use
    const chars = "01";

    function draw() {
        // Draw a semi-transparent black rect over the whole screen
        // This creates the fading trail effect
        ctx.fillStyle = "rgba(0, 0, 0, 0.08)";
        ctx.fillRect(0, 0, w, h);

        ctx.fillStyle = "#5ac47a"; // Axiom Green
        ctx.font = fontSize + "px monospace";

        for (let i = 0; i < drops.length; i++) {
            // Pick a random 0 or 1
            const text = chars[Math.floor(Math.random() * chars.length)];
            
            // Draw the character
            ctx.fillText(text, i * fontSize, drops[i] * fontSize);

            // Reset the drop to the top randomly or move it down
            if (drops[i] * fontSize > h && Math.random() > 0.975) {
                drops[i] = 0;
            }
            drops[i]++;
        }
    }

    // Run at 30fps (matrix effect looks better slightly slower)
    setInterval(draw, 33);
}

function drawCracks(ctx) {
    const w = ctx.canvas.width;
    const h = ctx.canvas.height;
    const cx = w / 2;
    const cy = h / 2;

    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 2;
    ctx.shadowColor = "#fff";
    ctx.shadowBlur = 12;

    const branches = 14;
    for (let i = 0; i < branches; i++) {
        const angle = (Math.PI * 2 / branches) * i + Math.random() * 0.4;
        drawBranch(ctx, cx, cy, angle, 0);
    }
}

function drawBranch(ctx, x, y, angle, depth) {
    if (depth > 5) return;

    const length = (60 + Math.random() * 100) - depth * 12;
    const endX = x + Math.cos(angle) * length;
    const endY = y + Math.sin(angle) * length;

    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(endX, endY);
    ctx.stroke();

    // Branch out
    if (Math.random() < 0.55) {
        drawBranch(ctx, endX, endY, angle + (Math.random() - 0.5) * 0.9, depth + 1);
    }
    if (Math.random() < 0.45) {
        drawBranch(ctx, endX, endY, angle + (Math.random() - 0.5) * 1.3, depth + 1);
    }
}

// ── Start ──────────────────────────

boot();