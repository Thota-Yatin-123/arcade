// =====================================
// NUMERA — ONLINE MULTIPLAYER (Socket.IO)
// =====================================

let socket = null;
let mpRole = null;
let mpConnectionOpen = false;
let mpApplyingRemoteState = false;
let guestBattleScreenPrepared = false;

// ── Elements ────────────────────────

const hostMatchButton     = document.getElementById("host-match-button");
const joinMatchButton     = document.getElementById("join-match-button");
const hostPanel           = document.getElementById("host-panel");
const joinPanel           = document.getElementById("join-panel");
const mpGeneratedCode     = document.getElementById("generated-room-code");
const mpCopyButton        = document.getElementById("copy-room-code-button");
const mpCopyNotification  = document.getElementById("copy-notification");
const mpHostStatus        = document.getElementById("host-status");
const mpJoinForm          = document.getElementById("join-room-form");
const mpRoomInput         = document.getElementById("room-code-input");
const mpJoinButton        = document.getElementById("join-room-button");
const mpRoomFeedback      = document.getElementById("room-feedback");
const mpDisconnectOverlay = document.getElementById("mp-disconnect-overlay");
const mpDisconnectBack    = document.getElementById("mp-disconnect-back");

// ── Room code helpers ───────────────

function showCopyNotification() {
    if (!mpCopyNotification) return;
    mpCopyNotification.classList.add("show");
    setTimeout(() => mpCopyNotification.classList.remove("show"), 1800);
}

async function copyRoomCode() {
    if (!mpGeneratedCode) return;
    try {
        await navigator.clipboard.writeText(mpGeneratedCode.textContent);
        showCopyNotification();
    } catch {
        if (mpRoomFeedback) {
            mpRoomFeedback.textContent = "Couldn't copy automatically.";
            mpRoomFeedback.style.color = "#e3b879";
        }
    }
}

// ── Socket setup ────────────────────

function connectSocket() {
    if (socket && socket.connected) return socket;

    socket = io({
        reconnectionAttempts: 5,
        reconnectionDelay: 1500
    });

    socket.on("connect", () => {
        console.log("[MP] socket connected", socket.id);
        mpConnectionOpen = true;
    });

    socket.on("disconnect", () => {
        console.log("[MP] socket disconnected");
        mpConnectionOpen = false;
    });

    socket.on("relay", (msg) => {
        handleNetworkMessage(msg);
    });

    socket.on("peer-joined", () => {
        if (mpRole !== "host") return;
        if (mpHostStatus) {
            mpHostStatus.textContent = "Opponent joined! Ready when you are.";
            mpHostStatus.classList.add("connected");
        }
        showStartButton();
    });

    socket.on("peer-disconnect", () => {
        showDisconnectOverlay();
    });

    socket.on("error-message", (text) => {
        if (mpRoomFeedback) {
            mpRoomFeedback.textContent = text;
            mpRoomFeedback.style.color = "#e38b9b";
        }
    });

    return socket;
}

function sendToPeer(msg) {
    if (socket && socket.connected) {
        socket.emit("relay", msg);
    }
}

function destroyMultiplayer() {
    if (socket) {
        socket.removeAllListeners();
        socket.disconnect();
        socket = null;
    }
    mpRole = null;
    mpConnectionOpen = false;
    guestBattleScreenPrepared = false;
    if (mpDisconnectOverlay) mpDisconnectOverlay.classList.add("hidden");
    const btn = document.getElementById("mp-start-button");
    if (btn) btn.remove();
}

// ── Host flow ───────────────────────

function startOnlineHost() {
    destroyMultiplayer();
    connectSocket();

    mpRole = "host";
    gameMode = "online-host";

    if (hostPanel) hostPanel.classList.remove("hidden");
    if (joinPanel) joinPanel.classList.add("hidden");

    if (mpHostStatus) {
        mpHostStatus.textContent = "Creating room...";
        mpHostStatus.classList.remove("connected", "error");
    }

    socket.emit("create-room");

    socket.once("room-created", ({ code }) => {
        mpGeneratedCode.textContent = code;
        if (mpHostStatus) {
            mpHostStatus.textContent = "Waiting for opponent to join...";
        }
    });
}

