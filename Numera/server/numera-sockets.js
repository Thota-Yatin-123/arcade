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
//   create-room                 host an UNRATED friend room (the payload is
//                               ignored: friend rooms are always "pvp").
//                               Ranked can no longer be created by code, so
//                               friends cannot farm ratings.
//   join-room(code)             join a friend room
//   reconnect-room(code)        take your seat back after a refresh / drop
//   start-match                 host only, once the guest has joined
//   create-ai-match             solo match against the server AI
//                               { personality, difficulty }
//   queue:join { mode }         mode: "quick" | "ranked". Joins matchmaking.
//                               "ranked" needs a signed-in, non-anonymous
//                               account; its rating is read from the database,
//                               never from the client.
//   queue:leave                 leave whichever queue you are in
//                               (the ONLY way out of a search besides a
//                               disconnect or join-session: create-room,
//                               join-room and create-ai-match are refused
//                               with queue:error "already_queued" while the
//                               socket is queued or waiting on its rating
//                               lookup, so nothing cancels a search silently)
//   join-session(sessionId)     Arcade Hub "Game Session": the server checks
//                               the Supabase roster (session_participants)
//                               and seats the player. No room code involved.
//   action(action)              { type: "play-op", operatorIndex, numeralIndex }
//                               { type: "play-fn", index }
//                               { type: "discard" }
//   request-rematch             after a match has ended
//   emote(text)                 quick emote, relayed to the opponent
//   leave-room                  quit to the menu. In a LIVE human match this
//                               is a forfeit (see "Forfeits" below).
//
// ── Server → client events ──────────────────────────────────
//   room-created {code, mode}   room-joined {code, mode, …}
//   queue:joined {waitedMs}     you are in the queue
//   queue:left                  you are no longer in a queue
//   queue:error reason          reason is a plain string, exactly one of:
//                               invalid_mode, already_queued, auth_required,
//                               already_in_match, rating_unavailable, timeout,
//                               server_error
//   queue:requeued {mode, waitedMs}
//                               a match fell apart during setup and you are
//                               back in the queue (your wait time is kept)
//   match:found {roomId, seat, mode, opponentElo}
//                               a queued match was created. mode is the QUEUE
//                               mode ("quick" | "ranked"). opponentElo is the
//                               opponent's database rating (ranked) or null.
//                               room-joined {code, mode} is ALWAYS emitted to
//                               both players before match:found. match:found
//                               is never sent if setup failed.
//   ranked-result {outcome, oldRating, newRating, change}
//                               ranked rooms only, sent to each player
//                               once the match is saved and Elo is updated.
//                               outcome: "win" | "loss" | "draw"
//                               After a forfeit only the SURVIVOR gets it, and it
//                               is sent BEFORE the room is closed: the room is
//                               held open until the save has finished.
//   peer-joined                 peer-disconnect       peer-reconnected
//   opponent-quit               rematch-requested     reconnect-failed
//   opponent-forfeit {reason}   the opponent forfeited a live match. Sent to
//                               the survivor right after the final
//                               game-update (which already says phase "over",
//                               winner "you"). reason: "quit" | "timeout" |
//                               "disconnect". The room stays open (survivor
//                               still seated) until the result is saved and, if
//                               ranked, ranked-result has been sent, for at most
//                               FORFEIT_SETTLE_MS. Then it is closed: no
//                               opponent-quit, no rematch. The survivor's own
//                               leave-room / disconnect closes it sooner.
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
// ── Forfeits ────────────────────────────────────────────────
//   A human who leaves a LIVE match loses it: the match ends at once, the
//   other seat wins, the result is saved (record_match) and, in a ranked
//   room, Elo is updated (applyRankedElo). All of that goes through
//   saveIfOver, exactly like a normal finish.
//
//   The room is NOT closed until that save has finished (room.closing is true
//   meanwhile). While closing it accepts nothing new: reconnects, rematches,
//   actions and joins are refused, and a leave / disconnect by the survivor
//   just finishes the close early (the database writes carry on regardless).
//
//   What counts as leaving:
//     * leave-room, and any other event that would drop you from your
//       current room (create-room, join-room, create-ai-match,
//       reconnect-room into another room, join-session). Without this a
//       modified client could dodge the penalty by skipping leave-room.
//     * the reconnect grace period running out (reason "timeout")
//     * a socket that drops with no session id to reconnect with
//       (reason "disconnect")
//
//   Exceptions (the room is just closed, nothing is saved):
//     * AI rooms: nobody to credit, nothing to rate.
//     * Both seats empty when one grace timer expires: a mutual drop (server
//       or network blip) must not hand out free wins, so the match is voided.
//     * Rooms that never started a match, or whose match is already over.
//
//   Quick Play and friend rooms ("pvp") still save the forfeit as a win for
//   the survivor; applyRankedElo skips them because room.mode !== "ranked".
//
// ── Matchmaking ─────────────────────────────────────────────
//   Two in-memory queues, quick and ranked. Entries are
//   { socketId, userId, elo, joinedAt, socket }, kept oldest-first.
//   * Quick Play ignores rating. Its rooms are mode "pvp" with
//     room.queued = true, so they are never rated.
//   * Ranked pairs by rating. The window is ±100 and grows by 50 for every
//     5 s a player has waited, capped at ±400 (reached at 30 s). A pair is
//     allowed if the gap fits the wider of the two windows. The longest-waiting
//     player is served first, with the closest rating available.
//   * A user is never paired with themselves (two tabs): silently skipped.
//   * After 3 minutes without a match the entry is removed and the player
//     gets queue:error "timeout".
//   * A ranked room is created with mode "ranked" and BOTH userIds set. That
//     is what routes the finished match through record_match → update_elo
//     (saveIfOver → applyRankedElo, which also needs two distinct accounts).
//   * A dropped socket is forgotten silently. If one of two players is gone
//     at pairing time, the survivor keeps their original joinedAt and gets
//     queue:requeued; nobody gets match:found.
//   * A ranked room that is replayed ("rematch") is downgraded to an
//     unrated "pvp" room, otherwise two players could replay it for rating.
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
//   cancelled; if not, a live human match is forfeited (or voided if the
//   opponent is gone too), and any other room is closed.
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

