// =====================================
// NUMERA — GAME LOGIC
// =====================================


// =====================================
// SCREEN ELEMENTS
// =====================================

const modeScreen = document.getElementById("numera-mode-screen");
const aiScreen = document.getElementById("numera-ai-screen");
const friendsScreen = document.getElementById("numera-friends-screen");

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


// =====================================
// QUIT CONFIRMATION
// =====================================

const quitConfirmationModal =
    document.getElementById("quit-confirmation-modal");

const confirmQuitButton =
    document.getElementById("confirm-quit-button");

const cancelQuitButton =
    document.getElementById("cancel-quit-button");


// =====================================
// RULES MODAL ELEMENTS
// =====================================

const matchRulesButton = document.getElementById("match-rules-button");
const rulesModal       = document.getElementById("rules-modal");
const closeRulesButton = document.getElementById("close-rules-modal");


// =====================================
// END SCREEN ELEMENTS
// =====================================

const endScreenModal     = document.getElementById("end-screen-modal");
const endScreenBox       = document.getElementById("end-screen-box");
const endScreenIcon      = document.getElementById("end-screen-icon");
const endScreenEyebrow   = document.getElementById("end-screen-eyebrow");
const endScreenTitle     = document.getElementById("end-screen-title");

const endPlayerHp        = document.getElementById("end-player-hp");
const endAiHp            = document.getElementById("end-ai-hp");
const endPlayerHpFill    = document.getElementById("end-player-hp-fill");
const endAiHpFill        = document.getElementById("end-ai-hp-fill");

const endStatDamageDealt = document.getElementById("end-stat-damage-dealt");
const endStatDamageTaken = document.getElementById("end-stat-damage-taken");
const endStatHealing     = document.getElementById("end-stat-healing");
const endStatCards       = document.getElementById("end-stat-cards");
const endStatDiscards    = document.getElementById("end-stat-discards");
const endStatDuration    = document.getElementById("end-stat-duration");

const endScreenRematchButton = document.getElementById("end-screen-rematch");
const endScreenMenuButton    = document.getElementById("end-screen-menu");


// =====================================
// GAME CONSTANTS AND STATE
// =====================================

const MAX_HEALTH = 100;

const PLAYER_STARTING_DEFENCE = 0.30;
const AI_STARTING_DEFENCE = 0.30;
const DEFENCE_LOSS_PER_DISCARD = 0.10;
const MAX_DISCARDS = 3;

let playerDefence = PLAYER_STARTING_DEFENCE;
let aiDefence = AI_STARTING_DEFENCE;

let playerDiscardsRemaining = MAX_DISCARDS;
let aiDiscardsRemaining = MAX_DISCARDS;

let playerHealth = MAX_HEALTH;
let aiHealth = MAX_HEALTH;

let playerHand = [];
let aiHand = [];

let selectedOperatorIndex = -1;
let activeHandCardIndex = -1;

let isPlayingCard = false;
let hasPlayedThisTurn = false;

let currentTurn = null;
let matchActive = false;
let turnBusy = false;

let roundNumber = 1;
let roundStarter = null;
let roundTurnsCompleted = 0;

let playerMovesRemaining = 1;
let aiMovesRemaining = 1;

let playerInSquareTurn = false;
let aiInSquareTurn = false;

let playerPileIndex = 1;
let aiPileIndex = 1;

let playerPendingBuffer = [];
let aiPendingBuffer = [];

let playerExtraMoveNextTurn = false;
let aiExtraMoveNextTurn = false;

let playerAttackBoostRounds = 0;
let aiAttackBoostRounds = 0;

let playerDamageReductionRounds = 0;
let aiDamageReductionRounds = 0;

let playerBuffAppliedThisTurn = false;
let aiBuffAppliedThisTurn = false;

let playerModuloNextTurn = false;
let playerModuloActive = false;

let aiModuloNextTurn = false;
let aiModuloActive = false;

let playerInfinityPending = false;
let playerInfinityActive = false;

let aiInfinityPending = false;
let aiInfinityActive = false;

let playerDerivativePending = false;
let playerDerivativeActive = false;
let aiDerivativePending = false;
let aiDerivativeActive = false;

let aiDiscardsUsedThisTurn = 0;

let aiPersonalityName = null;

let cardDealSequence = 0;
let activeFlyingCard = null;

let gamePaused = false;
let unpauseResolvers = [];

let gameMode = "ai";   // "ai" | "online-host" | "online-guest"

let playerDamageDealt  = 0;
let playerDamageTaken  = 0;
let playerHealingTotal = 0;
let playerCardsPlayed  = 0;

// Guest-side stat tracking (mirrored from host)
let aiHealingTotal = 0;
let aiCardsPlayed  = 0;

// Played-card tracking (for online state sync)
let playerPlayedPiles = { 1: [], 2: [] };
let aiPlayedPiles = { 1: [], 2: [] };

let matchStartTime = null;
let matchEndTime   = null;

let endScreenVisible = false;


// =====================================
// PAUSE HELPERS
// =====================================

function waitForUnpause() {
    if (!gamePaused) return Promise.resolve();
    return new Promise(resolve => unpauseResolvers.push(resolve));
}

function setGamePaused(paused) {
    if (gamePaused === paused) return;

    gamePaused = paused;
    document.body.classList.toggle("numera-paused", paused);

    const handElement = document.getElementById("player-hand");

    if (paused) {
        if (handElement) handElement.classList.add("turn-locked");
    } else {
        if (
            handElement &&
            currentTurn === "player" &&
            matchActive
        ) {
            handElement.classList.remove("turn-locked");
        }

        const resolvers = unpauseResolvers;
        unpauseResolvers = [];
        resolvers.forEach(r => r());
    }
}


// =====================================
// SQUARE BLOCK HELPERS
// =====================================

function applySquareBlockToPlayerHand() {
    const slots = document.querySelectorAll("#player-hand .hand-card");

    slots.forEach((slot, i) => {
        const card = playerHand[i];
        if (!card) {
            slot.classList.remove("square-blocked");
            return;
        }

        const isSquareCard =
            card.type === "Function" && card.symbol === "x²";

        if (isSquareCard && playerInSquareTurn) {
            slot.classList.add("square-blocked");
        } else {
            slot.classList.remove("square-blocked");
        }
    });
}


// =====================================
// CARD COLLECTIONS
// =====================================

const numeralCards = [
    { type: "Numeral", name: "Zero", symbol: "0" },
    { type: "Numeral", name: "One", symbol: "1" },
    { type: "Numeral", name: "Two", symbol: "2" },
    { type: "Numeral", name: "Three", symbol: "3" },
    { type: "Numeral", name: "Four", symbol: "4" },
    { type: "Numeral", name: "Five", symbol: "5" }
];

const operatorCards = [
    { type: "Operator", name: "Addition", symbol: "+" },
    { type: "Operator", name: "Subtraction", symbol: "−" },
    { type: "Operator", name: "Multiplication", symbol: "×" },
    { type: "Operator", name: "Division", symbol: "÷" }
];

const functionCards = [
    { type: "Function", name: "Absolute Value", symbol: "|x|" },
    { type: "Function", name: "Modulo", symbol: "%" },
    { type: "Function", name: "Square", symbol: "x²" },
    { type: "Function", name: "Infinity", symbol: "∞" },
    { type: "Function", name: "Derivative", symbol: "d/dx" }
];

const handCollections = [
    numeralCards,
    numeralCards,
    operatorCards,
    operatorCards,
    functionCards,
    functionCards
];


// =====================================
// CARD DRAWING
// =====================================

function drawRandomCard(collection) {
    const index = Math.floor(Math.random() * collection.length);
    return { ...collection[index] };
}

function drawInitialHand() {
    const hand = handCollections.map(collection =>
        drawRandomCard(collection)
    );

    hand[0] = drawRandomCard(numeralCards);
    hand[1] = drawRandomCard(numeralCards);

    hand.sort((a, b) => {
        if (a.type === "Numeral" && b.type === "Numeral") {
            return Number(a.symbol) - Number(b.symbol);
        }
        return 0;
    });

    const numerals = hand
        .filter(card => card.type === "Numeral")
        .sort((a, b) => Number(a.symbol) - Number(b.symbol));

    const operators = hand.filter(card => card.type === "Operator");
    const functions = hand.filter(card => card.type === "Function");

    return [...numerals, ...operators, ...functions];
}

function drawReplacementCard(index) {
    return drawRandomCard(handCollections[index]);
}

function refillHand(hand) {
    for (let i = 0; i < hand.length; i++) {
        if (hand[i] === null || hand[i] === undefined) {
            hand[i] = drawReplacementCard(i);
        }
    }

    if (hand === playerHand) {
        const numerals = hand
            .slice(0, 2)
            .sort((a, b) => Number(a.symbol) - Number(b.symbol));

        hand[0] = numerals[0];
        hand[1] = numerals[1];
    }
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

function createCardFront(card) {
    const typeClass = card.type.toLowerCase();

    return `
        <div class="card-face card-face-front ${typeClass}-card">
            <span class="card-type-label">${card.type}</span>
            <span class="card-main-symbol">${card.symbol}</span>
            <span class="card-name-label">${card.name}</span>
        </div>
    `;
}


// =====================================
// HEALTH DISPLAY
// =====================================

function updateHealthDisplay() {
    const playerHealthText = document.getElementById("player-health-text");
    const aiHealthText     = document.getElementById("ai-health-text");
    const playerHealthBar  = document.getElementById("player-health-bar");
    const aiHealthBar      = document.getElementById("ai-health-bar");

    if (playerHealthText) {
        playerHealthText.textContent = `${playerHealth} / ${MAX_HEALTH}`;
    }
    if (aiHealthText) {
        aiHealthText.textContent = `${aiHealth} / ${MAX_HEALTH}`;
    }
    if (playerHealthBar) {
        playerHealthBar.style.width = `${playerHealth / MAX_HEALTH * 100}%`;
    }
    if (aiHealthBar) {
        aiHealthBar.style.width = `${aiHealth / MAX_HEALTH * 100}%`;
    }
}

function healPlayer(amount) {
    const previousHealth = playerHealth;
    playerHealth = Math.min(MAX_HEALTH, playerHealth + amount);
    const actualHeal = playerHealth - previousHealth;
    playerHealingTotal += actualHeal;
    updateHealthDisplay();
    return actualHeal;
}

function healAI(amount) {
    const previousHealth = aiHealth;
    aiHealth = Math.min(MAX_HEALTH, aiHealth + amount);
    const actualHeal = aiHealth - previousHealth;
    aiHealingTotal += actualHeal;
    updateHealthDisplay();
    return actualHeal;
}


// =====================================
// DEFENCE SHIELDS
// =====================================

const DEFENCE_SHIELD_SVG = `
    <svg viewBox="0 0 24 24" fill="none"
         stroke="currentColor" stroke-width="2"
         stroke-linecap="round" stroke-linejoin="round">
        <path d="M12 2L4 5v6c0 5 3.5 9 8 11 4.5-2 8-6 8-11V5l-8-3z"/>
    </svg>
`;

function createDefenceShieldContainers() {
    const playerHealthDetails = document.querySelector(
        ".human-player .health-details"
    );
    const aiHealthDetails = document.querySelector(
        ".opponent-player .health-details"
    );

    if (
        playerHealthDetails &&
        !document.getElementById("player-defence-shields")
    ) {
        const container = document.createElement("div");
        container.id = "player-defence-shields";
        container.className = "defence-shields";
        playerHealthDetails.appendChild(container);
    }

    if (
        aiHealthDetails &&
        !document.getElementById("ai-defence-shields")
    ) {
        const container = document.createElement("div");
        container.id = "ai-defence-shields";
        container.className = "defence-shields";
        aiHealthDetails.appendChild(container);
    }

    renderDefenceShields();
}

function renderDefenceShields() {
    renderDefenceShieldContainer("player-defence-shields", playerDefence);
    renderDefenceShieldContainer("ai-defence-shields", aiDefence);
}

function renderDefenceShieldContainer(containerId, defence) {
    const container = document.getElementById(containerId);
    if (!container) return;

    const totalShields = 3;
    const activeShields = Math.round(defence * 10);

    if (container.children.length === 0) {
        for (let i = 0; i < totalShields; i++) {
            const shield = document.createElement("div");
            shield.className = "defence-shield";
            shield.dataset.state = "active";
            shield.innerHTML = DEFENCE_SHIELD_SVG;
            container.appendChild(shield);
        }
    }

    const shields = container.querySelectorAll(".defence-shield");

    shields.forEach((shield, i) => {
        const shouldBeActive = i >= (totalShields - activeShields);
        const state = shield.dataset.state || "active";

        if (shouldBeActive) {
            if (state === "active") {
                shield.classList.add("active");
                shield.classList.remove("broken", "breaking");
            } else {
                shield.classList.remove("breaking", "broken");
                shield.classList.add("active");
                shield.dataset.state = "active";
            }
            return;
        }

        if (state === "active") {
            shield.classList.remove("active");
            shield.classList.add("breaking");
            shield.dataset.state = "breaking";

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
                if (event.animationName === "shield-break") {
                    finishBreak();
                }
            });

            setTimeout(finishBreak, 900);
        } else if (state === "broken") {
            shield.classList.add("broken");
            shield.classList.remove("active", "breaking");
        }
    });
}


