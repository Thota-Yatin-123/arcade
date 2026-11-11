// =====================================
// NUMERA — AI ENGINE (SERVER)
// =====================================
//
// Runs inside the server and reads the live NumeraGame directly:
//   game.players[seat]        this AI's state
//   game.players[1 - seat]    the opponent's PUBLIC state (its hand is never read)
//   game.getLegalMoves(seat)  legal plays
//
// Entry point:
//   chooseMove({ game, seat, personality, difficulty })
//     → { type: "play-op", operatorIndex, numeralIndex }
//     | { type: "play-fn", index }
//     | { type: "discard" }
//     | null                      (null = end the turn)
//
// Difficulty
//   1  50% of decisions are random, 50% use the personality's heuristics
//   2  always the personality's heuristics (highest score)
//   3  heuristics + exact damage simulation, and moves that leave the AI
//      exposed to a likely lethal counter-attack are penalised
//
// A personality is { id, name, tagline, lore, choose(state, moves) } and is
// registered with registerPersonality(). Each move handed to choose() looks like
//   { kind: "operator" | "function" | "discard", action, indices,
//     operator?, numeral?, card?, evaluation }
// and choose() returns one of them, or null to end the turn.
//
// =====================================

"use strict";

const crypto = require("crypto");


// =====================================
// RULE CONSTANTS (mirror server.js)
// =====================================

const MAX_HEALTH = 100;
const BASE_EFFECT = 5;                  // damage / heal = BASE_EFFECT * (numeral + 1)
const DEFENCE_LOSS_PER_DISCARD = 0.10;
const LIFESTEAL_RATIO = 0.25;

// How hard we assume the opponent can hit next turn (their hand is hidden).
const LIKELY_ENEMY_NUMERAL = 3;
const WORST_ENEMY_NUMERAL = 5;

const DIFFICULTY = Object.freeze({ MIN: 1, MAX: 3, DEFAULT: 2 });

function normaliseDifficulty(value) {
    const n = Number(value);
    if (!Number.isInteger(n)) return DIFFICULTY.DEFAULT;
    return Math.min(DIFFICULTY.MAX, Math.max(DIFFICULTY.MIN, n));
}


// =====================================
// PERSONALITY REGISTRY
// =====================================

const personalities = new Map();

function registerPersonality(id, impl) {
    if (!id || !impl || typeof impl.choose !== "function") return;

    personalities.set(id, {
        id,
        name: impl.name || id,
        tagline: impl.tagline || "",
        lore: impl.lore || "",
        choose: impl.choose
    });
}

function getPersonality(id) {
    return personalities.get(id) || null;
}

function listPersonalities() {
    return [...personalities.values()].map(({ id, name, tagline, lore }) => ({
        id, name, tagline, lore
    }));
}

function resolvePersonality(id) {
    if (id && personalities.has(id)) return personalities.get(id);
    return personalities.values().next().value || null;
}


// =====================================
// SMALL HELPERS
// =====================================

function chance(probability) {
    return crypto.randomInt(1000) < probability * 1000;
}

function pick(list) {
    return list[crypto.randomInt(list.length)];
}

function roundTenths(x) {
    return Math.round(x * 10) / 10;
}

function lowerDefence(defence) {
    return Math.max(0, roundTenths(defence - DEFENCE_LOSS_PER_DISCARD));
}

// Everything a personality may want to know about the position.
function readState(game, seat, difficulty) {
    const me = game.players[seat];
    const opp = game.players[1 - seat];

    return {
        game,
        seat,
        me,
        opp,
        difficulty,
        deep: difficulty >= 3,
        maxHealth: MAX_HEALTH,
        round: game.roundNumber,
        movesRemaining: me.movesRemaining,
        inSquareTurn: me.inSquareTurn,
        pendingBuffer: me.pendingBuffer,
        zeroed: opp.derivativeActive === true,   // the opponent's d/dx zeroes our numerals
        legalPlays: []
    };
}

function numeralValue(state, card) {
    return state.zeroed ? 0 : Number(card.symbol);
}

function bestNumeral(state, moves) {
    return moves.reduce((best, m) => Math.max(best, numeralValue(state, m.numeral)), 0);
}

