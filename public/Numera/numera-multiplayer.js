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
//        - Quick Play            -> placeholder toast (matchmaking: next phase)
//        - Ranked                -> fetches the player's elo_rating from Supabase
//                                   (under RLS) and opens the rating modal:
//                                   rating + tier badge + SEARCH FOR MATCH
//                                   (placeholder toast until matchmaking ships)
//
// No game state, no cards, no animation in this file.
//
// Relies on numera.js (loaded first) for:
//   connectSocket(), showToast(), showAISelectScreen()
// and on a logged-in Supabase client being exposed as window.supabaseClient
// (see getSupabaseClient below) for the Ranked rating lookup.
//
// Sends:     join-session            (Game Session mode only)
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

    function toast(text) {
        if (typeof showToast === "function") showToast(text);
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
        if (typeof showAISelectScreen === "function") {
            showAISelectScreen();
            return;
        }

        const modeScreenEl = document.getElementById("numera-mode-screen");
        if (modeScreenEl) modeScreenEl.classList.add("hidden");
        showScreen("numera-ai-select-screen");
    }

    // Placeholder: Socket.IO matchmaking is built in the next phase.
    function onQuickPlayClick() {
        toast("Searching for opponent...");
    }

    // ── Ranked: rating lookup + modal ───────────────────────

    // Tier ranges, highest first. A rating belongs to the first tier whose
    // minimum it reaches.
    const TIERS = [
        { name: "Diamond",  min: 1700, color: "#67e8f9" },
        { name: "Platinum", min: 1500, color: "#5eead4" },
        { name: "Gold",     min: 1300, color: "#facc15" },
        { name: "Silver",   min: 1100, color: "#d4d4d8" },
        { name: "Bronze",   min: 0,    color: "#d97706" }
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

    function openRankedModal(rating) {
        if (rankedModal) closeRankedModal();

        const tier = getTier(rating);

        const root = makeEl("div", {
            position: "fixed",
            inset: "0",
            zIndex: "9000",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "24px",
            background: "rgba(0, 0, 0, 0.78)"
        });
        root.id = "numera-ranked-modal";
        root.setAttribute("role", "dialog");
        root.setAttribute("aria-modal", "true");
        root.setAttribute("aria-labelledby", "numera-ranked-title");

        const card = makeEl("div", {
            width: "100%",
            maxWidth: "380px",
            padding: "32px 28px",
            borderRadius: "16px",
            background: "#18181b",
            border: "1px solid #27272a",
            color: "#fafafa",
            textAlign: "center",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: "14px"
        });

        const label = makeEl("h2", {
            margin: "0",
            fontSize: "0.85rem",
            letterSpacing: "0.2em",
            fontWeight: "600",
            color: COLOR_NEUTRAL
        }, "YOUR RATING");
        label.id = "numera-ranked-title";

        const value = makeEl("div", {
            fontFamily: "'Orbitron', 'Inter', sans-serif",
            fontSize: "3.25rem",
            fontWeight: "900",
            lineHeight: "1.1"
        }, String(rating));

        const badge = makeEl("span", {
            padding: "6px 18px",
            borderRadius: "999px",
            border: `1px solid ${tier.color}`,
            color: tier.color,
            fontWeight: "700",
            letterSpacing: "0.12em",
            fontSize: "0.85rem",
            textTransform: "uppercase"
        }, tier.name);
        badge.setAttribute("data-tier", tier.name.toLowerCase());

        const actions = makeEl("div", {
            display: "flex",
            flexDirection: "column",
            gap: "10px",
            width: "100%",
            marginTop: "10px"
        });

        const searchButton = makeActionButton("SEARCH FOR MATCH", onRankedSearchClick, true);
        const closeButton = makeActionButton("BACK", closeRankedModal, false);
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

    // Placeholder: ranked matchmaking is built in the next phase.
    function onRankedSearchClick() {
        toast("Searching for ranked opponent...");
    }

    async function onRankedClick() {
        if (rankedBusy) return;
        rankedBusy = true;

        try {
            const result = await fetchOwnRating();

            if (result.needsLogin) {
                toast("Please log in to play Ranked.");
                return;
            }

            openRankedModal(result.rating);
        } catch (err) {
            console.error("[ranked] couldn't load rating:", err);
            toast("Couldn't load your rating. Please try again.");
        } finally {
            rankedBusy = false;
        }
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

    if (aiButton)     aiButton.addEventListener("click", onAiClick);
    if (quickButton)  quickButton.addEventListener("click", onQuickPlayClick);
    if (rankedButton) rankedButton.addEventListener("click", onRankedClick);

    // -- Entry point ---------------------
    // ?session=<id> -> Game Session mode (hides the menu, connects directly).
    // Otherwise nothing changes and the three-card menu is used as normal.
    initSessionMode();
})();