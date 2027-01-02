"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { ORIENTATIONS, GARBAGE_ID } = require("./tetrominoes");

const COLS = 10;
const ROWS = 20;
const MAX_LINES_PER_LOCK = 4;
const MAX_GARBAGE_PER_ATTACK = 4;
const MAX_MESSAGE_BYTES = 1024 * 1024;
const WS_MAGIC = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

function createEmptyBoard() {
  return Array.from({ length: ROWS }, () => Array(COLS).fill(0));
}

function cloneBoard(board) {
  return board.map((row) => row.slice());
}

function isBoard(board) {
  if (!Array.isArray(board) || board.length !== ROWS) return false;
  for (const row of board) {
    if (!Array.isArray(row) || row.length !== COLS) return false;
    for (const cell of row) {
      if (!Number.isInteger(cell) || cell < 0 || cell > GARBAGE_ID) return false;
    }
  }
  return true;
}

function isFullRow(row) {
  return row.every((cell) => cell !== 0);
}

function boardsEqual(a, b) {
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      if (a[y][x] !== b[y][x]) return false;
    }
  }
  return true;
}

function clearRows(board, rowsToClear) {
  const clearSet = new Set(rowsToClear);
  const remaining = [];
  for (let y = 0; y < ROWS; y++) {
    if (!clearSet.has(y)) remaining.push(board[y].slice());
  }
  while (remaining.length < ROWS) remaining.unshift(Array(COLS).fill(0));
  return remaining;
}

function applyGarbageRows(board, garbageRows) {
  const result = board.map((row) => row.slice());
  for (const row of garbageRows) {
    result.shift();
    result.push(row.slice());
  }
  return result;
}

function makeGarbageRows(count, rng) {
  const random = rng || Math.random;
  const rows = [];
  for (let i = 0; i < count; i++) {
    const hole = Math.floor(random() * COLS) % COLS;
    const row = Array(COLS).fill(GARBAGE_ID);
    row[hole] = 0;
    rows.push(row);
  }
  return rows;
}

function isRestingPlacement(board, cells, x, y) {
  const occupied = new Set(cells.map(([cx, cy]) => `${x + cx},${y + cy}`));
  for (const [cx, cy] of cells) {
    const px = x + cx;
    const py = y + cy;
    const below = py + 1;
    if (below >= ROWS) continue;
    if (board[below][px] !== 0) continue;
    if (occupied.has(`${px},${below}`)) continue;
    return false;
  }
  return true;
}

/**
 * Checks that `reportedBoard` can be produced from `previousBoard` by locking
 * one tetromino, clearing exactly `linesCleared` full rows, and then applying
 * the server-owned `appliedGarbageRows` that the client acknowledged.
 */
function validateLock(previousBoard, reportedBoard, linesCleared, appliedGarbageRows) {
  if (!isBoard(previousBoard) || !isBoard(reportedBoard)) return false;
  if (!Number.isInteger(linesCleared) || linesCleared < 0 || linesCleared > MAX_LINES_PER_LOCK) {
    return false;
  }
  if (!Array.isArray(appliedGarbageRows)) return false;
  if (appliedGarbageRows.length > ROWS) return false;
  for (const row of appliedGarbageRows) {
    if (!Array.isArray(row) || row.length !== COLS) return false;
    for (const cell of row) {
      if (!Number.isInteger(cell) || cell < 0 || cell > GARBAGE_ID) return false;
    }
  }
  // A settled board must never still contain a completed row.
  if (reportedBoard.some(isFullRow)) return false;

  for (const type of Object.keys(ORIENTATIONS)) {
    const pieceId = {
      I: 1, O: 2, T: 3, S: 4, Z: 5, J: 6, L: 7,
    }[type];
    for (const cells of ORIENTATIONS[type]) {
      const width = Math.max.apply(null, cells.map((c) => c[0])) + 1;
      const height = Math.max.apply(null, cells.map((c) => c[1])) + 1;
      for (let y = 0; y <= ROWS - height; y++) {
        for (let x = 0; x <= COLS - width; x++) {
          let fits = true;
          for (const [cx, cy] of cells) {
            if (previousBoard[y + cy][x + cx] !== 0) {
              fits = false;
              break;
            }
          }
          if (!fits) continue;
          if (!isRestingPlacement(previousBoard, cells, x, y)) continue;

          const locked = cloneBoard(previousBoard);
          for (const [cx, cy] of cells) locked[y + cy][x + cx] = pieceId;

          const fullRows = [];
          for (let row = 0; row < ROWS; row++) {
            if (isFullRow(locked[row])) fullRows.push(row);
          }
          if (fullRows.length !== linesCleared) continue;

          const cleared = clearRows(locked, fullRows);
          const finalBoard = applyGarbageRows(cleared, appliedGarbageRows);
          if (finalBoard.some(isFullRow)) continue;
          if (boardsEqual(finalBoard, reportedBoard)) return true;
        }
      }
    }
  }
  return false;
}

