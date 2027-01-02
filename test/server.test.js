"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  createEmptyBoard,
  makeGarbageRows,
  validateLock,
  startServer,
} = require("../server");

function boardWithBottomRow() {
  const board = createEmptyBoard();
  board[19] = [1, 1, 1, 1, 1, 1, 1, 1, 1, 0];
  return board;
}

function oneLineClearResult() {
  // Vertical I at column 9 completes the bottom row; after clearing it, the
  // remaining three I cells sit at the bottom of column 9.
  const board = createEmptyBoard();
  board[17][9] = 1;
  board[18][9] = 1;
  board[19][9] = 1;
  return board;
}

function boardWithFourReadyRows() {
  const board = createEmptyBoard();
  for (let y = 16; y <= 19; y++) {
    for (let x = 0; x <= 8; x++) board[y][x] = 1;
  }
  return board;
}

function applyGarbage(board, rows) {
  const result = board.map((row) => row.slice());
  for (const row of rows) {
    result.shift();
    result.push(row.slice());
  }
  return result;
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function makeClient(socket) {
  const queue = [];
  const waiters = [];
  socket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    const waiterIndex = waiters.findIndex((w) => w.type === message.type);
    if (waiterIndex !== -1) {
      const [waiter] = waiters.splice(waiterIndex, 1);
      clearTimeout(waiter.timer);
      waiter.resolve(message);
    } else {
      queue.push(message);
    }
  });

  return {
    socket,
    queue,
    send(message) {
      socket.send(JSON.stringify(message));
    },
    waitFor(type, timeout = 2000) {
      const index = queue.findIndex((m) => m.type === type);
      if (index !== -1) {
        return Promise.resolve(queue.splice(index, 1)[0]);
      }
      return new Promise((resolve, reject) => {
        const waiter = { type, resolve, reject };
        waiter.timer = setTimeout(() => {
          const i = waiters.indexOf(waiter);
          if (i !== -1) waiters.splice(i, 1);
          reject(new Error(`Timed out waiting for ${type}`));
        }, timeout);
        waiters.push(waiter);
      });
    },
  };
}

async function connectClient(server) {
  const wsUrl = server.url.replace(/^http/, "ws") + "/ws";
  const socket = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", () => reject(new Error("WebSocket failed")), { once: true });
  });
  return makeClient(socket);
}

async function setupMatch(t) {
  const server = await startServer(0, "127.0.0.1", { rng: () => 0.5 });
  const clients = [];
  t.after(async () => {
    for (const client of clients) {
      try { client.socket.close(); } catch (_) { /* ignore */ }
    }
    await server.close();
  });

  const host = await connectClient(server);
  clients.push(host);
  host.send({ type: "create" });
  const created = await host.waitFor("created");

  const guest = await connectClient(server);
  clients.push(guest);
  guest.send({ type: "join", code: created.code });

  const [hostStart, guestStart] = await Promise.all([
    host.waitFor("start"),
    guest.waitFor("start"),
  ]);
  assert.equal(hostStart.player, 0);
  assert.equal(guestStart.player, 1);

  return { server, host, guest, code: created.code };
}

test("validateLock accepts a legal single line clear", () => {
  const previous = boardWithBottomRow();
  const reported = oneLineClearResult();
  assert.equal(validateLock(previous, reported, 1, []), true);
});

test("validateLock accepts a legal line clear followed by acknowledged garbage", () => {
  const previous = boardWithBottomRow();
  const cleared = oneLineClearResult();
  const garbage = makeGarbageRows(1, () => 0.5);
  const reported = applyGarbage(cleared, garbage);
  assert.equal(validateLock(previous, reported, 1, garbage), true);
});

test("validateLock accepts a flat-bottom T resting on the empty floor", () => {
  const previous = createEmptyBoard();
  const reported = createEmptyBoard();
  // Upright T: stem at (4, 18), flat bar along the floor at columns 3-5.
  reported[18][4] = 3;
  reported[19][3] = 3;
  reported[19][4] = 3;
  reported[19][5] = 3;
  assert.equal(validateLock(previous, reported, 0, []), true);
});

test("validateLock accepts a T resting on its stem with overhanging arms", () => {
  const previous = createEmptyBoard();
  const reported = createEmptyBoard();
  // Upside-down T: stem at (4, 19), arms over empty cells at row 18.
  reported[18][3] = 3;
  reported[18][4] = 3;
  reported[18][5] = 3;
  reported[19][4] = 3;
  assert.equal(validateLock(previous, reported, 0, []), true);
});

test("validateLock accepts a horizontal I bridging a gap supported at both ends", () => {
  const previous = createEmptyBoard();
  previous[19][3] = 1;
  previous[19][6] = 1;
  const reported = previous.map((row) => row.slice());
  // Horizontal I at row 18, columns 3-6, with empty cells below columns 4-5.
  for (let x = 3; x <= 6; x++) reported[18][x] = 1;
  assert.equal(validateLock(previous, reported, 0, []), true);
});

