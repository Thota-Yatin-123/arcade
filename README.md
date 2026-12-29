# ARCADE

A browser-based game hub featuring original games, online multiplayer, matchmaking, player accounts, and moderation tools. Built with vanilla HTML, CSS and JavaScript on the frontend, with a Node.js and Socket.IO backend.

**Live site:** https://arcade-wqg2.onrender.com

ARCADE is designed as a shared home for independently built games. The hub handles navigation and account features, while each real-time multiplayer game runs in its own server module and Socket.IO namespace.

## Games

### Numera — Strategy · Card game

A turn-based mathematical combat game where players combine numeral and operator cards to attack, defend, heal, and use special effects.

- Play solo against the server-side AI, or compete against other players.
- Choose from three AI personalities: **Lyapunov** (Aggressor), **Zeno** (Defender), and **The Supremum** (Tactician).
- Three AI difficulty levels, with the highest level using deeper move evaluation and damage simulation.
- Quick Play matchmaking, Ranked matchmaking, private friend rooms, and supported Arcade game sessions.
- Reconnect support, rematches, match statistics, and ranked rating updates.

### Flashpoint — Reflex · Multiplayer

A fast-paced reaction game for 2–4 players. Watch the board, follow the active rule, and tap the right tiles before your opponents.

- **Quick Play** uses the classic rotating rule set.
- **Total Chaos** adds changing rules and modifiers, including Speed Demon, Double Points, and Stampede.
- Sixteen-tile board, timed matches, live score updates, matchmaking, and rematches.
- Can also be launched from a supported Arcade Hub room.

### UNSENT — Mystery · Forensic

A single-player investigation experience presented as a simulated desktop. Explore files, messages, photos, and other evidence to piece together a case.

- Interact with a fictional workstation and its apps and documents.
- Collect evidence and uncover the story through the material you discover.
- Progress and selected desktop state are saved in the browser's local storage.

## Hub features

- Account creation and sign-in through Supabase Auth.
- Player profiles, match history, and game statistics.
- Friends and room features in the Arcade hub.
- Notifications and bug-report submission.
- Admin tools for reviewing reports and moderating accounts.
- Theme preferences and a responsive interface, including mobile navigation.
- Progressive Web App manifest and service worker support.

Some features require the corresponding Supabase database schema, policies, and database functions to be configured.

## Technology

| Area | Technologies |
| --- | --- |
| Frontend | HTML, CSS, vanilla JavaScript |
| Backend | Node.js 18+, Express |
| Real-time multiplayer | Socket.IO |
| Authentication and database | Supabase Auth, PostgreSQL, Row Level Security |
| Deployment | Node.js hosting (live deployment currently hosted on Render) |

## Architecture

The repository uses a small **Game Module Interface** to keep multiplayer games separate while sharing one Express and Socket.IO server.

- `server.js` serves the static frontend and mounts the game modules.
- `Numera/server/` contains Numera's game rules, room and socket handling, AI engine, and AI personalities.
- `Flashpoint/server/` contains Flashpoint's multiplayer server logic.
- `public/` contains the hub and browser assets for Numera, Flashpoint, and UNSENT.

Each multiplayer module exports an ID, display name, Socket.IO namespace, and initialization function. The server validates the module definitions and attaches authentication and connection controls to each namespace.

### Server-authoritative multiplayer

For Numera and Flashpoint, the server owns the authoritative match state. Clients send player actions and render the updates they receive; they do not decide match outcomes. Numera also sends player-specific state views so an opponent's private hand is not exposed.

### Authentication and security

- Signed-in Socket.IO users are authenticated using Supabase access tokens. Guest connections are also supported for game modes that permit them; Ranked Numera matchmaking requires a signed-in, non-anonymous account.
- The server supports Supabase JWT signing keys through its JWKS endpoint and can optionally verify legacy HS256 tokens when configured with `SUPABASE_JWT_SECRET`.
- Production WebSocket connections are restricted to the live site origin by default; custom domains can be configured with `ALLOWED_ORIGINS`. Per-IP connection limits, payload limits, and security response headers are also enforced.
- Supabase Row Level Security and database-side controls are part of the data-security model. They must be configured in the Supabase project; they are not created by `npm install`.

## Run locally

### Prerequisites

- Node.js 18 or newer
- npm
- A Supabase project configured with the database schema and policies expected by this application

### 1. Clone the repository

```bash
git clone https://github.com/Thota-Yatin-123/Arcade.git
cd Arcade
npm install
```

### 2. Configure Supabase

The browser client is configured in `public/auth.js`. For your own deployment, set its Supabase project URL and publishable/anon key to values from your Supabase project.

Copy `.env.example` to `.env` in the repository root and fill in the server-side values:

```env
PORT=3000
SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
SUPABASE_SERVICE_ROLE_KEY=YOUR_SERVICE_ROLE_KEY
ALLOWED_ORIGINS=http://localhost:3000
TRUST_PROXY_HOPS=0
MAX_CONNECTIONS_PER_IP=20
```

Keep `SUPABASE_SERVICE_ROLE_KEY` private. It is a server-side credential: do not put it in frontend files, commit it, or expose it to browsers. The `.env.example` file contains placeholders only; keep your real `.env` untracked.

In production, the server allows the live Render site (`https://arcade-wqg2.onrender.com`) by default. If you deploy behind a custom domain, set `ALLOWED_ORIGINS` to a comma-separated list of exact trusted origins, including the scheme (for example, `https://arcade.example.com`). Do not use `*`. Local development can use `http://localhost:3000`.

When `SUPABASE_URL` is set, the server derives the Supabase JWKS endpoint and issuer from it. If your project uses a custom JWKS endpoint, set `SUPABASE_JWKS_URL`. `SUPABASE_JWT_SECRET` is only needed if you intentionally need to accept legacy HS256 tokens.

The server uses the service-role key for privileged operations such as ban checks, Game Session roster validation, match persistence, and ranked rating updates. Without the required Supabase configuration, some of those features will be unavailable; Game Session joins are refused when the server cannot validate the session roster.

> **Database setup:** This repository does not include a complete Supabase SQL migration. A working deployment needs the tables, Row Level Security policies, triggers, and database functions expected by the frontend and server. These include profile, friendship, notification, report, match, match-participant, and session-participant data, plus functions such as `get_my_match_history`, `record_match`, and `update_elo`. Configure the schema and permissions for your own project before expecting account, social, moderation, match-history, or ranked features to work.

### 3. Start the server

```bash
npm start
```

Open http://localhost:3000 in your browser. The server also exposes a simple health endpoint at http://localhost:3000/health.

## Project structure

```text
Arcade/
├── server.js
├── package.json
├── Numera/
│   └── server/
│       ├── numera-engine.js
│       ├── numera-sockets.js
│       ├── ai-engine.js
│       ├── aggressor.js
│       ├── defender.js
│       └── tactician.js
├── Flashpoint/
│   └── server/
│       └── flashpoint-sockets.js
└── public/
    ├── index.html
    ├── main.js
    ├── auth.js
    ├── style.css
    ├── Numera/
    ├── Flashpoint/
    └── Unsent/
```

## Development notes

- The root `package.json` currently provides a `start` script; it does not define a test or build script.
- The multiplayer game logic is kept on the server. Changes to game rules should be made in the relevant server module as well as reflected in its client UI where needed.
- Never commit `.env` files or service-role credentials.

## License

No license file is currently included in this repository. Unless a license is added, the default copyright rules apply and reuse is not automatically permitted.
