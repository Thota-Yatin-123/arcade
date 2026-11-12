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
//   └── Numera/server/
//       ├── numera-engine.js           game rules (pure)
//       ├── numera-sockets.js          rooms + AI driver, namespace "/numera"
//       └── ai-engine.js (+ personalities)
//
// To add a game: create <Game>/server/<game>-sockets.js exporting
// `(io) => { const gameIo = io.of("/<game>"); ... }`, then mount it below.
//
// =====================================

"use strict";

const express = require("express");
const http = require("http");
const path = require("path");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;


// =====================================
// STATIC FILES
// =====================================

// The site is served straight from this folder, so server code and
// dependency files must not be downloadable from it:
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
//    Now serving from a dedicated `public` folder is safer.
app.use(express.static(path.join(__dirname, 'public'))); // See note below

// 3. API ROUTES
app.get("/health", (_req, res) => res.send("ok"));

console.log("Serving static files from:", path.join(__dirname, 'public'));


// =====================================
// GAMES (one Socket.IO namespace each)
// =====================================

require("./Numera/server/numera-sockets")(io);


// =====================================
// START
// =====================================

server.listen(PORT, () => {
    console.log(`Arcade server running on port ${PORT}`);
    // Tell the loading screen handler that the game is ready
    server.ready = true;
});