// =====================================
// DAMAGE CALCULATIONS
// =====================================

function damageAI(baseDamage) {
    if (aiInfinityActive) {
        console.log("AI Infinity nullified the incoming attack.");
        return 0;
    }

    const attackMultiplier = playerAttackBoostRounds > 0 ? 2 : 1;
    const debuffMultiplier = playerDamageReductionRounds > 0 ? 0.5 : 1;

    const modifiedDamage = baseDamage * attackMultiplier * debuffMultiplier;
    const actualDamage = Math.round(modifiedDamage * (1 - aiDefence));

    const previousHealth = aiHealth;
    aiHealth = Math.max(0, aiHealth - actualDamage);
    const actualDamageDealt = previousHealth - aiHealth;

    playerDamageDealt += actualDamageDealt;

    if (playerModuloActive && actualDamageDealt > 0) {
        const healing = Math.floor(actualDamageDealt * 0.25);
        const actualHealing = healPlayer(healing);
        playerModuloActive = false;
        console.log(`Player Lifesteal: recovered ${actualHealing} HP.`);
        updateStatusIndicators();
    } else {
        updateHealthDisplay();
    }

    return actualDamageDealt;
}

function damagePlayer(baseDamage) {
    if (playerInfinityActive) {
        console.log("Player Infinity nullified the incoming attack.");
        return 0;
    }

    const attackMultiplier = aiAttackBoostRounds > 0 ? 2 : 1;
    const debuffMultiplier = aiDamageReductionRounds > 0 ? 0.5 : 1;

    const modifiedDamage = baseDamage * attackMultiplier * debuffMultiplier;
    const actualDamage = Math.round(modifiedDamage * (1 - playerDefence));

    const previousHealth = playerHealth;
    playerHealth = Math.max(0, playerHealth - actualDamage);
    const actualDamageDealt = previousHealth - playerHealth;

    playerDamageTaken += actualDamageDealt;

    if (aiModuloActive && actualDamageDealt > 0) {
        const healing = Math.floor(actualDamageDealt * 0.25);
        const actualHealing = healAI(healing);
        aiModuloActive = false;
        console.log(`AI Lifesteal: recovered ${actualHealing} HP.`);
        updateStatusIndicators();
    } else {
        updateHealthDisplay();
    }

    return actualDamageDealt;
}


// =====================================
// STATUS INDICATORS
// =====================================

function installStatusStyles() {
    if (document.getElementById("numera-status-styles")) return;

    const style = document.createElement("style");
    style.id = "numera-status-styles";

    style.textContent = `
        .player-name-group {
            display: flex;
            align-items: center;
            flex-wrap: wrap;
            gap: 9px;
            min-width: 0;
        }

        .player-name-group h2 { flex: 0 0 auto; }

        .numera-status-effects {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            gap: 6px;
            min-height: 0;
        }

        .numera-status-effects:empty { display: none; }

        .numera-status {
            display: inline-flex;
            align-items: center;
            gap: 5px;
            padding: 4px 8px;
            border-radius: 5px;
            font-size: 9px;
            font-weight: 700;
            letter-spacing: 0.5px;
            white-space: nowrap;
        }

        .numera-status.buff {
            color: #9be6ae;
            background: #214b3444;
            border: 1px solid #5ac47a66;
        }

        .numera-status.debuff {
            color: #f19ba5;
            background: #542b3544;
            border: 1px solid #e36d7b66;
        }

        .numera-status.lifesteal {
            color: #9be6ae;
            background: #214b3444;
            border: 1px solid #5ac47a88;
        }

        body.numera-paused *,
        body.numera-paused *::before,
        body.numera-paused *::after {
            animation-play-state: paused !important;
        }

        body.numera-paused .quit-confirmation-overlay,
        body.numera-paused .quit-confirmation-overlay *,
        body.numera-paused .quit-confirmation-overlay *::before,
        body.numera-paused .quit-confirmation-overlay *::after,
        body.numera-paused .end-screen-overlay,
        body.numera-paused .end-screen-overlay *,
        body.numera-paused .end-screen-overlay *::before,
        body.numera-paused .end-screen-overlay *::after,
        body.numera-paused .modal-overlay,
        body.numera-paused .modal-overlay *,
        body.numera-paused .modal-overlay *::before,
        body.numera-paused .modal-overlay *::after,
        body.numera-paused .mp-disconnect-overlay,
        body.numera-paused .mp-disconnect-overlay *,
        body.numera-paused .mp-disconnect-overlay *::before,
        body.numera-paused .mp-disconnect-overlay *::after {
            animation-play-state: running !important;
        }

        .defence-shields {
            display: flex;
            justify-content: flex-end;
            align-items: center;
            gap: 5px;
            margin-top: 8px;
        }

        .defence-shield {
            position: relative;
            width: 15px;
            height: 15px;
            transition:
                color 0.35s ease,
                opacity 0.35s ease,
                filter 0.35s ease,
                transform 0.35s ease;
        }

        .defence-shield svg {
            width: 100%;
            height: 100%;
            display: block;
        }

        .defence-shield.active {
            color: #8cc8ff;
            opacity: 1;
            filter: drop-shadow(0 0 4px #8cc8ff99);
            transform: scale(1);
        }

        .defence-shields.infinity-active .defence-shield.active {
            animation: shield-infinity-pulse 1.2s ease-in-out infinite;
        }

        @keyframes shield-infinity-pulse {
            0%, 100% {
                color: #ffcc44;
                filter: drop-shadow(0 0 6px #ffcc44aa);
                transform: scale(1);
            }
            50% {
                color: #ffe680;
                filter: drop-shadow(0 0 14px #ffe680dd);
                transform: scale(1.08);
            }
        }

        .defence-shield.broken {
            color: #3a3e4a;
            opacity: 0.55;
            filter: none;
            transform: scale(0.9);
        }

        .defence-shield.breaking {
            transition: none;
            animation: shield-break 0.6s cubic-bezier(0.4, 0, 0.2, 1) forwards;
        }

        .defence-shield.breaking::after {
            content: "";
            position: absolute;
            inset: -4px;
            border: 2px solid #ff9090;
            border-radius: 50%;
            opacity: 0.9;
            pointer-events: none;
            animation: shield-shockwave 0.6s ease-out forwards;
        }

        @keyframes shield-break {
            0%   { color: #8cc8ff; opacity: 1; filter: drop-shadow(0 0 4px #8cc8ff99); transform: translateX(0) rotate(0) scale(1); }
            15%  { transform: translateX(-2px) rotate(-10deg) scale(1.08); filter: drop-shadow(0 0 6px #8cc8ffcc); }
            30%  { transform: translateX(2px) rotate(10deg) scale(1.08); color: #c8b8ff; filter: drop-shadow(0 0 8px #c8b8ffcc); }
            45%  { transform: translateX(-2px) rotate(-8deg) scale(1.04); color: #ffb0b0; filter: drop-shadow(0 0 10px #ff8080); }
            60%  { transform: translateX(1px) rotate(6deg) scale(0.98); color: #ff8080; opacity: 0.9; filter: drop-shadow(0 0 12px #ff4040); }
            100% { color: #3a3e4a; opacity: 0.55; filter: none; transform: scale(0.9); }
        }

        @keyframes shield-shockwave {
            0%   { transform: scale(0.6); opacity: 0.9; border-width: 2px; border-color: #ff9090; }
            60%  { opacity: 0.5; border-color: #ff6060; }
            100% { transform: scale(2.2); opacity: 0; border-width: 0; border-color: transparent; }
        }

        .played-card {
            position: absolute;
            flex-shrink: 0;
        }

        .played-card.vaporizing {
            animation: numera-vaporize 0.65s ease forwards;
        }

        @keyframes numera-vaporize {
            0%   { opacity: 1; filter: blur(0); transform: scale(1) rotate(0); }
            45%  { opacity: 0.7; filter: blur(2px); transform: scale(1.08) rotate(5deg); }
            100% { opacity: 0; filter: blur(9px); transform: scale(0.25) rotate(18deg); }
        }

        .numera-center-deck {
            position: relative;
            display: flex;
            flex-direction: column;
            align-items: center;
        }

        .played-card .card-inner { position: absolute; inset: 0; }
        .played-card.flipped .card-inner { transform: rotateY(180deg); }
        .played-card .card-face { padding: 10px 5px; }

        @media (max-width: 600px) {
            .numera-status { font-size: 8px; padding: 3px 6px; }
            .player-name-group { gap: 7px; }
            .played-card .card-face { padding: 7px 3px; }
            .defence-shield { width: 13px; height: 13px; }
        }
    `;

    document.head.appendChild(style);
}

function createStatusContainers() {
    installStatusStyles();

    const playerName = document.querySelector(
        ".human-player .player-details > div:last-child"
    );
    const aiName = document.querySelector(
        ".opponent-player .player-details > div:last-child"
    );

    if (playerName) {
        playerName.classList.add("player-name-group");

        if (!document.getElementById("player-status-effects")) {
            const status = document.createElement("div");
            status.id = "player-status-effects";
            status.className = "numera-status-effects";
            playerName.appendChild(status);
        }
    }

    if (aiName) {
        aiName.classList.add("player-name-group");

        if (!document.getElementById("ai-status-effects")) {
            const status = document.createElement("div");
            status.id = "ai-status-effects";
            status.className = "numera-status-effects";
            aiName.appendChild(status);
        }
    }

    updateStatusIndicators();
}

function updateStatusIndicators() {
    const playerStatus = document.getElementById("player-status-effects");
    const aiStatus     = document.getElementById("ai-status-effects");

    if (playerStatus) {
        playerStatus.innerHTML = "";

        if (playerAttackBoostRounds > 0) {
            playerStatus.innerHTML += `
                <span class="numera-status buff">
                    Double Damage ×${playerAttackBoostRounds}
                </span>
            `;
        }

        if (playerDamageReductionRounds > 0) {
            playerStatus.innerHTML += `
                <span class="numera-status debuff">
                    Half Damage ×${playerDamageReductionRounds}
                </span>
            `;
        }

        if (playerModuloActive || playerModuloNextTurn) {
            playerStatus.innerHTML += `
                <span class="numera-status lifesteal">
                    Lifesteal
                </span>
            `;
        }

        if (playerInfinityPending || playerInfinityActive) {
            playerStatus.innerHTML += `
                <span class="numera-status buff">
                    Infinity
                </span>
            `;
        }

        if (aiDerivativePending || aiDerivativeActive) {
            playerStatus.innerHTML += `
                <span class="numera-status debuff">
                    Derivative
                </span>
            `;
        }

        if (playerExtraMoveNextTurn) {
            playerStatus.innerHTML += `
                <span class="numera-status buff">
                    Double Turn
                </span>
            `;
        }
    }

    if (aiStatus) {
        aiStatus.innerHTML = "";

        if (aiAttackBoostRounds > 0) {
            aiStatus.innerHTML += `
                <span class="numera-status buff">
                    Double Damage ×${aiAttackBoostRounds}
                </span>
            `;
        }

        if (aiDamageReductionRounds > 0) {
            aiStatus.innerHTML += `
                <span class="numera-status debuff">
                    Half Damage ×${aiDamageReductionRounds}
                </span>
            `;
        }

        if (aiModuloActive || aiModuloNextTurn) {
            aiStatus.innerHTML += `
                <span class="numera-status lifesteal">
                    Lifesteal
                </span>
            `;
        }

        if (aiInfinityPending || aiInfinityActive) {
            aiStatus.innerHTML += `
                <span class="numera-status buff">
                    Infinity
                </span>
            `;
        }

        if (playerDerivativePending || playerDerivativeActive) {
            aiStatus.innerHTML += `
                <span class="numera-status debuff">
                    Derivative
                </span>
            `;
        }

        if (aiExtraMoveNextTurn) {
            aiStatus.innerHTML += `
                <span class="numera-status buff">
                    Double Turn
                </span>
            `;
        }
    }
}


// =====================================
// OPERATOR EFFECTS
// =====================================

