// =====================================
// NUMERA — MULTIPLAYER RELAY SERVER
// =====================================

const express = require("express");
const http = require("http");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);
// Find the Arcade root by walking up until we find index.html.
function findArcadeRoot() {
    const candidates = [
        path.join(__dirname, "../../"), // Local (Numera/server -> Arcade)
        path.join(__dirname, ".."),     // PaaS (sometimes uploads only the server folder)
        path.join(__dirname, ".")       // Fallback
    ];
    for (const c of candidates) {
        if (fs.existsSync(path.join(c, "index.html"))) {
            return c;
        }
    }
    // If we can't find index.html, log a warning but don't crash
    console.warn("WARNING: Could not find index.html in expected paths.");
    return candidates[0];
}

const ROOT = findArcadeRoot();
console.log("Serving static files from:", ROOT);

app.use(express.static(ROOT));
app.get("/health", (_req, res) => res.send("ok"));

const ROOT = path.join(__dirname, "../../");
console.log("Serving static files from:", ROOT);

app.use(express.static(ROOT));
app.get("/health", (_req, res) => res.send("ok"));

const PORT = process.env.PORT || 3000;

// =====================================
// ROOMS
// =====================================

const rooms = new Map(); // code → { host, guest }

function makeCode() {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const bytes = crypto.randomBytes(6);
    let raw = "";
    for (let i = 0; i < 6; i++) raw += chars[bytes[i] % chars.length];
    return `NUM-${raw}`;
}

// =====================================
// SOCKET.IO
// =====================================

io.on("connection", (socket) => {
    console.log("[+]", socket.id);

    socket.on("create-room", () => {
        let code;
        do { code = makeCode(); } while (rooms.has(code));

        rooms.set(code, { host: socket.id, guest: null });
        socket.join(code);
        socket.data.roomCode = code;
        socket.data.role = "host";

        socket.emit("room-created", { code });
        console.log("[room]", code, "created by", socket.id);
    });

    socket.on("join-room", (code) => {
        const room = rooms.get(code);

        if (!room) return socket.emit("error-message", "Room not found.");
        if (room.guest) return socket.emit("error-message", "Room is full.");

        room.guest = socket.id;
        socket.join(code);
        socket.data.roomCode = code;
        socket.data.role = "guest";

        socket.emit("room-joined", { code });
        io.to(room.host).emit("peer-joined");
        console.log("[room]", code, "joined by", socket.id);
    });

    socket.on("relay", (msg) => {
        const code = socket.data.roomCode;
        if (!code) return;
        const room = rooms.get(code);
        if (!room) return;

        const target = socket.id === room.host ? room.guest : room.host;
        if (target) io.to(target).emit("relay", msg);
    });

    socket.on("disconnect", () => {
        console.log("[-]", socket.id);
        const code = socket.data.roomCode;
        if (!code) return;
        const room = rooms.get(code);
        if (!room) return;

        const other = socket.id === room.host ? room.guest : room.host;
        if (other) io.to(other).emit("peer-disconnect");

        rooms.delete(code);
        console.log("[room]", code, "closed");
    });
});

server.listen(PORT, () => {
    console.log(`Numera server running on port ${PORT}`);
});