function showStartButton() {
    if (document.getElementById("mp-start-button")) return;
    if (!hostPanel) return;

    const btn = document.createElement("button");
    btn.id = "mp-start-button";
    btn.className = "mp-start-button";
    btn.textContent = "START MATCH";
    btn.addEventListener("click", async () => {
        btn.disabled = true;
        btn.textContent = "STARTING...";
        await beginOnlineMatch();
    });
    hostPanel.appendChild(btn);
}

async function beginOnlineMatch() {
    // Signal the guest first — they jump to the battle screen immediately
    sendToPeer({ type: "start" });
    // Then start the host's own game
    await startOnlineMatchAsHost();
}

// ── Guest flow ──────────────────────

function startOnlineGuest(code) {
    destroyMultiplayer();
    connectSocket();

    mpRole = "guest";
    gameMode = "online-guest";

    if (mpRoomFeedback) {
        mpRoomFeedback.textContent = "Connecting to room...";
        mpRoomFeedback.style.color = "#9299ad";
    }

    socket.emit("join-room", code);

    socket.once("room-joined", () => {
        if (mpRoomFeedback) {
            mpRoomFeedback.textContent = "Connected! Waiting for host to start...";
            mpRoomFeedback.style.color = "#75c5df";
        }
    });
}

// ── Host — start the match ──────────

async function startOnlineMatchAsHost() {
    hideAllNumeraScreens();
    aiScreen.classList.remove("hidden");

    const modeLabel = document.querySelector(".match-mode-label");
    if (modeLabel) modeLabel.textContent = "MULTIPLAYER · VS FRIEND";

    const matchHeading = document.querySelector(".match-title h1");
    if (matchHeading) matchHeading.innerHTML = "LIVE <span>DUEL</span>";

    const opponentName = document.querySelector(
        ".opponent-player .player-details h2"
    );
    if (opponentName) opponentName.textContent = "OPPONENT";

    resetOnlineStats();
    await initializeAIMatch();
    if (matchActive) broadcastState();
}

// ── Guest — prepare the battle screen ──

function prepareGuestBattleScreen() {
    hideAllNumeraScreens();
    aiScreen.classList.remove("hidden");

    const modeLabel = document.querySelector(".match-mode-label");
    if (modeLabel) modeLabel.textContent = "MULTIPLAYER · VS FRIEND";

    const opponentName = document.querySelector(
        ".opponent-player .player-details h2"
    );
    if (opponentName) opponentName.textContent = "OPPONENT";

    playerHand = [];
    aiHand = [];
    for (let i = 0; i < 6; i++) {
        playerHand.push(null);
        aiHand.push(null);
    }

    playerHealth = 100;
    aiHealth = 100;
    playerDefence = 0.30;
    aiDefence = 0.30;
    playerDiscardsRemaining = 3;
    aiDiscardsRemaining = 3;

    updateHealthDisplay();
    updateStatusIndicators();

    const roundDisplay = document.getElementById("round-number");
    if (roundDisplay) roundDisplay.textContent = "01";

    buildCardDealInterface();

    const handElement = document.getElementById("player-hand");
    if (handElement) handElement.classList.add("turn-locked");

    // Start the timer and reset stats on the guest side
    matchStartTime = Date.now();
    matchEndTime = null;

    playerCardsPlayed = 0;
    playerDamageDealt = 0;
    playerDamageTaken = 0;
    playerHealingTotal = 0;
}

// ── Message handling ────────────────

