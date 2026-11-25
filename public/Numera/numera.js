// =====================================
// NUMERA — CLIENT (SERVER-AUTHORITATIVE)
// =====================================
//
// This file contains NO game rules. The server owns the deck, both hands,
// health, defence, status effects, damage and turn order. This client:
//
//   1. Sends intents:   socket.emit("action", { type: "play-op" | "play-fn" | "discard", ... })
//   2. Renders what the server says: every "game-update" is { seq, events, state }
//        events = ordered things that just happened  → drive the animations
//        state  = full authoritative snapshot        → drives what is on screen
//
// Each update is played in order from a queue:
//   (a) its events are animated one by one, using only the data in the event
//   (b) then the DOM is reconciled with `state`, so the screen can never drift
//
// The opponent's hand is never sent, so none is drawn.
//
// ── Refresh recovery ────────────────────────────────────────────────
//   The room code, mode and AI options live in sessionStorage. On load (and
//   on every socket "connect") the client sends "reconnect-room". The server
//   answers with "room-joined" {resumed: true, …} followed by a full
//   "game-update" snapshot with no events. reconcile() rebuilds the board
//   if needed and paints everything from that snapshot, silently (no sounds
//   or break animations for things that already happened).
//   If the room is gone ("reconnect-failed", or no answer in 8 s) the
//   client goes back to the menu instead of sitting on an empty board.
//
// ── Forfeits ────────────────────────────────────────────────────────
//   If the opponent leaves a LIVE match (quit, or a dropped connection that
//   did not come back in time) the server ends it with this player as the
//   winner. The survivor receives, in order:
//     1. a normal "game-update" (phase "over", winner "you", events
//        "forfeit" + "match-end"), which shows the usual VICTORY screen
//     2. "opponent-forfeit" { reason }, which adds the banner text, hides
//        PLAY AGAIN and brings the end screen up at once (there is no last
//        hit to watch, so no 900 ms wait).
//     3. ranked rooms only: "ranked-result", once the server has saved the
//        match. The server keeps this player seated until it has been sent,
//        then closes the ROOM. It does not close the SOCKET, and neither
//        does this file: the connection just stays open, idle, on the
//        victory screen until the player leaves. No timers are involved.
//   The survivor never gets "opponent-quit" for a forfeit.
//
// ── Contract with numera-multiplayer.js (lobby only) ────────────────
//   Provided here:  socket, connectSocket(), gameMode, aiScreen,
//                   hideAllNumeraScreens(), showNumeraModeSelect(),
//                   leaveServerRoom(), showToast(text, isSuccess = true)
//   Matchmaking:    setQueueActive(bool) / isQueueActive() — while a search is
//                   running, leaveServerRoom() will not emit "leave-room" (the
//                   server treats that as a silent queue cancel).
//                   setQueuedMatchKind(kind) — "quick" | "ranked" picks the
//                   battle-screen label for matches that came from the queue.
//   Optional hook:  resetLobbyUI()  — called when the friends screen opens
//                                     or the player returns to the menu
//   Lobby events (room-created, room-joined, peer-joined, error-message)
//   are handled by numera-multiplayer.js. This file also listens to
//   room-created / room-joined, only to know which mode the session is.
//   When the match starts, the first "game-update" switches to the
//   battle screen automatically — the lobby never has to do it.
//   Anything that starts a match or a search must go through connectSocket(),
//   which reopens the socket (same object, same listeners) if it has dropped.
// =====================================

"use strict";


// =====================================
// SCREEN ELEMENTS
// =====================================

const modeScreen = document.getElementById("numera-mode-screen");
const aiScreen = document.getElementById("numera-ai-screen");
const friendsScreen = document.getElementById("numera-friends-screen");
const aiSelectScreen = document.getElementById("numera-ai-select-screen");

const battleArena = document.querySelector(".battle-arena");
const matchPlaceholder = document.querySelector(".match-placeholder");


// =====================================
// BUTTONS
// =====================================

const modeBackButton = document.getElementById("mode-back-button");
const playAIButton = document.getElementById("play-ai-button");
const playFriendsButton = document.getElementById("play-friends-button");
const aiBackButton = document.getElementById("ai-back-button");
const friendsBackButton = document.getElementById("friends-back-button");
const friendsReturnButton = document.getElementById("friends-return-button");

const aiSelectBackButton = document.getElementById("ai-select-back-button");
const difficultySelector = document.getElementById("difficulty-selector");
const aiCardGrid = document.getElementById("ai-card-grid");
const aiRandomButton = document.getElementById("ai-random-button");


// =====================================
// DIALOGS
// =====================================

const quitConfirmationModal = document.getElementById("quit-confirmation-modal");
const confirmQuitButton = document.getElementById("confirm-quit-button");
const cancelQuitButton = document.getElementById("cancel-quit-button");

const matchRulesButton = document.getElementById("match-rules-button");
const rulesModal = document.getElementById("rules-modal");
const closeRulesButton = document.getElementById("close-rules-modal");

const numeraDisconnectOverlay = document.getElementById("mp-disconnect-overlay");
const numeraDisconnectBack = document.getElementById("mp-disconnect-back");


// =====================================
// END SCREEN ELEMENTS
// =====================================

const endScreenModal = document.getElementById("end-screen-modal");
const endScreenBox = document.getElementById("end-screen-box");
const endScreenIcon = document.getElementById("end-screen-icon");
const endScreenEyebrow = document.getElementById("end-screen-eyebrow");
const endScreenTitle = document.getElementById("end-screen-title");

const endPlayerHp = document.getElementById("end-player-hp");
const endAiHp = document.getElementById("end-ai-hp");
const endPlayerHpFill = document.getElementById("end-player-hp-fill");
const endAiHpFill = document.getElementById("end-ai-hp-fill");

const endStatDamageDealt = document.getElementById("end-stat-damage-dealt");
const endStatDamageTaken = document.getElementById("end-stat-damage-taken");
const endStatHealing = document.getElementById("end-stat-healing");
const endStatCards = document.getElementById("end-stat-cards");
const endStatDiscards = document.getElementById("end-stat-discards");
const endStatDuration = document.getElementById("end-stat-duration");

const endScreenRematchButton = document.getElementById("end-screen-rematch");
const endEloBox   = document.getElementById("end-elo");
const endEloOld   = document.getElementById("end-elo-old");
const endEloNew   = document.getElementById("end-elo-new");
const endEloDelta = document.getElementById("end-elo-delta");
const endScreenMenuButton = document.getElementById("end-screen-menu");
const endScreenRandomAiButton = document.getElementById("end-screen-random-ai");


// =====================================
// SMALL HELPERS
// =====================================

// Set to true to see the update pipeline in the console.
const NUMERA_DEBUG = false;

function numeraLog(...args) {
    if (NUMERA_DEBUG) console.log("[numera]", ...args);
}

