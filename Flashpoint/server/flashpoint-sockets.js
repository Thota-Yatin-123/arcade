'use strict';

/**
 * FLASHPOINT - server-authoritative Socket.IO namespace. Human vs human only.
 * Location: Flashpoint/server/flashpoint-sockets.js
 * Mounted by server.js through its `gameModules` list (id / name / namespace / init).
 *
 * MODES
 *   quick  Quick Play. Classic rule rotation, no modifiers.
 *   chaos  Total Chaos. The rule changes every 10s AND a random modifier
 *          (Speed Demon, Double Points, Stampede) changes every 5s.
 *   hub    Launched from an Arcade Hub room: ?hubRoom=CODE&players=N.
 *          The game starts as soon as N players have arrived.
 *
 * MATCHMAKING
 *   quick-play puts the player in that mode's queue. A player alone in the
 *   queue simply waits. When a second player arrives, a room is created with
 *   everyone waiting (up to 4) and a 5s countdown starts; more players can
 *   still join during that countdown.
 *
 * A room that drops below 2 players during a countdown or a game is closed:
 *   the remaining players get `room-closed` and go back to the menu.
 *
 * Client -> server (all accept an optional ack callback)
 *   quick-play        { name, mode: 'quick' | 'chaos' }
 *   cancel-queue      {}
 *   join-hub-room     { hubRoom, players, name }
 *   claim-tile        { tileId, spawnId }
 *   play-again        {}
 *   leave-flashpoint-room {}
 *
 * Server -> client
 *   matched      { code, playerId, mode }            queue -> room hand-off
 *   room-update  { code, mode, phase, expected, players, startsInMs,
 *                  playAgainVotes, canRematch }      players: [{ id, name }]
 *   game-start   { durationMs }
 *   game-tick    { phase, mode, grid, scores, timeLeft,
 *                  ruleId, rule, modifier, modifierLabel, segment }
 *                `segment` advances on every banner-worthy change (a new rule
 *                or a new modifier), so clients key the banner on it.
 *   tile-claimed { tileId, spawnId, playerId, delta }
 *   game-over    { reason, standings, winners }
 *   room-closed  { reason }   'opponents-left' | 'hub-timeout' | 'server-error'
 *
 * Every handler is wrapped: an exception is logged and answered with
 * { ok: false } instead of leaving the client waiting for an ack that never comes.
 */

const { randomInt } = require('crypto');
const { performance } = require('perf_hooks');

const DEFAULTS = Object.freeze({
  GAME_MS: 60000,
  RULE_MS: 10000,
  CHAOS_SEGMENT_MS: 5000,   // Total Chaos: modifier cadence
  TICK_MS: 100,
  TILE_MS: 1000,
  SPEED_TILE_MS: 550,       // Speed Demon: visible time
  COUNTDOWN_MS: 5000,       // queue rooms: also the window for players 3 and 4 to join
  REMATCH_COUNTDOWN_MS: 3000,
  HUB_COUNTDOWN_MS: 3000,
  HUB_WAIT_MS: 20000,       // Hub room: start with whoever arrived, if at least 2
  RULE_GRACE_MS: 600,       // dark board after a shift so players can read it
  REVERSE_GRACE_MS: 200,    // a newer, dimmer tile can't invalidate a tap
  RACE_GRACE_MS: 300,       // tapping a just-darkened tile isn't a miss
  SPEED_GRACE_MS: 250,      // Speed Demon: same idea, tighter window
  MISS_COOLDOWN_MS: 300,    // anti-mashing lockout
});

const GRID_SIZE = 16;
const MIN_PLAYERS = 2;
const MAX_PLAYERS = 4;
const MIN_LIT = 2;
const MAX_LIT = 4;
const BRIGHTNESS_LEVELS = [0.35, 0.55, 0.75, 1];
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 4;

const BASE_WEIGHTS = { blue: 60, gold: 15, red: 25 };

