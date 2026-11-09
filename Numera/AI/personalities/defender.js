// =====================================
// NUMERA — PERSONALITY: DEFENDER
// =====================================
//
// Survival-first. Uses damagePrevented for Infinity valuation and
// consults the new hand-quality score before discarding.

(function () {
    "use strict";

    if (!window.AI || typeof window.AI.registerPersonality !== "function") {
        console.warn(
            "Defender: AI engine not loaded — skipping registration."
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

        const ratio = hpRatio(state);

        // Infinity — only if it prevents ≥ 10 damage
        if (ratio < 0.55) {
            const shields = moves
                .filter(m => m.evaluation && m.evaluation.infinityApplied)
                .sort(
                    (a, b) =>
                        b.evaluation.damagePrevented -
                        a.evaluation.damagePrevented
                );
            if (shields.length > 0 && shields[0].evaluation.damagePrevented >= 10) {
                return shields[0];
            }
        }

        if (ratio < 0.5) {
            const heals = moves
                .filter(m => m.evaluation && m.evaluation.healingValue > 0)
                .sort(
                    (a, b) =>
                        b.evaluation.healingValue - a.evaluation.healingValue
                );
            if (heals.length > 0) return heals[0];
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

        const damaging = moves
            .filter(m => m.evaluation && m.evaluation.damage > 0)
            .sort((a, b) => b.evaluation.damage - a.evaluation.damage);
        if (damaging.length > 0) return damaging[0];

        const clear = moves.find(m => m.evaluation && m.evaluation.debuffCleared);
        if (clear) return clear;

        const discard = moves.find(m => m.kind === "discard");
        if (
            discard &&
            (state.aiDiscardsUsedThisTurn || 0) === 0 &&
            window.AI.evaluateHand(state).quality < 0.2
        ) {
            return discard;
        }

        const anyOperator = moves.find(m => m.kind === "operator");
        if (anyOperator) return anyOperator;

        const anyFunction = moves.find(m => m.kind === "function");
        if (anyFunction) return anyFunction;

        return moves.find(m => m.kind === "pass") || { kind: "pass" };
    }

    window.AI.registerPersonality("defender", {
        name: "Defender",
        choose
    });
})();