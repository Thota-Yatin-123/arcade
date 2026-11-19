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
//   create-room                 host a friend room (optional payload
//                               { mode: "pvp" | "ranked" }, default "pvp").
//                               "ranked" needs a signed-in, non-guest account
//                               and the finished match updates Elo ratings.
//   join-room(code)             join a friend room
//   reconnect-room(code)        take your seat back after a refresh / drop
//   start-match                 host only, once the guest has joined
//   create-ai-match             solo match against the server AI
//                               { personality, difficulty }
//   join-session(sessionId)     Arcade Hub "Game Session": the server checks
//                               the Supabase roster (session_participants)
//                               and seats the player. No room code involved.
//   action(action)              { type: "play-op", operatorIndex, numeralIndex }
//                               { type: "play-fn", index }
//                               { type: "discard" }
//   request-rematch             after a match has ended
//   emote(text)                 quick emote, relayed to the opponent
//   leave-room                  quit to the menu
//
// ── Server → client events ──────────────────────────────────
//   room-created {code, mode}   room-joined {code, mode, …}
//   ranked-result {outcome, oldRating, newRating, change}
//                               ranked rooms only, sent to each player
//                               once the match is saved and Elo is updated.
//                               outcome: "win" | "loss" | "draw"
//   peer-joined                 peer-disconnect       peer-reconnected
//   opponent-quit               rematch-requested     reconnect-failed
//   opponent-emote(text)
//   session-waiting             you are seated, the opponent has not arrived
//   session-denied {reason, message}
//                               join-session refused; the socket is then
//                               disconnected by the server
//   error-message(text)         action-rejected {reason, action}
//   game-update {seq, events, state}
//        events = ordered things that just happened (for animation)
//        state  = the full authoritative snapshot (for correctness)
//
//   room-joined after a successful "reconnect-room" also carries:
//        resumed: true, hasGame, rematchVoted,
//        and for AI rooms personality + difficulty.
//   It is always followed (if a match exists) by a full game-update
//   snapshot with no events.
//
// ── Game Sessions (Arcade Hub rooms) ────────────────────────
//   The hub creates a session in Supabase and sends everybody to
//   numera.html?session=<id>. Each client connects with its Supabase JWT
//   (verified by the middleware in server.js, giving socket.data.userId)
//   and emits "join-session". The server then:
//     1. loads the roster from Supabase with the service-role key,
//     2. refuses (session-denied + disconnect) anyone who is not on it,
//     3. seats the player in a Socket.IO room for that session,
//     4. starts the match automatically once both players are seated.
//   Seats are assigned by sorting the two user ids, so they are stable.
//   A refresh re-sends join-session and reclaims the same seat.
//   Session rooms can never be entered with a room code.
//
// ── Reconnect / grace period ────────────────────────────────
//   When a player's socket drops (a page refresh is a drop), their seat is
//   kept for RECONNECT_GRACE_MS. Each seat has its own timer. If the player
//   returns in time ("reconnect-room" with the same sessionId) the timer is
//   cancelled; if not, the room is closed and whoever is left is told.
//   The opponent is told "peer-disconnect" when the seat is vacated and
//   "peer-reconnected" when it is filled again.
//
// ── Security model ──────────────────────────────────────────
//   * Every incoming event passes through a rate limiter (socket.use below).
//     Events that are not in RATE_LIMITS are dropped.
//   * Every handler is wrapped so a bad payload can never throw out of the
//     handler and crash the Node process.
//   * Client input is validated by shape before it touches the engine.
//   * Rooms are capped (total, AI) and closed after sitting idle.
//   * Room-code guessing is limited per IP.
//   * socket.data.userId / ip / isAnonymous are set by the auth middleware in
//     server.js and can never be influenced by client payloads.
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

// If true, only signed-in (non-anonymous) accounts can create or join friend
// rooms; guests can still play the AI. Flip this once you start recording
// ranked results or stats against accounts.
const REQUIRE_LOGIN_FOR_PVP = false;

// Optional strict emote list. Set to e.g. new Set(["👍", "😂", "GG"]) and ONLY
// those exact strings will be relayed. null = free text, filtered for
// characters that are dangerous in HTML (see EMOTE_FORBIDDEN).
const ALLOWED_EMOTES = null;

// Capacity limits (protect memory and CPU).
const MAX_ROOMS = 2000;
const MAX_AI_ROOMS = 300;                       // AI matches cost CPU
const ROOM_IDLE_TTL_MS = 30 * 60 * 1000;        // no real activity for this long → closed
const ROOM_SWEEP_MS = 60 * 1000;

// How long a vacated seat is held for a refresh / reconnect.
const RECONNECT_GRACE_MS = 15000;

// Game Sessions: where the roster lives in Supabase. If your schema uses
// other names, change them here.
const SESSION_PARTICIPANTS_TABLE = "session_participants";
const SESSION_ID_COLUMN = "session_id";
const SESSION_USER_COLUMN = "user_id";

// Session ids are opaque to Numera (the hub makes them). This only keeps
// junk out of the database query; the roster check is the real gate.
const GAME_SESSION_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

// A session whose match has ended cannot be re-opened from an old link.
const FINISHED_SESSION_TTL_MS = 60 * 60 * 1000;

// Room-code guessing: this many unknown/invalid codes per IP per window,
// then joins from that IP are refused until the window passes.
const MAX_FAILED_JOINS = 20;
const FAILED_JOIN_WINDOW_MS = 5 * 60 * 1000;