function handleNetworkMessage(msg) {
    if (!msg || !msg.type) return;

    switch (msg.type) {
        case "start":
            handleStartMessage(msg);
            break;
        case "state":
            handleStateMessage(msg);
            break;
        case "action":
            if (mpRole === "host") handleRemoteAction(msg.action);
            break;
        case "opponent-quit":
            cancelCardDeal();
            showNumeraModeSelect();
            break;
        case "end":
            if (mpRole === "guest") {
                if (!matchEndTime) matchEndTime = Date.now();
                if (!endScreenVisible) {
                    setTimeout(() => { if (!endScreenVisible) showEndScreen(); }, 900);
                }
            }
            break;
        case "rematch-start":
            handleRematchStart(msg);
            break;
        case "request-rematch":
            handleRematchRequest();
            break;
        case "played":
            handleRemotePlayed(msg);
            break;
        case "vaporize":
            handleRemoteVaporize();
            break;
        case "do-discard":
            handleRemoteDiscard();
            break;
        case "deal-cards":
            handleRemoteDealCards(msg);
            break;
        default:
            console.warn("[MP] Unknown message type:", msg.type);
    }
}

function handleStartMessage(msg) {
    if (mpRole !== "guest") return;
    if (!guestBattleScreenPrepared) {
        prepareGuestBattleScreen();
        guestBattleScreenPrepared = true;
        if (mpRoomFeedback) {
            mpRoomFeedback.textContent = "Match starting...";
            mpRoomFeedback.style.color = "#75c5df";
        }
    }
    if (msg && msg.state) {
        applyStateFromHost(msg.state);
    }
}

function handleStateMessage(msg) {
    if (mpRole !== "guest") return;

    if (!guestBattleScreenPrepared) {
        prepareGuestBattleScreen();
        guestBattleScreenPrepared = true;
        if (mpRoomFeedback) {
            mpRoomFeedback.textContent = "Match starting...";
            mpRoomFeedback.style.color = "#75c5df";
        }
    }

    applyStateFromHost(msg.state);
}

// ── Remote action (host handles guest's move) ──

async function handleRemoteAction(action) {
    if (mpRole !== "host") return;
    if (!action || !action.type) return;
    if (!matchActive || currentTurn !== "ai") return;
    if (aiMovesRemaining <= 0) return;
    if (turnBusy) return;

    turnBusy = true;

    if (action.type === "discard") {
        if (aiDiscardsRemaining <= 0) {
            turnBusy = false;
            return;
        }

        // 1. Tell the guest to run their local discard animation
        sendToPeer({ type: "do-discard" });

        // 2. The host runs the AI discard animation (mirrored to the top screen)
        await performAIDiscard();
        await waitForUnpause();
        if (!matchActive) { turnBusy = false; return; }

        // 3. Wait for the guest to finish their animation before the next turn
        await wait(800);

        broadcastState();
        if (aiMovesRemaining > 0) { turnBusy = false; return; }
        completeMove("ai");
        return;
    }

    if (action.type === "play-op") {
        const { operatorIndex: opIdx, numeralIndex: numIdx } = action;

        if (
            !aiHand[opIdx] || aiHand[opIdx].type !== "Operator" ||
            !aiHand[numIdx] || aiHand[numIdx].type !== "Numeral"
        ) {
            turnBusy = false;
            return;
        }

        await displayPlayedCards("ai", [aiHand[opIdx], aiHand[numIdx]], [opIdx, numIdx]);
        await waitForUnpause();
        if (!matchActive) { turnBusy = false; return; }

        aiPendingBuffer.push({
            kind: "operator",
            operator: aiHand[opIdx],
            numeral: aiHand[numIdx]
        });
        aiHand[opIdx] = null;
        aiHand[numIdx] = null;

        broadcastState();
        completeMove("ai");
        return;
    }

    if (action.type === "play-fn") {
        const { index } = action;

        if (!aiHand[index] || aiHand[index].type !== "Function") {
            turnBusy = false;
            return;
        }

        await displayPlayedCards("ai", [aiHand[index]], [index]);
        await waitForUnpause();
        if (!matchActive) { turnBusy = false; return; }

        aiPendingBuffer.push({ kind: "function", card: aiHand[index] });
        aiHand[index] = null;

        broadcastState();
        completeMove("ai");
        return;
    }

    turnBusy = false;
}

// ── Guest — mirror the host's card-play animations ──

