// =====================================
// NUMERA — LOBBY UI (Host / Join / Start)
// =====================================
//
// Lobby only. No game state, no cards, no animation.
//
// Relies on numera.js (loaded first) for:
//   socket, connectSocket(), showToast(), leaveServerRoom()
//
// Sends:     create-room, join-room, start-match, (leave-room via numera.js)
// Listens:   room-created, room-joined, peer-joined, error-message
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

    const COLOR_NEUTRAL = "#9299ad";
    const COLOR_OK      = "#75c5df";
    const COLOR_WARN    = "#e3b879";
    const COLOR_ERROR   = "#e38b9b";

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
})();