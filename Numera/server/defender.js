// =====================================
// NUMERA — AI PERSONALITY: ZENO (DEFENDER)
// =====================================
//
// Zeno plays to stay in the match. Every decision leans toward making the
// opponent's next hit smaller, later, or impossible, and it only reaches out
// to strike when reaching out is cheap.
//
// Priorities, highest first:
//   1. Lethal             always taken.
//   2. Survival           healing is weighted up hard below 40% HP, and is
//                         worth very little above 60%.
//   3. Infinity walls     ∞ and ÷0 are played readily when HP is below 60% and
//                         the enemy's next hit is real. Zeno is the personality
//                         that actually uses Infinity.
//   4. Breaking enemy ×   ÷ that cancels the opponent's Double Damage.
//   5. Clearing debuffs   |x| for our Half Damage and for the enemy Derivative.
//   6. Weakening the enemy ÷ for Half Damage duration, when nothing can be
//                         cancelled.
//   7. Chip damage        − only while HP is above 60% and no hit is coming
//                         (or while an Infinity wall already covers us). Under
//                         pressure it is held back, not thrown away.
//   8. Discard            the last resort. The defence it burns is penalised far
//                         more heavily than it is for the aggressor.
//
// Level 3 (state.difficulty === 3) fills in `ev.vulnerability`. The engine
// already SUBTRACTS it inside scoreEvaluation(). Zeno keeps that subtraction
// and adds a bonus on top for low exposure, so exposure counts for more than
// it does for the engine:
//
//     net effect on the score  =  −v  +  0.5 · max(0, 20 − v)
//
// (Giving the penalty back and then adding the bonus would REWARD exposure for
// any v below 20, so the penalty is deliberately left in place.)
//
// How the scoring is built
//   scoreEvaluation(ev) from the engine is the base score. Each adjustment
//   below is written as  (this personality's value) − (the engine's value),
//   so only the DIFFERENCE is layered on top and nothing is counted twice.
//   A tiny random term breaks ties so repeated games do not play identically.
//
// Loading
//   ai-engine.js loads aggressor.js by itself. This file is not loaded by the
//   engine, so require it once on the server, after the engine:
//       require("./ai-engine");
//       require("./defender");
//
// =====================================

"use strict";

const engine = require("./ai-engine");

// ai-engine.js assigns its exports before it loads any personality, so these
// are already defined whichever file is loaded first.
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
    // — Reading the position —
    healthyAbove: 0.6,                  // above this, chip damage is allowed
    wallBelow: 0.6,                     // below this, Infinity walls are eager
    healBelow: 0.4,                     // below this, healing is a priority
    criticalBelow: 0.25,                // below this, healing and walls are urgent
    realThreat: 10,                     // an enemy hit smaller than this is not worth a wall

    // — Survival (healing) —
    healWeightCritical: 2.6,            // HP < 25%
    healWeightLow: 2.0,                 // HP < 40%
    healWeightMid: 0.5,                 // HP < 60%
    healWeightHealthy: 0.2,
    fatalHealBonus: 20,                 // a heal that lifts us out of the enemy's kill range

    // — Infinity walls (∞ and ÷0) —
    infinityWeightCritical: 2.8,        // HP < 40% and the enemy's hit is real
    infinityWeightWall: 2.2,            // HP < 60% and the enemy's hit is real
    infinityWeightQuiet: 0.35,          // healthy, or nothing worth blocking
    fatalInfinityBonus: 35,             // an ordinary enemy hit would kill us

    // — Division and enemy buffs —
    enemyBuffCancelWeight: 2.5,         // breaking enemy Double Damage is worth a lot
    weakenWeight: 1.6,                  // Half Damage on the enemy, when nothing is cancelled

    // — Own debuffs —
    absoluteHalvedBase: 9,              // |x| while our own damage is halved
    absoluteHalvedPerRound: 4,
    absoluteDerivativeNext: 14,         // enemy Derivative queued for our next turn
    absoluteDerivativeNowWithPartner: 12,   // zeroing us now, and a second play can use the fix
    absoluteDerivativeNowAlone: 2,      // zeroing us now but nothing left to benefit: it expires anyway
    ownDebuffWeight: 1.5,               // × that clears our own Half Damage

    // — Attack buffs (×): Zeno rarely needs them —
    attackBuffWeight: 0.5,              // fraction of the engine's value kept with no − to use
    attackBuffFollowUpWeight: 1.0,      // ...when chip damage is allowed and a − is in hand

    // — Chip damage —
    chipWeightFree: 1.1,                // HP > 60% and no hit coming
    chipWeightPressured: 0.7,           // HP > 60% but a hit is coming
    chipWeightShielded: 0.8,            // HP <= 60%, but nothing real can hit us
    chipWeightHold: 0.35,               // HP <= 60% and a hit is coming: hold
    finishingWeight: 6,                 // bonus scales with the share of enemy HP removed
    wastedDamageCard: 2,                // burning a − that deals nothing (e.g. enemy Infinity)

    // — Other functions —
    derivativeBase: 6,
    derivativeThreatShare: 0.6,         // of the damage that zeroed numerals would remove
    derivativeShielded: 4,              // already covered by a wall: worth little
    moduloWithDamage: 9,
    moduloWithoutDamage: 2,
    moduloHurtBonus: 6,                 // lifesteal is worth more the lower our HP
    squareWithPlan: 10,                 // an operator and numeral left to use the extra move
    squareWithoutPlan: 5,

    // — Keeping numerals for where they matter —
    opportunityPerNumeral: 0.25,        // small cost for spending a big numeral on a non-heal

    // — Level 3 exposure bonus —
    exposureCeiling: 20,                // moves with vulnerability below this earn a bonus
    exposureWeight: 0.5,

    // — Discard: very last resort —
    discardDefencePenalty: 160,         // per point of defence lost (0.1 → 16)
    discardDeadHand: 12,                // value of a fresh hand when nothing helps
    discardWeakHand: 4,                 // ...when we can only set up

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

