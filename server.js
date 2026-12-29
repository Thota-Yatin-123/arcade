// =====================================
// ARCADE — SERVER ENTRY POINT
// =====================================
//
// One Express + Socket.IO server for the whole Arcade. It serves the hub and
// every game's static files, and mounts each game's realtime code on its own
// Socket.IO namespace, so several games share one instance without their
// events, rooms or sockets ever mixing.
//
//   arcade/
//   ├── server.js                      ← this file
//   ├── package.json
//   ├── public/                        everything the browser may download
//   │   ├── index.html, style.css, main.js   (the hub)
//   │   └── Numera/ numera.html, numera.css, numera.js, ...
//   └── Numera/server/                 never served
//       ├── numera-engine.js           game rules (pure)
//       ├── numera-sockets.js          Game Module: rooms + AI driver
//       └── ai-engine.js (+ personalities)
//
// GAME MODULE INTERFACE
// Every game's server file exports:
//
//     module.exports = {
//         id: "game2",              // unique short id
//         name: "Game 2",           // display name
//         namespace: "/game2",      // unique Socket.IO namespace
//         init: (gameIo) => { ... } // all of the game's realtime logic
//     };
//
// To add a game: create <Game>/server/<game>-sockets.js like that, then add
// one require() line to `gameModules` below.
//
// ENVIRONMENT VARIABLES (set these on your host, never in source code)
//
//   SUPABASE_URL          https://<project-ref>.supabase.co
//                         Enables verification of tokens signed with Supabase
//                         JWT Signing Keys (asymmetric, via the JWKS endpoint)
//                         and checks the token issuer.
//   SUPABASE_JWT_SECRET   Legacy shared JWT secret (HS256). Only needed while
//                         your project still signs with the legacy secret, or
//                         while old tokens are still alive during a migration.
//                         At least one of SUPABASE_URL / SUPABASE_JWT_SECRET
//                         is required.
//   SUPABASE_JWKS_URL     Optional override of the JWKS URL.
//   SUPABASE_SERVICE_ROLE_KEY
//                         Server-side only, never sent to a browser. Used for:
//                           - the ban check (profiles.is_banned), and
//                           - Game Sessions: reading the session_participants
//                             roster before a player is seated in a match.
//                         Without it (or SUPABASE_URL) Game Session joins are
//                         refused, while the room-code and AI modes keep
//                         working. See "GAME SESSIONS" below.
//   ALLOWED_ORIGINS       Optional comma-separated browser origin allow-list.
//                         Defaults to the live Render site in production.
//                         Set this explicitly when using a custom domain.
//   TRUST_PROXY_HOPS      How many reverse proxies sit in front of this server
//                         (default 1). Used to find the real client IP for
//                         per-IP limits. Use 0 if there is no proxy.
//   MAX_CONNECTIONS_PER_IP  Default 20.
//   NODE_ENV=production   Enables HSTS.
//
// =====================================

"use strict";

require("dotenv").config();

const crypto = require("crypto");
const express = require("express");
const fs = require("fs");
const http = require("http");
const jwt = require("jsonwebtoken");
const path = require("path");
const { Server } = require("socket.io");


// =====================================
// CONFIG
// =====================================

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, "public");
const IS_PROD = process.env.NODE_ENV === "production";

const SUPABASE_JWT_SECRET = process.env.SUPABASE_JWT_SECRET || "";
const SUPABASE_URL = (process.env.SUPABASE_URL || "").replace(/\/+$/, "");
const SUPABASE_JWKS_URL =
    process.env.SUPABASE_JWKS_URL ||
    (SUPABASE_URL ? `${SUPABASE_URL}/auth/v1/.well-known/jwks.json` : "");
const JWT_ISSUER = SUPABASE_URL ? `${SUPABASE_URL}/auth/v1` : null;

const configuredOrigins = (process.env.ALLOWED_ORIGINS || "")
    .split(",")
    .map(o => o.trim().replace(/\/+$/, "").toLowerCase())
    .filter(Boolean);

// Production is restricted to the deployed site by default. Custom domains
// should be added through ALLOWED_ORIGINS rather than opening this to all sites.
const ALLOWED_ORIGINS = configuredOrigins.length > 0
    ? configuredOrigins
    : (IS_PROD ? ["https://arcade-wqg2.onrender.com"] : []);