// After a forfeit the room is held open for the database writes (record_match
// and, if ranked, update_elo) so the survivor receives game-update,
// opponent-forfeit and ranked-result before they are detached. This caps the
// wait so a hung database cannot pin the room. Keep it below the client's own
// ranked-result wait.
const FORFEIT_SETTLE_MS = 6000;

// Matchmaking.
const QUEUE_MODES = { quick: "quick", ranked: "ranked" };
const QUEUE_TIMEOUT_MS = 3 * 60 * 1000;         // give up after this long
const QUEUE_TICK_MS = 1000;                     // widening windows + timeouts
const ELO_WINDOW_START = 100;                   // ± rating gap at second 0
const ELO_WINDOW_STEP = 50;                     // added per step
const ELO_WINDOW_STEP_MS = 5000;                // one step per this much waiting
const ELO_WINDOW_MAX = 400;                     // cap (reached after 30 s)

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
    "queue:join":      { max: 3,  perMs: 10000 },
    "queue:leave":     { max: 5,  perMs: 10000 },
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
        this.resultRecipients = [null, null];   // seat → socket id that gets a ranked-result while a forfeited room is closing
        this.savePromise = null;                // resolves (never rejects) when record_match + update_elo have finished
        this.closing = false;                   // forfeited: held open until the save is done, then closed
        this.gameSessionId = options.gameSessionId || null;  // Arcade Hub session (null = room-code room)
        this.queued = Boolean(options.queued);  // created by matchmaking: cannot be joined by code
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

// Room modes. "pvp" = unrated human match (friend room or Quick Play),
// "ranked" = rated human match (matchmaking only), "ai" = solo against the
// server AI. "pvp" and "ranked" share all the two-human room logic; only
// "ranked" touches ratings.
const RANKED_MODE = "ranked";

function isPvpMode(mode) {
    return mode === "pvp" || mode === RANKED_MODE;
}