function numeraReducedMotion() {
    return (
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
}

// Adds a listener only if the element exists, so one missing element
// in the HTML cannot stop the whole script from loading.
function numeraOn(element, eventName, handler) {
    if (element) element.addEventListener(eventName, handler);
}

// Card text comes from the network, so it is escaped before innerHTML.
function numeraEscape(value) {
    return String(value).replace(/[&<>"']/g, character => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    }[character]));
}

function byId(id) {
    return document.getElementById(id);
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));


// =====================================
// CLIENT STATE
// =====================================
//
// Only UI bookkeeping lives here: which screen we are on, what the player
// has selected, and the queue of updates waiting to be shown. Nothing here
// describes the game itself — that is always read from `renderedState`,
// the last snapshot the server sent.

let socket = null;

let gameMode = "ai";            // "ai" | "online" — only picks screen labels

// Matchmaking bookkeeping (set by numera-multiplayer.js).
//   queueActive      — a Quick Play / Ranked search is running right now
//   queuedMatchKind  — "quick" | "ranked" | "rematch" for a match that came
//                      from the queue; null for friend rooms and AI matches.
//                      "rematch" = the unrated replay of a ranked match.
let queueActive = false;
let queuedMatchKind = null;
const QUEUED_KINDS = ["quick", "ranked", "rematch"];
let sessionActive = false;      // false once the player leaves to the menu

// The AI opponent for the next / current solo match. Set from the AI select
// screen, then overwritten by the server's "room-created" reply (which may
// normalise the values). The server remembers them for PLAY AGAIN.
let currentAIPersonality = "aggressor";
let currentAIDifficulty = 2;    // 1 = easy · 2 = normal · 3 = hard

let renderedState = null;       // last server snapshot applied to the screen
let lastSeq = 0;                // newest update accepted from the server

const updateQueue = [];
let draining = false;

let animationEpoch = 0;         // bumped to cancel everything in flight
const NUMERA_CANCELLED = Symbol("numera-cancelled");
const activeFlyers = new Set(); // temporary elements, removed on cancel

let awaitingServer = false;     // an action was sent and is not answered yet
let awaitingTimer = null;
const ACTION_TIMEOUT_MS = 4000;

let selectedOperatorIndex = -1; // UI selection: operator waiting for a numeral
let activeHandCardIndex = -1;   // UI hover

let endScreenVisible = false;
let endScreenTimer = null;
let rematchOffered = false;         // the opponent asked for a rematch
let rematchRequestedByMe = false;   // we asked (online only)
let pendingRankedResult = null;     // last valid ranked-result for this match
let shownRankedKey = "";            // stops a reconnect re-send replaying the animation

// Forfeit: set when the opponent left a live match and we won by default.
//   forfeitInfo — null, or { reason: "quit" | "timeout" | "disconnect" }
// There are no timers around it: the server holds the room open until the
// match is saved (so "ranked-result" can still arrive) and we never close the
// socket ourselves. Only leaving the match (hideEndScreen / endLocalSession)
// clears it.
let forfeitInfo = null;

// Quick emotes: true while your own bubble is on screen (see EMOTES below).
let isEmoteCooldown = false;
let emoteCooldownTimer = null;
let emoteMenuOpen = false;
let emoteMenuCloseTimer = null;

// Refresh recovery.
//   resumePending   — we reloaded and are waiting for the server to hand the
//                     match back (cleared by the first snapshot / a failure)
//   restoreSilently — the next snapshot is a RESTORE: paint it without
//                     sounds or break animations for things already done
let resumePending = false;
let resumeTimer = null;
const RESUME_TIMEOUT_MS = 8000;
let restoreSilently = false;

let bgmRetryArmed = false;

// If this many updates are waiting, animations are skipped to catch up.
const MAX_ANIMATED_BACKLOG = 2;

const HAND_SIZE = 6;


// =====================================
// CANCELLATION AND TIMING
// =====================================

function checkEpoch(ctx) {
    if (ctx && ctx.epoch !== animationEpoch) throw NUMERA_CANCELLED;
}

// Sleeps, then throws NUMERA_CANCELLED if the session changed meanwhile.
async function wait(ms, ctx) {
    checkEpoch(ctx);
    if (ms > 0) await sleep(ms);
    checkEpoch(ctx);
}

// Waits two animation frames. A hidden tab never fires rAF, so a timer
// races it — otherwise the queue would hang until the tab came back.
async function nextFrame(ctx) {
    await Promise.race([
        new Promise(resolve => {
            requestAnimationFrame(() => requestAnimationFrame(resolve));
        }),
        sleep(150)
    ]);
    checkEpoch(ctx);
}

function trackFlyer(element) {
    activeFlyers.add(element);
    return element;
}

function releaseFlyer(element) {
    element.remove();
    activeFlyers.delete(element);
}

function clearFlyers() {
    activeFlyers.forEach(element => element.remove());
    activeFlyers.clear();
}

// Stops every running animation and forgets queued updates.
function cancelAnimations() {
    animationEpoch++;
    updateQueue.length = 0;
    clearFlyers();

    clearTimeout(endScreenTimer);
    endScreenTimer = null;

    clearTimeout(awaitingTimer);
    awaitingTimer = null;
    awaitingServer = false;
}


// =====================================
// TOAST
// =====================================

// Same structure and look as the Arcade Hub's toasts: a fixed
// #toast-container (bottom-right) holding .hub-toast elements that slide in
// when ".show" is added. The CSS lives in numera.css. Text is only ever set
// with textContent.

const TOAST_VISIBLE_MS = 3000;
const TOAST_EXIT_MS = 300;
const TOAST_MAX_STACK = 4;

function getToastContainer() {
    let container = byId("toast-container");

    if (!container) {
        container = document.createElement("div");
        container.id = "toast-container";
        container.setAttribute("role", "status");
        container.setAttribute("aria-live", "polite");
        document.body.appendChild(container);
    }

    return container;
}

function dismissToast(toast) {
    if (!toast || toast.dataset.leaving === "1") return;

    toast.dataset.leaving = "1";
    clearTimeout(toast._hideTimer);
    toast.classList.remove("show");
    setTimeout(() => toast.remove(), TOAST_EXIT_MS);
}

// isSuccess defaults to true, so older call sites keep working unchanged.
// Pass false for errors and warnings (red edge instead of green).
function showToast(message, isSuccess = true) {
    const text = message === undefined || message === null ? "" : String(message);
    if (!text) return;

    const container = getToastContainer();
    const kind = isSuccess === false ? "error" : "success";

    // The same message again replaces the one still on screen.
    for (const existing of Array.from(container.children)) {
        if (existing.textContent === text) existing.remove();
    }

    // Keep the stack short: the oldest toast makes room.
    while (container.children.length >= TOAST_MAX_STACK) {
        container.firstElementChild.remove();
    }

    const toast = document.createElement("div");
    toast.className = `hub-toast ${kind}`;
    toast.textContent = text;
    container.appendChild(toast);

    // Two frames, so the browser paints the off-screen start before ".show".
    requestAnimationFrame(() => {
        requestAnimationFrame(() => toast.classList.add("show"));
    });

    toast._hideTimer = setTimeout(() => dismissToast(toast), TOAST_VISIBLE_MS);
}


// =====================================
// MATCHMAKING STATE (used by numera-multiplayer.js)
// =====================================

function isQueueActive() {
    return queueActive;
}

// While true: the mode screen is inert (body.numera-queued) and
// leaveServerRoom() will not emit "leave-room", which the server would
// treat as a silent queue cancel.
function setQueueActive(active) {
    queueActive = Boolean(active);
    document.body.classList.toggle("numera-queued", queueActive);
}

function isQueueOverlayOpen() {
    const overlay = byId("numera-queue-overlay");
    return Boolean(overlay) && !overlay.classList.contains("hidden");
}

function clearQueuedMatchKind() {
    queuedMatchKind = null;
    sessionStorage.removeItem("numera_queue_kind");
}

function setQueuedMatchKind(kind) {
    if (!QUEUED_KINDS.includes(kind)) {
        clearQueuedMatchKind();
        return;
    }

    queuedMatchKind = kind;
    sessionStorage.setItem("numera_queue_kind", kind);

    // The battle screen may already be up (room-joined arrives first).
    if (aiScreen && !aiScreen.classList.contains("hidden")) applyModeLabels(gameMode);
}

// Works out the label kind for a room-joined payload.
function syncQueuedKindFromRoom(mode, resumed) {
    if (mode === "ranked") {
        setQueuedMatchKind("ranked");
        return;
    }

    if (mode === "pvp" && resumed) {
        const stored = sessionStorage.getItem("numera_queue_kind");
        if (stored === "ranked") queuedMatchKind = "rematch";   // a ranked pairing replays unrated
        else if (QUEUED_KINDS.includes(stored)) queuedMatchKind = stored;
        else queuedMatchKind = null;
        return;
    }

    // Friend rooms, AI rooms and fresh (non-resumed) pvp rooms. A queued
    // match sets its kind from "match:found", which arrives right after.
    clearQueuedMatchKind();
}


// =====================================
// CARD HTML
// =====================================

function createCardBack() {
    return `
        <div class="card-face card-face-back">
            <span class="card-back-mark">∑</span>
        </div>
    `;
}

const CARD_TYPE_CLASSES = ["numeral", "operator", "function"];

function createCardFront(card) {
    const typeKey = String(card.type).toLowerCase();
    const typeClass = CARD_TYPE_CLASSES.includes(typeKey) ? typeKey : "unknown";

    return `
        <div class="card-face card-face-front ${typeClass}-card">
            <span class="card-type-label">${numeraEscape(card.type)}</span>
            <span class="card-main-symbol">${numeraEscape(card.symbol)}</span>
            <span class="card-name-label">${numeraEscape(card.name)}</span>
        </div>
    `;
}


// =====================================
// RENDERING — HEALTH, ROUND, TURN
// =====================================

function setHealth(textId, barId, health, maxHealth) {
    const text = byId(textId);
    const bar = byId(barId);

    if (text) text.textContent = `${health} / ${maxHealth}`;
    if (bar) bar.style.width = `${(health / maxHealth) * 100}%`;
}

function renderHealth(state) {
    setHealth("player-health-text", "player-health-bar", state.you.health, state.maxHealth);
    setHealth("ai-health-text", "ai-health-bar", state.opponent.health, state.maxHealth);
}

function renderRound(roundNumber) {
    const display = byId("round-number");
    if (display) display.textContent = String(roundNumber).padStart(2, "0");
}

function renderTurn(state) {
    const yourTurn = state.phase === "action" && state.currentTurn === "you";
    const theirTurn = state.phase === "action" && state.currentTurn === "opponent";

    const you = document.querySelector(".human-player");
    const them = document.querySelector(".opponent-player");

    if (you) you.classList.toggle("is-current-turn", yourTurn);
    if (them) them.classList.toggle("is-current-turn", theirTurn);
}


// =====================================
// RENDERING — DEFENCE SHIELDS
// =====================================

const DEFENCE_SHIELD_SVG = `
    <svg viewBox="0 0 24 24" fill="none"
         stroke="currentColor" stroke-width="2"
         stroke-linecap="round" stroke-linejoin="round">
        <path d="M12 2L4 5v6c0 5 3.5 9 8 11 4.5-2 8-6 8-11V5l-8-3z"/>
    </svg>
`;

// One shield stands for this much defence. Display granularity only.
const SHIELD_DEFENCE_STEP = 0.1;
const DEFAULT_SHIELD_COUNT = 3;

function createDefenceShieldContainers() {
    const playerHealthDetails = document.querySelector(".human-player .health-details");
    const opponentHealthDetails = document.querySelector(".opponent-player .health-details");

    if (playerHealthDetails && !byId("player-defence-shields")) {
        const container = document.createElement("div");
        container.id = "player-defence-shields";
        container.className = "defence-shields";
        playerHealthDetails.appendChild(container);
    }

    if (opponentHealthDetails && !byId("ai-defence-shields")) {
        const container = document.createElement("div");
        container.id = "ai-defence-shields";
        container.className = "defence-shields";
        opponentHealthDetails.appendChild(container);
    }
}

// `silent` = paint the final state directly, with no sound and no break
// animation. Used when RESTORING a snapshot (refresh / reconnect), where the
// shields broke a long time ago and must not "break" again on screen.
function renderDefenceShields(state, silent) {
    const total = state.maxDiscards || DEFAULT_SHIELD_COUNT;

    renderDefenceShieldContainer("player-defence-shields", state.you.defence, total, silent);
    renderDefenceShieldContainer("ai-defence-shields", state.opponent.defence, total, silent);
}

function setShieldState(shield, stateName) {
    shield.classList.remove("active", "breaking", "broken");
    shield.classList.add(stateName);
    shield.dataset.state = stateName;
}

function renderDefenceShieldContainer(containerId, defence, totalShields, silent) {
    const container = byId(containerId);
    if (!container) return;

    const activeShields = Math.max(
        0,
        Math.min(totalShields, Math.round(defence / SHIELD_DEFENCE_STEP))
    );

    // A container that was just (re)filled has no history to animate from.
    const justBuilt = container.children.length === 0;

    if (justBuilt) {
        for (let i = 0; i < totalShields; i++) {
            const shield = document.createElement("div");
            shield.className = "defence-shield";
            shield.dataset.state = "active";
            shield.innerHTML = DEFENCE_SHIELD_SVG;
            container.appendChild(shield);
        }
    }

    const instant = Boolean(silent) || justBuilt;
    const shields = container.querySelectorAll(".defence-shield");

    shields.forEach((shield, i) => {
        const shouldBeActive = i >= (totalShields - activeShields);
        const current = shield.dataset.state || "active";

        if (instant) {
            setShieldState(shield, shouldBeActive ? "active" : "broken");
            return;
        }

        if (shouldBeActive) {
            shield.classList.remove("breaking", "broken");
            shield.classList.add("active");
            shield.dataset.state = "active";
            return;
        }

        if (current === "active") {
            // 1. Play the sound immediately
            playSFX("shield-break.mp3");

            // 2. Mark as breaking immediately so it doesn't trigger twice
            shield.dataset.state = "breaking";

            // 3. Delay the actual visual shake/shatter by 200ms
            setTimeout(() => {
                // The shield may have been restored in the meantime.
                if (shield.dataset.state !== "breaking") return;

                shield.classList.remove("active");
                shield.classList.add("breaking");
            }, 200);

            let finished = false;
            const finishBreak = () => {
                if (finished) return;
                if (shield.dataset.state !== "breaking") return;
                finished = true;

                shield.classList.remove("breaking");
                shield.classList.add("broken");
                shield.dataset.state = "broken";
            };

            shield.addEventListener("animationend", event => {
                if (event.animationName === "shield-break") finishBreak();
            });

            // Fallback timer (200ms delay + 900ms animation = 1100ms)
            setTimeout(finishBreak, 1100);
        } else if (current === "broken") {
            shield.classList.add("broken");
            shield.classList.remove("active", "breaking");
        }
    });
}


// =====================================
// RENDERING — STATUS PILLS
// =====================================

function createStatusContainers() {
    const playerName = document.querySelector(".human-player .player-details > div:last-child");
    const opponentName = document.querySelector(".opponent-player .player-details > div:last-child");

    if (playerName) {
        playerName.classList.add("player-name-group");

        if (!byId("player-status-effects")) {
            const status = document.createElement("div");
            status.id = "player-status-effects";
            status.className = "numera-status-effects";
            playerName.appendChild(status);
        }
    }

    if (opponentName) {
        opponentName.classList.add("player-name-group");

        if (!byId("ai-status-effects")) {
            const status = document.createElement("div");
            status.id = "ai-status-effects";
            status.className = "numera-status-effects";
            opponentName.appendChild(status);
        }
    }
}

// Turns the server's status flags into pills. `self` is the side shown,
// `other` is the opposing side (a Derivative that hurts you was cast by them).
function buildStatusChips(self, other) {
    const chips = [];

    if (self.attackBoostRounds > 0) {
        chips.push({ kind: "buff", text: `Double Damage ×${self.attackBoostRounds}`, desc: "Your outgoing damage is doubled. The number shows how many turns remain." });
    }
    if (self.damageReductionRounds > 0) {
        chips.push({ kind: "debuff", text: `Half Damage ×${self.damageReductionRounds}`, desc: "Your outgoing damage is halved. The number shows how many turns remain." });
    }
    if (self.moduloActive || self.moduloNextTurn) {
        chips.push({ kind: "lifesteal", text: "Lifesteal", desc: "Your next damaging hit will heal you for 25% of the damage dealt." });
    }
    if (self.infinityPending || self.infinityActive) {
        chips.push({ kind: "buff", text: "Infinity", desc: "Incoming damage is completely blocked for the opponent's next turn." });
    }
    if (other.derivativePending || other.derivativeActive) {
        chips.push({ kind: "debuff", text: "Derivative", desc: "Your numerals will be treated as 0 on your next turn." });
    }
    if (self.extraMoveNextTurn) {
        chips.push({ kind: "buff", text: "Double Turn", desc: "You will get two moves on your next turn." });
    }

    return chips;
}

function renderStatusChips(containerId, chips) {
    const container = byId(containerId);
    if (!container) return;

    container.replaceChildren(
        ...chips.map(chip => {
            const element = document.createElement("span");
            element.className = `numera-status ${chip.kind}`;
            element.textContent = chip.text;
            // Attach the tooltip
            if (chip.desc) {
                element.setAttribute("data-tooltip", chip.desc);
            }
            return element;
        })
    );
}

function renderStatuses(state) {
    renderStatusChips(
        "player-status-effects",
        buildStatusChips(state.you.status, state.opponent.status)
    );
    renderStatusChips(
        "ai-status-effects",
        buildStatusChips(state.opponent.status, state.you.status)
    );

    // Gold pulse while a side's Infinity is live.
    const playerShields = byId("player-defence-shields");
    const opponentShields = byId("ai-defence-shields");

    if (playerShields) {
        playerShields.classList.toggle("infinity-active", Boolean(state.you.status.infinityActive));
    }
    if (opponentShields) {
        opponentShields.classList.toggle("infinity-active", Boolean(state.opponent.status.infinityActive));
    }
}


// =====================================
// RENDERING — DISCARD PILE
// =====================================

function layoutDiscardLayers(pile) {
    const layers = pile.querySelectorAll(".discard-stack-layer");

    layers.forEach((layer, i) => {
        const offset = (layers.length - 1 - i) * 4;
        layer.style.transform = `translate(${offset}px, ${offset}px)`;
        layer.style.zIndex = i;
    });

    pile.classList.toggle("empty", layers.length === 0);
}

// Rebuilds the stack only when the number of layers is wrong.
function renderDiscardPile(discardsRemaining) {
    const pile = byId("discard-pile");
    if (!pile) return;

    const current = pile.querySelectorAll(".discard-stack-layer").length;

    if (current !== discardsRemaining) {
        pile.innerHTML = "";

        for (let i = 0; i < discardsRemaining; i++) {
            const layer = document.createElement("div");
            layer.className = "discard-stack-layer";
            layer.innerHTML = `<span class="discard-card-mark">∑</span>`;
            pile.appendChild(layer);
        }
    }

    layoutDiscardLayers(pile);
}

async function consumeOneDiscardCard(ctx) {
    const pile = byId("discard-pile");
    if (!pile) return;

    const layers = pile.querySelectorAll(".discard-stack-layer");
    if (layers.length === 0) return;

    const topLayer = layers[layers.length - 1];
    topLayer.classList.add("consumed");

    await wait(numeraReducedMotion() ? 20 : 400, ctx);

    topLayer.remove();
    layoutDiscardLayers(pile);
}


// =====================================
// RENDERING — HAND
// =====================================

function handSlots() {
    return document.querySelectorAll("#player-hand .hand-card");
}

function handSlot(index) {
    return document.querySelector(`#player-hand .hand-card[data-index="${index}"]`);
}

function myHand() {
    return renderedState ? renderedState.you.hand : [];
}

function isBlockedSquare(card) {
    return Boolean(
        card &&
        renderedState &&
        renderedState.you.inSquareTurn &&
        card.type === "Function" &&
        card.symbol === "x²"
    );
}

// `slotOverride` lets a caller that already holds the slot skip the lookup.
function renderPlayerCard(index, card, slotOverride) {
    const slot = slotOverride || handSlot(index);
    if (!slot) return;

    slot.className = "hand-card dealt";
    slot.dataset.index = index;
    slot.dataset.cardId = card.id;
    slot.tabIndex = 0;
    slot.setAttribute("role", "button");
    slot.style.zIndex = index + 1;

    slot.innerHTML = `
        <div class="card-inner">
            ${createCardBack()}
            ${createCardFront(card)}
        </div>
    `;

    slot.setAttribute("aria-label", `${card.type}: ${card.name}, ${card.symbol}`);
}

function clearPlayerCard(index, slotOverride) {
    const slot = slotOverride || handSlot(index);
    if (!slot) return;

    slot.className = "hand-card empty-card";
    slot.removeAttribute("tabindex");
    slot.removeAttribute("role");
    delete slot.dataset.cardId;
    slot.style.zIndex = index + 1;
    slot.innerHTML = "";
    slot.setAttribute("aria-label", "Empty card slot");
}

function showCardBackInSlot(slot) {
    slot.className = "hand-card";
    delete slot.dataset.cardId;
    slot.removeAttribute("tabindex");
    slot.removeAttribute("role");
    slot.innerHTML = `
        <div class="card-inner">
            ${createCardBack()}
            <div class="card-face card-face-front"></div>
        </div>
    `;
}

// True only if the slot REALLY shows this card: right id, marked as dealt,
// and the front face has actual content. The id alone is not trusted, so a
// slot whose markup was reset (rebuilt board, back-of-card placeholder,
// half-finished animation) is repaired instead of being skipped.
function slotShowsCard(slot, card) {
    return (
        slot.classList.contains("dealt") &&
        slot.dataset.cardId === String(card.id) &&
        Boolean(slot.querySelector(".card-face-front .card-main-symbol"))
    );
}

// Makes every slot show exactly what the server says is in the hand.
// Slots that already match are left alone, so nothing flickers.
// Walks the REAL slots (not the hand array), so a short or sparse hand can
// never leave a stale card behind.
function renderHand(state) {
    const hand = Array.isArray(state.you.hand) ? state.you.hand : [];

    handSlots().forEach((slot, index) => {
        const card = hand[index] || null;

        if (card) {
            if (!slotShowsCard(slot, card)) {
                renderPlayerCard(index, card, slot);

                // Same order as a live deal: the card is in the DOM face-down,
                // the browser has laid it out, THEN it is flipped.
                void slot.offsetWidth;
            }

            if (!slot.classList.contains("flipped")) {
                slot.classList.add("flipped");
            }
        } else if (!slot.classList.contains("empty-card")) {
            clearPlayerCard(index, slot);
        }
    });
}

function applySquareBlock() {
    handSlots().forEach((slot, i) => {
        slot.classList.toggle("square-blocked", isBlockedSquare(myHand()[i]));
    });
}


// =====================================
// RENDERING — PLAYED CARDS
// =====================================

function pilePrefix(seat) {
    return seat === "you" ? "player" : "ai";
}

function createPlayedCardElement(card, size) {
    const element = document.createElement("div");

    element.className = "played-card flipped";
    element.dataset.cardId = card.id;

    if (size) {
        element.style.width = `${size.width}px`;
        element.style.height = `${size.height}px`;
        element.style.flexBasis = `${size.height}px`;
    }

    element.innerHTML = `
        <div class="card-inner">
            ${createCardBack()}
            ${createCardFront(card)}
        </div>
    `;

    return element;
}

function renderPlayedPiles(state) {
    for (const seat of ["you", "opponent"]) {
        for (const pile of [1, 2]) {
            const container = byId(`${pilePrefix(seat)}-played-pile-${pile}`);
            if (!container) continue;

            const cards = (state.playedCards && state.playedCards[seat] && state.playedCards[seat][pile]) || [];

            const haveIds = Array.from(container.querySelectorAll(".played-card"))
                .map(element => element.dataset.cardId)
                .join(",");
            const wantIds = cards.map(card => String(card.id)).join(",");

            if (haveIds === wantIds) continue;

            container.replaceChildren(
                ...cards.map(card => {
                    const element = createPlayedCardElement(card);
                    element.classList.add("visible");
                    return element;
                })
            );
        }
    }
}


// =====================================
// RENDERING — EVERYTHING
// =====================================

// True while the battle board in the DOM is complete. If anything replaced
// or emptied it (a screen reset by another script, a resume that raced the
// first snapshot) reconcile() rebuilds it instead of painting into nothing.
function boardIsIntact() {
    const hand = byId("player-hand");

    return Boolean(
        hand &&
        hand.querySelectorAll(".hand-card").length === HAND_SIZE &&
        byId("arena-card-row") &&
        byId("card-deck-source") &&
        byId("discard-pile") &&
        byId("player-played-pile-1") &&
        byId("player-played-pile-2") &&
        byId("ai-played-pile-1") &&
        byId("ai-played-pile-2")
    );
}

// Everything except the hand and the played piles.
function renderMeta(state, silent) {
    // Both are idempotent; calling them here means a restored board always
    // has somewhere to put its pills and shields.
    createStatusContainers();
    createDefenceShieldContainers();

    renderHealth(state);
    renderDefenceShields(state, silent);
    renderStatuses(state);
    renderRound(state.roundNumber);
    renderTurn(state);
    renderDiscardPile(state.you.discardsRemaining);
}

// Makes the screen match the snapshot. Called after each update's animations.
function reconcile(state) {
    renderedState = state;

    // A restore paints silently; a live update animates as usual.
    const silent = restoreSilently;
    restoreSilently = false;

    if (!boardIsIntact()) {
        buildCardDealInterface();
    }

    renderMeta(state, silent);
    renderHand(state);
    renderPlayedPiles(state);
    applySquareBlock();

    if (state.phase === "over") {
        scheduleEndScreen();
    } else if (endScreenVisible && !forfeitInfo) {
        // The snapshot says the match is running again (a rematch whose
        // "match-start" this client never saw): the old end screen is stale.
        // Never after a forfeit: that room is finished and cannot restart, so
        // such a snapshot is stale and must not wipe the victory screen.
        hideEndScreen();
    }
}


// =====================================
// QUICK EMOTES
// =====================================
//
// Click the deck to fan out 8 mini-cards. Picking one shows a bubble over
// your avatar and tells the server, which relays it to the other player.
// While your bubble is up (EMOTE_DURATION_MS) the deck is on cooldown.

const EMOTES = [
    { pun: "Q.E.D.", translation: "GG", anim: "emote-glow" },
    { pun: "Prime!", translation: "Nice!", anim: "emote-sparkle" },
    { pun: "÷0", translation: "Oops", anim: "emote-glitch" },
    { pun: "lim→∞", translation: "Thinking", anim: "emote-pulse" },
    { pun: "φ", translation: "Well Played", anim: "emote-golden" },
    { pun: "+ 1", translation: "Thanks", anim: "emote-bump" },
    { pun: "NaN", translation: "Aw Hell Nah", anim: "emote-shake" },
    { pun: "√ Luck", translation: "Good Luck", anim: "emote-float" }
];

const EMOTE_DURATION_MS = 2500;

// Longer than the CSS retract (0.3 s + 0.21 s stagger).
const EMOTE_RETRACT_MS = 600;

function setEmoteMenuOpen(open) {
    const menu = byId("emote-radial-menu");
    if (!menu) return;

    emoteMenuOpen = open;
    menu.classList.toggle("open", open);

    const deck = byId("card-deck-source");
    if (deck) deck.setAttribute("aria-expanded", open ? "true" : "false");

    menu.querySelectorAll(".emote-card").forEach(card => {
        card.tabIndex = open ? 0 : -1;
    });

    // The arena clips its decorations. Let the fan spill out while it is
    // visible, and clip again once it has finished folding away.
    clearTimeout(emoteMenuCloseTimer);

    if (open) {
        playSFX("emote.mp3");
        if (battleArena) battleArena.classList.add("emote-open");
    } else {
        emoteMenuCloseTimer = setTimeout(() => {
            if (battleArena && !emoteMenuOpen) battleArena.classList.remove("emote-open");
        }, EMOTE_RETRACT_MS);
    }
}

function showEmoteBubble(seat, pun, animClass) {
    const avatar = document.querySelector(
        seat === "you"
            ? ".human-player .player-avatar"
            : ".opponent-player .player-avatar"
    );
    if (!avatar) return;

    // One bubble per avatar: a new one replaces the old.
    avatar.querySelectorAll(".emote-bubble").forEach(old => old.remove());

    const bubble = document.createElement("div");
    bubble.className = "emote-bubble";
    if (animClass) bubble.classList.add(animClass);
    bubble.textContent = pun;      // text only: the opponent's string is never HTML

    avatar.appendChild(bubble);
    setTimeout(() => bubble.remove(), EMOTE_DURATION_MS);
}

function sendEmote(emote) {
    if (socket && socket.connected) socket.emit("emote", emote.pun);
    showEmoteBubble("you", emote.pun, emote.anim);

    isEmoteCooldown = true;

    const deck = byId("card-deck-source");
    if (deck) deck.classList.add("emote-cooldown");

    clearTimeout(emoteCooldownTimer);
    emoteCooldownTimer = setTimeout(() => {
        isEmoteCooldown = false;
        const current = document.getElementById("card-deck-source");
        if (current) current.classList.remove("emote-cooldown");
    }, EMOTE_DURATION_MS);
}

// Fills the (freshly built) radial menu and wires up the deck.
function setupEmoteMenu() {
    const deck = byId("card-deck-source");
    const menu = byId("emote-radial-menu");
    if (!deck || !menu) return;

    // Quick Chat is a multiplayer-only feature.
    if (gameMode === "ai") {
        return;
    }

    deck.classList.add("emote-ready");
    emoteMenuOpen = false;
    clearTimeout(emoteMenuCloseTimer);
    if (battleArena) battleArena.classList.remove("emote-open");

    // A cooldown that is still running survives a rebuilt board.
    deck.classList.toggle("emote-cooldown", isEmoteCooldown);

    deck.setAttribute("role", "button");
    deck.setAttribute("tabindex", "0");
    deck.setAttribute("aria-label", "Quick emotes");
    deck.setAttribute("aria-expanded", "false");

    const step = 360 / EMOTES.length;

    menu.replaceChildren(
        ...EMOTES.map((emote, i) => {
            const card = document.createElement("div");
            card.className = "emote-card";
            card.tabIndex = -1;
            card.setAttribute("role", "button");
            card.setAttribute("aria-label", `${emote.pun} — ${emote.translation}`);

            // First card at the top, then clockwise.
            card.style.setProperty("--angle", `${i * step - 90}deg`);

            const top = document.createElement("span");
            top.className = "emote-card-top";
            top.textContent = "EMOTE";

            const pun = document.createElement("span");
            pun.className = "emote-card-pun";
            pun.textContent = emote.pun;

            const trans = document.createElement("span");
            trans.className = "emote-card-trans";
            trans.textContent = emote.translation;

            card.append(top, pun, trans);

            const choose = event => {
                event.stopPropagation();
                if (isEmoteCooldown) return;

                sendEmote(emote);
                setEmoteMenuOpen(false);
            };

            card.addEventListener("click", choose);
            card.addEventListener("keydown", event => {
                if (event.key !== "Enter" && event.key !== " ") return;
                event.preventDefault();
                choose(event);
            });

            return card;
        })
    );

    deck.addEventListener("click", event => {
        event.stopPropagation();
        if (isEmoteCooldown) return;

        setEmoteMenuOpen(!emoteMenuOpen);
    });

    deck.addEventListener("keydown", event => {
        if (event.target !== deck) return;
        if (event.key !== "Enter" && event.key !== " ") return;

        event.preventDefault();
        event.stopPropagation();
        if (isEmoteCooldown) return;

        setEmoteMenuOpen(!emoteMenuOpen);
    });
}

// Clicking anywhere else folds the menu away. (The deck and the cards stop
// their own clicks from reaching this.) Registered once, not per board.
document.addEventListener("click", () => {
    if (emoteMenuOpen) setEmoteMenuOpen(false);
});

document.addEventListener("keydown", event => {
    if (event.key === "Escape" && emoteMenuOpen) setEmoteMenuOpen(false);
});


// =====================================
// BUILD THE BATTLE BOARD
// =====================================

function buildCardDealInterface() {
    if (!battleArena || !matchPlaceholder) {
        console.error("NUMERA: .battle-arena or .match-placeholder is missing from the HTML.");
        return false;
    }

    createStatusContainers();
    createDefenceShieldContainers();

    activeHandCardIndex = -1;
    selectedOperatorIndex = -1;

    const versus = battleArena.querySelector(".arena-versus");
    const status = battleArena.querySelector(".battle-status");

    if (versus) versus.remove();
    if (status) status.remove();

    const existingRow = byId("arena-card-row");
    if (existingRow) existingRow.remove();

    const cardRow = document.createElement("div");
    cardRow.id = "arena-card-row";
    cardRow.className = "arena-card-row";

    cardRow.innerHTML = `
        <div class="played-card-area" id="player-played-cards">
            <div class="played-pile" id="player-played-pile-1"></div>
            <div class="played-pile" id="player-played-pile-2"></div>
        </div>

        <div class="numera-center-deck">
            <div class="numera-deck-stack" id="card-deck-source">
                <div class="numera-deck-layer"></div>
                <div class="numera-deck-layer"></div>
                <div class="numera-deck-top">
                    <span class="deck-sigma">∑</span>
                </div>
                <div class="emote-radial-menu" id="emote-radial-menu"></div>
            </div>
        </div>

        <div class="played-card-area" id="ai-played-cards">
            <div class="played-pile" id="ai-played-pile-1"></div>
            <div class="played-pile" id="ai-played-pile-2"></div>
        </div>
    `;

    battleArena.appendChild(cardRow);

    setupEmoteMenu();

    matchPlaceholder.classList.add("card-deal-placeholder");

    matchPlaceholder.innerHTML = `
        <div class="hand-discard-row">
            <div class="hand-block">
                <p class="hand-label">YOUR HAND</p>
                <div class="player-hand turn-locked" id="player-hand"
                     aria-label="Your six cards"></div>
            </div>

            <div class="discard-block">
                <p class="hand-label">DISCARD</p>
                <div class="discard-pile" id="discard-pile"
                     role="button"
                     tabindex="0"
                     aria-label="Discard hand"></div>
            </div>
        </div>
    `;

    const handElement = byId("player-hand");

    for (let i = 0; i < HAND_SIZE; i++) {
        const slot = document.createElement("div");

        slot.dataset.index = i;
        slot.style.zIndex = i + 1;
        slot.setAttribute("aria-label", `Card ${i + 1}, not yet drawn`);

        showCardBackInSlot(slot);
        slot.dataset.index = i;

        handElement.appendChild(slot);
    }

    matchPlaceholder.onpointermove = handleHandPointerMove;

    // Touch pointers fire pointerleave right after lift-off, which would
    // instantly un-lift the card the player just tapped. Mouse only.
    matchPlaceholder.onpointerleave = event => {
        if (event.pointerType === "touch") return;
        setActiveHandCard(-1);
    };

    // On matchPlaceholder (not handElement) so taps on a lifted card that
    // extends above the hand are still received. `onclick` is assigned, not
    // added, so rebuilding the interface never stacks duplicate listeners.
    matchPlaceholder.onclick = handlePlayerCardClick;

    // Track the input type for every press, and drop the lifted card when a
    // touch lands outside the hand area. Bound once for the whole page.
    if (!handOutsideTapBound) {
        handOutsideTapBound = true;

        document.addEventListener("pointerdown", event => {
            lastHandPointerType = event.pointerType;

            if (event.pointerType !== "touch") return;
            if (matchPlaceholder.contains(event.target)) return;

            setActiveHandCard(-1);
        }, true);
    }

    // Keyboard: Tab to a card, Enter or Space to play it.
    handElement.addEventListener("keydown", event => {
        if (event.key !== "Enter" && event.key !== " ") return;

        const slot = event.target.closest(".hand-card");
        if (!slot) return;

        event.preventDefault();
        activateHandCard(Number(slot.dataset.index));
    });

    // A touch tap also focuses the card. Without this guard, focusin would
    // lift it before the click arrives, and the tap would play it at once
    // instead of previewing it.
    handElement.addEventListener("focusin", event => {
        if (
            lastHandPointerType === "touch" &&
            !event.target.matches(":focus-visible")
        ) {
            return;
        }

        const slot = event.target.closest(".hand-card");
        if (slot) setActiveHandCard(Number(slot.dataset.index));
    });

    handElement.addEventListener("focusout", () => {
        if (lastHandPointerType === "touch") return;
        setActiveHandCard(-1);
    });

    const discardPile = byId("discard-pile");

    if (discardPile) {
        discardPile.addEventListener("click", handleDiscardPileClick);
        discardPile.addEventListener("keydown", event => {
            if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                handleDiscardPileClick();
            }
        });
    }

    return true;
}

// How each AI opponent is named on screen, and how its difficulty is labelled.
const AI_DISPLAY_NAMES = {
    aggressor: "ALPHA",
    defender: "BETA",
    tactician: "GAMMA"
};
const DIFFICULTY_LABELS = { 1: "EASY", 2: "NORMAL", 3: "HARD" };

// Matches that came from the queue say so; friend rooms keep "VS FRIEND".
const QUEUED_LABELS = {
    quick: "MULTIPLAYER · QUICK PLAY",
    ranked: "RANKED · RATING MATCH",
    rematch: "MULTIPLAYER · UNRATED REMATCH"
};

// Labels differ between a solo match, a queued match and a match against a friend.
function applyModeLabels(mode) {
    const online = mode === "online";
    const name = AI_DISPLAY_NAMES[currentAIPersonality] || "AI";
    const diff = DIFFICULTY_LABELS[currentAIDifficulty] || "";

    const label = document.querySelector(".match-mode-label");
    const heading = document.querySelector(".match-title h1");
    const opponentName = document.querySelector(".opponent-player .player-details h2");
    const endLabel = document.querySelector(".end-hp-block.ai-hp .end-hp-label");

    if (label) {
        if (online) {
            label.textContent = QUEUED_LABELS[queuedMatchKind] || "MULTIPLAYER · VS FRIEND";
            label.style.color = "";
        } else {
            label.textContent = diff
                ? `SINGLEPLAYER · ${name} · ${diff}`
                : `SINGLEPLAYER · ${name}`;

            // Subtly tint the label based on difficulty
            const colors = { 1: "#4ade80", 2: "#facc15", 3: "#f87171" };
            label.style.color = colors[currentAIDifficulty] || "";
        }
    }

    if (heading) {
        heading.innerHTML = online
            ? "LIVE <span>DUEL</span>"
            : "AI <span>CHALLENGE</span>";
    }

    if (opponentName) {
        opponentName.textContent = online ? "OPPONENT" : name;
    }

    if (endLabel) {
        endLabel.textContent = online ? "OPPONENT" : name;
    }

    // Change the opponent's avatar icon based on the mode (keeps the red styling).
    const opponentAvatar = document.querySelector(".opponent-player .player-avatar");
    if (opponentAvatar) {
        const iconName = online ? "user-round" : "bot";

        // Only update the inner HTML if it actually changed to prevent flashing
        if (opponentAvatar.dataset.iconType !== iconName) {
            opponentAvatar.innerHTML = `<i data-lucide="${iconName}"></i>`;
            opponentAvatar.dataset.iconType = iconName;

            if (window.lucide && typeof window.lucide.createIcons === "function") {
                window.lucide.createIcons();
            }
        }
    }
}

// Background music. Browsers refuse autoplay until the page has had a
// gesture — which is exactly the situation after a refresh — so a refused
// start is retried once on the next click or key press.
function startBgm() {
    const bgm = byId("bgm");
    if (!bgm || !bgm.paused) return;

    bgm.volume = 0.15; // Keeps it quiet in the background
    bgm.play().catch(() => armBgmRetry());
}

function armBgmRetry() {
    if (bgmRetryArmed) return;
    bgmRetryArmed = true;

    const retry = () => {
        document.removeEventListener("pointerdown", retry, true);
        document.removeEventListener("keydown", retry, true);
        bgmRetryArmed = false;

        // Only if the player is still in a match.
        if (!sessionActive || aiScreen.classList.contains("hidden")) return;
        startBgm();
    };

    document.addEventListener("pointerdown", retry, true);
    document.addEventListener("keydown", retry, true);
}

// Shows the battle screen with an empty board, waiting for the server.
function enterBattleScreen(mode) {
    // Only "ai" and "online" are real client modes (the server says "pvp").
    gameMode = mode === "ai" ? "ai" : "online";

    hideAllNumeraScreens();
    aiScreen.classList.remove("hidden");

    startBgm();

    applyModeLabels(gameMode);
    buildCardDealInterface();

    // Nothing is known yet: neutral placeholders until the first snapshot.
    for (const id of ["player-health-text", "ai-health-text"]) {
        const text = byId(id);
        if (text) text.textContent = "— / —";
    }
    for (const id of ["player-health-bar", "ai-health-bar"]) {
        const bar = byId(id);
        if (bar) bar.style.width = "100%";
    }

    renderRound(1);
}

// Clears the board for a fresh match and shows its starting numbers.
function prepareNewMatch(state) {
    hideEndScreen();
    renderedState = null;

    buildCardDealInterface();
    renderMeta(state);
}


// =====================================
// ANIMATION — FLOATING TEXT AND HITS
// =====================================

const FLOAT_COLORS = {
    damage: "#ff6b81",
    heal: "#6be3a1",
    block: "#f5c76b",
    info: "#60a5fa"
};

function seatBar(seat) {
    return document.querySelector(
        seat === "you" ? ".human-player .health-bar" : ".opponent-player .health-bar"
    );
}

// Text that rises from a player's health bar and fades out.
function floatText(seat, text, kind) {
    const anchor = seatBar(seat);
    if (!anchor) return;

    const rect = anchor.getBoundingClientRect();
    const element = document.createElement("div");

    element.textContent = text;
    element.style.cssText = `
        position: fixed;
        left: ${rect.left + rect.width / 2}px;
        top: ${rect.top}px;
        z-index: 20005;
        pointer-events: none;
        white-space: nowrap;
        font: 800 1.35rem/1 system-ui, sans-serif;
        letter-spacing: 0.04em;
        color: ${FLOAT_COLORS[kind] || FLOAT_COLORS.info};
        text-shadow: 0 2px 10px #000000cc;
        transform: translate(-50%, 0);
    `;

    document.body.appendChild(element);

    if (typeof element.animate !== "function") {
        setTimeout(() => element.remove(), 1000);
        return;
    }

    const rise = numeraReducedMotion() ? 0 : -46;

    const animation = element.animate(
        [
            { opacity: 0, transform: "translate(-50%, 8px)" },
            { opacity: 1, transform: "translate(-50%, 0)", offset: 0.15 },
            { opacity: 1, transform: `translate(-50%, ${rise * 0.5}px)`, offset: 0.7 },
            { opacity: 0, transform: `translate(-50%, ${rise}px)` }
        ],
        { duration: 1100, easing: "ease-out" }
    );

    animation.onfinish = () => element.remove();
}

function hitShake(seat) {
    if (numeraReducedMotion()) return;

    const bar = seatBar(seat);
    if (!bar || typeof bar.animate !== "function") return;

    bar.animate(
        [
            { transform: "translateX(0)" },
            { transform: "translateX(-5px)" },
            { transform: "translateX(5px)" },
            { transform: "translateX(-3px)" },
            { transform: "translateX(0)" }
        ],
        { duration: 260 }
    );
}

function pulseShields(seat) {
    const shields = byId(seat === "you" ? "player-defence-shields" : "ai-defence-shields");
    if (!shields || typeof shields.animate !== "function" || numeraReducedMotion()) return;

    shields.animate(
        [
            { filter: "brightness(1)" },
            { filter: "brightness(2.2)" },
            { filter: "brightness(1)" }
        ],
        { duration: 450 }
    );
}


// =====================================
// ANIMATION — DEALING
// =====================================

// Flies cards from the deck into the given slots, one at a time.
// `cards[k]` is the card that lands in slot `indices[k]`.
async function animateOwnDeal(indices, cards, fast, ctx) {
    const deck = byId("card-deck-source");
    if (!deck) return;

    await nextFrame(ctx);

    const reducedMotion = numeraReducedMotion();

    const flightTime = reducedMotion ? 30 : fast ? 220 : 500;
    const landPause = reducedMotion ? 20 : fast ? 50 : 100;
    const flipPause = reducedMotion ? 0 : fast ? 100 : 200;

    for (let k = 0; k < indices.length; k++) {
        const index = indices[k];
        const card = cards[k];
        const slot = handSlot(index);

        if (!slot || !card) continue;

        playSFX("deal.mp3"); // (Or "deal.wav" if you saved it as a .wav)

        // Wait 0.2s before the visual animation starts (skip on fast mode or reduced motion)
        if (!fast && !reducedMotion) {
            await wait(500, ctx);
        }

        const sourceRect = deck.getBoundingClientRect();
        const targetRect = slot.getBoundingClientRect();

        const flyingCard = trackFlyer(document.createElement("div"));
        flyingCard.className = "numera-deck-top";
        flyingCard.innerHTML = `<span class="deck-sigma">∑</span>`;

        flyingCard.style.cssText = `
            position: fixed;
            z-index: 20001;
            pointer-events: none;
            left: ${sourceRect.left}px;
            top: ${sourceRect.top}px;
            width: ${sourceRect.width}px;
            height: ${sourceRect.height}px;
            margin: 0;
            transform-origin: top left;
            transition: transform ${flightTime / 1000}s cubic-bezier(0.2, 0.8, 0.25, 1);
            box-shadow: 0 12px 30px #00000088;
        `;

        document.body.appendChild(flyingCard);

        const moveX =
            targetRect.left - sourceRect.left +
            (targetRect.width - sourceRect.width) / 2;
        const moveY =
            targetRect.top - sourceRect.top +
            (targetRect.height - sourceRect.height) / 2;
        const scaleX = targetRect.width / sourceRect.width;
        const scaleY = targetRect.height / sourceRect.height;

        flyingCard.getBoundingClientRect();

        if (reducedMotion) flyingCard.style.transition = "none";

        requestAnimationFrame(() => {
            flyingCard.style.transform = `
                translate(${moveX}px, ${moveY}px)
                scale(${scaleX}, ${scaleY})
            `;
        });

        await wait(flightTime, ctx);

        releaseFlyer(flyingCard);

        renderPlayerCard(index, card);

        await wait(landPause, ctx);
        slot.classList.add("flipped");

        if (flipPause > 0) await wait(flipPause, ctx);
    }
}

// Discard, part 1: every card in the hand burns away.
async function animateBurnHand(ctx) {
    playSFX("burn.mp3");
    const reducedMotion = numeraReducedMotion();
    const slots = handSlots();

    for (let i = 0; i < slots.length; i++) {
        if (!slots[i].classList.contains("empty-card")) {
            slots[i].classList.add("burning");
            if (!reducedMotion) await wait(80, ctx);
        }
    }

    if (!reducedMotion) await wait(350, ctx);
}

function resetHandToBacks() {
    handSlots().forEach((slot, i) => {
        showCardBackInSlot(slot);
        slot.dataset.index = i;
        slot.style.zIndex = i + 1;
    });
}


// =====================================
// ANIMATION — PLAYED CARDS
// =====================================

// Cards fly from the hand (yours) or the deck (opponent's) into a pile.
async function animateCardsPlayed(event, ctx) {
    const seat = event.seat;
    const pileIndex = event.pile === 2 ? 2 : 1;
    const cards = event.cards || [];
    const indices = event.indices || [];

    const container = byId(`${pilePrefix(seat)}-played-pile-${pileIndex}`);
    const deck = byId("card-deck-source");

    // Without the board there is nothing to animate; the snapshot fixes it.
    if (!container || !deck) return;

    const reducedMotion = numeraReducedMotion();
    const deckRect = deck.getBoundingClientRect();

    // The server replaces a pile on every play, so this one starts empty.
    container.replaceChildren();

    const sourceSlots = cards.map((card, i) => (
        seat === "you" ? handSlot(indices[i]) : null
    ));

    // No source slot (opponent plays) → start from the deck.
    const sourceRects = cards.map((card, i) => (
        sourceSlots[i] ? sourceSlots[i].getBoundingClientRect() : deckRect
    ));

    const destinationCards = cards.map(card => {
        // No size override: the pile's own CSS decides how big a played card is.
        const destination = createPlayedCardElement(card);
        container.appendChild(destination);
        return destination;
    });

    await nextFrame(ctx);

    const destinationRects = destinationCards.map(card => card.getBoundingClientRect());

    const flyingCards = cards.map((card, i) => {
        let flyingCard;

        playSFX("deal.mp3"); // <--- Change to "deal.wav" if that's how you saved it

        if (sourceSlots[i]) {
            flyingCard = sourceSlots[i].cloneNode(true);
        } else {
            flyingCard = document.createElement("div");
            flyingCard.innerHTML = `
                <div class="card-inner">
                    ${createCardBack()}
                    ${createCardFront(card)}
                </div>
            `;
        }

        const sourceRect = sourceRects[i];

        flyingCard.className = "hand-card dealt flipped flying-played-card";
        flyingCard.removeAttribute("tabindex");
        flyingCard.removeAttribute("role");

        flyingCard.style.left = `${sourceRect.left}px`;
        flyingCard.style.top = `${sourceRect.top}px`;
        flyingCard.style.width = `${sourceRect.width}px`;
        flyingCard.style.height = `${sourceRect.height}px`;
        flyingCard.style.flex = "none";
        flyingCard.style.margin = "0";
        flyingCard.style.transform = "none";
        flyingCard.style.zIndex = "20002";

        document.body.appendChild(trackFlyer(flyingCard));
        return flyingCard;
    });

    // The flying copies now stand in for the hand cards.
    if (seat === "you") indices.forEach(index => clearPlayerCard(index));

    flyingCards.forEach(card => card.getBoundingClientRect());

    if (!reducedMotion) {
        await nextFrame(ctx);

        flyingCards.forEach((flyingCard, i) => {
            const sourceRect = sourceRects[i];
            const destinationRect = destinationRects[i];

            const moveX = destinationRect.left - sourceRect.left;
            const moveY = destinationRect.top - sourceRect.top;
            const scaleX = destinationRect.width / sourceRect.width;
            const scaleY = destinationRect.height / sourceRect.height;

            flyingCard.style.transform = `
                translate(${moveX}px, ${moveY}px)
                scale(${scaleX}, ${scaleY})
            `;
        });

        await wait(620, ctx);
    }

    flyingCards.forEach(releaseFlyer);
    destinationCards.forEach(card => card.classList.add("visible"));
}

// End of round: everything played turns to dust.
async function animateVaporize(ctx) {
    const playedCards = document.querySelectorAll(".played-pile .played-card");

    if (playedCards.length > 0) {
        playedCards.forEach(card => card.classList.add("vaporizing"));

        await wait(numeraReducedMotion() ? 30 : 680, ctx);

        document.querySelectorAll(".played-pile").forEach(pile => {
            pile.innerHTML = "";
        });
    }
}


// =====================================
// EVENT HANDLERS  (one per server event type)
// =====================================
//
// Each handler gets (event, ctx). It may only animate using the event's own
// data — the snapshot (ctx.state) is applied by reconcile() afterwards.
// A handler that is not listed here is simply ignored.

async function handleMatchStart(event, ctx) {
    prepareNewMatch(ctx.state);
}

// Simple helper to play a quick sound effect
function playSFX(filename) {
    const audio = new Audio(`audio/${filename}`);
    audio.volume = 0.4;
    audio.play().catch(() => {});
}

async function handleDeal(event, ctx) {
    // The opponent's cards are never sent, so there is nothing to show.
    if (event.seat !== "you" || !Array.isArray(event.cards)) return;

    await animateOwnDeal(event.indices, event.cards, Boolean(event.fast), ctx);
}

async function handleDiscard(event, ctx) {
    if (event.seat === "you") {
        await animateBurnHand(ctx);

        renderDefenceShields(ctx.state);
        await consumeOneDiscardCard(ctx);

        // Fresh cards are dealt by the "deal" event that follows.
        resetHandToBacks();
        return;
    }

    renderDefenceShields(ctx.state);
    pulseShields("opponent");
    floatText("opponent", "DISCARD", "info");
    await wait(300, ctx);
}

async function handleCardsPlayed(event, ctx) {
    await animateCardsPlayed(event, ctx);
}

async function handleTurnStart(event, ctx) {
    if (event.seat !== "you") return;

    floatText("you", event.square ? "YOUR TURN · 2 MOVES" : "YOUR TURN", "info");
}

async function handleRoundEnd(event, ctx) {
    await animateVaporize(ctx);
}

async function handleFunctionResolved(event, ctx) {
    if (event.symbol === "∞") {
        playSFX("infinity.mp3");
    } else {
        playSFX("calc.wav");
    }
    floatText(event.seat, event.symbol, "info");
    await wait(300, ctx);
}

async function handleOperatorResolved(event, ctx) {
    // + and − are shown by their own "heal" / "damage" events.
    if (event.symbol !== "×" && event.symbol !== "÷") return;

    if (event.symbol === "×") {
        playSFX("buff.mp3");
    } else if (event.symbol === "÷") {
        playSFX("debuff.mp3");
    }

    floatText(event.seat, `${event.symbol} ${event.value}`, "info");
    await wait(300, ctx);
}

async function handleDivideByZero(event, ctx) {
    playSFX("infinity.mp3");
    floatText(event.seat, "÷0 → ∞", "block");
    await wait(350, ctx);
}

async function handleDerivativeApplied(event, ctx) {
    playSFX("debuff.mp3");
    floatText(event.seat, "NUMERALS → 0", "info");
    await wait(350, ctx);
}

async function handleDamage(event, ctx) {
    // Move the bars now so they change together with the number.
    renderHealth(ctx.state);

    if (event.blocked) {
        floatText(event.target, "BLOCKED", "block");
        pulseShields(event.target);
        // Optional: You could add a "block.wav" here later!
    } else {
        playSFX("hit.wav");
        floatText(event.target, `−${event.amount}`, "damage");
        hitShake(event.target);
    }

    await wait(450, ctx);
}

async function handleHeal(event, ctx) {
    if (event.amount > 0) {
        playSFX("heal.mp3");

        // Wait 250ms so the sound lands before the visual heal
        if (!numeraReducedMotion()) {
            await wait(250, ctx);
        }
    }

    renderHealth(ctx.state);

    if (event.amount > 0) {
        floatText(
            event.seat,
            event.source === "lifesteal" ? `+${event.amount} LIFESTEAL` : `+${event.amount}`,
            "heal"
        );
    }

    await wait(350, ctx);
}

// The opponent forfeited: remember it so the end screen can say so. Nothing
// to animate (the VICTORY screen comes from the snapshot, like any other
// finish). The "opponent-forfeit" socket event does the same job; this just
// means the banner is right (and the end screen comes up without the 900 ms
// wait, see scheduleEndScreen) even if the update is replayed from the queue
// before that event is handled.
async function handleForfeitEvent(event, ctx) {
    if (event.seat !== "opponent") return;

    forfeitInfo = { reason: normaliseForfeitReason(event.reason) };
}

const eventHandlers = {
    "match-start": handleMatchStart,
    "deal": handleDeal,
    "discard": handleDiscard,
    "cards-played": handleCardsPlayed,
    "turn-start": handleTurnStart,
    "round-end": handleRoundEnd,
    "function-resolved": handleFunctionResolved,
    "operator-resolved": handleOperatorResolved,
    "divide-by-zero": handleDivideByZero,
    "derivative-applied": handleDerivativeApplied,
    "damage": handleDamage,
    "heal": handleHeal,
    "forfeit": handleForfeitEvent
    // "turn-end", "round-start" and "match-end" need no animation of their
    // own: the round number and the end screen come from the snapshot.
};


// =====================================
// UPDATE PIPELINE
// =====================================

function onGameUpdate(update) {
    if (!sessionActive) return;
    if (!update || typeof update.seq !== "number" || !update.state) return;

    // Old or duplicate updates are dropped; the snapshot is always whole,
    // so a skipped number can never leave the screen wrong.
    if (update.seq <= lastSeq) return;
    lastSeq = update.seq;

    // The server handed the match back: the resume has worked.
    finishResume();

    // The server answered, so the lock for our last action can go.
    clearTimeout(awaitingTimer);
    awaitingTimer = null;
    awaitingServer = false;

    // The friend's match starts from the lobby: switch screens on first update.
    if (aiScreen.classList.contains("hidden")) {
        enterBattleScreen(gameMode);
    }

    const events = Array.isArray(update.events) ? update.events : [];
    numeraLog("update", update.seq, events.map(e => e.type));

    updateQueue.push(update);
    drainQueue();
}

async function drainQueue() {
    if (draining) return;
    draining = true;

    try {
        while (updateQueue.length > 0) {
            const update = updateQueue.shift();

            // Too far behind (or tab hidden): skip the show, keep the truth.
            const fallingBehind =
                updateQueue.length >= MAX_ANIMATED_BACKLOG || document.hidden;

            try {
                if (fallingBehind) {
                    applyUpdateInstantly(update);
                } else {
                    await playUpdate(update);
                }
            } catch (error) {
                if (error === NUMERA_CANCELLED) continue;

                console.error("NUMERA: animation failed, applying the snapshot.", error);
                clearFlyers();
                applyUpdateInstantly(update);
            }
        }
    } finally {
        draining = false;
        refreshInteractivity();
    }
}

async function playUpdate(update) {
    const ctx = { epoch: animationEpoch, state: update.state };
    const events = Array.isArray(update.events) ? update.events : [];

    // The round number changes before the new cards are dealt.
    const roundStart = events.find(event => event.type === "round-start");
    if (roundStart) renderRound(roundStart.round);

    for (const event of events) {
        const handler = eventHandlers[event.type];

        if (!handler) {
            numeraLog("no animation for", event.type);
            continue;
        }

        await handler(event, ctx);
        checkEpoch(ctx);
    }

    reconcile(update.state);
}

function applyUpdateInstantly(update) {
    const events = Array.isArray(update.events) ? update.events : [];

    if (events.some(event => event.type === "match-start")) {
        prepareNewMatch(update.state);
    }

    // Skipped animations must not skip the forfeit banner.
    const forfeit = events.find(event => event.type === "forfeit" && event.seat === "opponent");
    if (forfeit) forfeitInfo = { reason: normaliseForfeitReason(forfeit.reason) };

    clearFlyers();
    reconcile(update.state);
}


// =====================================
// FORFEIT (the opponent left a live match)
// =====================================

const FORFEIT_REASONS = ["quit", "timeout", "disconnect"];

function normaliseForfeitReason(reason) {
    return FORFEIT_REASONS.includes(reason) ? reason : "quit";
}

// "quit" is a deliberate exit; anything else is a lost connection.
function forfeitEyebrowText(reason) {
    return reason === "quit" ? "OPPONENT FORFEITED" : "OPPONENT DISCONNECTED";
}

// Adds the forfeit banner text and removes PLAY AGAIN from the end screen.
// The outcome stays whatever the snapshot said (VICTORY). Safe to call more
// than once, and before or after the end screen is shown.
function applyForfeitToEndScreen() {
    if (!forfeitInfo) return;

    if (endScreenEyebrow) {
        endScreenEyebrow.textContent = forfeitEyebrowText(forfeitInfo.reason);
    }

    // The room is closed (or about to be) on the server: a rematch could
    // never start.
    if (endScreenRematchButton) {
        endScreenRematchButton.disabled = true;
        endScreenRematchButton.classList.add("hidden");
        endScreenRematchButton.setAttribute("aria-hidden", "true");
    }
}

// The opponent left a live match and we won. The VICTORY snapshot normally
// arrives just before this; this adds the forfeit banner and makes sure the
// end screen is up without delay. Nothing is torn down: the server decides
// when the room closes (after the save, so "ranked-result" can still come
// through) and this side leaves the socket alone.
function onOpponentForfeit(payload) {
    if (!sessionActive || aiScreen.classList.contains("hidden")) return;

    const data = payload && typeof payload === "object" ? payload : {};
    forfeitInfo = { reason: normaliseForfeitReason(data.reason) };

    // The room no longer exists: a refresh must go to the menu, not try to
    // rejoin it ("Room has ended").
    sessionStorage.removeItem("numera_room_code");
    sessionStorage.removeItem("numera_room_mode");
    finishResume();

    // A pending action can never be answered now.
    clearTimeout(awaitingTimer);
    awaitingTimer = null;
    awaitingServer = false;

    // PLAY AGAIN can never work after a forfeit: hide it now, even if the
    // end screen is not up yet (showEndScreen re-applies this when it opens).
    applyForfeitToEndScreen();

    // Show the end screen right away if the VICTORY snapshot is already on
    // screen (cancelling its pending 900 ms timer). If that update is still
    // animating, reconcile() schedules the screen with no delay instead,
    // because forfeitInfo is already set.
    if (!endScreenVisible && renderedState && renderedState.phase === "over") {
        clearTimeout(endScreenTimer);
        endScreenTimer = null;
        showEndScreen(renderedState);
    }

    refreshInteractivity();
}


// =====================================
// REFRESH RECOVERY
// =====================================

// The server calls friend rooms "pvp"; the client calls them "online".
function modeFromServer(serverMode) {
    return serverMode === "ai" ? "ai" : "online";
}

function rememberAiOptions() {
    sessionStorage.setItem("numera_ai_personality", String(currentAIPersonality));
    sessionStorage.setItem("numera_ai_difficulty", String(currentAIDifficulty));
}

function restoreAiOptions() {
    const personality = sessionStorage.getItem("numera_ai_personality");
    const level = Number(sessionStorage.getItem("numera_ai_difficulty"));

    if (personality) currentAIPersonality = personality;
    if ([1, 2, 3].includes(level)) currentAIDifficulty = level;
}

function finishResume() {
    resumePending = false;
    clearTimeout(resumeTimer);
    resumeTimer = null;
}

function startResumeTimer() {
    clearTimeout(resumeTimer);

    resumeTimer = setTimeout(() => {
        resumeTimer = null;
        if (!resumePending) return;

        abandonResume("Could not rejoin the match.");
    }, RESUME_TIMEOUT_MS);
}

// The server cannot give the match back: leave the empty board for the menu
// and forget the stale room, so the next refresh is clean too.
function abandonResume(message) {
    finishResume();

    sessionStorage.removeItem("numera_room_code");
    sessionStorage.removeItem("numera_room_mode");

    showNumeraModeSelect();
    if (message) showToast(message, false);
}

function attemptResumeOnLoad() {
    const savedRoom = sessionStorage.getItem("numera_room_code");
    if (!savedRoom) return;

    // Something already started a session (for example the server's
    // "room-joined" beat this function): never wipe a live screen.
    if (sessionActive || renderedState) return;

    const savedMode = modeFromServer(sessionStorage.getItem("numera_room_mode"));

    console.log("[numera] Resuming room:", savedRoom, "mode:", savedMode);

    restoreAiOptions();

    endLocalSession();
    sessionActive = true;
    resumePending = true;
    restoreSilently = true;

    // Jump straight into the battle screen; the snapshot fills it in.
    enterBattleScreen(savedMode);
    startResumeTimer();

    // connectSocket() emits "reconnect-room" automatically on connect.
    if (!connectSocket()) {
        finishResume();
        showNumeraModeSelect();
    }
}

// Runs after every script on the page has had its turn, so another script
// resetting screens on load cannot undo the resume (or the other way round).
function scheduleResumeOnLoad() {
    const run = () => setTimeout(attemptResumeOnLoad, 0);

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", run, { once: true });
    } else {
        run();
    }
}


