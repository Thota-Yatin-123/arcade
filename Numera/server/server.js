// =====================================
// NUMERA — SERVER-AUTHORITATIVE GAME SERVER
// =====================================
//
// The server owns the deck, both hands, health/defence, status effects,
// damage, turn order and round flow. Clients only:
//   1. send intents  ("play-op", "play-fn", "discard")
//   2. render what the server tells them ("game-update")
//
// Seats: 0 = host, 1 = guest (or the built-in AI in "ai" rooms).
// Every client receives a PERSONALISED view: "you" and "opponent".
// The opponent's hand is never sent, only which slots are filled.
//
// ── Client → server events ──────────────────────────────────
//   create-room                 host a friend room
//   join-room(code)             join a friend room
//   start-match                 host only, once the guest has joined
//   create-ai-match             solo match against the server AI
//   action(action)              { type: "play-op", operatorIndex, numeralIndex }
//                               { type: "play-fn", index }
//                               { type: "discard" }
//   request-rematch             after a match has ended
//   emote(text)                 quick emote, relayed to the opponent
//   leave-room                  quit to the menu
//
// ── Server → client events ──────────────────────────────────
//   room-created {code, mode}   room-joined {code}   peer-joined
//   peer-disconnect             opponent-quit        rematch-requested
//   opponent-emote(text)
//   error-message(text)         action-rejected {reason, action}
//   game-update {seq, events, state}
//        events = ordered things that just happened (for animation)
//        state  = the full authoritative snapshot (for correctness)
//
// =====================================

"use strict";

const express = require("express");
const http = require("http");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const { Server } = require("socket.io");
const aiEngine = require("./ai-engine");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// Find the Arcade root by walking up until we find index.html.
function findArcadeRoot() {
    const candidates = [
        path.join(__dirname, "../.."), // Local (Numera/server -> Arcade)
        path.join(__dirname, ".."),    // PaaS (server folder only)
        path.join(__dirname, ".")      // Fallback
    ];
    for (const c of candidates) {
        if (fs.existsSync(path.join(c, "index.html"))) {
            return c;
        }
    }
    return candidates[0];
}

const ROOT = findArcadeRoot();
console.log("Serving static files from:", ROOT);

app.use(express.static(ROOT));
app.get("/health", (_req, res) => res.send("ok"));

const PORT = process.env.PORT || 3000;


// =====================================
// GAME CONSTANTS
// =====================================

const MAX_HEALTH = 100;
const STARTING_DEFENCE = 0.30;
const DEFENCE_LOSS_PER_DISCARD = 0.10;
const MAX_DISCARDS = 3;
const HAND_SIZE = 6;
const LIFESTEAL_RATIO = 0.25;
const BASE_EFFECT = 5;              // damage / heal = BASE_EFFECT * (numeral + 1)

// Pacing. The server is the clock: these give the clients time to play
// their animations before the next step of the match happens.
const TIMING = {
    resolveMs: 1000,                // after the last card of a turn, before it resolves
    roundEndMs: 1200,               // played cards vaporise
    dealBaseMs: 300,                // dealing animation: fixed part...
    dealPerCardMs: 800,             // ...plus this much per card dealt
    aiThinkMs: 750                  // AI "thinking" time before each action
};

// Emotes closer together than this are dropped (clients wait 2.5 s).
const EMOTE_MIN_GAP_MS = 2000;


// =====================================
// CARDS AND DECK
// =====================================

const NUMERALS = [
    { type: "Numeral", name: "Zero",  symbol: "0" },
    { type: "Numeral", name: "One",   symbol: "1" },
    { type: "Numeral", name: "Two",   symbol: "2" },
    { type: "Numeral", name: "Three", symbol: "3" },
    { type: "Numeral", name: "Four",  symbol: "4" },
    { type: "Numeral", name: "Five",  symbol: "5" }
];

const OPERATORS = [
    { type: "Operator", name: "Addition",       symbol: "+" },
    { type: "Operator", name: "Subtraction",    symbol: "−" },
    { type: "Operator", name: "Multiplication", symbol: "×" },
    { type: "Operator", name: "Division",       symbol: "÷" }
];

const FUNCTIONS = [
    { type: "Function", name: "Absolute Value", symbol: "|x|" },
    { type: "Function", name: "Modulo",         symbol: "%" },
    { type: "Function", name: "Square",         symbol: "x²" },
    { type: "Function", name: "Infinity",       symbol: "∞" },
    { type: "Function", name: "Derivative",     symbol: "d/dx" }
];

// Each hand slot always holds the same kind of card:
// slots 0-1 numerals, 2-3 operators, 4-5 functions.
const SLOT_COLLECTIONS = [NUMERALS, NUMERALS, OPERATORS, OPERATORS, FUNCTIONS, FUNCTIONS];

class Deck {
    constructor() {
        this.nextId = 1;
    }

