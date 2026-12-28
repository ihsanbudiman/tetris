'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createTetrisServer } = require('../server.js');

function listen(server) {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve(server.address().port);
    });
  });
}

function connect(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const messages = [];
    const waiters = [];

    ws.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
      const index = waiters.findIndex((waiter) => waiter.predicate(message));
      if (index >= 0) {
        const waiter = waiters.splice(index, 1)[0];
        clearTimeout(waiter.timer);
        waiter.resolve(message);
      } else {
        messages.push(message);
      }
    });

    ws.addEventListener('open', () => {
      resolve({
        ws,
        send: (message) => ws.send(JSON.stringify(message)),
        waitFor: (predicate, timeoutMs) =>
          new Promise((resolveMessage, rejectMessage) => {
            const index = messages.findIndex(predicate);
            if (index >= 0) {
              resolveMessage(messages.splice(index, 1)[0]);
              return;
            }
            const timer = setTimeout(() => {
              const waiterIndex = waiters.findIndex((w) => w.resolve === resolveMessage);
              if (waiterIndex >= 0) waiters.splice(waiterIndex, 1);
              rejectMessage(new Error('Timed out waiting for message'));
            }, timeoutMs || 2000);
            waiters.push({ predicate, resolve: resolveMessage, timer });
          })
      });
    });

    ws.addEventListener('error', (event) => reject(event.error || new Error('WebSocket error')));
  });
}

async function setup() {
  const { server, rooms } = createTetrisServer();
  const port = await listen(server);
  const url = 'http://127.0.0.1:' + port;
  const wsUrl = 'ws://127.0.0.1:' + port;
  return {
    server,
    rooms,
    url,
    wsUrl,
    async close(clients) {
      for (const client of clients || []) {
        try {
          client.ws.close();
        } catch (err) {
          // ignore
        }
      }
      await new Promise((resolve) => server.close(resolve));
      if (typeof server.closeAllConnections === 'function') {
        server.closeAllConnections();
      }
    }
  };
}

test('serves the static game files', async () => {
  const ctx = await setup();
  try {
    const index = await fetch(ctx.url + '/');
    assert.equal(index.status, 200);
    assert.match(index.headers.get('content-type'), /text\/html/);
    const html = await index.text();
    assert.match(html, /id="board"/);
    assert.match(html, /js\/tetris-core\.js/);

    const core = await fetch(ctx.url + '/js/tetris-core.js');
    assert.equal(core.status, 200);
    assert.match(core.headers.get('content-type'), /javascript/);

    const missing = await fetch(ctx.url + '/nope.js');
    assert.equal(missing.status, 404);
  } finally {
    await ctx.close();
  }
});

test('two players can create/join a room and the match starts', async () => {
  const ctx = await setup();
  const clients = [];
  try {
    const host = await connect(ctx.wsUrl);
    clients.push(host);
    host.send({ type: 'create' });
    const room = await host.waitFor((m) => m.type === 'room');
    assert.equal(room.code.length, 6);
    assert.equal(room.host, true);

    const guest = await connect(ctx.wsUrl);
    clients.push(guest);
    guest.send({ type: 'join', code: room.code.toLowerCase() });
    const guestRoom = await guest.waitFor((m) => m.type === 'room');
    assert.equal(guestRoom.code, room.code);
    assert.equal(guestRoom.host, false);

    const hostStart = await host.waitFor((m) => m.type === 'start');
    const guestStart = await guest.waitFor((m) => m.type === 'start');
    assert.equal(hostStart.players.length, 2);
    assert.equal(hostStart.hostId, hostStart.players[0]);
    assert.deepEqual(hostStart.players, guestStart.players);
  } finally {
    await ctx.close(clients);
  }
});

test('joining an unknown or full room returns an error', async () => {
  const ctx = await setup();
  const clients = [];
  try {
    const guest = await connect(ctx.wsUrl);
    clients.push(guest);
    guest.send({ type: 'join', code: 'ZZZZZZ' });
    const error = await guest.waitFor((m) => m.type === 'error');
    assert.match(error.message, /not found/i);
  } finally {
    await ctx.close(clients);
  }
});

test('state and garbage are relayed only to the opponent', async () => {
  const ctx = await setup();
  const clients = [];
  try {
    const host = await connect(ctx.wsUrl);
    clients.push(host);
    host.send({ type: 'create' });
    const room = await host.waitFor((m) => m.type === 'room');

    const guest = await connect(ctx.wsUrl);
    clients.push(guest);
    guest.send({ type: 'join', code: room.code });
    await guest.waitFor((m) => m.type === 'room');
    await host.waitFor((m) => m.type === 'start');
    await guest.waitFor((m) => m.type === 'start');

    host.send({ type: 'garbage', lines: 3 });
    const garbage = await guest.waitFor((m) => m.type === 'garbage');
    assert.equal(garbage.lines, 3);
    assert.equal(garbage.from, room.playerId);

    guest.send({ type: 'state', state: { score: 120, lines: 2, grid: [] } });
    const state = await host.waitFor((m) => m.type === 'state');
    assert.equal(state.state.score, 120);
  } finally {
    await ctx.close(clients);
  }
});

test('first player to top out ends the match for both players', async () => {
  const ctx = await setup();
  const clients = [];
  try {
    const host = await connect(ctx.wsUrl);
    clients.push(host);
    host.send({ type: 'create' });
    const room = await host.waitFor((m) => m.type === 'room');

    const guest = await connect(ctx.wsUrl);
    clients.push(guest);
    guest.send({ type: 'join', code: room.code });
    const guestRoom = await guest.waitFor((m) => m.type === 'room');
    await host.waitFor((m) => m.type === 'start');
    await guest.waitFor((m) => m.type === 'start');

    guest.send({ type: 'gameover' });
    const hostResult = await host.waitFor((m) => m.type === 'matchover');
    const guestResult = await guest.waitFor((m) => m.type === 'matchover');
    assert.equal(hostResult.winnerId, room.playerId);
    assert.equal(hostResult.loserId, guestRoom.playerId);
    assert.equal(hostResult.reason, 'topout');
    assert.deepEqual(hostResult, guestResult);

    // Late messages after the match ended are ignored.
    host.send({ type: 'garbage', lines: 2 });
    await new Promise((resolve) => setTimeout(resolve, 50));
  } finally {
    await ctx.close(clients);
  }
});

test('disconnecting during a match awards the win to the remaining player', async () => {
  const ctx = await setup();
  const clients = [];
  try {
    const host = await connect(ctx.wsUrl);
    clients.push(host);
    host.send({ type: 'create' });
    const room = await host.waitFor((m) => m.type === 'room');

    const guest = await connect(ctx.wsUrl);
    clients.push(guest);
    guest.send({ type: 'join', code: room.code });
    await guest.waitFor((m) => m.type === 'room');
    await host.waitFor((m) => m.type === 'start');
    await guest.waitFor((m) => m.type === 'start');

    guest.ws.close();
    const result = await host.waitFor((m) => m.type === 'matchover');
    assert.equal(result.winnerId, room.playerId);
    assert.equal(result.reason, 'disconnect');
  } finally {
    await ctx.close(clients);
  }
});
