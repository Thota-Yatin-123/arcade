// =====================================
// NUMERA — AI PERSONALITY: LYAPUNOV (AGGRESSOR)
// =====================================
//
// Lyapunov plays to widen the gap. Every decision leans toward ending the
// match faster than the opponent can answer, and it will accept risk to do so.
//
// Priorities, highest first:
//   1. Lethal             always taken.
//   2. Damage             − is weighted up; hits that bring the enemy into
//                         kill range get an extra "finishing" bonus.
//   3. Attack buffs (×)   very valuable when a − is still in hand to use them
//                         (or is already queued this turn).
//   4. Breaking enemy ×   cancelling the opponent's Double Damage.
//   5. Damage utility     x², %, d/dx — valued by what they let the next
//                         attack do, and worth little without a − to follow.
//   6. Clearing debuffs   |x| when Half Damage / Derivative is blunting attacks.
//   7. Infinity           only when low on HP (or facing a likely fatal hit).
//   8. Healing            weighted up below ~25% HP, a little below ~50%,
//                         close to nothing when healthy.
//   9. Discard            last resort: only when the hand has no way to deal
//                         damage, and the defence it costs is penalised heavily.
//
// Level 3 (state.difficulty === 3) fills in `ev.vulnerability`. Lyapunov
// takes it into account only lightly and never lets it outweigh a good attack,
// so it stays aggressive instead of turning defensive.
//
// How the scoring is built
//   scoreEvaluation(ev) from the engine is the base score. Each adjustment
//   below is written as  (this personality's value) − (the engine's value),
//   so only the DIFFERENCE is layered on top and nothing is counted twice.
//   A tiny random term breaks ties so repeated games do not play identically.
//
// =====================================

"use strict";

const engine = require("./ai-engine");

// ai-engine.js requires this file as its last line, after its exports are
// assigned, so these are already defined whichever file is loaded first.
const { registerPersonality, scoreEvaluation, estimateIncomingThreat } = engine;


// =====================================
// SYMBOLS
// =====================================
// Copied from the engine's own checks. Note: MINUS is U+2212, not ASCII "-".

const MINUS = "−";
const PLUS = "+";
const TIMES = "×";
const DIVIDE = "÷";

const FN_ABSOLUTE = "|x|";
const FN_MODULO = "%";
const FN_SQUARE = "x²";
const FN_INFINITY = "∞";
const FN_DERIVATIVE = "d/dx";


// =====================================
// TUNING
// =====================================

const BASE_EFFECT = 5;                  // mirrors the game: damage / heal = 5 * (n + 1)

// What the engine's baseScore() already credits for these effects, so that the
// personality can swap in its own value without counting the effect twice.
const ENGINE_VALUE = Object.freeze({
    attackBuffPerRound: 4,
    ownDebuffPerRound: 4,
    defenceBuffPerRound: 3,
    enemyBuffPerRound: 4,
    healing: 0.6,
    infinityPerDamage: 0.8,
    lifesteal: 12,
    extraMove: 15,
    derivative: 10,
    debuffCleared: 8
});