// ---------------------------------------------------------------------------
// Minimal dependency-free WebSocket server (RFC 6455, text frames)
// ---------------------------------------------------------------------------

function encodeFrame(opcode, payload) {
  const length = payload.length;
  let header;
  if (length < 126) {
    header = Buffer.alloc(2);
    header[1] = length;
  } else if (length < 65536) {
    header = Buffer.alloc(4);
    header[1] = 126;
    header.writeUInt16BE(length, 2);
  } else {
    header = Buffer.alloc(10);
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(length), 2);
  }
  header[0] = 0x80 | (opcode & 0x0f);
  return Buffer.concat([header, payload]);
}

class WebSocketConnection {
  constructor(socket) {
    this.socket = socket;
    this.buffer = Buffer.alloc(0);
    this.fragments = [];
    this.fragmentOpcode = null;
    this.closed = false;
    this.handlers = { message: [], close: [] };
    socket.on("data", (chunk) => this._onData(chunk));
    socket.on("close", () => this._finish());
    socket.on("error", () => this._finish());
  }

  on(event, handler) {
    if (!this.handlers[event]) this.handlers[event] = [];
    this.handlers[event].push(handler);
  }

  _emit(event, value) {
    for (const handler of this.handlers[event] || []) handler(value);
  }

  _finish() {
    if (this.closed) return;
    this.closed = true;
    this._emit("close");
  }

  sendJSON(value) {
    this.sendText(JSON.stringify(value));
  }

  sendText(text) {
    if (this.closed || this.socket.destroyed) return;
    try {
      this.socket.write(encodeFrame(0x1, Buffer.from(text, "utf8")));
    } catch (_) {
      this._finish();
    }
  }

  close(code = 1000) {
    if (this.closed) return;
    const payload = Buffer.alloc(2);
    payload.writeUInt16BE(code, 0);
    try {
      this.socket.write(encodeFrame(0x8, payload));
      this.socket.end();
    } catch (_) {
      // ignore
    }
    this._finish();
  }

  _sendControl(opcode, payload) {
    if (this.closed || this.socket.destroyed) return;
    try {
      this.socket.write(encodeFrame(opcode, payload));
    } catch (_) {
      this._finish();
    }
  }

  _processPayload(opcode, payload) {
    if (opcode === 0x1) {
      this._emit("message", payload.toString("utf8"));
    }
    // Binary messages are not used by the protocol.
  }