// =====================================
// SOCKET
// =====================================

function connectSocket() {
    if (socket) {
        if (socket.disconnected) socket.connect();
        return socket;
    }

    if (typeof io !== "function") {
        console.error("NUMERA: socket.io client is not loaded.");
        showToast("Cannot reach the game server.", false);
        return null;
    }

    // Persistent session ID (survives refresh in the same tab)
    let sessionId = sessionStorage.getItem("numera_session_id");
    if (!sessionId) {
        sessionId = (crypto.randomUUID && crypto.randomUUID()) || Math.random().toString(36).slice(2);
        sessionStorage.setItem("numera_session_id", sessionId);
    }

    const savedToken = sessionStorage.getItem("arcadeAuthToken");

    socket = io("/numera", {
        auth: {
            token: window.authToken || savedToken || null,
            sessionId: sessionId
        },
        reconnectionAttempts: 5,
        reconnectionDelay: 1500
    });

    socket.on("connect", () => {
        numeraLog("socket connected", socket.id);

        // If we were mid-game before a refresh (or a dropped connection),
        // try to rejoin the room.
        const savedRoom = sessionStorage.getItem("numera_room_code");
        if (savedRoom) {
            socket.emit("reconnect-room", savedRoom);
        }
    });

    socket.on("connect_error", () => {
        if (sessionActive && !aiScreen.classList.contains("hidden")) {
            showToast("Cannot reach the game server.", false);
        }
    });

    socket.on("disconnect", reason => {
        numeraLog("socket disconnected", reason);

        // The server keeps the room for a short grace period, so a
        // reconnect can still bring the match back (see "room-joined").
        // A close WE asked for is not a lost connection.
        if (reason === "io client disconnect") return;

        // After a forfeit the room is already gone and the player is on the
        // victory screen: there is nothing to reconnect to, so a dropped
        // connection must not cover the screen with "connection lost".
        if (forfeitInfo) return;
        if (!sessionActive || aiScreen.classList.contains("hidden")) return;

        cancelAnimations();
        sessionActive = false;
        showDisconnectOverlay("self");
    });

    // The server's source of truth: events to animate, state to render.
    socket.on("game-update", onGameUpdate);

    // The opponent left a live match: we win by forfeit. (The VICTORY screen
    // itself comes from the game-update that arrives just before this.)
    socket.on("opponent-forfeit", onOpponentForfeit);

    // The other player's quick emote.
    socket.on("opponent-emote", data => {
        if (!sessionActive || aiScreen.classList.contains("hidden")) return;
        if (typeof data !== "string" || data.length === 0 || data.length > 24) return;

        const emote = EMOTES.find(e => e.pun === data) || { anim: "" };
        showEmoteBubble("opponent", data, emote.anim);
    });

    socket.on("room-created", ({ code, mode, personality, difficulty } = {}) => {
        if (code) sessionStorage.setItem("numera_room_code", code);
        if (mode) sessionStorage.setItem("numera_room_mode", mode);
        gameMode = modeFromServer(mode);
        sessionActive = true;
        lastSeq = 0;

        // A room we created ourselves is never a queued match.
        clearQueuedMatchKind();

        // The server may normalise what we asked for, so trust its answer.
        if (mode === "ai") {
            if (typeof personality === "string" && personality) {
                currentAIPersonality = personality;
            }

            const level = Number(difficulty);
            if ([1, 2, 3].includes(level)) currentAIDifficulty = level;

            // Kept so a refresh can show the right opponent name and level.
            rememberAiOptions();
        }
    });

    socket.on("room-joined", (payload = {}) => {
        const { code, mode, resumed, hasGame, rematchVoted, personality, difficulty } = payload;

        if (code) sessionStorage.setItem("numera_room_code", code);
        if (mode) sessionStorage.setItem("numera_room_mode", mode);
        gameMode = modeFromServer(mode);
        sessionActive = true;
        lastSeq = 0;

        syncQueuedKindFromRoom(mode, Boolean(resumed));

        if (!resumed) return;

        // ── The server accepted a reconnect (refresh or dropped link) ──

        // The next snapshot is a restore: paint it silently.
        restoreSilently = true;

        // The "connection lost" dialog would otherwise stay open and keep
        // the hand locked (canAct() refuses to act under an open dialog).
        hideDisconnectOverlay();

        if (mode === "ai") {
            if (typeof personality === "string" && personality) {
                currentAIPersonality = personality;
            }

            const level = Number(difficulty);
            if ([1, 2, 3].includes(level)) currentAIDifficulty = level;

            rememberAiOptions();
        }

        // We had already asked for a rematch before the refresh.
        rematchRequestedByMe = Boolean(rematchVoted) && gameMode === "online";

        // Names and levels may only be known now.
        if (!aiScreen.classList.contains("hidden")) applyModeLabels(gameMode);

        // A room that never started a match (a lobby) has nothing to restore.
        if (hasGame === false && resumePending) {
            abandonResume("That match has not started.");
        }
    });

    // The server could not give the room back (ended, swept, not ours).
    socket.on("reconnect-failed", () => {
        sessionStorage.removeItem("numera_room_code");
        sessionStorage.removeItem("numera_room_mode");

        // (Never after a forfeit: the player is on the victory screen.)
        if (resumePending && !forfeitInfo) {
            abandonResume("Room has ended.");
        }
        // Otherwise a "connection lost" dialog is already on screen and its
        // button returns to the menu; the stale room code is gone now.
    });

    socket.on("action-rejected", ({ reason } = {}) => {
        clearTimeout(awaitingTimer);
        awaitingTimer = null;
        awaitingServer = false;

        showToast(reason || "That move is not allowed.", false);
        refreshInteractivity();
    });

    // The room is gone for good (the other player quit, or the server closed
    // it after the grace period / idle timeout). A FORFEIT never comes
    // through here: the survivor gets "opponent-forfeit" instead.
    socket.on("opponent-quit", () => {
        sessionStorage.removeItem("numera_room_code");
        sessionStorage.removeItem("numera_room_mode");
        finishResume();

        if (!sessionActive || aiScreen.classList.contains("hidden")) return;

        cancelAnimations();
        sessionActive = false;
        showDisconnectOverlay("opponent");
    });

    // The opponent's connection dropped — most likely a page refresh. The
    // server holds their seat for a short grace period, so the match is NOT
    // over yet: keep the session. If they never come back the server ends
    // the match (a forfeit win for us, sent as "opponent-forfeit"; or
    // "opponent-quit" if there was no live match to forfeit).
    socket.on("peer-disconnect", () => {
        if (!sessionActive || aiScreen.classList.contains("hidden")) return;

        showToast("Opponent disconnected. Waiting for them to rejoin…", false);
    });

    socket.on("peer-reconnected", () => {
        if (!sessionActive || aiScreen.classList.contains("hidden")) return;

        showToast("Opponent reconnected.");
    });

    socket.on("rematch-requested", () => {
        rematchOffered = true;

        if (endScreenVisible) showRematchOffer();
    });

    socket.on("ranked-result", payload => {
        // The player already left for the menu: a late result must not sit in
        // pendingRankedResult and show up on the NEXT match's end screen.
        if (!sessionActive) return;

        const result = parseRankedResult(payload);
        if (!result) return;

        pendingRankedResult = result;

        // Animates now if the end screen is up; otherwise showEndScreen()
        // picks pendingRankedResult up when it opens.
        renderRankedResult();
    });

    return socket;
}