async function handleRemoteDiscard() {
    if (mpRole !== "guest") return;

    // 1. Tell the UI to run the exact single-player discard animation.
    isPlayingCard = true;
    const handElement = document.getElementById("player-hand");
    if (handElement) handElement.classList.add("turn-locked");

    selectedOperatorIndex = -1;
    clearOperatorSelection();
    activeHandCardIndex = -1;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const slots = document.querySelectorAll("#player-hand .hand-card");

    // Burn cards one by one (Exact same as single player)
    for (let i = 0; i < slots.length; i++) {
        if (!slots[i].classList.contains("empty-card")) {
            slots[i].classList.add("burning");
            if (!reducedMotion) await wait(80);
        }
    }
    if (!reducedMotion) await wait(350);

    // Clear them
    slots.forEach(slot => {
        slot.className = "hand-card";
        slot.innerHTML = `
            <div class="card-inner">
                ${createCardBack()}
                <div class="card-face card-face-front"></div>
            </div>
        `;
    });

    // Draw new ones
    const sequenceId = ++cardDealSequence;
    await dealPlayerHand(sequenceId, false, true);

    applySquareBlockToPlayerHand();
    if (handElement) handElement.classList.remove("turn-locked");
    isPlayingCard = false;
}

async function handleRemoteDealCards(msg) {
    if (mpRole !== "guest") return;
    await new Promise(r => setTimeout(r, 100)); 

    // Use the host's authoritative hand, not a local refill
    if (msg && Array.isArray(msg.guestHand)) {
        playerHand = msg.guestHand.map(c => c ? { ...c } : null);
    }

    const sequenceId = ++cardDealSequence;
    // Only fill empty slots — but skip the refill since we already have the hand
    await dealPlayerHand(sequenceId, true, false, true);
}

function handleRemotePlayed(msg) {
    console.log("[GUEST] Received played:", msg);
    if (mpRole !== "guest") return;
    if (!msg.owner || !msg.cards) return;

    const pileIndex = msg.pileIndex === 2 ? 2 : 1;

    // Host's "player" plays appear on the guest's opponent (right) side.
    // Host's "ai" plays appear on the guest's own (left) side.
    const mirroredOwner = msg.owner === "player" ? "ai" : "player";

    // Guest's own hand was already cleared in the guest branch of
    // playOperatorCombination / playFunctionCard, so displayPlayedCards
    // will fall back to the deck as the source position.
    displayPlayedCards(mirroredOwner, msg.cards, []);
}

function handleRemoteVaporize() {
    if (mpRole !== "guest") return;
    vaporizePlayedCards();
}

// ── Host broadcasts ─────────────────

function broadcastState() {
    if (mpRole !== "host") return;
    if (!mpConnectionOpen) return;

    sendToPeer({ type: "state", state: buildSerializableState() });
    if (!matchActive) sendToPeer({ type: "end" });
}

// ── Guest applies state ─────────────

