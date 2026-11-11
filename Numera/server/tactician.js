// =====================================
// NUMERA — AI PERSONALITY: THE SUPREMUM (TACTICIAN)
// =====================================
//
// The Supremum plays for the position one move beyond the current one. It
// builds before it strikes, wins the tempo battle with double turns, and
// shifts its weight toward attack or retreat as the health bars move.
//
// Priorities, highest first:
//   1. Lethal             always taken.
//   2. Setup before strike  × is worth a great deal while a − is still in hand
//                         (or already queued); x² is worth a great deal while
//                         there are plays left to spend the extra move on.
//   3. Turn advantage     x² is a first-class card: an extra move is worth more
//                         than the engine's flat credit, and more than one big hit.
//   4. Crippling          d/dx, valued by the damage it removes from the enemy's
//                         next turn.
//   5. Sustain            % for lifesteal, best armed just before a hit that lands.
//   6. Adaptive mode      enemy HP < 30%  → damage weight up, chase the kill.
//                         own HP < 30%    → damage weight down, healing and walls up.
//                         otherwise       → balanced. If both sides are low, the
//                         side that is lower decides.
//   7. Balanced healing   weighted across 40–60% HP, not just when critical.
//   8. Discard            moderate penalty (between Lyapunov's and Zeno's). Fishes
//                         for a better hand when stuck, but does not burn defence freely.
//
// Combos
//   Inside a Square turn the engine fills `ev.comboScore` with the value of the
//   best second play, and scoreEvaluation() already counts it once. The Supremum
//   weights it at 1.4, so it layers the extra 0.4 on top (counting it 1.4 in
//   all, never 2.4).
//
// Level 3 (state.difficulty === 3) fills in `ev.vulnerability`. The engine
// already SUBTRACTS it inside scoreEvaluation(). The Supremum keeps the
// penalty and gives back only a small share (15%), so it accepts calculated
// risk to set up a bigger play but never rewards being exposed:
//
//     net effect on the score  =  −0.85 · v
//
// (Lyapunov keeps about 30% of the penalty; Zeno keeps all of it and adds a
// bonus for low exposure.)
//
// How the scoring is built
//   scoreEvaluation(ev) from the engine is the base score. Each adjustment
//   below is written as  (this personality's value) − (the engine's value),
//   so only the DIFFERENCE is layered on top and nothing is counted twice.
//   A tiny random term breaks ties so repeated games do not play identically.
//
// Loading
//   ai-engine.js loads aggressor.js and defender.js by itself. This file is
//   not loaded by the engine, so require it once on the server, after the
//   engine:
//       require("./ai-engine");
//       require("./tactician");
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
    // — Adaptive mode: multipliers on damage, healing and walls —
    adaptiveBelow: 0.3,                 // either side under this share of max HP
    chaseDamage: 1.5,                   // enemy is low: chase the kill
    chaseHealing: 0.7,
    chaseWall: 0.7,
    retreatDamage: 0.65,                // we are low: pull back
    retreatHealing: 1.6,
    retreatWall: 1.5,

    // — Damage —
    damageWeight: 1.15,                 // engine counts damage at 1.0
    finishingWeight: 8,                 // bonus scales with the share of enemy HP removed
    wastedDamageCard: 2,                // burning a − that deals nothing (e.g. enemy Infinity)

    // — Setup before strike (×) —
    buffFollowUpBonus: 12,              // flat bonus when a − is still in hand
    buffFollowUpShare: 1.1,             // of the extra damage the buff adds to that −
    buffRoundWithFollowUp: 6,           // per round of Double Damage, with a − to use (engine: 4)
    buffWithoutFollowUp: 0.5,           // fraction of the engine's value kept with no − to use
    ownDebuffWithDamage: 1.25,          // clearing our Half Damage matters when we can attack
    ownDebuffWithoutDamage: 0.5,

    // — Division and enemy buffs —
    divisionWeight: 0.9,                // Half Damage on the enemy
    enemyBuffCancelWeight: 1.8,         // breaking enemy Double Damage

    // — Turn advantage (x²) —
    squareDoubleTurn: 32,               // two or more plays left to spend on the extra move
    squareSinglePlay: 18,               // one play left
    squareNoPlay: 6,                    // nothing to spend it on yet
    squareDamageReach: 6,               // a − is among the plays left

    // — Sustain (%) —
    moduloWithDamage: 18,               // armed with a − still in hand
    moduloWithoutDamage: 3,
    moduloHurtBonus: 8,                 // lifesteal is worth more the lower our HP

    // — Crippling (d/dx) —
    derivativeBase: 4,
    derivativeShare: 0.9,               // of the damage zeroed numerals would remove
    derivativeShielded: 3,              // already covered by a wall: worth little

    // — Clearing debuffs (|x|) —
    absoluteHalvedBase: 7,
    absoluteHalvedPerRound: 3,
    absoluteHalvedWithoutDamage: 2,
    absoluteDerivativeNext: 12,         // enemy Derivative queued for our next turn
    absoluteDerivativeNowWithPartner: 10,   // zeroing us now, and a second play can use the fix
    absoluteDerivativeNowAlone: 2,      // zeroing us now but nothing left to benefit

    // — Infinity: balanced —
    infinityWeightCritical: 1.6,        // HP <= 30%
    infinityWeightLow: 0.9,             // HP <= 50%
    infinityWeightHealthy: 0.2,
    quietThreat: 8,                     // an enemy hit below this is not worth a wall
    fatalInfinityBonus: 32,             // an ordinary enemy hit would kill us

    // — Healing: mid-range —
    healWeightCritical: 1.5,            // HP < 25%
    healWeightLow: 1.3,                 // HP < 40%
    healWeightMid: 0.8,                 // HP < 60%
    healWeightOk: 0.3,                  // HP < 80%
    healWeightHealthy: 0.1,
    fatalHealBonus: 15,                 // a heal that lifts us out of the enemy's kill range

    // — Keeping numerals for where they matter —
    opportunityPerNumeral: 0.25,        // small cost for spending a big numeral on a non-attack

    // — Combos —
    comboWeight: 1.4,                   // engine counts ev.comboScore at 1.0

    // — Level 3 vulnerability (moderate) —
    vulnerabilityGiveBack: 0.15,        // share of the engine's penalty handed back

    // — Discard: moderate —
    discardDefencePenalty: 120,         // per point of defence lost (0.1 → 12)
    discardDeadHand: 14,                // value of a fresh hand when nothing helps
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

