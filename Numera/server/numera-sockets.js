// =====================================
// NUMERA — SOCKETS (ROOMS, MATCHMAKING, AI DRIVER)
// =====================================
//
// Everything network-facing for Numera, on its own Socket.IO namespace
// ("/numera") so other games can run beside it on one server.
//
// This file follows the Arcade Game Module Interface: it exports
//     { id, name, namespace, init(gameIo) }
// and the root server.js loads it from its list of games, creates the
// namespace, and calls init() with it. Nothing here touches Express or
// the other games.
//
// The game rules live in numera-engine.js. This file owns rooms, timers,
// the server-side AI and the per-player (redacted) views. The server is
// authoritative: clients send intents and render what comes back.
//
// Seats: 0 = host, 1 = guest (or the built-in AI in "ai" rooms).
// Every client receives a PERSONALISED view: "you" and "opponent".
// The opponent's hand is never sent, only which slots are filled.
//
// ── Client → server events ──────────────────────────────────
//   create-room                 host a friend room
//   join-room(code)             join a friend room
//   start-match                 host only, once the guest has joined
//   create-ai-match             solo match against the server AI
//                               { personality, difficulty }
//   action(action)              { type: "play-op", operatorIndex, numeralIndex }
//                               { type: "play-fn", index }
//                               { type: "discard" }
//   request-rematch             after a match has ended
//   emote(text)                 quick emote, relayed to the opponent
//   leave-room                  quit to the menu
//
// ── Server → client events ──────────────────────────────────
//   room-created {code, mode}   room-joined {code}   peer-joined
//   peer-disconnect             opponent-quit        rematch-requested
//   opponent-emote(text)
//   error-message(text)         action-rejected {reason, action}
//   game-update {seq, events, state}
//        events = ordered things that just happened (for animation)
//        state  = the full authoritative snapshot (for correctness)
//
// =====================================

"use strict";

const crypto = require("crypto");
const { NumeraGame, TIMING } = require("./numera-engine");
const aiEngine = require("./ai-engine");

// Personalities register themselves when required. ai-engine loads ALPHA and
// BETA on its own; this makes sure GAMMA is registered too (requiring a module
// twice is a no-op, so it is harmless if ai-engine already loads it).
require("./tactician");

const NAMESPACE = "/numera";

// Emotes closer together than this are dropped (clients wait 2.5 s).
const EMOTE_MIN_GAP_MS = 2000;


// =====================================
// GAME MODULE INTERFACE
// =====================================
//
// What the root server reads. `init` is a function declaration below, so
// it is hoisted and safe to reference here.

module.exports = {
    id: "numera",               // unique id
    name: "Numera",             // display name
    namespace: NAMESPACE,       // Socket.IO namespace
    init                        // init(gameIo): all connection / room logic
};


// =====================================
// ROOMS
// =====================================

const ROOM_CODE_PATTERN = /^NUM-[A-HJ-NP-Z2-9]{6}$/;
const AI_SEAT = 1;

class Room {
    constructor(code, hostSocketId, mode, options = {}) {
        this.code = code;
        this.mode = mode;                       // "pvp" | "ai"
        this.sockets = [hostSocketId, null];    // seat → socket id (null = empty / AI)
        this.game = null;
        this.timer = null;
        this.timerToken = 0;
        this.rematchVotes = new Set();
        this.seq = 0;
        this.aiPersonality = options.aiPersonality || "aggressor";
        this.aiDifficulty = aiEngine.normaliseDifficulty(options.aiDifficulty);
    }

    seatOf(socketId) {
        return this.sockets.indexOf(socketId);
    }

    isAiSeat(seat) {
        return this.mode === "ai" && seat === AI_SEAT;
    }

    clearTimer() {
        this.timerToken++;
        if (this.timer) clearTimeout(this.timer);
        this.timer = null;
    }
}

function makeCode() {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const bytes = crypto.randomBytes(6);
    let raw = "";
    for (let i = 0; i < 6; i++) raw += chars[bytes[i] % chars.length];
    return `NUM-${raw}`;
}


// =====================================
// PURE HELPERS (no io needed)
// =====================================

function relativeSeat(value, viewer) {
    if (value === 0 || value === 1) return value === viewer ? "you" : "opponent";
    return value;                               // "draw", null, …
}