const TUNING = Object.freeze({
    // — Damage —
    damageWeight: 1.6,                  // engine counts damage at 1.0
    finishingWeight: 10,                // bonus scales with the share of enemy HP removed
    wastedDamageCard: 2,                // burning a − that deals nothing (e.g. enemy Infinity)

    // — Attack buffs (×) —
    buffFollowUpBonus: 6,               // flat bonus when a − is still in hand
    buffFollowUpShare: 0.9,             // of the extra damage the buff adds to that −
    buffWithoutFollowUp: 0.6,           // fraction of the engine's value kept with no − to use
    ownDebuffWithDamage: 1.25,          // clearing our Half Damage matters when we can attack
    ownDebuffWithoutDamage: 0.5,

    // — Division and enemy buffs —
    divisionWeight: 0.5,                // halving enemy damage is defensive: worth less
    enemyBuffCancelWeight: 1.5,         // breaking enemy Double Damage is worth more

    // — Functions —
    squareWithDamage: 16,
    squareWithoutDamage: 6,
    squareWithPartner: 4,               // a × or % in hand to use alongside the double turn
    moduloWithDamage: 13,
    moduloWithoutDamage: 3,
    moduloHurtBonus: 6,                 // lifesteal is worth more the lower our HP
    derivativeValue: 10,
    derivativeHurtBonus: 4,
    absoluteHalvedBase: 6,
    absoluteHalvedPerRound: 2,
    absoluteDerivativeWithDamage: 8,
    absoluteDerivativeWithoutDamage: 3,

    // — Infinity: only when low —
    infinityWeightCritical: 1.4,        // HP <= 25%
    infinityWeightLow: 0.6,             // HP <= 50%
    infinityWeightHealthy: 0.12,
    fatalInfinityBonus: 30,             // an ordinary enemy hit would kill us

    // — Healing: only when hurt —
    healWeightCritical: 1.5,            // HP < 25%
    healWeightLow: 0.45,                // HP < 50%
    healWeightHealthy: 0.1,

    // — Keeping numerals for attacks —
    opportunityPerNumeral: 0.25,        // small cost for spending a big numeral on a non-attack

    // — Level 3 vulnerability (light) —
    vulnerabilityWeight: 0.3,
    vulnerabilityCap: 8,

    // — Discard: last resort —
    discardDefencePenalty: 80,          // per point of defence lost (0.1 → 8)
    discardDeadHand: 14,                // value of a fresh hand when we cannot hurt the enemy
    discardWeakHand: 6,                 // ...when we can only set up

    // — Tie-break —
    randomTiebreak: 0.5
});


// =====================================
// HAND AND TURN HELPERS
// =====================================

// Cards still in hand after `move` is played.
function handAfter(state, move) {
    return state.me.hand.filter((card, index) => card && !move.indices.includes(index));
}

// Extra damage a Double Damage buff would add to the best − left in hand,
// or 0 if there is no − with a numeral to go with it.
function followUpDamage(state, move) {
    const rest = handAfter(state, move);

    const hasMinus = rest.some(c => c.type === "Operator" && c.symbol === MINUS);
    const numerals = rest
        .filter(c => c.type === "Numeral")
        .map(c => Number(c.symbol));

    if (!hasMinus || numerals.length === 0) return 0;

    return Math.round(BASE_EFFECT * (Math.max(...numerals) + 1) * (1 - state.opp.defence));
}

function handHas(state, move, type, symbol) {
    return handAfter(state, move).some(c => c.type === type && c.symbol === symbol);
}

// Best numeral already queued this turn for an operator symbol (−1 if none).
function queuedBest(state, symbol) {
    let best = -1;

    for (const play of state.pendingBuffer) {
        if (play.kind !== "operator" || play.operator.symbol !== symbol) continue;

        const n = state.zeroed ? 0 : Number(play.numeral.symbol);
        best = Math.max(best, n);
    }

    return best;
}

function queuedFunction(state, symbol) {
    return state.pendingBuffer.some(
        play => play.kind === "function" && play.card.symbol === symbol
    );
}

// During a Square turn only the strongest play of a kind counts. How much of
// this play's value is still new, given what is already queued?
//   offset 1 → values scale with (n + 1), like damage and healing
//   offset 0 → values scale with n, like buff durations
function marginalShare(state, symbol, n, offset) {
    const queued = queuedBest(state, symbol);

    if (queued < 0) return 1;
    if (n <= queued) return 0;

    return (n - queued) / (n + offset);
}

// A × queued this turn will double a − that is already queued. Returns the
// damage that doubling adds (0 if it cannot add any).
function queuedBoostDamage(state) {
    const queuedMinus = queuedBest(state, MINUS);

    if (queuedMinus < 0) return 0;
    if (state.me.attackBoostRounds > 0) return 0;          // already doubled
    if (queuedBest(state, TIMES) >= 0) return 0;           // a × is already queued
    if (state.opp.infinityActive) return 0;

    const debuff = state.me.damageReductionRounds > 0 ? 0.5 : 1;

    return Math.round(
        BASE_EFFECT * (queuedMinus + 1) * (1 - state.opp.defence) * debuff
    );
}

function healthFraction(state) {
    return state.me.health / state.maxHealth;
}