// Same clash rules as NumeraGame._applyOpposingEffect.
//   rounds    — the incoming effect
//   same      — rounds of the same effect already running on the target
//   opposing  — rounds of the opposite effect already running on the target
function applyClash(rounds, same, opposing) {
    if (opposing <= 0) return { same: Math.max(same, rounds), opposing: 0 };
    if (rounds === opposing) return { same: 0, opposing: 0 };
    if (rounds > opposing) return { same: rounds - opposing, opposing: 0 };
    return { same: 0, opposing: opposing - rounds };
}

function areMovesDisjoint(a, b) {
    return !a.indices.some(i => b.indices.includes(i));
}


// =====================================
// LEGAL MOVES
// =====================================

function listMoves(state) {
    const { game, seat, me } = state;
    const moves = [];

    for (const legal of game.getLegalMoves(seat)) {
        if (legal.type === "play-fn") {
            moves.push({
                kind: "function",
                action: { ...legal },
                indices: [legal.index],
                card: { ...me.hand[legal.index] }
            });
        } else if (legal.type === "play-op") {
            moves.push({
                kind: "operator",
                action: { ...legal },
                indices: [legal.operatorIndex, legal.numeralIndex],
                operator: { ...me.hand[legal.operatorIndex] },
                numeral: { ...me.hand[legal.numeralIndex] }
            });
        }
    }

    if (game.canDiscard(seat)) {
        moves.push({ kind: "discard", action: { type: "discard" }, indices: [] });
    }

    return moves;
}


// =====================================
// HAND QUALITY
// =====================================

function evaluateHand(state) {
    let damageCount = 0, healCount = 0, buffCount = 0, utilityCount = 0;
    let maxNumeral = 0;

    state.me.hand.forEach(card => {
        if (!card) return;

        if (card.type === "Numeral") {
            maxNumeral = Math.max(maxNumeral, Number(card.symbol));
        } else if (card.type === "Operator") {
            if (card.symbol === "−") damageCount++;
            else if (card.symbol === "+") healCount++;
            else if (card.symbol === "×" || card.symbol === "÷") buffCount++;
        } else if (card.type === "Function") {
            if (card.symbol === "x²" && state.inSquareTurn) return;
            utilityCount++;
        }
    });

    const zeroed = state.zeroed;
    const damagePotential = zeroed ? 0 : damageCount * BASE_EFFECT * (maxNumeral + 1);
    const healPotential = zeroed ? 0 : healCount * BASE_EFFECT * (maxNumeral + 1);
    const buffPotential = zeroed ? 0 : buffCount * 3;

    const quality = Math.min(1, (
        damagePotential * 0.4 +
        healPotential * 0.15 +
        buffPotential * 0.2 +
        utilityCount * 3
    ) / 35);

    return {
        damagePotential, damageCount,
        healPotential, healCount,
        buffPotential, buffCount,
        utilityCount, maxNumeral,
        quality
    };
}


// =====================================
// THREAT AND VULNERABILITY
// =====================================

// Damage `attacker` could deal to `target` with a subtraction of `numeral`,
// ignoring any Infinity shield.
function rawThreat(target, attacker, numeral) {
    const n = target.derivativePending || target.derivativeActive ? 0 : numeral;
    const multiplier =
        (attacker.attackBoostRounds > 0 ? 2 : 1) *
        (attacker.damageReductionRounds > 0 ? 0.5 : 1);

    return Math.round(BASE_EFFECT * (n + 1) * multiplier * (1 - target.defence));
}

function threatAgainst(target, attacker, numeral) {
    if (target.infinityPending || target.infinityActive) return 0;
    return rawThreat(target, attacker, numeral);
}

function estimateIncomingThreat(state) {
    const raw = rawThreat(state.me, state.opp, LIKELY_ENEMY_NUMERAL);
    const shielded = state.me.infinityPending || state.me.infinityActive;

    return {
        raw,
        effective: shielded ? 0 : raw,
        fatal: state.me.health <= raw
    };
}

// How exposed `me` is to the opponent's next attack. 0 = safe.
function vulnerabilityOf(me, opp) {
    const likely = threatAgainst(me, opp, LIKELY_ENEMY_NUMERAL);
    const worst = threatAgainst(me, opp, WORST_ENEMY_NUMERAL);

    let penalty = (likely / MAX_HEALTH) * 30;
    if (worst >= me.health) penalty += 25;      // a maximum hit could kill us
    if (likely >= me.health) penalty += 25;     // an ordinary hit could kill us

    return Math.round(penalty * 10) / 10;
}


