import test from 'node:test';
import assert from 'node:assert/strict';
import { pairs } from '../assets/match-bank.mjs';
import { deal, flip, face, finished, gradeMatch, selectable, LIVES, SIZE } from '../assets/match-round.mjs';

function positions(r) {
  const words = r.board.filter(id => !id.endsWith('-description'));
  return words.map(id => [r.board.indexOf(id), r.board.indexOf(id + '-description')]);
}
function turn(r, first, second) {
  assert.equal(flip(r, first), 'first');
  return flip(r, second);
}
const result = ({ board, turns }) => gradeMatch({ board, turns });

test('one shuffled board has six distinct pairs and all twelve places can hold either face', () => {
  for (const field of [0,1,2]) assert.equal(new Set(pairs.map(row => row[field])).size, pairs.length);
  let seed = 1;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const slots = Array.from({length:12}, () => new Set());
  let r;
  for (let i = 0; i < 120; i++) {
    const before = r?.board;
    r = deal(before, random);
    assert.equal(new Set(r.board).size, 12);
    assert.notDeepEqual(r.board, before);
    assert.equal(r.lives, 5);
    assert.equal(r.seen.size + r.matched.size + r.turns.length, 0);
    const locations = positions(r);
    assert.equal(locations.length,6);
    for (const [word, clue] of locations) {
      const [,term,text] = pairs.find(([key]) => key === r.board[word]);
      assert.equal(face(r,word).text,term);
      assert.equal(face(r,clue).text,text);
      slots[word].add('word');
      slots[clue].add('clue');
    }
  }
  assert.ok(slots.every(slot => slot.size === 2));
  const first = deal(null, () => 0.99);
  assert.notDeepEqual(first.board,deal(first.board, () => 0.99).board);
});

test('a first discovery is free even after another pair is known, from either side', () => {
  for (const reverse of [false, true]) {
    const r = deal();
    const [[a,x],[b,y],[c,z]] = positions(r).map(pair => reverse ? pair.reverse() : pair);
    assert.equal(turn(r,a,b), 'discover');
    for (let i=0; i<1000; ++i) assert.equal(turn(r,a,b), 'discover');
    assert.equal(r.turns.length, 1);
    assert.equal(turn(r,y,x), 'discover');
    assert.equal(turn(r,c,y), 'discover');
    assert.equal(r.lives, 5);
    assert.equal(turn(r,a,z), 'miss');
    assert.equal(r.lives, 4);
    assert.equal(turn(r,x,b), 'miss');
    assert.equal(r.lives, 3);
    assert.equal(turn(r,a,x), 'match');
    assert.equal(r.lives, 3);
    assert.equal(result(r), null);
  }
});

test('double taps and already matched cards cannot use a life', () => {
  const r = deal(), [[a,x]] = positions(r);
  assert.equal(flip(r,a), 'first');
  for (const pos of [a,-1,12,'2',null,3.2]) assert.equal(flip(r,pos), null);
  assert.equal(r.first, a);
  assert.equal(flip(r,x), 'match');
  assert.equal(selectable(r,x), false);
  assert.equal(flip(r,a), null);
  assert.equal(flip(r,x), null);
  assert.equal(r.lives, LIVES);
  assert.equal(r.turns.length, 1);
});

test('the fifth known mistake ends play and grades only the matched pairs', () => {
  const r = deal(), [[a,x],[b,y],pair] = positions(r);
  turn(r,...pair);
  turn(r,a,y);
  turn(r,b,x);
  for (let i=0; i<LIVES; ++i) {
    assert.equal(finished(r),false);
    assert.equal(result(r), null);
    assert.equal(turn(r,a,y),'miss');
    assert.equal(r.lives, LIVES-i-1);
  }
  assert.equal(finished(r),true);
  assert.deepEqual(result(r), { score:1, total:6 });
  assert.equal(flip(r,3),null);
  assert.equal(gradeMatch({board:r.board,turns:[...r.turns,[a,x]]}),null);
  const fresh = deal(r.board);
  assert.equal(fresh.lives,5);
  assert.equal(fresh.seen.size,0);
  assert.equal(fresh.matched.size,0);
  assert.notDeepEqual(fresh.board,r.board);
});

test('all six matches finish, partial boards, invalid layouts and extra answers are rejected', () => {
  const r = deal();
  for (const [word,clue] of positions(r)) {
    assert.equal(result(r), null);
    assert.equal(turn(r,clue,word),'match');
  }
  assert.deepEqual(result(r), {score:6,total:6});
  const { board, turns } = r;
  const unused = pairs.find(([id]) => !board.includes(id))[0];
  for (const invalid of [
    null, {}, { board, turns, score:6 }, { board:board.slice(1), turns },
    { board:['unknown',...board.slice(1)], turns }, { board:[board[1],...board.slice(1)], turns },
    { board:[unused,...board.slice(1)], turns }, { board, turns:[...turns,turns[0]] },
    { board, turns:[[0,0],...turns] }, { board, turns:[[0],...turns] }, { board, turns:[null] }
  ]) assert.equal(gradeMatch(invalid),null);
});