const RULES = Object.freeze({
  classic: {
    label: 'CLASSIC: BLUE +1, GOLD +3, AVOID RED',
    points: { blue: 1, gold: 3, red: -5 },
    weights: BASE_WEIGHTS,
  },
  goldOnly: {
    label: 'ONLY GOLD COUNTS!',
    points: { blue: 0, gold: 3, red: -5 },
    weights: { blue: 50, gold: 30, red: 20 },
  },
  redSafe: {
    label: 'RED IS NOW SAFE (+2)',
    points: { blue: 1, gold: 3, red: 2 },
    weights: BASE_WEIGHTS,
  },
  blueRush: {
    label: 'BLUE RUSH: BLUE IS +4!',
    points: { blue: 4, gold: 1, red: -5 },
    weights: BASE_WEIGHTS,
  },
  goldTrap: {
    label: "FOOL'S GOLD: GOLD IS A BOMB (-5)",
    points: { blue: 2, gold: -5, red: -5 },
    weights: { blue: 50, gold: 30, red: 20 },
  },
  reverse: {
    label: 'REVERSE: TAP THE DIMMEST TILE',
    reverse: true,
    correct: 3,
    wrong: -2,
    // One hue only: brightness can't be compared fairly across colors.
    weights: { blue: 1 },
  },
});

/** Total Chaos modifiers. They stack on top of whatever rule is active. */
const MODIFIERS = Object.freeze({
  speedDemon: { label: 'SPEED DEMON: TILES VANISH FAST!' },
  doubleUp: { label: 'DOUBLE POINTS: EVERYTHING x2!', multiplier: 2 },
  stampede: { label: 'STAMPEDE: TILES EVERYWHERE!', extraLit: 2 },
});

function shuffle(list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Opens on classic, then shuffles the rest. Repeats only if the game outlasts the pool. */
function buildSchedule(segments) {
  const others = Object.keys(RULES).filter((id) => id !== 'classic');
  const schedule = ['classic'];
  while (schedule.length < segments) {
    const batch = shuffle(others);
    if (batch[0] === schedule[schedule.length - 1]) batch.push(batch.shift());
    schedule.push(...batch);
  }
  return schedule.slice(0, segments);
}

/** One modifier (or null) per segment. Starts clean, never repeats back-to-back. */
function buildModSchedule(segments) {
  const pool = [null, ...Object.keys(MODIFIERS)];
  const schedule = [null];
  while (schedule.length < segments) {
    const last = schedule[schedule.length - 1];
    const options = pool.filter((m) => m !== last);
    schedule.push(options[randomInt(options.length)]);
  }
  return schedule.slice(0, segments);
}

function pickWeighted(weights) {
  const entries = Object.entries(weights);
  let roll = randomInt(entries.reduce((sum, [, w]) => sum + w, 0));
  for (const [key, weight] of entries) {
    roll -= weight;
    if (roll < 0) return key;
  }
  return entries[0][0];
}

function cleanName(raw, fallback) {
  if (typeof raw !== 'string') return fallback;
  const name = raw.replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 16);
  return name || fallback;
}

function cleanHubKey(raw) {
  if (typeof raw !== 'string') return '';
  const key = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
  return key.length >= 3 ? key : '';
}

function emptyTile(id, now = 0) {
  return { id, color: null, brightness: 0, spawnId: null, litAt: 0, expiresAt: 0, darkAt: now };
}