function leaveServerRoom() {
    // "leave-room" makes the server drop us from the queue without a word.
    // While a search is running the only way out is the CANCEL button.
    if (queueActive) return;

    if (socket && socket.connected) socket.emit("leave-room");
}


// =====================================
// DISCONNECT OVERLAY
// =====================================

function showDisconnectOverlay(who) {
    if (!numeraDisconnectOverlay) return;

    const heading = numeraDisconnectOverlay.querySelector("h2");
    const message = numeraDisconnectOverlay.querySelector(".mp-disconnect-message");

    if (who === "self") {
        if (heading) heading.innerHTML = "CONNECTION <span>LOST</span>";
        if (message) message.textContent = "You lost your connection to the game server.";
    } else {
        if (heading) heading.innerHTML = "OPPONENT <span>DISCONNECTED</span>";
        if (message) message.textContent = "Your opponent has left the match.";
    }

    numeraDisconnectOverlay.classList.remove("hidden");
}

function hideDisconnectOverlay() {
    if (numeraDisconnectOverlay) numeraDisconnectOverlay.classList.add("hidden");
}


// =====================================
// SENDING ACTIONS
// =====================================

// True when the server would accept a move from us right now.
function canAct() {
    const state = renderedState;

    return Boolean(
        sessionActive &&
        state &&
        state.phase === "action" &&
        state.currentTurn === "you" &&
        state.you.movesRemaining > 0 &&
        !awaitingServer &&
        !draining &&
        updateQueue.length === 0 &&
        !getOpenDialog()
    );
}