    // Draws with replacement from a collection, using a secure RNG.
    // Every card gets a unique id so clients can track it while animating.
    draw(collection) {
        const template = collection[crypto.randomInt(collection.length)];
        return { id: this.nextId++, ...template };
    }

    drawForSlot(slotIndex) {
        return this.draw(SLOT_COLLECTIONS[slotIndex]);
    }

    drawOpeningHand() {
        const hand = SLOT_COLLECTIONS.map((_, i) => this.drawForSlot(i));
        const [low, high] = [hand[0], hand[1]].sort(
            (a, b) => Number(a.symbol) - Number(b.symbol)
        );
        hand[0] = low;
        hand[1] = high;
        return hand;
    }

    // Fills empty slots only (no re-sorting). Returns the indices it filled.
    refill(hand) {
        const filled = [];
        for (let i = 0; i < hand.length; i++) {
            if (hand[i] === null || hand[i] === undefined) {
                hand[i] = this.drawForSlot(i);
                filled.push(i);
            }
        }
        return filled;
    }
}

function cloneCard(card) {
    return card ? { ...card } : null;
}


// =====================================
// PLAYER STATE
// =====================================

function createPlayer() {
    return {
        health: MAX_HEALTH,
        defence: STARTING_DEFENCE,
        discardsRemaining: MAX_DISCARDS,
        discardsUsedThisTurn: 0,

        hand: new Array(HAND_SIZE).fill(null),

        movesRemaining: 0,
        inSquareTurn: false,
        extraMoveNextTurn: false,
        pileIndex: 1,
        pendingBuffer: [],

        // Operator effects (rounds remaining)
        attackBoostRounds: 0,           // Double Damage on this player's attacks
        damageReductionRounds: 0,       // Half Damage on this player's attacks
        buffAppliedThisTurn: false,

        // Function effects
        moduloNextTurn: false,
        moduloActive: false,            // lifesteal, lasts until a hit lands
        infinityPending: false,         // becomes active when the opponent's turn starts
        infinityActive: false,          // this player is immune during the opponent's turn
        derivativePending: false,       // becomes active when the opponent's turn starts
        derivativeActive: false,        // this player's d/dx is zeroing the opponent's numerals

        stats: {
            damageDealt: 0,
            damageTaken: 0,
            healing: 0,
            cardsPlayed: 0,
            discardsUsed: 0
        }
    };
}

function statusOf(p) {
    return {
        attackBoostRounds: p.attackBoostRounds,
        damageReductionRounds: p.damageReductionRounds,
        moduloActive: p.moduloActive,
        moduloNextTurn: p.moduloNextTurn,
        infinityPending: p.infinityPending,
        infinityActive: p.infinityActive,
        derivativePending: p.derivativePending,
        derivativeActive: p.derivativeActive,
        extraMoveNextTurn: p.extraMoveNextTurn
    };
}

function emptyPiles() {
    return { 1: [], 2: [] };
}

function isSlotIndex(n) {
    return Number.isInteger(n) && n >= 0 && n < HAND_SIZE;
}

function numeralValue(card) {
    return Number(card.symbol);
}

function bestNumeral(plays) {
    return plays.reduce((best, p) => Math.max(best, numeralValue(p.numeral)), 0);
}

function roundTenths(x) {
    return Math.round(x * 10) / 10;     // keeps defence free of 0.1999999… drift
}


// =====================================
// THE GAME
// =====================================
//
// Phases:
//   idle        not started
//   dealing     cards are being dealt; next step starts the turn
//   action      the current seat may play / discard
//   resolving   the turn's cards have been played; next step resolves them
//   round-end   both turns done; next step deals the next round
//   over        someone reached 0 HP
//
// Pure game logic: no sockets, no timers. The Room drives it by calling
// step() when a phase's delay has elapsed.

class NumeraGame {
    constructor() {
        this.deck = new Deck();
        this.players = [createPlayer(), createPlayer()];

        this.phase = "idle";
        this.currentSeat = null;
        this.roundNumber = 1;
        this.roundStarter = null;
        this.roundTurnsCompleted = 0;

        this.winner = null;             // 0 | 1 | "draw" | null
        this.startedAt = null;
        this.endedAt = null;

        this.playedPiles = [emptyPiles(), emptyPiles()];
        this.lastDealCount = 0;
        this.events = [];
    }

    // ── events ──────────────────────

    emit(type, data = {}) {
        this.events.push({ type, ...data });
    }

    drainEvents() {
        const events = this.events;
        this.events = [];
        return events;
    }

    // ── match lifecycle ─────────────

