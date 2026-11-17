// =====================================
// NUMERA — LOBBY UI (Host / Join / Start) + GAME SESSIONS
// =====================================
//
// Two ways into a multiplayer match:
//
//   1. Arcade Hub "Game Session":  numera.html?session=<SESSION_ID>
//      The old lobby is hidden, the shared socket connects (numera.js attaches
//      the Supabase JWT, which server.js verifies) and we send "join-session".
//      The server checks the Supabase roster, seats us and starts the match
//      once both players are there. A full-screen status overlay covers the
//      page until the first "game-update" arrives.
//
//   2. Standalone: numera.html with no ?session=
//      The original Host / Join room-code lobby, completely unchanged.
//
// No game state, no cards, no animation in this file.
//
// Relies on numera.js (loaded first) for:
//   socket, connectSocket(), showToast(), leaveServerRoom()
//
// Sends:     create-room, join-room, start-match, (leave-room via numera.js)
//            join-session            (Game Session mode only)
// Listens:   room-created, room-joined, peer-joined, error-message
//            session-waiting, session-denied, game-update   (Game Session mode)
// Exposes:   window.resetLobbyUI()   — numera.js calls this when the friends
//                                      screen opens / the player returns to menu
//
// When the host starts the match the server sends the first "game-update",
// and numera.js switches both players to the battle screen by itself.
// =====================================