// Per-socket rate limits: { max events per perMs }. Anything not listed is
// dropped. A normal player is far below all of these.
const RATE_LIMITS = {
    "create-room":     { max: 3,  perMs: 10000 },
    "join-room":       { max: 5,  perMs: 10000 },
    "join-session":    { max: 5,  perMs: 10000 },
    "reconnect-room":  { max: 5,  perMs: 10000 },
    "create-ai-match": { max: 3,  perMs: 10000 },
    "start-match":     { max: 5,  perMs: 10000 },
    "request-rematch": { max: 5,  perMs: 10000 },
    "leave-room":      { max: 5,  perMs: 10000 },
    "action":          { max: 20, perMs: 5000 },
    "emote":           { max: 5,  perMs: 10000 }
};
const GLOBAL_LIMIT = { max: 60, perMs: 10000 };
// More than this many violations in a minute → the socket is disconnected.
const STRIKE_LIMIT = { max: 10, perMs: 60000 };

// Characters never allowed in an emote: HTML-significant characters, quotes,
// backslash, control characters, zero-width / bidi-override characters.
// (U+200D, the zero-width joiner used by compound emoji, is allowed.)
const EMOTE_FORBIDDEN =
    /[<>&"'`\\\u0000-\u001F\u007F-\u009F\u200B\u200C\u200E\u200F\u2028-\u202E\u2060-\u2069\uFEFF]/;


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
        this.mode = mode;                                   // "pvp" | "ranked" | "ai"
        this.sessionIds = [null, null];                     // seat → client session id (for reconnects)
        this.sockets = [hostSocketId, null];    // seat → socket id (null = empty / AI / disconnected)
        this.userIds = [options.hostUserId || null, null];  // seat → account id (null = guest)
        this.game = null;
        this.timer = null;
        this.timerToken = 0;
        this.graceTimers = [null, null];        // seat → pending "did they come back?" timer
        this.rematchVotes = new Set();
        this.isSaved = false;                   // Prevents double-saving the same match
        this.rankedResults = [null, null];      // seat → {outcome, oldRating, newRating, change} (ranked only)
        this.gameSessionId = options.gameSessionId || null;  // Arcade Hub session (null = room-code room)
        this.seated = [false, false];           // seat → has a player ever taken it (session rooms)
        this.seq = 0;
        this.lastActivity = Date.now();
        this.aiPersonality = options.aiPersonality || "aggressor";
        this.aiDifficulty = aiEngine.normaliseDifficulty(options.aiDifficulty);
    }

    seatOf(socketId) {
        return this.sockets.indexOf(socketId);
    }

    isAiSeat(seat) {
        return this.mode === "ai" && seat === AI_SEAT;
    }

    touch() {
        this.lastActivity = Date.now();
    }

    clearTimer() {
        this.timerToken++;
        if (this.timer) clearTimeout(this.timer);
        this.timer = null;
    }

    clearGrace(seat) {
        if (this.graceTimers[seat]) clearTimeout(this.graceTimers[seat]);
        this.graceTimers[seat] = null;
    }

    clearAllGrace() {
        this.clearGrace(0);
        this.clearGrace(1);
    }
}

function makeCode() {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const bytes = crypto.randomBytes(6);
    let raw = "";
    for (let i = 0; i < 6; i++) raw += chars[bytes[i] % chars.length];
    return `NUM-${raw}`;
}

// Room modes. "pvp" = unrated friend room, "ranked" = rated human match,
// "ai" = solo against the server AI. "pvp" and "ranked" share all the
// two-human room logic; only "ranked" touches ratings.
const RANKED_MODE = "ranked";

function isPvpMode(mode) {
    return mode === "pvp" || mode === RANKED_MODE;
}

// The create-room payload is optional (older clients send nothing) and
// untrusted. Anything that is not exactly "ranked" is a normal friend room.
function parseRoomMode(payload) {
    const p = payload && typeof payload === "object" && !Array.isArray(payload) ? payload : {};
    return p.mode === RANKED_MODE ? RANKED_MODE : "pvp";
}


// =====================================
// GAME SESSION HELPERS (Supabase roster)
// =====================================

function parseGameSessionId(value) {
    if (typeof value !== "string") return null;
    const id = value.trim();
    return GAME_SESSION_ID_PATTERN.test(id) ? id : null;
}