// =====================================
// SINGLE-MOVE ESTIMATES (heuristics)
// =====================================

function estimateDamage(state, operator, numeral) {
    if (!operator || operator.symbol !== "−") return 0;
    if (state.opp.infinityActive) return 0;

    const base = BASE_EFFECT * (numeralValue(state, numeral) + 1);

    const boostQueued = state.pendingBuffer.some(
        b => b.kind === "operator" &&
             b.operator.symbol === "×" &&
             numeralValue(state, b.numeral) > 0
    );

    const attackMultiplier = state.me.attackBoostRounds > 0 || boostQueued ? 2 : 1;
    const debuffMultiplier = state.me.damageReductionRounds > 0 ? 0.5 : 1;

    return Math.round(base * attackMultiplier * debuffMultiplier * (1 - state.opp.defence));
}

function estimateHealing(state, numeral) {
    const amount = BASE_EFFECT * (numeralValue(state, numeral) + 1);
    return Math.max(0, Math.min(MAX_HEALTH - state.me.health, amount));
}

function healUrgency(state) {
    return 1 + Math.max(0, 1 - state.me.health / MAX_HEALTH);
}

function emptyEvaluation() {
    return {
        damage: 0,
        lethal: false,
        healing: 0, healingValue: 0,
        attackBuffApplied: false,
        attackBuffRounds: 0, attackBuffNetRounds: 0,
        ownDebuffCancelled: 0,
        defenceBuffApplied: false,
        defenceBuffRounds: 0, defenceBuffNetRounds: 0,
        enemyBuffCancelled: 0,
        lifestealApplied: false,
        extraMoveApplied: false,
        infinityApplied: false,
        damagePrevented: 0,
        derivativeApplied: false,
        debuffCleared: false,
        defenceLost: 0,
        comboScore: 0,
        vulnerability: 0,
        exact: null                         // filled in at difficulty 3
    };
}

function evaluateMove(state, move) {
    const ev = emptyEvaluation();
    const { me, opp } = state;

    if (move.kind === "operator") {
        const symbol = move.operator.symbol;
        const n = numeralValue(state, move.numeral);

        if (symbol === "−") {
            ev.damage = estimateDamage(state, move.operator, move.numeral);
            ev.lethal = ev.damage >= opp.health;
        } else if (symbol === "+") {
            ev.healing = estimateHealing(state, move.numeral);
            ev.healingValue = Math.round(ev.healing * healUrgency(state));
        } else if (symbol === "×") {
            if (n > 0) {
                const clash = applyClash(n, me.attackBoostRounds, me.damageReductionRounds);
                ev.attackBuffApplied = true;
                ev.attackBuffRounds = n;
                ev.attackBuffNetRounds = Math.max(0, clash.same - me.attackBoostRounds);
                ev.ownDebuffCancelled = Math.max(0, me.damageReductionRounds - clash.opposing);
            }
        } else if (symbol === "÷") {
            if (state.zeroed) {
                // Derivative: ÷N becomes ÷0 for no effect.
            } else if (n === 0) {
                ev.infinityApplied = true;
                ev.damagePrevented = estimateIncomingThreat(state).raw;
            } else {
                const clash = applyClash(n, opp.damageReductionRounds, opp.attackBoostRounds);
                ev.defenceBuffApplied = true;
                ev.defenceBuffRounds = n;
                ev.defenceBuffNetRounds = Math.max(0, clash.same - opp.damageReductionRounds);
                ev.enemyBuffCancelled = Math.max(0, opp.attackBoostRounds - clash.opposing);
            }
        }
    } else if (move.kind === "function") {
        switch (move.card.symbol) {
            case "%":
                ev.lifestealApplied = true;
                break;
            case "x²":
                ev.extraMoveApplied = true;
                break;
            case "∞":
                ev.infinityApplied = true;
                ev.damagePrevented = estimateIncomingThreat(state).raw;
                break;
            case "|x|":
                ev.debuffCleared =
                    me.damageReductionRounds > 0 ||
                    opp.derivativeActive ||
                    opp.derivativePending;
                break;
            case "d/dx":
                ev.derivativeApplied = true;
                break;
            default:
                break;
        }
    } else if (move.kind === "discard") {
        ev.defenceLost = Math.min(me.defence, DEFENCE_LOSS_PER_DISCARD);
    }

    ev.comboScore = computeComboDelta(state, move, ev);

    return ev;
}


