import test from 'node:test';
import assert from 'node:assert/strict';
import { GamingEsportsHubRopeBuffer } from './rope-text-buffer.js';

test('chunk splitting and toString()', () => {
  const text = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const rope = new GamingEsportsHubRopeBuffer(text, 8);
  assert.equal(rope.toString(), text);
  assert.equal(rope.length, text.length);
  for (let i = 0; i < text.length; i++) {
    assert.equal(rope.charAt(i), text[i]);
  }
});

test('mid-chunk insertion and deletion', () => {
  const rope = new GamingEsportsHubRopeBuffer('HelloWorld', 4);
  rope.insert(5, ' Esports ');
  assert.equal(rope.toString(), 'Hello Esports World');
  rope.delete(5, 14);
  assert.equal(rope.toString(), 'HelloWorld');
});

test('slice boundaries', () => {
  const rope = new GamingEsportsHubRopeBuffer('TournamentBracket', 5);
  assert.equal(rope.slice(0, 10), 'Tournament');
  assert.equal(rope.slice(10, 17), 'Bracket');
  assert.equal(rope.slice(4, 4), '');
});

test('large-string equivalence against native String', () => {
  let native = 'MatchStart:';
  const rope = new GamingEsportsHubRopeBuffer(native, 16);
  for (let i = 0; i < 50; i++) {
    const chunk = `[P${i}]`;
    const pos = (i * 7) % (native.length + 1);
    native = native.slice(0, pos) + chunk + native.slice(pos);
    rope.insert(pos, chunk);
  }
  assert.equal(rope.toString(), native);
  assert.equal(rope.slice(10, 45), native.slice(10, 45));
});