function canDiscardNow() {
    const state = renderedState;

    return Boolean(
        sessionActive &&
        state &&
        state.phase === "action" &&
        state.currentTurn === "you" &&
        state.you.discardsRemaining > 0 &&
        !awaitingServer &&
        !draining &&
        updateQueue.length === 0 &&
        !getOpenDialog()
    );
}

// Sends one intent. The screen does NOT change until the server replies
// with a "game-update" (or "action-rejected").
function sendAction(action) {
    if (!socket || !socket.connected) {
        showToast("Not connected to the game server.", false);
        return false;
    }

    awaitingServer = true;

    clearTimeout(awaitingTimer);
    awaitingTimer = setTimeout(() => {
        awaitingServer = false;
        refreshInteractivity();
    }, ACTION_TIMEOUT_MS);

    selectedOperatorIndex = -1;
    clearOperatorSelection();
    setActiveHandCard(-1);

    const hand = byId("player-hand");
    if (hand) hand.classList.add("turn-locked");

    socket.emit("action", action);
    return true;
}

function sendPlayOperator(operatorIndex, numeralIndex) {
    sendAction({ type: "play-op", operatorIndex, numeralIndex });
}

function sendPlayFunction(index) {
    sendAction({ type: "play-fn", index });
}

function sendDiscard() {
    sendAction({ type: "discard" });
}