const parsedHops = Number.parseInt(process.env.TRUST_PROXY_HOPS ?? "1", 10);
const TRUST_PROXY_HOPS = Number.isFinite(parsedHops) && parsedHops >= 0 ? parsedHops : 1;

const parsedMaxConn = Number.parseInt(process.env.MAX_CONNECTIONS_PER_IP ?? "20", 10);
const MAX_CONNECTIONS_PER_IP = Number.isFinite(parsedMaxConn) && parsedMaxConn > 0 ? parsedMaxConn : 20;

const MAX_TOKEN_LENGTH = 4096;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "";

if (SUPABASE_URL && !SUPABASE_SERVICE_ROLE_KEY) {
    console.warn("[arcade] SUPABASE_SERVICE_ROLE_KEY is not set: the ban check is disabled.");
}

// Game Sessions (Arcade Hub rooms) are authorised against the Supabase roster.
// There is deliberately NO fallback: if the roster cannot be read, the game
// module refuses the player instead of letting them in unchecked.
if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    console.warn(
        "[arcade] SUPABASE_URL and/or SUPABASE_SERVICE_ROLE_KEY missing: " +
        "Game Session joins (numera.html?session=...) will be refused. " +
        "Room codes and AI matches are unaffected."
    );
}

// Refuse to start without any way to verify tokens: silently accepting
// everyone as a guest would hide a broken deployment.
if (!SUPABASE_JWT_SECRET && !SUPABASE_JWKS_URL) {
    throw new Error(
        "[arcade] No way to verify Supabase tokens. Set SUPABASE_URL (signing keys) " +
        "and/or SUPABASE_JWT_SECRET (legacy secret) in the environment."
    );
}

if (ALLOWED_ORIGINS.length === 0 && !IS_PROD) {
    console.warn("[arcade] ALLOWED_ORIGINS is not set: development WebSocket connections accept any website origin.");
}

const app = express();
const server = http.createServer(app);

app.disable("x-powered-by");


// =====================================
// SOCKET.IO SERVER
// =====================================

const io = new Server(server, {
    // Every payload in this game is tiny. The default is 1 MB per message.
    maxHttpBufferSize: 16 * 1024,
    // Drop half-open connections quickly.
    connectTimeout: 10000,
    // Browser clients must match the allow-list in production. Non-browser
    // clients without an Origin header remain supported; authentication and
    // per-IP/per-socket limits still apply to them.
    allowRequest: (req, callback) => {
        const origin = req.headers.origin;
        if (!origin) return callback(null, true);
        if (ALLOWED_ORIGINS.length === 0 && !IS_PROD) return callback(null, true);

        const ok = ALLOWED_ORIGINS.includes(String(origin).replace(/\/+$/, "").toLowerCase());
        callback(ok ? null : "Origin not allowed", ok);
    }
});


// =====================================
// AUTHENTICATION (Supabase JWT)
// =====================================
//
// IMPORTANT: Socket.IO middleware registered with io.use() only runs for the
// default "/" namespace. It is NOT inherited by namespaces such as "/numera".
// So the middleware below is attached to every game namespace explicitly
// (see "GAMES" further down).

// Which algorithms we accept. The token header never gets to choose a key
// type we did not configure.
const ALLOWED_ALGS = [];
if (SUPABASE_JWT_SECRET) ALLOWED_ALGS.push("HS256");
if (SUPABASE_JWKS_URL) ALLOWED_ALGS.push("ES256", "RS256");

// JWKS cache (public keys of Supabase JWT Signing Keys), by key id.
let jwksKeys = new Map();
let jwksLastAttempt = 0;
let jwksInflight = null;
const JWKS_MIN_REFETCH_MS = 60 * 1000;