// =====================================
// SCORING
// =====================================

function baseScore(ev) {
    let s = 0;
    if (ev.lethal) s += 1000;
    s += ev.damage;
    s += ev.healingValue * 0.6;
    s += ev.attackBuffNetRounds * 4;
    s += ev.ownDebuffCancelled * 4;
    s += ev.defenceBuffNetRounds * 3;
    s += ev.enemyBuffCancelled * 4;
    s += ev.damagePrevented * 0.8;
    if (ev.lifestealApplied) s += 12;
    if (ev.extraMoveApplied) s += 15;
    if (ev.derivativeApplied) s += 10;
    if (ev.debuffCleared) s += 8;
    s -= ev.defenceLost * 30;
    return s;
}

function scoreEvaluation(ev) {
    return baseScore(ev) + ev.comboScore - (ev.vulnerability || 0);
}


// =====================================
// SQUARE LOOKAHEAD (heuristic)
// =====================================
// Resolves two plays together in the server's order:
// functions → × → ÷ → − → +.

function simulateCombinedTurn(state, first, second) {
    if (!areMovesDisjoint(first, second)) return null;

    const { me, opp } = state;
    const buffer = [first, second];

    let zeroed = state.zeroed;
    let myBoost = me.attackBoostRounds;
    let myReduction = me.damageReductionRounds;
    let enemyBoost = opp.attackBoostRounds;
    let enemyReduction = opp.damageReductionRounds;
    let modulo = me.moduloActive;               // two plays = a Square turn: % is immediate
    let infinityPending = me.infinityPending;
    let derivativePending = me.derivativePending;

    // 1. Functions
    for (const m of buffer) {
        if (m.kind !== "function") continue;

        switch (m.card.symbol) {
            case "%": modulo = true; break;
            case "∞": infinityPending = true; break;
            case "d/dx": derivativePending = true; break;
            case "|x|":
                myReduction = 0;
                zeroed = false;                 // also strips the enemy Derivative
                break;
            default: break;
        }
    }

    const value = m => (zeroed ? 0 : Number(m.numeral.symbol));
    const best = list => list.reduce((b, m) => Math.max(b, value(m)), 0);
    const withSymbol = symbol =>
        buffer.filter(m => m.kind === "operator" && m.operator.symbol === symbol);

    // 2. ×
    const mults = withSymbol("×");
    if (mults.length > 0) {
        const n = best(mults);
        if (n > 0) {
            const clash = applyClash(n, myBoost, myReduction);
            myBoost = clash.same;
            myReduction = clash.opposing;
        }
    }

    // 3. ÷ (÷0 = Infinity)
    const divs = withSymbol("÷");
    if (divs.length > 0) {
        const n = best(divs);
        if (divs.some(m => value(m) === 0) && !zeroed) infinityPending = true;
        if (n > 0) {
            const clash = applyClash(n, enemyReduction, enemyBoost);
            enemyReduction = clash.same;
            enemyBoost = clash.opposing;
        }
    }

    // 4. −
    let totalDamage = 0;
    let lifestealHeal = 0;
    const subs = withSymbol("−");
    if (subs.length > 0) {
        const base = BASE_EFFECT * (best(subs) + 1);
        const attackMultiplier = myBoost > 0 ? 2 : 1;
        const debuffMultiplier = myReduction > 0 ? 0.5 : 1;

        let damage = Math.round(base * attackMultiplier * debuffMultiplier * (1 - opp.defence));
        if (opp.infinityActive) damage = 0;

        totalDamage = Math.min(damage, opp.health);

        if (modulo && damage > 0) {
            lifestealHeal = Math.floor(damage * LIFESTEAL_RATIO);
            modulo = false;
        }
    }

    // 5. +
    let totalHealing = 0;
    const adds = withSymbol("+");
    if (adds.length > 0) {
        totalHealing = BASE_EFFECT * (best(adds) + 1);
    }

    totalHealing = Math.max(0, Math.min(MAX_HEALTH - me.health, totalHealing + lifestealHeal));

    return {
        totalDamage,
        totalHealing,
        isLethal: totalDamage >= opp.health,
        boostRoundsAfter: myBoost,
        ownReductionAfter: myReduction,
        enemyReductionAfter: enemyReduction,
        enemyBoostAfter: enemyBoost,
        infinityPendingAfter: infinityPending,
        derivativePendingAfter: derivativePending
    };
}