// Locks or unlocks the hand to match what the player may do right now.
function refreshInteractivity() {
    const hand = byId("player-hand");
    const active = canAct();

    if (hand) hand.classList.toggle("turn-locked", !active);

    if (!active) {
        if (selectedOperatorIndex !== -1) {
            selectedOperatorIndex = -1;
            clearOperatorSelection();
        }
        setActiveHandCard(-1);
    } else if (selectedOperatorIndex !== -1) {
        const card = myHand()[selectedOperatorIndex];

        if (!card || card.type !== "Operator") {
            selectedOperatorIndex = -1;
            clearOperatorSelection();
        }
    }

    const discardPile = byId("discard-pile");
    if (discardPile) {
        discardPile.setAttribute("aria-disabled", canDiscardNow() ? "false" : "true");
    }
}


// =====================================
// DISCARD INPUT
// =====================================

function handleDiscardPileClick() {
    if (!canDiscardNow()) return;

    sendDiscard();
}


// =====================================
// CARD HOVER
// =====================================

function setActiveHandCard(index) {
    const slots = handSlots();

    if (!canAct()) index = -1;

    if (activeHandCardIndex === index) return;

    slots.forEach((slot, i) => {
        slot.classList.remove("is-active");

        if (!slot.classList.contains("operator-selected")) {
            slot.style.zIndex = i + 1;
        }
    });

    activeHandCardIndex = index;

    if (index >= 0 && slots[index]) {
        const slot = slots[index];

        if (
            !slot.classList.contains("dealt") ||
            slot.classList.contains("empty-card") ||
            slot.classList.contains("square-blocked")
        ) {
            activeHandCardIndex = -1;
            return;
        }

        if (selectedOperatorIndex !== -1) {
            const hoveredCard = myHand()[index];

            if (hoveredCard && hoveredCard.type === "Numeral") {
                slot.classList.add("is-active", "valid-hover");
                slot.style.zIndex = 120;
            }

            return;
        }

        slot.classList.add("is-active");
        slot.style.zIndex = 100;
    }
}

let lastHandPointerType = "mouse"; // "mouse" | "pen" | "touch"
let handOutsideTapBound = false;   // document-level tap-away listener, bound once

function getCardAtPointer(event) {
    if (!canAct()) return -1;

    const handElement = byId("player-hand");
    if (!handElement) return -1;

    const slots = handElement.querySelectorAll(".hand-card");

    // Some browsers don't put pointerType on click events, so fall back to
    // the last pointer we saw.
    const isTouch = event.pointerType
        ? event.pointerType === "touch"
        : lastHandPointerType === "touch";

    const isInsideStrict = slot => {
        const rect = slot.getBoundingClientRect();
        return (
            event.clientX >= rect.left &&
            event.clientX <= rect.right &&
            event.clientY >= rect.top &&
            event.clientY <= rect.bottom
        );
    };

    const isInsideLoose = slot => {
        const rect = slot.getBoundingClientRect();
        return (
            event.clientX >= rect.left &&
            event.clientX <= rect.right &&
            event.clientY >= rect.top - 40 &&
            event.clientY <= rect.bottom + 8
        );
    };

    // Touch: a lifted card wins over its overlapping neighbours, and gets
    // the loose zone so the top half of the lifted card is tappable.
    if (isTouch && activeHandCardIndex >= 0) {
        const activeSlot = slots[activeHandCardIndex];

        if (
            activeSlot &&
            activeSlot.classList.contains("is-active") &&
            activeSlot.classList.contains("dealt") &&
            isInsideLoose(activeSlot)
        ) {
            return activeHandCardIndex;
        }
    }

    for (let i = slots.length - 1; i >= 0; i--) {
        if (
            slots[i].classList.contains("valid-hover") &&
            isInsideStrict(slots[i])
        ) {
            return i;
        }
    }

    if (selectedOperatorIndex !== -1) {
        const opSlot = slots[selectedOperatorIndex];

        if (
            opSlot &&
            opSlot.classList.contains("dealt") &&
            isInsideStrict(opSlot)
        ) {
            return selectedOperatorIndex;
        }
    }

    for (let i = slots.length - 1; i >= 0; i--) {
        const slot = slots[i];

        if (
            !slot.classList.contains("dealt") ||
            slot.classList.contains("empty-card")
        ) {
            continue;
        }

        // Mouse keeps the generous 40px hover zone above each card. Touch
        // uses the card's real rect, so a tap above the hand doesn't
        // preview a card by accident.
        if (isTouch ? isInsideStrict(slot) : isInsideLoose(slot)) return i;
    }

    return -1;
}

