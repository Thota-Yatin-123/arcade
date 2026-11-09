// =====================================
// NUMERA — PERSONALITY: TACTICIAN
// =====================================
//
// Combo-first. In square turns, orders by comboScore — the total
// marginal value of the best follow-up play. Uses new symmetric
// clash fields so × and ÷ are evaluated identically.

(function () {
    "use strict";

    if (!window.AI || typeof window.AI.registerPersonality !== "function") {
        console.warn(
            "Tactician: AI engine not loaded — skipping registration."
        );
        return;
    }

    function hpRatio(state) {
        const max = state.maxHealth || 100;
        return state.aiHealth / max;
    }

    function choose(state, moves) {
        const lethal = moves.find(m => m.evaluation && m.evaluation.lethal);
        if (lethal) return lethal;

        if (state.playerAttackBoostRounds > 0) {
            const deriv = moves.find(
                m => m.kind === "function" && m.card && m.card.symbol === "d/dx"
            );
            if (deriv) return deriv;
        }

        const clear = moves.find(m => m.evaluation && m.evaluation.debuffCleared);
        if (clear) return clear;

        if (state.aiInSquareTurn && state.aiMovesRemaining === 2) {
            const ranked = moves
                .filter(m => m.kind !== "pass" && m.kind !== "discard")
                .sort(
                    (a, b) =>
                        window.AI.scoreEvaluation(b.evaluation) -
                        window.AI.scoreEvaluation(a.evaluation)
                );
            if (ranked.length > 0) return ranked[0];
        }

        const hasDamage = moves.some(
            m => m.evaluation && m.evaluation.damage > 0
        );
        if (hasDamage && !state.aiModuloActive) {
            const lifesteal = moves.find(
                m => m.kind === "function" && m.card && m.card.symbol === "%"
            );
            if (lifesteal) return lifesteal;
        }

        if (state.aiAttackBoostRounds === 0) {
            const buffs = moves
                .filter(m => m.evaluation && m.evaluation.attackBuffApplied)
                .sort(
                    (a, b) =>
                        (b.evaluation.attackBuffNetRounds +
                            b.evaluation.aiDebuffCancelled) -
                        (a.evaluation.attackBuffNetRounds +
                            a.evaluation.aiDebuffCancelled)
                );
            if (buffs.length > 0) return buffs[0];
        }

        const damaging = moves
            .filter(m => m.evaluation && m.evaluation.damage > 0)
            .sort((a, b) => b.evaluation.damage - a.evaluation.damage);
        if (damaging.length > 0) return damaging[0];

        if (hpRatio(state) > 0.55) {
            const square = moves.find(
                m => m.kind === "function" && m.card && m.card.symbol === "x²"
            );
            if (square) return square;
        }

        const reductions = moves
            .filter(m => m.evaluation && m.evaluation.defenceBuffApplied)
            .sort(
                (a, b) =>
                    (b.evaluation.defenceBuffNetRounds +
                        b.evaluation.playerBuffCancelled) -
                    (a.evaluation.defenceBuffNetRounds +
                        a.evaluation.playerBuffCancelled)
            );
        if (reductions.length > 0) return reductions[0];

        if (hpRatio(state) < 0.5) {
            const heals = moves
                .filter(m => m.evaluation && m.evaluation.healingValue > 0)
                .sort(
                    (a, b) =>
                        b.evaluation.healingValue - a.evaluation.healingValue
                );
            if (heals.length > 0) return heals[0];
        }

        const discard = moves.find(m => m.kind === "discard");
        if (
            discard &&
            (state.aiDiscardsUsedThisTurn || 0) === 0 &&
            window.AI.evaluateHand(state).quality < 0.25
        ) {
            return discard;
        }

        const anyOperator = moves.find(m => m.kind === "operator");
        if (anyOperator) return anyOperator;

        const anyFunction = moves.find(m => m.kind === "function");
        if (anyFunction) return anyFunction;

        return moves.find(m => m.kind === "pass") || { kind: "pass" };
    }

    window.AI.registerPersonality("tactician", {
        name: "Tactician",
        choose
    });
})();