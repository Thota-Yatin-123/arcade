'use strict';

/**
 * FLASHPOINT client. Server-authoritative: this file only renders what
 * Flashpoint/server/flashpoint-sockets.js sends and reports taps.
 *
 * Entry points
 *   Menu         Quick Play / Total Chaos  -> `quick-play`
 *   Hub launch   ?hubRoom=CODE&players=N   -> menu skipped, `join-hub-room`
 */
(function () {
  /* ---------- identity (silent: nothing about it is shown) ---------- */

  function resolveName() {
    let name = '';
    try {
      name = sessionStorage.getItem('arcadeUsername') || localStorage.getItem('flashpoint:name') || '';
    } catch (e) { /* storage blocked */ }
    name = name.replace(/[<>\u0000-\u001f]/g, '').trim().slice(0, 16);
    if (name) return name;
    return `Guest ${String(Math.floor(1000 + Math.random() * 9000))}`;
  }

  const playerName = resolveName();

  /* ---------- launch parameters ---------- */

  const params = new URLSearchParams(window.location.search);
  const hubRoom = (params.get('hubRoom') || '').trim();
  const hubPlayers = Math.min(4, Math.max(2, parseInt(params.get('players'), 10) || 2));
  const isHub = hubRoom.length > 0;

  /* ---------- DOM ---------- */

  const $ = (id) => document.getElementById(id);
  const app = $('fp-app');
  const screens = {
    menu: $('screen-menu'),
    search: $('screen-search'),
    lobby: $('screen-lobby'),
    game: $('screen-game'),
    over: $('screen-over'),
  };
  const el = {
    conn: $('conn'), connText: $('conn-text'),
    btnQuick: $('btn-quick'), btnChaos: $('btn-chaos'), menuError: $('menu-error'),
    searchTitle: $('search-title'), searchSub: $('search-sub'), btnCancel: $('btn-cancel'),
    lobbyMode: $('lobby-mode'), lobbyCount: $('lobby-count'), lobbyTitle: $('lobby-title'),
    lobbyRoster: $('lobby-roster'), lobbySub: $('lobby-sub'), btnLeaveLobby: $('btn-leave-lobby'),
    timer: $('timer'), timerBox: document.querySelector('.fp-timer'),
    banner: $('banner'), rule: $('rule'), modifier: $('modifier'),
    board: $('board'), flash: $('shift-flash'), scores: $('scores'),
    overTitle: $('over-title'), overStandings: $('over-standings'), overSub: $('over-sub'),
    btnAgain: $('btn-again'), btnMenu: $('btn-menu'),
    toast: $('toast'), hubLink: $('btn-hub'),
  };

  /* ---------- state ---------- */

  const MODE_LABELS = { quick: 'Quick Play', chaos: 'Total Chaos', hub: 'Hub room' };
  const COOLDOWN_FALLBACK_MS = 300;

  const token = (() => {
    try { return sessionStorage.getItem('arcadeAuthToken'); } catch (e) { return null; }
  })();

  const state = {
    connectedOnce: false,
    inRoom: false,
    mode: 'quick',
    expected: 0,
    players: [],          // [{ id, name }]
    segment: null,
    countdownEnd: 0,
    countdownTimer: null,
    lockedUntil: 0,       // local mirror of the server's miss cooldown
    iVoted: false,
  };

  const socket = io('/flashpoint', {
    auth: token ? { token } : {},
    transports: ['websocket', 'polling'],
  });

  /* ---------- small helpers ---------- */

  function setScreen(name) {
    for (const [key, node] of Object.entries(screens)) node.hidden = key !== name;
    app.dataset.screen = name;
  }

  function setMode(mode) {
    state.mode = mode;
    app.dataset.mode = mode === 'chaos' ? 'chaos' : mode === 'hub' ? 'hub' : 'quick';
  }

  let toastTimer = null;
  function toast(message, ms = 3200) {
    el.toast.textContent = message;
    el.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.toast.hidden = true; }, ms);
  }

  function nameOf(id) {
    const p = state.players.find((x) => x.id === id);
    return p ? p.name : 'Player';
  }

  function makeEl(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function leaveToHub() {
    window.location.href = el.hubLink.getAttribute('href');
  }

  /** Back to wherever the player came from: the menu, or the Hub for Hub launches. */
  function exitFlow() {
    resetRoom();
    if (isHub) return leaveToHub();
    showMenu();
  }

  function resetRoom() {
    stopCountdown();
    state.inRoom = false;
    state.players = [];
    state.expected = 0;
    state.segment = null;
    state.lockedUntil = 0;
    state.iVoted = false;
    el.board.classList.remove('is-locked');
  }

  function showMenu(message) {
    setMode('quick');
    setScreen('menu');
    el.menuError.hidden = true;
    syncMenuButtons();
    if (message) toast(message);
  }

  function syncMenuButtons() {
    const ready = socket.connected;
    el.btnQuick.disabled = !ready;
    el.btnChaos.disabled = !ready;
  }

  function showMenuError(message) {
    el.menuError.textContent = message;
    el.menuError.hidden = false;
  }

  /* ---------- connection ---------- */

  function setConn(stateName, text) {
    el.conn.dataset.state = stateName;
    el.connText.textContent = text;
  }

  socket.on('connect', () => {
    setConn('online', 'Online');
    const reconnect = state.connectedOnce;
    state.connectedOnce = true;
    syncMenuButtons();

    if (isHub) {
      joinHub();
    } else if (reconnect) {
      resetRoom();
      showMenu('Reconnected. Pick a mode to play again.');
    }
  });

  socket.on('disconnect', () => {
    setConn('offline', 'Offline');
    syncMenuButtons();
  });

  socket.on('connect_error', (err) => {
    setConn('offline', 'Offline');
    syncMenuButtons();
    const msg = err && err.message ? err.message : 'Could not reach the server.';
    if (screens.menu.hidden === false) showMenuError(msg);
    else toast(msg);
  });

  /* ---------- menu actions ---------- */

  function startQueue(mode) {
    if (!socket.connected) return;
    el.menuError.hidden = true;
    setMode(mode);
    el.searchTitle.textContent = 'Finding opponents';
    el.searchSub.textContent = mode === 'chaos'
      ? 'Total Chaos starts as soon as someone joins.'
      : "You'll start as soon as someone joins.";
    setScreen('search');

    socket.emit('quick-play', { name: playerName, mode }, (res) => {
      if (res && res.ok) return;
      showMenu();
      showMenuError((res && res.error) || 'Could not start matchmaking.');
    });
  }

  el.btnQuick.addEventListener('click', () => startQueue('quick'));
  el.btnChaos.addEventListener('click', () => startQueue('chaos'));

  el.btnCancel.addEventListener('click', () => {
    socket.emit('cancel-queue', {}, () => {});
    if (isHub) socket.emit('leave-flashpoint-room', {}, () => {});
    exitFlow();
  });

  el.btnLeaveLobby.addEventListener('click', () => {
    socket.emit('leave-flashpoint-room', {}, () => {});
    exitFlow();
  });

  el.btnMenu.addEventListener('click', () => {
    socket.emit('leave-flashpoint-room', {}, () => {});
    exitFlow();
  });

  el.btnAgain.addEventListener('click', () => {
    el.btnAgain.disabled = true;
    socket.emit('play-again', {}, (res) => {
      if (res && res.ok) {
        state.iVoted = true;
        el.btnAgain.textContent = 'Waiting for others';
        return;
      }
      el.btnAgain.disabled = false;
      toast((res && res.error) || 'Could not start a rematch.');
    });
  });

  /* ---------- Hub launch ---------- */

  function joinHub() {
    setMode('hub');
    el.searchTitle.textContent = 'Joining room';
    el.searchSub.textContent = 'Connecting you to your Hub room.';
    el.btnCancel.textContent = 'Back to Hub';
    setScreen('search');

    socket.emit('join-hub-room', { hubRoom, players: hubPlayers, name: playerName }, (res) => {
      if (res && res.ok) {
        state.inRoom = true;
        state.expected = res.expected || hubPlayers;
        return;
      }
      el.searchTitle.textContent = "Couldn't join the room";
      el.searchSub.textContent = (res && res.error) || 'Something went wrong.';
    });
  }

  /* ---------- room flow ---------- */

  socket.on('matched', ({ mode }) => {
    state.inRoom = true;
    setMode(mode);
  });

  socket.on('room-update', (room) => {
    if (!room) return;
    // Ignore stragglers that arrive after we left.
    if (!state.inRoom && !isHub && screens.search.hidden) return;

    state.inRoom = true;
    state.players = room.players || [];
    state.expected = room.expected || state.expected;
    setMode(room.mode);

    if (room.phase === 'lobby' || room.phase === 'countdown') {
      renderLobby(room);
    } else if (room.phase === 'playing') {
      stopCountdown();
      if (screens.game.hidden) enterGame();
    } else if (room.phase === 'over') {
      updateAgainButton(room);
    }
  });

  function renderLobby(room) {
    setScreen('lobby');
    el.lobbyMode.textContent = MODE_LABELS[room.mode] || 'Match';

    el.lobbyRoster.replaceChildren();
    for (const p of room.players) {
      el.lobbyRoster.append(makeEl('li', p.id === socket.id ? 'is-me' : '', p.name));
    }
    if (room.mode === 'hub') {
      for (let i = room.players.length; i < room.expected; i++) {
        el.lobbyRoster.append(makeEl('li', 'is-empty', 'Waiting'));
      }
    }

    if (room.phase === 'countdown') {
      el.lobbyTitle.textContent = 'Get ready';
      el.lobbySub.textContent = `${room.players.length} players in this match`;
      startCountdown(room.startsInMs || 0);
    } else {
      stopCountdown();
      el.lobbyCount.textContent = `${room.players.length}/${room.expected}`;
      el.lobbyTitle.textContent = 'Waiting for players';
      el.lobbySub.textContent = 'The game starts when everyone arrives.';
    }
  }

  function startCountdown(ms) {
    stopCountdown();
    state.countdownEnd = performance.now() + ms;
    let last = null;
    const paint = () => {
      const left = Math.max(0, state.countdownEnd - performance.now());
      const secs = Math.ceil(left / 1000);
      if (secs === last) return;
      last = secs;
      el.lobbyCount.textContent = secs > 0 ? String(secs) : 'Go';
      el.lobbyCount.classList.remove('is-tick');
      void el.lobbyCount.offsetWidth; // restart the animation
      el.lobbyCount.classList.add('is-tick');
    };
    paint();
    state.countdownTimer = setInterval(paint, 100);
  }

  function stopCountdown() {
    clearInterval(state.countdownTimer);
    state.countdownTimer = null;
  }

  socket.on('room-closed', ({ reason }) => {
    const messages = {
      'opponents-left': 'Your opponents left. The match was closed.',
      'hub-timeout': "Your Hub room's other players didn't arrive.",
      'server-error': 'Something went wrong on the server.',
    };
    const message = messages[reason] || 'The room was closed.';
    resetRoom();
    if (isHub) {
      toast(`${message} Returning to the Hub.`, 2800);
      setTimeout(leaveToHub, 2800);
      return;
    }
    showMenu(message);
  });

  /* ---------- board ---------- */

  const tiles = [];
  for (let i = 0; i < 16; i++) {
    const tile = makeEl('button', 'fp-tile');
    tile.type = 'button';
    tile.dataset.id = String(i);
    tile.setAttribute('role', 'gridcell');
    tile.setAttribute('aria-label', `Tile ${i + 1}`);
    el.board.append(tile);
    tiles.push(tile);
  }

  function claim(tile) {
    const now = performance.now();
    if (now < state.lockedUntil) return;
    // Dark tiles are sent too: the server decides miss vs. late tap (spawnId 0 never matches).
    const tileId = Number(tile.dataset.id);
    const spawnId = Number(tile.dataset.spawn) || 0;

    socket.emit('claim-tile', { tileId, spawnId }, (res) => {
      if (!res || res.ok) return;
      if (res.reason === 'miss') lockBoard(res.cooldownMs || COOLDOWN_FALLBACK_MS);
    });
  }

  function lockBoard(ms) {
    state.lockedUntil = performance.now() + ms;
    el.board.classList.remove('is-locked');
    void el.board.offsetWidth;
    el.board.classList.add('is-locked');
    setTimeout(() => el.board.classList.remove('is-locked'), ms);
  }

  el.board.addEventListener('pointerdown', (event) => {
    const tile = event.target.closest('.fp-tile');
    if (!tile) return;
    event.preventDefault();
    claim(tile);
  });
  // Keyboard activation (Enter / Space) arrives as a click with detail 0.
  el.board.addEventListener('click', (event) => {
    const tile = event.target.closest('.fp-tile');
    if (tile && event.detail === 0) claim(tile);
  });

  function renderBoard(grid) {
    for (const cell of grid) {
      const tile = tiles[cell.id];
      if (cell.color) {
        tile.classList.add('is-lit');
        tile.dataset.color = cell.color;
        tile.dataset.spawn = String(cell.spawnId);
        tile.style.setProperty('--b', String(cell.brightness));
      } else {
        tile.classList.remove('is-lit');
        delete tile.dataset.color;
        delete tile.dataset.spawn;
        tile.style.removeProperty('--b');
      }
    }
  }

  function renderScores(scores) {
    const rows = state.players
      .map((p) => ({ id: p.id, name: p.name, score: scores[p.id] || 0 }))
      .sort((a, b) => b.score - a.score);
    const top = rows.length ? rows[0].score : 0;

    el.scores.replaceChildren();
    for (const row of rows) {
      const cls = ['fp-score'];
      if (row.id === socket.id) cls.push('is-me');
      if (row.score === top && top > 0) cls.push('is-lead');
      const li = makeEl('li', cls.join(' '));
      li.append(makeEl('span', 'n', row.id === socket.id ? `${row.name} (you)` : row.name));
      li.append(makeEl('span', 'v', String(row.score)));
      el.scores.append(li);
    }
  }

  function renderBanner(tick) {
    if (tick.segment === state.segment) return;
    const first = state.segment === null;
    state.segment = tick.segment;

    el.rule.textContent = tick.rule || '';
    el.modifier.textContent = tick.modifierLabel || '';
    el.modifier.hidden = !tick.modifierLabel;

    if (first) return;
    for (const node of [el.banner, el.flash]) {
      node.classList.remove(node === el.banner ? 'is-new' : 'on');
      void node.offsetWidth;
      node.classList.add(node === el.banner ? 'is-new' : 'on');
    }
  }

  function enterGame() {
    setScreen('game');
    state.segment = null;
    state.lockedUntil = 0;
    el.btnAgain.disabled = false;
    el.btnAgain.textContent = 'Play again';
    state.iVoted = false;
    renderBoard(tiles.map((_, id) => ({ id, color: null })));
  }

  socket.on('game-start', () => {
    if (screens.game.hidden) enterGame();
  });

  socket.on('game-tick', (tick) => {
    if (!tick || tick.phase === 'lobby') return;
    if (screens.game.hidden && tick.phase === 'playing') enterGame();
    if (screens.game.hidden) return;

    renderBanner(tick);
    renderBoard(tick.grid);
    renderScores(tick.scores || {});
    el.timer.textContent = String(tick.timeLeft);
    el.timerBox.classList.toggle('is-low', tick.timeLeft <= 10 && tick.phase === 'playing');
  });

  socket.on('tile-claimed', ({ tileId, playerId, delta }) => {
    const tile = tiles[tileId];
    if (!tile) return;
    tile.classList.remove('is-hit');
    void tile.offsetWidth;
    tile.classList.add('is-hit');

    if (playerId !== socket.id) return;
    const pop = makeEl('span', delta < 0 ? 'fp-pop is-neg' : 'fp-pop', delta > 0 ? `+${delta}` : String(delta));
    tile.append(pop);
    setTimeout(() => pop.remove(), 700);
  });

  /* ---------- results ---------- */

  socket.on('game-over', ({ standings, winners }) => {
    stopCountdown();
    setScreen('over');
    el.timerBox.classList.remove('is-low');

    const iWon = winners.includes(socket.id);
    if (winners.length > 1) {
      el.overTitle.textContent = iWon ? 'Tied for the win' : 'Tie game';
    } else {
      el.overTitle.textContent = iWon ? 'You win' : `${nameOf(winners[0])} wins`;
    }

    el.overStandings.replaceChildren();
    let rank = 0;
    let prevScore = null;
    standings.forEach((p, i) => {
      if (p.score !== prevScore) rank = i + 1;
      prevScore = p.score;

      const cls = [];
      if (winners.includes(p.id)) cls.push('is-winner');
      if (p.id === socket.id) cls.push('is-me');
      const li = makeEl('li', cls.join(' '));
      li.append(makeEl('span', 'rank', String(rank)));
      li.append(makeEl('span', 'name', p.id === socket.id ? `${p.name} (you)` : p.name));
      li.append(makeEl('span', 'pts', String(p.score)));
      el.overStandings.append(li);
    });

    el.btnAgain.disabled = false;
    el.btnAgain.textContent = 'Play again';
    state.iVoted = false;
    el.overSub.textContent = '';
  });

  function updateAgainButton(room) {
    if (screens.over.hidden) return;
    const votes = (room.playAgainVotes || []).length;
    const total = room.players.length;

    if (!room.canRematch) {
      el.btnAgain.disabled = true;
      el.overSub.textContent = 'Your opponents left.';
      return;
    }
    el.btnAgain.disabled = state.iVoted;
    el.overSub.textContent = votes > 0 ? `${votes} of ${total} want a rematch` : '';
  }

  /* ---------- boot ---------- */

  setConn('connecting', 'Connecting');
  if (isHub) {
    // Hub launch: no menu at all.
    setMode('hub');
    el.searchTitle.textContent = 'Joining room';
    el.searchSub.textContent = 'Connecting you to your Hub room.';
    el.btnCancel.textContent = 'Back to Hub';
    setScreen('search');
  } else {
    setScreen('menu');
    syncMenuButtons();
  }
})();