    start() {
        this.deck = new Deck();
        this.players = [createPlayer(), createPlayer()];
        this.playedPiles = [emptyPiles(), emptyPiles()];
        this.events = [];

        this.roundNumber = 1;
        this.roundTurnsCompleted = 0;
        this.currentSeat = null;
        this.winner = null;
        this.startedAt = Date.now();
        this.endedAt = null;
        this.roundStarter = crypto.randomInt(2);

        this.players.forEach(p => { p.hand = this.deck.drawOpeningHand(); });

        this.lastDealCount = HAND_SIZE;
        this.phase = "dealing";

        this.emit("match-start", { starter: this.roundStarter });

        for (let seat = 0; seat < 2; seat++) {
            this._emitDeal(seat, [...Array(HAND_SIZE).keys()], { opening: true });
        }
    }

    // Performs the next automatic step for the current phase.
    step() {
        switch (this.phase) {
            case "dealing":
                this._startTurn(this.roundStarter);
                break;
            case "resolving":
                this._concludeTurn();
                break;
            case "round-end":
                this._beginNextRound();
                break;
            default:
                break;
        }
    }

    // ── player actions ──────────────

    playOperator(seat, operatorIndex, numeralIndex) {
        const error = this._actionError(seat);
        if (error) return { ok: false, error };

        if (
            !isSlotIndex(operatorIndex) ||
            !isSlotIndex(numeralIndex) ||
            operatorIndex === numeralIndex
        ) {
            return { ok: false, error: "Invalid card selection." };
        }

        const me = this.players[seat];
        const operator = me.hand[operatorIndex];
        const numeral = me.hand[numeralIndex];

        if (!operator || operator.type !== "Operator") {
            return { ok: false, error: "That is not an operator card." };
        }
        if (!numeral || numeral.type !== "Numeral") {
            return { ok: false, error: "That is not a numeral card." };
        }

        this._commitPlay(
            seat,
            { kind: "operator", operator, numeral },
            [operator, numeral],
            [operatorIndex, numeralIndex]
        );

        return { ok: true };
    }

    playFunction(seat, index) {
        const error = this._actionError(seat);
        if (error) return { ok: false, error };

        if (!isSlotIndex(index)) {
            return { ok: false, error: "Invalid card selection." };
        }

        const me = this.players[seat];
        const card = me.hand[index];

        if (!card || card.type !== "Function") {
            return { ok: false, error: "That is not a function card." };
        }
        if (card.symbol === "x²" && me.inSquareTurn) {
            return { ok: false, error: "Square cannot be chained during a Square turn." };
        }

        this._commitPlay(seat, { kind: "function", card }, [card], [index]);

        return { ok: true };
    }

    // Discard: burn the whole hand, draw a fresh one, lose 10% defence.
    // Does not use up a move.
    discard(seat) {
        if (!this.canDiscard(seat)) {
            return {
                ok: false,
                error: this.phase !== "action" || seat !== this.currentSeat
                    ? "It is not your turn."
                    : "No discards remaining."
            };
        }

        const me = this.players[seat];

        me.discardsRemaining--;
        me.discardsUsedThisTurn++;
        me.stats.discardsUsed++;
        me.defence = Math.max(0, roundTenths(me.defence - DEFENCE_LOSS_PER_DISCARD));
        me.hand = this.deck.drawOpeningHand();

        this.emit("discard", {
            seat,
            discardsRemaining: me.discardsRemaining,
            defence: me.defence
        });
        this._emitDeal(seat, [...Array(HAND_SIZE).keys()], { fast: true });

        return { ok: true };
    }

    // Used by the AI when it has nothing (more) to play.
    forceEndTurn(seat) {
        if (this.phase !== "action" || seat !== this.currentSeat) {
            return { ok: false, error: "It is not your turn." };
        }
        this.players[seat].movesRemaining = 0;
        this.phase = "resolving";
        return { ok: true };
    }

    // ── legality ────────────────────

    canDiscard(seat) {
        return (
            this.phase === "action" &&
            seat === this.currentSeat &&
            this.players[seat].discardsRemaining > 0
        );
    }

    getLegalMoves(seat) {
        if (
            this.phase !== "action" ||
            seat !== this.currentSeat ||
            this.players[seat].movesRemaining <= 0
        ) {
            return [];
        }

        const me = this.players[seat];
        const moves = [];

        me.hand.forEach((card, index) => {
            if (!card || card.type !== "Function") return;
            if (card.symbol === "x²" && me.inSquareTurn) return;
            moves.push({ type: "play-fn", index });
        });

        me.hand.forEach((operator, operatorIndex) => {
            if (!operator || operator.type !== "Operator") return;

            me.hand.forEach((numeral, numeralIndex) => {
                if (!numeral || numeral.type !== "Numeral") return;
                moves.push({ type: "play-op", operatorIndex, numeralIndex });
            });
        });

        return moves;
    }

    _actionError(seat) {
        if (this.phase !== "action") return "It is not time to act.";
        if (seat !== this.currentSeat) return "It is not your turn.";
        if (this.players[seat].movesRemaining <= 0) return "No moves remaining.";
        return null;
    }

