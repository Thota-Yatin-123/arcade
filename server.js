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
// =====================================

"use strict";

const express = require("express");
const fs = require("fs");
const http = require("http");
const path = require("path");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const jwt = require("jsonwebtoken");

// PASTE YOUR LEGACY JWT SECRET HERE
const SUPABASE_JWT_SECRET = "HTI9ZZHYn9bdGc2hyiU8TQtWY4kmcWouI9eBHZv3rlWAPWQdmOewiS7guHwrBS2l63BEFCNZbSTC0u7pXrXJ0w==";

// SECURE SOCKET CONNECTION
io.use((socket, next) => {
    const token = socket.handshake.auth.token;
    
    // Allow connection if no token (for guests playing AI)
    if (!token) {
        return next(); 
    }

    // Verify the Supabase token
    jwt.verify(token, SUPABASE_JWT_SECRET, (err, decoded) => {
        if (err) {
            console.log("Invalid token:", err.message);
            return next(new Error("Invalid token."));
        }
        
        // Attach the user's ID to the socket
        socket.data.userId = decoded.sub; 
        next();
    });
});

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, "public");


// =====================================
// STATIC FILES
// =====================================

// Only the `public` folder is served, but server code must never be
// downloadable even if it ends up in there by mistake:
//   /server.js, /package.json, /package-lock.json, /node_modules/...
//   /<Game>/server/...   (engine, AI personalities, sockets)
const PRIVATE_PATHS = [
    /^\/server\.js$/i,
    /^\/package(-lock)?\.json$/i,
    /^\/node_modules(\/|$)/i,
    /^\/[^/]+\/server(\/|$)/i,
    // Block any file inside a "server" directory at any depth
    /\/server\//i,
    // Block dotfiles (like .env, .git)
    /^\/\./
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
app.use(express.static(PUBLIC_DIR));

// 3. API ROUTES
app.get("/health", (_req, res) => res.send("ok"));

console.log("Serving static files from:", PUBLIC_DIR);


// =====================================
// GAMES (Dynamic Loading)
// =====================================

const gameModules = [
    require("./Numera/server/numera-sockets")
    // Future games go here: require("./Game2/server/game2-sockets")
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

    // Global connection logging (can be expanded for cross-game features later)
    gameIo.on("connection", (socket) => {
        console.log(`[${game.id}] Player connected:`, socket.id);
    });

    // Initialize the game's specific logic
    game.init(gameIo);

    console.log(`[arcade] Mounted game: ${game.name} on namespace ${game.namespace}`);
});


// =====================================
// START
// =====================================

server.listen(PORT, () => {
    console.log(`Arcade server running on port ${PORT}`);
    // Tell the loading screen handler that the game is ready
    server.ready = true;
});