function refreshJwks() {
    if (jwksInflight) return jwksInflight;

    jwksLastAttempt = Date.now();

    jwksInflight = (async () => {
        if (typeof fetch !== "function") {
            throw new Error("Node 18+ is required to fetch the Supabase JWKS.");
        }

        const res = await fetch(SUPABASE_JWKS_URL, { signal: AbortSignal.timeout(5000) });
        if (!res.ok) throw new Error(`JWKS fetch failed with status ${res.status}`);

        const body = await res.json();
        const next = new Map();

        for (const jwk of Array.isArray(body.keys) ? body.keys : []) {
            if (!jwk || typeof jwk.kid !== "string") continue;
            try {
                next.set(jwk.kid, crypto.createPublicKey({ key: jwk, format: "jwk" }));
            } catch {
                // skip keys we cannot parse
            }
        }

        jwksKeys = next;
    })().finally(() => {
        jwksInflight = null;
    });

    return jwksInflight;
}

// jsonwebtoken calls this to get the key for a token, based on its header.
function getVerificationKey(header, callback) {
    if (header.alg === "HS256") {
        if (!SUPABASE_JWT_SECRET) return callback(new Error("HS256 tokens are not accepted."));
        return callback(null, SUPABASE_JWT_SECRET);
    }

    if ((header.alg === "ES256" || header.alg === "RS256") && SUPABASE_JWKS_URL && typeof header.kid === "string") {
        const cached = jwksKeys.get(header.kid);
        if (cached) return callback(null, cached);

        // Unknown key id: maybe Supabase rotated keys. Refetch, but never more
        // than once a minute, so garbage tokens cannot make us hammer Supabase.
        if (Date.now() - jwksLastAttempt < JWKS_MIN_REFETCH_MS) {
            return callback(new Error("Unknown signing key."));
        }

        return refreshJwks()
            .then(() => {
                const key = jwksKeys.get(header.kid);
                callback(key ? null : new Error("Unknown signing key."), key);
            })
            .catch(err => callback(err));
    }

    callback(new Error("Unsupported token algorithm."));
}

function verifyAccessToken(token) {
    return new Promise((resolve, reject) => {
        const options = { algorithms: ALLOWED_ALGS, audience: "authenticated" };
        if (JWT_ISSUER) options.issuer = JWT_ISSUER;

        jwt.verify(token, getVerificationKey, options, (err, decoded) => {
            if (err) return reject(err);

            // The public anon key is also a validly signed JWT (role "anon",
            // no subject). Only real signed-in users get through.
            if (!decoded || decoded.role !== "authenticated" || typeof decoded.sub !== "string" || !decoded.sub) {
                return reject(new Error("Token is not a user session."));
            }

            resolve(decoded);
        });
    });
}

if (SUPABASE_JWKS_URL) {
    // Warm the cache; failures are fine, it retries when a token needs a key.
    refreshJwks().catch(err => console.warn("[arcade] Could not prefetch JWKS:", err.message));
}


// =====================================
// BAN CHECK (Supabase profiles.is_banned)
// =====================================

const banCache = new Map(); // userId -> { banned, at }
const BAN_CACHE_MS = 60 * 1000;