// Turns absolute seats into "you" / "opponent" and strips private data.
function redactEvent(event, viewer) {
    const out = { ...event };

    if (event.type === "deal" && event.seat !== viewer) {
        delete out.cards;                       // never reveal the opponent's cards
    }

    for (const key of ["seat", "source", "target", "starter", "winner"]) {
        if (key in out) out[key] = relativeSeat(out[key], viewer);
    }

    return out;
}

function applyAction(game, seat, action) {
    if (!action || typeof action !== "object") {
        return { ok: false, error: "Malformed action." };
    }

    switch (action.type) {
        case "play-op":
            return game.playOperator(seat, action.operatorIndex, action.numeralIndex);
        case "play-fn":
            return game.playFunction(seat, action.index);
        case "discard":
            return game.discard(seat);
        default:
            return { ok: false, error: "Unknown action." };
    }
}


// =====================================
// INIT (called once by the root server)
// =====================================
//
// `gameIo` is this game's namespace, already created by the root server.

function init(gameIo) {
    const rooms = new Map(); // code → Room


    function newRoomCode() {
        let code;
        do { code = makeCode(); } while (rooms.has(code));
        return code;
    }

    function roomOf(socket) {
        const code = socket.data.roomCode;
        return code ? rooms.get(code) || null : null;
    }

    function closeRoom(room) {
        room.clearTimer();
        rooms.delete(room.code);
        console.log("[room]", room.code, "closed");
    }

    // Removes a socket from its room. The other player (if any) is told why.
    function leaveRoom(socket, notifyEvent) {
        const code = socket.data.roomCode;
        if (!code) return;

        socket.data.roomCode = null;
        socket.leave(code);

        const room = rooms.get(code);
        if (!room) return;

        room.sockets.forEach(id => {
            if (!id || id === socket.id) return;

            gameIo.to(id).emit(notifyEvent);

            const other = gameIo.sockets.get(id);
            if (other) {
                other.data.roomCode = null;
                other.leave(code);
            }
        });

        closeRoom(room);
    }


    // =====================================
    // BROADCASTING
    // =====================================

    function broadcast(room) {
        const game = room.game;
        if (!game) return;

        const events = game.drainEvents();
        const seq = ++room.seq;

        room.sockets.forEach((socketId, seat) => {
            if (!socketId) return;

            gameIo.to(socketId).emit("game-update", {
                seq,
                events: events.map(event => redactEvent(event, seat)),
                state: game.viewFor(seat)
            });
        });
    }


    // =====================================
    // MATCH DRIVER (timers, AI, rematches)
    // =====================================

    function startMatch(room) {
        room.clearTimer();
        room.rematchVotes.clear();

        room.game = new NumeraGame();
        room.game.start();

        console.log("[room]", room.code, "match started");

        broadcast(room);
        scheduleNext(room);
    }

    // Looks at the game's phase and, if the server should act next, schedules it.
    function scheduleNext(room) {
        room.clearTimer();

        const game = room.game;
        if (!game) return;

        let delay = null;
        let run = null;

        switch (game.phase) {
            case "dealing":
                delay = TIMING.dealBaseMs + game.lastDealCount * TIMING.dealPerCardMs;
                run = () => game.step();
                break;

            case "resolving":
                delay = TIMING.resolveMs;
                run = () => game.step();
                break;

            case "round-end":
                delay = TIMING.roundEndMs;
                run = () => game.step();
                break;

            case "action":
                if (room.isAiSeat(game.currentSeat)) {
                    delay = TIMING.aiThinkMs;
                    run = () => runAiAction(room);
                }
                break;

            default:
                break;                              // idle / over: wait for players
        }

        if (!run) return;

        const token = room.timerToken;

        room.timer = setTimeout(() => {
            if (room.timerToken !== token || !rooms.has(room.code)) return;

            try {
                run();
            } catch (err) {
                console.error("[room]", room.code, "step failed:", err);
                return;
            }

            broadcast(room);
            scheduleNext(room);
        }, delay);
    }

    function runAiAction(room) {
        const game = room.game;
        const seat = game.currentSeat;

        if (game.phase !== "action" || !room.isAiSeat(seat)) return;

        let move = null;

        try {
            move = aiEngine.chooseMove({
                game,
                seat,
                personality: room.aiPersonality,
                difficulty: room.aiDifficulty
            });
        } catch (err) {
            console.error("[ai] chooseMove failed:", err);
        }

        if (move) {
            const result = applyAction(game, seat, move);
            if (result.ok) return;

            console.warn("[ai] illegal move, ending its turn:", result.error);
        }

        game.forceEndTurn(seat);
    }


    // =====================================
    // SOCKET.IO
    // =====================================

    gameIo.on("connection", (socket) => {
        console.log("[+]", socket.id);

        socket.on("create-room", () => {
            leaveRoom(socket, "opponent-quit");

            const code = newRoomCode();
            const room = new Room(code, socket.id, "pvp");

            rooms.set(code, room);
            socket.join(code);
            socket.data.roomCode = code;

            socket.emit("room-created", { code, mode: "pvp" });
            console.log("[room]", code, "created by", socket.id);
        });

        socket.on("join-room", (rawCode) => {
            const code = typeof rawCode === "string"
                ? rawCode.trim().toUpperCase()
                : "";

            if (!ROOM_CODE_PATTERN.test(code)) {
                return socket.emit("error-message", "Invalid room code.");
            }

            const room = rooms.get(code);

            if (!room || room.mode !== "pvp") return socket.emit("error-message", "Room not found.");
            if (room.sockets[1]) return socket.emit("error-message", "Room is full.");
            if (room.sockets[0] === socket.id) return socket.emit("error-message", "You are already in this room.");

            leaveRoom(socket, "opponent-quit");

            room.sockets[1] = socket.id;
            socket.join(code);
            socket.data.roomCode = code;

            socket.emit("room-joined", { code });
            gameIo.to(room.sockets[0]).emit("peer-joined");
            console.log("[room]", code, "joined by", socket.id);
        });

        socket.on("create-ai-match", (payload = {}) => {
            leaveRoom(socket, "opponent-quit");

            const code = newRoomCode();
            const room = new Room(code, socket.id, "ai", {
                aiPersonality: payload.personality,
                aiDifficulty: payload.difficulty
            });

            rooms.set(code, room);
            socket.join(code);
            socket.data.roomCode = code;

            socket.emit("room-created", {
                code,
                mode: "ai",
                personality: room.aiPersonality,
                difficulty: room.aiDifficulty
            });
            console.log(
                "[room]", code, "AI match for", socket.id,
                "personality:", room.aiPersonality,
                "difficulty:", room.aiDifficulty
            );

            startMatch(room);
        });

        socket.on("start-match", () => {
            const room = roomOf(socket);
            if (!room) return;

            if (room.seatOf(socket.id) !== 0) {
                return socket.emit("error-message", "Only the host can start the match.");
            }
            if (room.mode === "pvp" && !room.sockets[1]) {
                return socket.emit("error-message", "Waiting for an opponent to join.");
            }
            if (room.game) return;                  // already started — use request-rematch

            startMatch(room);
        });

        socket.on("action", (action) => {
            const room = roomOf(socket);
            if (!room || !room.game) return;

            const seat = room.seatOf(socket.id);
            if (seat === -1) return;

            const result = applyAction(room.game, seat, action);

            if (!result.ok) {
                return socket.emit("action-rejected", { reason: result.error, action });
            }

            broadcast(room);
            scheduleNext(room);
        });

        socket.on("request-rematch", () => {
            const room = roomOf(socket);
            if (!room || !room.game || room.game.phase !== "over") return;

            if (room.mode === "ai") {
                return startMatch(room);
            }

            const seat = room.seatOf(socket.id);
            if (seat === -1) return;

            room.rematchVotes.add(seat);

            if (room.rematchVotes.size === 2) {
                return startMatch(room);
            }

            const other = room.sockets[1 - seat];
            if (other) gameIo.to(other).emit("rematch-requested");
        });

        // Quick emotes: relayed to the other player in the room, nothing more.
        // The server only checks the shape (a short string, not spammed), since
        // the client's cooldown can be bypassed by anyone with a console.
        socket.on("emote", (emoteData) => {
            const room = roomOf(socket);
            if (!room) return;

            const seat = room.seatOf(socket.id);
            if (seat === -1) return;

            if (typeof emoteData !== "string" || emoteData.length === 0 || emoteData.length > 24) return;

            const now = Date.now();
            if (now - (socket.data.lastEmoteAt || 0) < EMOTE_MIN_GAP_MS) return;
            socket.data.lastEmoteAt = now;

            socket.to(room.code).emit("opponent-emote", emoteData);
        });

        socket.on("leave-room", () => {
            leaveRoom(socket, "opponent-quit");
        });

        socket.on("disconnect", () => {
            console.log("[-]", socket.id);
            leaveRoom(socket, "peer-disconnect");
        });
    });
}