// =====================================
// ADJUSTMENTS — OPERATORS
// =====================================

function damageAdjustment(state, ev, n) {
    // At level 3 the engine's damage is already the exact marginal figure.
    const share = state.deep ? 1 : marginalShare(state, MINUS, n, 1);
    const landed = ev.damage * share;

    // Engine counts `ev.damage`; we want `landed` at a higher weight.
    let delta = TUNING.damageWeight * landed - ev.damage;

    delta += TUNING.finishingWeight * landed / Math.max(1, state.opp.health);

    if (ev.damage <= 0) delta -= TUNING.wastedDamageCard;

    return delta;
}

function multiplicationAdjustment(state, move, ev, n) {
    // × by zero does nothing; just make it cost a numeral.
    if (!ev.attackBuffApplied) return -TUNING.opportunityPerNumeral * n;

    const share = marginalShare(state, TIMES, n, 0);
    const rounds = ev.attackBuffNetRounds * share;

    const reach = followUpDamage(state, move);
    const queuedMinus = queuedBest(state, MINUS) >= 0;
    const canUseIt = reach > 0 || queuedMinus;

    // The engine already scores the first move of a Square opening together
    // with its best partner, so a follow-up bonus there would double count.
    const combosCovered =
        state.inSquareTurn &&
        state.movesRemaining === 2 &&
        state.pendingBuffer.length === 0;

    let value = 0;

    if (rounds > 0) {
        if (reach > 0) {
            const followUp = TUNING.buffFollowUpBonus + TUNING.buffFollowUpShare * reach;
            value += followUp * (combosCovered ? 0.25 : 1);
            value += ENGINE_VALUE.attackBuffPerRound * rounds;
        } else {
            value += ENGINE_VALUE.attackBuffPerRound * rounds * TUNING.buffWithoutFollowUp;
        }
    }

    // Doubling a − that is already queued this turn is real, immediate damage.
    // (At level 3 the exact simulation has already put it in ev.damage.)
    if (!state.deep) value += queuedBoostDamage(state);

    value += ev.ownDebuffCancelled * ENGINE_VALUE.ownDebuffPerRound * (
        canUseIt ? TUNING.ownDebuffWithDamage : TUNING.ownDebuffWithoutDamage
    );

    const engineValue =
        ev.attackBuffNetRounds * ENGINE_VALUE.attackBuffPerRound +
        ev.ownDebuffCancelled * ENGINE_VALUE.ownDebuffPerRound;

    return value - engineValue - TUNING.opportunityPerNumeral * n;
}

function divisionAdjustment(state, move, ev, n) {
    // ÷0 is Infinity.
    if (ev.infinityApplied) return infinityAdjustment(state, ev);

    if (!ev.defenceBuffApplied) return -TUNING.opportunityPerNumeral * n;

    const share = marginalShare(state, DIVIDE, n, 0);

    const value = share * (
        TUNING.divisionWeight * ENGINE_VALUE.defenceBuffPerRound * ev.defenceBuffNetRounds +
        TUNING.enemyBuffCancelWeight * ENGINE_VALUE.enemyBuffPerRound * ev.enemyBuffCancelled
    );

    const engineValue =
        ENGINE_VALUE.defenceBuffPerRound * ev.defenceBuffNetRounds +
        ENGINE_VALUE.enemyBuffPerRound * ev.enemyBuffCancelled;

    return value - engineValue - TUNING.opportunityPerNumeral * n;
}

function healingWeight(state) {
    const hp = healthFraction(state);

    if (hp < 0.25) return TUNING.healWeightCritical;
    if (hp < 0.5) return TUNING.healWeightLow;
    return TUNING.healWeightHealthy;
}

function healingAdjustment(state, ev, n) {
    // Same rule as damage: a second + only adds what exceeds the first.
    const share = state.deep ? 1 : marginalShare(state, PLUS, n, 1);

    const engineValue = ev.healingValue * ENGINE_VALUE.healing;
    const value = engineValue * share * healingWeight(state);

    return value - engineValue - TUNING.opportunityPerNumeral * n;
}

