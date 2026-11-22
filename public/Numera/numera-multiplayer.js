// =====================================
// NUMERA — PLAY MODE MENU (Singleplayer / Quick Play / Ranked) + GAME SESSIONS
// =====================================
//
// Ways into a match:
//
//   1. Arcade Hub "Game Session":  numera.html?session=<SESSION_ID>
//      The mode menu is hidden, the shared socket connects (numera.js attaches
//      the Supabase JWT, which server.js verifies) and we send "join-session".
//      The server checks the Supabase roster, seats us and starts the match
//      once both players are there. A full-screen status overlay covers the
//      page until the first "game-update" arrives. This always takes priority.
//
//   2. Standalone: numera.html with no ?session=
//      The first screen (#numera-mode-screen) shows the three play-mode cards:
//        - VS AI                 -> opens the existing AI select screen
//        - Quick Play            -> joins the Quick Play queue (queue:join)
//        - Ranked                -> fetches the player's elo_rating from Supabase
//                                   (under RLS) and opens the rating modal:
//                                   rating + tier badge + SEARCH FOR MATCH,
//                                   which joins the Ranked queue. Ranked is
//                                   random matchmaking only (friends use the
//                                   Hub Rooms page, which is unrated).
//
//   Matchmaking (Quick Play + Ranked):
//        queue:joined   -> the full-screen #numera-queue-overlay opens
//                          (mode label, mm:ss timer, CANCEL SEARCH; Escape
//                          also cancels)
//        match:found    -> the same overlay swaps to a MATCH FOUND panel
//                          (.is-matched) for 1.2 s, then closes while the
//                          normal room-joined / game-update flow deals the
//                          board behind it
//        While a search runs the mode buttons do nothing but show a toast;
//        the only way out is CANCEL SEARCH or Escape.
//
// No game state, no cards, no animation in this file.
//
// Relies on numera.js (loaded first) for:
//   connectSocket(), showToast(text, isSuccess), showAISelectScreen(),
//   setQueueActive(), setQueuedMatchKind()
// and on a logged-in Supabase client being exposed as window.supabaseClient
// (see getSupabaseClient below) for the Ranked rating lookup.
//
// Sends:     queue:join, queue:leave (Quick Play / Ranked)
//            join-session            (Game Session mode only)
// Listens:   queue:joined, queue:requeued, queue:left, queue:error,
//            match:found             (Quick Play / Ranked)
// Listens:   room-joined, peer-joined, error-message, session-waiting,
//            session-denied, game-update ...  (Game Session mode only)
// Exposes:   window.resetLobbyUI()   - numera.js calls this when the player
//                                      returns to the menu. Kept as a harmless
//                                      reset hook.
// =====================================