function handleHandPointerMove(event) {
    lastHandPointerType = event.pointerType;

    // Touch has no hover. Lifting is done by the tap in handlePlayerCardClick.
    if (event.pointerType === "touch") return;

    setActiveHandCard(getCardAtPointer(event));
}


// =====================================
// CARD SELECTION → ACTIONS
// =====================================

function handlePlayerCardClick(event) {
    const isTouch = event.pointerType
        ? event.pointerType === "touch"
        : lastHandPointerType === "touch";

    // The discard pile lives inside matchPlaceholder and has its own handler.
    if (event.target.closest && event.target.closest(".discard-block")) {
        if (isTouch) setActiveHandCard(-1);
        return;
    }

    const index = getCardAtPointer(event);

    // Mouse: unchanged. Hover already lifts the card, so a click commits.
    if (!isTouch) {
        activateHandCard(index);
        return;
    }

    // Touch: tapping empty space (or anything that isn't a card) clears the preview.
    if (index < 0 || !canAct()) {
        setActiveHandCard(-1);
        return;
    }

    const slot = handSlots()[index];
    if (!slot) {
        setActiveHandCard(-1);
        return;
    }

    // The selected operator is already "raised"; tapping it again cancels it.
    if (selectedOperatorIndex !== -1 && index === selectedOperatorIndex) {
        setActiveHandCard(-1);
        activateHandCard(index);
        return;
    }

    // First tap: lift / preview only. Reset first so a stale
    // activeHandCardIndex can't make setActiveHandCard bail out early.
    if (!slot.classList.contains("is-active")) {
        setActiveHandCard(-1);
        setActiveHandCard(index);
        return;
    }

    // Second tap on the lifted card: commit (play the Function, select the
    // Operator, or play the Operator onto this Numeral).
    setActiveHandCard(-1);
    activateHandCard(index);
}

// Shared by mouse clicks and the keyboard.
function activateHandCard(index) {
    if (index < 0 || !canAct()) return;

    const card = myHand()[index];
    if (!card) return;

    if (isBlockedSquare(card)) return;

    // An operator is already selected: the next click picks its numeral.
    if (selectedOperatorIndex !== -1) {
        if (card.type === "Numeral") {
            sendPlayOperator(selectedOperatorIndex, index);
            return;
        }

        if (card.type === "Operator" && index === selectedOperatorIndex) {
            selectedOperatorIndex = -1;
            clearOperatorSelection();
        }

        return;
    }

    if (card.type === "Function") {
        sendPlayFunction(index);
        return;
    }

    if (card.type === "Operator") {
        selectOperator(index);
    }
}

function selectOperator(index) {
    if (selectedOperatorIndex !== -1 || !canAct()) return;

    selectedOperatorIndex = index;

    const slots = handSlots();
    const hand = myHand();

    slots.forEach((slot, i) => {
        slot.classList.remove(
            "operator-selected",
            "playable",
            "unplayable",
            "valid-hover",
            "invalid-hover"
        );

        const card = hand[i];
        if (!card) return;

        if (card.type === "Numeral") {
            slot.classList.add("playable");
        } else if (i !== index) {
            slot.classList.add("unplayable");
        }
    });

    if (slots[index]) {
        slots[index].classList.add("operator-selected");
        slots[index].style.zIndex = 110;
    }

    applySquareBlock();
}

function clearOperatorSelection() {
    handSlots().forEach((slot, i) => {
        slot.classList.remove(
            "operator-selected",
            "playable",
            "unplayable",
            "valid-hover",
            "invalid-hover"
        );

        if (!slot.classList.contains("is-active")) {
            slot.style.zIndex = i + 1;
        }
    });

    applySquareBlock();
}


// =====================================
// END SCREEN
// =====================================

function formatMatchDuration(ms) {
    const totalSec = Math.max(0, Math.floor(ms / 1000));
    const min = Math.floor(totalSec / 60);
    const sec = totalSec % 60;
    return `${min}:${String(sec).padStart(2, "0")}`;
}

// Called whenever a snapshot says the match is over. The short delay lets
// the last hit land on screen before the dialog covers it. After a forfeit
// there is no last hit, so the screen opens straight away.
function scheduleEndScreen() {
    if (endScreenVisible || endScreenTimer) return;

    endScreenTimer = setTimeout(() => {
        endScreenTimer = null;

        if (!sessionActive || !renderedState || renderedState.phase !== "over") return;

        showEndScreen(renderedState);
    }, forfeitInfo ? 0 : 900);
}

// Puts PLAY AGAIN back to its normal, usable state (a forfeit hides it).
function resetRematchButton() {
    if (!endScreenRematchButton) return;

    endScreenRematchButton.disabled = false;
    endScreenRematchButton.classList.remove("hidden");
    endScreenRematchButton.removeAttribute("aria-hidden");
    endScreenRematchButton.textContent = "PLAY AGAIN";
}

function showRematchOffer() {
    if (!endScreenRematchButton || endScreenRematchButton.disabled) return;

    endScreenRematchButton.textContent = "ACCEPT REMATCH";
    showToast("Your opponent wants a rematch.");
}

const RANKED_OUTCOMES = ["win", "loss", "draw"];

function parseRankedResult(p) {
    if (!p || typeof p !== "object") return null;

    const { outcome, oldRating, newRating, change } = p;

    if (!RANKED_OUTCOMES.includes(outcome)) return null;
    if (![oldRating, newRating, change].every(Number.isFinite)) return null;

    return { outcome, oldRating, newRating, change };
}

// Display formatting only. Every value comes from the server.
function formatEloChange(change) {
    const n = Math.round(change);

    if (n > 0) return "+" + n;
    if (n < 0) return "\u2212" + Math.abs(n);
    return "\u00b10";
}

function resetEloBadge() {
    pendingRankedResult = null;
    shownRankedKey = "";

    if (!endEloBox) return;

    endEloBox.classList.add("hidden");
    endEloBox.classList.remove("is-animating");
    endEloDelta.classList.remove("elo-up", "elo-down", "elo-even");
    endEloOld.textContent = "";
    endEloNew.textContent = "";
    endEloDelta.textContent = "";
}

function renderRankedResult() {
    if (!endEloBox || !endScreenVisible || !pendingRankedResult) return;

    const result = pendingRankedResult;
    const key = `${result.oldRating}>${result.newRating}`;

    if (key === shownRankedKey) return;
    shownRankedKey = key;

    endEloBox.classList.remove("is-animating");
    endEloDelta.classList.remove("elo-up", "elo-down", "elo-even");

    endEloOld.textContent = String(Math.round(result.oldRating));
    endEloNew.textContent = String(Math.round(result.newRating));
    endEloDelta.textContent = formatEloChange(result.change);
    endEloDelta.classList.add(
        result.change > 0 ? "elo-up" :
        result.change < 0 ? "elo-down" :
        "elo-even"
    );

    endEloBox.classList.remove("hidden");
    void endEloBox.offsetWidth;
    endEloBox.classList.add("is-animating");
}

function showEndScreen(state) {
    if (endScreenVisible) return;
    endScreenVisible = true;

    // Keeps the opponent's name on the end screen correct, even after a rematch.
    applyModeLabels(gameMode);

    const outcome =
        state.winner === "draw" ? "draw" :
        state.winner === "you" ? "victory" :
        "defeat";

    if (outcome === "victory") {
        playSFX("win.mp3");
    } else if (outcome === "defeat") {
        playSFX("lose.mp3");
    }

    // Fire the confetti on victory!
    if (outcome === "victory" && typeof confetti === "function") {
        confetti({
            particleCount: 150,
            spread: 80,
            origin: { y: 0.6 },
            zIndex: 99999,
            colors: ['#3b82f6', '#60a5fa', '#ffffff', '#5ac47a']
        });
    }

    endScreenBox.classList.remove("victory", "defeat", "draw");
    endScreenBox.classList.add(outcome);

    const iconName =
        outcome === "victory" ? "trophy" :
        outcome === "defeat" ? "skull" :
        "scale";

    endScreenIcon.innerHTML = `<i data-lucide="${iconName}"></i>`;

    endScreenEyebrow.textContent =
        outcome === "victory" ? "BATTLE COMPLETE" :
        outcome === "defeat" ? "BATTLE LOST" :
        "STALEMATE";

    endScreenTitle.textContent =
        outcome === "victory" ? "VICTORY" :
        outcome === "defeat" ? "DEFEAT" :
        "DRAW";

    const max = state.maxHealth;

    endPlayerHp.textContent = `${state.you.health} / ${max}`;
    endAiHp.textContent = `${state.opponent.health} / ${max}`;

    endPlayerHpFill.style.width = `${(state.you.health / max) * 100}%`;
    endAiHpFill.style.width = `${(state.opponent.health / max) * 100}%`;

    const playerHpBlock = endPlayerHp.closest(".end-hp-block");
    const opponentHpBlock = endAiHp.closest(".end-hp-block");

    if (playerHpBlock) playerHpBlock.classList.toggle("defeated", state.you.health <= 0);
    if (opponentHpBlock) opponentHpBlock.classList.toggle("defeated", state.opponent.health <= 0);

    // Whatever this player had at the moment the match ended; after a forfeit
    // that is simply their stats at the moment the opponent left.
    const stats = state.you.stats;

    endStatDamageDealt.textContent = stats.damageDealt;
    endStatDamageTaken.textContent = stats.damageTaken;
    endStatHealing.textContent = stats.healing;
    endStatCards.textContent = stats.cardsPlayed;
    endStatDiscards.textContent = stats.discardsUsed;

    endStatDuration.textContent =
        state.startedAt && state.endedAt
            ? formatMatchDuration(state.endedAt - state.startedAt)
            : "0:00";

    resetRematchButton();

    // RANDOM AI only makes sense against the AI.
    if (endScreenRandomAiButton) {
        endScreenRandomAiButton.classList.toggle("hidden", gameMode !== "ai");
    }

    endScreenModal.classList.remove("hidden");
    renderRankedResult();

    if (window.lucide && typeof window.lucide.createIcons === "function") {
        window.lucide.createIcons();
    }

    endScreenRematchButton.focus();

    // We already voted for a rematch (before a refresh, say): show it.
    if (rematchRequestedByMe && gameMode === "online") {
        endScreenRematchButton.disabled = true;
        endScreenRematchButton.textContent = "WAITING FOR OPPONENT…";
    }

    if (rematchOffered) showRematchOffer();

    // Forfeit win: banner text instead of "BATTLE COMPLETE", and no PLAY AGAIN
    // (the room is closed or closing). Applied last so nothing above can undo it.
    if (forfeitInfo && outcome === "victory") {
        applyForfeitToEndScreen();
        if (endScreenMenuButton) endScreenMenuButton.focus();
    }
}

function hideEndScreen() {
    clearTimeout(endScreenTimer);
    endScreenTimer = null;

    rematchOffered = false;
    rematchRequestedByMe = false;
    forfeitInfo = null;
    resetRematchButton();
    resetEloBadge();

    // Hidden again every time, so a later friend match never shows it.
    if (endScreenRandomAiButton) endScreenRandomAiButton.classList.add("hidden");

    if (!endScreenVisible) return;

    endScreenVisible = false;
    endScreenModal.classList.add("hidden");
}


// =====================================
// SCREEN MANAGEMENT
// =====================================

function hideAllNumeraScreens() {
    modeScreen.classList.add("hidden");
    aiScreen.classList.add("hidden");
    if (friendsScreen) friendsScreen.classList.add("hidden");
    if (aiSelectScreen) aiSelectScreen.classList.add("hidden");
}

// Forgets the current match entirely (screen, queue, selection).
function endLocalSession() {
    cancelAnimations();
    finishResume();

    forfeitInfo = null;

    sessionActive = false;
    renderedState = null;
    lastSeq = 0;

    restoreSilently = false;
    rematchRequestedByMe = false;

    selectedOperatorIndex = -1;
    activeHandCardIndex = -1;
}

function showNumeraModeSelect() {
    sessionStorage.removeItem("numera_room_code");
    sessionStorage.removeItem("numera_room_mode");
    clearQueuedMatchKind();
    endLocalSession();

    // Pause and reset BGM when returning to menu
    const bgm = byId("bgm");
    if (bgm) {
        bgm.pause();
        bgm.currentTime = 0;
    }

    hideEndScreen();
    hideQuitConfirmation();
    hideRulesModalIfOpen();
    hideDisconnectOverlay();
    hideAllNumeraScreens();

    leaveServerRoom();

    if (typeof resetLobbyUI === "function") resetLobbyUI();

    gameMode = "ai";

    modeScreen.classList.remove("hidden");
}

// "Play against AI" opens the opponent picker instead of starting a match.
function showAISelectScreen() {
    // Older HTML without the picker: behave as before and start right away.
    if (!aiSelectScreen) {
        startAIGame();
        return;
    }

    hideAllNumeraScreens();
    aiSelectScreen.classList.remove("hidden");

    selectDifficulty(currentAIDifficulty);
}