// Is there an operator and a numeral left to play after `move`?
function hasOperatorPair(state, move) {
    const rest = handAfter(state, move);

    return (
        rest.some(c => c.type === "Operator") &&
        rest.some(c => c.type === "Numeral")
    );
}

// How many separate plays could still be made from the hand after `move`.
// A second x² cannot be played during a Square turn, so it does not count.
function playsLeft(state, move) {
    const rest = handAfter(state, move);

    const operators = rest.filter(c => c.type === "Operator").length;
    const numerals = rest.filter(c => c.type === "Numeral").length;
    const functions = rest.filter(
        c => c.type === "Function" && c.symbol !== FN_SQUARE
    ).length;

    return Math.min(operators, numerals) + functions;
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
// THREAT, WALLS AND ADAPTIVE MODE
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

// The multipliers that make the Supremum lean toward the kill or toward safety.
// Both health bars decide it; if both sides are low, the lower one wins out.
function adaptiveMode(state) {
    const mine = healthFraction(state);
    const theirs = state.opp.health / state.maxHealth;

    let chase = theirs < TUNING.adaptiveBelow;
    let retreat = mine < TUNING.adaptiveBelow;

    if (chase && retreat) {
        if (theirs <= mine) retreat = false;
        else chase = false;
    }

    if (chase) {
        return {
            damage: TUNING.chaseDamage,
            healing: TUNING.chaseHealing,
            wall: TUNING.chaseWall
        };
    }

    if (retreat) {
        return {
            damage: TUNING.retreatDamage,
            healing: TUNING.retreatHealing,
            wall: TUNING.retreatWall
        };
    }

    return { damage: 1, healing: 1, wall: 1 };
}


// =====================================
// ADJUSTMENTS — OPERATORS
// =====================================

function damageAdjustment(state, ev, n) {
    // At level 3 the engine's damage is already the exact marginal figure.
    const share = state.deep ? 1 : marginalShare(state, MINUS, n, 1);
    const landed = ev.damage * share;
    const mode = adaptiveMode(state);

    // Engine counts `ev.damage`; we want `landed` at our own weight.
    let delta = TUNING.damageWeight * mode.damage * landed - ev.damage;

    delta += TUNING.finishingWeight * mode.damage * landed / Math.max(1, state.opp.health);

    if (ev.damage <= 0) delta -= TUNING.wastedDamageCard;

    return delta;
}

function multiplicationAdjustment(state, move, ev, n) {
    // × by zero does nothing; just make it cost a numeral.
    if (!ev.attackBuffApplied) return -TUNING.opportunityPerNumeral * n;

    const share = marginalShare(state, TIMES, n, 0);
    const rounds = ev.attackBuffNetRounds * share;
    const mode = adaptiveMode(state);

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
            value += followUp * (combosCovered ? 0.25 : 1) * mode.damage;
            value += TUNING.buffRoundWithFollowUp * rounds * mode.damage;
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

// Mid-range: it already matters between 40% and 60%, not only when critical.
function healingWeight(state) {
    const hp = healthFraction(state);

    if (hp < 0.25) return TUNING.healWeightCritical;
    if (hp < 0.4) return TUNING.healWeightLow;
    if (hp < 0.6) return TUNING.healWeightMid;
    if (hp < 0.8) return TUNING.healWeightOk;
    return TUNING.healWeightHealthy;
}

function healingAdjustment(state, ev, n) {
    // Same rule as damage: a second + only adds what exceeds the first.
    const share = state.deep ? 1 : marginalShare(state, PLUS, n, 1);

    const engineValue = ev.healingValue * ENGINE_VALUE.healing;
    let value = engineValue * share * healingWeight(state) * adaptiveMode(state).healing;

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
    if (threat.effective < TUNING.quietThreat) return TUNING.infinityWeightHealthy;

    if (hp <= 0.3) return TUNING.infinityWeightCritical;
    if (hp <= 0.5) return TUNING.infinityWeightLow;
    return TUNING.infinityWeightHealthy;
}

// Shared by ∞ and ÷0: weighted by how hurt we are, and by the adaptive mode.
function infinityAdjustment(state, ev) {
    const engineValue = ev.damagePrevented * ENGINE_VALUE.infinityPerDamage;

    if (infinityAlready(state)) return -engineValue;

    const threat = enemyThreat(state);

    let value = engineValue * infinityWeight(state, threat) * adaptiveMode(state).wall;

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

            // An extra move is only worth what there is left to spend it on.
            if (!state.me.extraMoveNextTurn && !duplicate) {
                const plays = playsLeft(state, move);

                if (plays >= 2) value = TUNING.squareDoubleTurn;
                else if (plays === 1) value = TUNING.squareSinglePlay;
                else value = TUNING.squareNoPlay;

                if (plays >= 1 && hasDamage) value += TUNING.squareDamageReach;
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
                const threat = enemyThreat(state);

                if (threat.effective <= 0) {
                    value = TUNING.derivativeShielded;
                } else {
                    // Zeroed numerals cut the enemy's hit to roughly a quarter.
                    const removed = threat.effective * 0.75;
                    value = TUNING.derivativeBase + TUNING.derivativeShare * removed;
                }
            }
            break;
        }

        case FN_ABSOLUTE: {
            engineValue = ev.debuffCleared ? ENGINE_VALUE.debuffCleared : 0;

            if (!duplicate) {
                // Half Damage on us.
                if (state.me.damageReductionRounds > 0) {
                    value += hasDamage
                        ? TUNING.absoluteHalvedBase +
                          TUNING.absoluteHalvedPerRound * state.me.damageReductionRounds
                        : TUNING.absoluteHalvedWithoutDamage;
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

// Discard fishes for a better hand when stuck, but it is not free: the defence
// it burns is penalised more than Lyapunov would, less than Zeno would.
function discardAdjustment(state, ev) {
    // Never chain discards in one turn.
    if (state.me.discardsUsedThisTurn >= 1) return -Infinity;

    const plays = state.legalPlays;
    const enemyImmune = state.opp.infinityActive;
    const walled = infinityAlready(state);
    const hp = healthFraction(state);

    const canDamage = !enemyImmune && plays.some(m => m.evaluation.damage > 0);

    // Healing or a wall that is actually wanted counts as a reason to keep the hand.
    const canSustain = plays.some(m => {
        const e = m.evaluation;
        return (
            (e.healing > 0 && hp < 0.8) ||
            (e.infinityApplied && !walled && hp < 0.6)
        );
    });

    const canSetUp = plays.some(m => {
        const e = m.evaluation;
        return (
            e.attackBuffNetRounds > 0 ||
            e.enemyBuffCancelled > 0 ||
            e.extraMoveApplied ||
            e.lifestealApplied ||
            e.derivativeApplied
        );
    });

    let desperation = 0;

    if (!enemyImmune && !canDamage && !canSustain) {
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

// The engine subtracts all of ev.vulnerability. The Supremum hands a small
// share of that back: it accepts calculated risk, but never rewards exposure.
function vulnerabilityGiveBack(ev) {
    const vulnerability = ev.vulnerability || 0;
    if (vulnerability <= 0) return 0;

    return vulnerability * TUNING.vulnerabilityGiveBack;
}

// The engine counts ev.comboScore once; the Supremum counts it comboWeight times.
function comboBonus(ev) {
    return (TUNING.comboWeight - 1) * (ev.comboScore || 0);
}

// The personality's score for one move: the engine's score, plus weighting.
function tacticianScore(state, move) {
    const ev = move.evaluation;

    const score = scoreEvaluation(ev) + vulnerabilityGiveBack(ev) + comboBonus(ev);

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

const tactician = {
    id: "tactician",
    name: "GAMMA",
    tagline: "Every strike you make is already part of the plan.",
    lore:
        "Gamma represents the higher state of a system. It does not rush; it " +
        "observes the variables, predicts the trajectory, and executes a " +
        "sequence you did not even see coming. When Gamma takes the board, " +
        "it is not playing the game—it is executing a formula. And the result " +
        "is always the same.",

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
        return best(moves, m => tacticianScore(state, m) + tiebreak());
    }
};

registerPersonality(tactician.id, tactician);

module.exports = tactician;