function applyStateFromHost(hostState) {
    if (mpRole !== "guest") return;
    if (!hostState) return;

    mpApplyingRemoteState = true;

    playerHealth = hostState.aiHealth;
    aiHealth = hostState.playerHealth;

    playerDefence = hostState.aiDefence;
    aiDefence = hostState.playerDefence;

    playerDiscardsRemaining = hostState.aiDiscardsRemaining;
    aiDiscardsRemaining = hostState.playerDiscardsRemaining;

    playerHand = hostState.aiHand.map(c => (c ? { ...c } : null));
    aiHand = hostState.playerHand.map(() => null);

    const ps = hostState.aiStatus;
    const as = hostState.playerStatus;

    playerAttackBoostRounds       = ps.attackBoostRounds;
    playerDamageReductionRounds   = ps.damageReductionRounds;
    playerModuloActive            = ps.moduloActive;
    playerModuloNextTurn          = ps.moduloNextTurn;
    playerInfinityPending         = ps.infinityPending;
    playerInfinityActive          = ps.infinityActive;
    playerDerivativePending       = ps.derivativePending;
    playerDerivativeActive        = ps.derivativeActive;
    playerExtraMoveNextTurn       = ps.extraMoveNextTurn;
    playerInSquareTurn            = ps.inSquareTurn;
    playerMovesRemaining          = ps.movesRemaining;

    aiAttackBoostRounds           = as.attackBoostRounds;
    aiDamageReductionRounds       = as.damageReductionRounds;
    aiModuloActive                = as.moduloActive;
    aiModuloNextTurn              = as.moduloNextTurn;
    aiInfinityPending             = as.infinityPending;
    aiInfinityActive              = as.infinityActive;
    aiDerivativePending           = as.derivativePending;
    aiDerivativeActive            = as.derivativeActive;
    aiExtraMoveNextTurn           = as.extraMoveNextTurn;
    aiInSquareTurn                = as.inSquareTurn;
    aiMovesRemaining              = as.movesRemaining;

    currentTurn =
        hostState.currentTurn === "player" ? "ai" :
        hostState.currentTurn === "ai"     ? "player" : null;

    // Reset local play-lock — host state is authoritative
    isPlayingCard = false;
    selectedOperatorIndex = -1;
    activeHandCardIndex = -1;
    clearOperatorSelection();

    roundNumber = hostState.roundNumber;

    // Freeze the end time the moment we transition from active → inactive
    if (matchActive && !hostState.matchActive && !matchEndTime) {
        matchEndTime = Date.now();
    }

    matchActive = hostState.matchActive;

    if (hostState.guestStats) {
        playerDamageDealt  = hostState.guestStats.damageDealt  || 0;
        playerDamageTaken  = hostState.guestStats.damageTaken  || 0;
        playerHealingTotal = hostState.guestStats.healing      || 0;
        // Don't override playerCardsPlayed — the guest tracks it locally
    }

    updateHealthDisplay();
    renderDefenceShields();
    updateStatusIndicators();

    const roundDisplay = document.getElementById("round-number");
    if (roundDisplay) {
        roundDisplay.textContent = String(roundNumber).padStart(2, "0");
    }

    // Render the guest's hand. The host state is 100% authoritative.
    // Every slot must match playerHand[i] exactly — no exceptions.
    const handElement = document.getElementById("player-hand");
    if (handElement) {
        for (let i = 0; i < 6; i++) {
            const slot = handElement.querySelector(`.hand-card[data-index="${i}"]`);
            if (!slot) continue;

            const card = playerHand[i];
            const domSymbol = slot.querySelector(".card-main-symbol")?.textContent;
            const domType = slot.querySelector(".card-type-label")?.textContent;

            if (card) {
                // Only re-render if the DOM doesn't already show this exact card
                if (domSymbol !== card.symbol || domType !== card.type) {
                    renderPlayerCard(i, card);
                    slot.classList.add("dealt", "flipped");
                }
            } else {
                // Host says this slot is empty — make the DOM match
                if (!slot.classList.contains("empty-card")) {
                    clearPlayerCard(i);
                }
            }
        }
    }

    applySquareBlockToPlayerHand();

    // Reset the lock state based on whether it's actually their turn now
    isPlayingCard = false;
    selectedOperatorIndex = -1;

    if (handElement) {
        if (matchActive && currentTurn === "player") {
            handElement.classList.remove("turn-locked");
        } else {
            handElement.classList.add("turn-locked");
        }
    }

    renderDiscardPile();

    // Reconcile played cards — only draw if the pile is empty.
    // This prevents the state sync from wiping out an active fly animation.
    function drawPlayedIfEmpty(containerId, cards) {
        const container = document.getElementById(containerId);
        // If the container already has cards (from the fly animation), DO NOT WIPE IT.
        if (container && container.children.length === 0 && cards && cards.length > 0) {
            cards.forEach(card => {
                const el = document.createElement("div");
                el.className = "played-card flipped visible";
                el.innerHTML = `<div class="card-inner">${createCardBack()}${createCardFront(card)}</div>`;
                container.appendChild(el);
            });
        }
    }

    drawPlayedIfEmpty("ai-played-pile-1", hostState.playedCards?.playerPile1);
    drawPlayedIfEmpty("ai-played-pile-2", hostState.playedCards?.playerPile2);
    drawPlayedIfEmpty("player-played-pile-1", hostState.playedCards?.aiPile1);
    drawPlayedIfEmpty("player-played-pile-2", hostState.playedCards?.aiPile2);

    // Only show the end screen if HP is genuinely depleted
    if (!matchActive && !endScreenVisible &&
        (playerHealth <= 0 || aiHealth <= 0)) {
        setTimeout(() => { if (!endScreenVisible) showEndScreen(); }, 900);
    }

    mpApplyingRemoteState = false;
}