function attachFlashpoint(io, options = {}) {
  const cfg = { ...DEFAULTS, ...options };
  const nsp = io; // server.js already creates the /flashpoint namespace
  const rooms = new Map(); // code -> room
  const queues = { quick: [], chaos: [] }; // FIFO of { socket, name }

  console.log('[flashpoint] module initialised, waiting for connections');

  /* ---------- helpers ---------- */

  function generateCode() {
    let code;
    do {
      code = Array.from({ length: CODE_LENGTH },
        () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
    } while (rooms.has(code));
    return code;
  }

  function createRoom({ code, mode, open = false, expected = 0 }) {
    const room = {
      code: code || generateCode(),
      mode, // quick | chaos | hub
      chaos: mode === 'chaos',
      open, // fresh queue room that strangers may still join during countdown
      expected, // hub rooms: how many players the Hub says are coming
      phase: 'lobby', // lobby | countdown | playing | over
      players: new Map(), // socket.id -> { name, lockedUntil, userId }
      votes: new Set(),
      state: {
        grid: Array.from({ length: GRID_SIZE }, (_, i) => emptyTile(i)),
        scores: {},
        timeLeft: cfg.GAME_MS / 1000,
        rule: '',
        modifierLabel: '',
      },
      ruleSchedule: [],
      modSchedule: [],
      segMs: cfg.RULE_MS,
      segment: -1,
      ruleId: null,
      modifier: null,
      endsAt: 0,
      startsAt: 0,
      spawnAfter: 0,
      nextSpawnId: 1, // never reset, so old clicks can't match new tiles
      loop: null,
      countdown: null,
      hubTimer: null,
    };
    rooms.set(room.code, room);
    return room;
  }

  function playerList(room) {
    return [...room.players].map(([id, p]) => ({ id, name: p.name }));
  }

  function sendRoomUpdate(room) {
    nsp.to(room.code).emit('room-update', {
      code: room.code,
      mode: room.mode,
      phase: room.phase,
      expected: room.expected,
      players: playerList(room),
      startsInMs: room.phase === 'countdown'
        ? Math.max(0, Math.round(room.startsAt - performance.now()))
        : null,
      playAgainVotes: [...room.votes],
      canRematch: room.players.size >= MIN_PLAYERS,
    });
  }

  function publicState(room) {
    return {
      phase: room.phase,
      mode: room.mode,
      grid: room.state.grid.map(({ id, color, brightness, spawnId }) =>
        ({ id, color, brightness, spawnId })),
      scores: { ...room.state.scores },
      timeLeft: room.state.timeLeft,
      ruleId: room.ruleId,
      rule: room.state.rule,
      modifier: room.modifier,
      modifierLabel: room.state.modifierLabel,
      segment: room.segment,
    };
  }

  /* ---------- board ---------- */

  function darken(room, tileId, now) {
    room.state.grid[tileId] = emptyTile(tileId, now);
  }

  function clearBoard(room, now) {
    for (let i = 0; i < GRID_SIZE; i++) darken(room, i, now);
  }

  function tileLifetime(room) {
    return room.modifier === 'speedDemon' ? cfg.SPEED_TILE_MS : cfg.TILE_MS;
  }

  function spawnTile(room, now, excludeId) {
    const { grid } = room.state;
    const free = grid.filter((t) => !t.color && t.id !== excludeId);
    if (!free.length) return;

    const rule = RULES[room.ruleId];
    const used = new Set(grid.filter((t) => t.color).map((t) => t.brightness));
    const levels = BRIGHTNESS_LEVELS.filter((b) => !used.has(b));
    if (rule.reverse && !levels.length) return; // every dimness level is taken
    const id = free[randomInt(free.length)].id;

    grid[id] = {
      id,
      color: pickWeighted(rule.weights),
      // Distinct levels in reverse guarantee a single dimmest tile.
      brightness: rule.reverse ? levels[randomInt(levels.length)] : 1,
      spawnId: room.nextSpawnId++,
      litAt: now,
      expiresAt: now + tileLifetime(room),
      darkAt: 0,
    };
  }

  function litLimits(room) {
    const rule = RULES[room.ruleId];
    const extra = room.modifier === 'stampede' ? MODIFIERS.stampede.extraLit : 0;
    let max = MAX_LIT + extra;
    // Reverse needs a distinct brightness per tile.
    if (rule && rule.reverse) max = Math.min(max, BRIGHTNESS_LEVELS.length);
    return { max, target: Math.min(max, room.players.size + 1 + extra) };
  }

  /** Keeps at least MIN_LIT tiles up, then adds at most one more to stagger expiry. */
  function refill(room, now, excludeId) {
    if (now < room.spawnAfter) return;
    const { target } = litLimits(room);
    let lit = room.state.grid.filter((t) => t.color).length;
    while (lit < MIN_LIT) {
      spawnTile(room, now, excludeId);
      lit++;
    }
    if (lit < target) spawnTile(room, now, excludeId);
  }

  function scoreClaim(room, tile, now) {
    const rule = RULES[room.ruleId];
    if (!rule.reverse) return rule.points[tile.color];

    const beaten = room.state.grid.some((other) =>
      other.color &&
      other.brightness < tile.brightness &&
      now - other.litAt >= cfg.REVERSE_GRACE_MS);
    return beaten ? rule.wrong : rule.correct;
  }

  /** Scores and clears a tile. Returns the delta. */
  function awardTile(room, playerId, tile, now) {
    const multiplier = room.modifier ? (MODIFIERS[room.modifier].multiplier || 1) : 1;
    const delta = scoreClaim(room, tile, now) * multiplier;
    const { id: tileId, spawnId } = tile;

    room.state.scores[playerId] = (room.state.scores[playerId] || 0) + delta;
    darken(room, tileId, now);

    nsp.to(room.code).emit('tile-claimed', { tileId, spawnId, playerId, delta });
    refill(room, now, tileId);
    nsp.to(room.code).emit('game-tick', publicState(room));
    return delta;
  }

  /* ---------- game flow ---------- */

  function stopTimers(room) {
    clearInterval(room.loop);
    clearTimeout(room.countdown);
    clearTimeout(room.hubTimer);
    room.loop = null;
    room.countdown = null;
    room.hubTimer = null;
  }

  function destroyRoom(room) {
    stopTimers(room);
    rooms.delete(room.code);
  }

  /** Tells everyone still inside, frees them, and deletes the room. */
  function closeRoom(room, reason) {
    stopTimers(room);
    nsp.to(room.code).emit('room-closed', { reason });
    for (const id of room.players.keys()) {
      const member = nsp.sockets && nsp.sockets.get(id);
      if (member) {
        member.data.roomCode = null;
        member.leave(room.code);
      }
    }
    room.players.clear();
    rooms.delete(room.code);
  }

  /** Runs a timer callback so one bad room can never take the server down. */
  function guarded(room, fn) {
    try {
      fn();
    } catch (err) {
      console.error(`[flashpoint] room ${room.code} failed:`, err);
      closeRoom(room, 'server-error');
    }
  }

  function startCountdown(room, ms = cfg.COUNTDOWN_MS) {
    clearTimeout(room.countdown);
    clearTimeout(room.hubTimer);
    room.hubTimer = null;
    room.phase = 'countdown';
    room.votes.clear();
    room.startsAt = performance.now() + ms;
    room.countdown = setTimeout(() => guarded(room, () => startGame(room)), ms);
    sendRoomUpdate(room);
  }

  /** Moves to a new segment: a new rule and/or a new modifier. */
  function applySegment(room, segment, now) {
    const ruleIndex = Math.min(
      Math.floor((segment * room.segMs) / cfg.RULE_MS),
      room.ruleSchedule.length - 1,
    );
    room.segment = segment;
    room.ruleId = room.ruleSchedule[ruleIndex];
    room.modifier = room.modSchedule[segment] || null;
    room.state.rule = RULES[room.ruleId].label;
    room.state.modifierLabel = room.modifier ? MODIFIERS[room.modifier].label : '';
    room.spawnAfter = now + cfg.RULE_GRACE_MS;
    // Wipe the board so no tile is judged by a rule or lifetime it didn't spawn under.
    clearBoard(room, now);
  }

  function startGame(room) {
    stopTimers(room);
    if (room.players.size < MIN_PLAYERS) return closeRoom(room, 'opponents-left');
    const now = performance.now();

    room.phase = 'playing';
    room.open = false;
    room.segMs = room.chaos ? cfg.CHAOS_SEGMENT_MS : cfg.RULE_MS;
    const segments = Math.ceil(cfg.GAME_MS / room.segMs);
    room.ruleSchedule = buildSchedule(Math.ceil(cfg.GAME_MS / cfg.RULE_MS));
    room.modSchedule = room.chaos ? buildModSchedule(segments) : new Array(segments).fill(null);
    room.endsAt = now + cfg.GAME_MS;
    room.state.timeLeft = Math.ceil(cfg.GAME_MS / 1000);
    room.state.scores = {};
    for (const [id, player] of room.players) {
      room.state.scores[id] = 0;
      player.lockedUntil = 0;
    }
    applySegment(room, 0, now);

    sendRoomUpdate(room);
    nsp.to(room.code).emit('game-start', { durationMs: cfg.GAME_MS });
    nsp.to(room.code).emit('game-tick', publicState(room));
    room.loop = setInterval(() => guarded(room, () => tick(room)), cfg.TICK_MS);
  }

  /** Brings the clock, segment and board up to date. Returns false if the game ended. */
  function advance(room, now) {
    if (now >= room.endsAt) {
      endGame(room, 'time-up');
      return false;
    }
    room.state.timeLeft = Math.ceil((room.endsAt - now) / 1000);

    const elapsed = cfg.GAME_MS - (room.endsAt - now);
    const segment = Math.min(Math.floor(elapsed / room.segMs), room.modSchedule.length - 1);
    if (segment !== room.segment) applySegment(room, segment, now);

    for (const tile of room.state.grid) {
      if (tile.color && now >= tile.expiresAt) darken(room, tile.id, now);
    }
    return true;
  }

  function tick(room) {
    const now = performance.now();
    if (!advance(room, now)) return;
    refill(room, now);
    // Volatile: a lagging client should skip stale frames, not queue them.
    nsp.to(room.code).volatile.emit('game-tick', publicState(room));
  }

  function endGame(room, reason) {
    stopTimers(room);
    room.phase = 'over';
    room.open = false;
    room.votes.clear();
    room.state.timeLeft = reason === 'time-up' ? 0 : room.state.timeLeft;
    clearBoard(room, performance.now());

    const standings = playerList(room)
      .map((p) => ({ ...p, score: room.state.scores[p.id] || 0 }))
      .sort((a, b) => b.score - a.score);
    const winners = standings
      .filter((p) => p.score === standings[0].score)
      .map((p) => p.id);

    nsp.to(room.code).emit('game-tick', publicState(room));
    nsp.to(room.code).emit('game-over', { reason, standings, winners });
    sendRoomUpdate(room);
  }

  /** Rematch starts once everyone still in the room has voted. */
  function startIfAllVoted(room) {
    if (room.phase !== 'over' || room.players.size < MIN_PLAYERS) return false;
    for (const id of room.players.keys()) {
      if (!room.votes.has(id)) return false;
    }
    startCountdown(room, cfg.REMATCH_COUNTDOWN_MS);
    return true;
  }

  /* ---------- membership ---------- */

  function addPlayer(socket, room, rawName) {
    const name = cleanName(rawName, `Player ${room.players.size + 1}`);
    room.players.set(socket.id, {
      name,
      lockedUntil: 0,
      userId: socket.data.userId || null,
    });
    room.state.scores[socket.id] = 0;
    socket.data.roomCode = room.code;
    socket.join(room.code);
  }

  function removePlayer(socket) {
    const room = rooms.get(socket.data.roomCode);
    socket.data.roomCode = null;
    if (!room || !room.players.delete(socket.id)) return;

    socket.leave(room.code);
    delete room.state.scores[socket.id];
    room.votes.delete(socket.id);

    if (!room.players.size) {
      destroyRoom(room);
      return;
    }

    // A countdown or a game with fewer than 2 players is cancelled outright.
    if (room.players.size < MIN_PLAYERS &&
        (room.phase === 'countdown' || room.phase === 'playing')) {
      closeRoom(room, 'opponents-left');
      return;
    }

    // Results screen or Hub waiting room: stay open, and re-check a pending rematch.
    if (startIfAllVoted(room)) return;
    sendRoomUpdate(room);
  }

  function leaveQueue(socket) {
    for (const mode of Object.keys(queues)) {
      queues[mode] = queues[mode].filter((entry) => entry.socket !== socket);
    }
  }

  function leaveEverything(socket) {
    leaveQueue(socket);
    removePlayer(socket);
  }

  /* ---------- Quick Play / Total Chaos queue ---------- */

  /** Puts a queued or newly matched socket into a room and tells it so. */
  function seat(socket, room, name) {
    addPlayer(socket, room, name);
    socket.emit('matched', { code: room.code, playerId: socket.id, mode: room.mode });
  }

  function findOpenRoom(mode) {
    const now = performance.now();
    return [...rooms.values()].find((r) =>
      r.open &&
      r.mode === mode &&
      r.phase === 'countdown' &&
      r.players.size < MAX_PLAYERS &&
      r.startsAt - now > 1000) || null;
  }

  function matchmake(socket, mode, rawName) {
    const name = cleanName(rawName, 'Player');

    // 1. A room that is still counting down and has space.
    const open = findOpenRoom(mode);
    if (open) {
      seat(socket, open, name);
      sendRoomUpdate(open);
      return;
    }

    // 2. Join the queue. Two or more waiting players make a room.
    queues[mode].push({ socket, name });
    const ready = queues[mode].filter((entry) => entry.socket.connected);
    if (ready.length < MIN_PLAYERS) {
      queues[mode] = ready; // alone: just wait
      return;
    }

    const group = ready.splice(0, MAX_PLAYERS);
    queues[mode] = ready;
    const room = createRoom({ mode, open: true });
    for (const entry of group) seat(entry.socket, room, entry.name);
    startCountdown(room, cfg.COUNTDOWN_MS);
  }

  /* ---------- Hub rooms ---------- */

  /** Starts a Hub room, or closes it if the Hub's other players never showed up. */
  function beginHubGame(room) {
    clearTimeout(room.hubTimer);
    room.hubTimer = null;
    if (room.phase !== 'lobby') return;
    if (room.players.size < MIN_PLAYERS) return closeRoom(room, 'hub-timeout');
    startCountdown(room, cfg.HUB_COUNTDOWN_MS);
  }

  /* ---------- socket events ---------- */

  nsp.on('connection', (socket) => {
    // Never trust payload shape or the presence of an ack, and never let a
    // thrown error leave the client waiting for an ack that will not come.
    const on = (event, handler) => {
      socket.on(event, (...args) => {
        const ack = typeof args[args.length - 1] === 'function' ? args.pop() : () => {};
        const payload = args[0] && typeof args[0] === 'object' ? args[0] : {};
        try {
          handler(payload, ack);
        } catch (err) {
          console.error(`[flashpoint] "${event}" failed for ${socket.id}:`, err);
          try { ack({ ok: false, error: 'Server error. Please try again.' }); } catch (_) { /* ack gone */ }
        }
      });
    };

    on('quick-play', ({ name, mode }, ack) => {
      const queueMode = mode === 'chaos' ? 'chaos' : 'quick';
      leaveEverything(socket);
      ack({ ok: true, status: 'searching', mode: queueMode });
      matchmake(socket, queueMode, name);
    });

    on('cancel-queue', (_payload, ack) => {
      leaveQueue(socket);
      ack({ ok: true });
    });

    on('join-hub-room', ({ hubRoom, players, name }, ack) => {
      const key = cleanHubKey(hubRoom);
      if (!key) return ack({ ok: false, error: 'Invalid Hub room.' });

      const code = `HUB-${key}`;
      let room = rooms.get(code);

      if (room && room.players.has(socket.id)) {
        ack({ ok: true, code: room.code, playerId: socket.id, mode: 'hub', expected: room.expected });
        return sendRoomUpdate(room);
      }
      if (room && (room.phase === 'playing' || room.phase === 'over')) {
        return ack({ ok: false, error: 'Game already in progress.' });
      }
      if (room && room.players.size >= MAX_PLAYERS) {
        return ack({ ok: false, error: 'Room is full.' });
      }
      // The same Hub account in a second tab must not take a second seat.
      if (room && socket.data.userId &&
          [...room.players.values()].some((p) => p.userId === socket.data.userId)) {
        return ack({ ok: false, error: 'You are already in this room.' });
      }

      leaveEverything(socket);

      if (!room) {
        const expected = Number.isInteger(players)
          ? Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, players))
          : MIN_PLAYERS;
        room = createRoom({ code, mode: 'hub', expected });
        room.hubTimer = setTimeout(() => {
          if (rooms.get(code) === room) guarded(room, () => beginHubGame(room));
        }, cfg.HUB_WAIT_MS);
      }

      addPlayer(socket, room, name);
      ack({ ok: true, code: room.code, playerId: socket.id, mode: 'hub', expected: room.expected });

      if (room.phase === 'lobby' && room.players.size >= room.expected) beginHubGame(room);
      else sendRoomUpdate(room);
    });

    on('claim-tile', ({ tileId, spawnId }, ack) => {
      const room = rooms.get(socket.data.roomCode);
      const player = room && room.players.get(socket.id);
      if (!player || room.phase !== 'playing') return ack({ ok: false, reason: 'not-playing' });
      if (!Number.isInteger(tileId) || tileId < 0 || tileId >= GRID_SIZE) {
        return ack({ ok: false, reason: 'bad-tile' });
      }

      const now = performance.now();
      // Apply any expiry or segment shift that is due before judging the tap.
      if (!advance(room, now)) return ack({ ok: false, reason: 'not-playing' });
      if (now < player.lockedUntil) return ack({ ok: false, reason: 'cooldown' });

      const tile = room.state.grid[tileId];
      if (!tile.color) {
        const grace = room.modifier === 'speedDemon' ? cfg.SPEED_GRACE_MS : cfg.RACE_GRACE_MS;
        if (now - tile.darkAt <= grace) return ack({ ok: false, reason: 'too-late' });
        player.lockedUntil = now + cfg.MISS_COOLDOWN_MS;
        return ack({ ok: false, reason: 'miss', cooldownMs: cfg.MISS_COOLDOWN_MS });
      }
      // The tap was aimed at an earlier tile in this slot.
      if (tile.spawnId !== spawnId) return ack({ ok: false, reason: 'too-late' });

      const delta = awardTile(room, socket.id, tile, now);
      ack({ ok: true, delta });
    });

    on('play-again', (_payload, ack) => {
      const room = rooms.get(socket.data.roomCode);
      if (!room || !room.players.has(socket.id)) {
        return ack({ ok: false, error: 'You are not in a room.' });
      }
      if (room.phase === 'over' && room.players.size < MIN_PLAYERS) {
        return ack({ ok: false, error: 'Your opponents left.' });
      }
      ack({ ok: true });
      if (room.phase === 'over') {
        room.votes.add(socket.id);
        if (startIfAllVoted(room)) return;
      }
      sendRoomUpdate(room);
    });

    on('leave-flashpoint-room', (_payload, ack) => {
      leaveEverything(socket);
      ack({ ok: true });
    });

    socket.on('disconnect', () => {
      try {
        leaveEverything(socket);
      } catch (err) {
        console.error(`[flashpoint] disconnect cleanup failed for ${socket.id}:`, err);
      }
    });
  });

  return nsp;
}

module.exports = {
  id: 'flashpoint',
  name: 'Flashpoint',
  namespace: '/flashpoint',
  init: (gameIo) => attachFlashpoint(gameIo),
};