function resolveOpposingOperatorEffects(effectOwner, effectType, rounds) {
    if (rounds <= 0) return;

    let affectedPlayer;
    let opposingRounds;
    let incomingEffectName;
    let opposingEffectName;

    if (effectType === "multiplication") {
        affectedPlayer = effectOwner;
        opposingRounds = affectedPlayer === "player"
            ? playerDamageReductionRounds
            : aiDamageReductionRounds;
        incomingEffectName = "Double Damage";
        opposingEffectName = "Half Damage";
    } else {
        affectedPlayer = effectOwner === "player" ? "ai" : "player";
        opposingRounds = affectedPlayer === "player"
            ? playerAttackBoostRounds
            : aiAttackBoostRounds;
        incomingEffectName = "Half Damage";
        opposingEffectName = "Double Damage";
    }

    if (opposingRounds <= 0) {
        if (effectType === "multiplication") {
            if (affectedPlayer === "player") {
                playerAttackBoostRounds = rounds;
            } else {
                aiAttackBoostRounds = rounds;
            }
        } else {
            if (affectedPlayer === "player") {
                playerDamageReductionRounds = rounds;
            } else {
                aiDamageReductionRounds = rounds;
            }
        }

        updateStatusIndicators();
        console.log(`${affectedPlayer}: ${incomingEffectName} activated for ${rounds} rounds.`);
        return;
    }

    const difference = Math.abs(rounds - opposingRounds);

    if (rounds === opposingRounds) {
        if (affectedPlayer === "player") {
            playerAttackBoostRounds = 0;
            playerDamageReductionRounds = 0;
        } else {
            aiAttackBoostRounds = 0;
            aiDamageReductionRounds = 0;
        }
        console.log(`${affectedPlayer}: ${incomingEffectName} and ${opposingEffectName} cancelled each other out.`);
    } else if (rounds > opposingRounds) {
        if (affectedPlayer === "player") {
            playerAttackBoostRounds = effectType === "multiplication" ? difference : 0;
            playerDamageReductionRounds = effectType === "division" ? difference : 0;
        } else {
            aiAttackBoostRounds = effectType === "multiplication" ? difference : 0;
            aiDamageReductionRounds = effectType === "division" ? difference : 0;
        }
        console.log(`${affectedPlayer}: ${incomingEffectName} overpowered ${opposingEffectName}. ${incomingEffectName} remains for ${difference} rounds.`);
    } else {
        if (affectedPlayer === "player") {
            playerAttackBoostRounds = effectType === "division" ? difference : 0;
            playerDamageReductionRounds = effectType === "multiplication" ? difference : 0;
        } else {
            aiAttackBoostRounds = effectType === "division" ? difference : 0;
            aiDamageReductionRounds = effectType === "multiplication" ? difference : 0;
        }
        console.log(`${affectedPlayer}: ${opposingEffectName} resisted ${incomingEffectName}. ${opposingEffectName} remains for ${difference} rounds.`);
    }

    updateStatusIndicators();
}

function applyMultiplicationEffect(owner, rounds) {
    if (rounds <= 0) return;

    resolveOpposingOperatorEffects(owner, "multiplication", rounds);

    if (owner === "player" && playerAttackBoostRounds > 0) {
        playerBuffAppliedThisTurn = true;
    } else if (owner === "ai" && aiAttackBoostRounds > 0) {
        aiBuffAppliedThisTurn = true;
    }
}

function applyDivisionEffect(source, rounds) {
    if (rounds <= 0) return;
    resolveOpposingOperatorEffects(source, "division", rounds);
}


// =====================================
// FUNCTION EFFECTS
// =====================================

function resolveFunctionEffect(owner, functionCard, duringSquareTurn = false) {
    const isPlayer = owner === "player";

    switch (functionCard.symbol) {
        case "|x|": {
            const hadDamageDebuff = isPlayer
                ? playerDamageReductionRounds > 0
                : aiDamageReductionRounds > 0;

            const hadDerivativeDebuff = isPlayer
                ? (aiDerivativeActive || aiDerivativePending)
                : (playerDerivativeActive || playerDerivativePending);

            if (isPlayer) {
                playerDamageReductionRounds = 0;
                aiDerivativeActive = false;
                aiDerivativePending = false;
            } else {
                aiDamageReductionRounds = 0;
                playerDerivativeActive = false;
                playerDerivativePending = false;
            }

            updateStatusIndicators();

            if (hadDamageDebuff || hadDerivativeDebuff) {
                const cleared = [
                    hadDamageDebuff ? "Half Damage" : null,
                    hadDerivativeDebuff ? "Derivative" : null
                ].filter(Boolean).join(" and ");
                console.log(`${owner}: Absolute Value removed ${cleared}.`);
            } else {
                console.log(`${owner}: Absolute Value found no active debuffs.`);
            }
            break;
        }

        case "%": {
            if (duringSquareTurn) {
                if (isPlayer) {
                    playerModuloActive = true;
                } else {
                    aiModuloActive = true;
                }
                updateStatusIndicators();
                console.log(`${owner}: Modulo activated for this turn.`);
            } else {
                if (isPlayer) {
                    playerModuloNextTurn = true;
                } else {
                    aiModuloNextTurn = true;
                }
                updateStatusIndicators();
                console.log(`${owner}: Modulo scheduled for the next turn.`);
            }
            break;
        }

        case "x²": {
            if (duringSquareTurn) {
                console.log(`${owner}: Cannot chain Square during a Square turn.`);
                break;
            }
            if (isPlayer) {
                playerExtraMoveNextTurn = true;
            } else {
                aiExtraMoveNextTurn = true;
            }
            console.log(`${owner}: Square grants two moves on the next turn.`);
            break;
        }

        case "∞": {
            if (isPlayer) {
                playerInfinityPending = true;
            } else {
                aiInfinityPending = true;
            }
            console.log(`${owner}: Infinity activated. The opponent's next turn will be completely nullified.`);
            break;
        }

        case "d/dx": {
            if (isPlayer) {
                playerDerivativePending = true;
            } else {
                aiDerivativePending = true;
            }
            console.log(`${owner}: Derivative activated. Enemy numerals will be zeroed next turn.`);
            break;
        }

        default:
            console.warn(`Unknown Function: ${functionCard.symbol}`);
    }

    updateStatusIndicators();
}


// =====================================
// BUFFERED TURN RESOLVER
// =====================================

function resolveBufferedTurn(owner) {
    const buffer = owner === "player"
        ? playerPendingBuffer
        : aiPendingBuffer;

    if (buffer.length === 0) return;

    let ownerNumeralsZeroed = owner === "player"
        ? aiDerivativeActive
        : playerDerivativeActive;

    let effectiveBuffer = ownerNumeralsZeroed
        ? buffer.map(b => b.kind === "operator"
            ? { ...b, numeral: { ...b.numeral, symbol: "0" } }
            : b)
        : buffer;

    const duringSquareTurn = buffer.length > 1;

    const functions = effectiveBuffer.filter(b => b.kind === "function");

    for (const play of functions) {
        if (!matchActive) break;
        resolveFunctionEffect(owner, play.card, duringSquareTurn);
    }

    if (!matchActive) {
        buffer.length = 0;
        return;
    }

    ownerNumeralsZeroed = owner === "player"
        ? aiDerivativeActive
        : playerDerivativeActive;

    if (!ownerNumeralsZeroed) {
        effectiveBuffer = buffer;
    }

    const multiplications = effectiveBuffer.filter(
        b => b.kind === "operator" && b.operator.symbol === "×"
    );
    const divisions = effectiveBuffer.filter(
        b => b.kind === "operator" && b.operator.symbol === "÷"
    );

    if (multiplications.length > 0) {
        let bestN = 0;
        for (const m of multiplications) {
            const n = Number(m.numeral.symbol);
            if (n > bestN) bestN = n;
        }
        if (bestN > 0) {
            applyMultiplicationEffect(owner, bestN);
        } else {
            console.log(`${owner}: Multiplication by zero has no effect.`);
        }
    }

    if (divisions.length > 0) {
        let hasZero = false;
        let bestN = 0;
        for (const d of divisions) {
            const n = Number(d.numeral.symbol);
            if (n === 0) hasZero = true;
            if (n > bestN) bestN = n;
        }

        if (hasZero) {
            if (ownerNumeralsZeroed) {
                console.log(`${owner}: Division zeroed by d/dx — no effect.`);
            } else {
                if (owner === "player") {
                    playerInfinityPending = true;
                    console.log("Division by zero triggered Infinity! The AI's next turn will be nullified.");
                } else {
                    aiInfinityPending = true;
                    console.log("AI Division by zero triggered Infinity! Your next turn will be nullified.");
                }
                updateStatusIndicators();
            }
        }

        if (bestN > 0) {
            applyDivisionEffect(owner, bestN);
        }
    }

    const subtractions = effectiveBuffer.filter(
        b => b.kind === "operator" && b.operator.symbol === "−"
    );
    const additions = effectiveBuffer.filter(
        b => b.kind === "operator" && b.operator.symbol === "+"
    );

    if (subtractions.length > 0) {
        let bestN = 0;
        for (const s of subtractions) {
            const n = Number(s.numeral.symbol);
            if (n > bestN) bestN = n;
        }
        const baseDamage = 5 * (bestN + 1);
        if (owner === "player") {
            console.log(`Subtraction: dealt ${damageAI(baseDamage)} damage.`);
        } else {
            console.log(`AI Subtraction: dealt ${damagePlayer(baseDamage)} damage.`);
        }
        updateHealthDisplay();

        if (checkMatchEnd()) {
            buffer.length = 0;
            return;
        }
    }

    if (additions.length > 0) {
        let bestN = 0;
        for (const a of additions) {
            const n = Number(a.numeral.symbol);
            if (n > bestN) bestN = n;
        }
        const healAmount = 5 * (bestN + 1);
        if (owner === "player") {
            console.log(`Addition: healed ${healPlayer(healAmount)} HP.`);
        } else {
            console.log(`AI Addition: healed ${healAI(healAmount)} HP.`);
        }
        updateHealthDisplay();
    }

    buffer.length = 0;
}


// =====================================
// OPERATOR EFFECT TURN MANAGEMENT
// =====================================

function advanceOperatorEffects(owner) {
    if (owner === "player") {
        if (playerAttackBoostRounds > 0) {
            if (playerBuffAppliedThisTurn) {
                playerBuffAppliedThisTurn = false;
            } else {
                playerAttackBoostRounds--;
            }
        } else {
            playerBuffAppliedThisTurn = false;
        }

        if (playerDamageReductionRounds > 0) {
            playerDamageReductionRounds--;
        }
    } else if (owner === "ai") {
        if (aiAttackBoostRounds > 0) {
            if (aiBuffAppliedThisTurn) {
                aiBuffAppliedThisTurn = false;
            } else {
                aiAttackBoostRounds--;
            }
        } else {
            aiBuffAppliedThisTurn = false;
        }

        if (aiDamageReductionRounds > 0) {
            aiDamageReductionRounds--;
        }
    }

    updateStatusIndicators();
}


// =====================================
// INFINITY / DERIVATIVE TURN MANAGEMENT
// =====================================

function activateInfinityForTurn(owner) {
    if (owner === "ai") {
        playerInfinityActive = playerInfinityPending;
        playerInfinityPending = false;

        if (playerInfinityActive) {
            const el = document.getElementById("player-defence-shields");
            if (el) el.classList.add("infinity-active");
            console.log("Player Infinity is active. AI attacks are nullified this turn.");
        }
    } else if (owner === "player") {
        aiInfinityActive = aiInfinityPending;
        aiInfinityPending = false;

        if (aiInfinityActive) {
            const el = document.getElementById("ai-defence-shields");
            if (el) el.classList.add("infinity-active");
            console.log("AI Infinity is active. Player attacks are nullified this turn.");
        }
    }

    updateStatusIndicators();
}

function endInfinityTurn(owner) {
    if (owner === "ai") {
        if (playerInfinityActive) {
            const el = document.getElementById("player-defence-shields");
            if (el) el.classList.remove("infinity-active");
            console.log("Player Infinity has expired.");
        }
        playerInfinityActive = false;
    } else if (owner === "player") {
        if (aiInfinityActive) {
            const el = document.getElementById("ai-defence-shields");
            if (el) el.classList.remove("infinity-active");
            console.log("AI Infinity has expired.");
        }
        aiInfinityActive = false;
    }

    updateStatusIndicators();
}

function activateDerivativeForTurn(owner) {
    if (owner === "ai") {
        playerDerivativeActive = playerDerivativePending;
        playerDerivativePending = false;
        if (playerDerivativeActive) {
            console.log("Player's d/dx is active. AI numerals zeroed this turn.");
        }
    } else if (owner === "player") {
        aiDerivativeActive = aiDerivativePending;
        aiDerivativePending = false;
        if (aiDerivativeActive) {
            console.log("AI's d/dx is active. Your numerals zeroed this turn.");
        }
    }

    updateStatusIndicators();
}

