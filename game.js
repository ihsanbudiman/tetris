(function () {
  "use strict";

  const { PIECES, TYPES, GARBAGE_ID, GARBAGE_COLOR, rotateMatrix } = window.TetrisPieces;
  const COLS = 10;
  const ROWS = 20;
  const CELL = 30;
  const OPPONENT_CELL = 15;

  const boardCanvas = document.getElementById("board");
  const boardCtx = boardCanvas.getContext("2d");
  const nextCanvas = document.getElementById("next");
  const nextCtx = nextCanvas.getContext("2d");
  const opponentCanvas = document.getElementById("opponent-board");
  const opponentCtx = opponentCanvas.getContext("2d");

  const scoreEl = document.getElementById("score");
  const levelEl = document.getElementById("level");
  const linesEl = document.getElementById("lines");
  const opponentScoreEl = document.getElementById("opponent-score");
  const pendingEl = document.getElementById("pending-garbage");

  const lobbyEl = document.getElementById("lobby");
  const lobbyStatusEl = document.getElementById("lobby-status");
  const roomInfoEl = document.getElementById("room-info");
  const inviteLinkEl = document.getElementById("invite-link");
  const joinCodeEl = document.getElementById("join-code");

  const gameOverEl = document.getElementById("game-over");
  const gameOverTitleEl = document.getElementById("game-over-title");
  const gameOverMessageEl = document.getElementById("game-over-message");
  const restartButton = document.getElementById("restart-button");
  const lobbyButton = document.getElementById("lobby-button");

  const colorById = {};
  for (const type of TYPES) colorById[PIECES[type].id] = PIECES[type].color;
  colorById[GARBAGE_ID] = GARBAGE_COLOR;

  let board = createBoard();
  let active = null;
  let nextType = null;
  let bag = [];
  let score = 0;
  let lines = 0;
  let level = 1;
  let gameOver = false;
  let matchOver = false;
  let started = false;
  let mode = "local";
  let dropCounter = 0;
  let lastTime = 0;

  let ws = null;
  let roomCode = null;
  let playerIndex = 0;
  let pendingGarbage = [];
  let opponentState = { board: createBoard(), score: 0, lines: 0, level: 1 };

  function createBoard() {
    return Array.from({ length: ROWS }, () => Array(COLS).fill(0));
  }

  function cloneMatrix(matrix) {
    return matrix.map((row) => row.slice());
  }

  function shuffle(array) {
    const copy = array.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function drawFromBag() {
    if (bag.length === 0) bag = shuffle(TYPES);
    return bag.pop();
  }

  function createActive(type) {
    const matrix = cloneMatrix(PIECES[type].matrix);
    const width = matrix[0].length;
    return {
      type,
      matrix,
      x: Math.floor((COLS - width) / 2),
      y: 0,
    };
  }

  function collides(matrix, offsetX, offsetY) {
    for (let y = 0; y < matrix.length; y++) {
      for (let x = 0; x < matrix[y].length; x++) {
        if (!matrix[y][x]) continue;
        const px = offsetX + x;
        const py = offsetY + y;
        if (px < 0 || px >= COLS || py >= ROWS) return true;
        if (py >= 0 && board[py][px] !== 0) return true;
      }
    }
    return false;
  }

  function spawnFromNext() {
    const type = nextType || drawFromBag();
    nextType = drawFromBag();
    active = createActive(type);
    if (collides(active.matrix, active.x, active.y)) {
      active = null;
      gameOver = true;
      onTopOut();
    }
  }

  function resetGame() {
    board = createBoard();
    bag = [];
    nextType = drawFromBag();
    score = 0;
    lines = 0;
    level = 1;
    gameOver = false;
    matchOver = false;
    dropCounter = 0;
    pendingGarbage = [];
    opponentState = { board: createBoard(), score: 0, lines: 0, level: 1 };
    spawnFromNext();
    updateHud();
    render();
  }

  function getDropInterval() {
    return Math.max(100, 800 - (level - 1) * 70);
  }

  function move(dx) {
    if (!active || gameOver || matchOver) return;
    if (!collides(active.matrix, active.x + dx, active.y)) {
      active.x += dx;
      render();
    }
  }

  function rotate(direction) {
    if (!active || gameOver || matchOver) return;
    const rotated = rotateMatrix(active.matrix, direction);
    const kicks = [[0, 0], [-1, 0], [1, 0], [-2, 0], [2, 0], [0, -1], [0, 1]];
    for (const [dx, dy] of kicks) {
      if (!collides(rotated, active.x + dx, active.y + dy)) {
        active.matrix = rotated;
        active.x += dx;
        active.y += dy;
        render();
        return;
      }
    }
  }

  function stepDown() {
    if (!active || gameOver || matchOver) return false;
    if (!collides(active.matrix, active.x, active.y + 1)) {
      active.y += 1;
      return true;
    }
    lockPiece();
    return false;
  }

  function hardDrop() {
    if (!active || gameOver || matchOver) return;
    let dropped = 0;
    while (!collides(active.matrix, active.x, active.y + 1)) {
      active.y += 1;
      dropped += 1;
    }
    score += dropped * 2;
    lockPiece();
  }

  function mergeActive() {
    if (!active) return;
    const pieceId = PIECES[active.type].id;
    for (let y = 0; y < active.matrix.length; y++) {
      for (let x = 0; x < active.matrix[y].length; x++) {
        if (!active.matrix[y][x]) continue;
        const px = active.x + x;
        const py = active.y + y;
        if (py >= 0 && py < ROWS && px >= 0 && px < COLS) {
          board[py][px] = pieceId;
        }
      }
    }
  }

  function clearFullRows() {
    const remaining = [];
    let cleared = 0;
    for (let y = 0; y < ROWS; y++) {
      if (board[y].every((cell) => cell !== 0)) {
        cleared += 1;
      } else {
        remaining.push(board[y].slice());
      }
    }
    while (remaining.length < ROWS) remaining.unshift(Array(COLS).fill(0));
    board = remaining;
    return cleared;
  }

  function applyPendingGarbage() {
    let applied = 0;
    while (pendingGarbage.length > 0) {
      const row = pendingGarbage.shift();
      board.shift();
      board.push(row.slice());
      applied += 1;
    }
    return applied;
  }

  function lockPiece() {
    if (!active) return;
    mergeActive();
    const cleared = clearFullRows();
    const lineScores = [0, 100, 300, 500, 800];
    score += lineScores[cleared] * level;
    lines += cleared;
    level = Math.floor(lines / 10) + 1;

    let appliedGarbage = 0;
    if (mode === "online") {
      appliedGarbage = applyPendingGarbage();
    } else {
      pendingGarbage = [];
    }

    active = null;
    if (mode === "online") {
      sendMessage({
        type: "lock",
        board: board.map((row) => row.slice()),
        linesCleared: cleared,
        appliedGarbage,
        lines,
        score,
        level,
      });
    }

    spawnFromNext();
    updateHud();
    render();
  }

  function onTopOut() {
    if (mode === "online") {
      sendMessage({ type: "topout", score });
      showGameOver("Top out", "Waiting for the match result...");
    } else {
      showGameOver("Game Over", `Final score: ${score}`);
    }
    updateHud();
  }

  function updateHud() {
    scoreEl.textContent = String(score);
    levelEl.textContent = String(level);
    linesEl.textContent = String(lines);
    opponentScoreEl.textContent = String(opponentState.score);
    if (pendingEl) pendingEl.textContent = String(pendingGarbage.length);
  }

  function drawCell(ctx, x, y, size, color) {
    ctx.fillStyle = color;
    ctx.fillRect(x * size, y * size, size - 1, size - 1);
  }

  function drawBoard(ctx, canvas, grid, cellSize, activePiece) {
    ctx.fillStyle = "#111827";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.strokeStyle = "rgba(255,255,255,0.05)";
    ctx.lineWidth = 1;
    for (let x = 0; x <= COLS; x++) {
      ctx.beginPath();
      ctx.moveTo(x * cellSize + 0.5, 0);
      ctx.lineTo(x * cellSize + 0.5, ROWS * cellSize);
      ctx.stroke();
    }
    for (let y = 0; y <= ROWS; y++) {
      ctx.beginPath();
      ctx.moveTo(0, y * cellSize + 0.5);
      ctx.lineTo(COLS * cellSize, y * cellSize + 0.5);
      ctx.stroke();
    }

    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const cell = grid[y][x];
        if (cell) drawCell(ctx, x, y, cellSize, colorById[cell] || "#ffffff");
      }
    }

    if (activePiece) {
      const color = PIECES[activePiece.type].color;
      for (let y = 0; y < activePiece.matrix.length; y++) {
        for (let x = 0; x < activePiece.matrix[y].length; x++) {
          if (activePiece.matrix[y][x]) {
            const px = activePiece.x + x;
            const py = activePiece.y + y;
            if (py >= 0) drawCell(ctx, px, py, cellSize, color);
          }
        }
      }
    }
  }

  function drawNext() {
    nextCtx.fillStyle = "#111827";
    nextCtx.fillRect(0, 0, nextCanvas.width, nextCanvas.height);
    if (!nextType) return;
    const matrix = PIECES[nextType].matrix;
    const cellSize = 24;
    const cells = [];
    for (let y = 0; y < matrix.length; y++) {
      for (let x = 0; x < matrix[y].length; x++) {
        if (matrix[y][x]) cells.push([x, y]);
      }
    }
    const minX = Math.min.apply(null, cells.map((c) => c[0]));
    const maxX = Math.max.apply(null, cells.map((c) => c[0]));
    const minY = Math.min.apply(null, cells.map((c) => c[1]));
    const maxY = Math.max.apply(null, cells.map((c) => c[1]));
    const width = (maxX - minX + 1) * cellSize;
    const height = (maxY - minY + 1) * cellSize;
    const offsetX = Math.floor((nextCanvas.width - width) / 2);
    const offsetY = Math.floor((nextCanvas.height - height) / 2);
    const color = PIECES[nextType].color;
    for (const [cx, cy] of cells) {
      nextCtx.fillStyle = color;
      nextCtx.fillRect(
        offsetX + (cx - minX) * cellSize,
        offsetY + (cy - minY) * cellSize,
        cellSize - 1,
        cellSize - 1
      );
    }
  }

  function render() {
    drawBoard(boardCtx, boardCanvas, board, CELL, active);
    drawBoard(opponentCtx, opponentCanvas, opponentState.board, OPPONENT_CELL, null);
    drawNext();
  }

  function showGameOver(title, message) {
    gameOverTitleEl.textContent = title;
    gameOverMessageEl.textContent = message;
    gameOverEl.classList.remove("hidden");
    restartButton.classList.toggle("hidden", mode === "online");
  }

  function hideOverlays() {
    gameOverEl.classList.add("hidden");
    lobbyEl.classList.add("hidden");
  }

  function showLobby() {
    lobbyEl.classList.remove("hidden");
    gameOverEl.classList.add("hidden");
  }

  function setLobbyStatus(text) {
    lobbyStatusEl.textContent = text;
  }

  function startLocalGame() {
    mode = "local";
    started = true;
    roomCode = null;
    hideOverlays();
    resetGame();
  }

  function startOnlineGame(message) {
    mode = "online";
    started = true;
    roomCode = message.code;
    playerIndex = message.player;
    hideOverlays();
    resetGame();
  }

  function returnToLobby() {
    if (ws) {
      sendMessage({ type: "leave" });
      try { ws.close(); } catch (_) { /* ignore */ }
      ws = null;
    }
    mode = "local";
    started = false;
    roomCode = null;
    playerIndex = 0;
    pendingGarbage = [];
    roomInfoEl.classList.add("hidden");
    inviteLinkEl.textContent = "";
    setLobbyStatus("");
    showLobby();
  }

  function sendMessage(message) {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(message));
    }
  }

  function connectWebSocket() {
    if (ws && ws.readyState === WebSocket.OPEN) return Promise.resolve(ws);
    return new Promise((resolve, reject) => {
      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      const socket = new WebSocket(`${protocol}//${window.location.host}/ws`);
      ws = socket;
      socket.addEventListener("open", () => resolve(socket));
      socket.addEventListener("error", () => reject(new Error("Connection failed")));
      socket.addEventListener("message", (event) => {
        let message;
        try {
          message = JSON.parse(event.data);
        } catch (_) {
          return;
        }
        handleServerMessage(message);
      });
      socket.addEventListener("close", () => {
        if (ws === socket) ws = null;
        if (mode === "online" && started && !matchOver) {
          matchOver = true;
          showGameOver("Disconnected", "The connection to the server was lost.");
        }
      });
    });
  }

  function handleServerMessage(message) {
    switch (message.type) {
      case "created":
        roomCode = message.code;
        playerIndex = message.player;
        roomInfoEl.classList.remove("hidden");
        inviteLinkEl.textContent = `${window.location.origin}${window.location.pathname}?room=${roomCode}`;
        setLobbyStatus(`Room ${roomCode}. Waiting for an opponent...`);
        break;
      case "joined":
        roomCode = message.code;
        playerIndex = message.player;
        setLobbyStatus("Joining room...");
        break;
      case "start":
        startOnlineGame(message);
        break;
      case "opponent":
        opponentState = {
          board: message.board,
          score: message.score,
          lines: message.lines,
          level: message.level,
        };
        updateHud();
        render();
        break;
      case "garbage":
        pendingGarbage.push(...message.rows);
        updateHud();
        break;
      case "lock-rejected":
        if (message.state) {
          board = message.state.board;
          lines = message.state.lines;
          score = message.state.score;
          level = message.state.level;
          pendingGarbage = message.state.pendingGarbage || [];
          // The rejected lock may have spawned the active piece against the
          // wrong board, so discard it and spawn from the restored state.
          active = null;
          if (!matchOver) {
            gameOver = false;
            spawnFromNext();
          }
          updateHud();
          render();
        }
        break;
      case "match-over": {
        matchOver = true;
        const won = message.winner === playerIndex;
        let title;
        let text;
        if (won) {
          title = "You win!";
          text = message.reason === "forfeit"
            ? "Your opponent disconnected."
            : "Your opponent topped out.";
        } else {
          title = "You lose";
          text = message.reason === "forfeit"
            ? "You disconnected."
            : "You topped out.";
        }
        showGameOver(title, text);
        break;
      }
      case "error":
        setLobbyStatus(`Error: ${message.message}`);
        break;
      default:
        break;
    }
  }

  async function createRoom() {
    try {
      await connectWebSocket();
      sendMessage({ type: "create" });
      setLobbyStatus("Creating room...");
    } catch (_) {
      setLobbyStatus("Could not connect to the server.");
    }
  }

  async function joinRoom(code) {
    const clean = String(code || "").toUpperCase().trim();
    if (!clean) {
      setLobbyStatus("Enter a room code first.");
      return;
    }
    try {
      await connectWebSocket();
      sendMessage({ type: "join", code: clean });
      setLobbyStatus("Joining room...");
    } catch (_) {
      setLobbyStatus("Could not connect to the server.");
    }
  }

  document.getElementById("solo-button").addEventListener("click", startLocalGame);
  document.getElementById("create-button").addEventListener("click", createRoom);
  document.getElementById("join-button").addEventListener("click", () => joinRoom(joinCodeEl.value));
  joinCodeEl.addEventListener("keydown", (event) => {
    if (event.key === "Enter") joinRoom(joinCodeEl.value);
  });
  restartButton.addEventListener("click", () => {
    if (mode === "local") resetGame();
  });
  lobbyButton.addEventListener("click", returnToLobby);

  window.addEventListener("keydown", (event) => {
    if (!started || gameOver || matchOver) return;
    if (event.key === "ArrowLeft" || event.key === "a" || event.key === "A") {
      event.preventDefault();
      move(-1);
    } else if (event.key === "ArrowRight" || event.key === "d" || event.key === "D") {
      event.preventDefault();
      move(1);
    } else if (event.key === "ArrowDown" || event.key === "s" || event.key === "S") {
      event.preventDefault();
      if (stepDown()) dropCounter = 0;
    } else if (event.key === "ArrowUp" || event.key === "x" || event.key === "X") {
      event.preventDefault();
      rotate(1);
    } else if (event.key === "z" || event.key === "Z") {
      event.preventDefault();
      rotate(-1);
    } else if (event.key === " ") {
      event.preventDefault();
      hardDrop();
    }
  });

  function loop(time) {
    if (!lastTime) lastTime = time;
    const delta = time - lastTime;
    lastTime = time;
    if (started && !gameOver && !matchOver) {
      dropCounter += delta;
      if (dropCounter >= getDropInterval()) {
        dropCounter = 0;
        stepDown();
      }
    }
    render();
    window.requestAnimationFrame(loop);
  }

  // Auto-join when opened through an invite link.
  const params = new URLSearchParams(window.location.search);
  const inviteCode = params.get("room");
  if (inviteCode) {
    joinCodeEl.value = inviteCode.toUpperCase();
    joinRoom(inviteCode);
  }

  resetGame();
  started = false;
  showLobby();
  window.requestAnimationFrame(loop);
})();