// Returns the sorted, de-duplicated user ids on the session's roster.
// Throws if Supabase cannot be reached: the caller must then REFUSE the
// player (fail closed). Letting someone in because the check failed would
// defeat the roster.
async function fetchSessionRoster(sessionId) {
    const base = (process.env.SUPABASE_URL || "").replace(/\/+$/, "");
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY || "";

    if (!base || !key) {
        throw new Error("SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are not set.");
    }

    const url =
        `${base}/rest/v1/${SESSION_PARTICIPANTS_TABLE}` +
        `?${SESSION_ID_COLUMN}=eq.${encodeURIComponent(sessionId)}` +
        `&select=${SESSION_USER_COLUMN}&limit=10`;

    const res = await fetch(url, {
        headers: { apikey: key, Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(4000)
    });

    if (!res.ok) {
    let detail = "";
    try { detail = (await res.text()).slice(0, 300); } catch { /* ignore */ }
    throw new Error(`Supabase responded with status ${res.status}${detail ? `: ${detail}` : ""}`);
}

    const rows = await res.json();
    if (!Array.isArray(rows)) throw new Error("Unexpected roster response.");

    const ids = rows
        .map(row => (row ? row[SESSION_USER_COLUMN] : null))
        .filter(id => typeof id === "string" && id !== "");

    return [...new Set(ids)].sort();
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

// ── Input validation (client-supplied data only) ────────────

function isIndex(value) {
    return Number.isInteger(value) && value >= 0 && value < 100;
}

// Returns a clean copy containing only the known fields, or null if the shape
// is wrong. The engine still decides whether the move is LEGAL (phase, turn,
// bounds against the real hand); this only guarantees the types are sane.
function sanitiseClientAction(action) {
    if (!action || typeof action !== "object" || Array.isArray(action)) return null;

    switch (action.type) {
        case "play-op":
            if (!isIndex(action.operatorIndex) || !isIndex(action.numeralIndex)) return null;
            return {
                type: "play-op",
                operatorIndex: action.operatorIndex,
                numeralIndex: action.numeralIndex
            };
        case "play-fn":
            if (!isIndex(action.index)) return null;
            return { type: "play-fn", index: action.index };
        case "discard":
            return { type: "discard" };
        default:
            return null;
    }
}

const AI_PERSONALITY_PATTERN = /^[A-Za-z0-9_-]{1,24}$/;

// Never trust the shape of the payload: null, arrays, huge strings, etc.
function parseAiOptions(payload) {
    const p = payload && typeof payload === "object" && !Array.isArray(payload) ? payload : {};

    const personality =
        typeof p.personality === "string" && AI_PERSONALITY_PATTERN.test(p.personality)
            ? p.personality
            : undefined;

    const difficulty =
        typeof p.difficulty === "number" ||
        (typeof p.difficulty === "string" && p.difficulty.length <= 8)
            ? p.difficulty
            : undefined;

    return { aiPersonality: personality, aiDifficulty: difficulty };
}

function cleanEmote(value) {
    if (typeof value !== "string") return null;
    if (value.length === 0 || value.length > 24) return null;

    if (ALLOWED_EMOTES) return ALLOWED_EMOTES.has(value) ? value : null;

    return EMOTE_FORBIDDEN.test(value) ? null : value;
}

// ── Rate limiting ───────────────────────────────────────────

// Fixed-window counter. Returns true while the caller is within the limit.
function allow(counters, key, limit, now) {
    let bucket = counters.get(key);
    if (!bucket || now - bucket.start >= limit.perMs) {
        bucket = { start: now, count: 0 };
        counters.set(key, bucket);
    }
    bucket.count++;
    return bucket.count <= limit.max;
}


// =====================================
// INIT (called once by the root server)
// =====================================
//
// `gameIo` is this game's namespace, already created by the root server
// (which also attached the authentication middleware to it).

function init(gameIo) {
    const rooms = new Map();            // code → Room
    const failedJoins = new Map();      // ip → { start, count }
    const sessionRooms = new Map();     // Game Session id → Room
    const rosterLoads = new Map();      // Game Session id → in-flight roster query
    const finishedSessions = new Map(); // Game Session id → time its match ended


    function newRoomCode() {
        let code;
        do { code = makeCode(); } while (rooms.has(code));
        return code;
    }

    function roomOf(socket) {
        const code = socket.data.roomCode;
        return code ? rooms.get(code) || null : null;
    }

    function countAiRooms() {
        let n = 0;
        for (const room of rooms.values()) if (room.mode === "ai") n++;
        return n;
    }

    // Returns an error string if a new room must be refused, else null.
    function roomCapacityError(wantsAi) {
        if (rooms.size >= MAX_ROOMS) return "The server is busy. Please try again in a few minutes.";
        if (wantsAi && countAiRooms() >= MAX_AI_ROOMS) return "Too many AI matches are running. Please try again shortly.";
        return null;
    }

    function pvpAllowed(socket) {
        if (!REQUIRE_LOGIN_FOR_PVP) return true;
        return Boolean(socket.data.userId) && !socket.data.isAnonymous;
    }

    // Ranked needs a real (signed-in, non-anonymous) account on BOTH seats,
    // because the result is written to profiles.
    function rankedAllowed(socket) {
        return Boolean(socket.data.userId) && !socket.data.isAnonymous;
    }

    function closeRoom(room) {
        room.clearTimer();
        room.clearAllGrace();
        rooms.delete(room.code);

        if (room.gameSessionId) {
            if (sessionRooms.get(room.gameSessionId) === room) {
                sessionRooms.delete(room.gameSessionId);
            }
            // Once a match has been played to the end, the link is spent.
            if (room.game && room.game.phase === "over") {
                finishedSessions.set(room.gameSessionId, Date.now());
            }
        }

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

    // Closes a room on the server's initiative (idle timeout, grace period
    // over). Everyone still connected is told and returned to the menu using
    // the existing events.
    function destroyRoom(room, message) {
        room.sockets.forEach(id => {
            if (!id) return;

            const member = gameIo.sockets.get(id);
            if (member) {
                member.data.roomCode = null;
                member.leave(room.code);
            }
            gameIo.to(id).emit("error-message", message);
            gameIo.to(id).emit("opponent-quit");
        });

        closeRoom(room);
    }

    // ── Reconnect grace period ──────────────────────────────

    // Holds a vacated seat for RECONNECT_GRACE_MS. One timer per seat, so a
    // timer from an earlier disconnect can never close the room after the
    // player has come back and dropped again.
    function startGrace(room, seat) {
        room.clearGrace(seat);

        room.graceTimers[seat] = setTimeout(() => {
            room.graceTimers[seat] = null;

            if (rooms.get(room.code) !== room) return;   // already closed (or replaced)
            if (room.sockets[seat] !== null) return;     // they came back

            console.log("[room]", room.code, "seat", seat, "did not return, closing");
            destroyRoom(room, "Opponent disconnected.");
        }, RECONNECT_GRACE_MS);
    }

    // ── Failed-join tracking (room code brute force) ────────

    function joinBlocked(ip, now) {
        const record = failedJoins.get(ip);
        if (!record) return false;
        if (now - record.start >= FAILED_JOIN_WINDOW_MS) {
            failedJoins.delete(ip);
            return false;
        }
        return record.count >= MAX_FAILED_JOINS;
    }

    function recordFailedJoin(ip, now) {
        let record = failedJoins.get(ip);
        if (!record || now - record.start >= FAILED_JOIN_WINDOW_MS) {
            record = { start: now, count: 0 };
            failedJoins.set(ip, record);
        }
        record.count++;
    }

    // Housekeeping: close abandoned rooms, forget old failed-join records.
    const sweeper = setInterval(() => {
        const now = Date.now();

        for (const room of [...rooms.values()]) {
            if (now - room.lastActivity > ROOM_IDLE_TTL_MS) {
                console.log("[room]", room.code, "closing: idle");
                destroyRoom(room, "Room closed due to inactivity.");
            }
        }

        for (const [ip, record] of failedJoins) {
            if (now - record.start >= FAILED_JOIN_WINDOW_MS) failedJoins.delete(ip);
        }

        for (const [id, at] of finishedSessions) {
            if (now - at >= FINISHED_SESSION_TTL_MS) finishedSessions.delete(id);
        }
    }, ROOM_SWEEP_MS);
    sweeper.unref();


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
        room.isSaved = false;                       // a rematch is a new match to record
        room.rankedResults = [null, null];
        room.touch();

        room.game = new NumeraGame();
        room.game.start();

        console.log("[room]", room.code, "match started");

        broadcast(room);
        scheduleNext(room);
    }

    // Records the match once, the first time it is seen to be over.
    function saveIfOver(room) {
        if (room.game && room.game.phase === "over" && !room.isSaved) {
            room.isSaved = true;

            // Snapshot now: a rematch can replace room.game while we wait.
            const game = room.game;
            const userIds = [...room.userIds];

            saveMatchToDatabase(room)
                .then((saved) => {
                    // Ratings only move for a match that was actually recorded.
                    if (saved && room.mode === RANKED_MODE) {
                        return applyRankedElo(room, game, userIds);
                    }
                })
                .catch((err) => console.error("[elo] unexpected failure:", err));
        }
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

            // This timer has fired: it is no longer "pending". (A reconnect
            // uses room.timer to tell whether the driver is still armed.)
            room.timer = null;

            try {
                run();
            } catch (err) {
                console.error("[room]", room.code, "step failed:", err);
                return;
            }

            broadcast(room);
            saveIfOver(room);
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

    // Save the match to Supabase when it ends
    async function saveMatchToDatabase(room) {
        if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
            console.log("[db] Missing Supabase env vars, skipping save.");
            return false;
        }

        const game = room.game;
        const p1Id = room.userIds[0]; // Host
        const p2Id = room.userIds[1]; // Guest (null if AI)

        // Determine outcomes
        let p1Outcome = "draw", p2Outcome = "draw";
        let winnerId = null;

        if (game.winner === 0) {
            p1Outcome = "win"; p2Outcome = "loss"; winnerId = p1Id;
        } else if (game.winner === 1) {
            p1Outcome = "loss"; p2Outcome = "win"; winnerId = p2Id;
        }

        // Extract stats from the engine
        const p1Stats = game.viewFor(0).you.stats;
        const p2Stats = game.viewFor(1).you.stats;

        try {
            const res = await fetch(`${process.env.SUPABASE_URL}/rest/v1/rpc/record_match`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "apikey": process.env.SUPABASE_SERVICE_ROLE_KEY,
                    "Authorization": `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`
                },
                body: JSON.stringify({
                    p_game_id: "numera",
                    p_match_type: room.mode,
                    p_winner_id: winnerId,
                    p_p1_id: p1Id,
                    p_p1_outcome: p1Outcome,
                    p_p1_stats: p1Stats,
                    p_p2_id: p2Id,
                    p_p2_outcome: p2Outcome,
                    p_p2_stats: p2Stats
                })
            });

            if (!res.ok) {
                const errText = await res.text();
                throw new Error(errText);
            }
            console.log(`[db] Match saved successfully for room ${room.code}`);
            return true;
        } catch (err) {
            console.error("[db] Failed to save match:", err.message);
            return false;
        }
    }

    // Calls the update_elo RPC for a finished ranked match and tells both
    // players their old and new rating. Runs only after the match is saved.
    // Never throws: a rating failure must not affect the room.
    async function applyRankedElo(room, game, userIds) {
        const [p1Id, p2Id] = userIds;

        // Ranked is human vs human with two different, signed-in accounts.
        if (!p1Id || !p2Id || p1Id === p2Id) {
            console.warn("[elo] room", room.code, "skipped: needs two distinct accounts");
            return;
        }

        const isDraw = game.winner !== 0 && game.winner !== 1;
        const winnerSeat = game.winner === 1 ? 1 : 0;      // on a draw: seat 0 is just "p_winner_id"
        const loserSeat = 1 - winnerSeat;

        try {
            const res = await fetch(`${process.env.SUPABASE_URL}/rest/v1/rpc/update_elo`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "apikey": process.env.SUPABASE_SERVICE_ROLE_KEY,
                    "Authorization": `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`
                },
                body: JSON.stringify({
                    p_winner_id: userIds[winnerSeat],
                    p_loser_id: userIds[loserSeat],
                    p_draw: isDraw
                }),
                signal: AbortSignal.timeout(5000)
            });

            if (!res.ok) {
                throw new Error(`status ${res.status}: ${(await res.text()).slice(0, 300)}`);
            }

            const data = await res.json();
            const w = data && data.winner;
            const l = data && data.loser;
            const valid = r => r && Number.isFinite(r.old_rating) && Number.isFinite(r.new_rating);
            if (!valid(w) || !valid(l)) throw new Error("unexpected update_elo response");

            const bySeat = [];
            bySeat[winnerSeat] = w;
            bySeat[loserSeat] = l;

            const results = [0, 1].map(seat => ({
                outcome: isDraw ? "draw" : (seat === winnerSeat ? "win" : "loss"),
                oldRating: bySeat[seat].old_rating,
                newRating: bySeat[seat].new_rating,
                change: bySeat[seat].new_rating - bySeat[seat].old_rating
            }));

            // Keep it for a player who is mid-refresh, unless a rematch has
            // already replaced this match.
            if (room.game === game) room.rankedResults = results;

            sendRankedResult(room, 0, results[0]);
            sendRankedResult(room, 1, results[1]);

            console.log(`[elo] room ${room.code} updated`);
        } catch (err) {
            console.error("[elo] Failed to update ratings:", err.message);
        }
    }

    // Sends one seat its ranked result (the stored one if none is passed).
    function sendRankedResult(room, seat, result) {
        const payload = result || room.rankedResults[seat];
        const socketId = room.sockets[seat];
        if (!payload || !socketId) return;
        gameIo.to(socketId).emit("ranked-result", payload);
    }


    // =====================================
    // SOCKET.IO
    // =====================================

    // Wraps a handler so an exception (bad payload, engine bug) is logged and
    // reported to that one player instead of crashing the whole server.
    function safe(socket, name, handler) {
        return (...args) => {
            try {
                handler(...args);
            } catch (err) {
                console.error(`[numera] "${name}" handler failed:`, err);
                socket.emit("error-message", "Something went wrong.");
            }
        };
    }

    gameIo.on("connection", (socket) => {
        console.log("[+]", socket.id);

        // ── Rate limiting + event allow-list (runs before every handler) ──
        const counters = new Map();

        socket.use((packet, next) => {
            const event = packet[0];
            const limit = typeof event === "string" && Object.hasOwn(RATE_LIMITS, event)
                ? RATE_LIMITS[event]
                : null;

            if (!limit) return;                     // unknown event: dropped

            const now = Date.now();
            if (allow(counters, "*", GLOBAL_LIMIT, now) && allow(counters, event, limit, now)) {
                return next();
            }

            // Over the limit: drop the event. Tell the player (at most once
            // every few seconds) and cut off sockets that keep doing it.
            if (allow(counters, "__notice", { max: 1, perMs: 3000 }, now)) {
                socket.emit("error-message", "You're doing that too fast.");
            }
            if (!allow(counters, "__strikes", STRIKE_LIMIT, now)) {
                console.warn("[abuse] disconnecting", socket.id, "ip:", socket.data.ip);
                socket.disconnect(true);
            }
        });

        // ── create-room ──────────────────────────────────────

        socket.on("create-room", safe(socket, "create-room", (payload) => {
            if (!pvpAllowed(socket)) {
                return socket.emit("error-message", "Please log in to play against other players.");
            }

            const mode = parseRoomMode(payload);

            // Ranked results are written to an account: guests cannot play it.
            if (mode === RANKED_MODE && !rankedAllowed(socket)) {
                return socket.emit("error-message", "Please log in to play ranked.");
            }

            leaveRoom(socket, "opponent-quit");

            const capacityError = roomCapacityError(false);
            if (capacityError) return socket.emit("error-message", capacityError);

            const code = newRoomCode();
            const room = new Room(code, socket.id, mode, { hostUserId: socket.data.userId });
            room.sessionIds[0] = socket.handshake.auth.sessionId || null;

            rooms.set(code, room);
            socket.join(code);
            socket.data.roomCode = code;

            socket.emit("room-created", { code, mode });
            console.log("[room]", code, mode, "room created by", socket.id);
        }));

        // ── join-room ────────────────────────────────────────

        socket.on("join-room", safe(socket, "join-room", (rawCode) => {
            if (!pvpAllowed(socket)) {
                return socket.emit("error-message", "Please log in to play against other players.");
            }

            const ip = socket.data.ip || socket.handshake.address;
            const now = Date.now();

            if (joinBlocked(ip, now)) {
                return socket.emit("error-message", "Too many attempts. Please wait a few minutes.");
            }

            const code = typeof rawCode === "string" && rawCode.length <= 32
                ? rawCode.trim().toUpperCase()
                : "";

            if (!ROOM_CODE_PATTERN.test(code)) {
                recordFailedJoin(ip, now);
                return socket.emit("error-message", "Invalid room code.");
            }

            const room = rooms.get(code);

            // Session rooms are seated from the Supabase roster only.
            if (!room || !isPvpMode(room.mode) || room.gameSessionId) {
                recordFailedJoin(ip, now);
                return socket.emit("error-message", "Room not found.");
            }

            // A host whose connection just dropped is holding the room for a
            // refresh: nobody is there to receive the guest yet.
            if (!room.sockets[0]) return socket.emit("error-message", "Room not found.");

            // A seat that is only EMPTY because its player is mid-refresh
            // (sessionIds[1] is still set) is not free to take.
            if (room.sockets[1] || room.sessionIds[1]) {
                return socket.emit("error-message", "Room is full.");
            }
            if (room.sockets[0] === socket.id) return socket.emit("error-message", "You are already in this room.");

            // One account cannot sit on both sides of a match (win trading).
            if (socket.data.userId && room.userIds[0] === socket.data.userId) {
                return socket.emit("error-message", "You can't play against yourself.");
            }

            if (room.mode === RANKED_MODE && !rankedAllowed(socket)) {
                return socket.emit("error-message", "Please log in to play ranked.");
            }

            leaveRoom(socket, "opponent-quit");

            // leaveRoom can only close the player's OWN previous room, but be
            // defensive: the target must still be open and still have a free seat.
            if (rooms.get(code) !== room || room.sockets[1]) {
                return socket.emit("error-message", "Room not found.");
            }

            room.sockets[1] = socket.id;
            room.userIds[1] = socket.data.userId || null;
            room.sessionIds[1] = socket.handshake.auth.sessionId || null;
            room.touch();
            socket.join(code);
            socket.data.roomCode = code;

            socket.emit("room-joined", { code, mode: room.mode });
            gameIo.to(room.sockets[0]).emit("peer-joined");
            console.log("[room]", code, "joined by", socket.id);
        }));

        // ── reconnect-room (refresh grace period) ───────────
        //
        // The client sends this on every connect while it holds a room code.
        // On success the player gets, in order:
        //   1. room-joined {resumed: true, …}
        //   2. a full game-update snapshot (no events) if a match exists
        //   3. rematch-requested, if the opponent had already asked
        // and the AI/step driver is re-armed if it had stopped.
        // On any failure the client gets "reconnect-failed" so it can leave
        // the (empty) battle screen instead of waiting forever.

        socket.on("reconnect-room", safe(socket, "reconnect-room", (rawCode) => {
            const fail = (reason) => socket.emit("reconnect-failed", { reason });

            if (typeof rawCode !== "string" || rawCode.length > 32) return fail("invalid");
            const code = rawCode.trim().toUpperCase();

            const room = rooms.get(code);
            if (!room) {
                socket.emit("error-message", "Room has ended.");
                return fail("ended");
            }

            const sessionId = socket.handshake.auth && socket.handshake.auth.sessionId;
            if (typeof sessionId !== "string" || !sessionId) return fail("no-session");

            const seat = room.sessionIds.indexOf(sessionId);
            if (seat === -1) return fail("not-a-member");            // not our room

            // A signed-in seat can only be reclaimed by the same account.
            const seatUser = room.userIds[seat];
            if (seatUser && socket.data.userId && seatUser !== socket.data.userId) {
                return fail("not-a-member");
            }

            // This socket is joining THIS room; drop any other it was in.
            if (socket.data.roomCode && socket.data.roomCode !== code) {
                leaveRoom(socket, "opponent-quit");
            }

            // Take the seat FIRST, then retire the old socket. That way the
            // old socket's "disconnect" handler finds it no longer owns a
            // seat and does nothing (no false peer-disconnect, no new timer).
            const oldSocketId = room.sockets[seat];
            room.sockets[seat] = socket.id;
            room.clearGrace(seat);

            if (oldSocketId && oldSocketId !== socket.id) {
                const oldSocket = gameIo.sockets.get(oldSocketId);
                if (oldSocket) {
                    oldSocket.data.roomCode = null;
                    oldSocket.leave(code);
                    oldSocket.disconnect(true);
                }
            }

            socket.join(code);
            socket.data.roomCode = code;
            room.touch();

            const joined = {
                code,
                mode: room.mode,
                resumed: true,
                hasGame: Boolean(room.game),
                rematchVoted: room.rematchVotes.has(seat)
            };

            if (room.mode === "ai") {
                joined.personality = room.aiPersonality;
                joined.difficulty = room.aiDifficulty;
            }

            socket.emit("room-joined", joined);

            const otherId = room.sockets[1 - seat];
            if (otherId) gameIo.to(otherId).emit("peer-reconnected");

            console.log("[room]", code, "seat", seat, "reconnected as", socket.id);

            if (!room.game) return;

            // A full snapshot, no events: the client paints it as a restore.
            socket.emit("game-update", {
                seq: ++room.seq,
                events: [],
                state: room.game.viewFor(seat)
            });

            // The opponent may already have asked for a rematch.
            if (isPvpMode(room.mode) && room.rematchVotes.has(1 - seat)) {
                socket.emit("rematch-requested");
            }

            // A ranked result that arrived while this player was away.
            sendRankedResult(room, seat);

            // Make sure the match keeps moving: if no step is pending (the
            // driver stopped, or a step threw), arm the next one now.
            if (!room.timer) scheduleNext(room);
        }));

        // ── join-session (Arcade Hub Game Session) ──────────
        //
        // The player proves WHO they are with the Supabase JWT (verified by
        // the middleware in server.js → socket.data.userId). This handler
        // decides whether they may PLAY: the roster in Supabase is the only
        // authority. The client's payload is just the session id.

        function denySession(socket, reason, message) {
            socket.emit("session-denied", { reason, message });
            socket.disconnect(true);
        }

        function loadRoster(sessionId) {
            let pending = rosterLoads.get(sessionId);
            if (!pending) {
                pending = fetchSessionRoster(sessionId).finally(() => rosterLoads.delete(sessionId));
                rosterLoads.set(sessionId, pending);
            }
            return pending;
        }

        async function handleJoinSession(socket, rawSessionId) {
            const ip = socket.data.ip || socket.handshake.address;

            if (joinBlocked(ip, Date.now())) {
                return denySession(socket, "rate-limited", "Too many attempts. Please wait a few minutes.");
            }

            const sessionId = parseGameSessionId(rawSessionId);
            if (!sessionId) {
                recordFailedJoin(ip, Date.now());
                return denySession(socket, "invalid-session", "This game link is not valid.");
            }

            const userId = socket.data.userId;
            if (!userId) {
                return denySession(socket, "login-required", "Please log in to join this game.");
            }

            if (finishedSessions.has(sessionId)) {
                return denySession(socket, "session-finished", "This game session has already finished.");
            }

            let room = sessionRooms.get(sessionId) || null;

            if (!room) {
                // First player to arrive: read the roster from Supabase.
                let roster;
                try {
                    roster = await loadRoster(sessionId);
                } catch (err) {
                    console.error(
    "[session]", sessionId, "roster lookup failed:", err.message,
    err.cause && err.cause.message ? `(cause: ${err.cause.message})` : ""
);
                    return denySession(socket, "unavailable", "Couldn't verify your game session. Please try again.");
                }

                if (socket.disconnected) return;     // left while we were asking

                if (roster.length === 0) {
                    recordFailedJoin(ip, Date.now());
                    return denySession(socket, "not-found", "Game session not found.");
                }
                if (!roster.includes(userId)) {
                    recordFailedJoin(ip, Date.now());
                    console.log("[session]", sessionId, "refused non-participant", userId);
                    return denySession(socket, "not-on-roster", "You are not part of this game session.");
                }
                if (roster.length !== 2) {
                    return denySession(socket, "invalid-session", "Numera needs exactly two players in a session.");
                }

                // Someone else may have created the room while we waited.
                room = sessionRooms.get(sessionId) || null;

                if (!room) {
                    const capacityError = roomCapacityError(false);
                    if (capacityError) return denySession(socket, "busy", capacityError);

                    room = new Room(newRoomCode(), null, "pvp", { gameSessionId: sessionId });
                    room.userIds = [roster[0], roster[1]];

                    rooms.set(room.code, room);
                    sessionRooms.set(sessionId, room);
                    console.log("[room]", room.code, "created for session", sessionId);
                }
            }

            // Every later arrival is checked against the roster saved on the room.
            const seat = room.userIds.indexOf(userId);
            if (seat === -1) {
                recordFailedJoin(ip, Date.now());
                console.log("[session]", sessionId, "refused non-participant", userId);
                return denySession(socket, "not-on-roster", "You are not part of this game session.");
            }

            // Leave any other room this socket is in (not this one).
            if (socket.data.roomCode && socket.data.roomCode !== room.code) {
                leaveRoom(socket, "opponent-quit");
            }

            // If the room closed while this socket was being checked, start over
            // rather than seating someone in a dead room.
            if (rooms.get(room.code) !== room) {
                return denySession(socket, "unavailable", "This game session just ended. Please reopen the link.");
            }

            // Take the seat, then retire any older socket of the same player
            // (a second tab, or the pre-refresh connection).
            const reclaimed = room.seated[seat];
            const oldSocketId = room.sockets[seat];

            room.sockets[seat] = socket.id;
            room.seated[seat] = true;
            room.clearGrace(seat);

            // Keeps the refresh grace period working: a seat with no id here
            // would close the room the instant its player drops.
            const clientSession = socket.handshake.auth && socket.handshake.auth.sessionId;
            room.sessionIds[seat] =
                typeof clientSession === "string" && clientSession ? clientSession : `gs:${userId}`;

            if (oldSocketId && oldSocketId !== socket.id) {
                const oldSocket = gameIo.sockets.get(oldSocketId);
                if (oldSocket) {
                    oldSocket.data.roomCode = null;
                    oldSocket.leave(room.code);
                    oldSocket.disconnect(true);
                }
            }

            socket.join(room.code);
            socket.data.roomCode = room.code;
            room.touch();

            socket.emit("room-joined", {
                code: room.code,
                mode: "pvp",
                session: true,
                resumed: reclaimed,
                hasGame: Boolean(room.game),
                rematchVoted: room.rematchVotes.has(seat)
            });

            const otherId = room.sockets[1 - seat];
            if (otherId) gameIo.to(otherId).emit(reclaimed ? "peer-reconnected" : "peer-joined");

            console.log("[room]", room.code, "seat", seat, reclaimed ? "reclaimed" : "taken", "by", socket.id, "(session", sessionId + ")");

            // Match already running: restore this player's view.
            if (room.game) {
                socket.emit("game-update", {
                    seq: ++room.seq,
                    events: [],
                    state: room.game.viewFor(seat)
                });

                if (room.rematchVotes.has(1 - seat)) socket.emit("rematch-requested");
                if (!room.timer) scheduleNext(room);
                return;
            }

            // Both players are here: start. The first game-update moves both
            // clients to the battle screen.
            if (room.sockets[0] && room.sockets[1]) {
                startMatch(room);
                return;
            }

            socket.emit("session-waiting");
        }

        socket.on("join-session", (rawSessionId) => {
            handleJoinSession(socket, rawSessionId).catch((err) => {
                console.error('[numera] "join-session" handler failed:', err);
                socket.emit("error-message", "Something went wrong.");
            });
        });

        // ── create-ai-match ──────────────────────────────────

        socket.on("create-ai-match", safe(socket, "create-ai-match", (payload) => {
            leaveRoom(socket, "opponent-quit");

            const capacityError = roomCapacityError(true);
            if (capacityError) return socket.emit("error-message", capacityError);

            const options = parseAiOptions(payload);

            const code = newRoomCode();
            const room = new Room(code, socket.id, "ai", {
                hostUserId: socket.data.userId,
                aiPersonality: options.aiPersonality,
                aiDifficulty: options.aiDifficulty
            });
            room.sessionIds[0] = socket.handshake.auth.sessionId || null;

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
        }));

        // ── start-match ──────────────────────────────────────

        socket.on("start-match", safe(socket, "start-match", () => {
            const room = roomOf(socket);
            if (!room) return;

            if (room.seatOf(socket.id) !== 0) {
                return socket.emit("error-message", "Only the host can start the match.");
            }
            if (isPvpMode(room.mode) && !room.sockets[1]) {
                return socket.emit("error-message", "Waiting for an opponent to join.");
            }
            if (room.game) return;                  // already started — use request-rematch

            startMatch(room);
        }));

        // ── action ───────────────────────────────────────────

        socket.on("action", safe(socket, "action", (rawAction) => {
            const room = roomOf(socket);
            if (!room || !room.game) return;

            const seat = room.seatOf(socket.id);
            if (seat === -1) return;

            // Shape check first: only known fields, only sane numbers.
            const action = sanitiseClientAction(rawAction);
            if (!action) {
                return socket.emit("action-rejected", { reason: "Malformed action.", action: null });
            }

            const result = applyAction(room.game, seat, action);

            if (!result.ok) {
                return socket.emit("action-rejected", { reason: result.error, action });
            }

            room.touch();
            broadcast(room);
            saveIfOver(room);
            scheduleNext(room);
        }));

        // ── request-rematch ──────────────────────────────────

        socket.on("request-rematch", safe(socket, "request-rematch", () => {
            const room = roomOf(socket);
            if (!room || !room.game || room.game.phase !== "over") return;

            if (room.mode === "ai") {
                return startMatch(room);
            }

            const seat = room.seatOf(socket.id);
            if (seat === -1) return;

            room.touch();
            room.rematchVotes.add(seat);

            if (room.rematchVotes.size === 2) {
                return startMatch(room);
            }

            const other = room.sockets[1 - seat];
            if (other) gameIo.to(other).emit("rematch-requested");
        }));

        // ── emote ────────────────────────────────────────────
        //
        // Quick emotes: relayed to the other player in the room, nothing more.
        // The server checks the shape (a short string, no HTML-significant or
        // invisible control characters) and the cooldown, since the client's
        // cooldown can be bypassed by anyone with a console. Emotes do NOT keep
        // a room alive (no touch()).

        socket.on("emote", safe(socket, "emote", (emoteData) => {
            const room = roomOf(socket);
            if (!room) return;

            const seat = room.seatOf(socket.id);
            if (seat === -1) return;

            const emote = cleanEmote(emoteData);
            if (emote === null) return;

            const now = Date.now();
            if (now - (socket.data.lastEmoteAt || 0) < EMOTE_MIN_GAP_MS) return;
            socket.data.lastEmoteAt = now;

            socket.to(room.code).emit("opponent-emote", emote);
        }));

        socket.on("leave-room", safe(socket, "leave-room", () => {
            leaveRoom(socket, "opponent-quit");
        }));

        // ── disconnect (starts the refresh grace period) ────

        socket.on("disconnect", () => {
            console.log("[-]", socket.id);

            const room = roomOf(socket);
            if (!room) return;

            // A socket that was already replaced by a reconnect (or removed
            // by leaveRoom) no longer owns a seat: nothing to do.
            const seat = room.seatOf(socket.id);
            if (seat === -1) return;

            room.sockets[seat] = null;
            socket.data.roomCode = null;

            const otherId = room.sockets[1 - seat];
            if (otherId) {
                gameIo.to(otherId).emit("peer-disconnect");
            }

            // No session id means this player could never reconnect, so
            // there is nothing to wait for.
            if (!room.sessionIds[seat]) {
                destroyRoom(room, "Opponent disconnected.");
                return;
            }

            // Give the player RECONNECT_GRACE_MS to refresh / reconnect.
            startGrace(room, seat);
        });
    });
}