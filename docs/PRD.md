# Tetris — Product Requirements (PRD)

## Overview

A browser-based Tetris game with single-player and online 1v1 versus modes. The game runs in the browser with no build step: plain HTML, CSS and JavaScript draw the playfield on a `<canvas>`. Online play uses a dependency-free Node static + WebSocket relay server; there are no accounts and nothing is persisted. Goal is a complete, playable Tetris game that anyone can open in a browser, either solo or against a friend via a room code or invite link.

## Goals

- A small, dependency-free browser game (HTML + CSS + JS) that runs solo from a local file or any static host, with a dependency-free Node static + WebSocket server for online versus play.
- A faithful Tetris core loop: falling tetrominoes, rotation, collision, line clearing, increasing speed.
- Clear, readable playfield with score, level, and next-piece preview.
- Online 1v1 versus mode: two players in a shared room play simultaneously, cleared lines send garbage rows to the opponent, and the match ends when one player tops out.

## Non-Goals

- Online leaderboards, accounts or persistence.
- Mobile touch controls and sound in the first release.

## Functional Requirements

### Playfield and rendering

- Standard 10 x 20 grid rendered on an HTML canvas, with a CSS-styled page shell around it.
- All seven tetrominoes (I, O, T, S, Z, J, L), each drawn in its own colour.
- A render loop that redraws the board, the active piece and the settled blocks.
- Look-and-feel, canvas sizing and page layout defined in CSS.

### Piece control and rules

- Left and right movement, soft drop and hard drop.
- Rotation with wall kicks so a piece never rotates out of bounds or into settled blocks.
- Gravity: the active piece falls on a timed interval that shortens as the level rises.
- Collision detection against walls, floor and settled blocks; a piece locks when it can no longer fall.
- Line clearing: full rows are removed on lock and rows above shift down.

### Scoring and progression

- Score awarded for cleared lines, with higher value for multi-line clears and hard drops.
- Level increases with lines cleared; each level speeds up the fall interval.
- Next-piece preview panel showing the upcoming tetromino.
- Game over screen when a spawned piece cannot enter the playfield, showing the final score and a restart action.

### Online multiplayer (versus)

- Two players join the same room using a room code or invite link; no accounts are required.
- Both players play their own 10 x 20 playfield simultaneously, following the same movement, rotation, collision, line-clearing, scoring and level rules as single-player.
- Cleared lines send garbage rows to the opponent: 1 row per cleared line, up to 4 rows for a Tetris. Incoming garbage is queued and applied on lock, with one hole per row.
- Each player's board and score are relayed to their opponent.
- A match ends when one player tops out; a disconnecting player forfeits the match.
- The server validates reported line clears and garbage against the match state, so a modified client cannot fake an attack.
- The Node server serves the static client files and relays WebSocket messages; live match state is kept in memory only and nothing is persisted.

## Suggested Implementation Order

1. Playable board scaffold with canvas and tetromino rendering.
2. Movement, rotation, collision detection and line clearing.
3. Scoring, levels, next-piece preview and game over screen.
4. Online multiplayer versus mode with room codes, garbage attack and a Node WebSocket relay server.

Each of these is tracked as a task linked to this page; they run in that order.

## Success Criteria

- The game is playable end to end in a current desktop browser with no console errors.
- All seven tetrominoes appear and rotate correctly, including against walls.
- Completed rows clear and the board shifts down correctly.
- Score, level and next piece update live, and the game over screen offers a restart.
- Two players can join a room by code or invite link and play a versus match: garbage is sent on line clears, the opponent's board and score update, and topping out or disconnecting ends the match.