(function () {
    "use strict";

    // ── Elements ────────────────────────

    const hostMatchButton    = document.getElementById("host-match-button");
    const joinMatchButton    = document.getElementById("join-match-button");
    const hostPanel          = document.getElementById("host-panel");
    const joinPanel          = document.getElementById("join-panel");
    const generatedCode      = document.getElementById("generated-room-code");
    const copyButton         = document.getElementById("copy-room-code-button");
    const copyNotification   = document.getElementById("copy-notification");
    const hostStatus         = document.getElementById("host-status");
    const joinForm           = document.getElementById("join-room-form");
    const roomInput          = document.getElementById("room-code-input");
    const joinButton         = document.getElementById("join-room-button");
    const roomFeedback       = document.getElementById("room-feedback");
    const friendsScreenEl    = document.getElementById("numera-friends-screen");

    // ── Constants ───────────────────────

    const CODE_PLACEHOLDER = "NUM-XXXXXX";
    const ROOM_CODE_PATTERN = /^NUM-[A-HJ-NP-Z2-9]{6}$/;   // same as server.js

    const DEFAULT_FEEDBACK = "Ask your friend for their room code.";

    const COLOR_NEUTRAL = "#a1a1aa";
    const COLOR_OK      = "#60a5fa";
    const COLOR_WARN    = "#facc15";
    const COLOR_ERROR   = "#f87171";

    // ── Lobby state (UI only) ───────────

    let lobbyRole = null;        // null | "host" | "guest" — what the player is doing in the lobby
    let hostCode = null;         // room code shown on the host panel
    let boundSocket = null;      // the socket instance our listeners are attached to
    let startButton = null;

    // ── Small helpers ───────────────────

    function setHostStatus(text, state) {
        if (!hostStatus) return;

        hostStatus.textContent = text;
        hostStatus.classList.toggle("connected", state === "connected");
        hostStatus.classList.toggle("error", state === "error");
    }

    function setFeedback(text, color) {
        if (!roomFeedback) return;

        roomFeedback.textContent = text;
        roomFeedback.style.color = color || "";
    }

    function setJoinPending(pending) {
        if (joinButton) joinButton.disabled = pending;
        if (roomInput) roomInput.disabled = pending;
    }

    function lobbyIsVisible() {
        return !!friendsScreenEl && !friendsScreenEl.classList.contains("hidden");
    }

    function toast(text) {
        if (typeof showToast === "function") showToast(text);
    }

    // ── Socket (provided by numera.js) ──

    // connectSocket() returns the shared socket and creates it on first use.
    // Our listeners are attached once per socket instance.
    function getSocket() {
        const s = connectSocket();
        if (!s) return null;

        if (boundSocket !== s) {
            bindLobbyEvents(s);
            boundSocket = s;
        }

        return s;
    }

    function bindLobbyEvents(s) {
        s.on("room-created", onRoomCreated);
        s.on("room-joined", onRoomJoined);
        s.on("peer-joined", onPeerJoined);
        s.on("error-message", onErrorMessage);
    }

    // ── Server events → lobby DOM ───────

    function onRoomCreated({ code, mode } = {}) {
        // AI matches also answer with room-created; that is not a lobby room.
        if (mode === "ai") return;
        if (lobbyRole !== "host") return;

        hostCode = code || null;

        if (generatedCode) generatedCode.textContent = hostCode || CODE_PLACEHOLDER;
        setHostStatus("Waiting for opponent to join...");
    }

    function onRoomJoined() {
        if (lobbyRole !== "guest") return;

        setJoinPending(false);
        setFeedback("Connected! Waiting for host to start...", COLOR_OK);
    }

    function onPeerJoined() {
        if (lobbyRole !== "host") return;

        setHostStatus("Opponent joined! Ready when you are.", "connected");
        showStartButton();
    }

    function onErrorMessage(text) {
        if (!lobbyIsVisible()) return;

        const message = typeof text === "string" && text ? text : "Something went wrong.";

        if (lobbyRole === "host") {
            setHostStatus(message, "error");

            // A rejected start-match (e.g. opponent left) must be retryable.
            if (startButton) {
                startButton.disabled = false;
                startButton.textContent = "START MATCH";
            }
            return;
        }

        // Guest / not yet chosen: show it under the join form.
        setJoinPending(false);
        setFeedback(message, COLOR_ERROR);
    }

    // ── Host flow ───────────────────────

    function onHostClick() {
        const s = getSocket();
        if (!s) return;

        // Drop any room we were already in; the server also does this on create-room.
        resetLobbyUI();

        lobbyRole = "host";

        if (hostPanel) hostPanel.classList.remove("hidden");
        if (joinPanel) joinPanel.classList.add("hidden");

        setHostStatus("Creating room...");

        s.emit("create-room");
    }

    function showStartButton() {
        if (!hostPanel) return;

        if (!startButton) {
            startButton = document.getElementById("mp-start-button");
        }

        if (!startButton) {
            startButton = document.createElement("button");
            startButton.type = "button";
            startButton.id = "mp-start-button";
            startButton.className = "mp-start-button";
            hostPanel.appendChild(startButton);
        }

        if (!startButton.dataset.bound) {
            startButton.addEventListener("click", onStartClick);
            startButton.dataset.bound = "1";
        }

        startButton.textContent = "START MATCH";
        startButton.disabled = false;
        startButton.classList.remove("hidden");
    }

    function onStartClick() {
        const s = getSocket();
        if (!s || lobbyRole !== "host") return;

        startButton.disabled = true;
        startButton.textContent = "STARTING...";

        // The first "game-update" moves everyone to the battle screen.
        s.emit("start-match");
    }

    async function onCopyClick() {
        if (!hostCode) return;

        try {
            await navigator.clipboard.writeText(hostCode);

            if (copyNotification) {
                copyNotification.classList.add("show");
                setTimeout(() => copyNotification.classList.remove("show"), 1800);
            }
        } catch {
            toast("Couldn't copy automatically.");
        }
    }

    // ── Guest flow ──────────────────────

    function onJoinOptionClick() {
        // Switching from hosting to joining: leave the room we created.
        if (lobbyRole === "host") {
            if (typeof leaveServerRoom === "function") leaveServerRoom();
            resetLobbyUI();
        }

        lobbyRole = "guest";

        if (hostPanel) hostPanel.classList.add("hidden");
        if (joinPanel) joinPanel.classList.remove("hidden");

        setFeedback(DEFAULT_FEEDBACK);

        if (roomInput) {
            roomInput.value = "";
            roomInput.focus();
        }
    }

    function onJoinSubmit(event) {
        event.preventDefault();

        const code = ((roomInput && roomInput.value) || "")
            .trim()
            .toUpperCase()
            .replace(/\s+/g, "");

        if (!code) {
            setFeedback("Please enter a room code.", COLOR_WARN);
            return;
        }

        if (!ROOM_CODE_PATTERN.test(code)) {
            setFeedback("Invalid code. Room codes look like NUM-XXXXXX.", COLOR_ERROR);
            return;
        }

        const s = getSocket();
        if (!s) return;

        lobbyRole = "guest";

        setJoinPending(true);
        setFeedback("Connecting to room...", COLOR_NEUTRAL);

        s.emit("join-room", code);
    }

    // ── Reset (called by numera.js) ─────

    function resetLobbyUI() {
        lobbyRole = null;
        hostCode = null;

        // Host panel
        if (hostPanel) hostPanel.classList.add("hidden");
        if (generatedCode) generatedCode.textContent = CODE_PLACEHOLDER;
        setHostStatus("Creating room...");

        if (copyNotification) copyNotification.classList.remove("show");

        if (startButton) {
            startButton.disabled = false;
            startButton.textContent = "START MATCH";
            startButton.remove();
            startButton = null;
        }

        // Join panel
        if (joinPanel) joinPanel.classList.add("hidden");
        if (roomInput) roomInput.value = "";
        setJoinPending(false);
        setFeedback(DEFAULT_FEEDBACK);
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
        // The room-code lobby makes no sense for a hub session. It is only hidden,
        // never removed, so numera.js navigation keeps working if the player
        // leaves the match and returns to the menu.
        for (const id of ["numera-mode-screen", "numera-ai-select-screen", "numera-ai-screen"]) {
            const el = document.getElementById(id);
            if (el) el.classList.add("hidden");
        }

        if (friendsScreenEl) friendsScreenEl.classList.add("hidden");
        if (hostPanel) hostPanel.classList.add("hidden");
        if (joinPanel) joinPanel.classList.add("hidden");
        if (hostMatchButton) hostMatchButton.style.display = "none";
        if (joinMatchButton) joinMatchButton.style.display = "none";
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
            // The same page without the session: the normal menu and room codes.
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
        if (!param.present) return false;               // standalone: leave the old lobby alone

        if (!param.id) {
            hideLobbyUI();
            sessionOverlay = buildOverlay();
            showSessionFatal("Game not found", "This game link is not valid.", false);
            return true;
        }

        startSessionMode(param.id);
        return true;
    }

    // ── Wiring ──────────────────────────

    if (hostMatchButton) hostMatchButton.addEventListener("click", onHostClick);
    if (joinMatchButton) joinMatchButton.addEventListener("click", onJoinOptionClick);
    if (copyButton)      copyButton.addEventListener("click", onCopyClick);
    if (joinForm)        joinForm.addEventListener("submit", onJoinSubmit);

    if (roomInput) {
        roomInput.addEventListener("input", () => {
            const start = roomInput.selectionStart;
            roomInput.value = roomInput.value.toUpperCase();
            roomInput.setSelectionRange(start, start);
        });
    }

    // ── Entry point ─────────────────────
    // ?session=<id> → Game Session mode. Otherwise nothing changes and the
    // room-code lobby above works exactly as before.
    initSessionMode();
})();