function scoreCombinedOutcome(state, o) {
    const { me, opp } = state;
    const urgency = healUrgency(state);

    let s = 0;
    if (o.isLethal) s += 1000;
    s += o.totalDamage;
    s += o.totalHealing * 0.6 * urgency;

    const boostGain = o.boostRoundsAfter - me.attackBoostRounds;
    if (boostGain > 0) s += boostGain * 4;

    const ownDebuffCleared = me.damageReductionRounds - o.ownReductionAfter;
    if (ownDebuffCleared > 0) s += ownDebuffCleared * 4;

    const reductionGain = o.enemyReductionAfter - opp.damageReductionRounds;
    if (reductionGain > 0) s += reductionGain * 3;

    const enemyBuffCancelled = opp.attackBoostRounds - o.enemyBoostAfter;
    if (enemyBuffCancelled > 0) s += enemyBuffCancelled * 4;

    if (o.infinityPendingAfter && !me.infinityPending) {
        s += estimateIncomingThreat(state).raw * 0.8;
    }
    if (o.derivativePendingAfter && !me.derivativePending) {
        s += 7;
    }

    return s;
}

// Extra value of the best follow-up play, beyond this move's standalone score.
function computeComboDelta(state, move, evaluation) {
    if (!state.inSquareTurn || state.movesRemaining !== 2) return 0;
    if (state.pendingBuffer.length > 0) return 0;
    if (move.kind === "discard") return 0;

    const standalone = baseScore(evaluation);
    let bestCombined = standalone;

    for (const second of state.legalPlays) {
        if (!areMovesDisjoint(move, second)) continue;

        const outcome = simulateCombinedTurn(state, move, second);
        if (!outcome) continue;

        bestCombined = Math.max(bestCombined, scoreCombinedOutcome(state, outcome));
    }

    return bestCombined - standalone;
}


// =====================================
// DIFFICULTY 3 — EXACT SIMULATION
// =====================================
// Plays the candidate move(s) on a COPY of the game and lets the real rules
// resolve the turn, so damage, lifesteal, clashes and Derivative are exact.
// The opponent's hand is blanked in the copy: the AI never reads it.

function simulateExact(state, moves) {
    const { game, seat } = state;

    const Sim = game.constructor;
    const sim = new Sim();

    sim.players = JSON.parse(JSON.stringify(game.players));
    sim.players[1 - seat].hand = new Array(sim.players[1 - seat].hand.length).fill(null);

    sim.phase = "action";
    sim.currentSeat = seat;
    sim.roundNumber = game.roundNumber;
    sim.roundStarter = game.roundStarter;
    sim.roundTurnsCompleted = game.roundTurnsCompleted;

    for (const move of moves) {
        const result = move.kind === "operator"
            ? sim.playOperator(seat, move.action.operatorIndex, move.action.numeralIndex)
            : sim.playFunction(seat, move.action.index);

        if (!result.ok) return null;
    }

    if (sim.phase === "action") sim.forceEndTurn(seat);     // stop after these plays
    if (sim.phase === "resolving") sim.step();              // resolve the turn

    const before = {
        mine: game.players[seat].health,
        theirs: game.players[1 - seat].health
    };

    const simMe = sim.players[seat];
    const simOpp = sim.players[1 - seat];

    const lethal = sim.phase === "over" && sim.winner === seat;

    return {
        dealt: before.theirs - simOpp.health,
        healed: simMe.health - before.mine,
        lethal,
        vulnerability: lethal ? 0 : vulnerabilityOf(simMe, simOpp)
    };
}

function exactScore(o) {
    return (o.lethal ? 1000 : 0) + o.dealt + o.healed * 0.6 - o.vulnerability;
}

