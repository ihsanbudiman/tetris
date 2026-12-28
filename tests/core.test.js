'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Core = require('../js/tetris-core.js');

test('starts with an empty 10 x 20 board, active piece and next piece', () => {
  const game = new Core.Game({ random: () => 0.5 });
  assert.equal(game.cols, 10);
  assert.equal(game.rows, 20);
  assert.equal(game.grid.length, 20);
  assert.ok(game.grid.every((row) => row.length === 10));
  assert.ok(game.grid.every((row) => row.every((cell) => cell === null)));
  assert.ok(game.active);
  assert.ok(Core.TYPES.includes(game.active.type));
  assert.ok(Core.TYPES.includes(game.nextType));
  assert.equal(game.score, 0);
  assert.equal(game.level, 1);
  assert.equal(game.lines, 0);
  assert.equal(game.gameOver, false);
});

test('seven-bag randomizer emits every tetromino once per bag', () => {
  const game = new Core.Game({ random: () => 0.42 });
  game.bag = [];
  const drawn = [];
  for (let i = 0; i < 7; i++) drawn.push(game.drawType());
  assert.deepEqual(drawn.slice().sort(), Core.TYPES.slice().sort());
});

test('all seven tetrominoes have four rotation states except O', () => {
  for (const type of Core.TYPES) {
    const rotations = Core.SHAPES[type];
    assert.equal(rotations.length, type === 'O' ? 1 : 4);
    for (const matrix of rotations) {
      const cells = matrix.flat().filter(Boolean).length;
      assert.equal(cells, 4, type + ' should have four cells');
    }
  }
});

test('movement stops at walls and rotation uses wall kicks without overlap', () => {
  const game = new Core.Game({ random: () => 0.5 });
  game.active = game.makePiece('T');
  game.active.x = 0;
  game.active.y = 5;

  assert.equal(game.moveLeft(), false);
  for (let i = 0; i < 20; i++) game.moveLeft();
  assert.equal(game.active.x, 0);

  for (let i = 0; i < 4; i++) {
    assert.equal(game.rotateCW(), true);
    assert.equal(game.collides(game.active.matrix, game.active.x, game.active.y), false);
  }

  game.active = game.makePiece('I');
  game.active.x = 0;
  game.active.y = 5;
  assert.equal(game.rotateCW(), true);
  assert.equal(game.collides(game.active.matrix, game.active.x, game.active.y), false);
});

test('a piece locks when it reaches the floor and the next piece spawns', () => {
  const game = new Core.Game({ random: () => 0.5 });
  const firstType = game.active.type;
  const distance = game.hardDrop();
  assert.ok(distance > 0);
  assert.ok(game.grid.some((row) => row.includes(firstType)));
  assert.ok(game.active);
  assert.equal(game.active.y, 0);
  assert.ok(game.score >= distance * 2);
});

test('soft drop moves down one row and scores a point', () => {
  const game = new Core.Game({ random: () => 0.5 });
  const startY = game.active.y;
  assert.equal(game.softDrop(), true);
  assert.equal(game.active.y, startY + 1);
  assert.equal(game.score, 1);
});

test('full rows clear, shift down and award line-clear score and attack', () => {
  const events = [];
  const game = new Core.Game({
    random: () => 0.5,
    onEvent: (event) => events.push(event)
  });
  for (let x = 1; x < game.cols; x++) game.grid[19][x] = 'I';
  game.grid[18][0] = 'T';
  game.active = {
    type: 'I',
    rotation: 0,
    matrix: [[1]],
    x: 0,
    y: 19
  };

  game.lockPiece();

  assert.equal(game.lines, 1);
  assert.equal(game.score, 100);
  assert.equal(game.grid[19][0], 'T');
  assert.equal(game.grid[18].every((cell) => cell === null), true);
  const lockEvent = events.find((event) => event.type === 'lock');
  assert.ok(lockEvent);
  assert.equal(lockEvent.cleared, 1);
  assert.equal(lockEvent.attack, 1);
});

test('multi-line clear score and attack scale with cleared lines', () => {
  const game = new Core.Game({ random: () => 0.5 });
  for (let y = 16; y < 20; y++) {
    for (let x = 1; x < game.cols; x++) game.grid[y][x] = 'I';
  }
  game.active = {
    type: 'I',
    rotation: 0,
    matrix: [
      [1, 0, 0, 0],
      [1, 0, 0, 0],
      [1, 0, 0, 0],
      [1, 0, 0, 0]
    ],
    x: 0,
    y: 16
  };
  game.lockPiece();
  assert.equal(game.lines, 4);
  assert.equal(game.score, 800);
  assert.equal(Core.attackForLines(4), 4);
});

test('level rises with lines and shortens the gravity interval', () => {
  const game = new Core.Game({ random: () => 0.5 });
  const initialInterval = game.getDropInterval();
  game.level = 5;
  const fasterInterval = game.getDropInterval();
  assert.ok(fasterInterval < initialInterval);
  assert.ok(fasterInterval >= 80);
});

test('queued garbage is applied after the piece locks, with one hole per row', () => {
  const game = new Core.Game({ random: () => 0.25 });
  game.queueGarbage(2);
  assert.equal(game.pendingGarbage, 2);
  game.hardDrop();
  assert.equal(game.pendingGarbage, 0);
  const lastRow = game.grid[19];
  const secondLast = game.grid[18];
  assert.equal(lastRow.filter((cell) => cell === 'G').length, 9);
  assert.equal(secondLast.filter((cell) => cell === 'G').length, 9);
  assert.equal(lastRow.filter((cell) => cell === null).length, 1);
});

test('garbage pushing blocks above the top ends the game', () => {
  const events = [];
  const game = new Core.Game({
    random: () => 0.5,
    onEvent: (event) => events.push(event)
  });
  game.grid[0].fill('T');
  game.addGarbage(1);
  assert.equal(game.gameOver, true);
  assert.ok(events.some((event) => event.type === 'gameover'));
});

test('gravity advances the piece over time and eventually locks it', () => {
  const game = new Core.Game({ random: () => 0.5 });
  const startY = game.active.y;
  game.update(500);
  assert.equal(game.active.y, startY);
  game.update(500);
  assert.ok(game.active.y > startY || game.grid.some((row) => row.some(Boolean)));
});

test('topping out when a new piece cannot spawn sets game over', () => {
  const events = [];
  const game = new Core.Game({
    random: () => 0.5,
    onEvent: (event) => events.push(event)
  });
  game.grid[0].fill('T');
  game.grid[1].fill('T');
  game.active = null;
  game.spawnPiece();
  assert.equal(game.gameOver, true);
  assert.ok(events.some((event) => event.type === 'gameover'));
});

test('snapshot contains the settled grid and active piece cells', () => {
  const game = new Core.Game({ random: () => 0.5 });
  const snapshot = game.snapshot();
  assert.equal(snapshot.grid.length, 20);
  assert.ok(Array.isArray(snapshot.activeCells));
  assert.equal(snapshot.activeCells.length, 4);
  assert.equal(snapshot.score, 0);
  assert.equal(snapshot.level, 1);
});
