/*
 * Tetris core rules. Kept free of DOM access so it can be used by the browser
 * game and by the Node test suite.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.TetrisCore = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const COLS = 10;
  const ROWS = 20;

  const COLORS = {
    I: '#22d3ee',
    O: '#facc15',
    T: '#a855f7',
    S: '#22c55e',
    Z: '#ef4444',
    J: '#3b82f6',
    L: '#f97316',
    G: '#64748b'
  };

  // Base matrices. Rotations are generated from these.
  const BASE_SHAPES = {
    I: [
      [0, 0, 0, 0],
      [1, 1, 1, 1],
      [0, 0, 0, 0],
      [0, 0, 0, 0]
    ],
    O: [
      [1, 1],
      [1, 1]
    ],
    T: [
      [0, 1, 0],
      [1, 1, 1],
      [0, 0, 0]
    ],
    S: [
      [0, 1, 1],
      [1, 1, 0],
      [0, 0, 0]
    ],
    Z: [
      [1, 1, 0],
      [0, 1, 1],
      [0, 0, 0]
    ],
    J: [
      [1, 0, 0],
      [1, 1, 1],
      [0, 0, 0]
    ],
    L: [
      [0, 0, 1],
      [1, 1, 1],
      [0, 0, 0]
    ]
  };

  const TYPES = Object.keys(BASE_SHAPES);

  function rotateCW(matrix) {
    const size = matrix.length;
    const out = Array.from({ length: size }, () => Array(size).fill(0));
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        out[y][x] = matrix[size - 1 - x][y];
      }
    }
    return out;
  }

  const SHAPES = {};
  for (const type of TYPES) {
    const rotations = [BASE_SHAPES[type]];
    // O does not need multiple orientations.
    const count = type === 'O' ? 1 : 4;
    for (let i = 1; i < count; i++) {
      rotations.push(rotateCW(rotations[i - 1]));
    }
    SHAPES[type] = rotations;
  }

  // Wall-kick candidates, tried in order for both rotation directions.
  const KICKS = [
    [0, 0],
    [-1, 0],
    [1, 0],
    [0, -1],
    [-1, -1],
    [1, -1],
    [-2, 0],
    [2, 0],
    [0, -2]
  ];

  const LINE_SCORES = [0, 100, 300, 500, 800];
  const ATTACK_TABLE = [0, 1, 2, 3, 4];

  function attackForLines(lines) {
    if (lines <= 0) return 0;
    return ATTACK_TABLE[Math.min(lines, 4)] || 0;
  }

  class Game {
    constructor(options) {
      const opts = options || {};
      this.cols = opts.cols || COLS;
      this.rows = opts.rows || ROWS;
      this.random = typeof opts.random === 'function' ? opts.random : Math.random;
      this.onEvent = typeof opts.onEvent === 'function' ? opts.onEvent : null;
      this.reset();
    }

    reset() {
      this.grid = Array.from({ length: this.rows }, () =>
        Array(this.cols).fill(null)
      );
      this.bag = [];
      this.score = 0;
      this.lines = 0;
      this.level = 1;
      this.pendingGarbage = 0;
      this.gravityTimer = 0;
      this.gameOver = false;
      this.active = null;
      this.nextType = this.drawType();
      this.spawnPiece();
      return this;
    }

    emit(event) {
      if (this.onEvent) this.onEvent(event);
    }

    drawType() {
      if (this.bag.length === 0) {
        this.bag = TYPES.slice();
        // Fisher-Yates shuffle with the injectable random source.
        for (let i = this.bag.length - 1; i > 0; i--) {
          const j = Math.floor(this.random() * (i + 1));
          const tmp = this.bag[i];
          this.bag[i] = this.bag[j];
          this.bag[j] = tmp;
        }
      }
      return this.bag.pop();
    }

    makePiece(type) {
      const matrix = SHAPES[type][0].map((row) => row.slice());
      const width = matrix.length;
      return {
        type: type,
        rotation: 0,
        matrix: matrix,
        x: Math.floor((this.cols - width) / 2),
        y: 0
      };
    }

    spawnPiece() {
      const type = this.nextType;
      this.nextType = this.drawType();
      const piece = this.makePiece(type);
      if (this.collides(piece.matrix, piece.x, piece.y)) {
        this.active = null;
        this.gameOver = true;
        this.emit({ type: 'gameover' });
        return false;
      }
      this.active = piece;
      this.gravityTimer = 0;
      return true;
    }

    collides(matrix, x, y) {
      for (let row = 0; row < matrix.length; row++) {
        for (let col = 0; col < matrix[row].length; col++) {
          if (!matrix[row][col]) continue;
          const gx = x + col;
          const gy = y + row;
          if (gx < 0 || gx >= this.cols || gy >= this.rows) return true;
          if (gy >= 0 && this.grid[gy][gx]) return true;
        }
      }
      return false;
    }

    moveLeft() {
      return this.shift(-1, 0);
    }

    moveRight() {
      return this.shift(1, 0);
    }

    shift(dx, dy) {
      if (this.gameOver || !this.active) return false;
      const nextX = this.active.x + dx;
      const nextY = this.active.y + dy;
      if (this.collides(this.active.matrix, nextX, nextY)) return false;
      this.active.x = nextX;
      this.active.y = nextY;
      return true;
    }

    rotate(direction) {
      if (this.gameOver || !this.active) return false;
      const type = this.active.type;
      const rotations = SHAPES[type];
      if (rotations.length === 1) return true;
      const step = direction < 0 ? -1 : 1;
      const nextRotation =
        (this.active.rotation + step + rotations.length) % rotations.length;
      const matrix = rotations[nextRotation];
      for (const kick of KICKS) {
        const nx = this.active.x + kick[0];
        const ny = this.active.y + kick[1];
        if (!this.collides(matrix, nx, ny)) {
          this.active.rotation = nextRotation;
          this.active.matrix = matrix;
          this.active.x = nx;
          this.active.y = ny;
          return true;
        }
      }
      return false;
    }

    rotateCW() {
      return this.rotate(1);
    }

    rotateCCW() {
      return this.rotate(-1);
    }

    softDrop() {
      if (this.gameOver || !this.active) return false;
      if (this.shift(0, 1)) {
        this.score += 1;
        return true;
      }
      this.lockPiece();
      return false;
    }

    hardDrop() {
      if (this.gameOver || !this.active) return 0;
      let distance = 0;
      while (
        !this.collides(
          this.active.matrix,
          this.active.x,
          this.active.y + distance + 1
        )
      ) {
        distance++;
      }
      this.active.y += distance;
      this.score += distance * 2;
      this.lockPiece();
      return distance;
    }

    getDropInterval() {
      // Starts at 1 second and speeds up smoothly, capped at 80ms.
      return Math.max(80, 1000 * Math.pow(0.85, this.level - 1));
    }

    update(deltaMs) {
      if (this.gameOver || !this.active) return;
      const interval = this.getDropInterval();
      this.gravityTimer += Math.max(0, deltaMs);
      while (this.gravityTimer >= interval && this.active && !this.gameOver) {
        this.gravityTimer -= interval;
        if (!this.shift(0, 1)) {
          this.lockPiece();
          break;
        }
      }
    }

    lockPiece() {
      if (!this.active) return;
      const piece = this.active;
      let lockedAboveTop = false;
      for (let row = 0; row < piece.matrix.length; row++) {
        for (let col = 0; col < piece.matrix[row].length; col++) {
          if (!piece.matrix[row][col]) continue;
          const gx = piece.x + col;
          const gy = piece.y + row;
          if (gy < 0) {
            lockedAboveTop = true;
          } else if (gy < this.rows && gx >= 0 && gx < this.cols) {
            this.grid[gy][gx] = piece.type;
          }
        }
      }
      this.active = null;

      const cleared = this.clearLines();
      if (cleared > 0) {
        this.score += LINE_SCORES[Math.min(cleared, 4)] * this.level;
        this.lines += cleared;
        this.level = Math.floor(this.lines / 10) + 1;
      }

      const attack = attackForLines(cleared);

      if (this.pendingGarbage > 0) {
        const incoming = this.pendingGarbage;
        this.pendingGarbage = 0;
        this.addGarbage(incoming);
      }

      this.emit({
        type: 'lock',
        cleared: cleared,
        attack: attack,
        score: this.score,
        lines: this.lines,
        level: this.level
      });

      if (lockedAboveTop || this.gameOver) {
        if (!this.gameOver) {
          this.gameOver = true;
          this.emit({ type: 'gameover' });
        }
        return;
      }

      this.spawnPiece();
    }

    clearLines() {
      let cleared = 0;
      const kept = [];
      for (let y = 0; y < this.rows; y++) {
        const full = this.grid[y].every((cell) => cell !== null);
        if (full) {
          cleared++;
        } else {
          kept.push(this.grid[y]);
        }
      }
      while (kept.length < this.rows) {
        kept.unshift(Array(this.cols).fill(null));
      }
      this.grid = kept;
      return cleared;
    }

    queueGarbage(count) {
      const amount = Math.max(0, Math.floor(Number(count) || 0));
      this.pendingGarbage += amount;
    }

    addGarbage(count) {
      const amount = Math.max(0, Math.floor(Number(count) || 0));
      for (let i = 0; i < amount; i++) {
        const row = Array(this.cols).fill('G');
        const hole = Math.floor(this.random() * this.cols) % this.cols;
        row[hole] = null;
        const removed = this.grid.shift();
        if (removed && removed.some((cell) => cell !== null)) {
          this.gameOver = true;
        }
        this.grid.push(row);
      }
      if (this.gameOver) {
        this.active = null;
        this.emit({ type: 'gameover' });
      }
      return amount;
    }

    // Compact snapshot used to show the opponent's playfield.
    snapshot() {
      const activeCells = [];
      if (this.active) {
        const m = this.active.matrix;
        for (let row = 0; row < m.length; row++) {
          for (let col = 0; col < m[row].length; col++) {
            if (!m[row][col]) continue;
            const gx = this.active.x + col;
            const gy = this.active.y + row;
            if (gy >= 0 && gy < this.rows && gx >= 0 && gx < this.cols) {
              activeCells.push([gx, gy, this.active.type]);
            }
          }
        }
      }
      return {
        grid: this.grid.map((row) => row.slice()),
        activeCells: activeCells,
        score: this.score,
        lines: this.lines,
        level: this.level,
        gameOver: this.gameOver
      };
    }
  }

  return {
    COLS: COLS,
    ROWS: ROWS,
    COLORS: COLORS,
    SHAPES: SHAPES,
    TYPES: TYPES,
    LINE_SCORES: LINE_SCORES,
    attackForLines: attackForLines,
    rotateCW: rotateCW,
    Game: Game
  };
});