async function isUserBanned(userId) {
    if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) return false;

    const now = Date.now();
    const cached = banCache.get(userId);
    if (cached && now - cached.at < BAN_CACHE_MS) return cached.banned;

    try {
        const res = await fetch(
            `${SUPABASE_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(userId)}&select=is_banned`,
            {
                headers: {
                    apikey: SUPABASE_SERVICE_ROLE_KEY,
                    Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`
                },
                signal: AbortSignal.timeout(3000)
            }
        );
        if (!res.ok) throw new Error(`status ${res.status}`);
        const rows = await res.json();
        const banned = Array.isArray(rows) && rows[0] && rows[0].is_banned === true;
        banCache.set(userId, { banned, at: now });
        return banned;
    } catch (err) {
        console.warn("[auth] ban check failed, allowing (fail-open):", err.message);
        return false;
    }
}


// =====================================
// CLIENT IP + PER-IP CONNECTION CAP
// =====================================

function getClientIp(socket) {
    const direct = socket.handshake.address || "unknown";
    if (TRUST_PROXY_HOPS === 0) return direct;

    const header = socket.handshake.headers["x-forwarded-for"];
    if (typeof header !== "string") return direct;

    // Entries are appended by each proxy, so only the right-hand entries are
    // trustworthy. Count TRUST_PROXY_HOPS from the right.
    const parts = header.split(",").map(s => s.trim()).filter(Boolean);
    const index = parts.length - TRUST_PROXY_HOPS;
    return index >= 0 ? parts[index] : (parts[0] || direct);
}

const connectionsByIp = new Map();

// =====================================
// GAME SESSIONS (how they fit with auth)
// =====================================
//
// Two separate questions are answered in two separate places:
//
//   WHO are you?          authenticateSocket() below. It verifies the Supabase
//                         JWT from the handshake (auth.token) and sets
//                         socket.data.userId. Clients cannot set that field.
//
//   MAY you play this?    The game module's "join-session" handler. It reads
//                         the session_participants roster from Supabase with
//                         the service-role key and seats only listed users;
//                         everyone else is sent "session-denied" and
//                         disconnected.
//
// The middleware lets token-less sockets through as guests (they can still
// play the AI or use room codes). A guest can never pass "join-session",
// because a Game Session needs a userId that is on the roster.
//
// Do not put the session id in the handshake `auth` object under the name
// "sessionId": Numera already uses auth.sessionId for its reconnect id.

// Namespace middleware: IP cap + token verification.
async function authenticateSocket(socket, next) {
    const ip = getClientIp(socket);
    socket.data.ip = ip;

    if ((connectionsByIp.get(ip) || 0) >= MAX_CONNECTIONS_PER_IP) {
        return next(new Error("Too many connections."));
    }

    const token = socket.handshake.auth ? socket.handshake.auth.token : undefined;

    // No token: a guest. Guests may only do what the game modules allow them to.
    if (!token) {
        socket.data.userId = null;
        socket.data.isAnonymous = true;
        return next();
    }

    if (typeof token !== "string" || token.length > MAX_TOKEN_LENGTH) {
        return next(new Error("Invalid token."));
    }

    try {
        const decoded = await verifyAccessToken(token);
        socket.data.userId = decoded.sub;
        socket.data.isAnonymous = decoded.is_anonymous === true;

        if (await isUserBanned(decoded.sub)) {
            console.log("[auth] rejected banned user:", decoded.sub);
            return next(new Error("Account suspended."));
        }

        return next();
    } catch (err) {
        console.log("[auth] rejected token:", err.name, "-", err.message);
        return next(new Error(err.name === "TokenExpiredError" ? "Token expired." : "Invalid token."));
    }
}


// =====================================
// SECURITY HEADERS
// =====================================

app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "SAMEORIGIN");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    if (IS_PROD) res.setHeader("Strict-Transport-Security", "max-age=15552000");

    // The Content Security Policy
    // We allow 'unsafe-inline' for scripts ONLY because of the theme loader in the <head>.
    // We allow unpkg and jsdelivr for Lucide and Supabase.
    // We allow wss: and ws: for Socket.IO.
    const csp = [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline' https://unpkg.com https://cdn.jsdelivr.net",
        "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://unpkg.com https://cdn.jsdelivr.net wss://arcade-wqg2.onrender.com ws://localhost:3000",
        "img-src 'self' data:",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "media-src 'self'",
        "font-src 'self' https://fonts.gstatic.com data:",
        "frame-ancestors 'none'"
    ].join("; ");

    res.setHeader("Content-Security-Policy", csp);
    next();
});


// =====================================
// STATIC FILES
// =====================================

// Only the `public` folder is served, but server code must never be
// downloadable even if it ends up in there by mistake:
//   /server.js, /package.json, /package-lock.json, /node_modules/...
//   any "server" directory at any depth (engine, AI personalities, sockets)
//   any dotfile or dot-directory at any depth (.env, .git, ...)
const PRIVATE_PATHS = [
    /^\/server\.js$/i,
    /^\/package(-lock)?\.json$/i,
    /(^|\/)node_modules(\/|$)/i,
    /(^|\/)server(\/|$)/i,
    /(^|\/)\./,
    /\.(env|pem|key)$/i
];

// 1. SECURITY MIDDLEWARE: This runs FIRST for every request.
app.use((req, res, next) => {
    let requested;
    try {
        // Decode and normalise first, so /%73erver.js and /Numera/../server.js
        // are judged as what they really point at.
        requested = path.posix.normalize(decodeURIComponent(req.path));
    } catch {
        return res.status(400).end();
    }

    if (requested.includes("\0") || requested.includes("\\")) {
        return res.status(400).end();
    }

    // If the path matches any private pattern, block it immediately.
    if (PRIVATE_PATHS.some(pattern => pattern.test(requested))) {
        return res.status(404).end();
    }

    next();
});

// 2. STATIC FILE SERVING: Only runs if the security check above passed.
//    Served from the dedicated `public` folder (see the layout at the top).
//    If this folder is missing every page would 404, so say so loudly.
if (!fs.existsSync(PUBLIC_DIR)) {
    console.warn(`[arcade] WARNING: ${PUBLIC_DIR} does not exist, so no pages can be served.`);
    console.warn("[arcade] Put index.html, style.css, main.js and each game's client files in it.");
}
app.use(express.static(PUBLIC_DIR, { dotfiles: "ignore" }));

// 3. API ROUTES
app.get("/health", (_req, res) => res.send("ok"));

// 4. ERROR HANDLER: never leak stack traces to visitors.
app.use((err, _req, res, _next) => {
    console.error("[http] error:", err);
    res.status(500).end();
});

console.log("Serving static files from:", PUBLIC_DIR);


// =====================================
// GAMES (Dynamic Loading)
// =====================================

const gameModules = [
    require("./Numera/server/numera-sockets"),
    require("./Flashpoint/server/flashpoint-sockets")
];

// A broken module should stop the server at startup with a clear message,
// not surface later as a game that silently never connects.
const seenIds = new Set();
const seenNamespaces = new Set();

gameModules.forEach((game, index) => {
    const label = `gameModules[${index}]`;

    if (!game || typeof game !== "object") {
        throw new Error(`[arcade] ${label} did not export a game module object.`);
    }
    for (const key of ["id", "name", "namespace"]) {
        if (typeof game[key] !== "string" || game[key].trim() === "") {
            throw new Error(`[arcade] ${label} is missing a non-empty string "${key}".`);
        }
    }
    if (!game.namespace.startsWith("/") || game.namespace === "/") {
        throw new Error(`[arcade] ${label} namespace "${game.namespace}" must start with "/" and not be "/" itself.`);
    }
    if (typeof game.init !== "function") {
        throw new Error(`[arcade] ${label} (${game.id}) must export an init(gameIo) function.`);
    }
    if (seenIds.has(game.id)) {
        throw new Error(`[arcade] Duplicate game id "${game.id}".`);
    }
    if (seenNamespaces.has(game.namespace)) {
        throw new Error(`[arcade] Duplicate namespace "${game.namespace}".`);
    }
    seenIds.add(game.id);
    seenNamespaces.add(game.namespace);
});

gameModules.forEach((game) => {
    const gameIo = io.of(game.namespace);

    // Authentication + per-IP cap for THIS namespace. Without this line the
    // game namespace accepts anyone and socket.data.userId is never set.
    gameIo.use(authenticateSocket);

    // Global connection logging (can be expanded for cross-game features later)
    gameIo.on("connection", (socket) => {
        const ip = socket.data.ip;
        connectionsByIp.set(ip, (connectionsByIp.get(ip) || 0) + 1);

        socket.on("disconnect", () => {
            const left = (connectionsByIp.get(ip) || 1) - 1;
            if (left <= 0) connectionsByIp.delete(ip);
            else connectionsByIp.set(ip, left);
        });

        // The IP is logged so you can confirm TRUST_PROXY_HOPS is right: real
        // players should show DIFFERENT addresses here, not your proxy's.
        console.log(
            `[${game.id}] Player connected:`, socket.id,
            socket.data.userId ? "(signed in)" : "(guest)",
            "ip:", ip
        );
    });

    // Initialize the game's specific logic
    game.init(gameIo);

    console.log(`[arcade] Mounted game: ${game.name} on namespace ${game.namespace}`);
});

process.on("unhandledRejection", (reason) => {
    console.error("[arcade] Unhandled promise rejection:", reason);
});

process.on("SIGTERM", () => {
    console.log("[arcade] SIGTERM received, closing server");
    io.close();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
});


// =====================================
// START
// =====================================

server.listen(PORT, () => {
    console.log(`Arcade server running on port ${PORT}`);
});