function endDerivativeTurn(owner) {
    if (owner === "ai") {
        if (playerDerivativeActive) {
            console.log("Player's d/dx has expired.");
        }
        playerDerivativeActive = false;
    } else if (owner === "player") {
        if (aiDerivativeActive) {
            console.log("AI's d/dx has expired.");
        }
        aiDerivativeActive = false;
    }

    updateStatusIndicators();
}


// =====================================
// MODULO TURN MANAGEMENT
// =====================================

function activateModulo(owner) {
    if (owner === "player") {
        playerModuloActive = playerModuloActive || playerModuloNextTurn;
        playerModuloNextTurn = false;
    } else {
        aiModuloActive = aiModuloActive || aiModuloNextTurn;
        aiModuloNextTurn = false;
    }

    if (
        (owner === "player" && playerModuloActive) ||
        (owner === "ai" && aiModuloActive)
    ) {
        console.log(`${owner}: Modulo activated for this turn.`);
    }

    updateStatusIndicators();
}

function endModuloTurn() {
    updateStatusIndicators();
}


// =====================================
// CARD DEALING STYLES
// =====================================

function installCardDealStyles() {
    if (document.getElementById("numera-card-deal-styles")) return;

    const style = document.createElement("style");
    style.id = "numera-card-deal-styles";

    style.textContent = `
        .battle-arena {
            display: flex;
            flex-direction: column;
            align-items: center;
            min-height: 260px;
            padding-bottom: 20px;
        }

        .battle-arena .arena-versus,
        .battle-arena .battle-status {
            display: none !important;
        }

        .arena-card-row {
            width: 100%;
            display: grid;
            grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
            justify-items: center;
            align-items: center;
            gap: 18px;
            margin-top: 22px;
            position: relative;
            z-index: 5;
        }

        .numera-deck-stack {
            position: relative;
            width: 88px;
            height: 125px;
        }

        .numera-deck-layer {
            position: absolute;
            inset: 0;
            border: 1px solid #7256a7;
            border-radius: 9px;
            background: #30264b;
        }

        .numera-deck-layer:nth-child(1) { transform: translate(7px, 7px); opacity: 0.75; }
        .numera-deck-layer:nth-child(2) { transform: translate(4px, 4px); opacity: 0.9; }

        .numera-deck-top {
            position: absolute;
            inset: 0;
            display: flex;
            justify-content: center;
            align-items: center;
            border: 1px solid #a786ff;
            border-radius: 9px;
            background: radial-gradient(ellipse at center, #443064, #28213f 65%, #1b1a2c);
            box-shadow: 0 8px 20px #00000066;
            overflow: hidden;
        }

        .numera-deck-top::before {
            content: "";
            position: absolute;
            inset: 7px;
            border: 1px solid #a786ff66;
            border-radius: 5px;
        }

        .numera-deck-top::after {
            content: "";
            position: absolute;
            inset: 0;
            background-image: linear-gradient(45deg, transparent 48%, #ffffff08 49%, #ffffff08 51%, transparent 52%);
            background-size: 13px 13px;
        }

        .deck-sigma {
            position: relative;
            z-index: 1;
            color: #c6aaff;
            font-size: 43px;
            font-weight: 900;
            text-shadow: 0 0 18px #b89aff99;
        }

        .played-card-area {
            width: 100%;
            height: 260px;
            display: flex;
            flex-direction: row;
            justify-content: center;
            align-items: center;
            gap: 8px;
            flex: none;
            min-width: 0;
            position: relative;
        }

        .played-pile {
            position: relative;
            width: 116px;
            height: 135px;
            flex: 0 0 116px;
        }

        .played-pile:empty { display: none; }

        .played-card {
            width: 88px;
            height: 125px;
            flex: 0 0 125px;
            opacity: 0;
            border-radius: 9px;
            box-shadow: 0 8px 20px #00000055;
        }

        .played-card.visible { opacity: 1; }
        .played-card:nth-child(1) { left: 0; top: 0; z-index: 2; }
        .played-card:nth-child(2) { left: 28px; top: 10px; z-index: 1; }

        .played-card:only-child {
            left: 50%;
            top: 50%;
            transform: translate(-50%, -50%);
            z-index: 2;
        }

        .match-placeholder.card-deal-placeholder {
            min-height: 205px;
            margin-top: 25px;
            padding: 22px 15px 30px;
            border: 1px solid #45405e;
            border-radius: 11px;
            background: linear-gradient(145deg, #1c1b2b, #171925);
            display: block;
            overflow: visible;
        }

        .hand-discard-row {
            display: flex;
            justify-content: space-between;
            align-items: center;
            gap: 24px;
            width: 100%;
            max-width: 900px;
            margin: 0 auto;
            padding: 0 20px;
        }

        .hand-block {
            flex: 1 1 auto;
            min-width: 0;
            display: flex;
            flex-direction: column;
            align-items: center;
        }

        .discard-block {
            flex: 0 0 auto;
            display: flex;
            flex-direction: column;
            align-items: center;
            min-width: 90px;
        }

        .hand-label {
            color: #b89aff;
            font-size: 10px;
            font-weight: bold;
            letter-spacing: 2px;
            text-align: center;
            margin-bottom: 14px;
        }

        .discard-block .hand-label { color: #e0b878; }

        .player-hand {
            --hand-card-width: clamp(72px, 10vw, 100px);
            --hand-card-peek: 30px;
            position: relative;
            width: fit-content;
            max-width: 100%;
            display: flex;
            justify-content: center;
            align-items: flex-start;
            min-height: 175px;
            padding: 5px 8px 25px;
            perspective: 1000px;
            overflow: visible;
        }

        .discard-pile {
            position: relative;
            width: 72px;
            height: 100px;
            cursor: pointer;
            transition: transform 0.2s ease, filter 0.2s ease;
        }

        .discard-pile:hover:not(.empty) {
            transform: translateY(-3px);
            filter: drop-shadow(0 0 10px rgba(224, 184, 120, 0.5));
        }

        .discard-pile.empty {
            cursor: not-allowed;
            filter: grayscale(1) brightness(0.35);
        }

        .discard-stack-layer {
            position: absolute;
            inset: 0;
            border: 1px solid #a4763f;
            border-radius: 8px;
            background: linear-gradient(155deg, #6b4a2a, #3d2b1c);
            box-shadow: 0 4px 12px #00000055;
            display: flex;
            justify-content: center;
            align-items: center;
            overflow: hidden;
            transition: transform 0.35s ease, opacity 0.35s ease;
        }

        .discard-stack-layer::before {
            content: "";
            position: absolute;
            inset: 5px;
            border: 1px solid #c9935a66;
            border-radius: 4px;
            pointer-events: none;
        }

        .discard-card-mark {
            color: #e8c88a;
            font-size: 28px;
            font-weight: 900;
            text-shadow: 0 0 12px #c9935a88;
            pointer-events: none;
        }

        .discard-stack-layer.consumed {
            opacity: 0;
            transform: translate(0, -60px) scale(0.6) rotate(15deg);
        }

        .hand-card {
            position: relative;
            width: var(--hand-card-width);
            flex: 0 0 var(--hand-card-width);
            aspect-ratio: 0.7;
            min-width: 0;
            margin-left: calc(var(--hand-card-peek) - var(--hand-card-width));
            opacity: 0;
            transform: translateY(20px) scale(0.92);
            transition: opacity 0.3s ease, transform 0.24s cubic-bezier(0.2, 0.8, 0.25, 1);
            transform-style: preserve-3d;
            cursor: pointer;
            pointer-events: none;
            z-index: 1;
        }

        .hand-card:first-child { margin-left: 0; }

        .hand-card.dealt {
            opacity: 1;
            transform: translateY(0) scale(1);
        }

        .hand-card.burning {
            animation: numera-burn 0.55s ease forwards;
            pointer-events: none;
        }

        .hand-card.square-blocked { filter: brightness(0.35); }

        @keyframes numera-burn {
            0%   { opacity: 1; filter: brightness(1); transform: translateY(0) scale(1); }
            30%  { opacity: 1; filter: brightness(1.8) sepia(1) hue-rotate(-20deg); transform: translateY(-6px) scale(1.06); }
            100% { opacity: 0; filter: brightness(0.3) sepia(1) hue-rotate(-20deg) blur(3px); transform: translateY(-30px) scale(0.7); }
        }

        .hand-card.flipped .card-inner { transform: rotateY(180deg); }

        .hand-card.is-active {
            z-index: 100 !important;
            transform: translateY(-32px) scale(1.15) !important;
        }

        .hand-card.operator-selected {
            z-index: 110 !important;
            transform: translateY(-35px) scale(1.15) !important;
            filter: drop-shadow(0 0 10px #b89aff);
        }

        .hand-card.is-active.valid-hover {
            z-index: 120 !important;
            transform: translateY(-72px) scale(1.15) !important;
        }

        .hand-card.is-active.invalid-hover {
            z-index: 100 !important;
            transform: translateY(18px) scale(1.08) !important;
        }

        .hand-card.empty-card {
            opacity: 0.12;
            pointer-events: none;
            transform: none;
        }

        .hand-card.unplayable { filter: brightness(0.35); }
        .hand-card.playable   { filter: brightness(1.1); }

        .player-hand.turn-locked .hand-card { cursor: default; }

        .card-inner {
            position: absolute;
            inset: 0;
            transition: transform 0.55s ease;
            transform-style: preserve-3d;
        }

        .card-face {
            position: absolute;
            inset: 0;
            display: flex;
            flex-direction: column;
            justify-content: space-between;
            align-items: center;
            padding: 10px 5px;
            border-radius: 9px;
            backface-visibility: hidden;
            -webkit-backface-visibility: hidden;
            overflow: hidden;
        }

        .card-face-back {
            border: 1px solid #8e70c9;
            background: radial-gradient(ellipse at center, #443064, #28213f 65%, #1b1a2c);
            box-shadow: 0 5px 16px #00000055;
        }

        .card-face-back::before {
            content: "";
            position: absolute;
            inset: 5px;
            border: 1px solid #a786ff55;
            border-radius: 5px;
        }

        .card-back-mark {
            position: relative;
            z-index: 1;
            color: #c6aaff;
            font-size: 32px;
            font-weight: 900;
            text-shadow: 0 0 15px #b89aff88;
        }

        .card-face-front {
            transform: rotateY(180deg);
            border: 1px solid #a786ff;
            background: #302743;
            box-shadow: 0 5px 16px #00000055;
        }

        .card-face-front.numeral-card {
            border-color: #75c5df;
            background: linear-gradient(155deg, #345d6c, #263f50);
        }

        .numeral-card .card-main-symbol { color: #bceeff; }

        .card-face-front.operator-card {
            border-color: #b89aff;
            background: linear-gradient(155deg, #574471, #3d3157);
        }

        .operator-card .card-main-symbol { color: #e1d2ff; }

        .card-face-front.function-card {
            border-color: #e5b86b;
            background: linear-gradient(155deg, #665333, #493b2b);
        }

        .function-card .card-main-symbol { color: #ffe2a6; }

        .card-type-label {
            width: 100%;
            color: #e0d9eb;
            font-size: clamp(7px, 0.8vw, 9px);
            font-weight: bold;
            letter-spacing: 1px;
            text-align: center;
            text-transform: uppercase;
        }

        .card-main-symbol {
            color: #f3edff;
            font-size: clamp(24px, 4vw, 42px);
            font-weight: 900;
            text-shadow: 0 0 14px #b89aff55;
        }

        .card-name-label {
            width: 100%;
            color: #e3dce9;
            font-size: clamp(6px, 0.75vw, 8px);
            text-align: center;
            letter-spacing: 0.5px;
        }

        .flying-played-card {
            position: fixed;
            z-index: 20002;
            pointer-events: none;
            margin: 0 !important;
            opacity: 1 !important;
            transform-origin: top left;
            transition: transform 0.58s cubic-bezier(0.2, 0.8, 0.25, 1), width 0.58s ease, height 0.58s ease;
            filter: drop-shadow(0 12px 18px #00000066);
        }

        .flying-played-card .card-inner { transition: none; }

        @media (max-width: 600px) {
            .battle-arena { min-height: 235px; }
            .numera-deck-stack { width: 70px; height: 100px; }
            .deck-sigma { font-size: 35px; }
            .played-card-area { height: 214px !important; gap: 4px; }
            .played-pile { width: 70px; height: 100px; flex: 0 0 70px; }
            .played-card { width: 70px; height: 100px; flex-basis: 100px; }
            .played-card:nth-child(1) { left: 0; top: 0; }
            .played-card:nth-child(2) { left: 14px; top: 8px; }
            .played-card .card-face { padding: 7px 3px; }
            .match-placeholder.card-deal-placeholder { padding: 18px 8px 25px; }
            .player-hand {
                --hand-card-width: clamp(58px, 13vw, 78px);
                --hand-card-peek: 20px;
                min-height: 135px;
                padding-left: 3px;
                padding-right: 3px;
            }
            .hand-discard-row { gap: 14px; padding: 0 10px; }
            .discard-block { min-width: 70px; }
            .discard-pile { width: 54px; height: 76px; }
            .discard-card-mark { font-size: 22px; }
            .hand-card.is-active { transform: translateY(-25px) scale(1.1) !important; }
            .hand-card.operator-selected { transform: translateY(-28px) scale(1.1) !important; }
            .hand-card.is-active.valid-hover { transform: translateY(-58px) scale(1.1) !important; }
            .hand-card.is-active.invalid-hover { transform: translateY(14px) scale(1.05) !important; }
            .card-face { padding: 7px 3px; }
            .card-back-mark { font-size: 25px; }
            .arena-card-row { gap: 8px; }
        }

        @media (max-width: 420px) {
            .hand-discard-row {
                flex-direction: column;
                gap: 20px;
            }
        }

        @media (prefers-reduced-motion: reduce) {
            .hand-card, .card-inner, .flying-played-card,
            .discard-stack-layer, .defence-shield {
                transition: none !important;
            }
            .played-card.vaporizing { animation-duration: 0.01ms; }
            .hand-card.burning { animation-duration: 0.01ms; }
            .defence-shield.breaking { animation-duration: 0.01ms; }
            .defence-shield.breaking::after { animation-duration: 0.01ms; }
        }
    `;

    document.head.appendChild(style);
}


