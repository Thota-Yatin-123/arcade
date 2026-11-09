// =====================================
// NUMERA — AI ENGINE
// =====================================
//
// Fix log (this version):
//  A. Square lookahead now simulates both plays together via
//     simulateCombinedTurn() → resolves functions, then ×/÷
//     (with clash against the opposing buff), then −, then +.
//     comboScore is the marginal value of the best follow-up
//     beyond this move's standalone score.
//  B. × and ÷ both resolve their clash via resolveBuffClash()
//     against the opposing buff, and report net rounds gained
//     plus opposing rounds cancelled.
//
// Two fallback paths remain distinct:
//  1. decideMove() with no personality → scores all moves, picks
//     highest. Fires when engine loaded but registerPersonality
//     was never called.
//  2. numera.js runAITurnFallback → random move from hand. Fires
//     only if window.AI.decideMove is missing entirely.

(function () {
    "use strict";

    const personalities = {};
    let activePersonalityName = null;
    let activePersonality = null;

    // ── Hand quality ──────────────────────

    function evaluateHand(state) {
        let damageCount = 0, healCount = 0;
        let buffCount = 0, utilityCount = 0;
        let maxNumeral = 0;

        state.aiHand.forEach(c => {
            if (!c) return;
            if (c.type === "Numeral") {
                maxNumeral = Math.max(maxNumeral, Number(c.symbol));
            } else if (c.type === "Operator") {
                if (c.symbol === "−") damageCount++;
                else if (c.symbol === "+") healCount++;
                else if (c.symbol === "×" || c.symbol === "÷") buffCount++;
            } else if (c.type === "Function") {
                if (c.symbol === "x²" && state.aiInSquareTurn) return;
                utilityCount++;
            }
        });

        const zeroed = state.aiNumeralsZeroed === true;
        const damagePotential = zeroed ? 0 : damageCount * 5 * (maxNumeral + 1);
        const healPotential   = zeroed ? 0 : healCount   * 5 * (maxNumeral + 1);
        const buffPotential   = zeroed ? 0 : buffCount   * 3;

        const quality = Math.min(1, (
            damagePotential * 0.4 +
            healPotential   * 0.15 +
            buffPotential   * 0.2 +
            utilityCount    * 3
        ) / 35);

        return {
            damagePotential, damageCount,
            healPotential,   healCount,
            buffPotential,   buffCount,
            utilityCount,    maxNumeral,
            quality
        };
    }

    // ── Incoming threat ───────────────────

    function estimateIncomingThreat(state) {
        const avgBase = 5 * (3 + 1);
        const boostMult  = state.playerAttackBoostRounds   > 0 ? 2   : 1;
        const debuffMult = state.playerDamageReductionRounds > 0 ? 0.5 : 1;
        const raw = Math.round(avgBase * boostMult * debuffMult * (1 - state.aiDefence));
        const shielded = state.aiInfinityPending || state.aiInfinityActive;
        return {
            raw,
            effective: shielded ? 0 : raw,
            fatal: state.aiHealth <= raw
        };
    }

    // ── Buff clash (mirrors numera.js) ────

    function resolveBuffClash(incomingRounds, existingRounds) {
        if (existingRounds <= 0)
            return { incomingWins: incomingRounds, existingWins: 0 };
        if (incomingRounds === existingRounds)
            return { incomingWins: 0, existingWins: 0 };
        if (incomingRounds > existingRounds)
            return { incomingWins: incomingRounds - existingRounds, existingWins: 0 };
        return { incomingWins: 0, existingWins: existingRounds - incomingRounds };
    }

    // ── Legal moves ──────────────────────

    function getLegalMoves(state) {
        const moves = [];

        if (state.aiDiscardsRemaining > 0)
            moves.push({ kind: "discard" });

        state.aiHand.forEach((card, index) => {
            if (!card || card.type !== "Function") return;
            if (card.symbol === "x²" && state.aiInSquareTurn) return;
            moves.push({ kind: "function", index, card: { ...card } });
        });

        state.aiHand.forEach((opCard, operatorIndex) => {
            if (!opCard || opCard.type !== "Operator") return;
            state.aiHand.forEach((numCard, numeralIndex) => {
                if (!numCard || numCard.type !== "Numeral") return;
                moves.push({
                    kind: "operator",
                    operatorIndex,
                    numeralIndex,
                    operator: { ...opCard },
                    numeral: { ...numCard }
                });
            });
        });

        moves.push({ kind: "pass" });
        return moves;
    }

    function areMovesDisjoint(a, b) {
        const ai = a.kind === "operator" ? [a.operatorIndex, a.numeralIndex] : [a.index];
        const bi = b.kind === "operator" ? [b.operatorIndex, b.numeralIndex] : [b.index];
        return !ai.some(i => bi.includes(i));
    }

    // ── Single-move estimation ───────────

    function estimateDamage(state, operator, numeral) {
        if (!operator || operator.symbol !== "−") return 0;
        if (state.playerInfinityActive) return 0;

        let N = Number(numeral.symbol);
        if (state.aiNumeralsZeroed) N = 0;

        const base = 5 * (N + 1);

        const boostQueued = (state.aiPendingBuffer || []).some(
            b => b.kind === "operator" && b.operator && b.operator.symbol === "×"
        );

        const attackMult = state.aiAttackBoostRounds > 0 || boostQueued ? 2 : 1;
        const debuffMult = state.aiDamageReductionRounds > 0 ? 0.5 : 1;
        const modified = base * attackMult * debuffMult;
        return Math.round(modified * (1 - state.playerDefence));
    }

    function estimateHealing(state, numeral) {
        let N = Number(numeral.symbol);
        if (state.aiNumeralsZeroed) N = 0;
        const amount = 5 * (N + 1);
        const maxHealth = state.maxHealth || 100;
        return Math.max(0, Math.min(maxHealth - state.aiHealth, amount));
    }

    // ── Combined-turn simulation ─────────
    // Resolves both plays together in the same order numera.js does:
    // functions → × → ÷ → − → +.  Note × overwrites (not max's) the
    // existing boost, matching resolveOpposingOperatorEffects.

    function simulateCombinedTurn(state, firstMove, secondMove) {
        if (!areMovesDisjoint(firstMove, secondMove)) return null;

        const zeroed = state.aiNumeralsZeroed === true;
        const handAfter = state.aiHand.map(c => (c ? { ...c } : null));
        const buffer = [];

        for (const move of [firstMove, secondMove]) {
            if (move.kind === "operator") {
                if (!handAfter[move.operatorIndex] || !handAfter[move.numeralIndex])
                    return null;
                buffer.push({
                    kind: "operator",
                    operator: move.operator,
                    numeral: move.numeral
                });
                handAfter[move.operatorIndex] = null;
                handAfter[move.numeralIndex] = null;
            } else if (move.kind === "function") {
                if (!handAfter[move.index]) return null;
                buffer.push({ kind: "function", card: move.card });
                handAfter[move.index] = null;
            } else {
                return null;
            }
        }

        // Local state (read from original state, mutated here)
        let aiAttackBoostRounds        = state.aiAttackBoostRounds || 0;
        let aiDamageReductionRounds    = state.aiDamageReductionRounds || 0;
        let playerAttackBoostRounds    = state.playerAttackBoostRounds || 0;
        let playerDamageReductionRounds= state.playerDamageReductionRounds || 0;
        let aiModuloActive             = state.aiModuloActive || false;
        let aiInfinityPending          = state.aiInfinityPending || false;
        let aiDerivativePending        = state.aiDerivativePending || false;

        // 1. Functions
        for (const play of buffer) {
            if (play.kind !== "function") continue;
            const sym = play.card.symbol;
            if (sym === "%")         aiModuloActive      = true;
            else if (sym === "∞")    aiInfinityPending   = true;
            else if (sym === "|x|")  aiDamageReductionRounds = 0;
            else if (sym === "d/dx") aiDerivativePending = true;
        }

        // 2. × — max numeral in buffer, then clash with aiDamageReductionRounds
        const mults = buffer.filter(
            b => b.kind === "operator" && b.operator.symbol === "×"
        );
        if (mults.length > 0) {
            let bestN = 0;
            for (const m of mults) {
                const n = zeroed ? 0 : Number(m.numeral.symbol);
                if (n > bestN) bestN = n;
            }
            if (bestN > 0) {
                const clash = resolveBuffClash(bestN, aiDamageReductionRounds);
                aiAttackBoostRounds     = clash.incomingWins;
                aiDamageReductionRounds = clash.existingWins;
            }
        }

        // 3. ÷ — max numeral in buffer (÷0 = Infinity), clash with playerAttackBoostRounds
        const divs = buffer.filter(
            b => b.kind === "operator" && b.operator.symbol === "÷"
        );
        if (divs.length > 0) {
            let hasZero = false, bestN = 0;
            for (const d of divs) {
                const n = zeroed ? 0 : Number(d.numeral.symbol);
                if (n === 0 && !zeroed) hasZero = true;
                if (n > bestN) bestN = n;
            }
            if (hasZero) aiInfinityPending = true;
            if (bestN > 0) {
                const clash = resolveBuffClash(bestN, playerAttackBoostRounds);
                playerDamageReductionRounds = clash.incomingWins;
                playerAttackBoostRounds     = clash.existingWins;
            }
        }

        // 4. − damage (max numeral)
        const subs = buffer.filter(
            b => b.kind === "operator" && b.operator.symbol === "−"
        );
        let totalDamage = 0, lifestealHeal = 0;
        if (subs.length > 0) {
            let bestN = 0;
            for (const s of subs) {
                const n = zeroed ? 0 : Number(s.numeral.symbol);
                if (n > bestN) bestN = n;
            }
            const base = 5 * (bestN + 1);
            const aMult = aiAttackBoostRounds > 0 ? 2 : 1;
            const dMult = aiDamageReductionRounds > 0 ? 0.5 : 1;
            let dmg = Math.round(base * aMult * dMult * (1 - (state.playerDefence || 0)));
            if (state.playerInfinityActive) dmg = 0;
            totalDamage = dmg;
            if (aiModuloActive && dmg > 0) {
                lifestealHeal = Math.floor(dmg * 0.25);
                aiModuloActive = false;
            }
        }

        // 5. + heal (max numeral, capped at maxHealth)
        const adds = buffer.filter(
            b => b.kind === "operator" && b.operator.symbol === "+"
        );
        let totalHealing = 0;
        if (adds.length > 0) {
            let bestN = 0;
            for (const a of adds) {
                const n = zeroed ? 0 : Number(a.numeral.symbol);
                if (n > bestN) bestN = n;
            }
            const amount = 5 * (bestN + 1);
            const maxHealth = state.maxHealth || 100;
            totalHealing = Math.max(0, Math.min(maxHealth - state.aiHealth, amount));
        }

        return {
            totalDamage,
            totalHealing: totalHealing + lifestealHeal,
            lifestealHeal,
            isLethal: totalDamage >= state.playerHealth,
            attackBuffRoundsAfter:          aiAttackBoostRounds,
            aiDamageReductionRoundsAfter:   aiDamageReductionRounds,
            playerDamageReductionRoundsAfter: playerDamageReductionRounds,
            playerAttackBoostRoundsAfter:   playerAttackBoostRounds,
            aiInfinityPendingAfter:         aiInfinityPending,
            aiDerivativePendingAfter:       aiDerivativePending,
            aiModuloActiveAfter:            aiModuloActive
        };
    }

    // ── Score a combined outcome ─────────

    function scoreCombinedOutcome(state, outcome) {
        const maxHealth = state.maxHealth || 100;
        const urgency = 1 + Math.max(0, 1 - state.aiHealth / maxHealth);

        let s = 0;
        if (outcome.isLethal) s += 1000;
        s += outcome.totalDamage;
        s += outcome.totalHealing * 0.6 * urgency;

        const boostGain =
            outcome.attackBuffRoundsAfter - (state.aiAttackBoostRounds || 0);
        if (boostGain > 0) s += boostGain * 4;

        const aiDebuffCleared =
            (state.aiDamageReductionRounds || 0) -
            outcome.aiDamageReductionRoundsAfter;
        if (aiDebuffCleared > 0) s += aiDebuffCleared * 4;

        const defGain =
            outcome.playerDamageReductionRoundsAfter -
            (state.playerDamageReductionRounds || 0);
        if (defGain > 0) s += defGain * 3;

        const playerBuffCancelled =
            (state.playerAttackBoostRounds || 0) -
            outcome.playerAttackBoostRoundsAfter;
        if (playerBuffCancelled > 0) s += playerBuffCancelled * 4;

        if (outcome.aiInfinityPendingAfter && !state.aiInfinityPending) {
            s += estimateIncomingThreat(state).raw * 0.8;
        }
        if (outcome.aiDerivativePendingAfter && !state.aiDerivativePending) {
            s += 7;
        }

        return s;
    }

    // ── Square lookahead ─────────────────

    function computeComboDelta(state, firstMove, firstEval) {
        if (!state.aiInSquareTurn || state.aiMovesRemaining !== 2) return 0;
        if ((state.aiPendingBuffer || []).length > 0) return 0;
        if (firstMove.kind === "pass" || firstMove.kind === "discard") return 0;

        const thisScore = baseScore(firstEval);
        const secondMoves = getLegalMoves(state).filter(
            m => m.kind !== "pass" && m.kind !== "discard"
        );

        let bestCombined = thisScore;
        for (const secondMove of secondMoves) {
            if (!areMovesDisjoint(firstMove, secondMove)) continue;
            const outcome = simulateCombinedTurn(state, firstMove, secondMove);
            if (!outcome) continue;
            const s = scoreCombinedOutcome(state, outcome);
            if (s > bestCombined) bestCombined = s;
        }
        return bestCombined - thisScore;
    }

    // ── Move evaluation ──────────────────

    function evaluateMove(state, move) {
        const ev = {
            damage: 0,
            lethal: false,
            healing: 0, healingValue: 0,
            attackBuffApplied: false,
            attackBuffRounds: 0, attackBuffNetRounds: 0,
            aiDebuffCancelled: 0,
            defenceBuffApplied: false,
            defenceBuffRounds: 0, defenceBuffNetRounds: 0,
            playerBuffCancelled: 0,
            lifestealApplied: false,
            extraMoveApplied: false,
            infinityApplied: false,
            damagePrevented: 0,
            derivativeApplied: false,
            debuffCleared: false,
            defenceLost: 0,
            comboScore: 0
        };

        const zeroed = state.aiNumeralsZeroed === true;

        if (move.kind === "operator") {
            const sym = move.operator.symbol;

            if (sym === "−") {
                ev.damage = estimateDamage(state, move.operator, move.numeral);
                ev.lethal = ev.damage >= state.playerHealth;
            } else if (sym === "+") {
                ev.healing = estimateHealing(state, move.numeral);
                const maxHP = state.maxHealth || 100;
                const urgency = 1 + Math.max(0, 1 - state.aiHealth / maxHP);
                ev.healingValue = Math.round(ev.healing * urgency);
            } else if (sym === "×") {
                const N = zeroed ? 0 : Number(move.numeral.symbol);
                if (N > 0) {
                    const oldBoost  = state.aiAttackBoostRounds || 0;
                    const oldDebuff = state.aiDamageReductionRounds || 0;
                    const clash = resolveBuffClash(N, oldDebuff);
                    ev.attackBuffApplied = true;
                    ev.attackBuffRounds = N;
                    ev.attackBuffNetRounds = Math.max(0, clash.incomingWins - oldBoost);
                    ev.aiDebuffCancelled   = Math.max(0, oldDebuff - clash.existingWins);
                }
            } else if (sym === "÷") {
                const N = zeroed ? 0 : Number(move.numeral.symbol);
                if (zeroed) {
                    // d/dx ruling: ÷N zeroed to ÷0 — no effect.
                } else if (N === 0) {
                    ev.infinityApplied = true;
                    ev.damagePrevented = estimateIncomingThreat(state).raw;
                } else {
                    const oldPlayerBoost    = state.playerAttackBoostRounds || 0;
                    const oldPlayerReduction = state.playerDamageReductionRounds || 0;
                    const clash = resolveBuffClash(N, oldPlayerBoost);
                    ev.defenceBuffApplied = true;
                    ev.defenceBuffRounds = N;
                    ev.defenceBuffNetRounds =
                        Math.max(0, clash.incomingWins - oldPlayerReduction);
                    ev.playerBuffCancelled =
                        Math.max(0, oldPlayerBoost - clash.existingWins);
                }
            }
        } else if (move.kind === "function") {
            const sym = move.card.symbol;
            if (sym === "%")        ev.lifestealApplied  = true;
            else if (sym === "x²")  ev.extraMoveApplied  = true;
            else if (sym === "∞") {
                ev.infinityApplied  = true;
                ev.damagePrevented  = estimateIncomingThreat(state).raw;
            }
            else if (sym === "|x|") ev.debuffCleared     = true;
            else if (sym === "d/dx") ev.derivativeApplied = true;
        } else if (move.kind === "discard") {
            ev.defenceLost = 0.10;
        }

        ev.comboScore = computeComboDelta(state, move, ev);

        return ev;
    }

    // ── Scoring ──────────────────────────

    function baseScore(ev) {
        let s = 0;
        if (ev.lethal) s += 1000;
        s += ev.damage;
        s += ev.healingValue * 0.6;
        s += ev.attackBuffNetRounds * 4;
        s += ev.aiDebuffCancelled   * 4;
        s += ev.defenceBuffNetRounds * 3;
        s += ev.playerBuffCancelled * 4;
        s += ev.damagePrevented * 0.8;
        if (ev.lifestealApplied)  s += 12;
        if (ev.extraMoveApplied)  s += 15;
        if (ev.derivativeApplied) s += 10;
        if (ev.debuffCleared)     s += 8;
        s -= ev.defenceLost * 30;
        return s;
    }

    function scoreEvaluation(ev) {
        return baseScore(ev) + ev.comboScore;
    }

    // ── Decide ───────────────────────────

    function decideMove(state, legalMoves) {
        const list =
            Array.isArray(legalMoves) && legalMoves.length > 0
                ? legalMoves
                : [{ kind: "pass" }];

        const evaluated = list.map(move => ({
            ...move,
            evaluation: evaluateMove(state, move)
        }));

        if (!activePersonality) {
            const useful = evaluated.filter(m => m.kind !== "pass");
            if (useful.length === 0) return { kind: "pass" };
            useful.sort(
                (a, b) =>
                    scoreEvaluation(b.evaluation) -
                    scoreEvaluation(a.evaluation)
            );
            return useful[0];
        }

        const choice = activePersonality.choose(state, evaluated);
        if (!choice || !choice.kind) return { kind: "pass" };
        return choice;
    }

    // ── Registration ─────────────────────

    function registerPersonality(name, impl) {
        if (!name || !impl || typeof impl.choose !== "function") return;
        personalities[name] = impl;
    }

    function choosePersonality(explicitName) {
        const names = Object.keys(personalities);
        if (names.length === 0) {
            activePersonalityName = null;
            activePersonality = null;
            return null;
        }
        const chosen =
            explicitName && personalities[explicitName]
                ? explicitName
                : names[Math.floor(Math.random() * names.length)];
        activePersonalityName = chosen;
        activePersonality = personalities[chosen];
        return chosen;
    }

    function getActivePersonalityName() {
        return activePersonalityName;
    }

    window.AI = {
        registerPersonality,
        choosePersonality,
        getActivePersonalityName,
        getLegalMoves,
        decideMove,
        estimateDamage,
        estimateHealing,
        estimateIncomingThreat,
        evaluateHand,
        scoreEvaluation,
        resolveBuffClash,
        simulateCombinedTurn
    };
})();