    // ── turn flow ───────────────────

    _commitPlay(seat, entry, cards, indices) {
        const me = this.players[seat];
        const pile = Math.min(2, Math.max(1, me.pileIndex));

        me.pendingBuffer.push(entry);
        indices.forEach(i => { me.hand[i] = null; });
        me.stats.cardsPlayed += cards.length;
        this.playedPiles[seat][pile] = cards.map(cloneCard);

        this.emit("cards-played", {
            seat,
            pile,
            cards: cards.map(cloneCard),
            indices
        });

        this._completeMove(seat);
    }

    _completeMove(seat) {
        const me = this.players[seat];

        me.movesRemaining--;
        me.pileIndex++;

        // Never leave a player stuck with a move they cannot make.
        if (me.movesRemaining > 0 && this.getLegalMoves(seat).length === 0) {
            me.movesRemaining = 0;
        }

        if (me.movesRemaining <= 0) {
            this.phase = "resolving";
        }
    }

    _startTurn(seat) {
        const me = this.players[seat];
        const opp = this.players[1 - seat];

        this.currentSeat = seat;
        this.phase = "action";

        // The opponent's queued Infinity / Derivative now take effect.
        opp.infinityActive = opp.infinityPending;
        opp.infinityPending = false;
        opp.derivativeActive = opp.derivativePending;
        opp.derivativePending = false;

        me.movesRemaining = me.extraMoveNextTurn ? 2 : 1;
        me.inSquareTurn = me.movesRemaining === 2;
        me.extraMoveNextTurn = false;
        me.pileIndex = 1;
        me.pendingBuffer = [];
        me.discardsUsedThisTurn = 0;

        me.moduloActive = me.moduloActive || me.moduloNextTurn;
        me.moduloNextTurn = false;

        this.emit("turn-start", {
            seat,
            moves: me.movesRemaining,
            square: me.inSquareTurn
        });

        if (this.getLegalMoves(seat).length === 0) {
            me.movesRemaining = 0;
            this.phase = "resolving";
        }
    }

    _concludeTurn() {
        if (this.phase !== "resolving") return;

        const seat = this.currentSeat;
        const me = this.players[seat];
        const opp = this.players[1 - seat];

        this._resolveBufferedTurn(seat);
        if (this.phase === "over") return;

        this._advanceOperatorEffects(me);

        // Whatever the opponent had active against this turn is now spent.
        opp.infinityActive = false;
        opp.derivativeActive = false;
        me.inSquareTurn = false;

        this.emit("turn-end", { seat });

        this.roundTurnsCompleted++;

        if (this.roundTurnsCompleted < 2) {
            this._startTurn(1 - seat);
        } else {
            this._endRound();
        }
    }

    _endRound() {
        this.phase = "round-end";
        this.currentSeat = null;
        this.playedPiles = [emptyPiles(), emptyPiles()];

        this.emit("round-end", { round: this.roundNumber });
    }

    _beginNextRound() {
        if (this.phase !== "round-end") return;

        this.roundNumber++;
        this.roundTurnsCompleted = 0;
        this.roundStarter = 1 - this.roundStarter;

        let maxDealt = 0;

        for (let seat = 0; seat < 2; seat++) {
            const filled = this.deck.refill(this.players[seat].hand);
            maxDealt = Math.max(maxDealt, filled.length);
            if (filled.length > 0) this._emitDeal(seat, filled, {});
        }

        this.emit("round-start", {
            round: this.roundNumber,
            starter: this.roundStarter
        });

        this.lastDealCount = maxDealt;
        this.phase = "dealing";
    }

    _emitDeal(seat, indices, extra) {
        const hand = this.players[seat].hand;

        this.emit("deal", {
            seat,
            indices,
            cards: indices.map(i => cloneCard(hand[i])),    // stripped for the opponent
            ...extra
        });
    }

    // ── turn resolution ─────────────
    // Order: functions → multiplication → division → subtraction → addition.