function operatorAdjustment(state, move, ev) {
    const n = state.zeroed ? 0 : Number(move.numeral.symbol);

    switch (move.operator.symbol) {
        case MINUS:  return damageAdjustment(state, ev, n);
        case TIMES:  return multiplicationAdjustment(state, move, ev, n);
        case DIVIDE: return divisionAdjustment(state, move, ev, n);
        case PLUS:   return healingAdjustment(state, ev, n);
        default:     return 0;
    }
}


// =====================================
// ADJUSTMENTS — FUNCTIONS
// =====================================

function infinityWeight(state) {
    const hp = healthFraction(state);

    if (hp <= 0.25) return TUNING.infinityWeightCritical;
    if (hp <= 0.5) return TUNING.infinityWeightLow;
    return TUNING.infinityWeightHealthy;
}

// Is an Infinity already on its way (cast earlier, or queued this turn)?
function infinityAlready(state) {
    if (state.me.infinityPending) return true;
    if (queuedFunction(state, FN_INFINITY)) return true;

    return state.pendingBuffer.some(
        play => play.kind === "operator" &&
                play.operator.symbol === DIVIDE &&
                !state.zeroed &&
                Number(play.numeral.symbol) === 0
    );
}

// Shared by ∞ and ÷0: value only when we are low, or an ordinary hit is fatal.
function infinityAdjustment(state, ev) {
    const engineValue = ev.damagePrevented * ENGINE_VALUE.infinityPerDamage;

    if (infinityAlready(state)) return -engineValue;

    let value = engineValue * infinityWeight(state);

    const threat = estimateIncomingThreat(state);
    if (threat.fatal && threat.effective > 0) value += TUNING.fatalInfinityBonus;

    return value - engineValue;
}

function functionAdjustment(state, move, ev) {
    const symbol = move.card.symbol;
    const hasDamage = followUpDamage(state, move) > 0;
    const hurt = 1 - healthFraction(state);

    // Playing the same function twice in one turn does nothing the second time.
    const duplicate = queuedFunction(state, symbol);

    let value = 0;
    let engineValue = 0;

    switch (symbol) {
        case FN_SQUARE: {
            engineValue = ev.extraMoveApplied ? ENGINE_VALUE.extraMove : 0;

            if (!state.me.extraMoveNextTurn && !duplicate) {
                value = hasDamage ? TUNING.squareWithDamage : TUNING.squareWithoutDamage;

                const partner =
                    handHas(state, move, "Operator", TIMES) ||
                    handHas(state, move, "Function", FN_MODULO);

                if (hasDamage && partner) value += TUNING.squareWithPartner;
            }
            break;
        }

        case FN_MODULO: {
            engineValue = ev.lifestealApplied ? ENGINE_VALUE.lifesteal : 0;

            const alreadyArmed = state.me.moduloActive || state.me.moduloNextTurn;

            if (!alreadyArmed && !duplicate) {
                value = hasDamage ? TUNING.moduloWithDamage : TUNING.moduloWithoutDamage;
                value += TUNING.moduloHurtBonus * hurt;
            }
            break;
        }

        case FN_DERIVATIVE: {
            engineValue = ev.derivativeApplied ? ENGINE_VALUE.derivative : 0;

            if (!state.me.derivativePending && !duplicate) {
                value = TUNING.derivativeValue + TUNING.derivativeHurtBonus * hurt;
            }
            break;
        }

        case FN_ABSOLUTE: {
            engineValue = ev.debuffCleared ? ENGINE_VALUE.debuffCleared : 0;

            if (!duplicate) {
                const halved = state.me.damageReductionRounds > 0;
                const zeroing = state.opp.derivativeActive || state.opp.derivativePending;

                if (halved) {
                    value += hasDamage
                        ? TUNING.absoluteHalvedBase +
                          TUNING.absoluteHalvedPerRound * state.me.damageReductionRounds
                        : 0;
                }

                if (zeroing) {
                    value += hasDamage
                        ? TUNING.absoluteDerivativeWithDamage
                        : TUNING.absoluteDerivativeWithoutDamage;
                }
            }
            break;
        }

        case FN_INFINITY:
            return infinityAdjustment(state, ev);

        default:
            return 0;
    }

    return value - engineValue;
}


