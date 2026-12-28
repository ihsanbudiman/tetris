/*
 * Small WebSocket client for online versus play.
 * The server relays room messages between the two players; the simulation
 * itself runs in each browser so the game stays responsive.
 */
(function (root) {
  'use strict';

  function defaultSocketUrl() {
    if (root.location && root.location.host) {
      const protocol = root.location.protocol === 'https:' ? 'wss:' : 'ws:';
      return protocol + '//' + root.location.host;
    }
    return 'ws://localhost:3000';
  }

  class MultiplayerClient {
    constructor(handlers, options) {
      const opts = options || {};
      this.handlers = handlers || {};
      this.url = opts.url || defaultSocketUrl();
      this.socket = null;
      this.playerId = null;
      this.roomCode = null;
      this.connected = false;
      this.intentionalClose = false;
      this.pending = [];
      this.WebSocketImpl = opts.WebSocket || root.WebSocket;
    }

    connect() {
      if (this.socket && this.connected) return Promise.resolve();
      if (this.socket && this.socket.readyState === 0) {
        return new Promise((resolve, reject) => {
          this._connectPromise = { resolve, reject };
        });
      }
      return new Promise((resolve, reject) => {
        if (!this.WebSocketImpl) {
          reject(new Error('WebSocket is not supported in this browser.'));
          return;
        }
        this.intentionalClose = false;
        this._connectPromise = { resolve, reject };
        let socket;
        try {
          socket = new this.WebSocketImpl(this.url);
        } catch (err) {
          this._connectPromise = null;
          reject(err);
          return;
        }
        this.socket = socket;

        socket.onopen = () => {
          this.connected = true;
          const p = this._connectPromise;
          this._connectPromise = null;
          if (p) p.resolve();
          this.flush();
        };

        socket.onmessage = (event) => {
          let message;
          try {
            message = JSON.parse(event.data);
          } catch (err) {
            return;
          }
          this.handleMessage(message);
        };

        socket.onerror = () => {
          const p = this._connectPromise;
          this._connectPromise = null;
          if (p) p.reject(new Error('Could not connect to the game server.'));
          if (this.handlers.onError) {
            this.handlers.onError('Connection error.');
          }
        };

        socket.onclose = () => {
          const wasConnected = this.connected;
          this.connected = false;
          this.socket = null;
          const p = this._connectPromise;
          this._connectPromise = null;
          if (p) p.reject(new Error('Could not connect to the game server.'));
          if (!this.intentionalClose && wasConnected && this.handlers.onClose) {
            this.handlers.onClose();
          }
        };
      });
    }

    handleMessage(message) {
      if (message.type === 'room') {
        this.roomCode = message.code;
        this.playerId = message.playerId;
        if (this.handlers.onRoom) this.handlers.onRoom(message);
      } else if (message.type === 'start') {
        if (this.handlers.onStart) this.handlers.onStart(message);
      } else if (message.type === 'state') {
        if (this.handlers.onState) this.handlers.onState(message);
      } else if (message.type === 'garbage') {
        if (this.handlers.onGarbage) this.handlers.onGarbage(message);
      } else if (message.type === 'matchover') {
        if (this.handlers.onMatchOver) this.handlers.onMatchOver(message);
      } else if (message.type === 'opponentLeft') {
        if (this.handlers.onOpponentLeft) this.handlers.onOpponentLeft(message);
      } else if (message.type === 'error') {
        if (this.handlers.onError) this.handlers.onError(message.message);
      }
    }

    send(message) {
      if (!this.socket || this.socket.readyState !== 1) {
        this.pending.push(message);
        return;
      }
      this.socket.send(JSON.stringify(message));
    }

    flush() {
      if (!this.socket || this.socket.readyState !== 1) return;
      const queued = this.pending;
      this.pending = [];
      for (const message of queued) {
        this.socket.send(JSON.stringify(message));
      }
    }

    async createRoom() {
      await this.connect();
      this.send({ type: 'create' });
    }

    async joinRoom(code) {
      await this.connect();
      this.send({ type: 'join', code: String(code || '').trim().toUpperCase() });
    }

    sendState(snapshot) {
      this.send({ type: 'state', state: snapshot });
    }

    sendGarbage(lines) {
      if (!lines) return;
      this.send({ type: 'garbage', lines: lines });
    }

    sendGameOver() {
      this.send({ type: 'gameover' });
    }

    leave() {
      this.pending = [];
      if (this.socket) {
        this.intentionalClose = true;
        try {
          this.socket.close();
        } catch (err) {
          // ignore
        }
      }
      this.socket = null;
      this.connected = false;
      this.roomCode = null;
      this.playerId = null;
    }
  }

  root.MultiplayerClient = MultiplayerClient;
})(typeof globalThis !== 'undefined' ? globalThis : window);
