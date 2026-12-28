# Tetris — Product Requirements (PRD)

## Overview

A browser-based Tetris game built with plain HTML, CSS and JavaScript, drawing the playfield on a `<canvas>` with no build step. Single player runs entirely in the browser and can be opened from a local file or hosted as a static site. Online versus mode adds a small dependency-free Node.js static + WebSocket relay server so two players can share a room and play in real time.

## Goals

- A small, dependency-free front end (HTML + CSS + JS) with a faithful Tetris core loop: falling tetrominoes, rotation, collision, line clearing and increasing speed.
- Clear, readable playfield with score, level, lines and next-piece preview.
- Online two-player versus mode: both players play their own playfield at the same time, cleared lines send garbage rows to the opponent, and the match ends when one player tops out.
- Join a match with a room code or invite link, with no accounts required.

## Non-Goals

- Online leaderboards, accounts, profiles or persistence.
- Random matchmaking.
- Mobile touch controls and sound.
- More than two players in a versus match.

## Functional Requirements

### Playfield and rendering

- Standard 10 x 20 grid rendered on an HTML canvas, with a CSS-styled page shell around it.
- All seven tetrominoes (I, O, T, S, Z, J, L), each drawn in its own colour.
- A render loop that redraws the board, the active piece, the ghost piece and the settled blocks.
- Look-and-feel, canvas sizing and page layout defined in CSS.

### Piece control and rules

- Left and right movement, soft drop and hard drop.
- Rotation with wall kicks so a piece never rotates out of bounds or into settled blocks.
- Gravity: the active piece falls on a timed interval that shortens as the level rises.
- Collision detection against walls, floor and settled blocks; a piece locks when it can no longer fall.
- Line clearing: full rows are removed on lock and rows above shift down.

### Scoring and progression

- Score awarded for cleared lines, with higher value for multi-line clears, plus points for soft and hard drops.
- Level increases with lines cleared; each level speeds up the fall interval.
- Next-piece preview panel showing the upcoming tetromino.
- Game over screen when a spawned piece cannot enter the playfield, showing the final score and a restart action.

### Online versus mode

- A player can create a room and receive a short room code and shareable invite link.
- A second player can join with the room code or invite link; no account is required.
- When both players are present, the match starts for both at the same time on separate 10 x 20 playfields.
- Each player's cleared lines send garbage rows to the opponent (1 line = 1 row, scaling up to 4 rows for a four-line clear).
- Incoming garbage is queued and added to the recipient's board after their current piece locks, with one hole per garbage row.
- Each player sees the opponent's playfield and score update live.
- The match ends as soon as either player tops out; the remaining player wins. A disconnect also awards the win to the remaining player.
- The server relays room and game messages over WebSockets and serves the static files; online play needs the server, while single player remains usable as a static site.

## Suggested Implementation Order

1. Playable board scaffold with canvas and tetromino rendering.
2. Movement, rotation, collision detection and line clearing.
3. Scoring, levels, next-piece preview and game over screen.
4. Online versus rooms, real-time relay and garbage attacks.

## Success Criteria

- The single-player game is playable end to end in a current desktop browser with no console errors.
- All seven tetrominoes appear and rotate correctly, including against walls.
- Completed rows clear and the board shifts down correctly.
- Score, level and next piece update live, and the game over screen offers a restart.
- Two browser clients can create/join a room, play simultaneously, send garbage to each other, see each other's board, and finish the match when one tops out.