// Remembers the level and marks the matching button as the selected one.
function selectDifficulty(level) {
    const value = Number(level);
    if (![1, 2, 3].includes(value)) return;

    playSFX("click.mp3");
    currentAIDifficulty = value;

    if (!difficultySelector) return;

    // Delay the visual update by 250ms so the mechanical click leads the animation
    setTimeout(() => {
        difficultySelector.querySelectorAll(".difficulty-option").forEach(option => {
            const isSelected = Number(option.dataset.difficulty) === value;

            option.classList.toggle("selected", isSelected);
            option.setAttribute("aria-checked", isSelected ? "true" : "false");
        });
    }, 250);
}

function randomAIDifficulty() {
    return Math.floor(Math.random() * 3) + 1;
}

// Picks one of the opponent cards on the select screen at random.
function randomAIPersonality() {
    const cards = aiCardGrid
        ? Array.from(aiCardGrid.querySelectorAll(".ai-card[data-personality]"))
        : [];

    if (cards.length === 0) return currentAIPersonality;

    const card = cards[Math.floor(Math.random() * cards.length)];
    return card.dataset.personality || currentAIPersonality;
}

// Random opponent + random level, straight into a match (no select screen).
function startRandomAIMatch() {
    currentAIDifficulty = randomAIDifficulty();
    currentAIPersonality = randomAIPersonality();

    startAIGame();
}

function startAIGame() {
    sessionStorage.removeItem("numera_room_code");
    sessionStorage.removeItem("numera_room_mode");
    endLocalSession();

    hideEndScreen();
    hideQuitConfirmation();
    hideRulesModalIfOpen();
    hideDisconnectOverlay();

    sessionActive = true;
    enterBattleScreen("ai");

    const connection = connectSocket();
    if (!connection) return;

    // The server builds the match and answers with the first game-update.
    connection.emit("create-ai-match", {
        personality: currentAIPersonality,
        difficulty: currentAIDifficulty
    });
}

function startFriendsGame() {
    sessionStorage.removeItem("numera_room_code");
    sessionStorage.removeItem("numera_room_mode");
    endLocalSession();

    hideEndScreen();
    hideQuitConfirmation();
    hideRulesModalIfOpen();
    hideDisconnectOverlay();
    hideAllNumeraScreens();

    leaveServerRoom();

    friendsScreen.classList.remove("hidden");

    const hostPanel = byId("host-panel");
    const joinPanel = byId("join-panel");

    if (hostPanel) hostPanel.classList.add("hidden");
    if (joinPanel) joinPanel.classList.add("hidden");

    if (typeof resetLobbyUI === "function") resetLobbyUI();
}


// =====================================
// QUIT CONFIRMATION
// =====================================

function showQuitConfirmation() {
    quitConfirmationModal.classList.remove("hidden");
    refreshInteractivity();
    cancelQuitButton.focus();
}

function hideQuitConfirmation() {
    quitConfirmationModal.classList.add("hidden");
}

// "Continue playing": close the dialog and put focus back on Quit.
function cancelQuit() {
    hideQuitConfirmation();
    refreshInteractivity();
    if (aiBackButton) aiBackButton.focus();
}

// Confirming a quit sends "leave-room" (via showNumeraModeSelect). In a live
// human match the server treats that as a FORFEIT, so the dialog says so.
function confirmQuit() {
    hideQuitConfirmation();
    showNumeraModeSelect();
}


// =====================================
// RULES MODAL
// =====================================

function resetRulesTabs() {
    const tabs = rulesModal.querySelectorAll(".rules-tab");
    const panels = rulesModal.querySelectorAll(".rules-tab-panel");

    tabs.forEach((tab, i) => {
        const isActive = i === 0;
        tab.classList.toggle("active", isActive);
        tab.setAttribute("aria-selected", isActive ? "true" : "false");
    });

    panels.forEach((panel, i) => {
        panel.classList.toggle("active", i === 0);
    });
}

function initRulesTabs() {
    const tabs = rulesModal.querySelectorAll(".rules-tab");
    const panels = rulesModal.querySelectorAll(".rules-tab-panel");

    tabs.forEach(tab => {
        tab.addEventListener("click", () => {
            const target = tab.dataset.tab;

            tabs.forEach(t => {
                const isActive = t === tab;
                t.classList.toggle("active", isActive);
                t.setAttribute("aria-selected", isActive ? "true" : "false");
            });

            panels.forEach(p => {
                p.classList.toggle("active", p.dataset.panel === target);
            });
        });
    });
}

// Note: the server keeps the clock, so opening a dialog does not pause
// the match — the other side keeps playing.
function openRulesModal() {
    if (!rulesModal) return;

    rulesModal.classList.remove("hidden");
    refreshInteractivity();
    resetRulesTabs();
    closeRulesButton.focus();
}

function closeRulesModal() {
    if (!rulesModal) return;

    rulesModal.classList.add("hidden");
    refreshInteractivity();

    if (matchRulesButton) matchRulesButton.focus();
}

function hideRulesModalIfOpen() {
    if (!rulesModal) return;

    if (!rulesModal.classList.contains("hidden")) {
        rulesModal.classList.add("hidden");
    }
}


// =====================================
// REQUIRED HTML
// =====================================

// If numera.html does not match this script, say exactly what is missing
// instead of failing somewhere in the middle of a match.
(function checkRequiredElements() {
    const requiredIds = [
        "numera-mode-screen", "numera-ai-screen", "numera-ai-select-screen",
        "mode-back-button", "mode-ai-button", "mode-quick-button", "mode-ranked-button",
        "play-mode-grid", "ai-select-back-button",
        "ai-back-button",
        "quit-confirmation-modal", "confirm-quit-button", "cancel-quit-button",
        "end-screen-modal", "end-screen-box", "end-screen-icon",
        "end-screen-eyebrow", "end-screen-title",
        "end-player-hp", "end-ai-hp", "end-player-hp-fill", "end-ai-hp-fill",
        "end-stat-damage-dealt", "end-stat-damage-taken", "end-stat-healing",
        "end-stat-cards", "end-stat-discards", "end-stat-duration",
        "end-screen-rematch", "end-screen-menu",
        "player-health-text", "ai-health-text",
        "player-health-bar", "ai-health-bar", "round-number"
    ];

    const missing = requiredIds.filter(id => !document.getElementById(id));

    if (!document.querySelector(".battle-arena")) missing.push(".battle-arena");
    if (!document.querySelector(".match-placeholder")) missing.push(".match-placeholder");

    if (missing.length > 0) {
        console.error(
            "NUMERA: these elements are missing from the HTML: " +
            missing.join(", ")
        );
    }
})();


// =====================================
// EVENT LISTENERS
// =====================================

numeraOn(modeBackButton, "click", () => {
    // Tell the Arcade Hub to skip the splash screen
    sessionStorage.setItem("skipSplash", "true");
    window.location.href = "../index.html";
});

numeraOn(playAIButton, "click", showAISelectScreen);
numeraOn(playFriendsButton, "click", startFriendsGame);

numeraOn(aiBackButton, "click", showQuitConfirmation);
numeraOn(confirmQuitButton, "click", confirmQuit);
numeraOn(cancelQuitButton, "click", cancelQuit);

numeraOn(friendsBackButton, "click", showNumeraModeSelect);
numeraOn(friendsReturnButton, "click", showNumeraModeSelect);

numeraOn(numeraDisconnectBack, "click", showNumeraModeSelect);


// =====================================
// AI SELECT SCREEN LISTENERS
// =====================================

numeraOn(aiSelectBackButton, "click", showNumeraModeSelect);

// Each difficulty button carries data-difficulty="1|2|3".
if (difficultySelector) {
    difficultySelector.querySelectorAll(".difficulty-option").forEach(option => {
        numeraOn(option, "click", () => selectDifficulty(option.dataset.difficulty));
    });
}

// One listener for every opponent card, so adding a card needs no new code.
numeraOn(aiCardGrid, "click", event => {
    const card = event.target.closest(".ai-card[data-personality]");
    if (!card || !aiCardGrid.contains(card)) return;

    const personality = card.dataset.personality;
    if (!personality) return;

    currentAIPersonality = personality;
    startAIGame();
});

numeraOn(aiRandomButton, "click", startRandomAIMatch);


// =====================================
// RIGHT-CLICK SUPPRESSION
// =====================================

// Disable the browser context menu across the entire game.
// Applies to every screen in numera.html — mode select, friends
// lobby, and battle. The hub (index.html) is untouched because
// it does not load this file.
document.addEventListener("contextmenu", event => {
    event.preventDefault();
});


// =====================================
// KEYBOARD: ESCAPE AND FOCUS TRAP
// =====================================

function getOpenDialog() {
    return [
        numeraDisconnectOverlay,
        quitConfirmationModal,
        rulesModal,
        endScreenModal
    ].find(modal => modal && !modal.classList.contains("hidden")) || null;
}

document.addEventListener("keydown", event => {
    const dialog = getOpenDialog();

    if (event.key === "Escape") {
        // The queue overlay owns Escape (numera-multiplayer.js cancels the search).
        if (isQueueOverlayOpen()) return;

        if (dialog === quitConfirmationModal) {
            cancelQuit();
        } else if (dialog === rulesModal) {
            closeRulesModal();
        } else if (dialog === endScreenModal) {
            showNumeraModeSelect(); // Escape now exits the end screen!
        } else if (dialog === numeraDisconnectOverlay) {
            showNumeraModeSelect(); // Escape now exits the disconnect screen!
        } else if (aiSelectScreen && !aiSelectScreen.classList.contains("hidden")) {
            showNumeraModeSelect(); // Escape now backs out of AI select!
        } else if (!dialog && selectedOperatorIndex !== -1) {
            selectedOperatorIndex = -1;
            clearOperatorSelection();
        }
        return;
    }

    // AI select screen: 1 / 2 / 3 choose the difficulty.
    if (
        !dialog &&
        aiSelectScreen &&
        !aiSelectScreen.classList.contains("hidden") &&
        !event.ctrlKey && !event.metaKey && !event.altKey &&
        (event.key === "1" || event.key === "2" || event.key === "3")
    ) {
        selectDifficulty(event.key);
        event.preventDefault();
        return;
    }

    // --- KEYBOARD SHORTCUTS ---
    // Only allow shortcuts if the board is active and no dialogs are open
    if (!dialog && sessionActive && !aiScreen.classList.contains("hidden")) {

        // 1-6 keys to select cards
        if (event.key >= "1" && event.key <= "6") {
            const index = parseInt(event.key, 10) - 1;
            if (myHand()[index]) {
                activateHandCard(index);
                event.preventDefault(); // Prevent browser scrolling
            }
        }

        // 'D' key to discard
        if (event.key.toLowerCase() === "d") {
            if (canDiscardNow()) {
                sendDiscard();
                event.preventDefault();
            }
        }
    }
    // -------------------------------

    // Keep Tab inside an open dialog.
    if (event.key === "Tab" && dialog) {
        const focusable = Array.from(
            dialog.querySelectorAll(
                "button, [href], input, select, textarea, [tabindex]:not([tabindex='-1'])"
            )
        ).filter(element => !element.disabled);

        if (focusable.length === 0) return;

        const first = focusable[0];
        const last = focusable[focusable.length - 1];

        if (!dialog.contains(document.activeElement)) {
            event.preventDefault();
            first.focus();
        } else if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
        }
    }
});


// =====================================
// RULES MODAL LISTENERS
// =====================================

numeraOn(matchRulesButton, "click", openRulesModal);
numeraOn(closeRulesButton, "click", closeRulesModal);

numeraOn(rulesModal, "click", event => {
    if (event.target === rulesModal) closeRulesModal();
});

if (rulesModal) initRulesTabs();


// =====================================
// END SCREEN BUTTONS
// =====================================

// The server restarts the match (immediately vs the AI, once both players
// agree online). The end screen closes when the new "match-start" arrives.
// After a forfeit this button is hidden (the room is closed or closing). The
// check below is a backstop in case it is ever clicked anyway: it goes back to
// the menu and never emits "request-rematch".
numeraOn(endScreenRematchButton, "click", () => {
    if (forfeitInfo) {
        showNumeraModeSelect();
        return;
    }

    if (!socket || !socket.connected) {
        showNumeraModeSelect();
        return;
    }

    socket.emit("request-rematch");

    if (gameMode === "online") rematchRequestedByMe = true;

    // The server replays a ranked pairing as a normal, unrated match.
    if (queuedMatchKind === "ranked") setQueuedMatchKind("rematch");

    endScreenRematchButton.disabled = true;
    endScreenRematchButton.textContent =
        gameMode === "online" ? "WAITING FOR OPPONENT…" : "STARTING…";
});

numeraOn(endScreenMenuButton, "click", () => {
    showNumeraModeSelect();
});

// A fresh match against a random level: leave this room, then start anew.
numeraOn(endScreenRandomAiButton, "click", () => {
    leaveServerRoom();
    startRandomAIMatch();
});


// =====================================
// INITIAL STATE
// =====================================

// Marks the default level (2) as selected before the player ever opens
// the AI select screen.
selectDifficulty(currentAIDifficulty);

// =====================================
// THEME TOGGLE
// =====================================
const numeraThemeToggle = document.getElementById("numera-theme-toggle");
if (numeraThemeToggle) {
    // Set initial icon & style
    const updateThemeButton = (isLight) => {
        numeraThemeToggle.innerHTML = isLight ? '<i data-lucide="sun"></i>' : '<i data-lucide="moon"></i>';
        numeraThemeToggle.style.background = isLight ? "#ffffff" : "#09090b";
        numeraThemeToggle.style.borderColor = isLight ? "#cbd5e1" : "#27272a";
        numeraThemeToggle.style.color = isLight ? "#0f172a" : "white";
        if (window.lucide) window.lucide.createIcons();
    };

    const isLightMode = document.documentElement.classList.contains("light-theme");
    updateThemeButton(isLightMode);

    numeraThemeToggle.addEventListener("click", () => {
        document.documentElement.classList.toggle("light-theme");
        const isLight = document.documentElement.classList.contains("light-theme");
        localStorage.setItem("arcadeTheme", isLight ? "light" : "dark");
        updateThemeButton(isLight);
    });
}

// =====================================
// AUTO-RESUME ON PAGE LOAD (REFRESH RECOVERY)
// =====================================
scheduleResumeOnLoad();