// =====================================
// NUMERA — GAME LOGIC
// =====================================

"use strict";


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
// SMALL HELPERS
// =====================================

// Set to true to see the game's step-by-step messages in the console.
const NUMERA_DEBUG = false;

function numeraLog(...args) {
    if (NUMERA_DEBUG) console.log(...args);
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

// Card text is escaped before it goes into innerHTML, because in online
// play the card data arrives from the other player's browser.
function numeraEscape(value) {
    return String(value).replace(/[&<>"']/g, character => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    }[character]));
}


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
let numeraEndScreenTimer = null;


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


// The game is paused while either dialog is open, and only then.
function numeraSyncPause() {
    const quitOpen =
        Boolean(quitConfirmationModal) &&
        !quitConfirmationModal.classList.contains("hidden");

    const rulesOpen =
        Boolean(rulesModal) &&
        !rulesModal.classList.contains("hidden");

    setGamePaused(quitOpen || rulesOpen);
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
    const numerals = [
        drawRandomCard(numeralCards),
        drawRandomCard(numeralCards)
    ].sort((a, b) => Number(a.symbol) - Number(b.symbol));

    const operators = [
        drawRandomCard(operatorCards),
        drawRandomCard(operatorCards)
    ];

    const functions = [
        drawRandomCard(functionCards),
        drawRandomCard(functionCards)
    ];

    return [...numerals, ...operators, ...functions];
}

function drawReplacementCard(index) {
    return drawRandomCard(handCollections[index]);
}

// Fills empty slots only. The numerals are NOT re-sorted here: the screen
// only redraws the empty slots, so sorting would make the cards you see
// differ from the cards in the hand.
function refillHand(hand) {
    for (let i = 0; i < hand.length; i++) {
        if (hand[i] === null || hand[i] === undefined) {
            hand[i] = drawReplacementCard(i);
        }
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
        numeraLog("AI Infinity nullified the incoming attack.");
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
        numeraLog(`Player Lifesteal: recovered ${actualHealing} HP.`);
        updateStatusIndicators();
    } else {
        updateHealthDisplay();
    }

    return actualDamageDealt;
}

function damagePlayer(baseDamage) {
    if (playerInfinityActive) {
        numeraLog("Player Infinity nullified the incoming attack.");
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
        numeraLog(`AI Lifesteal: recovered ${actualHealing} HP.`);
        updateStatusIndicators();
    } else {
        updateHealthDisplay();
    }

    return actualDamageDealt;
}


// =====================================
// STATUS INDICATORS
// =====================================

// The styles that used to be injected here now live in css/numera-game.css.
// This stays as an empty function so a script that still calls it keeps working.
function installStatusStyles() {}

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

function buildStatusChips(side) {
    const isPlayer = side === "player";

    const boostRounds = isPlayer
        ? playerAttackBoostRounds
        : aiAttackBoostRounds;

    const halfRounds = isPlayer
        ? playerDamageReductionRounds
        : aiDamageReductionRounds;

    const lifesteal = isPlayer
        ? playerModuloActive || playerModuloNextTurn
        : aiModuloActive || aiModuloNextTurn;

    const infinity = isPlayer
        ? playerInfinityPending || playerInfinityActive
        : aiInfinityPending || aiInfinityActive;

    // The Derivative that hurts this side was cast by the other side.
    const derivative = isPlayer
        ? aiDerivativePending || aiDerivativeActive
        : playerDerivativePending || playerDerivativeActive;

    const doubleTurn = isPlayer
        ? playerExtraMoveNextTurn
        : aiExtraMoveNextTurn;

    const chips = [];

    if (boostRounds > 0) {
        chips.push({ kind: "buff", text: `Double Damage ×${boostRounds}` });
    }
    if (halfRounds > 0) {
        chips.push({ kind: "debuff", text: `Half Damage ×${halfRounds}` });
    }
    if (lifesteal) {
        chips.push({ kind: "lifesteal", text: "Lifesteal" });
    }
    if (infinity) {
        chips.push({ kind: "buff", text: "Infinity" });
    }
    if (derivative) {
        chips.push({ kind: "debuff", text: "Derivative" });
    }
    if (doubleTurn) {
        chips.push({ kind: "buff", text: "Double Turn" });
    }

    return chips;
}

function renderStatusChips(containerId, chips) {
    const container = document.getElementById(containerId);
    if (!container) return;

    container.replaceChildren(
        ...chips.map(chip => {
            const element = document.createElement("span");
            element.className = `numera-status ${chip.kind}`;
            element.textContent = chip.text;
            return element;
        })
    );
}

function updateStatusIndicators() {
    renderStatusChips("player-status-effects", buildStatusChips("player"));
    renderStatusChips("ai-status-effects", buildStatusChips("ai"));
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
        // Recasting keeps whichever is longer, so a weak cast can never
        // shorten an effect that is already running.
        if (effectType === "multiplication") {
            if (affectedPlayer === "player") {
                playerAttackBoostRounds = Math.max(playerAttackBoostRounds, rounds);
            } else {
                aiAttackBoostRounds = Math.max(aiAttackBoostRounds, rounds);
            }
        } else {
            if (affectedPlayer === "player") {
                playerDamageReductionRounds = Math.max(playerDamageReductionRounds, rounds);
            } else {
                aiDamageReductionRounds = Math.max(aiDamageReductionRounds, rounds);
            }
        }

        updateStatusIndicators();
        numeraLog(`${affectedPlayer}: ${incomingEffectName} activated for ${rounds} rounds.`);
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
        numeraLog(`${affectedPlayer}: ${incomingEffectName} and ${opposingEffectName} cancelled each other out.`);
    } else if (rounds > opposingRounds) {
        if (affectedPlayer === "player") {
            playerAttackBoostRounds = effectType === "multiplication" ? difference : 0;
            playerDamageReductionRounds = effectType === "division" ? difference : 0;
        } else {
            aiAttackBoostRounds = effectType === "multiplication" ? difference : 0;
            aiDamageReductionRounds = effectType === "division" ? difference : 0;
        }
        numeraLog(`${affectedPlayer}: ${incomingEffectName} overpowered ${opposingEffectName}. ${incomingEffectName} remains for ${difference} rounds.`);
    } else {
        if (affectedPlayer === "player") {
            playerAttackBoostRounds = effectType === "division" ? difference : 0;
            playerDamageReductionRounds = effectType === "multiplication" ? difference : 0;
        } else {
            aiAttackBoostRounds = effectType === "division" ? difference : 0;
            aiDamageReductionRounds = effectType === "multiplication" ? difference : 0;
        }
        numeraLog(`${affectedPlayer}: ${opposingEffectName} resisted ${incomingEffectName}. ${opposingEffectName} remains for ${difference} rounds.`);
    }

    updateStatusIndicators();
}

function applyMultiplicationEffect(owner, rounds) {
    if (rounds <= 0) return;

    const before = owner === "player"
        ? playerAttackBoostRounds
        : aiAttackBoostRounds;

    resolveOpposingOperatorEffects(owner, "multiplication", rounds);

    const after = owner === "player"
        ? playerAttackBoostRounds
        : aiAttackBoostRounds;

    // Only a boost that actually got stronger skips this turn's countdown.
    if (after > before) {
        if (owner === "player") {
            playerBuffAppliedThisTurn = true;
        } else {
            aiBuffAppliedThisTurn = true;
        }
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
                numeraLog(`${owner}: Absolute Value removed ${cleared}.`);
            } else {
                numeraLog(`${owner}: Absolute Value found no active debuffs.`);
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
                numeraLog(`${owner}: Modulo activated for this turn.`);
            } else {
                if (isPlayer) {
                    playerModuloNextTurn = true;
                } else {
                    aiModuloNextTurn = true;
                }
                updateStatusIndicators();
                numeraLog(`${owner}: Modulo scheduled for the next turn.`);
            }
            break;
        }

        case "x²": {
            if (duringSquareTurn) {
                numeraLog(`${owner}: Cannot chain Square during a Square turn.`);
                break;
            }
            if (isPlayer) {
                playerExtraMoveNextTurn = true;
            } else {
                aiExtraMoveNextTurn = true;
            }
            numeraLog(`${owner}: Square grants two moves on the next turn.`);
            break;
        }

        case "∞": {
            if (isPlayer) {
                playerInfinityPending = true;
            } else {
                aiInfinityPending = true;
            }
            numeraLog(`${owner}: Infinity activated. The opponent's next turn will be completely nullified.`);
            break;
        }

        case "d/dx": {
            if (isPlayer) {
                playerDerivativePending = true;
            } else {
                aiDerivativePending = true;
            }
            numeraLog(`${owner}: Derivative activated. Enemy numerals will be zeroed next turn.`);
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
            numeraLog(`${owner}: Multiplication by zero has no effect.`);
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
                numeraLog(`${owner}: Division zeroed by d/dx — no effect.`);
            } else {
                if (owner === "player") {
                    playerInfinityPending = true;
                    numeraLog("Division by zero triggered Infinity! The AI's next turn will be nullified.");
                } else {
                    aiInfinityPending = true;
                    numeraLog("AI Division by zero triggered Infinity! Your next turn will be nullified.");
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
            numeraLog(`Subtraction: dealt ${damageAI(baseDamage)} damage.`);
        } else {
            numeraLog(`AI Subtraction: dealt ${damagePlayer(baseDamage)} damage.`);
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
            numeraLog(`Addition: healed ${healPlayer(healAmount)} HP.`);
        } else {
            numeraLog(`AI Addition: healed ${healAI(healAmount)} HP.`);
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
            numeraLog("Player Infinity is active. AI attacks are nullified this turn.");
        }
    } else if (owner === "player") {
        aiInfinityActive = aiInfinityPending;
        aiInfinityPending = false;

        if (aiInfinityActive) {
            const el = document.getElementById("ai-defence-shields");
            if (el) el.classList.add("infinity-active");
            numeraLog("AI Infinity is active. Player attacks are nullified this turn.");
        }
    }

    updateStatusIndicators();
}

function endInfinityTurn(owner) {
    if (owner === "ai") {
        if (playerInfinityActive) {
            const el = document.getElementById("player-defence-shields");
            if (el) el.classList.remove("infinity-active");
            numeraLog("Player Infinity has expired.");
        }
        playerInfinityActive = false;
    } else if (owner === "player") {
        if (aiInfinityActive) {
            const el = document.getElementById("ai-defence-shields");
            if (el) el.classList.remove("infinity-active");
            numeraLog("AI Infinity has expired.");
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
            numeraLog("Player's d/dx is active. AI numerals zeroed this turn.");
        }
    } else if (owner === "player") {
        aiDerivativeActive = aiDerivativePending;
        aiDerivativePending = false;
        if (aiDerivativeActive) {
            numeraLog("AI's d/dx is active. Your numerals zeroed this turn.");
        }
    }

    updateStatusIndicators();
}

function endDerivativeTurn(owner) {
    if (owner === "ai") {
        if (playerDerivativeActive) {
            numeraLog("Player's d/dx has expired.");
        }
        playerDerivativeActive = false;
    } else if (owner === "player") {
        if (aiDerivativeActive) {
            numeraLog("AI's d/dx has expired.");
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
        numeraLog(`${owner}: Modulo activated for this turn.`);
    }

    updateStatusIndicators();
}

// Lifesteal deliberately does NOT expire here. By the game's rules it
// persists, even across turns, until a damaging hit lands (damageAI and
// damagePlayer clear it). Kept as a function so the turn flow stays uniform.
function endModuloTurn(owner) {
    updateStatusIndicators();
}


// =====================================
// CARD DEALING STYLES
// =====================================

// The styles that used to be injected here now live in css/numera-game.css.
// This stays as an empty function so a script that still calls it keeps working.
function installCardDealStyles() {}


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

    const reducedMotion = numeraReducedMotion();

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

    const reducedMotion = numeraReducedMotion();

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

    numeraLog(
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

    isPlayingCard = false;

    // The match was quit or restarted while the new hand was being dealt.
    if (sequenceId !== cardDealSequence || !matchActive) return;

    applySquareBlockToPlayerHand();

    if (handElement && !gamePaused) {
        handElement.classList.remove("turn-locked");
    }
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

    numeraLog(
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
    if (!battleArena || !matchPlaceholder) {
        console.error(
            "NUMERA: .battle-arena or .match-placeholder is missing from the HTML."
        );
        return false;
    }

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

    // Keyboard: Tab to a card, Enter or Space to play it.
    handElement.addEventListener("keydown", event => {
        if (event.key !== "Enter" && event.key !== " ") return;

        const slot = event.target.closest(".hand-card");
        if (!slot) return;

        event.preventDefault();
        activateHandCard(Number(slot.dataset.index));
    });

    handElement.addEventListener("focusin", event => {
        const slot = event.target.closest(".hand-card");
        if (slot) setActiveHandCard(Number(slot.dataset.index));
    });

    handElement.addEventListener("focusout", () => {
        setActiveHandCard(-1);
    });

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

    return true;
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
    activateHandCard(getCardAtPointer(event));
}

// Shared by mouse clicks and the keyboard.
function activateHandCard(index) {
    if (
        index < 0 ||
        currentTurn !== "player" ||
        !matchActive ||
        isPlayingCard ||
        turnBusy ||
        playerMovesRemaining <= 0 ||
        gamePaused
    ) {
        return;
    }

    const card = playerHand[index];
    if (!card) return;

    if (
        card.type === "Function" &&
        card.symbol === "x²" &&
        playerInSquareTurn
    ) {
        numeraLog("Cannot chain Square during a Square turn.");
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

    const reducedMotion = numeraReducedMotion();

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
        numeraLog("[HOST] Sending played:", owner, pileIndex, cards);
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
    slot.tabIndex = 0;
    slot.setAttribute("role", "button");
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
    slot.removeAttribute("tabindex");
    slot.removeAttribute("role");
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

    const reducedMotion = numeraReducedMotion();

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

        numeraLog(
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

        numeraLog(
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

// Everything that happens when a turn is over, in one place.
function concludeTurn(owner) {
    resolveBufferedTurn(owner);
    if (!matchActive) return;

    advanceOperatorEffects(owner);
    endModuloTurn(owner);
    endInfinityTurn(owner);
    endDerivativeTurn(owner);

    if (owner === "player") {
        playerInSquareTurn = false;
        applySquareBlockToPlayerHand();
    } else {
        aiInSquareTurn = false;
    }

    endTurn(owner);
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

            numeraLog(
                `Your extra move is ready. ${playerMovesRemaining} move remaining.`
            );

            return;
        }

        concludeTurn("player");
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

        concludeTurn("ai");
    }
}

function endTurn(owner) {
    if (!matchActive) return;

    numeraLog(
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

    numeraLog(`Round ${roundNumber} has ended.`);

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

    numeraLog(`Round ${roundNumber} begins.`);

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

    const reducedMotion = numeraReducedMotion();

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

// Turns whatever the external AI returned into a move we know is legal.
// Returns null if the choice cannot be played.
function normaliseAIChoice(chosen) {
    if (!chosen || typeof chosen.kind !== "string") return null;

    switch (chosen.kind) {
        case "pass":
            return { type: "pass" };

        case "discard":
            return aiDiscardsRemaining > 0 ? { type: "discard" } : null;

        case "function": {
            const card = aiHand[chosen.index];

            if (!card || card.type !== "Function") return null;
            if (card.symbol === "x²" && aiInSquareTurn) return null;

            return { type: "function", indices: [chosen.index] };
        }

        case "operator": {
            const operator = aiHand[chosen.operatorIndex];
            const numeral = aiHand[chosen.numeralIndex];

            if (!operator || operator.type !== "Operator") return null;
            if (!numeral || numeral.type !== "Numeral") return null;

            return {
                type: "operator",
                indices: [chosen.operatorIndex, chosen.numeralIndex]
            };
        }

        default:
            return null;
    }
}

// Asks the external AI first. If it is missing, throws, or returns
// something illegal, a random legal move is used so the match never stalls.
function chooseAIMove() {
    const externalAI = window.AI;

    if (
        externalAI &&
        typeof externalAI.decideMove === "function" &&
        typeof externalAI.getLegalMoves === "function"
    ) {
        try {
            const state = buildAIState();
            const legalMoves = externalAI.getLegalMoves(state);
            const move = normaliseAIChoice(
                externalAI.decideMove(state, legalMoves)
            );

            if (move) return move;

            console.warn("The AI returned a move that cannot be played. Using a random one.");
        } catch (error) {
            console.warn("The AI failed. Using a random move.", error);
        }
    }

    if (
        aiDiscardsUsedThisTurn === 0 &&
        aiDiscardsRemaining > 0 &&
        Math.random() < 0.20
    ) {
        return { type: "discard" };
    }

    return getRandomAIMove() || { type: "pass" };
}

// Moves the chosen cards from the AI's hand into its pending plays.
function commitAIPlay(move) {
    if (move.type === "function") {
        const [index] = move.indices;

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

    aiCardsPlayed += move.indices.length;
}

// The AI has nothing (more) to play: finish its turn now.
function finishAITurn() {
    turnBusy = false;
    aiMovesRemaining = 0;
    concludeTurn("ai");
}


// =====================================
// AI — MAIN TURN
// =====================================

async function runAITurn() {
    if (!matchActive || currentTurn !== "ai" || turnBusy) return;

    turnBusy = true;

    await wait(750);
    await waitForUnpause();

    if (!matchActive || currentTurn !== "ai") {
        turnBusy = false;
        return;
    }

    const move = chooseAIMove();

    if (move.type === "pass") {
        finishAITurn();
        return;
    }

    if (move.type === "discard") {
        turnBusy = false;

        await performAIDiscard();
        await waitForUnpause();

        if (!matchActive) return;

        runAITurn();
        return;
    }

    const cards = move.indices.map(index => aiHand[index]);

    await displayPlayedCards("ai", cards, move.indices);
    await waitForUnpause();

    if (!matchActive) {
        turnBusy = false;
        return;
    }

    commitAIPlay(move);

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

    numeraEndScreenTimer = setTimeout(showEndScreen, 900);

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

    playerPlayedPiles = { 1: [], 2: [] };
    aiPlayedPiles = { 1: [], 2: [] };

    // A pending "show the end screen" must not appear after a quit.
    clearTimeout(numeraEndScreenTimer);
    numeraEndScreenTimer = null;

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
    quitConfirmationModal.classList.remove("hidden");
    numeraSyncPause();
    cancelQuitButton.focus();
}

function hideQuitConfirmation() {
    quitConfirmationModal.classList.add("hidden");
    numeraSyncPause();
}

// "Continue playing": close the dialog and put focus back on Quit.
function cancelQuit() {
    hideQuitConfirmation();
    if (aiBackButton) aiBackButton.focus();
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

    rulesModal.classList.remove("hidden");
    numeraSyncPause();
    resetRulesTabs();
    closeRulesButton.focus();
}

function closeRulesModal() {
    if (!rulesModal) return;

    rulesModal.classList.add("hidden");
    numeraSyncPause();

    if (matchRulesButton) matchRulesButton.focus();
}

function hideRulesModalIfOpen() {
    if (!rulesModal) return;

    if (!rulesModal.classList.contains("hidden")) {
        rulesModal.classList.add("hidden");
        numeraSyncPause();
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
            numeraLog(`[DEV] AI personality: ${aiPersonalityName}`);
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

    if (!buildCardDealInterface()) return;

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

    numeraLog(`The first turn belongs to: ${roundStarter}.`);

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
// REQUIRED HTML
// =====================================

// If numera.html does not match this script, say exactly what is missing
// instead of failing somewhere in the middle of a match.
(function checkRequiredElements() {
    const requiredIds = [
        "numera-mode-screen", "numera-ai-screen", "numera-friends-screen",
        "mode-back-button", "play-ai-button", "play-friends-button",
        "ai-back-button", "friends-back-button", "friends-return-button",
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
    window.location.href = "../index.html";
});

numeraOn(playAIButton, "click", startAIGame);
numeraOn(playFriendsButton, "click", startFriendsGame);

numeraOn(aiBackButton, "click", showQuitConfirmation);
numeraOn(confirmQuitButton, "click", confirmQuit);
numeraOn(cancelQuitButton, "click", cancelQuit);

numeraOn(friendsBackButton, "click", showNumeraModeSelect);
numeraOn(friendsReturnButton, "click", showNumeraModeSelect);


// =====================================
// KEYBOARD: ESCAPE AND FOCUS TRAP
// =====================================

function getOpenDialog() {
    return [quitConfirmationModal, rulesModal, endScreenModal].find(
        modal => modal && !modal.classList.contains("hidden")
    ) || null;
}

document.addEventListener("keydown", event => {
    const dialog = getOpenDialog();

    if (event.key === "Escape") {
        if (dialog === quitConfirmationModal) {
            cancelQuit();
        } else if (dialog === rulesModal) {
            closeRulesModal();
        } else if (
            !dialog &&
            matchActive &&
            !isPlayingCard &&
            selectedOperatorIndex !== -1
        ) {
            // Escape cancels a selected operator.
            selectedOperatorIndex = -1;
            clearOperatorSelection();
        }
        return;
    }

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
    if (event.target === rulesModal) {
        closeRulesModal();
    }
});

if (rulesModal) initRulesTabs();


// =====================================
// END SCREEN BUTTONS
// =====================================

numeraOn(endScreenRematchButton, "click", () => {
    hideEndScreen();
    initializeAIMatch();
});

numeraOn(endScreenMenuButton, "click", () => {
    hideEndScreen();
    showNumeraModeSelect();
});