// =====================================
// DISCARD PILE VISUALS
// =====================================

function renderDiscardPile() {
    const pile = document.getElementById("discard-pile");
    if (!pile) return;

    pile.innerHTML = "";

    for (let i = 0; i < playerDiscardsRemaining; i++) {
        const offset = (playerDiscardsRemaining - 1 - i) * 4;

        const layer = document.createElement("div");
        layer.className = "discard-stack-layer";
        layer.style.transform = `translate(${offset}px, ${offset}px)`;
        layer.style.zIndex = i;
        layer.innerHTML = `<span class="discard-card-mark">∑</span>`;

        pile.appendChild(layer);
    }

    pile.classList.toggle("empty", playerDiscardsRemaining === 0);
}

async function consumeOneDiscardCard() {
    const pile = document.getElementById("discard-pile");
    if (!pile) return;

    const layers = pile.querySelectorAll(".discard-stack-layer");
    if (layers.length === 0) return;

    const topLayer = layers[layers.length - 1];
    topLayer.classList.add("consumed");

    const reducedMotion = window.matchMedia(
        "(prefers-reduced-motion: reduce)"
    ).matches;

    await wait(reducedMotion ? 20 : 400);

    topLayer.remove();

    const remaining = pile.querySelectorAll(".discard-stack-layer");
    remaining.forEach((layer, i) => {
        const offset = (remaining.length - 1 - i) * 4;
        layer.style.transform = `translate(${offset}px, ${offset}px)`;
        layer.style.zIndex = i;
    });

    pile.classList.toggle("empty", remaining.length === 0);
}


// =====================================
// PLAYER DISCARD
// =====================================

async function playerDiscard() {
    if (!matchActive) return;
    if (currentTurn !== "player") return;
    if (isPlayingCard || turnBusy) return;
    if (playerDiscardsRemaining <= 0) return;
    if (gamePaused) return;

    // GUEST ONLINE — route to host
    if (gameMode === "online-guest") {
        if (typeof sendToPeer !== "function") return;

        isPlayingCard = true;

        const handElement = document.getElementById("player-hand");
        if (handElement) handElement.classList.add("turn-locked");

        sendToPeer({
            type: "action",
            action: { type: "discard" }
        });

        return;
    }

    isPlayingCard = true;

    const handElement = document.getElementById("player-hand");
    if (handElement) handElement.classList.add("turn-locked");

    selectedOperatorIndex = -1;
    clearOperatorSelection();
    activeHandCardIndex = -1;

    const reducedMotion = window.matchMedia(
        "(prefers-reduced-motion: reduce)"
    ).matches;

    const slots = document.querySelectorAll("#player-hand .hand-card");

    for (let i = 0; i < slots.length; i++) {
        if (!slots[i].classList.contains("empty-card")) {
            slots[i].classList.add("burning");
            if (!reducedMotion) await wait(80);
        }
    }

    if (!reducedMotion) await wait(350);

    await waitForUnpause();

    if (!matchActive) {
        isPlayingCard = false;
        return;
    }

    playerDiscardsRemaining--;
    playerDefence = Math.max(
        0,
        playerDefence - DEFENCE_LOSS_PER_DISCARD
    );

    renderDefenceShields();

    console.log(
        `You discarded. Defence: ${Math.round(playerDefence * 100)}%, ` +
        `discards left: ${playerDiscardsRemaining}`
    );

    await consumeOneDiscardCard();

    await waitForUnpause();

    if (!matchActive) {
        isPlayingCard = false;
        return;
    }

    slots.forEach(slot => {
        slot.className = "hand-card";
        slot.innerHTML = `
            <div class="card-inner">
                ${createCardBack()}
                <div class="card-face card-face-front"></div>
            </div>
        `;
    });

    const sequenceId = ++cardDealSequence;
    await dealPlayerHand(sequenceId, false, true);

    applySquareBlockToPlayerHand();

    if (handElement) handElement.classList.remove("turn-locked");
    isPlayingCard = false;
}

function handleDiscardPileClick() {
    if (!matchActive) return;
    if (currentTurn !== "player") return;
    if (isPlayingCard || turnBusy) return;
    if (playerDiscardsRemaining <= 0) return;
    if (gamePaused) return;

    playerDiscard();
}


// =====================================
// AI DISCARD
// =====================================

async function performAIDiscard() {
    if (aiDiscardsRemaining <= 0) return;

    aiDiscardsRemaining--;
    aiDiscardsUsedThisTurn++;
    aiDefence = Math.max(
        0,
        aiDefence - DEFENCE_LOSS_PER_DISCARD
    );
    aiHand = drawInitialHand();

    renderDefenceShields();

    console.log(
        `AI discarded. Defence: ${Math.round(aiDefence * 100)}%, ` +
        `discards left: ${aiDiscardsRemaining}`
    );

    updateStatusIndicators();
    await wait(300);
}


// =====================================
// BUILD CARD INTERFACE
// =====================================

function buildCardDealInterface() {
    installCardDealStyles();
    createStatusContainers();
    createDefenceShieldContainers();

    activeHandCardIndex = -1;
    selectedOperatorIndex = -1;
    isPlayingCard = false;
    hasPlayedThisTurn = false;

    const versus = battleArena.querySelector(".arena-versus");
    const status = battleArena.querySelector(".battle-status");

    if (versus) versus.remove();
    if (status) status.remove();

    const existingRow = document.getElementById("arena-card-row");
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
            </div>
        </div>

        <div class="played-card-area" id="ai-played-cards">
            <div class="played-pile" id="ai-played-pile-1"></div>
            <div class="played-pile" id="ai-played-pile-2"></div>
        </div>
    `;

    battleArena.appendChild(cardRow);

    matchPlaceholder.classList.add("card-deal-placeholder");

    matchPlaceholder.innerHTML = `
        <div class="hand-discard-row">
            <div class="hand-block">
                <p class="hand-label">YOUR HAND</p>
                <div class="player-hand" id="player-hand"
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

    const handElement =
        document.getElementById("player-hand");

    for (let i = 0; i < 6; i++) {
        const slot = document.createElement("div");

        slot.className = "hand-card";
        slot.dataset.index = i;
        slot.style.zIndex = i + 1;
        slot.setAttribute("aria-label", `Card ${i + 1}, not yet drawn`);

        slot.innerHTML = `
            <div class="card-inner">
                ${createCardBack()}
                <div class="card-face card-face-front"></div>
            </div>
        `;

        handElement.appendChild(slot);
    }

    matchPlaceholder.onpointermove = handleHandPointerMove;

    matchPlaceholder.onpointerleave = () => {
        setActiveHandCard(-1);
    };

    handElement.addEventListener("click", handlePlayerCardClick);

    const discardPile = document.getElementById("discard-pile");

    if (discardPile) {
        discardPile.addEventListener("click", handleDiscardPileClick);
        discardPile.addEventListener("keydown", event => {
            if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                handleDiscardPileClick();
            }
        });
    }

    renderDiscardPile();
}


// =====================================
// PLAYER CARD HOVER
// =====================================

function setActiveHandCard(index) {
    const slots =
        document.querySelectorAll("#player-hand .hand-card");

    if (
        currentTurn !== "player" ||
        !matchActive ||
        isPlayingCard ||
        gamePaused
    ) {
        index = -1;
    }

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
            slot.classList.contains("empty-card")
        ) {
            activeHandCardIndex = -1;
            return;
        }

        if (slot.classList.contains("square-blocked")) {
            activeHandCardIndex = -1;
            return;
        }

        if (selectedOperatorIndex !== -1) {
            const hoveredCard = playerHand[index];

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

function getCardAtPointer(event) {
    if (
        currentTurn !== "player" ||
        !matchActive ||
        isPlayingCard ||
        turnBusy ||
        gamePaused
    ) {
        return -1;
    }

    const handElement = document.getElementById("player-hand");
    if (!handElement) return -1;

    const slots = handElement.querySelectorAll(".hand-card");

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

        if (isInsideLoose(slot)) return i;
    }

    return -1;
}

function handleHandPointerMove(event) {
    setActiveHandCard(getCardAtPointer(event));
}


// =====================================
// PLAYER CARD SELECTION
// =====================================

function handlePlayerCardClick(event) {
    if (
        currentTurn !== "player" ||
        !matchActive ||
        isPlayingCard ||
        turnBusy ||
        playerMovesRemaining <= 0 ||
        gamePaused
    ) {
        return;
    }

    const index = getCardAtPointer(event);
    if (index === -1) return;

    const card = playerHand[index];
    if (!card) return;

    if (
        card.type === "Function" &&
        card.symbol === "x²" &&
        playerInSquareTurn
    ) {
        console.log("Cannot chain Square during a Square turn.");
        return;
    }

    if (selectedOperatorIndex !== -1) {
        if (card.type === "Numeral") {
            playOperatorCombination(selectedOperatorIndex, index);
            return;
        }

        if (card.type === "Operator" && index === selectedOperatorIndex) {
            selectedOperatorIndex = -1;
            clearOperatorSelection();
            return;
        }

        return;
    }

    if (card.type === "Function") {
        playFunctionCard(index);
        return;
    }

    if (card.type === "Operator") {
        selectOperator(index);
        return;
    }
}

function selectOperator(index) {
    if (
        selectedOperatorIndex !== -1 ||
        currentTurn !== "player" ||
        !matchActive ||
        isPlayingCard ||
        turnBusy ||
        gamePaused
    ) {
        return;
    }

    selectedOperatorIndex = index;

    const slots =
        document.querySelectorAll("#player-hand .hand-card");

    slots.forEach((slot, i) => {
        slot.classList.remove(
            "operator-selected",
            "playable",
            "unplayable",
            "valid-hover",
            "invalid-hover"
        );

        const card = playerHand[i];
        if (!card) return;

        if (card.type === "Numeral") {
            slot.classList.add("playable");
        } else if (i !== index) {
            slot.classList.add("unplayable");
        }
    });

    slots[index].classList.add("operator-selected");
    slots[index].style.zIndex = 110;

    applySquareBlockToPlayerHand();
}