    _resolveBufferedTurn(seat) {
        const me = this.players[seat];
        const opp = this.players[1 - seat];
        const buffer = me.pendingBuffer;

        if (buffer.length === 0) return;

        const duringSquareTurn = buffer.length > 1;

        // Derivative: while the opponent's d/dx is active every numeral
        // this player plays counts as 0.
        const zero = b => b.kind === "operator"
            ? { ...b, numeral: { ...b.numeral, symbol: "0" } }
            : b;

        let zeroed = opp.derivativeActive;
        let effective = zeroed ? buffer.map(zero) : buffer;

        for (const play of effective.filter(b => b.kind === "function")) {
            this._resolveFunction(seat, play.card, duringSquareTurn);
        }

        // Absolute Value may just have removed the Derivative.
        zeroed = opp.derivativeActive;
        if (!zeroed) effective = buffer;
        if (zeroed) this.emit("derivative-applied", { seat });

        const operators = effective.filter(b => b.kind === "operator");
        const withSymbol = symbol => operators.filter(b => b.operator.symbol === symbol);

        const multiplications = withSymbol("×");
        const divisions = withSymbol("÷");
        const subtractions = withSymbol("−");
        const additions = withSymbol("+");

        // × — Double Damage for N rounds
        if (multiplications.length > 0) {
            const n = bestNumeral(multiplications);

            if (n > 0) {
                const before = me.attackBoostRounds;
                this._applyOpposingEffect(seat, "multiplication", n);

                // Only a boost that actually got stronger skips this turn's countdown.
                if (me.attackBoostRounds > before) me.buffAppliedThisTurn = true;
            }

            this.emit("operator-resolved", { seat, symbol: "×", value: n });
        }

        // ÷ — Half Damage on the opponent for N rounds; ÷0 grants Infinity
        if (divisions.length > 0) {
            const hasZero = divisions.some(b => numeralValue(b.numeral) === 0);
            const n = bestNumeral(divisions);

            if (hasZero && !zeroed) {
                me.infinityPending = true;
                this.emit("divide-by-zero", { seat });
            }

            if (n > 0) this._applyOpposingEffect(seat, "division", n);

            this.emit("operator-resolved", { seat, symbol: "÷", value: n });
        }

        // − — damage
        if (subtractions.length > 0) {
            const n = bestNumeral(subtractions);
            this._damage(seat, BASE_EFFECT * (n + 1));
            this.emit("operator-resolved", { seat, symbol: "−", value: n });

            if (this._endMatchIfDead()) {
                me.pendingBuffer = [];
                return;
            }
        }

        // + — heal
        if (additions.length > 0) {
            const n = bestNumeral(additions);
            this._heal(seat, BASE_EFFECT * (n + 1), "addition");
            this.emit("operator-resolved", { seat, symbol: "+", value: n });
        }

        me.pendingBuffer = [];
    }

    _resolveFunction(seat, card, duringSquareTurn) {
        const me = this.players[seat];
        const opp = this.players[1 - seat];

        switch (card.symbol) {
            case "|x|":
                // Clears Half Damage on me and any Derivative aimed at me.
                me.damageReductionRounds = 0;
                opp.derivativeActive = false;
                opp.derivativePending = false;
                break;

            case "%":
                if (duringSquareTurn) me.moduloActive = true;
                else me.moduloNextTurn = true;
                break;

            case "x²":
                if (!duringSquareTurn) me.extraMoveNextTurn = true;
                break;

            case "∞":
                me.infinityPending = true;
                break;

            case "d/dx":
                me.derivativePending = true;
                break;

            default:
                console.warn("[game] unknown function:", card.symbol);
        }

        this.emit("function-resolved", { seat, symbol: card.symbol });
    }

    // Multiplication boosts the owner's Double Damage; Division gives the
    // opponent Half Damage. Each cancels / reduces the opposite effect on
    // whoever it lands on; a recast never shortens a running effect.
    _applyOpposingEffect(ownerSeat, type, rounds) {
        const affected = this.players[type === "multiplication" ? ownerSeat : 1 - ownerSeat];

        const incomingKey = type === "multiplication"
            ? "attackBoostRounds"
            : "damageReductionRounds";
        const opposingKey = type === "multiplication"
            ? "damageReductionRounds"
            : "attackBoostRounds";

        const opposing = affected[opposingKey];

        if (opposing <= 0) {
            affected[incomingKey] = Math.max(affected[incomingKey], rounds);
            return;
        }

        const difference = Math.abs(rounds - opposing);

        if (rounds === opposing) {
            affected[incomingKey] = 0;
            affected[opposingKey] = 0;
        } else if (rounds > opposing) {
            affected[incomingKey] = difference;
            affected[opposingKey] = 0;
        } else {
            affected[incomingKey] = 0;
            affected[opposingKey] = difference;
        }
    }

    _advanceOperatorEffects(p) {
        if (p.attackBoostRounds > 0) {
            if (p.buffAppliedThisTurn) {
                p.buffAppliedThisTurn = false;
            } else {
                p.attackBoostRounds--;
            }
        } else {
            p.buffAppliedThisTurn = false;
        }

        if (p.damageReductionRounds > 0) {
            p.damageReductionRounds--;
        }
    }

    // ── damage and healing ──────────

