// =====================================
// NUMERA — PERSONALITY: AGGRESSOR
// =====================================
//
// Damage-first. In square turns, compares the combined score of
// the best follow-up chain rather than raw standalone damage.

(function () {
    "use strict";

    if (!window.AI || typeof window.AI.registerPersonality !== "function") {
        console.warn(
            "Aggressor: AI engine not loaded — skipping registration."
        );
        return;
    }

    function choose(state, moves) {
        const lethal = moves.find(m => m.evaluation && m.evaluation.lethal);
        if (lethal) return lethal;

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

        const damaging = moves
            .filter(m => m.evaluation && m.evaluation.damage > 0)
            .sort(
                (a, b) =>
                    window.AI.scoreEvaluation(b.evaluation) -
                    window.AI.scoreEvaluation(a.evaluation)
            );
        if (damaging.length > 0) return damaging[0];

        const buffs = moves
            .filter(m => m.evaluation && m.evaluation.attackBuffApplied)
            .sort(
                (a, b) =>
                    b.evaluation.attackBuffNetRounds -
                    a.evaluation.attackBuffNetRounds
            );
        if (buffs.length > 0) return buffs[0];

        const discard = moves.find(m => m.kind === "discard");
        if (
            discard &&
            (state.aiDiscardsUsedThisTurn || 0) === 0 &&
            window.AI.evaluateHand(state).quality < 0.3
        ) {
            return discard;
        }

        const anyOperator = moves.find(m => m.kind === "operator");
        if (anyOperator) return anyOperator;

        const anyFunction = moves.find(m => m.kind === "function");
        if (anyFunction) return anyFunction;

        return moves.find(m => m.kind === "pass") || { kind: "pass" };
    }

    window.AI.registerPersonality("aggressor", {
        name: "Aggressor",
        choose
    });
})();