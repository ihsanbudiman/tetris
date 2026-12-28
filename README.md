# Tetris

Browser-based Tetris game with a dependency-free single-player core and online versus mode.

## Run

```bash
npm start
```

Then open <http://localhost:3000>.

The game also works as a static site for single player: open `index.html` directly in a browser, or host the files on any static host. Online play needs the included WebSocket relay server (`server.js`), so use `npm start` or deploy it to any Node.js host.

## How to play

- **Single Player**: click *Single Player*.
- **Online Versus**: click *Play Online*, then *Create Room* and share the room code or invite link with a friend. The second player can join with the code or link. No accounts are needed.
- Both players play their own 10 x 20 board at the same time. Clearing lines sends garbage rows to the opponent (1 line = 1 row, up to 4 for a Tetris). Incoming garbage is added after your current piece locks. The first player to top out loses.

### Controls

| Key | Action |
| --- | --- |
| Left / Right arrows | Move piece |
| Down arrow | Soft drop |
| Space | Hard drop |
| Up arrow or X | Rotate clockwise |
| Z | Rotate counter-clockwise |

## Tests

```bash
npm test
```

Tests use the Node.js built-in test runner and cover the Tetris rules plus the WebSocket room server.
