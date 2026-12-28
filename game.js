(() => {
  "use strict";

  const COLS = 10;
  const ROWS = 20;
  const BLOCK_SIZE = 30;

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

  const board = createBoard();

  function renderNextPreview() {
    nextCtx.clearRect(0, 0, nextCanvas.width, nextCanvas.height);
    nextCtx.fillStyle = "#0b0d14";
    nextCtx.fillRect(0, 0, nextCanvas.width, nextCanvas.height);
  }

  function render() {
    drawBoard(playfieldCtx, board);
    renderNextPreview();
  }

  function loop() {
    render();
    requestAnimationFrame(loop);
  }

  // Expose helpers so pieces can be drawn manually for testing in the console.
  window.Tetris = {
    COLS,
    ROWS,
    BLOCK_SIZE,
    TETROMINOES,
    createBoard,
    drawCell,
    drawBoard,
    drawPiece,
    render,
    board,
  };

  render();
  requestAnimationFrame(loop);
})();