function applyDeepAnalysis(state, moves) {
    const plays = moves.filter(m => m.kind !== "discard");
    const squareOpening =
        state.inSquareTurn &&
        state.movesRemaining === 2 &&
        state.pendingBuffer.length === 0;

    // What the plays already queued this turn are worth on their own.
    const baseline = state.pendingBuffer.length > 0
        ? simulateExact(state, [])
        : null;

    for (const move of moves) {
        const ev = move.evaluation;

        if (move.kind === "discard") {
            // A fresh hand costs 10% defence, which makes the next hit hurt more.
            ev.vulnerability = vulnerabilityOf(
                { ...state.me, defence: lowerDefence(state.me.defence) },
                state.opp
            );
            continue;
        }

        const single = simulateExact(state, [move]);
        if (!single) continue;

        let best = single;

        if (squareOpening) {
            for (const second of plays) {
                if (!areMovesDisjoint(move, second)) continue;

                const combo = simulateExact(state, [move, second]);
                if (combo && exactScore(combo) > exactScore(best)) best = combo;
            }
        }

        const dealt = single.dealt - (baseline ? baseline.dealt : 0);
        const healed = single.healed - (baseline ? baseline.healed : 0);

        ev.damage = Math.max(0, dealt);
        ev.lethal = best.lethal;
        ev.healing = Math.max(0, healed);
        ev.healingValue = Math.round(ev.healing * healUrgency(state));
        ev.vulnerability = best.vulnerability;
        ev.comboScore = Math.max(
            ev.comboScore,
            Math.max(0, exactScore(best) - exactScore(single))
        );
        ev.exact = { dealt: single.dealt, healed: single.healed, lethal: best.lethal };
    }
}


// =====================================
// DECIDING
// =====================================

function highestScoring(moves) {
    const plays = moves.filter(m => m.kind !== "discard");
    if (plays.length === 0) return null;

    return plays.reduce((best, m) =>
        scoreEvaluation(m.evaluation) > scoreEvaluation(best.evaluation) ? m : best
    );
}

function randomChoice(state, moves) {
    const plays = moves.filter(m => m.kind !== "discard");
    const canDiscard = moves.some(m => m.kind === "discard");

    if (canDiscard && state.me.discardsUsedThisTurn === 0 && chance(0.20)) {
        return { type: "discard" };
    }

    if (plays.length === 0) return null;
    return { ...pick(plays).action };
}

function chooseMove({ game, seat, personality, difficulty }) {
    const level = normaliseDifficulty(difficulty);
    const state = readState(game, seat, level);
    const moves = listMoves(state);

    if (moves.length === 0) return null;

    // Level 1: half the time, just play something legal.
    if (level === 1 && chance(0.5)) {
        return randomChoice(state, moves);
    }

    state.legalPlays = moves.filter(m => m.kind !== "discard");

    for (const move of moves) {
        move.evaluation = evaluateMove(state, move);
    }

    if (level >= 3) applyDeepAnalysis(state, moves);

    const impl = resolvePersonality(personality);
    let choice;

    if (impl) {
        try {
            choice = impl.choose(state, moves);
        } catch (err) {
            console.warn("[ai] personality failed, using best score:", err);
            choice = highestScoring(moves);
        }
    } else {
        choice = highestScoring(moves);
    }

    if (!choice) return null;

    // Only ever hand back a move that is genuinely legal.
    const legal = moves.find(m =>
        m.kind === choice.kind &&
        JSON.stringify(m.action) === JSON.stringify(choice.action)
    );

    if (!legal) {
        console.warn("[ai] personality returned an unknown move, using best score.");
        const fallback = highestScoring(moves);
        return fallback ? { ...fallback.action } : null;
    }

    return { ...legal.action };
}


// =====================================
// EXPORTS
// =====================================

module.exports = {
    DIFFICULTY,
    normaliseDifficulty,

    registerPersonality,
    getPersonality,
    listPersonalities,

    chooseMove,

    // used by personalities
    evaluateHand,
    evaluateMove,
    scoreEvaluation,
    estimateDamage,
    estimateHealing,
    estimateIncomingThreat,
    simulateCombinedTurn
};

// Load the personalities last, once the exports above exist, so that
// `require("./ai-engine")` alone is enough to get a working AI.
require("./aggressor");
require("./defender");
require("./tactician");