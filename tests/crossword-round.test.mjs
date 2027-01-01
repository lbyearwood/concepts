import test from 'node:test';
import assert from 'node:assert/strict';
import { clues, grids } from '../assets/crossword-bank.mjs';
import { puzzle, newPuzzle, selectSquare, selectWord, typeLetters, erase, move, filled, correct, gradeCrossword } from '../assets/crossword-round.mjs';

for (const [id, layout] of grids.entries()) {
  test('grid ' + id + ' has only valid clue runs, shared letters, connected words and ordered starts', () => {
    const r = puzzle(id), used = new Set(), positions = new Map(r.cells.map((c,i) => [c.y*100+c.x,i]));
    assert.equal(r.words.length,8);
    assert.equal(positions.size,r.cells.length);
    for (const dir of ['across','down']) {
      assert.equal(layout[dir].length,4);
      for (const [answer,y,x] of layout[dir]) {
        assert.ok(!used.has(answer) && clues[answer]);
        used.add(answer);
        const w = r.words.find(w => w.direction === dir && w.squares[0] === positions.get(y*100+x));
        assert.equal(w.squares.map(i => r.cells[i].letter).join(''),answer);
        assert.equal(w.clue,clues[answer]);
        assert.ok(w.number);
      }
      const stride = dir === 'across' ? 1 : 100;
      for (const [p,i] of positions) {
        if (positions.has(p-stride) || !positions.has(p+stride)) continue;
        const run = [];
        for (let n=p; positions.has(n); n+=stride) run.push(positions.get(n));
        assert.deepEqual(r.words.find(w=>w.direction === dir && w.squares[0] === i)?.squares,run);
      }
    }
    const reached = new Set([0]);
    for (const w of reached) for (const i of r.words[w].squares) for(const k of r.cells[i].words) reached.add(k);
    assert.equal(reached.size,r.words.length);
    const starts = r.cells.filter(c=>c.number).sort((a,b)=>a.y-b.y||a.x-b.x);
    assert.deepEqual(starts.map(c=>c.number),starts.map((_,i)=>i+1));
  });

  test('grid ' + id + ' can be completed from one focused input with no individual cell clicks', () => {
    const r = puzzle(id);
    for (const word of r.words) {
      for (const index of word.squares) typeLetters(r,r.cells[index].letter.toLowerCase());
      assert.ok(filled(r,word));
      assert.ok(correct(r,word));
    }
    const data = {id,letters:r.letters.join('')};
    assert.deepEqual(gradeCrossword(data),{score:8,total:8});
    const crossing = r.cells.findIndex(c=>c.words.length===2);
    r.letters[crossing] = 'Z';
    assert.deepEqual(gradeCrossword({id,letters:r.letters.join('')}),{score:6,total:8});
    for (const bad of [null,{},'answer',[],{...data,score:8},{...data,id:'0'},{...data,id:100},
      {id,letters:'A'},{id,letters:data.letters+'A'},{id,letters:data.letters.replace(/^./,' ')},{id,letters:r.letters}])
      assert.equal(gradeCrossword(bad),null);
    assert.notEqual(newPuzzle(id).id,id);
  });
}

test('continuous entry, navigation, editing, crossings and fresh attempts', () => {
  const r = puzzle(0);
  typeLetters(r,'V1--aRT');
  erase(r,true);
  typeLetters(r,'iable');
  assert.ok(correct(r,r.words[0]));
  erase(r,true);
  assert.equal(r.letters[r.words[0].squares.at(-1)],'');
  typeLetters(r,'e');
  selectWord(r,4);
  typeLetters(r,'integer');
  assert.ok(correct(r,r.words[0]));
  const crossing = r.words[4].squares[0];
  selectSquare(r,crossing);
  assert.equal(r.word,4);
  selectSquare(r,crossing);
  assert.equal(r.word,0);
  erase(r,false);
  assert.equal(filled(r,r.words[4]),false);
  typeLetters(r,'i');
  assert.equal(correct(r,r.words[4]),true);
  move(r,'ArrowLeft');
  move(r,'ArrowDown');
  assert.equal(r.word,4);
  assert.equal(r.cursor,1);
  selectWord(r,-1);
  assert.equal(r.word,7);
  selectWord(r,8);
  assert.equal(r.word,0);
  assert.ok(newPuzzle(r.id).letters.every(l=>!l));
});
