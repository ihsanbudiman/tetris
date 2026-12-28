/*
 * Dependency-free static server + WebSocket relay for online versus play.
 * Run with: node server.js (or npm start)
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = __dirname;
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_PAYLOAD = 1024 * 1024;
const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.md': 'text/markdown; charset=utf-8'
};

function encodeFrame(opcode, payload) {
  const data = Buffer.isBuffer(payload) ? payload : Buffer.from(payload || '');
  let header;
  if (data.length < 126) {
    header = Buffer.alloc(2);
    header[1] = data.length;
  } else if (data.length <= 65535) {
    header = Buffer.alloc(4);
    header[1] = 126;
    header.writeUInt16BE(data.length, 2);
  } else {
    header = Buffer.alloc(10);
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(data.length), 2);
  }
  header[0] = 0x80 | opcode;
  return Buffer.concat([header, data]);
}

class WSConnection {
  constructor(socket) {
    this.socket = socket;
    this.buffer = Buffer.alloc(0);
    this.closed = false;
    this.fragOpcode = null;
    this.fragments = [];
    this.onmessage = null;
    this.onclose = null;

    socket.on('data', (chunk) => this.handleData(chunk));
    socket.on('close', () => this.handleClose());
    socket.on('error', () => this.handleClose());
  }

  handleData(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    while (true) {
      const buf = this.buffer;
      if (buf.length < 2) return;
      const fin = (buf[0] & 0x80) !== 0;
      const opcode = buf[0] & 0x0f;
      const masked = (buf[1] & 0x80) !== 0;
      let length = buf[1] & 0x7f;
      let offset = 2;

      if (length === 126) {
        if (buf.length < 4) return;
        length = buf.readUInt16BE(2);
        offset = 4;
      } else if (length === 127) {
        if (buf.length < 10) return;
        const big = buf.readBigUInt64BE(2);
        if (big > BigInt(MAX_PAYLOAD)) {
          this.close(1009, 'Message too big');
          return;
        }
        length = Number(big);
        offset = 10;
      }

      if (length > MAX_PAYLOAD) {
        this.close(1009, 'Message too big');
        return;
      }

      let mask = null;
      if (masked) {
        if (buf.length < offset + 4) return;
        mask = buf.subarray(offset, offset + 4);
        offset += 4;
      }

      if (buf.length < offset + length) return;

      let payload = Buffer.from(buf.subarray(offset, offset + length));
      if (mask) {
        for (let i = 0; i < payload.length; i++) {
          payload[i] ^= mask[i % 4];
        }
      }
      this.buffer = buf.subarray(offset + length);
      this.handleFrame(fin, opcode, payload);
    }
  }

  handleFrame(fin, opcode, payload) {
    if (opcode === 0x8) {
      this.close(1000, '');
      return;
    }
    if (opcode === 0x9) {
      this.sendFrame(0xa, payload);
      return;
    }
    if (opcode === 0xa) return;

    if (opcode === 0x1 || opcode === 0x2) {
      this.fragOpcode = opcode;
      this.fragments = [payload];
    } else if (opcode === 0x0 && this.fragOpcode !== null) {
      this.fragments.push(payload);
    } else {
      return;
    }

    if (!fin) return;
    const full = Buffer.concat(this.fragments);
    const messageOpcode = this.fragOpcode;
    this.fragments = [];
    this.fragOpcode = null;
    if (messageOpcode === 0x1 && this.onmessage) {
      this.onmessage(full.toString('utf8'));
    }
  }

  sendFrame(opcode, payload) {
    if (this.closed || this.socket.destroyed) return;
    try {
      this.socket.write(encodeFrame(opcode, payload));
    } catch (err) {
      // Socket may have closed between checks.
    }
  }

  sendText(text) {
    this.sendFrame(0x1, Buffer.from(text, 'utf8'));
  }

  close(code, reason) {
    if (this.closed) return;
    const reasonBuffer = Buffer.from(reason || '', 'utf8');
    const payload = Buffer.alloc(2 + reasonBuffer.length);
    payload.writeUInt16BE(code || 1000, 0);
    reasonBuffer.copy(payload, 2);
    this.sendFrame(0x8, payload);
    this.closed = true;
    try {
      this.socket.end();
    } catch (err) {
      // ignore
    }
    this.handleClose();
  }

  handleClose() {
    if (this._closeHandled) return;
    this._closeHandled = true;
    this.closed = true;
    if (this.onclose) this.onclose();
  }
}

function serveStatic(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Method Not Allowed');
    return;
  }

  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  } catch (err) {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Request');
    return;
  }

  if (pathname === '/') pathname = '/index.html';
  const relative = path.normalize(pathname).replace(/^([/\\])+/, '');
  const filePath = path.resolve(ROOT, relative);
  if (filePath !== ROOT && !filePath.startsWith(ROOT + path.sep)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }
  if (relative.split(path.sep).some((part) => part.startsWith('.'))) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  fs.stat(filePath, (statErr, stat) => {
    if (statErr || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Content-Length': stat.size,
      'Cache-Control': 'no-store'
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    fs.createReadStream(filePath).pipe(res);
  });
}

function createTetrisServer(options) {
  const opts = options || {};
  const rooms = new Map();
  const clients = new Set();
  let nextPlayerNumber = 1;

  const server = http.createServer((req, res) => serveStatic(req, res));

  function send(player, message) {
    if (!player || !player.conn) return;
    player.conn.sendText(JSON.stringify(message));
  }

  function makeRoomCode() {
    for (let attempt = 0; attempt < 100; attempt++) {
      let code = '';
      for (let i = 0; i < 6; i++) {
        code += ROOM_ALPHABET[crypto.randomInt(ROOM_ALPHABET.length)];
      }
      if (!rooms.has(code)) return code;
    }
    throw new Error('Could not allocate room code');
  }

  function otherPlayer(room, player) {
    return room.players.find((p) => p !== player) || null;
  }

  function leaveRoom(player) {
    const room = player.room;
    if (!room) return;
    player.room = null;
    const idx = room.players.indexOf(player);
    if (idx >= 0) room.players.splice(idx, 1);

    if (room.players.length === 0) {
      rooms.delete(room.code);
      return;
    }

    const other = room.players[0];
    if (room.started && !room.ended) {
      room.ended = true;
      send(other, {
        type: 'matchover',
        winnerId: other.id,
        loserId: player.id,
        reason: 'disconnect'
      });
    } else if (!room.started) {
      other.room = null;
      send(other, { type: 'opponentLeft' });
      room.players = [];
      rooms.delete(room.code);
    }
  }

  function handleMessage(player, message) {
    if (!message || typeof message !== 'object') return;

    switch (message.type) {
      case 'create': {
        leaveRoom(player);
        const code = makeRoomCode();
        const room = {
          code: code,
          players: [player],
          hostId: player.id,
          started: false,
          ended: false
        };
        rooms.set(code, room);
        player.room = room;
        send(player, {
          type: 'room',
          code: code,
          playerId: player.id,
          host: true
        });
        break;
      }

      case 'join': {
        const code = String(message.code || '').trim().toUpperCase();
        if (!code) {
          send(player, { type: 'error', message: 'Enter a room code.' });
          break;
        }
        const room = rooms.get(code);
        if (!room) {
          send(player, { type: 'error', message: 'Room not found.' });
          break;
        }
        if (room.started) {
          send(player, { type: 'error', message: 'That room is already playing.' });
          break;
        }
        if (room.players.length >= 2) {
          send(player, { type: 'error', message: 'That room is full.' });
          break;
        }
        leaveRoom(player);
        room.players.push(player);
        player.room = room;
        send(player, {
          type: 'room',
          code: code,
          playerId: player.id,
          host: false
        });
        if (room.players.length === 2) {
          room.started = true;
          const playerIds = room.players.map((p) => p.id);
          for (const p of room.players) {
            send(p, {
              type: 'start',
              code: code,
              players: playerIds,
              hostId: room.hostId
            });
          }
        }
        break;
      }

      case 'state':
      case 'garbage': {
        const room = player.room;
        if (!room || !room.started || room.ended) break;
        const other = otherPlayer(room, player);
        if (!other) break;
        if (message.type === 'state') {
          send(other, {
            type: 'state',
            from: player.id,
            state: message.state
          });
        } else {
          const lines = Math.max(
            0,
            Math.min(20, Math.floor(Number(message.lines) || 0))
          );
          if (lines > 0) {
            send(other, {
              type: 'garbage',
              from: player.id,
              lines: lines
            });
          }
        }
        break;
      }

      case 'gameover': {
        const room = player.room;
        if (!room || !room.started || room.ended) break;
        room.ended = true;
        const other = otherPlayer(room, player);
        const result = {
          type: 'matchover',
          winnerId: other ? other.id : player.id,
          loserId: other ? player.id : null,
          reason: 'topout'
        };
        for (const p of room.players) send(p, result);
        break;
      }

      default:
        break;
    }
  }

  server.on('upgrade', (req, socket) => {
    const upgrade = String(req.headers.upgrade || '').toLowerCase();
    const key = req.headers['sec-websocket-key'];
    if (upgrade !== 'websocket' || !key) {
      socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
      socket.destroy();
      return;
    }

    const accept = crypto
      .createHash('sha1')
      .update(key + WS_GUID)
      .digest('base64');

    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n' +
        'Upgrade: websocket\r\n' +
        'Connection: Upgrade\r\n' +
        'Sec-WebSocket-Accept: ' +
        accept +
        '\r\n\r\n'
    );

    const conn = new WSConnection(socket);
    const player = {
      id: 'p' + nextPlayerNumber++,
      conn: conn,
      room: null
    };
    clients.add(player);

    conn.onmessage = (raw) => {
      let message;
      try {
        message = JSON.parse(raw);
      } catch (err) {
        send(player, { type: 'error', message: 'Invalid message.' });
        return;
      }
      handleMessage(player, message);
    };

    conn.onclose = () => {
      leaveRoom(player);
      clients.delete(player);
    };
  });

  return { server, rooms, clients };
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  const { server } = createTetrisServer();
  server.listen(port, () => {
    console.log('Tetris server running at http://localhost:' + port);
  });
}

module.exports = { createTetrisServer };