(function () {
    "use strict";

    // -- Elements ------------------------

    const aiButton        = document.getElementById("mode-ai-button");
    const quickButton     = document.getElementById("mode-quick-button");
    const rankedButton    = document.getElementById("mode-ranked-button");

    // -- Constants -----------------------

    const COLOR_NEUTRAL = "#a1a1aa";
    const COLOR_OK      = "#60a5fa";
    const COLOR_ERROR   = "#f87171";

    // -- Small helpers -------------------

    function toast(text, isSuccess) {
        if (typeof showToast === "function") showToast(text, isSuccess !== false);
    }

    function showScreen(id) {
        const el = document.getElementById(id);
        if (el) el.classList.remove("hidden");
        return el;
    }

    // -- Mode handlers -------------------

    // VS AI: open the existing AI opponent selector. numera.js owns that flow
    // (showAISelectScreen hides every screen, shows the selector and syncs the
    // difficulty buttons). If it is ever unavailable, swap the screens directly.
    function onAiClick() {
        if (queueBusy()) {
            refuseWhileSearching();
            return;
        }

        if (typeof showAISelectScreen === "function") {
            showAISelectScreen();
            return;
        }

        const modeScreenEl = document.getElementById("numera-mode-screen");
        if (modeScreenEl) modeScreenEl.classList.add("hidden");
        showScreen("numera-ai-select-screen");
    }

    // Quick Play: random opponent, no rating. Guests may play it, so there
    // is no login check here (the server decides who may queue).
    function onQuickPlayClick() {
        if (queueBusy()) {
            refuseWhileSearching();
            return;
        }

        startQueue("quick");
    }

    // ── Ranked: rating lookup + modal ───────────────────────

    // Tier ranges, highest first. A rating belongs to the first tier whose
    // minimum it reaches. Colours live in numera.css (.ranked-modal-tier[data-tier]).
    const TIERS = [
        { name: "Diamond",  min: 1700 },
        { name: "Platinum", min: 1500 },
        { name: "Gold",     min: 1300 },
        { name: "Silver",   min: 1100 },
        { name: "Bronze",   min: 0 }
    ];

    function getTier(rating) {
        for (const tier of TIERS) {
            if (rating >= tier.min) return tier;
        }
        return TIERS[TIERS.length - 1];
    }

    // The logged-in Supabase client. numera.js was not available when this
    // was written, so this is the ONE place to change if your page exposes
    // the client under another name. It must be a client whose session holds
    // the player's JWT, so that every query below runs under RLS.
    function getSupabaseClient() {
        const client = window.supabaseClient;
        return client && typeof client.from === "function" && client.auth ? client : null;
    }

    // Reads ONLY the signed-in player's own rating. Row-level security does
    // the enforcement; the .eq("id", ...) just states the intent.
    // Returns { rating } or { needsLogin: true }; throws on any other failure.
    async function fetchOwnRating() {
        const client = getSupabaseClient();
        if (!client) throw new Error("Supabase client unavailable");

        const { data: sessionData, error: sessionError } = await client.auth.getSession();
        if (sessionError) throw sessionError;

        const user = sessionData && sessionData.session ? sessionData.session.user : null;
        if (!user || user.is_anonymous) return { needsLogin: true };

        const { data, error } = await client
            .from("profiles")
            .select("elo_rating")
            .eq("id", user.id)
            .maybeSingle();

        if (error) throw error;
        if (!data || !Number.isFinite(data.elo_rating)) throw new Error("No rating found");

        return { rating: data.elo_rating };
    }

    let rankedModal = null;          // the open modal's root element (null = closed)
    let rankedBusy = false;          // a rating lookup is in flight
    let rankedKeyHandler = null;

    function closeRankedModal() {
        if (rankedKeyHandler) document.removeEventListener("keydown", rankedKeyHandler);
        rankedKeyHandler = null;

        if (rankedModal) rankedModal.remove();
        rankedModal = null;

        if (rankedButton && typeof rankedButton.focus === "function") rankedButton.focus();
    }

    // Builds an element with a class. Text is only ever set with textContent.
    function classEl(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    }

    function makeRankedButton(label, onClick, primary) {
        const b = classEl("button", primary ? "ranked-modal-btn is-primary" : "ranked-modal-btn", label);
        b.type = "button";
        b.addEventListener("click", onClick);
        return b;
    }

    function openRankedModal(rating) {
        if (rankedModal) closeRankedModal();

        const tier = getTier(rating);

        const root = classEl("div", "ranked-modal-backdrop");
        root.id = "numera-ranked-modal";
        root.setAttribute("role", "dialog");
        root.setAttribute("aria-modal", "true");
        root.setAttribute("aria-labelledby", "numera-ranked-title");

        const card = classEl("div", "ranked-modal-card");

        const label = classEl("h2", "ranked-modal-label", "YOUR RATING");
        label.id = "numera-ranked-title";

        const value = classEl("div", "ranked-modal-rating", String(rating));

        const badge = classEl("span", "ranked-modal-tier", tier.name);
        badge.setAttribute("data-tier", tier.name.toLowerCase());

        // Ranked is random matchmaking only: no friend invites here.
        const actions = classEl("div", "ranked-modal-actions");
        const searchButton = makeRankedButton("SEARCH FOR MATCH", onRankedSearchClick, true);
        const closeButton = makeRankedButton("BACK", closeRankedModal, false);
        actions.append(searchButton, closeButton);

        card.append(label, value, badge, actions);
        root.appendChild(card);

        // Click on the dark backdrop (not the card) closes the modal.
        root.addEventListener("click", (event) => {
            if (event.target === root) closeRankedModal();
        });

        rankedKeyHandler = (event) => {
            if (event.key === "Escape") closeRankedModal();
        };
        document.addEventListener("keydown", rankedKeyHandler);

        document.body.appendChild(root);
        rankedModal = root;
        searchButton.focus();
    }

    // SEARCH FOR MATCH: close the rating modal and join the Ranked queue.
    // The server checks the login (queue:error "auth_required").
    function onRankedSearchClick() {
        if (queueBusy()) {
            refuseWhileSearching();
            return;
        }

        closeRankedModal();
        startQueue("ranked");
    }

    async function onRankedClick() {
        if (queueBusy()) {
            refuseWhileSearching();
            return;
        }

        if (rankedBusy) return;
        rankedBusy = true;

        try {
            const result = await fetchOwnRating();

            if (result.needsLogin) {
                toast("Please log in to play Ranked.", false);
                return;
            }

            openRankedModal(result.rating);
        } catch (err) {
            console.error("[ranked] couldn't load rating:", err);
            toast("Couldn't load your rating. Please try again.", false);
        } finally {
            rankedBusy = false;
        }
    }

    // ── Matchmaking: Quick Play + Ranked queue ──────────────

    const MATCH_PANEL_MS = 1200;          // how long MATCH FOUND stays up
    const QUEUE_JOIN_TIMEOUT_MS = 15000;  // queue:joined must arrive by then

    const QUEUE_MODE_LABELS = { quick: "QUICK PLAY", ranked: "RANKED" };

    const MSG_ALREADY_SEARCHING =
        "You are already searching for a match. Cancel your search first.";

    // queue:error reasons the server sends -> what the player reads.
    const QUEUE_ERROR_MESSAGES = {
        invalid_mode: "That game mode isn't available.",
        auth_required: "Please log in to play Ranked.",
        already_in_match: "You are already in a match.",
        rating_unavailable: "Couldn't load your rating. Please try again.",
        timeout: "No opponent found. Matchmaking timed out, please try again.",
        server_error: "Something went wrong on the server. Please try again."
    };

    // idle -> joining (queue:join sent) -> queued (queue:joined, overlay up)
    //      -> matched (match:found, MATCH FOUND panel) -> idle
    let queuePhase = "idle";
    let queueMode = null;            // "quick" | "ranked"
    let queueSocket = null;          // socket our queue listeners are attached to
    let queuePendingEmit = false;    // waiting for the socket to connect
    let queueStartedAt = 0;          // Date.now() minus the server's waitedMs
    let queueTick = null;
    let queueJoinTimer = null;
    let queueMatchTimer = null;
    let queueReturnFocus = null;

    // Verbose queue logging, off unless window.ARCADE_DEBUG_QUEUE is set.
    function qlog(...args) {
        if (window.ARCADE_DEBUG_QUEUE) console.log("[queue-client]", ...args);
    }

    function queueBusy() {
        return queuePhase === "joining" || queuePhase === "queued";
    }

    // A mode button fired while a search is running. It must never cancel
    // the search: just say so and do nothing else.
    function refuseWhileSearching() {
        toast(MSG_ALREADY_SEARCHING, false);
    }

    function queueOverlayEl() {
        return document.getElementById("numera-queue-overlay");
    }

    function queueOverlayIsOpen() {
        const root = queueOverlayEl();
        return Boolean(root) && !root.classList.contains("hidden");
    }

    // ── Timer (mm:ss, ticks once a second from the server's waitedMs) ──

    function formatElapsed(ms) {
        const total = Math.max(0, Math.floor(ms / 1000));
        const minutes = Math.floor(total / 60);
        const seconds = total % 60;
        return String(minutes).padStart(2, "0") + ":" + String(seconds).padStart(2, "0");
    }

    function renderQueueTimer() {
        const timerEl = document.getElementById("queue-timer");
        if (timerEl) timerEl.textContent = formatElapsed(Date.now() - queueStartedAt);
    }

    function stopQueueTimer() {
        if (queueTick) clearInterval(queueTick);
        queueTick = null;
    }

    function startQueueTimer(waitedMs) {
        stopQueueTimer();

        const offset = Number.isFinite(Number(waitedMs)) ? Math.max(0, Number(waitedMs)) : 0;
        queueStartedAt = Date.now() - offset;

        renderQueueTimer();
        queueTick = setInterval(renderQueueTimer, 1000);
    }

    // ── Overlay ──

    // Shows the searching panel. Returns false when the element is missing.
    function openQueueOverlay(mode, waitedMs) {
        const root = queueOverlayEl();
        if (!root) {
            console.warn("[numera] #numera-queue-overlay is missing from the page.");
            return false;
        }

        if (!queueOverlayIsOpen() && document.activeElement && document.activeElement !== document.body) {
            queueReturnFocus = document.activeElement;
        }

        const modeLabel = document.getElementById("queue-mode-label");
        const status = document.getElementById("queue-status");
        const cancel = document.getElementById("queue-cancel-button");

        root.classList.remove("is-matched");
        root.classList.toggle("is-ranked", mode === "ranked");
        root.classList.remove("hidden");

        if (modeLabel) modeLabel.textContent = QUEUE_MODE_LABELS[mode] || "QUICK PLAY";
        if (status) status.textContent = "Matching you with the next available player...";

        startQueueTimer(waitedMs);

        if (cancel) cancel.focus();
        return true;
    }

    function closeQueueOverlay() {
        stopQueueTimer();

        if (queueMatchTimer) clearTimeout(queueMatchTimer);
        queueMatchTimer = null;

        const root = queueOverlayEl();
        if (root) {
            root.classList.add("hidden");
            root.classList.remove("is-matched");
        }

        if (queueReturnFocus && typeof queueReturnFocus.focus === "function" && document.contains(queueReturnFocus)) {
            queueReturnFocus.focus();
        }
        queueReturnFocus = null;
    }

    // Back to a clean idle state. Does not talk to the server.
    function resetQueueState() {
        if (queueJoinTimer) clearTimeout(queueJoinTimer);
        queueJoinTimer = null;

        queuePhase = "idle";
        queueMode = null;
        queuePendingEmit = false;

        if (typeof setQueueActive === "function") setQueueActive(false);
        closeQueueOverlay();
    }

    // The swap: same overlay element, ".is-matched" shows the MATCH FOUND
    // panel. The board deals behind it; nothing is buffered.
    function showMatchPanel(kind, opponentElo) {
        const root = queueOverlayEl();
        if (!root) {
            toast("Match found!", true);
            return;
        }

        stopQueueTimer();

        const oppName = root.querySelector(".queue-match-opponent-name");
        const oppRating = root.querySelector(".queue-match-opponent-rating");

        if (oppName) oppName.textContent = "OPPONENT READY";

        if (oppRating) {
            const elo = Number(opponentElo);
            const hasRating = kind === "ranked" && opponentElo !== null &&
                opponentElo !== undefined && Number.isFinite(elo);
            oppRating.textContent = hasRating ? "RATING " + Math.round(elo) : "";
            oppRating.classList.toggle("hidden", !hasRating);
        }

        root.classList.toggle("is-ranked", kind === "ranked");
        root.classList.add("is-matched");
        root.classList.remove("hidden");

        if (queueMatchTimer) clearTimeout(queueMatchTimer);
        queueMatchTimer = setTimeout(() => {
            queueMatchTimer = null;
            queuePhase = "idle";
            queueMode = null;
            closeQueueOverlay();
        }, MATCH_PANEL_MS);
    }

    // ── Cancel ──

    function cancelQueue() {
        if (queuePhase !== "queued") return;

        const s = queueSocket;
        qlog("cancel requested", queueMode);

        resetQueueState();

        if (s && s.connected) s.emit("queue:leave");
        toast("Search cancelled.", true);
    }

    // ── Join ──

    function emitQueueJoin(s) {
        qlog("emit queue:join", queueMode);
        s.emit("queue:join", { mode: queueMode });
    }

    function startQueue(mode) {
        if (queuePhase !== "idle") {
            if (queueBusy()) refuseWhileSearching();
            return;
        }

        const s = typeof connectSocket === "function" ? connectSocket() : null;
        if (!s) {
            toast("Cannot reach the game server.", false);
            return;
        }

        bindQueueEvents(s);

        queuePhase = "joining";
        queueMode = mode;
        if (typeof setQueueActive === "function") setQueueActive(true);

        // If the server never answers, give up and make sure it forgets us.
        queueJoinTimer = setTimeout(() => {
            queueJoinTimer = null;
            if (queuePhase !== "joining") return;

            qlog("join timed out", mode);
            if (s.connected) s.emit("queue:leave");
            resetQueueState();
            toast("Couldn't reach matchmaking. Please try again.", false);
        }, QUEUE_JOIN_TIMEOUT_MS);

        if (s.connected) {
            emitQueueJoin(s);
        } else {
            queuePendingEmit = true;   // sent from the socket's "connect" event
        }
    }

    // ── Socket wiring ──

    function bindQueueEvents(s) {
        if (queueSocket === s) return;
        queueSocket = s;

        s.on("connect", () => {
            if (queuePhase === "joining" && queuePendingEmit) {
                queuePendingEmit = false;
                emitQueueJoin(s);
            }
        });

        s.on("queue:joined", (payload) => {
            qlog("queue:joined", payload);

            // Nobody is waiting for this (cancelled or timed out): make the
            // server forget us so we are never paired behind the UI's back.
            if (queuePhase !== "joining" && queuePhase !== "queued") {
                if (queuePhase === "idle") s.emit("queue:leave");
                return;
            }

            if (queueJoinTimer) clearTimeout(queueJoinTimer);
            queueJoinTimer = null;
            queuePhase = "queued";
            if (typeof setQueueActive === "function") setQueueActive(true);

            const waited = payload && typeof payload === "object" ? payload.waitedMs : 0;
            if (!openQueueOverlay(queueMode, waited)) {
                toast("Searching for a match...", true);
            }
        });

        // A match fell apart during setup; we are back in the queue and the
        // server kept our wait time.
        s.on("queue:requeued", (payload) => {
            qlog("queue:requeued", payload);

            if (queuePhase === "idle") {
                s.emit("queue:leave");
                return;
            }
            if (queuePhase === "matched") return;

            const mode = payload && QUEUE_MODE_LABELS[payload.mode] ? payload.mode : queueMode;

            if (queueJoinTimer) clearTimeout(queueJoinTimer);
            queueJoinTimer = null;
            queuePhase = "queued";
            queueMode = mode;
            if (typeof setQueueActive === "function") setQueueActive(true);

            openQueueOverlay(mode, payload ? payload.waitedMs : 0);
            toast("Your match fell through. Searching again...", false);
        });

        s.on("queue:left", () => {
            qlog("queue:left");

            // Our own cancel already reset the state, and a stale reply to an
            // earlier cancel can arrive while a new join is in flight.
            // Only a "queued" client that did not ask for it is told.
            if (queuePhase !== "queued") return;

            resetQueueState();
            toast("Your search ended.", false);
        });

        s.on("queue:error", (reason) => {
            qlog("queue:error", reason);

            const key = typeof reason === "string" ? reason : "server_error";

            // Never tears the search down: the server is only refusing a
            // second request while we are already queued.
            if (key === "already_queued") {
                toast(MSG_ALREADY_SEARCHING, false);
                return;
            }

            // Stale or irrelevant (cancelled, or the match is already on).
            if (!queueBusy()) return;

            resetQueueState();
            toast(QUEUE_ERROR_MESSAGES[key] || QUEUE_ERROR_MESSAGES.server_error, false);
        });

        s.on("match:found", (payload) => {
            qlog("match:found", payload);

            if (queuePhase === "matched") return;

            // Also covers a cancel that lost the race against the pairing:
            // the room already exists, so the match goes ahead.
            if (queueJoinTimer) clearTimeout(queueJoinTimer);
            queueJoinTimer = null;
            queuePendingEmit = false;
            queuePhase = "matched";

            // The room is live: leaveServerRoom() works normally again.
            if (typeof setQueueActive === "function") setQueueActive(false);

            const info = payload && typeof payload === "object" ? payload : {};
            const kind = info.mode === "ranked" ? "ranked" : "quick";

            if (typeof setQueuedMatchKind === "function") setQueuedMatchKind(kind);

            showMatchPanel(kind, info.opponentElo);
        });

        s.on("connect_error", (err) => {
            qlog("connect_error", err && err.message);
            if (!queueBusy()) return;

            resetQueueState();
            toast(connectErrorMessage(err), false);
        });

        s.on("disconnect", (reason) => {
            qlog("disconnect", reason);
            if (reason === "io client disconnect") return;
            if (!queueBusy()) return;

            resetQueueState();
            toast("Connection lost. Search cancelled.", false);
        });
    }

    // ── Overlay controls (wired once) ──

    function initQueueOverlayControls() {
        const cancel = document.getElementById("queue-cancel-button");
        if (cancel && !cancel.dataset.queueBound) {
            cancel.dataset.queueBound = "1";
            cancel.addEventListener("click", cancelQueue);
        }

        document.addEventListener("keydown", (event) => {
            if (!queueOverlayIsOpen()) return;

            if (event.key === "Escape") {
                event.preventDefault();
                if (queuePhase === "queued") cancelQueue();
                return;
            }

            // The overlay's only control is CANCEL: keep focus on it.
            if (event.key === "Tab") {
                event.preventDefault();
                const button = document.getElementById("queue-cancel-button");
                if (button && queuePhase === "queued") button.focus();
            }
        });
    }

    // While a search runs (or the MATCH FOUND panel is up) the mode buttons
    // do nothing. Capture phase, so it runs before any other click handler.
    function guardModeButton(event) {
        if (!queueBusy() && queuePhase !== "matched") return;

        event.preventDefault();
        event.stopImmediatePropagation();

        if (queueBusy()) refuseWhileSearching();
    }

    // -- Reset (called by numera.js) -----

    // The menu has no transient state any more; this stays so numera.js can
    // keep calling it when the screen opens or the player returns to the menu.
    function resetLobbyUI() {
        if (rankedModal) closeRankedModal();

        for (const btn of [aiButton, quickButton, rankedButton]) {
            if (btn && typeof btn.blur === "function") btn.blur();
        }
    }

    window.resetLobbyUI = resetLobbyUI;

    // ── Game Session mode (?session=<id>) ───────────────────

    // Same shape the server accepts. The server still checks the roster; this
    // only avoids sending obvious junk.
    const SESSION_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

    const JOIN_ACK_TIMEOUT_MS = 15000;   // server must answer join-session by then

    const HUB_URL = "/";

    let sessionOverlay = null;           // the status overlay (null once the match has begun)
    let sessionEnded = false;            // a final answer (denied / failed) was shown
    let sessionSocket = null;            // socket our session listeners are attached to
    let joinAckTimer = null;
    let overlayRefs = null;

    function readSessionParam() {
        let raw = null;

        try {
            raw = new URLSearchParams(window.location.search).get("session");
        } catch {
            return { present: false, id: null };
        }

        if (raw === null) return { present: false, id: null };

        const id = raw.trim();
        return { present: true, id: SESSION_ID_PATTERN.test(id) ? id : null };
    }

    function hideLobbyUI() {
        // The play-mode menu makes no sense for a hub session. It is only hidden,
        // never removed, so numera.js navigation keeps working if the player
        // leaves the match and returns to the menu.
        for (const id of ["numera-mode-screen", "numera-ai-select-screen", "numera-ai-screen"]) {
            const el = document.getElementById(id);
            if (el) el.classList.add("hidden");
        }
    }

    // ── Overlay (text is only ever set with textContent) ──

    function makeEl(tag, styles, text) {
        const el = document.createElement(tag);
        if (styles) Object.assign(el.style, styles);
        if (text !== undefined) el.textContent = text;
        return el;
    }

    function makeActionButton(label, onClick, primary) {
        const b = makeEl("button", {
            padding: "10px 18px",
            borderRadius: "10px",
            border: primary ? "0" : "1px solid #3f3f46",
            background: primary ? "#2563eb" : "transparent",
            color: "#fafafa",
            font: "inherit",
            fontWeight: "600",
            cursor: "pointer"
        }, label);
        b.type = "button";
        b.addEventListener("click", onClick);
        return b;
    }

    function buildOverlay() {
        if (!document.getElementById("numera-session-style")) {
            const style = document.createElement("style");
            style.id = "numera-session-style";
            style.textContent = "@keyframes numera-session-spin{to{transform:rotate(360deg)}}";
            document.head.appendChild(style);
        }

        const root = makeEl("div", {
            position: "fixed",
            inset: "0",
            zIndex: "10000",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "24px",
            background: "#09090b",
            color: "#fafafa"
        });
        root.id = "numera-session-overlay";
        root.setAttribute("role", "status");
        root.setAttribute("aria-live", "polite");

        const card = makeEl("div", {
            maxWidth: "420px",
            width: "100%",
            textAlign: "center",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: "14px"
        });

        const spinner = makeEl("div", {
            width: "36px",
            height: "36px",
            borderRadius: "50%",
            border: "3px solid #27272a",
            borderTopColor: COLOR_OK,
            animation: "numera-session-spin 0.9s linear infinite"
        });

        const title = makeEl("h2", { margin: "0", fontSize: "1.25rem" }, "NUMERA");
        const message = makeEl("p", { margin: "0", color: COLOR_NEUTRAL, lineHeight: "1.5" });
        const actions = makeEl("div", {
            display: "none",
            flexWrap: "wrap",
            gap: "10px",
            justifyContent: "center",
            marginTop: "6px"
        });

        card.append(spinner, title, message, actions);
        root.appendChild(card);
        document.body.appendChild(root);

        overlayRefs = { spinner, title, message, actions };
        return root;
    }

    function showSessionStatus(text) {
        if (!sessionOverlay || sessionEnded) return;
        overlayRefs.message.textContent = text;
    }

    // A final state: stop the spinner and offer a way out.
    function showSessionFatal(title, text, allowRetry) {
        sessionEnded = true;
        clearJoinAckTimer();

        if (!sessionOverlay) sessionOverlay = buildOverlay();

        const { spinner, title: titleEl, message, actions } = overlayRefs;

        spinner.style.display = "none";
        titleEl.textContent = title;
        message.textContent = text;
        message.style.color = COLOR_ERROR;

        actions.textContent = "";
        if (allowRetry) {
            actions.appendChild(makeActionButton("Try again", () => window.location.reload(), true));
        }
        actions.appendChild(makeActionButton("Back to Arcade", () => { window.location.href = HUB_URL; }, !allowRetry));
        actions.appendChild(makeActionButton("Play Numera", () => {
            // The same page without the session: the normal menu.
            window.location.href = window.location.pathname;
        }, false));
        actions.style.display = "flex";
    }

    function removeSessionOverlay() {
        clearJoinAckTimer();
        if (sessionOverlay) sessionOverlay.remove();
        sessionOverlay = null;
        overlayRefs = null;
    }

    function clearJoinAckTimer() {
        if (joinAckTimer) clearTimeout(joinAckTimer);
        joinAckTimer = null;
    }

    // ── Socket wiring ──

    function sessionDeniedTitle(reason) {
        switch (reason) {
            case "login-required":  return "Please log in";
            case "not-on-roster":   return "Not your game";
            case "session-finished": return "Game finished";
            case "not-found":
            case "invalid-session": return "Game not found";
            default:                return "Couldn't join the game";
        }
    }

    function connectErrorMessage(err) {
        const raw = err && typeof err.message === "string" ? err.message : "";

        if (raw === "Token expired.")      return "Your login has expired. Please log in again.";
        if (raw === "Invalid token.")      return "We couldn't verify your login. Please log in again.";
        if (raw === "Account suspended.")  return "This account is suspended.";
        if (raw === "Too many connections.") return "Too many connections from your network. Please try again shortly.";

        return raw || "Couldn't connect to the game server.";
    }

    function sendJoinSession(s, sessionId) {
        if (sessionEnded) return;

        s.emit("join-session", sessionId);

        // The server always answers (room-joined or session-denied). Silence
        // means something is wrong on the way there.
        clearJoinAckTimer();
        joinAckTimer = setTimeout(() => {
            showSessionFatal(
                "No response",
                "The game server didn't answer. Please try again.",
                true
            );
        }, JOIN_ACK_TIMEOUT_MS);
    }

    function bindSessionEvents(s, sessionId) {
        if (sessionSocket === s) return;
        sessionSocket = s;

        // connect fires again after a dropped connection: join again so the
        // server hands our seat back. The server treats this as a reconnect.
        s.on("connect", () => sendJoinSession(s, sessionId));

        s.on("room-joined", (info) => {
            if (!sessionOverlay) return;
            clearJoinAckTimer();

            if (info && info.resumed && info.hasGame) showSessionStatus("Restoring your match...");
            else showSessionStatus("Connected. Waiting for your opponent...");
        });

        s.on("session-waiting", () => {
            showSessionStatus("Waiting for your opponent to connect...");
        });

        s.on("peer-joined", () => {
            showSessionStatus("Opponent connected. Starting the match...");
        });

        // The first game-update means the match is on. numera.js switches to
        // the battle screen on the same event; we just get out of the way.
        s.on("game-update", () => {
            if (sessionOverlay && !sessionEnded) removeSessionOverlay();
        });

        s.on("session-denied", (info) => {
            const reason = info && typeof info.reason === "string" ? info.reason : "";
            const message = info && typeof info.message === "string" && info.message
                ? info.message
                : "You can't join this game session.";

            showSessionFatal(
                sessionDeniedTitle(reason),
                message,
                reason === "unavailable" || reason === "busy"
            );
        });

        s.on("connect_error", (err) => {
            // s.active = Socket.IO is still retrying on its own (network trouble).
            // Not active = the server refused us (bad / expired token, ban, IP cap).
            if (s.active) {
                showSessionStatus("Connection problem. Retrying...");
                return;
            }
            showSessionFatal("Can't connect", connectErrorMessage(err), false);
        });

        s.on("disconnect", (reason) => {
            if (!sessionOverlay || sessionEnded) return;      // match running: numera.js handles it
            if (reason === "io server disconnect") return;    // a session-denied explains it
            showSessionStatus("Connection lost. Reconnecting...");
        });

        // Opponent left / room closed before the match began.
        s.on("opponent-quit", () => {
            if (!sessionOverlay) return;
            showSessionFatal("Game cancelled", "Your opponent left before the match started.", false);
        });

        s.on("reconnect-failed", () => {
            if (!sessionOverlay) return;
            showSessionFatal("Game ended", "This game session is no longer available.", false);
        });

        s.on("error-message", (text) => {
            if (!sessionOverlay) return;
            showSessionStatus(typeof text === "string" && text ? text : "Something went wrong.");
        });
    }

    function startSessionMode(sessionId) {
        hideLobbyUI();
        sessionOverlay = buildOverlay();
        overlayRefs.message.textContent = "Connecting to your game session...";

        // numera.js owns the socket and attaches the Supabase token to the handshake.
        const s = typeof connectSocket === "function" ? connectSocket() : null;

        if (!s) {
            showSessionFatal("Can't connect", "Couldn't reach the game server.", true);
            return;
        }

        bindSessionEvents(s, sessionId);

        // If the socket is already open, "connect" will not fire again.
        if (s.connected) sendJoinSession(s, sessionId);
    }

    function initSessionMode() {
        const param = readSessionParam();
        if (!param.present) return false;               // standalone: leave the menu alone

        if (!param.id) {
            hideLobbyUI();
            sessionOverlay = buildOverlay();
            showSessionFatal("Game not found", "This game link is not valid.", false);
            return true;
        }

        startSessionMode(param.id);
        return true;
    }

    // -- Wiring --------------------------

    // The guard is registered first so it sees every click before the handlers.
    for (const btn of [aiButton, quickButton, rankedButton, document.getElementById("mode-back-button")]) {
        if (btn) btn.addEventListener("click", guardModeButton, true);
    }

    initQueueOverlayControls();

    if (aiButton)     aiButton.addEventListener("click", onAiClick);
    if (quickButton)  quickButton.addEventListener("click", onQuickPlayClick);
    if (rankedButton) rankedButton.addEventListener("click", onRankedClick);

    // -- Entry point ---------------------
    // ?session=<id> -> Game Session mode (hides the menu, connects directly).
    // Otherwise nothing changes and the three-card menu is used as normal.
    initSessionMode();
})();