test("validateLock rejects inflated and impossible line clear counts", () => {
  const previous = boardWithBottomRow();
  const reported = oneLineClearResult();
  assert.equal(validateLock(previous, reported, 4, []), false);
  assert.equal(validateLock(previous, reported, 0, []), false);
  assert.equal(validateLock(previous, reported, 5, []), false);

  // From an empty board a single tetromino can never clear four rows.
  const empty = createEmptyBoard();
  assert.equal(validateLock(empty, empty, 4, []), false);
  assert.equal(validateLock(empty, empty, 0, []), false); // a lock must place a piece
});

test("validateLock rejects a board that still has an uncleared full row", () => {
  const previous = boardWithBottomRow();
  const reported = boardWithBottomRow();
  assert.equal(validateLock(previous, reported, 0, []), false);
});

test("server derives garbage from validated lines and ignores inflated client garbage", async (t) => {
  const { server, host, guest } = await setupMatch(t);
  const room = [...server.rooms.values()][0];
  room.players[0].board = boardWithBottomRow();
  const board = oneLineClearResult();

  host.send({
    type: "lock",
    board,
    linesCleared: 1,
    appliedGarbage: 0,
    lines: 1,
    score: 100,
    level: 1,
    garbage: 999,
  });

  const ok = await host.waitFor("lock-ok");
  assert.equal(ok.linesCleared, 1);
  assert.equal(ok.lines, 1);

  const opponent = await guest.waitFor("opponent");
  assert.deepEqual(opponent.board, board);

  const garbage = await guest.waitFor("garbage");
  assert.equal(garbage.count, 1);
  assert.equal(garbage.rows.length, 1);
  assert.equal(garbage.rows[0].length, 10);
  assert.equal(garbage.rows[0].filter((cell) => cell === 0).length, 1);
  assert.equal(garbage.rows[0].filter((cell) => cell !== 0).length, 9);
});

test("server ignores an impossible line clear from a modified client", async (t) => {
  const { host, guest } = await setupMatch(t);
  const empty = createEmptyBoard();

  host.send({
    type: "lock",
    board: empty,
    linesCleared: 4,
    appliedGarbage: 0,
    lines: 4,
    score: 800,
    level: 1,
    garbage: 4,
  });

  const rejected = await host.waitFor("lock-rejected");
  assert.equal(rejected.reason, "invalid-lock");
  await delay(50);
  assert.equal(guest.queue.some((m) => m.type === "garbage"), false);
  assert.equal(guest.queue.some((m) => m.type === "opponent"), false);
});

test("server accepts garbage only when it was applied on lock", async (t) => {
  const { server, host, guest } = await setupMatch(t);
  const room = [...server.rooms.values()][0];
  room.players[0].board = boardWithBottomRow();

  host.send({
    type: "lock",
    board: oneLineClearResult(),
    linesCleared: 1,
    appliedGarbage: 0,
    lines: 1,
    score: 100,
    level: 1,
  });
  await host.waitFor("lock-ok");
  const garbage = await guest.waitFor("garbage");

  // Place an O piece at the bottom, then apply the queued garbage row.
  const locked = createEmptyBoard();
  locked[18][0] = 2;
  locked[18][1] = 2;
  locked[19][0] = 2;
  locked[19][1] = 2;
  const finalBoard = applyGarbage(locked, garbage.rows);

  guest.send({
    type: "lock",
    board: finalBoard,
    linesCleared: 0,
    appliedGarbage: 1,
    lines: 0,
    score: 0,
    level: 1,
  });

  const ok = await guest.waitFor("lock-ok");
  assert.equal(ok.pendingGarbage, 0);
  const opponent = await host.waitFor("opponent");
  assert.deepEqual(opponent.board, finalBoard);
});

test("a validated four-line clear sends four garbage rows", async (t) => {
  const { server, host, guest } = await setupMatch(t);
  const room = [...server.rooms.values()][0];
  room.players[0].board = boardWithFourReadyRows();

  host.send({
    type: "lock",
    board: createEmptyBoard(),
    linesCleared: 4,
    appliedGarbage: 0,
    lines: 4,
    score: 800,
    level: 1,
  });

  const ok = await host.waitFor("lock-ok");
  assert.equal(ok.linesCleared, 4);

  const garbage = await guest.waitFor("garbage");
  assert.equal(garbage.count, 4);
  assert.equal(garbage.rows.length, 4);
  for (const row of garbage.rows) {
    assert.equal(row.length, 10);
    assert.equal(row.filter((cell) => cell === 0).length, 1);
  }
});

test("HTTP server serves the game and health endpoint", async (t) => {
  const server = await startServer(0, "127.0.0.1");
  t.after(() => server.close());

  const health = await fetch(server.url + "/health");
  assert.equal(health.status, 200);
  assert.equal((await health.json()).ok, true);

  const page = await fetch(server.url + "/");
  assert.equal(page.status, 200);
  assert.match(await page.text(), /id="board"/);
});
