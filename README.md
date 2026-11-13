# ARCADE 🎮

A multi-game browser-based platform built with Vanilla JS, Node.js, and Supabase. 

**Live Site:** [https://arcade-wqg2.onrender.com](https://arcade-wqg2.onrender.com)

ARCADE started as a host for a single math card game (**Numera**) and is evolving into a full gaming ecosystem. It features user accounts, moderation, bug tracking, and a modular backend designed to host multiple games simultaneously.

---

## 🛠 Tech Stack & Architecture
*   **Frontend:** Vanilla HTML, CSS, JavaScript (No frameworks, no React).
*   **Backend:** Node.js, Express, Socket.IO.
*   **Database & Auth:** Supabase (PostgreSQL).
*   **Architecture:** 
    *   **Game Module Interface (GMI):** The backend is modular. `server.js` dynamically mounts game namespaces (e.g., `/numera`), ensuring games never share state or events.
    *   **Server-Authoritative:** The backend owns the game state, decks, and logic. The client is a "dumb renderer" that sends intents and renders snapshots, making memory-editing or client-side cheating impossible.

---

## ✨ Key Features

### 1. Numera (Game #1)
*   A math-based strategy card game.
*   **AI Engine:** 3 personalities (Aggressor, Defender, Tactician) with 3 difficulty levels. (Level 3 uses exact state simulation).
*   **UI/UX:** Dynamic card dealing animations, floating damage text, and a radial math-pun emote system (Q.E.D., NaN, ÷0).

### 2. Security & Auth (v2.1a)
We recently completed a comprehensive two-phase full-stack security audit:
*   **JWT Authentication:** Socket.IO handshakes require a valid Supabase JWT. Legacy shared secrets were revoked in favor of modern asymmetric ECC keys.
*   **Database RLS & Triggers:** Strict Row Level Security. Users can only read/update their own data. Postgres triggers prevent privilege escalation (e.g., users cannot make themselves Admin or unban themselves).
*   **XSS Protection:** All user-generated content (bug reports, usernames) is safely escaped before rendering to prevent Stored XSS in the Admin Panel.
*   **DoS Mitigation:** Per-IP connection caps, payload size limits, and per-socket rate-limiting prevent spam.

### 3. Admin & Moderation
*   **Ban System:** Admins can ban players. The Node.js backend checks the `is_banned` flag during the Socket.IO handshake and rejects the connection.
*   **Support Ticketing:** Users (and guests) can submit bug reports. Admins can triage, mark as valid/invalid, and send resolution messages back to the user.

---

## 🚀 Local Development Setup

### Prerequisites
*   Node.js (v18+)
*   A Supabase Project

### 1. Clone & Install
```bash
git clone https://github.com/Thota-Yatin-123/arcade.git
cd arcade
npm install