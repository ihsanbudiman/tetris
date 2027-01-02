(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.TetrisPieces = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // Each piece has a stable numeric id so the board can be sent to the server
  // without relying on colours or browser-only objects.
  const PIECES = {
    I: { id: 1, color: "#4dd0e1", matrix: [[0, 0, 0, 0], [1, 1, 1, 1], [0, 0, 0, 0], [0, 0, 0, 0]] },
    O: { id: 2, color: "#ffd54f", matrix: [[1, 1], [1, 1]] },
    T: { id: 3, color: "#ba68c8", matrix: [[0, 1, 0], [1, 1, 1], [0, 0, 0]] },
    S: { id: 4, color: "#81c784", matrix: [[0, 1, 1], [1, 1, 0], [0, 0, 0]] },
    Z: { id: 5, color: "#e57373", matrix: [[1, 1, 0], [0, 1, 1], [0, 0, 0]] },
    J: { id: 6, color: "#64b5f6", matrix: [[1, 0, 0], [1, 1, 1], [0, 0, 0]] },
    L: { id: 7, color: "#ffb74d", matrix: [[0, 0, 1], [1, 1, 1], [0, 0, 0]] },
  };

  const GARBAGE_ID = 8;
  const GARBAGE_COLOR = "#78909c";
  const TYPES = Object.keys(PIECES);

  function rotateMatrix(matrix, direction) {
    const size = matrix.length;
    const result = Array.from({ length: size }, () => Array(size).fill(0));
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (direction < 0) {
          result[size - 1 - x][y] = matrix[y][x];
        } else {
          result[x][size - 1 - y] = matrix[y][x];
        }
      }
    }
    return result;
  }

  function matrixToCells(matrix) {
    const cells = [];
    for (let y = 0; y < matrix.length; y++) {
      for (let x = 0; x < matrix[y].length; x++) {
        if (matrix[y][x]) cells.push([x, y]);
      }
    }
    return cells;
  }

  function normalizeCells(cells) {
    const minX = Math.min.apply(null, cells.map((c) => c[0]));
    const minY = Math.min.apply(null, cells.map((c) => c[1]));
    return cells
      .map((c) => [c[0] - minX, c[1] - minY])
      .sort((a, b) => (a[1] - b[1]) || (a[0] - b[0]));
  }

  function cellsKey(cells) {
    return cells.map((c) => c.join(",")).join(";");
  }

  // All unique rotations, normalised to their own bounding box. The server
  // uses these to check that a reported lock is a physically legal placement.
  const ORIENTATIONS = {};
  TYPES.forEach((type) => {
    const seen = new Set();
    const list = [];
    let matrix = PIECES[type].matrix;
    for (let i = 0; i < 4; i++) {
      const cells = normalizeCells(matrixToCells(matrix));
      const key = cellsKey(cells);
      if (!seen.has(key)) {
        seen.add(key);
        list.push(cells);
      }
      matrix = rotateMatrix(matrix, 1);
    }
    ORIENTATIONS[type] = list;
  });

  return {
    PIECES,
    TYPES,
    GARBAGE_ID,
    GARBAGE_COLOR,
    ORIENTATIONS,
    rotateMatrix,
    matrixToCells,
  };
});
