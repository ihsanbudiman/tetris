(function () {
  'use strict';

  const Core = window.TetrisCore;
  const COLS = Core.COLS;
  const ROWS = Core.ROWS;
  const COLORS = Core.COLORS;

  const boardCanvas = document.getElementById('board');
  const boardCtx = boardCanvas.getContext('2d');
  const nextCanvas = document.getElementById('next');
  const nextCtx = nextCanvas.getContext('2d');
  const opponentCanvas = document.getElementById('opponent-board');
  const opponentCtx = opponentCanvas.getContext('2d');

  const lobby = document.getElementById('lobby');
  const gameShell = document.getElementById('game-shell');
  const opponentPanel = document.getElementById('opponent-panel');
  const singleBtn = document.getElementById('single-btn');
  const onlineBtn = document.getElementById('online-btn');
  const createRoomBtn = document.getElementById('create-room-btn');
  const roomInfo = document.getElementById('room-info');
  const roomCodeEl = document.getElementById('room-code');
  const inviteLinkEl = document.getElementById('invite-link');
  const copyLinkBtn = document.getElementById('copy-link-btn');
  const waitingText = document.getElementById('waiting-text');
  const joinForm = document.getElementById('join-form');
  const joinCodeInput = document.getElementById('join-code');
  const lobbyMessage = document.getElementById('lobby-message');

  const scoreEl = document.getElementById('score');
  const levelEl = document.getElementById('level');
  const linesEl = document.getElementById('lines');
  const incomingEl = document.getElementById('incoming-garbage');
  const incomingCountEl = document.getElementById('incoming-count');
  const restartBtn = document.getElementById('restart-btn');
  const youStatus = document.getElementById('you-status');
  const opponentStatus = document.getElementById('opponent-status');
  const opponentScoreEl = document.getElementById('opponent-score');
  const opponentLinesEl = document.getElementById('opponent-lines');

  const overlay = document.getElementById('game-overlay');
  const overlayTitle = document.getElementById('overlay-title');
  const overlayScore = document.getElementById('overlay-score');
  const overlayBtn = document.getElementById('overlay-btn');

  const BOARD_CELL = 30;
  const OPPONENT_CELL = 15;

  let mode = 'single';
  let game = null;
  let online = null;
  let matchActive = false;
  let matchOver = false;
  let opponentSnapshot = null;
  let lastFrame = performance.now();

  function createGame() {
    const newGame = new Core.Game();
    newGame.onEvent = function (event) {
      handleGameEvent(event);
      if (event.type === 'gameover' && mode === 'single') {
        showOverlay(
          'Game Over',
          'Final score: ' + newGame.score,
          'Play Again',
          () => startSingleGame()
        );
      }
    };
    return newGame;
  }

  function handleGameEvent(event) {
    if (mode !== 'multi' || !matchActive || matchOver) return;
    if (event.type === 'lock') {
      if (event.attack > 0) {
        online.sendGarbage(event.attack);
      }
      online.sendState(game.snapshot());
    } else if (event.type === 'gameover') {
      youStatus.textContent = 'Topped out';
      online.sendGameOver();
    }
  }

  function startSingleGame() {
    hideOverlay();
    game = createGame();
    opponentSnapshot = null;
    youStatus.textContent = '';
    incomingEl.classList.add('hidden');
    renderAll();
  }

  function startMultiMatch() {
    hideOverlay();
    game = createGame();
    opponentSnapshot = null;
    matchActive = true;
    matchOver = false;
    opponentStatus.textContent = 'Live';
    opponentScoreEl.textContent = '0';
    opponentLinesEl.textContent = '0';
    incomingEl.classList.add('hidden');
    lobby.classList.add('hidden');
    gameShell.classList.remove('hidden');
    opponentPanel.classList.remove('hidden');
    renderAll();
  }

  function showOverlay(title, detail, buttonLabel, action) {
    overlayTitle.textContent = title;
    overlayScore.textContent = detail;
    overlayBtn.textContent = buttonLabel;
    overlayBtn.onclick = action;
    overlay.classList.remove('hidden');
  }

  function hideOverlay() {
    overlay.classList.add('hidden');
  }

  function renderAll() {
    if (!game) return;
    drawGame(boardCtx, game, BOARD_CELL, true);
    drawNext(nextCtx, game.nextType);
    scoreEl.textContent = String(game.score);
    levelEl.textContent = String(game.level);
    linesEl.textContent = String(game.lines);

    if (game.pendingGarbage > 0) {
      incomingEl.classList.remove('hidden');
      incomingCountEl.textContent = String(game.pendingGarbage);
    } else {
      incomingEl.classList.add('hidden');
    }

    if (mode === 'multi') {
      drawSnapshot(opponentCtx, opponentSnapshot, OPPONENT_CELL);
    }
  }

  function drawCell(ctx, x, y, cellSize, color) {
    const pad = Math.max(1, Math.floor(cellSize * 0.06));
    const size = cellSize - pad * 2;
    ctx.fillStyle = color;
    ctx.fillRect(x * cellSize + pad, y * cellSize + pad, size, size);

    // Subtle highlight for a beveled block look.
    ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
    ctx.fillRect(x * cellSize + pad, y * cellSize + pad, size, Math.max(1, size * 0.14));
    ctx.fillStyle = 'rgba(0, 0, 0, 0.2)';
    ctx.fillRect(
      x * cellSize + pad,
      y * cellSize + cellSize - pad - Math.max(1, size * 0.14),
      size,
      Math.max(1, size * 0.14)
    );
  }

  function drawBackground(ctx, cols, rows, cellSize) {
    ctx.fillStyle = '#0b1220';
    ctx.fillRect(0, 0, cols * cellSize, rows * cellSize);

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
    ctx.lineWidth = 1;
    for (let x = 1; x < cols; x++) {
      ctx.beginPath();
      ctx.moveTo(x * cellSize + 0.5, 0);
      ctx.lineTo(x * cellSize + 0.5, rows * cellSize);
      ctx.stroke();
    }
    for (let y = 1; y < rows; y++) {
      ctx.beginPath();
      ctx.moveTo(0, y * cellSize + 0.5);
      ctx.lineTo(cols * cellSize, y * cellSize + 0.5);
      ctx.stroke();
    }
  }

  function drawGame(ctx, currentGame, cellSize, withGhost) {
    drawBackground(ctx, currentGame.cols, currentGame.rows, cellSize);

    for (let y = 0; y < currentGame.rows; y++) {
      for (let x = 0; x < currentGame.cols; x++) {
        const cell = currentGame.grid[y][x];
        if (cell) {
          drawCell(ctx, x, y, cellSize, COLORS[cell] || COLORS.G);
        }
      }
    }

    const active = currentGame.active;
    if (!active) return;

    if (withGhost) {
      let ghostY = active.y;
      while (
        !currentGame.collides(active.matrix, active.x, ghostY + 1)
      ) {
        ghostY++;
      }
      if (ghostY !== active.y) {
        ctx.globalAlpha = 0.22;
        for (let row = 0; row < active.matrix.length; row++) {
          for (let col = 0; col < active.matrix[row].length; col++) {
            if (!active.matrix[row][col]) continue;
            const gx = active.x + col;
            const gy = ghostY + row;
            if (gy >= 0) {
              drawCell(ctx, gx, gy, cellSize, COLORS[active.type]);
            }
          }
        }
        ctx.globalAlpha = 1;
      }
    }

    for (let row = 0; row < active.matrix.length; row++) {
      for (let col = 0; col < active.matrix[row].length; col++) {
        if (!active.matrix[row][col]) continue;
        const gx = active.x + col;
        const gy = active.y + row;
        if (gy >= 0) {
          drawCell(ctx, gx, gy, cellSize, COLORS[active.type]);
        }
      }
    }
  }

  function drawNext(ctx, type) {
    const size = nextCanvas.width;
    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = '#0b1220';
    ctx.fillRect(0, 0, size, size);
    if (!type || !Core.SHAPES[type]) return;

    const matrix = Core.SHAPES[type][0];
    let minX = matrix.length;
    let maxX = -1;
    let minY = matrix.length;
    let maxY = -1;
    for (let y = 0; y < matrix.length; y++) {
      for (let x = 0; x < matrix[y].length; x++) {
        if (!matrix[y][x]) continue;
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
      }
    }
    const width = maxX - minX + 1;
    const height = maxY - minY + 1;
    const cell = Math.floor(Math.min(size / (width + 2), size / (height + 2), 28));
    const offsetX = Math.floor((size - width * cell) / 2);
    const offsetY = Math.floor((size - height * cell) / 2);

    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        if (!matrix[y][x]) continue;
        const px = offsetX + (x - minX) * cell;
        const py = offsetY + (y - minY) * cell;
        const pad = Math.max(1, Math.floor(cell * 0.06));
        ctx.fillStyle = COLORS[type];
        ctx.fillRect(px + pad, py + pad, cell - pad * 2, cell - pad * 2);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
        ctx.fillRect(px + pad, py + pad, cell - pad * 2, Math.max(1, cell * 0.14));
      }
    }
  }

  function drawSnapshot(ctx, snapshot, cellSize) {
    drawBackground(ctx, COLS, ROWS, cellSize);
    if (!snapshot || !Array.isArray(snapshot.grid)) return;

    for (let y = 0; y < ROWS; y++) {
      const row = snapshot.grid[y];
      if (!Array.isArray(row)) continue;
      for (let x = 0; x < COLS; x++) {
        const cell = row[x];
        if (cell) {
          drawCell(ctx, x, y, cellSize, COLORS[cell] || COLORS.G);
        }
      }
    }

    if (Array.isArray(snapshot.activeCells)) {
      for (const entry of snapshot.activeCells) {
        if (!Array.isArray(entry) || entry.length < 3) continue;
        const x = entry[0];
        const y = entry[1];
        const type = entry[2];
        if (x >= 0 && x < COLS && y >= 0 && y < ROWS) {
          drawCell(ctx, x, y, cellSize, COLORS[type] || COLORS.G);
        }
      }
    }
  }

  function setMode(nextMode) {
    if (mode === 'multi' && nextMode !== 'multi') {
      teardownOnline();
    }
    mode = nextMode;
    singleBtn.classList.toggle('active', mode === 'single');
    onlineBtn.classList.toggle('active', mode === 'multi');

    if (mode === 'single') {
      lobby.classList.add('hidden');
      gameShell.classList.remove('hidden');
      opponentPanel.classList.add('hidden');
      youStatus.textContent = '';
      startSingleGame();
    } else {
      lobby.classList.remove('hidden');
      gameShell.classList.add('hidden');
      opponentPanel.classList.remove('hidden');
      resetLobbyUI();
    }
  }

  function resetLobbyUI() {
    roomInfo.classList.add('hidden');
    createRoomBtn.disabled = false;
    waitingText.textContent = 'Waiting for opponent...';
    joinCodeInput.value = '';
    lobbyMessage.textContent = '';
  }

  function teardownOnline() {
    if (online) {
      online.leave();
      online = null;
    }
    matchActive = false;
    matchOver = false;
    opponentSnapshot = null;
  }

  function ensureOnline() {
    if (online) return online;
    online = new window.MultiplayerClient({
      onRoom: handleRoom,
      onStart: handleMatchStart,
      onState: handleOpponentState,
      onGarbage: handleIncomingGarbage,
      onMatchOver: handleMatchOver,
      onOpponentLeft: handleOpponentLeft,
      onError: handleOnlineError,
      onClose: handleServerClose
    });
    return online;
  }

  function showLobbyMessage(text) {
    lobbyMessage.textContent = text || '';
  }

  function handleRoom(message) {
    roomInfo.classList.remove('hidden');
    roomCodeEl.textContent = message.code;
    const base =
      window.location.protocol === 'file:'
        ? window.location.href.split('?')[0]
        : window.location.origin + window.location.pathname;
    inviteLinkEl.value = base + '?room=' + message.code;
    waitingText.textContent = message.host
      ? 'Waiting for opponent...'
      : 'Joining room...';
    showLobbyMessage('');
    if (!message.host) {
      createRoomBtn.disabled = true;
    }
  }

  function handleMatchStart(message) {
    createRoomBtn.disabled = false;
    const youAreHost = online && message.hostId === online.playerId;
    youStatus.textContent = youAreHost ? 'Host' : 'Guest';
    startMultiMatch();
  }

  function handleOpponentState(message) {
    if (!message || !message.state) return;
    opponentSnapshot = message.state;
    opponentScoreEl.textContent = String(message.state.score || 0);
    opponentLinesEl.textContent = String(message.state.lines || 0);
    if (message.state.gameOver) {
      opponentStatus.textContent = 'Topped out';
    }
  }

  function handleIncomingGarbage(message) {
    if (!game || !matchActive || matchOver) return;
    const lines = Math.max(0, Math.min(20, Math.floor(Number(message.lines) || 0)));
    if (lines > 0) {
      game.queueGarbage(lines);
      incomingEl.classList.remove('hidden');
      incomingCountEl.textContent = String(game.pendingGarbage);
    }
  }

  function handleMatchOver(message) {
    matchActive = false;
    matchOver = true;
    if (!online || !game) return;
    const won = message.winnerId === online.playerId;
    let detail;
    if (message.reason === 'disconnect') {
      detail = won
        ? 'Your opponent disconnected.'
        : 'You disconnected from the match.';
    } else if (won) {
      detail = 'Your opponent topped out. Final score: ' + game.score;
    } else {
      detail = 'You topped out. Final score: ' + game.score;
    }
    if (won) {
      youStatus.textContent = 'Winner';
      opponentStatus.textContent = message.reason === 'disconnect' ? 'Left' : 'Topped out';
    } else {
      youStatus.textContent = 'Topped out';
      opponentStatus.textContent = 'Winner';
    }
    showOverlay(won ? 'You Win!' : 'You Lose!', detail, 'Back to Lobby', () => {
      hideOverlay();
      teardownOnline();
      setMode('multi');
    });
  }

  function handleOpponentLeft() {
    showLobbyMessage('Your opponent left the room.');
    roomInfo.classList.add('hidden');
    createRoomBtn.disabled = false;
    waitingText.textContent = 'Waiting for opponent...';
  }

  function handleOnlineError(message) {
    showLobbyMessage(message || 'Something went wrong.');
    createRoomBtn.disabled = false;
  }

  function handleServerClose() {
    if (mode !== 'multi') return;
    if (matchActive && !matchOver) {
      matchActive = false;
      matchOver = true;
      showOverlay(
        'Disconnected',
        'The connection to the game server was lost.',
        'Back to Lobby',
        () => {
          hideOverlay();
          teardownOnline();
          setMode('multi');
        }
      );
    } else {
      showLobbyMessage('Disconnected from the game server.');
      roomInfo.classList.add('hidden');
      createRoomBtn.disabled = false;
    }
  }

  async function createRoom() {
    showLobbyMessage('');
    createRoomBtn.disabled = true;
    try {
      await ensureOnline().createRoom();
    } catch (err) {
      createRoomBtn.disabled = false;
      showLobbyMessage(
        'Could not reach the game server. Start it with "npm start" and try again.'
      );
    }
  }

  async function joinRoom(code) {
    const clean = String(code || '').trim().toUpperCase();
    if (!clean) {
      showLobbyMessage('Enter a room code.');
      return;
    }
    showLobbyMessage('');
    try {
      await ensureOnline().joinRoom(clean);
    } catch (err) {
      showLobbyMessage(
        'Could not reach the game server. Start it with "npm start" and try again.'
      );
    }
  }

  singleBtn.addEventListener('click', () => setMode('single'));
  onlineBtn.addEventListener('click', () => {
    if (mode === 'multi' && matchActive && !matchOver) {
      teardownOnline();
    }
    setMode('multi');
  });
  createRoomBtn.addEventListener('click', createRoom);
  joinForm.addEventListener('submit', (event) => {
    event.preventDefault();
    joinRoom(joinCodeInput.value);
  });
  copyLinkBtn.addEventListener('click', async () => {
    inviteLinkEl.select();
    try {
      await navigator.clipboard.writeText(inviteLinkEl.value);
      copyLinkBtn.textContent = 'Copied';
      setTimeout(() => {
        copyLinkBtn.textContent = 'Copy';
      }, 1500);
    } catch (err) {
      // Clipboard may be unavailable on insecure origins; selection still works.
      copyLinkBtn.textContent = 'Selected';
      setTimeout(() => {
        copyLinkBtn.textContent = 'Copy';
      }, 1500);
    }
  });

  restartBtn.addEventListener('click', () => {
    if (mode === 'single') {
      startSingleGame();
    }
  });

  window.addEventListener('keydown', (event) => {
    const target = event.target;
    if (
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.isContentEditable)
    ) {
      return;
    }
    if (!game || !game.active) return;
    if (mode === 'single' && game.gameOver) return;
    if (mode === 'multi' && (!matchActive || matchOver)) return;

    switch (event.code) {
      case 'ArrowLeft':
        event.preventDefault();
        game.moveLeft();
        break;
      case 'ArrowRight':
        event.preventDefault();
        game.moveRight();
        break;
      case 'ArrowDown':
        event.preventDefault();
        game.softDrop();
        break;
      case 'ArrowUp':
      case 'KeyX':
        event.preventDefault();
        game.rotateCW();
        break;
      case 'KeyZ':
        event.preventDefault();
        game.rotateCCW();
        break;
      case 'Space':
        event.preventDefault();
        game.hardDrop();
        break;
      default:
        break;
    }
  });

  function frame(now) {
    const delta = Math.min(100, Math.max(0, now - lastFrame));
    lastFrame = now;

    if (game) {
      if (mode === 'single' && !game.gameOver) {
        game.update(delta);
      } else if (mode === 'multi' && matchActive && !matchOver && !game.gameOver) {
        game.update(delta);
      }
    }
    renderAll();
    window.requestAnimationFrame(frame);
  }

  // If an invite link was opened, go straight to the online lobby and join.
  const params = new URLSearchParams(window.location.search);
  const inviteCode = params.get('room');
  if (inviteCode) {
    setMode('multi');
    joinCodeInput.value = inviteCode.trim().toUpperCase();
    joinRoom(inviteCode);
  } else {
    setMode('single');
  }

  window.requestAnimationFrame(frame);
})();