// =====================================
// ADJUSTMENTS — DISCARD
// =====================================

// Discard is a last resort. It is only attractive when nothing in hand can
// hurt the opponent, and even then the defence it burns is penalised heavily.
function discardAdjustment(state, ev) {
    // Never chain discards in one turn.
    if (state.me.discardsUsedThisTurn >= 1) return -Infinity;

    const plays = state.legalPlays;
    const enemyImmune = state.opp.infinityActive;

    const canDamage = !enemyImmune && plays.some(m => m.evaluation.damage > 0);
    const canSetUp = plays.some(m => {
        const e = m.evaluation;
        return (
            e.attackBuffNetRounds > 0 ||
            e.enemyBuffCancelled > 0 ||
            e.extraMoveApplied ||
            e.derivativeApplied
        );
    });

    let desperation = 0;

    if (!enemyImmune && !canDamage) {
        desperation = canSetUp ? TUNING.discardWeakHand : TUNING.discardDeadHand;
    }

    // The engine already subtracts defenceLost * 30; replace it with ours.
    const enginePenalty = ev.defenceLost * 30;
    const ourPenalty = ev.defenceLost * TUNING.discardDefencePenalty;

    return desperation + enginePenalty - ourPenalty;
}


// =====================================
// SCORING
// =====================================

// Gives back most of the engine's level-3 vulnerability penalty, keeping only a
// light, capped share: Lyapunov may be exposed, it must not become timid.
function vulnerabilityGiveBack(ev) {
    const vulnerability = ev.vulnerability || 0;
    if (vulnerability <= 0) return 0;

    const kept = Math.min(
        vulnerability * TUNING.vulnerabilityWeight,
        TUNING.vulnerabilityCap
    );

    return vulnerability - kept;
}

// The personality's score for one move: the engine's score, plus weighting.
function aggressorScore(state, move) {
    const ev = move.evaluation;

    let score = scoreEvaluation(ev) + vulnerabilityGiveBack(ev);

    switch (move.kind) {
        case "operator": return score + operatorAdjustment(state, move, ev);
        case "function": return score + functionAdjustment(state, move, ev);
        case "discard":  return score + discardAdjustment(state, ev);
        default:         return score;
    }
}

function tiebreak() {
    return Math.random() * TUNING.randomTiebreak;
}

// Rank for lethal moves: an attack that kills on its own beats one that only
// kills together with a partner play.
function lethalRank(state, move) {
    const ev = move.evaluation;
    const alone = ev.damage >= state.opp.health ? 500 : 0;

    return alone + scoreEvaluation(ev) + tiebreak();
}

function best(list, rank) {
    let winner = null;
    let winnerRank = -Infinity;

    for (const item of list) {
        const value = rank(item);

        if (value > winnerRank) {
            winner = item;
            winnerRank = value;
        }
    }

    return winner;
}


// =====================================
// THE PERSONALITY
// =====================================

const aggressor = {
    id: "aggressor",
    name: "ALPHA",
    tagline: "Violence is the first variable.",
    lore:
        "Alpha is the initial state. It does not waste cycles on deliberation—" +
        "every problem is a nail, and it is the hammer. It was designed to " +
        "calculate the most direct path to zero, and it has decided that path " +
        "goes straight through you. To Alpha, peace is just a lag in the network.",

    choose(state, moves) {
        const plays = moves.filter(m => m.kind !== "discard");
        const discard = moves.find(m => m.kind === "discard") || null;

        // Nothing to play: fish for a hand once, otherwise end the turn.
        if (plays.length === 0) {
            return discard && state.me.discardsUsedThisTurn === 0 ? discard : null;
        }

        // 1. Lethal — always.
        const lethal = plays.filter(m => m.evaluation.lethal);
        if (lethal.length > 0) return best(lethal, m => lethalRank(state, m));

        // 2–9. Everything else, by weighted score. Playing a card always
        // cycles the hand, so even a weak play beats passing.
        return best(moves, m => aggressorScore(state, m) + tiebreak());
    }
};

registerPersonality(aggressor.id, aggressor);

module.exports = aggressor;