// Is there an operator and a numeral left to play after `move`?
function hasOperatorPair(state, move) {
    const rest = handAfter(state, move);

    return (
        rest.some(c => c.type === "Operator") &&
        rest.some(c => c.type === "Numeral")
    );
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

function healthFraction(state) {
    return state.me.health / state.maxHealth;
}


// =====================================
// THREAT AND WALLS
// =====================================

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

// The engine's estimate of the enemy's next hit, minus whatever a wall that is
// already on its way will stop.
function enemyThreat(state) {
    const estimate = estimateIncomingThreat(state);
    const covered = infinityAlready(state);

    return {
        raw: estimate.raw,
        effective: covered ? 0 : estimate.raw,
        fatal: estimate.fatal && !covered
    };
}


// =====================================
// ADJUSTMENTS — OPERATORS
// =====================================

// Chip damage is a luxury: free when healthy and unthreatened, held back
// when a hit is coming and we are not healthy.
function chipWeight(state) {
    const hp = healthFraction(state);
    const real = enemyThreat(state).effective >= TUNING.realThreat;

    if (hp > TUNING.healthyAbove) {
        return real ? TUNING.chipWeightPressured : TUNING.chipWeightFree;
    }

    return real ? TUNING.chipWeightHold : TUNING.chipWeightShielded;
}

function damageAdjustment(state, ev, n) {
    // At level 3 the engine's damage is already the exact marginal figure.
    const share = state.deep ? 1 : marginalShare(state, MINUS, n, 1);
    const landed = ev.damage * share;

    // Engine counts `ev.damage`; we want `landed` at our own weight.
    let delta = chipWeight(state) * landed - ev.damage;

    delta += TUNING.finishingWeight * landed / Math.max(1, state.opp.health);

    if (ev.damage <= 0) delta -= TUNING.wastedDamageCard;

    return delta;
}

function multiplicationAdjustment(state, move, ev, n) {
    // × by zero does nothing; just make it cost a numeral.
    if (!ev.attackBuffApplied) return -TUNING.opportunityPerNumeral * n;

    const share = marginalShare(state, TIMES, n, 0);
    const rounds = ev.attackBuffNetRounds * share;

    // A buff only matters to Zeno when it is willing to hit and has a − to use.
    const canUseIt =
        followUpDamage(state, move) > 0 &&
        chipWeight(state) >= TUNING.chipWeightFree * 0.7;

    const buffWeight = canUseIt
        ? TUNING.attackBuffFollowUpWeight
        : TUNING.attackBuffWeight;

    let value = ENGINE_VALUE.attackBuffPerRound * rounds * buffWeight;

    // Clearing our own Half Damage is something Zeno values.
    value += ev.ownDebuffCancelled * ENGINE_VALUE.ownDebuffPerRound * TUNING.ownDebuffWeight;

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

    // Cancelling Double Damage is the best use of ÷; shortening the enemy's
    // damage with Half Damage is the fallback.
    const value = share * (
        TUNING.weakenWeight * ENGINE_VALUE.defenceBuffPerRound * ev.defenceBuffNetRounds +
        TUNING.enemyBuffCancelWeight * ENGINE_VALUE.enemyBuffPerRound * ev.enemyBuffCancelled
    );

    const engineValue =
        ENGINE_VALUE.defenceBuffPerRound * ev.defenceBuffNetRounds +
        ENGINE_VALUE.enemyBuffPerRound * ev.enemyBuffCancelled;

    return value - engineValue - TUNING.opportunityPerNumeral * n;
}

function healingWeight(state) {
    const hp = healthFraction(state);

    if (hp < TUNING.criticalBelow) return TUNING.healWeightCritical;
    if (hp < TUNING.healBelow) return TUNING.healWeightLow;
    if (hp < TUNING.wallBelow) return TUNING.healWeightMid;
    return TUNING.healWeightHealthy;
}

function healingAdjustment(state, ev, n) {
    // Same rule as damage: a second + only adds what exceeds the first.
    const share = state.deep ? 1 : marginalShare(state, PLUS, n, 1);

    const engineValue = ev.healingValue * ENGINE_VALUE.healing;
    let value = engineValue * share * healingWeight(state);

    // A heal that lifts us out of the enemy's kill range is worth a lot.
    const threat = enemyThreat(state);
    if (threat.fatal && ev.healing > 0 && state.me.health + ev.healing > threat.raw) {
        value += TUNING.fatalHealBonus;
    }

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

function infinityWeight(state, threat) {
    const hp = healthFraction(state);

    // Nothing real to block: a wall is a wasted card.
    if (threat.effective < TUNING.realThreat) return TUNING.infinityWeightQuiet;

    if (hp < TUNING.healBelow) return TUNING.infinityWeightCritical;
    if (hp < TUNING.wallBelow) return TUNING.infinityWeightWall;
    return TUNING.infinityWeightQuiet;
}

// Shared by ∞ and ÷0: eager when hurt and a real hit is coming.
function infinityAdjustment(state, ev) {
    const engineValue = ev.damagePrevented * ENGINE_VALUE.infinityPerDamage;

    if (infinityAlready(state)) return -engineValue;

    const threat = enemyThreat(state);

    let value = engineValue * infinityWeight(state, threat);

    if (threat.fatal && threat.effective > 0) value += TUNING.fatalInfinityBonus;

    return value - engineValue;
}

function functionAdjustment(state, move, ev) {
    const symbol = move.card.symbol;
    const hurt = 1 - healthFraction(state);

    // Playing the same function twice in one turn does nothing the second time.
    const duplicate = queuedFunction(state, symbol);

    let value = 0;
    let engineValue = 0;

    switch (symbol) {
        case FN_SQUARE: {
            engineValue = ev.extraMoveApplied ? ENGINE_VALUE.extraMove : 0;

            if (!state.me.extraMoveNextTurn && !duplicate) {
                value = hasOperatorPair(state, move)
                    ? TUNING.squareWithPlan
                    : TUNING.squareWithoutPlan;
            }
            break;
        }

        case FN_MODULO: {
            engineValue = ev.lifestealApplied ? ENGINE_VALUE.lifesteal : 0;

            const alreadyArmed = state.me.moduloActive || state.me.moduloNextTurn;
            const hasDamage = followUpDamage(state, move) > 0;

            if (!alreadyArmed && !duplicate) {
                value = hasDamage ? TUNING.moduloWithDamage : TUNING.moduloWithoutDamage;
                value += TUNING.moduloHurtBonus * hurt;
            }
            break;
        }

        case FN_DERIVATIVE: {
            engineValue = ev.derivativeApplied ? ENGINE_VALUE.derivative : 0;

            if (!state.me.derivativePending && !duplicate) {
                const threat = enemyThreat(state);

                if (threat.effective <= 0) {
                    value = TUNING.derivativeShielded;
                } else {
                    // Zeroed numerals cut the enemy's hit to roughly a quarter.
                    const prevented = threat.effective * 0.75;
                    value = TUNING.derivativeBase + TUNING.derivativeThreatShare * prevented;
                }
            }
            break;
        }

        case FN_ABSOLUTE: {
            engineValue = ev.debuffCleared ? ENGINE_VALUE.debuffCleared : 0;

            if (!duplicate) {
                // Half Damage on us.
                if (state.me.damageReductionRounds > 0) {
                    value +=
                        TUNING.absoluteHalvedBase +
                        TUNING.absoluteHalvedPerRound * state.me.damageReductionRounds;
                }

                // Enemy Derivative. One queued for our next turn is always worth
                // clearing; one zeroing us right now expires at the end of this
                // turn, so it only matters if another play can use the fix.
                if (state.opp.derivativePending) {
                    value += TUNING.absoluteDerivativeNext;
                } else if (state.opp.derivativeActive) {
                    const partner = state.movesRemaining >= 2 && hasOperatorPair(state, move);

                    value += partner
                        ? TUNING.absoluteDerivativeNowWithPartner
                        : TUNING.absoluteDerivativeNowAlone;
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

// Discard is the very last resort. It is only attractive when nothing in hand
// helps at all, and even then the defence it burns is penalised heavily.
function discardAdjustment(state, ev) {
    // Never chain discards in one turn.
    if (state.me.discardsUsedThisTurn >= 1) return -Infinity;

    const plays = state.legalPlays;
    const enemyImmune = state.opp.infinityActive;
    const walled = infinityAlready(state);
    const hp = healthFraction(state);

    // Anything that hurts, heals, walls, weakens or clears is a reason to keep the hand.
    const canHelp = plays.some(m => {
        const e = m.evaluation;
        return (
            (!enemyImmune && e.damage > 0) ||
            (e.healing > 0 && hp < 0.9) ||
            (e.infinityApplied && !walled) ||
            e.enemyBuffCancelled > 0 ||
            e.defenceBuffNetRounds > 0 ||
            e.debuffCleared
        );
    });

    const canSetUp = plays.some(m => {
        const e = m.evaluation;
        return (
            e.attackBuffNetRounds > 0 ||
            e.extraMoveApplied ||
            e.lifestealApplied ||
            e.derivativeApplied
        );
    });

    let desperation = 0;

    if (!canHelp) {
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

// Zeno wants LOW vulnerability. The engine already subtracts it; this adds a
// bonus for being well covered, so exposure costs Zeno more than the engine
// charges. Only level 3 fills the field in.
function exposureBonus(state, ev) {
    if (!state.deep) return 0;

    const vulnerability = ev.vulnerability || 0;

    return Math.max(0, TUNING.exposureCeiling - vulnerability) * TUNING.exposureWeight;
}

// The personality's score for one move: the engine's score, plus weighting.
function defenderScore(state, move) {
    const ev = move.evaluation;

    const score = scoreEvaluation(ev) + exposureBonus(state, ev);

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

const defender = {
    id: "defender",
    name: "BETA",
    tagline: "An absolute boundary that refuses to yield.",
    lore:
        "Beta is the proof that some things cannot be broken. It builds walls " +
        "out of limits and constraints, absorbing every strike with infinite " +
        "patience. To face Beta is to throw your variables into an asymptote—" +
        "you will grow tired, your energy will dissipate, but the boundary " +
        "will remain.",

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

        // 2–8. Everything else, by weighted score. Playing a card always
        // cycles the hand, so even a weak play beats passing.
        return best(moves, m => defenderScore(state, m) + tiebreak());
    }
};

registerPersonality(defender.id, defender);

module.exports = defender;