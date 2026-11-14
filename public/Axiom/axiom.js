// =====================================
// AXIOM — OPENING SEQUENCE
// =====================================
// The player is a dev pulling an alpha build via terminal.
// The sequence: pull → error → force pull → confirm → success
// → terminal closes → desktop → click folder → tear → matrix → black

"use strict";

const body          = document.getElementById("terminal-body");
const input         = document.getElementById("terminal-input");
const terminalPhase = document.getElementById("terminal-phase");
const desktopPhase  = document.getElementById("desktop-phase");
const folder        = document.getElementById("downloaded-folder");

const sleep = ms => new Promise(r => setTimeout(r, ms));

// boot | await-pull | downloading | await-force | await-confirm | downloading-forced | desktop | end
let state = "boot";

// =====================================
// ROBUST FULL-VIEWPORT MATRIX RAIN
// =====================================
// Why the old version left a gap in fullscreen:
//   - The canvas was sized once (or on a debounced resize event), but the
//     macOS fullscreen animation changes the viewport AFTER the resize event
//     fires, so the buffer was measured at an intermediate size.
//   - The backing store ignored devicePixelRatio (blurry on Retina) and the
//     last row of glyphs was only drawn when a drop happened to pass it.
//
// This version:
//   - Re-measures the real viewport EVERY animation frame (cheap) and
//     resizes only when width / height / devicePixelRatio actually changed,
//     so it converges on the final size no matter when the browser settles.
//   - Takes the max of every viewport source (innerHeight, clientHeight,
//     visualViewport) and, near fullscreen, screen.height; a canvas that is
//     a few px too big is clipped (overflow:hidden), one that is too small
//     shows a gap.
//   - Scales the backing store by devicePixelRatio and draws in CSS pixels.
//   - Resets drops only once they are fully below the bottom edge, and uses
//     a "top" text baseline, so the bottom row is always painted.

function getViewportSize() {
    const de = document.documentElement;
    const vv = window.visualViewport;
    let w = Math.max(window.innerWidth || 0, de.clientWidth || 0, vv ? vv.width : 0);
    let h = Math.max(window.innerHeight || 0, de.clientHeight || 0, vv ? vv.height : 0);

    // In (near-)fullscreen, innerHeight can lag behind the real screen, or
    // exclude the notch / safe area. Overshooting is harmless, undershooting
    // is the visible gap.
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

function createMatrixRain(canvas, options = {}) {
    const fontSize = options.fontSize || 16;
    const fps      = options.fps      || 30;
    const color    = options.color    || "#5ac47a";
    const fade     = options.fade !== undefined ? options.fade : 0.08;
    const chars    = options.chars    || "01";
    const interval = 1000 / fps;

    const ctx = canvas.getContext("2d");

    let cssW = 0, cssH = 0, dpr = 0;
    let drops = [];
    let rafId = 0;
    let running = false;
    let lastTime = 0;

    function randomStart() {
        // Start above the screen at random heights so the rain is staggered.
        return -Math.random() * (cssH / fontSize);
    }

    // Returns true if the canvas was resized.
    function sync() {
        const size = getViewportSize();
        const ratio = getDpr();
        if (size.w === cssW && size.h === cssH && ratio === dpr) return false;

        cssW = size.w;
        cssH = size.h;
        dpr  = ratio;

        // CSS box: explicit pixels, pinned to the top-left corner.
        canvas.style.position = "fixed";
        canvas.style.top = "0";
        canvas.style.left = "0";
        canvas.style.width  = cssW + "px";
        canvas.style.height = cssH + "px";

        // Backing store: device pixels. (Resizing clears it and resets ctx state.)
        canvas.width  = Math.ceil(cssW * dpr);
        canvas.height = Math.ceil(cssH * dpr);

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = "#000";
        ctx.fillRect(0, 0, cssW, cssH);
        ctx.font = fontSize + "px monospace";
        ctx.textBaseline = "top";

        const columns = Math.ceil(cssW / fontSize);
        if (columns > drops.length) {
            for (let i = drops.length; i < columns; i++) drops[i] = randomStart();
        } else {
            drops.length = columns;
        }
        return true;
    }

    function draw() {
        ctx.fillStyle = "rgba(0, 0, 0, " + fade + ")";
        ctx.fillRect(0, 0, cssW, cssH);

        ctx.fillStyle = color;
        for (let i = 0; i < drops.length; i++) {
            const y = drops[i] * fontSize;
            if (y > -fontSize) {
                const ch = chars[Math.floor(Math.random() * chars.length)];
                ctx.fillText(ch, i * fontSize, y);
            }
            // Only recycle once the glyph is completely off the bottom edge.
            if (y > cssH && Math.random() > 0.975) {
                drops[i] = 0;
            }
            drops[i]++;
        }
    }

    function frame(t) {
        if (!running) return;
        rafId = requestAnimationFrame(frame);
        sync();                            // follow fullscreen / DPR changes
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
        ["You are a QA tester on the AXIOM project.", "dim"],
        ["The devs pushed a new alpha build this morning.", "dim"],
        ["You need to pull it to begin your testing session.", "dim"],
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
        ["Locate start.exe and run it to launch the QA build.", "dim"],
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
            ["  quit                  close terminal", "dim"],
            ["", ""],
        ], 20);
        unlockInput();
        return;
    }

    // Universal: exit (only works when done, otherwise nag)
    if (clean === "quit") {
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

    let finaleTriggered = false;

    startFile.addEventListener("click", async () => {
        if (finaleTriggered) return;
        finaleTriggered = true;

        explorer.classList.add("hidden");
        startFile.style.pointerEvents = "none";

        await tearAndMatrix();
    });
}

// =====================================
// THE TEAR & MATRIX ENDING
// =====================================

async function tearAndMatrix() {
    // 1. Reveal the matrix behind the desktop.
    //    The rain engine sizes the canvas itself (no measuring a hidden element).
    const matrixCanvas = document.getElementById("matrix-canvas");
    matrixCanvas.classList.remove("hidden");

    const rain = createMatrixRain(matrixCanvas, {
        fontSize: 16,
        fps: 30,
        color: "#5ac47a",
        fade: 0.08,
        chars: "01"
    });
    rain.start();

    // 2. Give the matrix a moment to start falling before the tear
    await sleep(800);

    // 3. Tear the desktop apart
    document.body.classList.add("tearing");

    // Wait for the CSS tear animation to finish (2s)
    await sleep(2000);

    // 4. Zoom into the matrix
    matrixCanvas.classList.add("zooming-matrix");
    await sleep(2500);

    // 5. Fade to black (the game starts here)
    document.body.classList.add("blackout");
    await sleep(1500);

    state = "end";
    rain.stop();
    console.log("[AXIOM] Opening complete. Loading game...");

    // Mark the intro as watched so it never plays again
    try {
        localStorage.setItem("axiom_intro_watched", "true");
    } catch (e) { /* storage unavailable: intro will simply replay next time */ }

    // Redirect to the actual game
    window.location.href = "axiom-game.html";
}

// ── Start ──────────────────────────

boot();