// ── Rematch ─────────────────────────

async function handleRematchStart(msg) {
    if (mpRole !== "guest") return;
    hideEndScreen();
    prepareGuestBattleScreen();
    applyStateFromHost(msg.state);
}

async function handleRematchRequest() {
    if (mpRole !== "host") return;
    hideEndScreen();
    await startOnlineMatchAsHost();
}

// ── Stats reset ─────────────────────

function resetOnlineStats() {
    playerDamageDealt  = 0;
    playerDamageTaken  = 0;
    playerHealingTotal = 0;
    playerCardsPlayed  = 0;
    matchStartTime = Date.now();
    matchEndTime   = null;
}

// ── Disconnect overlay ──────────────

function showDisconnectOverlay() {
    if (mpDisconnectOverlay) mpDisconnectOverlay.classList.remove("hidden");
}

function hideDisconnectOverlay() {
    if (mpDisconnectOverlay) mpDisconnectOverlay.classList.add("hidden");
}

// ── Event listeners ─────────────────

if (hostMatchButton) {
    hostMatchButton.addEventListener("click", startOnlineHost);
}

if (joinMatchButton) {
    joinMatchButton.addEventListener("click", () => {
        if (hostPanel) hostPanel.classList.add("hidden");
        if (joinPanel) joinPanel.classList.remove("hidden");
        if (mpRoomInput) { mpRoomInput.value = ""; mpRoomInput.focus(); }
    });
}

if (mpCopyButton) {
    mpCopyButton.addEventListener("click", copyRoomCode);
}

if (mpJoinForm) {
    mpJoinForm.addEventListener("submit", (e) => {
        e.preventDefault();

        const raw = (mpRoomInput.value || "").trim().toUpperCase().replace(/\s+/g, "");

        if (!raw) {
            mpRoomFeedback.textContent = "Please enter a room code.";
            mpRoomFeedback.style.color = "#e3b879";
            return;
        }

        if (!/^NUM-[A-HJ-NP-Z2-9]{6}$/.test(raw)) {
            mpRoomFeedback.textContent = "Invalid code. Room codes look like NUM-XXXXXX.";
            mpRoomFeedback.style.color = "#e38b9b";
            return;
        }

        startOnlineGuest(raw);
    });
}

if (mpDisconnectBack) {
    mpDisconnectBack.addEventListener("click", () => {
        hideDisconnectOverlay();
        destroyMultiplayer();
        showNumeraModeSelect();
    });
}

// ── Patch end-screen buttons for online ──

function wireOnlineEndScreen() {
    const rematchBtn = document.getElementById("end-screen-rematch");
    const menuBtn    = document.getElementById("end-screen-menu");
    if (!rematchBtn || !menuBtn) return;

    const newRematch = rematchBtn.cloneNode(true);
    const newMenu    = menuBtn.cloneNode(true);
    rematchBtn.replaceWith(newRematch);
    menuBtn.replaceWith(newMenu);

    newRematch.addEventListener("click", async () => {
        hideEndScreen();
        if (gameMode === "online-host") {
            if (mpConnectionOpen) {
                await startOnlineMatchAsHost();
                sendToPeer({ type: "rematch-start", state: buildSerializableState() });
            } else {
                showNumeraModeSelect();
            }
            return;
        }
        if (gameMode === "online-guest") {
            sendToPeer({ type: "request-rematch" });
            return;
        }
        initializeAIMatch();
    });

    newMenu.addEventListener("click", () => {
        hideEndScreen();
        if (gameMode === "online-host" && mpConnectionOpen) {
            sendToPeer({ type: "opponent-quit" });
        }
        destroyMultiplayer();
        showNumeraModeSelect();
    });
}

wireOnlineEndScreen();