function clearOperatorSelection() {
    const slots =
        document.querySelectorAll("#player-hand .hand-card");

    slots.forEach((slot, i) => {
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

    applySquareBlockToPlayerHand();
}


// =====================================
// PLAYER PLAYS OPERATOR + NUMERAL
// =====================================

async function playOperatorCombination(operatorIndex, numeralIndex) {
    if (
        isPlayingCard ||
        turnBusy ||
        currentTurn !== "player" ||
        !matchActive ||
        gamePaused
    ) {
        return;
    }

    const operator = playerHand[operatorIndex];
    const numeral = playerHand[numeralIndex];

    if (
        !operator ||
        operator.type !== "Operator" ||
        !numeral ||
        numeral.type !== "Numeral"
    ) {
        return;
    }

    // GUEST ONLINE — route to host
    if (gameMode === "online-guest") {
        if (typeof sendToPeer !== "function") return;

        isPlayingCard = true;
        selectedOperatorIndex = -1;
        clearOperatorSelection();
        activeHandCardIndex = -1;

        const handElement = document.getElementById("player-hand");
        if (handElement) handElement.classList.add("turn-locked");

        // DON'T clear hand locally — the `played` event from host
        // will trigger the fly animation from these slots.
        // Only update counters.
        playerCardsPlayed += 2;
        playerMovesRemaining--;

        sendToPeer({
            type: "action",
            action: {
                type: "play-op",
                operatorIndex,
                numeralIndex
            }
        });

        return;
    }

    isPlayingCard = true;

    const handElement = document.getElementById("player-hand");
    if (handElement) handElement.classList.add("turn-locked");

    activeHandCardIndex = -1;
    selectedOperatorIndex = -1;
    clearOperatorSelection();

    await displayPlayedCards(
        "player",
        [operator, numeral],
        [operatorIndex, numeralIndex]
    );

    await waitForUnpause();

    if (!matchActive) return;

    playerPendingBuffer.push({ kind: "operator", operator, numeral });

    playerHand[operatorIndex] = null;
    playerHand[numeralIndex] = null;

    playerCardsPlayed += 2;

    clearPlayerCard(operatorIndex);
    clearPlayerCard(numeralIndex);

    isPlayingCard = false;

    completeMove("player");
}


// =====================================
// PLAYER PLAYS FUNCTION
// =====================================

async function playFunctionCard(index) {
    if (
        isPlayingCard ||
        turnBusy ||
        currentTurn !== "player" ||
        !matchActive ||
        gamePaused
    ) {
        return;
    }

    const functionCard = playerHand[index];
    if (!functionCard || functionCard.type !== "Function") return;

    // GUEST ONLINE — route to host
    if (gameMode === "online-guest") {
        if (typeof sendToPeer !== "function") return;

        isPlayingCard = true;
        selectedOperatorIndex = -1;
        clearOperatorSelection();
        activeHandCardIndex = -1;

        const handElement = document.getElementById("player-hand");
        if (handElement) handElement.classList.add("turn-locked");

        // DON'T clear hand locally — the `played` event from host
        // will trigger the fly animation from these slots.
        playerCardsPlayed += 1;
        playerMovesRemaining--;

        sendToPeer({
            type: "action",
            action: { type: "play-fn", index }
        });

        return;
    }

    isPlayingCard = true;

    const handElement = document.getElementById("player-hand");
    if (handElement) handElement.classList.add("turn-locked");

    activeHandCardIndex = -1;
    selectedOperatorIndex = -1;
    clearOperatorSelection();

    await displayPlayedCards("player", [functionCard], [index]);

    await waitForUnpause();

    if (!matchActive) return;

    playerPendingBuffer.push({ kind: "function", card: functionCard });

    playerHand[index] = null;
    playerCardsPlayed += 1;
    clearPlayerCard(index);

    isPlayingCard = false;

    completeMove("player");
}


// =====================================
// DISPLAY PLAYED CARDS
// =====================================

async function displayPlayedCards(owner, cards, sourceIndices) {
    const rawPile = owner === "player" ? playerPileIndex : aiPileIndex;
    const pileIndex = Math.min(2, Math.max(1, rawPile));

    const container = document.getElementById(
        owner === "player"
            ? `player-played-pile-${pileIndex}`
            : `ai-played-pile-${pileIndex}`
    );

    const deck = document.getElementById("card-deck-source");
    if (!container || !deck) return;

    const reducedMotion = window.matchMedia(
        "(prefers-reduced-motion: reduce)"
    ).matches;

    const deckRect = deck.getBoundingClientRect();

    const placeholder =
        container.querySelector(".played-placeholder");
    if (placeholder) placeholder.remove();

    const sourceSlots = sourceIndices.map(index => {
        if (owner === "player") {
            return document.querySelector(
                `#player-hand .hand-card[data-index="${index}"]`
            );
        }
        return null;
    });

    // Build source rects for ALL cards, not just the ones with source slots.
    // If a card has no source slot (guest animation, opponent plays),
    // fall back to the deck rect so the animation still works.
    const sourceRects = cards.map((card, i) => {
        const slot = sourceSlots[i];
        return slot ? slot.getBoundingClientRect() : deckRect;
    });

    const destinationCards = cards.map(card => {
        const destination = document.createElement("div");

        destination.className = "played-card flipped";
        destination.style.width = `${deckRect.width}px`;
        destination.style.height = `${deckRect.height}px`;
        destination.style.flexBasis = `${deckRect.height}px`;

        destination.innerHTML = `
            <div class="card-inner">
                ${createCardBack()}
                ${createCardFront(card)}
            </div>
        `;

        container.appendChild(destination);
        return destination;
    });

    await new Promise(resolve => {
        requestAnimationFrame(() => requestAnimationFrame(resolve));
    });

    const destinationRects = destinationCards.map(card =>
        card.getBoundingClientRect()
    );

    const flyingCards = cards.map((card, i) => {
        let flyingCard;

        if (owner === "player" && sourceSlots[i]) {
            flyingCard = sourceSlots[i].cloneNode(true);
        } else {
            flyingCard = document.createElement("div");
            flyingCard.className = "hand-card dealt flipped";
            flyingCard.innerHTML = `
                <div class="card-inner">
                    ${createCardBack()}
                    ${createCardFront(card)}
                </div>
            `;
        }

        const sourceRect = sourceRects[i];

        flyingCard.className =
            "hand-card dealt flipped flying-played-card";

        flyingCard.style.left = `${sourceRect.left}px`;
        flyingCard.style.top = `${sourceRect.top}px`;
        flyingCard.style.width = `${sourceRect.width}px`;
        flyingCard.style.height = `${sourceRect.height}px`;
        flyingCard.style.flex = "none";
        flyingCard.style.margin = "0";
        flyingCard.style.transform = "none";
        flyingCard.style.zIndex = "20002";

        document.body.appendChild(flyingCard);
        return flyingCard;
    });

    flyingCards.forEach(card => card.getBoundingClientRect());

    if (!reducedMotion) {
        await new Promise(resolve => {
            requestAnimationFrame(() => {
                flyingCards.forEach((flyingCard, i) => {
                    const sourceRect = sourceRects[i];
                    const destinationRect = destinationRects[i];

                    const moveX = destinationRect.left - sourceRect.left;
                    const moveY = destinationRect.top - sourceRect.top;
                    const scaleX = deckRect.width / sourceRect.width;
                    const scaleY = deckRect.height / sourceRect.height;

                    flyingCard.style.width = `${sourceRect.width}px`;
                    flyingCard.style.height = `${sourceRect.height}px`;

                    flyingCard.style.transform = `
                        translate(${moveX}px, ${moveY}px)
                        scale(${scaleX}, ${scaleY})
                    `;
                });

                setTimeout(resolve, 620);
            });
        });
    }

    flyingCards.forEach(card => card.remove());
    destinationCards.forEach(card => card.classList.add("visible"));

    // Track played cards for online state sync
    if (owner === "player") {
        playerPlayedPiles[pileIndex] = cards.map(c => ({ ...c }));
    } else {
        aiPlayedPiles[pileIndex] = cards.map(c => ({ ...c }));
    }

    // ONLINE HOST — tell the guest to play the fly animation
    // for these cards on their mirrored side
    if (gameMode === "online-host" && typeof sendToPeer === "function") {
        console.log("[HOST] Sending played:", owner, pileIndex, cards);
        sendToPeer({
            type: "played",
            owner,
            pileIndex,
            cards: cards.map(c => ({ ...c }))
        });
    }
}


// =====================================
// PLAYER HAND RENDERING
// =====================================

function renderPlayerCard(index, card) {
    const slot = document.querySelector(
        `#player-hand .hand-card[data-index="${index}"]`
    );
    if (!slot) return;

    slot.className = "hand-card dealt";
    slot.dataset.index = index;
    slot.style.zIndex = index + 1;

    slot.innerHTML = `
        <div class="card-inner">
            ${createCardBack()}
            ${createCardFront(card)}
        </div>
    `;

    slot.setAttribute(
        "aria-label",
        `${card.type}: ${card.name}, ${card.symbol}`
    );

    if (
        card.type === "Function" &&
        card.symbol === "x²" &&
        playerInSquareTurn
    ) {
        slot.classList.add("square-blocked");
    }
}

function clearPlayerCard(index) {
    const slot = document.querySelector(
        `#player-hand .hand-card[data-index="${index}"]`
    );
    if (!slot) return;

    slot.className = "hand-card empty-card";
    slot.style.zIndex = index + 1;
    slot.innerHTML = "";
    slot.setAttribute("aria-label", "Empty card slot");
}


// =====================================
// CARD DEALING ANIMATION
// =====================================

async function wait(ms) {
    let remaining = ms;
    while (remaining > 0) {
        if (gamePaused) {
            await waitForUnpause();
            continue;
        }

        const step = Math.min(remaining, 50);
        const before = performance.now();

        await new Promise(r => setTimeout(r, step));

        if (!gamePaused) {
            remaining -= performance.now() - before;
        }
    }

    await waitForUnpause();
}

async function dealPlayerHand(
    sequenceId,
    onlyEmptySlots = false,
    fastDeal = false,
    skipRefill = false
) {
    const deck = document.getElementById("card-deck-source");
    const slots = document.querySelectorAll("#player-hand .hand-card");

    if (!deck || slots.length !== 6) return;

    const reducedMotion = window.matchMedia(
        "(prefers-reduced-motion: reduce)"
    ).matches;

    if (!skipRefill) {
        if (!onlyEmptySlots) {
            playerHand = drawInitialHand();
        } else {
            refillHand(playerHand);
        }
    }

    const flightTime = reducedMotion ? 30 : fastDeal ? 220 : 500;
    const landPause = reducedMotion ? 20 : fastDeal ? 50 : 100;
    const flipPause = reducedMotion ? 0 : fastDeal ? 100 : 200;

    for (let i = 0; i < playerHand.length; i++) {
        if (sequenceId !== cardDealSequence) return;

        const slot = slots[i];

        if (onlyEmptySlots && !slot.classList.contains("empty-card")) {
            continue;
        }

        const sourceRect = deck.getBoundingClientRect();
        const targetRect = slot.getBoundingClientRect();

        const flyingCard = document.createElement("div");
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
        activeFlyingCard = flyingCard;

        const moveX =
            targetRect.left - sourceRect.left +
            (targetRect.width - sourceRect.width) / 2;

        const moveY =
            targetRect.top - sourceRect.top +
            (targetRect.height - sourceRect.height) / 2;

        const scaleX = targetRect.width / sourceRect.width;
        const scaleY = targetRect.height / sourceRect.height;

        flyingCard.getBoundingClientRect();

        if (reducedMotion) {
            flyingCard.style.transition = "none";
        }

        requestAnimationFrame(() => {
            flyingCard.style.transform = `
                translate(${moveX}px, ${moveY}px)
                scale(${scaleX}, ${scaleY})
            `;
        });

        await wait(flightTime);

        if (sequenceId !== cardDealSequence) {
            flyingCard.remove();
            return;
        }

        flyingCard.remove();
        activeFlyingCard = null;

        renderPlayerCard(i, playerHand[i]);

        await wait(landPause);
        slot.classList.add("flipped");

        if (flipPause > 0) await wait(flipPause);
    }
}


// =====================================
// ROUND AND TURN SYSTEM
// =====================================

function startTurn(owner) {
    if (!matchActive) return;

    currentTurn = owner;
    hasPlayedThisTurn = false;
    isPlayingCard = false;
    turnBusy = false;

    selectedOperatorIndex = -1;
    activeHandCardIndex = -1;

    clearOperatorSelection();

    activateInfinityForTurn(owner);
    activateDerivativeForTurn(owner);

    if (owner === "player") {
        playerMovesRemaining = playerExtraMoveNextTurn ? 2 : 1;
        playerInSquareTurn = playerMovesRemaining === 2;
        playerExtraMoveNextTurn = false;
        playerPileIndex = 1;
        playerPendingBuffer = [];

        const handElement = document.getElementById("player-hand");

        if (handElement && !gamePaused) {
            handElement.classList.remove("turn-locked");
        }

        activateModulo("player");
        applySquareBlockToPlayerHand();

        console.log(
            `Your turn begins. Moves available: ${playerMovesRemaining}.`
        );

        // ONLINE HOST — tell guest it's their opponent's turn
        if (gameMode === "online-host" && typeof broadcastState === "function") {
            broadcastState();
        }
    } else {
        aiMovesRemaining = aiExtraMoveNextTurn ? 2 : 1;
        aiInSquareTurn = aiMovesRemaining === 2;
        aiExtraMoveNextTurn = false;
        aiPileIndex = 1;
        aiPendingBuffer = [];
        aiDiscardsUsedThisTurn = 0;

        const handElement = document.getElementById("player-hand");
        if (handElement) {
            handElement.classList.add("turn-locked");
        }

        activateModulo("ai");

        console.log(
            `AI turn begins. Moves available: ${aiMovesRemaining}.`
        );

        // ONLINE HOST — wait for guest's input, don't run AI
        if (gameMode === "online-host") {
            if (typeof broadcastState === "function") {
                broadcastState();
            }
            return;
        }

        runAITurn();
    }
}

function completeMove(owner) {
    if (!matchActive) return;

    if (owner === "player") {
        playerMovesRemaining--;
        playerPileIndex++;

        if (playerMovesRemaining > 0) {
            hasPlayedThisTurn = false;
            isPlayingCard = false;

            const handElement =
                document.getElementById("player-hand");

            if (handElement && !gamePaused) {
                handElement.classList.remove("turn-locked");
            }

            console.log(
                `Your extra move is ready. ${playerMovesRemaining} move remaining.`
            );

            return;
        }

        resolveBufferedTurn("player");
        if (!matchActive) return;

        advanceOperatorEffects("player");
        endModuloTurn("player");
        endInfinityTurn("player");
        endDerivativeTurn("player");

        endTurn("player");
    } else {
        aiMovesRemaining--;
        aiPileIndex++;

        if (aiMovesRemaining > 0) {
            if (gameMode === "online-host") {
                if (typeof broadcastState === "function") {
                    broadcastState();
                }
                return;
            }
            runAITurn();
            return;
        }

        resolveBufferedTurn("ai");
        if (!matchActive) return;

        advanceOperatorEffects("ai");
        endModuloTurn("ai");
        endInfinityTurn("ai");
        endDerivativeTurn("ai");

        endTurn("ai");
    }
}

function endTurn(owner) {
    if (!matchActive) return;

    console.log(
        `${owner === "player" ? "Your" : "AI"} turn has ended.`
    );

    roundTurnsCompleted++;

    if (roundTurnsCompleted < 2) {
        const nextTurn = owner === "player" ? "ai" : "player";
        startTurn(nextTurn);
        return;
    }

    endRound();
}

async function endRound() {
    if (!matchActive) return;

    turnBusy = true;
    currentTurn = null;

    console.log(`Round ${roundNumber} has ended.`);

    await vaporizePlayedCards();
    await waitForUnpause();

    if (!matchActive) return;

    roundNumber++;
    roundTurnsCompleted = 0;

    const roundDisplay = document.getElementById("round-number");

    if (roundDisplay) {
        roundDisplay.textContent = String(roundNumber).padStart(2, "0");
    }

    const sequenceId = ++cardDealSequence;

    refillHand(aiHand);
    refillHand(playerHand);

    // Send the guest their actual new hand (host's aiHand = guest's hand)
    if (gameMode === "online-host" && typeof sendToPeer === "function") {
        sendToPeer({
            type: "deal-cards",
            guestHand: aiHand.map(c => c ? { ...c } : null)
        });
        sendToPeer({ type: "state", state: buildSerializableState() });
    }

    await dealPlayerHand(sequenceId, true);
    await waitForUnpause();

    if (!matchActive) return;

    const nextStartingPlayer =
        roundStarter === "player" ? "ai" : "player";

    roundStarter = nextStartingPlayer;

    console.log(`Round ${roundNumber} begins.`);

    startTurn(roundStarter);
}


// =====================================
// VAPORISE PLAYED CARDS
// =====================================

async function vaporizePlayedCards() {
    const playedCards = document.querySelectorAll(
        ".played-pile .played-card"
    );

    if (playedCards.length === 0) return;

    const reducedMotion = window.matchMedia(
        "(prefers-reduced-motion: reduce)"
    ).matches;

    playedCards.forEach(card => {
        card.classList.add("vaporizing");
    });

    await wait(reducedMotion ? 30 : 680);

    document.querySelectorAll(".played-pile").forEach(pile => {
        pile.innerHTML = "";
    });

    playerPlayedPiles = { 1: [], 2: [] };
    aiPlayedPiles = { 1: [], 2: [] };

    // Tell the guest to clear their arena too
    if (gameMode === "online-host" && typeof sendToPeer === "function") {
        sendToPeer({ type: "vaporize" });
    }
}


// =====================================
// AI — STATE SNAPSHOT
// =====================================

function buildAIState() {
    return {
        maxHealth: MAX_HEALTH,

        playerHealth,
        aiHealth,

        playerDefence,
        aiDefence,

        playerAttackBoostRounds,
        aiAttackBoostRounds,

        playerDamageReductionRounds,
        aiDamageReductionRounds,

        playerModuloActive,
        aiModuloActive,

        playerModuloNextTurn,
        aiModuloNextTurn,

        playerInfinityActive,
        aiInfinityActive,

        playerInfinityPending,
        aiInfinityPending,

        playerDerivativeActive,
        aiDerivativeActive,

        playerDerivativePending,
        aiDerivativePending,

        aiNumeralsZeroed: playerDerivativeActive,

        playerDiscardsRemaining,
        aiDiscardsRemaining,
        aiDiscardsUsedThisTurn,

        aiMovesRemaining,
        aiInSquareTurn,
        roundNumber,

        aiPendingBuffer: aiPendingBuffer.map(b => ({
            kind: b.kind,
            card: b.card ? { ...b.card } : null,
            operator: b.operator ? { ...b.operator } : null,
            numeral: b.numeral ? { ...b.numeral } : null
        })),

        aiHand: aiHand.map(c => (c ? { ...c } : null))
    };
}


// =====================================
// AI — FALLBACK
// =====================================

function getRandomAIMove() {
    const possibleMoves = [];

    aiHand.forEach((card, index) => {
        if (card && card.type === "Function") {
            if (card.symbol === "x²" && aiInSquareTurn) return;
            possibleMoves.push({ type: "function", indices: [index] });
        }
    });

    aiHand.forEach((card, operatorIndex) => {
        if (!card || card.type !== "Operator") return;

        aiHand.forEach((numeral, numeralIndex) => {
            if (!numeral || numeral.type !== "Numeral") return;

            possibleMoves.push({
                type: "operator",
                indices: [operatorIndex, numeralIndex]
            });
        });
    });

    if (possibleMoves.length === 0) return null;

    const randomIndex = Math.floor(Math.random() * possibleMoves.length);
    return possibleMoves[randomIndex];
}

async function runAITurnFallback() {
    if (
        aiDiscardsUsedThisTurn === 0 &&
        aiDiscardsRemaining > 0 &&
        Math.random() < 0.20
    ) {
        await performAIDiscard();
        await waitForUnpause();
        if (!matchActive) {
            turnBusy = false;
            return;
        }
    }

    const move = getRandomAIMove();

    if (!move) {
        console.warn("AI fallback: no available moves.");
        turnBusy = false;
        aiMovesRemaining = 0;

        resolveBufferedTurn("ai");
        if (!matchActive) return;
        advanceOperatorEffects("ai");
        endModuloTurn("ai");
        endInfinityTurn("ai");
        endDerivativeTurn("ai");
        endTurn("ai");
        return;
    }

    const cards = move.indices.map(index => aiHand[index]);

    await displayPlayedCards("ai", cards, move.indices);
    await waitForUnpause();
    if (!matchActive) {
        turnBusy = false;
        return;
    }

    if (move.type === "function") {
        const index = move.indices[0];
        aiPendingBuffer.push({ kind: "function", card: aiHand[index] });
        aiHand[index] = null;
    } else {
        const [operatorIndex, numeralIndex] = move.indices;
        aiPendingBuffer.push({
            kind: "operator",
            operator: aiHand[operatorIndex],
            numeral: aiHand[numeralIndex]
        });
        aiHand[operatorIndex] = null;
        aiHand[numeralIndex] = null;
    }

    turnBusy = false;
    completeMove("ai");
}


// =====================================
// AI — MAIN TURN
// =====================================

async function runAITurn() {
    if (
        !matchActive ||
        currentTurn !== "ai" ||
        turnBusy ||
        gamePaused
    ) {
        return;
    }

    turnBusy = true;

    await wait(750);
    await waitForUnpause();

    if (!matchActive || currentTurn !== "ai") {
        turnBusy = false;
        return;
    }

    if (!window.AI || typeof window.AI.decideMove !== "function") {
        await runAITurnFallback();
        return;
    }

    const state = buildAIState();
    const legalMoves = window.AI.getLegalMoves(state);
    const chosen = window.AI.decideMove(state, legalMoves);

    if (!chosen || !chosen.kind || chosen.kind === "pass") {
        turnBusy = false;
        aiMovesRemaining = 0;

        resolveBufferedTurn("ai");
        if (!matchActive) return;

        advanceOperatorEffects("ai");
        endModuloTurn("ai");
        endInfinityTurn("ai");
        endDerivativeTurn("ai");
        endTurn("ai");
        return;
    }

    if (chosen.kind === "discard") {
        turnBusy = false;
        await performAIDiscard();
        await waitForUnpause();
        if (!matchActive) return;
        runAITurn();
        return;
    }

    if (chosen.kind === "function") {
        const index = chosen.index;

        if (!aiHand[index] || aiHand[index].type !== "Function") {
            console.warn("AI chose an invalid function index.");
            turnBusy = false;
            return;
        }

        const cards = [aiHand[index]];

        await displayPlayedCards("ai", cards, [index]);
        await waitForUnpause();
        if (!matchActive) {
            turnBusy = false;
            return;
        }

        aiPendingBuffer.push({
            kind: "function",
            card: aiHand[index]
        });
        aiHand[index] = null;
    } else if (chosen.kind === "operator") {
        const opIdx = chosen.operatorIndex;
        const numIdx = chosen.numeralIndex;

        if (
            !aiHand[opIdx] ||
            aiHand[opIdx].type !== "Operator" ||
            !aiHand[numIdx] ||
            aiHand[numIdx].type !== "Numeral"
        ) {
            console.warn("AI chose an invalid operator/numeral pair.");
            turnBusy = false;
            return;
        }

        const cards = [aiHand[opIdx], aiHand[numIdx]];

        await displayPlayedCards("ai", cards, [opIdx, numIdx]);
        await waitForUnpause();
        if (!matchActive) {
            turnBusy = false;
            return;
        }

        aiPendingBuffer.push({
            kind: "operator",
            operator: aiHand[opIdx],
            numeral: aiHand[numIdx]
        });
        aiHand[opIdx] = null;
        aiHand[numIdx] = null;
    } else {
        console.warn("AI returned an unknown move kind:", chosen.kind);
        turnBusy = false;
        aiMovesRemaining = 0;

        resolveBufferedTurn("ai");
        if (!matchActive) return;
        advanceOperatorEffects("ai");
        endModuloTurn("ai");
        endInfinityTurn("ai");
        endDerivativeTurn("ai");
        endTurn("ai");
        return;
    }

    turnBusy = false;
    completeMove("ai");
}


// =====================================
// MATCH END
// =====================================

function checkMatchEnd() {
    if (playerHealth > 0 && aiHealth > 0) return false;

    matchActive = false;
    currentTurn = null;
    turnBusy = false;
    isPlayingCard = false;

    const handElement = document.getElementById("player-hand");
    if (handElement) handElement.classList.add("turn-locked");

    matchEndTime = Date.now();

    // ONLINE HOST — send final state so guest sees the ending
    if (gameMode === "online-host" && typeof broadcastState === "function") {
        broadcastState();
    }

    setTimeout(showEndScreen, 900);

    return true;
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

function showEndScreen() {
    if (endScreenVisible) return;
    endScreenVisible = true;

    let outcome;
    if (playerHealth <= 0 && aiHealth <= 0) outcome = "draw";
    else if (aiHealth <= 0)                 outcome = "victory";
    else                                    outcome = "defeat";

    endScreenBox.classList.remove("victory", "defeat", "draw");
    endScreenBox.classList.add(outcome);

    const iconName =
        outcome === "victory" ? "trophy" :
        outcome === "defeat"  ? "skull"  :
                                "scale";

    endScreenIcon.innerHTML = `<i data-lucide="${iconName}"></i>`;

    endScreenEyebrow.textContent =
        outcome === "victory" ? "BATTLE COMPLETE" :
        outcome === "defeat"  ? "BATTLE LOST"     :
                                "STALEMATE";

    endScreenTitle.textContent =
        outcome === "victory" ? "VICTORY" :
        outcome === "defeat"  ? "DEFEAT"  :
                                "DRAW";

    endPlayerHp.textContent = `${playerHealth} / ${MAX_HEALTH}`;
    endAiHp.textContent     = `${aiHealth} / ${MAX_HEALTH}`;

    endPlayerHpFill.style.width = `${(playerHealth / MAX_HEALTH) * 100}%`;
    endAiHpFill.style.width     = `${(aiHealth / MAX_HEALTH) * 100}%`;

    const playerHpBlock = endPlayerHp.closest(".end-hp-block");
    const aiHpBlock     = endAiHp.closest(".end-hp-block");

    if (playerHpBlock) playerHpBlock.classList.toggle("defeated", playerHealth <= 0);
    if (aiHpBlock)     aiHpBlock.classList.toggle("defeated", aiHealth <= 0);

    endStatDamageDealt.textContent = playerDamageDealt;
    endStatDamageTaken.textContent = playerDamageTaken;
    endStatHealing.textContent     = playerHealingTotal;
    endStatCards.textContent       = playerCardsPlayed;
    endStatDiscards.textContent    = MAX_DISCARDS - playerDiscardsRemaining;

    if (matchStartTime && matchEndTime) {
        endStatDuration.textContent =
            formatMatchDuration(matchEndTime - matchStartTime);
    } else {
        endStatDuration.textContent = "0:00";
    }

    endScreenModal.classList.remove("hidden");

    if (window.lucide && typeof window.lucide.createIcons === "function") {
        window.lucide.createIcons();
    }

    endScreenRematchButton.focus();
}

function hideEndScreen() {
    if (!endScreenVisible) return;
    endScreenVisible = false;
    endScreenModal.classList.add("hidden");
}


// =====================================
// CARD DEAL CANCELLATION
// =====================================

function cancelCardDeal() {
    cardDealSequence++;

    if (activeFlyingCard) {
        activeFlyingCard.remove();
        activeFlyingCard = null;
    }

    setActiveHandCard(-1);

    selectedOperatorIndex = -1;
    isPlayingCard = false;
    hasPlayedThisTurn = false;
    turnBusy = false;
    matchActive = false;
    currentTurn = null;
    roundTurnsCompleted = 0;

    playerPileIndex = 1;
    aiPileIndex = 1;

    playerInSquareTurn = false;
    aiInSquareTurn = false;

    playerPendingBuffer = [];
    aiPendingBuffer = [];

    playerBuffAppliedThisTurn = false;
    aiBuffAppliedThisTurn = false;

    playerDerivativePending = false;
    playerDerivativeActive = false;
    aiDerivativePending = false;
    aiDerivativeActive = false;

    aiDiscardsUsedThisTurn = 0;

    const pShields = document.getElementById("player-defence-shields");
    const aShields = document.getElementById("ai-defence-shields");
    if (pShields) pShields.classList.remove("infinity-active");
    if (aShields) aShields.classList.remove("infinity-active");
}


// =====================================
// SCREEN MANAGEMENT
// =====================================

function hideAllNumeraScreens() {
    modeScreen.classList.add("hidden");
    aiScreen.classList.add("hidden");
    friendsScreen.classList.add("hidden");
}

function showNumeraModeSelect() {
    cancelCardDeal();
    hideEndScreen();
    hideQuitConfirmation();
    hideRulesModalIfOpen();
    hideAllNumeraScreens();

    if (typeof destroyMultiplayer === "function") {
        destroyMultiplayer();
    }

    gameMode = "ai";

    modeScreen.classList.remove("hidden");
}

function startAIGame() {
    gameMode = "ai";
    setGamePaused(false);
    hideQuitConfirmation();
    hideRulesModalIfOpen();
    hideAllNumeraScreens();

    aiScreen.classList.remove("hidden");

    initializeAIMatch();
}

function startFriendsGame() {
    setGamePaused(false);
    hideQuitConfirmation();
    hideRulesModalIfOpen();
    hideAllNumeraScreens();

    friendsScreen.classList.remove("hidden");

    const hostPanel = document.getElementById("host-panel");
    const joinPanel = document.getElementById("join-panel");

    if (hostPanel) hostPanel.classList.add("hidden");
    if (joinPanel) joinPanel.classList.add("hidden");

    if (typeof destroyMultiplayer === "function") {
        destroyMultiplayer();
    }
}


// =====================================
// QUIT CONFIRMATION
// =====================================

function showQuitConfirmation() {
    setGamePaused(true);
    quitConfirmationModal.classList.remove("hidden");
    cancelQuitButton.focus();
}

function hideQuitConfirmation() {
    quitConfirmationModal.classList.add("hidden");
    setGamePaused(false);
}

function confirmQuit() {
    if (gameMode === "online-host" && typeof sendToPeer === "function") {
        sendToPeer({ type: "opponent-quit" });
    }
    cancelCardDeal();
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

function openRulesModal() {
    if (!rulesModal) return;
    setGamePaused(true);
    rulesModal.classList.remove("hidden");
    resetRulesTabs();
    closeRulesButton.focus();
}

function closeRulesModal() {
    if (!rulesModal) return;
    rulesModal.classList.add("hidden");

    if (quitConfirmationModal.classList.contains("hidden")) {
        setGamePaused(false);
    }
}

function hideRulesModalIfOpen() {
    if (!rulesModal) return;
    if (!rulesModal.classList.contains("hidden")) {
        rulesModal.classList.add("hidden");
    }
}


// =====================================
// AI MATCH INITIALIZATION
// =====================================

async function initializeAIMatch() {
    cancelCardDeal();
    hideEndScreen();

    playerDamageDealt  = 0;
    playerDamageTaken  = 0;
    playerHealingTotal = 0;
    playerCardsPlayed  = 0;

    aiHealingTotal = 0;
    aiCardsPlayed  = 0;

    matchStartTime = Date.now();
    matchEndTime   = null;

    playerHand = [];
    aiHand = [];

    selectedOperatorIndex = -1;
    hasPlayedThisTurn = false;

    playerHealth = MAX_HEALTH;
    aiHealth = MAX_HEALTH;

    playerDefence = PLAYER_STARTING_DEFENCE;
    aiDefence = AI_STARTING_DEFENCE;

    playerDiscardsRemaining = MAX_DISCARDS;
    aiDiscardsRemaining = MAX_DISCARDS;

    playerAttackBoostRounds = 0;
    aiAttackBoostRounds = 0;

    playerDamageReductionRounds = 0;
    aiDamageReductionRounds = 0;

    playerBuffAppliedThisTurn = false;
    aiBuffAppliedThisTurn = false;

    playerPileIndex = 1;
    aiPileIndex = 1;

    playerPendingBuffer = [];
    aiPendingBuffer = [];

    playerModuloNextTurn = false;
    playerModuloActive = false;

    aiModuloNextTurn = false;
    aiModuloActive = false;

    playerInfinityPending = false;
    playerInfinityActive = false;

    aiInfinityPending = false;
    aiInfinityActive = false;

    playerDerivativePending = false;
    playerDerivativeActive = false;
    aiDerivativePending = false;
    aiDerivativeActive = false;

    playerExtraMoveNextTurn = false;
    aiExtraMoveNextTurn = false;

    playerInSquareTurn = false;
    aiInSquareTurn = false;

    playerMovesRemaining = 1;
    aiMovesRemaining = 1;

    aiDiscardsUsedThisTurn = 0;

    aiPersonalityName = null;
    if (window.AI && typeof window.AI.choosePersonality === "function") {
        aiPersonalityName = window.AI.choosePersonality();
        if (aiPersonalityName) {
            console.log(`[DEV] AI personality: ${aiPersonalityName}`);
        } else {
            console.warn("No AI personalities registered — falling back to random.");
        }
    }

    roundNumber = 1;
    roundStarter = null;
    roundTurnsCompleted = 0;
    currentTurn = null;

    updateHealthDisplay();
    updateStatusIndicators();

    const roundDisplay = document.getElementById("round-number");
    if (roundDisplay) {
        roundDisplay.textContent = "01";
    }

    buildCardDealInterface();

    aiHand = drawInitialHand();

    // ONLINE HOST — send the guest their hand immediately so they can see
    // cards while the host's own deal animation still plays
    if (gameMode === "online-host" && typeof sendToPeer === "function") {
        sendToPeer({ type: "state", state: buildSerializableState() });
        sendToPeer({ type: "deal-cards" });
    }

    const sequenceId = ++cardDealSequence;
    await dealPlayerHand(sequenceId);

    if (sequenceId !== cardDealSequence) return;

    matchActive = true;

    roundStarter = Math.random() < 0.5 ? "player" : "ai";

    console.log(`The first turn belongs to: ${roundStarter}.`);

    startTurn(roundStarter);
}


// =====================================
// STATE MIRROR HELPERS (used by numera-multiplayer.js)
// =====================================

function capturePlayerStatus() {
    return {
        attackBoostRounds: playerAttackBoostRounds,
        damageReductionRounds: playerDamageReductionRounds,
        moduloActive: playerModuloActive,
        moduloNextTurn: playerModuloNextTurn,
        infinityPending: playerInfinityPending,
        infinityActive: playerInfinityActive,
        derivativePending: playerDerivativePending,
        derivativeActive: playerDerivativeActive,
        extraMoveNextTurn: playerExtraMoveNextTurn,
        inSquareTurn: playerInSquareTurn,
        movesRemaining: playerMovesRemaining
    };
}

function captureAIStatus() {
    return {
        attackBoostRounds: aiAttackBoostRounds,
        damageReductionRounds: aiDamageReductionRounds,
        moduloActive: aiModuloActive,
        moduloNextTurn: aiModuloNextTurn,
        infinityPending: aiInfinityPending,
        infinityActive: aiInfinityActive,
        derivativePending: aiDerivativePending,
        derivativeActive: aiDerivativeActive,
        extraMoveNextTurn: aiExtraMoveNextTurn,
        inSquareTurn: aiInSquareTurn,
        movesRemaining: aiMovesRemaining
    };
}

function buildSerializableState() {
    return {
        playerHealth,
        aiHealth,
        playerDefence,
        aiDefence,
        playerDiscardsRemaining,
        aiDiscardsRemaining,

        // Host's hand is hidden from guest
        playerHand: playerHand.map(() => null),
        // Guest's hand fully visible to guest
        aiHand: aiHand.map(c => (c ? { ...c } : null)),

        playerStatus: capturePlayerStatus(),
        aiStatus: captureAIStatus(),

        playedCards: {
            playerPile1: playerPlayedPiles[1],
            playerPile2: playerPlayedPiles[2],
            aiPile1: aiPlayedPiles[1],
            aiPile2: aiPlayedPiles[2]
        },

        currentTurn,
        roundNumber,
        matchActive,

        // Guest's end-screen stats
        guestStats: {
            damageDealt: playerDamageTaken,
            damageTaken: playerDamageDealt,
            healing: aiHealingTotal,
            cardsPlayed: aiCardsPlayed
        }
    };
}


// =====================================
// EVENT LISTENERS
// =====================================

modeBackButton.addEventListener("click", () => {
    window.location.href = "../index.html";
});

playAIButton.addEventListener("click", () => {
    startAIGame();
});

playFriendsButton.addEventListener("click", () => {
    startFriendsGame();
});

aiBackButton.addEventListener("click", () => {
    showQuitConfirmation();
});

confirmQuitButton.addEventListener("click", () => {
    confirmQuit();
});

cancelQuitButton.addEventListener("click", () => {
    hideQuitConfirmation();
});

document.addEventListener("keydown", event => {
    if (
        event.key === "Escape" &&
        !quitConfirmationModal.classList.contains("hidden")
    ) {
        hideQuitConfirmation();
        return;
    }

    if (
        event.key === "Escape" &&
        rulesModal &&
        !rulesModal.classList.contains("hidden")
    ) {
        closeRulesModal();
    }
});

friendsBackButton.addEventListener("click", () => {
    showNumeraModeSelect();
});

friendsReturnButton.addEventListener("click", () => {
    showNumeraModeSelect();
});


// =====================================
// RULES MODAL LISTENERS
// =====================================

if (matchRulesButton) {
    matchRulesButton.addEventListener("click", openRulesModal);
}

if (closeRulesButton) {
    closeRulesButton.addEventListener("click", closeRulesModal);
}

if (rulesModal) {
    rulesModal.addEventListener("click", event => {
        if (event.target === rulesModal) {
            closeRulesModal();
        }
    });
}

initRulesTabs();


// =====================================
// END SCREEN BUTTONS
// =====================================

endScreenRematchButton.addEventListener("click", () => {
    hideEndScreen();
    initializeAIMatch();
});

endScreenMenuButton.addEventListener("click", () => {
    hideEndScreen();
    showNumeraModeSelect();
});