(() => {
  "use strict";

  const COLS = 10;
  const ROWS = 20;
  const BLOCK_SIZE = 30;
  const DROP_INTERVAL = 800;
  const MIN_DROP_INTERVAL = 100;
  const LEVEL_SPEEDUP = 70;
  const LINES_PER_LEVEL = 10;
  const HARD_DROP_POINTS = 2;
  const LINE_SCORES = {
    1: 100,
    2: 300,
    3: 500,
    4: 800,
  };

  const WALL_KICKS = [
    [0, 0],
    [-1, 0],
    [1, 0],
    [-2, 0],
    [2, 0],
    [0, -1],
    [-1, -1],
    [1, -1],
    [0, 1],
    [-1, 1],
    [1, 1],
    [-2, -1],
    [2, -1],
  ];

  const COLORS = {
    I: "#00f0f0",
    O: "#f0f000",
    T: "#a000f0",
    S: "#00f000",
    Z: "#f00000",
    J: "#0000f0",
    L: "#f0a000",
  };

  const SHAPES = {
    I: [
      [0, 0, 0, 0],
      [1, 1, 1, 1],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ],
    O: [
      [1, 1],
      [1, 1],
    ],
    T: [
      [0, 1, 0],
      [1, 1, 1],
      [0, 0, 0],
    ],
    S: [
      [0, 1, 1],
      [1, 1, 0],
      [0, 0, 0],
    ],
    Z: [
      [1, 1, 0],
      [0, 1, 1],
      [0, 0, 0],
    ],
    J: [
      [1, 0, 0],
      [1, 1, 1],
      [0, 0, 0],
    ],
    L: [
      [0, 0, 1],
      [1, 1, 1],
      [0, 0, 0],
    ],
  };

  const TETROMINOES = Object.fromEntries(
    Object.keys(SHAPES).map((type) => [
      type,
      { type, color: COLORS[type], shape: SHAPES[type] },
    ])
  );

  function createBoard() {
    return Array.from({ length: ROWS }, () => Array(COLS).fill(null));
  }

  function drawCell(ctx, x, y, color, size = BLOCK_SIZE) {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, size, size);

    ctx.strokeStyle = "rgba(0, 0, 0, 0.35)";
    ctx.lineWidth = Math.max(1, size * 0.06);
    ctx.strokeRect(x + 0.5, y + 0.5, size - 1, size - 1);

    ctx.fillStyle = "rgba(255, 255, 255, 0.18)";
    ctx.fillRect(x + size * 0.12, y + size * 0.12, size * 0.76, size * 0.16);
  }

  function drawBoard(ctx, board) {
    ctx.clearRect(0, 0, COLS * BLOCK_SIZE, ROWS * BLOCK_SIZE);

    ctx.fillStyle = "#0b0d14";
    ctx.fillRect(0, 0, COLS * BLOCK_SIZE, ROWS * BLOCK_SIZE);

    ctx.strokeStyle = "rgba(255, 255, 255, 0.06)";
    ctx.lineWidth = 1;

    for (let col = 1; col < COLS; col++) {
      const x = col * BLOCK_SIZE + 0.5;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, ROWS * BLOCK_SIZE);
      ctx.stroke();
    }

    for (let row = 1; row < ROWS; row++) {
      const y = row * BLOCK_SIZE + 0.5;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(COLS * BLOCK_SIZE, y);
      ctx.stroke();
    }

    for (let row = 0; row < ROWS; row++) {
      for (let col = 0; col < COLS; col++) {
        const color = board[row][col];
        if (color) {
          drawCell(ctx, col * BLOCK_SIZE, row * BLOCK_SIZE, color);
        }
      }
    }
  }

  /**
   * Draw a tetromino at a grid position.
   * `piece` may be a tetromino type ("T"), a TETROMINOES entry, or a shape matrix.
   */
  function drawPiece(ctx, piece, gridX, gridY, color, cellSize = BLOCK_SIZE) {
    let shape;
    let pieceColor = color;

    if (typeof piece === "string") {
      const definition = TETROMINOES[piece.toUpperCase()];
      if (!definition) {
        return;
      }
      shape = definition.shape;
      pieceColor = pieceColor || definition.color;
    } else if (Array.isArray(piece)) {
      shape = piece;
      pieceColor = pieceColor || "#ffffff";
    } else if (piece && Array.isArray(piece.shape)) {
      shape = piece.shape;
      pieceColor = pieceColor || piece.color;
    } else {
      return;
    }

    pieceColor = pieceColor || "#ffffff";

    for (let row = 0; row < shape.length; row++) {
      for (let col = 0; col < shape[row].length; col++) {
        if (shape[row][col]) {
          drawCell(
            ctx,
            (gridX + col) * cellSize,
            (gridY + row) * cellSize,
            pieceColor,
            cellSize
          );
        }
      }
    }
  }

  const playfieldCanvas = document.getElementById("playfield");
  const playfieldCtx = playfieldCanvas.getContext("2d");
  const nextCanvas = document.getElementById("next-piece");
  const nextCtx = nextCanvas.getContext("2d");
  const scoreElement = document.getElementById("score");
  const levelElement = document.getElementById("level");
  const gameOverElement = document.getElementById("game-over");
  const finalScoreElement = document.getElementById("final-score");
  const restartButton = document.getElementById("restart");

  const board = createBoard();
  const PIECE_TYPES = Object.keys(SHAPES);

  let activePiece = null;
  let gameOver = false;
  let dropCounter = 0;
  let lastTime = 0;
  let score = 0;
  let lines = 0;
  let level = 1;
  let nextPieceType = null;

  function randomPieceType() {
    return PIECE_TYPES[Math.floor(Math.random() * PIECE_TYPES.length)];
  }

  function getDropInterval(currentLevel = level) {
    return Math.max(
      MIN_DROP_INTERVAL,
      DROP_INTERVAL - (currentLevel - 1) * LEVEL_SPEEDUP
    );
  }

  function updateScoreDisplay() {
    if (scoreElement) {
      scoreElement.textContent = String(score);
    }
  }

  function updateLevelDisplay() {
    if (levelElement) {
      levelElement.textContent = String(level);
    }
  }

  function updateHud() {
    updateScoreDisplay();
    updateLevelDisplay();
  }

  function addScore(points) {
    if (!points) {
      return;
    }
    score += points;
    updateScoreDisplay();
  }

  function handleLinesCleared(linesCleared) {
    if (linesCleared <= 0) {
      return;
    }

    addScore((LINE_SCORES[linesCleared] || 0) * level);
    lines += linesCleared;

    const nextLevel = Math.floor(lines / LINES_PER_LEVEL) + 1;
    if (nextLevel > level) {
      level = nextLevel;
      updateLevelDisplay();
    }
  }

  function showGameOver() {
    if (finalScoreElement) {
      finalScoreElement.textContent = String(score);
    }
    if (gameOverElement) {
      gameOverElement.classList.remove("hidden");
    }
  }

  function hideGameOver() {
    if (gameOverElement) {
      gameOverElement.classList.add("hidden");
    }
  }

  function createPiece(type = randomPieceType()) {
    const definition = TETROMINOES[type];
    if (!definition) {
      return null;
    }

    const shape = definition.shape.map((row) => row.slice());
    const width = shape[0].length;

    return {
      type: definition.type,
      color: definition.color,
      shape,
      x: Math.floor((COLS - width) / 2),
      y: 0,
    };
  }

  function isValidPosition(shape, gridX, gridY) {
    for (let row = 0; row < shape.length; row++) {
      for (let col = 0; col < shape[row].length; col++) {
        if (!shape[row][col]) {
          continue;
        }

        const boardX = gridX + col;
        const boardY = gridY + row;

        if (boardX < 0 || boardX >= COLS || boardY < 0 || boardY >= ROWS) {
          return false;
        }

        if (board[boardY][boardX]) {
          return false;
        }
      }
    }

    return true;
  }

  function spawnPiece(type) {
    const spawnType = type || nextPieceType || randomPieceType();
    const piece = createPiece(spawnType);
    if (!piece || !isValidPosition(piece.shape, piece.x, piece.y)) {
      activePiece = null;
      gameOver = true;
      showGameOver();
      return false;
    }

    activePiece = piece;
    nextPieceType = randomPieceType();
    dropCounter = 0;
    return true;
  }

  function movePiece(dx, dy) {
    if (!activePiece || gameOver) {
      return false;
    }

    if (!isValidPosition(activePiece.shape, activePiece.x + dx, activePiece.y + dy)) {
      return false;
    }

    activePiece.x += dx;
    activePiece.y += dy;
    return true;
  }

  function moveLeft() {
    return movePiece(-1, 0);
  }

  function moveRight() {
    return movePiece(1, 0);
  }

  function moveDown() {
    return movePiece(0, 1);
  }

  function softDrop() {
    if (!activePiece || gameOver) {
      return false;
    }

    if (moveDown()) {
      dropCounter = 0;
      return true;
    }

    lockPiece();
    return false;
  }

  function hardDrop() {
    if (!activePiece || gameOver) {
      return 0;
    }

    let distance = 0;
    while (moveDown()) {
      distance++;
    }

    addScore(distance * HARD_DROP_POINTS);
    lockPiece();
    return distance;
  }

  function rotateMatrix(shape, direction) {
    const rows = shape.length;
    const cols = shape[0].length;
    const rotated = Array.from({ length: cols }, () => Array(rows).fill(0));

    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        if (direction >= 0) {
          rotated[col][rows - 1 - row] = shape[row][col];
        } else {
          rotated[cols - 1 - col][row] = shape[row][col];
        }
      }
    }

    return rotated;
  }

  function rotate(direction = 1) {
    if (!activePiece || gameOver) {
      return false;
    }

    const rotated = rotateMatrix(activePiece.shape, direction);

    for (const [dx, dy] of WALL_KICKS) {
      const nextX = activePiece.x + dx;
      const nextY = activePiece.y + dy;

      if (isValidPosition(rotated, nextX, nextY)) {
        activePiece.shape = rotated;
        activePiece.x = nextX;
        activePiece.y = nextY;
        return true;
      }
    }

    return false;
  }

  function clearLines() {
    let linesCleared = 0;

    for (let row = ROWS - 1; row >= 0; row--) {
      if (board[row].every((cell) => cell !== null)) {
        board.splice(row, 1);
        board.unshift(Array(COLS).fill(null));
        linesCleared++;
        row++;
      }
    }

    return linesCleared;
  }

  function lockPiece() {
    if (!activePiece) {
      return 0;
    }

    const { shape, x, y, color } = activePiece;

    for (let row = 0; row < shape.length; row++) {
      for (let col = 0; col < shape[row].length; col++) {
        if (!shape[row][col]) {
          continue;
        }

        const boardX = x + col;
        const boardY = y + row;
        if (boardX >= 0 && boardX < COLS && boardY >= 0 && boardY < ROWS) {
          board[boardY][boardX] = color;
        }
      }
    }

    const linesCleared = clearLines();
    handleLinesCleared(linesCleared);
    activePiece = null;
    spawnPiece();
    return linesCleared;
  }

  function update(delta) {
    if (gameOver || !activePiece) {
      return;
    }

    dropCounter += delta;

    if (dropCounter >= getDropInterval()) {
      dropCounter = 0;
      if (!moveDown()) {
        lockPiece();
      }
    }
  }

  function renderNextPreview() {
    nextCtx.clearRect(0, 0, nextCanvas.width, nextCanvas.height);
    nextCtx.fillStyle = "#0b0d14";
    nextCtx.fillRect(0, 0, nextCanvas.width, nextCanvas.height);

    if (!nextPieceType) {
      return;
    }

    const definition = TETROMINOES[nextPieceType];
    if (!definition) {
      return;
    }

    const shape = definition.shape;
    let minRow = Infinity;
    let maxRow = -Infinity;
    let minCol = Infinity;
    let maxCol = -Infinity;

    for (let row = 0; row < shape.length; row++) {
      for (let col = 0; col < shape[row].length; col++) {
        if (shape[row][col]) {
          minRow = Math.min(minRow, row);
          maxRow = Math.max(maxRow, row);
          minCol = Math.min(minCol, col);
          maxCol = Math.max(maxCol, col);
        }
      }
    }

    if (minRow === Infinity) {
      return;
    }

    const cellSize = 24;
    const width = (maxCol - minCol + 1) * cellSize;
    const height = (maxRow - minRow + 1) * cellSize;
    const offsetX = (nextCanvas.width - width) / 2;
    const offsetY = (nextCanvas.height - height) / 2;

    for (let row = minRow; row <= maxRow; row++) {
      for (let col = minCol; col <= maxCol; col++) {
        if (shape[row][col]) {
          drawCell(
            nextCtx,
            offsetX + (col - minCol) * cellSize,
            offsetY + (row - minRow) * cellSize,
            definition.color,
            cellSize
          );
        }
      }
    }
  }

  function restartGame() {
    for (let row = 0; row < ROWS; row++) {
      board[row].fill(null);
    }

    score = 0;
    lines = 0;
    level = 1;
    gameOver = false;
    dropCounter = 0;
    lastTime = 0;
    activePiece = null;
    nextPieceType = randomPieceType();

    hideGameOver();
    updateHud();
    spawnPiece();
    render();
  }

  function render() {
    drawBoard(playfieldCtx, board);

    if (activePiece) {
      drawPiece(
        playfieldCtx,
        activePiece,
        activePiece.x,
        activePiece.y,
        activePiece.color
      );
    }

    renderNextPreview();
  }

  function loop(timestamp) {
    if (!lastTime) {
      lastTime = timestamp;
    }

    const delta = Math.min(timestamp - lastTime, 100);
    lastTime = timestamp;

    update(delta);
    render();
    requestAnimationFrame(loop);
  }

  window.addEventListener("keydown", (event) => {
    switch (event.key) {
      case "ArrowLeft":
      case "a":
      case "A":
        moveLeft();
        break;
      case "ArrowRight":
      case "d":
      case "D":
        moveRight();
        break;
      case "ArrowDown":
      case "s":
      case "S":
        softDrop();
        break;
      case "ArrowUp":
      case "w":
      case "W":
      case "x":
      case "X":
        rotate(1);
        break;
      case "z":
      case "Z":
        rotate(-1);
        break;
      case " ":
        if (!event.repeat) {
          hardDrop();
        }
        break;
      default:
        return;
    }

    event.preventDefault();
  });

  if (restartButton) {
    restartButton.addEventListener("click", restartGame);
  }

  // Expose helpers so pieces can be drawn and tested from the console.
  window.Tetris = {
    COLS,
    ROWS,
    BLOCK_SIZE,
    DROP_INTERVAL,
    LINE_SCORES,
    TETROMINOES,
    createBoard,
    createPiece,
    drawCell,
    drawBoard,
    drawPiece,
    isValidPosition,
    rotateMatrix,
    spawnPiece,
    movePiece,
    moveLeft,
    moveRight,
    moveDown,
    softDrop,
    hardDrop,
    rotate,
    clearLines,
    lockPiece,
    update,
    render,
    restartGame,
    getDropInterval,
    board,
    get activePiece() {
      return activePiece;
    },
    get gameOver() {
      return gameOver;
    },
    get score() {
      return score;
    },
    get level() {
      return level;
    },
    get lines() {
      return lines;
    },
    get nextPieceType() {
      return nextPieceType;
    },
  };

  nextPieceType = randomPieceType();
  updateHud();
  spawnPiece();
  render();
  requestAnimationFrame(loop);
})();