  _onData(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    while (this.buffer.length >= 2) {
      const b0 = this.buffer[0];
      const b1 = this.buffer[1];
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let length = b1 & 0x7f;
      let offset = 2;

      if (length === 126) {
        if (this.buffer.length < 4) return;
        length = this.buffer.readUInt16BE(2);
        offset = 4;
      } else if (length === 127) {
        if (this.buffer.length < 10) return;
        const big = this.buffer.readBigUInt64BE(2);
        if (big > BigInt(MAX_MESSAGE_BYTES)) {
          this.close(1009);
          return;
        }
        length = Number(big);
        offset = 10;
      }
      if (length > MAX_MESSAGE_BYTES) {
        this.close(1009);
        return;
      }

      let mask = null;
      if (masked) {
        if (this.buffer.length < offset + 4) return;
        mask = this.buffer.subarray(offset, offset + 4);
        offset += 4;
      }
      if (this.buffer.length < offset + length) return;

      const payload = Buffer.from(this.buffer.subarray(offset, offset + length));
      this.buffer = this.buffer.subarray(offset + length);
      if (mask) {
        for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4];
      }

      if (opcode === 0x8) {
        this._sendControl(0x8, payload.subarray(0, 2));
        try { this.socket.end(); } catch (_) { /* ignore */ }
        this._finish();
        return;
      }
      if (opcode === 0x9) {
        this._sendControl(0xA, payload);
        continue;
      }
      if (opcode === 0xA) continue;

      if (opcode === 0x0) {
        this.fragments.push(payload);
        if (fin && this.fragmentOpcode !== null) {
          const combined = Buffer.concat(this.fragments);
          const op = this.fragmentOpcode;
          this.fragments = [];
          this.fragmentOpcode = null;
          this._processPayload(op, combined);
        }
      } else if (opcode === 0x1 || opcode === 0x2) {
        if (fin) {
          this._processPayload(opcode, payload);
        } else {
          this.fragmentOpcode = opcode;
          this.fragments = [payload];
        }
      }
    }
  }
}