    _damage(attackerSeat, baseDamage) {
        const attacker = this.players[attackerSeat];
        const targetSeat = 1 - attackerSeat;
        const target = this.players[targetSeat];

        if (target.infinityActive) {
            this.emit("damage", {
                source: attackerSeat,
                target: targetSeat,
                amount: 0,
                blocked: true
            });
            return 0;
        }

        const attackMultiplier = attacker.attackBoostRounds > 0 ? 2 : 1;
        const debuffMultiplier = attacker.damageReductionRounds > 0 ? 0.5 : 1;

        const actual = Math.round(
            baseDamage * attackMultiplier * debuffMultiplier * (1 - target.defence)
        );

        const previous = target.health;
        target.health = Math.max(0, target.health - actual);
        const dealt = previous - target.health;

        attacker.stats.damageDealt += dealt;
        target.stats.damageTaken += dealt;

        this.emit("damage", {
            source: attackerSeat,
            target: targetSeat,
            amount: dealt,
            blocked: false
        });

        // Lifesteal lasts until a damaging hit lands.
        if (attacker.moduloActive && dealt > 0) {
            this._heal(attackerSeat, Math.floor(dealt * LIFESTEAL_RATIO), "lifesteal");
            attacker.moduloActive = false;
        }

        return dealt;
    }

    _heal(seat, amount, source) {
        const p = this.players[seat];
        const previous = p.health;

        p.health = Math.min(MAX_HEALTH, p.health + amount);
        const healed = p.health - previous;
        p.stats.healing += healed;

        this.emit("heal", { seat, amount: healed, source });
        return healed;
    }

    _endMatchIfDead() {
        const [a, b] = this.players;
        if (a.health > 0 && b.health > 0) return false;

        this.winner =
            a.health <= 0 && b.health <= 0 ? "draw" :
            a.health <= 0 ? 1 : 0;

        this.phase = "over";
        this.currentSeat = null;
        this.endedAt = Date.now();

        this.emit("match-end", { winner: this.winner });
        return true;
    }

    // ── what each client is allowed to see ──

    viewFor(viewerSeat) {
        const me = this.players[viewerSeat];
        const opp = this.players[1 - viewerSeat];

        const rel = seat => (
            seat === null || seat === undefined ? null :
            seat === viewerSeat ? "you" : "opponent"
        );

        const clonePiles = piles => ({
            1: piles[1].map(cloneCard),
            2: piles[2].map(cloneCard)
        });

        return {
            maxHealth: MAX_HEALTH,
            maxDiscards: MAX_DISCARDS,

            phase: this.phase,
            matchActive: this.phase !== "idle" && this.phase !== "over",
            roundNumber: this.roundNumber,
            currentTurn: rel(this.currentSeat),
            roundStarter: rel(this.roundStarter),
            winner: this.winner === "draw" ? "draw" : rel(this.winner),

            startedAt: this.startedAt,
            endedAt: this.endedAt,

            you: {
                health: me.health,
                defence: me.defence,
                discardsRemaining: me.discardsRemaining,
                hand: me.hand.map(cloneCard),
                movesRemaining: me.movesRemaining,
                inSquareTurn: me.inSquareTurn,
                status: statusOf(me),
                stats: { ...me.stats }
            },

            opponent: {
                health: opp.health,
                defence: opp.defence,
                discardsRemaining: opp.discardsRemaining,
                handSlots: opp.hand.map(card => card !== null),     // filled / empty only
                movesRemaining: opp.movesRemaining,
                inSquareTurn: opp.inSquareTurn,
                status: statusOf(opp),
                stats: { ...opp.stats }
            },

            playedCards: {
                you: clonePiles(this.playedPiles[viewerSeat]),
                opponent: clonePiles(this.playedPiles[1 - viewerSeat])
            }
        };
    }
}


// =====================================
// AI (SERVER-SIDE)
// =====================================
//
// A strategy receives everything a human would see and returns one of the
// legal moves, { type: "discard" }, or null to end the turn. Swap in a
// smarter one by assigning Room.aiStrategy.

function randomAiStrategy({ game, seat, legalMoves, canDiscard }) {
    const me = game.players[seat];

    if (
        canDiscard &&
        me.discardsUsedThisTurn === 0 &&
        crypto.randomInt(100) < 20
    ) {
        return { type: "discard" };
    }

    if (legalMoves.length === 0) return null;
    return legalMoves[crypto.randomInt(legalMoves.length)];
}


// =====================================
// ROOMS
// =====================================

const ROOM_CODE_PATTERN = /^NUM-[A-HJ-NP-Z2-9]{6}$/;
const AI_SEAT = 1;

const rooms = new Map(); // code → Room

class Room {
    constructor(code, hostSocketId, mode, options = {}) {
        this.code = code;
        this.mode = mode;                       // "pvp" | "ai"
        this.sockets = [hostSocketId, null];    // seat → socket id (null = empty / AI)
        this.game = null;
        this.timer = null;
        this.timerToken = 0;
        this.rematchVotes = new Set();
        this.seq = 0;
        this.aiPersonality = options.aiPersonality || "aggressor";
        this.aiDifficulty = aiEngine.normaliseDifficulty(options.aiDifficulty);
    }

    seatOf(socketId) {
        return this.sockets.indexOf(socketId);
    }