// True while a match has started and has not finished. Only such a match
// can be forfeited.
function matchIsLive(room) {
    return Boolean(room.game) && room.game.phase !== "idle" && room.game.phase !== "over";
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
// RATING LOOKUP (ranked queue)
// =====================================

// Reads a player's rating from profiles.elo_rating with the service-role key.
// The client never supplies a rating. Throws on any failure: the caller must
// then refuse the queue join (fail closed) instead of guessing a rating.
async function fetchPlayerRating(userId) {
    const base = (process.env.SUPABASE_URL || "").replace(/\/+$/, "");
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY || "";

    if (!base || !key) {
        throw new Error("SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are not set.");
    }

    const res = await fetch(
        `${base}/rest/v1/profiles?id=eq.${encodeURIComponent(userId)}&select=elo_rating`,
        {
            headers: { apikey: key, Authorization: `Bearer ${key}` },
            signal: AbortSignal.timeout(4000)
        }
    );

    if (!res.ok) {
        let detail = "";
        try { detail = (await res.text()).slice(0, 300); } catch { /* ignore */ }
        throw new Error(`Supabase responded with status ${res.status}${detail ? `: ${detail}` : ""}`);
    }

    const rows = await res.json();
    const rating = Array.isArray(rows) && rows[0] ? rows[0].elo_rating : null;

    if (!Number.isFinite(rating)) throw new Error("No rating found.");
    return rating;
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

// The queue payload is untrusted. Returns "quick" | "ranked" or null.
function parseQueueMode(payload) {
    const p = payload && typeof payload === "object" && !Array.isArray(payload) ? payload : {};
    return typeof p.mode === "string" && Object.hasOwn(QUEUE_MODES, p.mode) ? p.mode : null;
}

// The client's persistent per-tab id (what reconnect-room matches on).
function clientSessionId(socket) {
    const id = socket.handshake.auth && socket.handshake.auth.sessionId;
    return typeof id === "string" && id ? id : null;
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

    // Matchmaking queues. Entries: { socketId, userId, elo, joinedAt, socket }.
    // Kept sorted by joinedAt, oldest first.
    const queues = { quick: [], ranked: [] };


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

    // True if this account is in a match that has started and not finished
    // (including a seat that is only empty because its player is mid-refresh).
    function userHasActiveMatch(userId) {
        for (const room of rooms.values()) {
            if (!room.game || room.game.phase === "over") continue;
            if (room.userIds.includes(userId)) return true;
        }
        return false;
    }

    function closeRoom(room) {
        room.clearTimer();
        room.clearAllGrace();
        room.resultRecipients = [null, null];       // nobody is left to receive a late ranked-result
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

        // A forfeited room is only waiting for its save. The survivor leaving
        // just ends that wait: no opponent-quit, nobody else is in there.
        if (room.closing) {
            finishForfeitRoom(room);
            return;
        }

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

    // Closes a room on the server's initiative (idle timeout, nobody left to
    // credit). Everyone still connected is told and returned to the menu using
    // the existing events. This is NOT a forfeit: nothing is saved.
    function destroyRoom(room, message) {
        // A forfeited room is closed by finishForfeitRoom, quietly: telling
        // the survivor "opponent-quit" would bury their victory screen.
        if (room.closing) {
            finishForfeitRoom(room);
            return;
        }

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


    // =====================================
    // FORFEITS
    // =====================================
    //
    // A human who leaves a live match loses it. These helpers sit in FRONT of
    // leaveRoom / destroyRoom: they decide whether a departure is a forfeit,
    // a void, or just a room closing, and only fall through to the old
    // behaviour when there is no live human match to lose.

    // Takes ONE seat out of the room: forgets its socket id and detaches the
    // socket (if it is still connected and still pointing at this room).
    function unseat(room, seat) {
        const id = room.sockets[seat];
        room.sockets[seat] = null;
        if (!id) return;

        const member = gameIo.sockets.get(id);
        if (!member) return;

        if (member.data.roomCode === room.code) member.data.roomCode = null;
        member.leave(room.code);
    }

    function unseatAll(room) {
        unseat(room, 0);
        unseat(room, 1);
    }

    // Closes a forfeited room once there is nothing left to wait for: detaches
    // whoever is still seated and removes the room. Idempotent. The settle
    // timer, the end of the save and the survivor leaving can all get here;
    // only the first call does anything.
    function finishForfeitRoom(room) {
        if (rooms.get(room.code) !== room) return;
        unseatAll(room);
        closeRoom(room);
    }

    // Ends a live human match with `forfeitingSeat` as the loser.
    // Returns true if it handled the room (forfeited, or silently closed an
    // AI room), false if there was nothing to forfeit (caller falls back to
    // closing the room the old way; nothing is saved).
    //
    // Order matters:
    //   1. the engine ends the match (phase "over", winner = other seat)
    //   2. the survivor's socket id is snapshotted
    //   3. the forfeiter is detached, so the final broadcast reaches only
    //      the survivor (a stale update must never hit a client that has
    //      already moved on to another room)
    //   4. saveIfOver starts record_match and, if ranked, update_elo, and
    //      hands back a promise for the whole chain
    //   5. the survivor gets the final game-update + "opponent-forfeit"
    //   6. the survivor stays SEATED and the room stays open (room.closing)
    //      until that promise settles, or FORFEIT_SETTLE_MS passes. That is
    //      what lets "ranked-result" reach them. Only then is the room closed.
    //      The survivor is NOT sent "opponent-quit": that would bury the
    //      victory screen.
    //
    // Closing the room never cancels the database writes (saveIfOver
    // snapshots everything it needs); it only decides whether the survivor is
    // still reachable when they finish.
    function handleForfeit(room, forfeitingSeat, reason) {
        if (!matchIsLive(room)) return false;
        if (forfeitingSeat !== 0 && forfeitingSeat !== 1) return false;

        // Solo match: nobody to credit and nothing to rate. Close silently.
        if (room.mode === "ai") {
            unseatAll(room);
            closeRoom(room);
            return true;
        }

        const survivorSeat = 1 - forfeitingSeat;
        const survivorId = room.sockets[survivorSeat];

        room.isSaved = false;       // a live match has never been saved; make sure the save runs

        const result = room.game.forfeit(forfeitingSeat, reason);
        if (!result.ok) {
            console.warn("[room]", room.code, "forfeit refused:", result.error);
            return false;
        }

        room.clearTimer();          // no pending game.step() may fire on a finished match
        room.clearAllGrace();

        // Only the survivor gets a ranked-result: the forfeiter has already
        // left and a late badge would just linger on their menu.
        room.resultRecipients = [null, null];
        room.resultRecipients[survivorSeat] = survivorId || null;

        unseat(room, forfeitingSeat);
        room.sessionIds[forfeitingSeat] = null;     // the forfeiter cannot reclaim the seat

        // With nobody connected to wait for there is no reason to hold the
        // room open (the save below carries on without it).
        room.closing = Boolean(survivorId);

        const settled = saveIfOver(room);   // record_match → (ranked) update_elo
        broadcast(room);                    // final snapshot + forfeit / match-end events

        console.log(
            "[room]", room.code, "forfeit:",
            "seat", forfeitingSeat, "left (" + reason + "),",
            "seat", survivorSeat, "wins"
        );

        if (!survivorId) {
            finishForfeitRoom(room);
            return true;
        }

        gameIo.to(survivorId).emit("opponent-forfeit", { reason });

        // Close once the save (and the ranked-result that rides on it) is
        // done, or when the timeout fires, whichever comes first.
        let timer = null;
        const timeout = new Promise(resolve => {
            timer = setTimeout(() => {
                console.warn("[room]", room.code, "save still pending after", FORFEIT_SETTLE_MS, "ms, closing anyway");
                resolve();
            }, FORFEIT_SETTLE_MS);
        });

        Promise.race([settled, timeout])
            .catch(err => console.error("[room]", room.code, "forfeit settle failed:", err))
            .finally(() => {
                clearTimeout(timer);
                finishForfeitRoom(room);
            });

        return true;
    }

    // A player leaves their current room on purpose (or by starting
    // something else). A live human match is forfeited; anything else is
    // the old leaveRoom behaviour.
    function leaveOrForfeit(socket, reason = "quit") {
        const room = roomOf(socket);

        if (room && isPvpMode(room.mode) && matchIsLive(room)) {
            const seat = room.seatOf(socket.id);
            if (seat !== -1 && handleForfeit(room, seat, reason)) return;
        }

        leaveRoom(socket, "opponent-quit");
    }

    // A seat is gone for good (grace period over, or a drop with no session
    // id to reconnect with). Decides what that means for the room.
    function abandonSeat(room, seat, reason) {
        // No live human match: nothing to forfeit. Close like before.
        if (room.mode === "ai" || !matchIsLive(room)) {
            destroyRoom(room, "Opponent disconnected.");
            return;
        }

        // Both players are gone: a mutual drop must not hand out a win or
        // move anybody's rating. The match is voided.
        if (!room.sockets[1 - seat]) {
            console.log("[room]", room.code, "both seats empty, voiding match");
            destroyRoom(room, "Both players disconnected.");
            return;
        }

        if (!handleForfeit(room, seat, reason)) {
            destroyRoom(room, "Opponent disconnected.");
        }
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

            console.log("[room]", room.code, "seat", seat, "did not return");
            abandonSeat(room, seat, "timeout");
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
            if (room.closing) continue;             // a forfeit is already closing it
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
        room.savePromise = null;
        room.rankedResults = [null, null];
        room.resultRecipients = [null, null];
        room.touch();

        room.game = new NumeraGame();
        room.game.start();

        console.log("[room]", room.code, "match started");

        broadcast(room);
        scheduleNext(room);
    }

    // Records the match once, the first time it is seen to be over.
    //
    // Returns a promise for the whole chain (record_match, then update_elo for
    // a ranked match). It NEVER rejects and resolves only after both writes
    // have finished and any ranked-result has been sent, so a caller may await
    // it before closing the room. Called again for a match that is already
    // being saved (or was saved), it returns the same promise. Existing
    // callers that ignore the return value behave exactly as before.
    function saveIfOver(room) {
        if (!room.game || room.game.phase !== "over") return Promise.resolve();
        if (room.isSaved) return room.savePromise || Promise.resolve();

        room.isSaved = true;

        // Snapshot now: a rematch can replace room.game (or downgrade
        // room.mode) while we wait for the database.
        const game = room.game;
        const userIds = [...room.userIds];
        const rated = room.mode === RANKED_MODE;

        const chain = saveMatchToDatabase(room)
            .then((saved) => {
                // Ratings only move for a match that was actually recorded.
                if (saved && rated) {
                    return applyRankedElo(room, game, userIds);
                }
            })
            .catch((err) => console.error("[elo] unexpected failure:", err));

        room.savePromise = chain;
        return chain;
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
                }),
                signal: AbortSignal.timeout(5000)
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
    // After a forfeit the forfeiter is unseated but the survivor stays seated
    // until the save has finished, so the result reaches them through
    // room.sockets. resultRecipients is only a fallback.
    function sendRankedResult(room, seat, result) {
        const payload = result || room.rankedResults[seat];
        const socketId = room.sockets[seat] || room.resultRecipients[seat];
        if (!payload || !socketId) return;
        gameIo.to(socketId).emit("ranked-result", payload);
    }


    // =====================================
    // MATCHMAKING QUEUES (Quick Play / Ranked)
    // =====================================
    //
    // Everything below is synchronous after the (ranked) rating lookup, so a
    // pairing and the room it creates can never interleave with another event.

    // One format for every [queue] line:
    //   [queue] <EVENT>  mode=<mode>  socket=<id>  user=<uid|guest>  <context>
    function queueLog(event, mode, socket, context) {
        console.log(
            `[queue] ${event}  mode=${mode || "-"}  socket=${socket ? socket.id : "-"}  ` +
            `user=${(socket && socket.data && socket.data.userId) || "guest"}` +
            (context ? `  ${context}` : "")
        );
    }

    // Which queue this socket is in (or is still joining), or "-".
    function queueModeOf(socket) {
        for (const name of Object.keys(queues)) {
            if (queues[name].some(entry => entry.socketId === socket.id)) return name;
        }
        return socket.data.queueJoining && socket.data.queueJoinMode
            ? socket.data.queueJoinMode
            : "-";
    }

    // `mode` is passed when the caller knows it (a join that never reached
    // the queue); otherwise it is looked up.
    function queueError(socket, reason, mode) {
        queueLog("ERROR", mode || queueModeOf(socket), socket, `reason=${reason}`);
        socket.emit("queue:error", reason);
    }

    function inQueue(socketId) {
        return (
            queues.quick.some(entry => entry.socketId === socketId) ||
            queues.ranked.some(entry => entry.socketId === socketId)
        );
    }

    // True while this socket is in a queue or still waiting on its ranked
    // rating lookup. Starting anything else must not silently cancel that:
    // it is refused instead and the player cancels explicitly (queue:leave).
    function isSearching(socket) {
        return Boolean(socket.data.queueJoining) || inQueue(socket.id);
    }

    function rejectIfSearching(socket) {
        if (!isSearching(socket)) return false;
        queueError(socket, "already_queued");
        return true;
    }

    // Keeps the queue ordered oldest-first, including for a requeued survivor
    // (which keeps its original joinedAt, so it does not lose its place).
    function enqueue(name, entry) {
        const queue = queues[name];
        queue.push(entry);
        queue.sort((a, b) => a.joinedAt - b.joinedAt);
    }

    function removeEntry(name, entry) {
        const index = queues[name].indexOf(entry);
        if (index !== -1) queues[name].splice(index, 1);
    }

    // Removes a socket from whichever queue holds it. Returns the entry or null.
    function removeFromQueues(socketId) {
        for (const name of Object.keys(queues)) {
            const index = queues[name].findIndex(entry => entry.socketId === socketId);
            if (index !== -1) return queues[name].splice(index, 1)[0];
        }
        return null;
    }

    // Used by join-session (a hub game session replaces any search): the
    // socket must not stay in a queue and get paired behind its back. Friend
    // rooms and AI matches do NOT use this: they are refused while searching.
    function dequeueSocket(socket) {
        const mode = queueModeOf(socket);

        if (removeFromQueues(socket.id)) {
            queueLog("LEAVE", mode, socket, `wasIn=yes  via=join-session  quick=${queues.quick.length}  ranked=${queues.ranked.length}`);
            socket.emit("queue:left");
        }
    }

    // Cancels a queue:join that is still awaiting the ranked rating lookup, so
    // entering a hub session cannot leave a spurious "already_in_match"
    // error to fire when the lookup resolves.
    function cancelPendingQueueJoin(socket) {
        socket.data.queueToken = (socket.data.queueToken || 0) + 1;
        socket.data.queueJoining = false;
    }

    // A queue entry is only worth pairing while its socket is still connected
    // and has not been put into a room some other way.
    function entryIsLive(entry) {
        const socket = gameIo.sockets.get(entry.socketId);
        return Boolean(socket) && socket.connected && !socket.data.roomCode;
    }

    function eloWindow(entry, now) {
        const steps = Math.floor((now - entry.joinedAt) / ELO_WINDOW_STEP_MS);
        return Math.min(ELO_WINDOW_MAX, ELO_WINDOW_START + ELO_WINDOW_STEP * steps);
    }

    // The best opponent for `entry`, or null. The same account is always
    // skipped silently (no error: telling someone that the other entry is
    // their own second tab would leak information).
    function findOpponent(name, entry, now) {
        let best = null;
        let bestGap = Infinity;

        for (const other of queues[name]) {
            if (other === entry) continue;
            if (!entryIsLive(other)) continue;
            if (entry.userId && other.userId === entry.userId) continue;

            // Quick Play ignores rating: the longest-waiting other player.
            if (name === "quick") return other;

            const gap = Math.abs(entry.elo - other.elo);
            const allowed = Math.max(eloWindow(entry, now), eloWindow(other, now));
            if (gap > allowed) continue;

            // Strictly closer wins; on a tie the older entry (earlier in the
            // queue) is kept.
            if (gap < bestGap) {
                best = other;
                bestGap = gap;
            }
        }

        return best;
    }

    // Puts a surviving entry back in its queue, keeping its original joinedAt,
    // and (when notify is true) tells the client so it reopens its overlay.
    function requeueEntry(name, entry, notify) {
        if (!entryIsLive(entry)) return;

        enqueue(name, entry);

        if (notify) {
            entry.socket.emit("queue:requeued", {
                mode: name,
                waitedMs: Date.now() - entry.joinedAt
            });
        }
    }

    // Turns two queue entries into a room and starts the match.
    // Returns true when the queue made progress, false when pairing should
    // stop for now (server busy, or setup failed; the next tick retries).
    //
    // Order matters: everything that can fail happens first, and match:found
    // is only sent once the room exists and both players are seated in it.
    function spawnQueuedMatch(name, a, b) {
        removeEntry(name, a);
        removeEntry(name, b);

        // Either player may have dropped between the scan and now. The
        // survivor keeps their place and is told they are queued again;
        // nobody gets match:found.
        const aLive = entryIsLive(a);
        const bLive = entryIsLive(b);

        if (!aLive || !bLive) {
            if (aLive) requeueEntry(name, a, true);
            if (bLive) requeueEntry(name, b, true);
            return true;
        }

        if (roomCapacityError(false)) {
            enqueue(name, a);
            enqueue(name, b);
            return false;
        }

        // Random seats: the host seat should not always go to whoever
        // queued first.
        const seatOrder = crypto.randomInt(2) === 0 ? [a, b] : [b, a];

        // "ranked" is THE flag that sends the finished match through
        // record_match → update_elo. Quick Play stays an unrated "pvp" room.
        const mode = name === "ranked" ? RANKED_MODE : "pvp";
        const code = newRoomCode();
        let room = null;

        try {
            room = new Room(code, seatOrder[0].socketId, mode, {
                hostUserId: seatOrder[0].userId,
                queued: true
            });
            room.sockets[1] = seatOrder[1].socketId;
            room.userIds[1] = seatOrder[1].userId;
            room.sessionIds[0] = clientSessionId(seatOrder[0].socket);
            room.sessionIds[1] = clientSessionId(seatOrder[1].socket);

            rooms.set(code, room);

            seatOrder.forEach(entry => {
                entry.socket.join(code);
                entry.socket.data.roomCode = code;
            });

            // A socket may have dropped during setup. Treat that exactly like
            // a drop before pairing.
            if (!seatOrder.every(entry => entry.socket.connected)) {
                throw new Error("a player disconnected during match setup");
            }
        } catch (err) {
            console.error("[queue] match setup failed:", err.message);

            // Tear down whatever was built, then give the survivors their
            // place back. No match:found has been sent to anyone.
            seatOrder.forEach(entry => {
                entry.socket.data.roomCode = null;
                entry.socket.leave(code);
            });
            if (room) closeRoom(room);

            seatOrder.forEach(entry => requeueEntry(name, entry, true));
            return false;
        }

        // Setup is done. room-joined goes to BOTH players first: it is what
        // makes the client store the room code (refresh recovery) and arm its
        // session. Only then match:found.
        seatOrder.forEach(entry => {
            entry.socket.emit("room-joined", { code, mode });
        });

        seatOrder.forEach((entry, seat) => {
            entry.socket.emit("match:found", {
                roomId: code,
                seat,
                mode: name,
                opponentElo: seatOrder[1 - seat].elo
            });
        });

        console.log(
            `[queue] MATCH mode=${name}  room=${code}  ` +
            `p0(user=${seatOrder[0].userId || "guest"},elo=${seatOrder[0].elo ?? "-"})  ` +
            `p1(user=${seatOrder[1].userId || "guest"},elo=${seatOrder[1].elo ?? "-"})`
        );

        try {
            startMatch(room);
        } catch (err) {
            console.error("[queue] startMatch failed:", err);
            destroyRoom(room, "Could not start the match.");
        }

        return true;
    }

    // Pairs everyone it can in one queue, longest-waiting player first.
    function pairQueue(name) {
        const now = Date.now();
        let progressed = true;

        while (progressed) {
            progressed = false;

            for (const entry of [...queues[name]]) {
                const opponent = findOpponent(name, entry, now);
                if (!opponent) continue;

                if (!spawnQueuedMatch(name, entry, opponent)) return;

                progressed = true;
                break;                              // the queue changed: rescan
            }
        }
    }

    // Once a second: forget dead entries, time out long waits, and pair
    // (ranked windows widen as time passes, so a quiet queue still moves).
    function queueTick() {
        try {
            const now = Date.now();

            for (const name of Object.keys(queues)) {
                queues[name] = queues[name].filter(entry => {
                    if (!entryIsLive(entry)) return false;

                    if (now - entry.joinedAt >= QUEUE_TIMEOUT_MS) {
                        queueError(entry.socket, "timeout");
                        return false;
                    }

                    return true;
                });
            }

            pairQueue("ranked");
            pairQueue("quick");

            // Heartbeat: one line per queue that has someone waiting, so an
            // idle server stays quiet. socket= / user= name the longest waiter.
            for (const name of Object.keys(queues)) {
                const oldest = queues[name][0];
                if (!oldest) continue;

                queueLog(
                    "TICK",
                    name,
                    oldest.socket,
                    `len=${queues[name].length}  oldestWaitMs=${now - oldest.joinedAt}`
                );
            }
        } catch (err) {
            console.error("[queue] tick failed:", err);
        }
    }

    const queueSweeper = setInterval(queueTick, QUEUE_TICK_MS);
    queueSweeper.unref();

    async function handleQueueJoin(socket, payload) {
        const name = parseQueueMode(payload);
        if (!name) return queueError(socket, "invalid_mode");

        if (socket.data.queueJoining || inQueue(socket.id)) {
            return queueError(socket, "already_queued", name);
        }

        const userId = socket.data.userId || null;

        // Ranked results are written to an account: guests and anonymous
        // sessions cannot play it. Quick Play allows guests.
        if (name === "ranked" && !rankedAllowed(socket)) {
            return queueError(socket, "auth_required", name);
        }

        // A match in progress is never abandoned by queueing again. A
        // finished one (end screen still open) or an unstarted lobby is left.
        // (A live match is refused just above, so this can never be a forfeit.)
        const current = roomOf(socket);
        if (current && current.game && current.game.phase !== "over") {
            return queueError(socket, "already_in_match", name);
        }
        if (userId && userHasActiveMatch(userId)) {
            return queueError(socket, "already_in_match", name);
        }
        if (current) leaveRoom(socket, "opponent-quit");

        socket.data.queueJoining = true;
        socket.data.queueJoinMode = name;
        const token = socket.data.queueToken = (socket.data.queueToken || 0) + 1;

        // The rating always comes from the database, never from the client.
        let elo = null;
        try {
            if (name === "ranked") elo = await fetchPlayerRating(userId);
        } catch (err) {
            if (socket.data.queueToken === token) socket.data.queueJoining = false;
            console.error("[queue] rating lookup failed for", userId, "-", err.message);
            return queueError(socket, "rating_unavailable", name);
        }

        // The player may have cancelled or left while we were asking.
        if (socket.data.queueToken !== token) return;
        socket.data.queueJoining = false;
        if (socket.disconnected) return;

        if (socket.data.roomCode || inQueue(socket.id)) {
            return queueError(socket, "already_in_match", name);
        }

        const entry = {
            socketId: socket.id,
            userId,
            elo,
            joinedAt: Date.now(),
            socket
        };

        enqueue(name, entry);
        socket.emit("queue:joined", { waitedMs: 0 });
        console.log(
            `[queue] JOIN  mode=${name}  socket=${socket.id}  user=${userId || "guest"}  elo=${elo === null ? "-" : elo}  queueLen=${queues[name].length}`
        );

        pairQueue(name);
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
        //
        // Friend rooms are always unrated. (Ranked used to be creatable here,
        // which let two friends farm rating by code. Ranked now only comes
        // from the matchmaking queue.)

        socket.on("create-room", safe(socket, "create-room", () => {
            if (rejectIfSearching(socket)) return;

            if (!pvpAllowed(socket)) {
                return socket.emit("error-message", "Please log in to play against other players.");
            }

            leaveOrForfeit(socket);

            const capacityError = roomCapacityError(false);
            if (capacityError) return socket.emit("error-message", capacityError);

            const code = newRoomCode();
            const room = new Room(code, socket.id, "pvp", { hostUserId: socket.data.userId });
            room.sessionIds[0] = socket.handshake.auth.sessionId || null;

            rooms.set(code, room);
            socket.join(code);
            socket.data.roomCode = code;

            socket.emit("room-created", { code, mode: "pvp" });
            console.log("[room]", code, "pvp room created by", socket.id);
        }));

        // ── join-room ────────────────────────────────────────

        socket.on("join-room", safe(socket, "join-room", (rawCode) => {
            if (rejectIfSearching(socket)) return;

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

            // Session rooms are seated from the Supabase roster only, and
            // matchmaking rooms only ever hold the two players the queue
            // paired. Neither can be entered by code.
            if (!room || room.closing || !isPvpMode(room.mode) || room.gameSessionId || room.queued) {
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

            leaveOrForfeit(socket);

            // Leaving can only close the player's OWN previous room, but be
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

            // A forfeited room is only waiting for its save: nobody may take
            // a seat in it any more.
            if (room.closing) {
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

            // This socket is joining THIS room; drop any other it was in
            // (a live match there is forfeited, not silently abandoned).
            if (socket.data.roomCode && socket.data.roomCode !== code) {
                leaveOrForfeit(socket);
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

            cancelPendingQueueJoin(socket);
            dequeueSocket(socket);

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

            // A forfeited room is only waiting for its save: treat the session
            // as finished (the same answer it gets a moment later).
            if (room.closing) {
                return denySession(socket, "session-finished", "This game session has already finished.");
            }

            // Every later arrival is checked against the roster saved on the room.
            const seat = room.userIds.indexOf(userId);
            if (seat === -1) {
                recordFailedJoin(ip, Date.now());
                console.log("[session]", sessionId, "refused non-participant", userId);
                return denySession(socket, "not-on-roster", "You are not part of this game session.");
            }

            // Leave any other room this socket is in (not this one). A live
            // match there is forfeited.
            if (socket.data.roomCode && socket.data.roomCode !== room.code) {
                leaveOrForfeit(socket);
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
            if (rejectIfSearching(socket)) return;

            leaveOrForfeit(socket);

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

        // ── queue:join / queue:leave (matchmaking) ──────────
        //
        // queue:join is async (a ranked join reads the rating from the
        // database first), so it is not wrapped in safe(): the promise
        // rejection is caught here instead.

        socket.on("queue:join", (payload) => {
            handleQueueJoin(socket, payload).catch((err) => {
                console.error('[numera] "queue:join" handler failed:', err);
                socket.data.queueJoining = false;
                queueError(socket, "server_error");
            });
        });

        socket.on("queue:leave", safe(socket, "queue:leave", () => {
            const mode = queueModeOf(socket);

            // Also cancels a join that is still waiting for the rating lookup.
            socket.data.queueToken = (socket.data.queueToken || 0) + 1;
            socket.data.queueJoining = false;

            const removed = removeFromQueues(socket.id);
            socket.emit("queue:left");
            queueLog(
                "LEAVE",
                mode,
                socket,
                `wasIn=${removed ? "yes" : "no"}  quick=${queues.quick.length}  ranked=${queues.ranked.length}`
            );
        }));

        // ── start-match ──────────────────────────────────────

        socket.on("start-match", safe(socket, "start-match", () => {
            const room = roomOf(socket);
            if (!room) return;

            cancelPendingQueueJoin(socket);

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
            if (!room || !room.game || room.closing) return;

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
            if (!room || room.closing || !room.game || room.game.phase !== "over") return;

            if (room.mode === "ai") {
                return startMatch(room);
            }

            const seat = room.seatOf(socket.id);
            if (seat === -1) return;

            room.touch();
            room.rematchVotes.add(seat);

            if (room.rematchVotes.size === 2) {
                // A rated pairing is not replayed for rating: the same two
                // players could otherwise trade wins back and forth. The
                // replay is a normal unrated match; to play ranked again,
                // both players queue again. (Delete this line to allow
                // rated rematches.)
                if (room.mode === RANKED_MODE) room.mode = "pvp";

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

        // ── leave-room ───────────────────────────────────────
        //
        // Quitting a LIVE human match is a forfeit: the survivor wins, the
        // match is saved and (ranked) Elo moves. Quitting a lobby, a finished
        // match or an AI match just closes the room as before.

        socket.on("leave-room", safe(socket, "leave-room", () => {
            leaveOrForfeit(socket, "quit");
        }));

        // ── disconnect (starts the refresh grace period) ────

        socket.on("disconnect", () => {
            console.log("[-]", socket.id);

            // A queued player who drops is simply forgotten: no event, and
            // the other entries are untouched and stay queued.
            const dropMode = queueModeOf(socket);
            const removedOnDisconnect = removeFromQueues(socket.id);
            if (removedOnDisconnect) {
                queueLog(
                    "DROP",
                    dropMode,
                    socket,
                    `quick=${queues.quick.length}  ranked=${queues.ranked.length}`
                );
            }

            const room = roomOf(socket);
            if (!room) return;

            // A socket that was already replaced by a reconnect (or removed
            // by leaveRoom) no longer owns a seat: nothing to do.
            const seat = room.seatOf(socket.id);
            if (seat === -1) return;

            // A forfeited room waiting for its save: the survivor dropping
            // (often the client closing its socket after the result) means
            // there is nothing left to wait for. No grace period, no events.
            if (room.closing) {
                socket.data.roomCode = null;
                finishForfeitRoom(room);
                return;
            }

            room.sockets[seat] = null;
            socket.data.roomCode = null;

            // No session id means this player could never reconnect, so
            // there is nothing to wait for: decide now. A live human match is
            // forfeited (or voided if the opponent is gone too); anything
            // else closes like before. (No "peer-disconnect" first: the room
            // is closing, so a "waiting for them to rejoin" toast would lie.)
            if (!room.sessionIds[seat]) {
                abandonSeat(room, seat, "disconnect");
                return;
            }

            const otherId = room.sockets[1 - seat];
            if (otherId) {
                gameIo.to(otherId).emit("peer-disconnect");
            }

            // Give the player RECONNECT_GRACE_MS to refresh / reconnect.
            startGrace(room, seat);
        });
    });
}