function attachWebSocket(httpServer, onConnection) {
  httpServer.on("upgrade", (req, socket) => {
    let pathname;
    try {
      pathname = new URL(req.url, "http://localhost").pathname;
    } catch (_) {
      socket.destroy();
      return;
    }
    if (pathname !== "/ws") {
      socket.write("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n");
      socket.destroy();
      return;
    }
    const key = req.headers["sec-websocket-key"];
    if (!key) {
      socket.write("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
      socket.destroy();
      return;
    }
    const accept = crypto.createHash("sha1").update(key + WS_MAGIC).digest("base64");
    socket.write(
      "HTTP/1.1 101 Switching Protocols\r\n" +
      "Upgrade: websocket\r\n" +
      "Connection: Upgrade\r\n" +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
    );
    const connection = new WebSocketConnection(socket);
    onConnection(connection);
  });
}

// ---------------------------------------------------------------------------
// Room / match handling
// ---------------------------------------------------------------------------

const ROOM_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ";

function generateRoomCode(rooms) {
  for (let attempt = 0; attempt < 1000; attempt++) {
    let code = "";
    for (let i = 0; i < 4; i++) {
      code += ROOM_ALPHABET[crypto.randomInt(0, ROOM_ALPHABET.length)];
    }
    if (!rooms.has(code)) return code;
  }
  throw new Error("Unable to allocate a room code");
}

function createMatchPlayer(connection, index) {
  return {
    connection,
    index,
    board: createEmptyBoard(),
    lines: 0,
    score: 0,
    level: 1,
    pendingGarbage: [],
  };
}

function createApp(options = {}) {
  const root = options.root || __dirname;
  const rooms = new Map();
  const connections = new Set();
  const rng = options.rng || Math.random;

  function send(connection, message) {
    connection.sendJSON(message);
  }

  function otherPlayer(room, player) {
    return room.players.find((p) => p !== player) || null;
  }

  function leaveRoom(connection) {
    const room = connection.room;
    if (!room) return;
    connection.room = null;
    const index = room.players.indexOf(connection.player);
    if (index === -1) return;
    const wasStarted = room.started && !room.over;
    room.players.splice(index, 1);
    connection.player = null;

    if (room.players.length === 0) {
      rooms.delete(room.code);
      return;
    }
    if (wasStarted) {
      room.over = true;
      const winner = room.players[0];
      send(winner.connection, {
        type: "match-over",
        reason: "forfeit",
        winner: winner.index,
        you: winner.index,
      });
    } else if (!room.started) {
      // A player waiting in the lobby left; drop the empty room.
      if (room.players.length === 0) rooms.delete(room.code);
    }
  }

  function handleMessage(connection, raw) {
    let message;
    try {
      message = JSON.parse(raw);
    } catch (_) {
      send(connection, { type: "error", message: "invalid-json" });
      return;
    }
    if (!message || typeof message !== "object" || typeof message.type !== "string") {
      send(connection, { type: "error", message: "invalid-message" });
      return;
    }

    switch (message.type) {
      case "create": {
        if (connection.room) {
          send(connection, { type: "error", message: "already-in-room" });
          return;
        }
        const code = generateRoomCode(rooms);
        const room = {
          code,
          players: [],
          started: false,
          over: false,
        };
        const player = createMatchPlayer(connection, 0);
        room.players.push(player);
        rooms.set(code, room);
        connection.room = room;
        connection.player = player;
        send(connection, { type: "created", code, player: 0 });
        return;
      }

      case "join": {
        if (connection.room) {
          send(connection, { type: "error", message: "already-in-room" });
          return;
        }
        const code = String(message.code || "").toUpperCase().trim();
        const room = rooms.get(code);
        if (!room) {
          send(connection, { type: "error", message: "room-not-found" });
          return;
        }
        if (room.started || room.over || room.players.length >= 2) {
          send(connection, { type: "error", message: "room-full" });
          return;
        }
        const player = createMatchPlayer(connection, 1);
        room.players.push(player);
        connection.room = room;
        connection.player = player;
        send(connection, { type: "joined", code, player: 1 });

        room.started = true;
        for (const p of room.players) {
          send(p.connection, {
            type: "start",
            code: room.code,
            player: p.index,
            opponent: otherPlayer(room, p).index,
          });
        }
        return;
      }

      case "lock": {
        const room = connection.room;
        const player = connection.player;
        if (!room || !player) {
          send(connection, { type: "error", message: "not-in-room" });
          return;
        }
        if (!room.started || room.over) {
          send(connection, { type: "lock-rejected", reason: "match-not-active" });
          return;
        }

        const appliedCount = message.appliedGarbage === undefined ? 0 : message.appliedGarbage;
        if (!Number.isInteger(appliedCount) || appliedCount < 0 || appliedCount > player.pendingGarbage.length) {
          send(connection, {
            type: "lock-rejected",
            reason: "invalid-garbage-ack",
            state: snapshotPlayer(player),
          });
          return;
        }
        const appliedRows = player.pendingGarbage.slice(0, appliedCount);

        const linesCleared = message.linesCleared;
        if (message.lines !== undefined &&
            (!Number.isInteger(message.lines) || message.lines !== player.lines + linesCleared)) {
          send(connection, {
            type: "lock-rejected",
            reason: "invalid-line-total",
            state: snapshotPlayer(player),
          });
          return;
        }

        if (!validateLock(player.board, message.board, linesCleared, appliedRows)) {
          send(connection, {
            type: "lock-rejected",
            reason: "invalid-lock",
            state: snapshotPlayer(player),
          });
          return;
        }

        // Commit the validated transition.
        player.pendingGarbage.splice(0, appliedCount);
        player.board = cloneBoard(message.board);
        player.lines += linesCleared;
        if (Number.isFinite(message.score) && message.score >= 0) {
          player.score = Math.floor(message.score);
        }
        if (Number.isFinite(message.level) && message.level >= 1) {
          player.level = Math.floor(message.level);
        }

        const opponent = otherPlayer(room, player);
        if (opponent) {
          send(opponent.connection, {
            type: "opponent",
            board: player.board,
            score: player.score,
            lines: player.lines,
            level: player.level,
          });
        }

        // The attack size comes from the validated line clear, never from a
        // client-supplied garbage count.
        const garbageCount = Math.min(MAX_GARBAGE_PER_ATTACK, linesCleared);
        if (garbageCount > 0 && opponent) {
          const garbageRows = makeGarbageRows(garbageCount, rng);
          opponent.pendingGarbage.push(...garbageRows);
          send(opponent.connection, {
            type: "garbage",
            count: garbageCount,
            rows: garbageRows,
          });
        }

        send(connection, {
          type: "lock-ok",
          lines: player.lines,
          linesCleared,
          pendingGarbage: player.pendingGarbage.length,
        });
        return;
      }

      case "topout": {
        const room = connection.room;
        const player = connection.player;
        if (!room || !player || !room.started || room.over) return;
        room.over = true;
        const opponent = otherPlayer(room, player);
        const winner = opponent ? opponent.index : player.index;
        for (const p of room.players) {
          send(p.connection, {
            type: "match-over",
            reason: "topout",
            winner,
            you: p.index,
          });
        }
        return;
      }

      case "leave": {
        leaveRoom(connection);
        send(connection, { type: "left" });
        return;
      }

      default:
        send(connection, { type: "error", message: "unknown-type" });
    }
  }

  function snapshotPlayer(player) {
    return {
      board: cloneBoard(player.board),
      lines: player.lines,
      score: player.score,
      level: player.level,
      pendingGarbage: player.pendingGarbage.map((row) => row.slice()),
    };
  }

  const httpServer = http.createServer((req, res) => {
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { "Content-Type": "text/plain" });
      res.end("Method Not Allowed");
      return;
    }
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
    } catch (_) {
      res.writeHead(400, { "Content-Type": "text/plain" });
      res.end("Bad Request");
      return;
    }
    if (pathname === "/health") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
      return;
    }
    if (pathname === "/") pathname = "/index.html";
    if (pathname === "/favicon.ico") {
      res.writeHead(204);
      res.end();
      return;
    }

    const filePath = path.resolve(root, "." + pathname);
    const rootWithSep = path.resolve(root) + path.sep;
    if (filePath !== path.resolve(root) && !filePath.startsWith(rootWithSep)) {
      res.writeHead(403, { "Content-Type": "text/plain" });
      res.end("Forbidden");
      return;
    }

    const mime = {
      ".html": "text/html; charset=utf-8",
      ".js": "application/javascript; charset=utf-8",
      ".css": "text/css; charset=utf-8",
      ".json": "application/json; charset=utf-8",
      ".md": "text/markdown; charset=utf-8",
    }[path.extname(filePath)] || "application/octet-stream";

    fs.readFile(filePath, (err, data) => {
      if (err) {
        res.writeHead(404, { "Content-Type": "text/plain" });
        res.end("Not Found");
        return;
      }
      res.writeHead(200, { "Content-Type": mime });
      if (req.method === "HEAD") res.end();
      else res.end(data);
    });
  });

  attachWebSocket(httpServer, (connection) => {
    connections.add(connection);
    connection.on("message", (raw) => handleMessage(connection, raw));
    connection.on("close", () => {
      leaveRoom(connection);
      connections.delete(connection);
    });
  });

  function close() {
    for (const connection of connections) connection.close();
    connections.clear();
    return new Promise((resolve) => httpServer.close(() => resolve()));
  }

  return { httpServer, rooms, connections, close };
}

function startServer(port = 0, host = "127.0.0.1", options = {}) {
  const app = createApp(options);
  return new Promise((resolve, reject) => {
    app.httpServer.once("error", reject);
    app.httpServer.listen(port, host, () => {
      const address = app.httpServer.address();
      resolve({
        ...app,
        port: address.port,
        host,
        url: `http://${host}:${address.port}`,
      });
    });
  });
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  startServer(port, "0.0.0.0").then(({ port: listeningPort }) => {
    console.log(`Tetris server listening on http://localhost:${listeningPort}`);
  }).catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = {
  COLS,
  ROWS,
  MAX_LINES_PER_LOCK,
  MAX_GARBAGE_PER_ATTACK,
  createEmptyBoard,
  makeGarbageRows,
  validateLock,
  createApp,
  startServer,
};