    isAiSeat(seat) {
        return this.mode === "ai" && seat === AI_SEAT;
    }

    clearTimer() {
        this.timerToken++;
        if (this.timer) clearTimeout(this.timer);
        this.timer = null;
    }
}

function makeCode() {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const bytes = crypto.randomBytes(6);
    let raw = "";
    for (let i = 0; i < 6; i++) raw += chars[bytes[i] % chars.length];
    return `NUM-${raw}`;
}

function newRoomCode() {
    let code;
    do { code = makeCode(); } while (rooms.has(code));
    return code;
}

function roomOf(socket) {
    const code = socket.data.roomCode;
    return code ? rooms.get(code) || null : null;
}

function closeRoom(room) {
    room.clearTimer();
    rooms.delete(room.code);
    console.log("[room]", room.code, "closed");
}

// Removes a socket from its room. The other player (if any) is told why.
function leaveRoom(socket, notifyEvent) {
    const code = socket.data.roomCode;
    if (!code) return;

    socket.data.roomCode = null;
    socket.leave(code);

    const room = rooms.get(code);
    if (!room) return;

    room.sockets.forEach(id => {
        if (!id || id === socket.id) return;

        io.to(id).emit(notifyEvent);

        const other = io.sockets.sockets.get(id);
        if (other) {
            other.data.roomCode = null;
            other.leave(code);
        }
    });

    closeRoom(room);
}


// =====================================
// BROADCASTING
// =====================================

function relativeSeat(value, viewer) {
    if (value === 0 || value === 1) return value === viewer ? "you" : "opponent";
    return value;                               // "draw", null, …
}

// Turns absolute seats into "you" / "opponent" and strips private data.
function redactEvent(event, viewer) {
    const out = { ...event };

    if (event.type === "deal" && event.seat !== viewer) {
        delete out.cards;                       // never reveal the opponent's cards
    }

    for (const key of ["seat", "source", "target", "starter", "winner"]) {
        if (key in out) out[key] = relativeSeat(out[key], viewer);
    }

    return out;
}

function broadcast(room) {
    const game = room.game;
    if (!game) return;

    const events = game.drainEvents();
    const seq = ++room.seq;

    room.sockets.forEach((socketId, seat) => {
        if (!socketId) return;

        io.to(socketId).emit("game-update", {
            seq,
            events: events.map(event => redactEvent(event, seat)),
            state: game.viewFor(seat)
        });
    });
}


// =====================================
// MATCH DRIVER (timers, AI, rematches)
// =====================================

function startMatch(room) {
    room.clearTimer();
    room.rematchVotes.clear();

    room.game = new NumeraGame();
    room.game.start();

    console.log("[room]", room.code, "match started");

    broadcast(room);
    scheduleNext(room);
}

// Looks at the game's phase and, if the server should act next, schedules it.
function scheduleNext(room) {
    room.clearTimer();

    const game = room.game;
    if (!game) return;

    let delay = null;
    let run = null;

    switch (game.phase) {
        case "dealing":
            delay = TIMING.dealBaseMs + game.lastDealCount * TIMING.dealPerCardMs;
            run = () => game.step();
            break;

        case "resolving":
            delay = TIMING.resolveMs;
            run = () => game.step();
            break;

        case "round-end":
            delay = TIMING.roundEndMs;
            run = () => game.step();
            break;

        case "action":
            if (room.isAiSeat(game.currentSeat)) {
                delay = TIMING.aiThinkMs;
                run = () => runAiAction(room);
            }
            break;

        default:
            break;                              // idle / over: wait for players
    }

    if (!run) return;

    const token = room.timerToken;

    room.timer = setTimeout(() => {
        if (room.timerToken !== token || !rooms.has(room.code)) return;

        try {
            run();
        } catch (err) {
            console.error("[room]", room.code, "step failed:", err);
            return;
        }

        broadcast(room);
        scheduleNext(room);
    }, delay);
}

function runAiAction(room) {
    const game = room.game;
    const seat = game.currentSeat;

    if (game.phase !== "action" || !room.isAiSeat(seat)) return;

    let move = null;

    try {
        move = aiEngine.chooseMove({
            game,
            seat,
            personality: room.aiPersonality,
            difficulty: room.aiDifficulty
        });
    } catch (err) {
        console.error("[ai] chooseMove failed:", err);
    }

    if (move) {
        const result = applyAction(game, seat, move);
        if (result.ok) return;

        console.warn("[ai] illegal move, ending its turn:", result.error);
    }

    game.forceEndTurn(seat);
}

function applyAction(game, seat, action) {
    if (!action || typeof action !== "object") {
        return { ok: false, error: "Malformed action." };
    }

    switch (action.type) {
        case "play-op":
            return game.playOperator(seat, action.operatorIndex, action.numeralIndex);
        case "play-fn":
            return game.playFunction(seat, action.index);
        case "discard":
            return game.discard(seat);
        default:
            return { ok: false, error: "Unknown action." };
    }
}


// =====================================
// SOCKET.IO
// =====================================

io.on("connection", (socket) => {
    console.log("[+]", socket.id);

    socket.on("create-room", () => {
        leaveRoom(socket, "opponent-quit");

        const code = newRoomCode();
        const room = new Room(code, socket.id, "pvp");

        rooms.set(code, room);
        socket.join(code);
        socket.data.roomCode = code;

        socket.emit("room-created", { code, mode: "pvp" });
        console.log("[room]", code, "created by", socket.id);
    });

    socket.on("join-room", (rawCode) => {
        const code = typeof rawCode === "string"
            ? rawCode.trim().toUpperCase()
            : "";

        if (!ROOM_CODE_PATTERN.test(code)) {
            return socket.emit("error-message", "Invalid room code.");
        }

        const room = rooms.get(code);

        if (!room || room.mode !== "pvp") return socket.emit("error-message", "Room not found.");
        if (room.sockets[1]) return socket.emit("error-message", "Room is full.");
        if (room.sockets[0] === socket.id) return socket.emit("error-message", "You are already in this room.");

        leaveRoom(socket, "opponent-quit");

        room.sockets[1] = socket.id;
        socket.join(code);
        socket.data.roomCode = code;

        socket.emit("room-joined", { code });
        io.to(room.sockets[0]).emit("peer-joined");
        console.log("[room]", code, "joined by", socket.id);
    });

    socket.on("create-ai-match", (payload = {}) => {
        leaveRoom(socket, "opponent-quit");

        const code = newRoomCode();
        const room = new Room(code, socket.id, "ai", {
            aiPersonality: payload.personality,
            aiDifficulty: payload.difficulty
        });

        rooms.set(code, room);
        socket.join(code);
        socket.data.roomCode = code;

        socket.emit("room-created", {
            code,
            mode: "ai",
            personality: room.aiPersonality,
            difficulty: room.aiDifficulty
        });
        console.log(
            "[room]", code, "AI match for", socket.id,
            "personality:", room.aiPersonality,
            "difficulty:", room.aiDifficulty
        );

        startMatch(room);
    });

    socket.on("start-match", () => {
        const room = roomOf(socket);
        if (!room) return;

        if (room.seatOf(socket.id) !== 0) {
            return socket.emit("error-message", "Only the host can start the match.");
        }
        if (room.mode === "pvp" && !room.sockets[1]) {
            return socket.emit("error-message", "Waiting for an opponent to join.");
        }
        if (room.game) return;                  // already started — use request-rematch

        startMatch(room);
    });

    socket.on("action", (action) => {
        const room = roomOf(socket);
        if (!room || !room.game) return;

        const seat = room.seatOf(socket.id);
        if (seat === -1) return;

        const result = applyAction(room.game, seat, action);

        if (!result.ok) {
            return socket.emit("action-rejected", { reason: result.error, action });
        }

        broadcast(room);
        scheduleNext(room);
    });

    socket.on("request-rematch", () => {
        const room = roomOf(socket);
        if (!room || !room.game || room.game.phase !== "over") return;

        if (room.mode === "ai") {
            return startMatch(room);
        }

        const seat = room.seatOf(socket.id);
        if (seat === -1) return;

        room.rematchVotes.add(seat);

        if (room.rematchVotes.size === 2) {
            return startMatch(room);
        }

        const other = room.sockets[1 - seat];
        if (other) io.to(other).emit("rematch-requested");
    });

    // Quick emotes: relayed to the other player in the room, nothing more.
    // The server only checks the shape (a short string, not spammed), since
    // the client's cooldown can be bypassed by anyone with a console.
    socket.on("emote", (emoteData) => {
        const room = roomOf(socket);
        if (!room) return;

        const seat = room.seatOf(socket.id);
        if (seat === -1) return;

        if (typeof emoteData !== "string" || emoteData.length === 0 || emoteData.length > 24) return;

        const now = Date.now();
        if (now - (socket.data.lastEmoteAt || 0) < EMOTE_MIN_GAP_MS) return;
        socket.data.lastEmoteAt = now;

        socket.to(room.code).emit("opponent-emote", emoteData);
    });

    socket.on("leave-room", () => {
        leaveRoom(socket, "opponent-quit");
    });

    socket.on("disconnect", () => {
        console.log("[-]", socket.id);
        leaveRoom(socket, "peer-disconnect");
    });
});


// =====================================
// START
// =====================================

// Exported so the game rules can be unit-tested without starting a server.
module.exports = { NumeraGame, Deck, TIMING, randomAiStrategy };

if (process.env.NUMERA_TEST !== "1") {
    server.listen(PORT, () => {
        console.log(`Numera server running on port ${PORT}`);
        // Tell the loading screen handler that the game is ready
        server.ready = true;
    });
}