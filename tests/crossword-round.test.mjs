import test from 'node:test';
import assert from 'node:assert/strict';
import { clues, grids } from '../assets/crossword-bank.mjs';
import { puzzle, newPuzzle, selectSquare, selectWord, typeLetters, erase, move, filled, correct, checkWords, crosswordAnswers, gradeCrossword } from '../assets/crossword-round.mjs';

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

  test('grid ' + id + ' checks filled words without submitting or locking further edits', () => {
    const r = puzzle(id);
    checkWords(r);
    assert.ok(r.checked.every(state => state === ''));
    typeLetters(r,layout.across[0][0]);
    typeLetters(r,'Z'.repeat(layout.across[1][0].length));
    const before = crosswordAnswers(r,true);
    checkWords(r);
    assert.deepEqual(r.checked,['Correct','Incorrect','','','','','','']);
    assert.deepEqual(crosswordAnswers(r,true),before);
    assert.equal(r.result,undefined);
    selectWord(r,1);
    assert.equal(r.checked[1],'Incorrect');
    typeLetters(r,layout.across[1][0]);
    assert.equal(r.checked,null);
    checkWords(r);
    assert.equal(r.checked[1],'Correct');
    r.letters = r.cells.map(cell => cell.letter);
    checkWords(r);
    assert.ok(r.checked.every(state => state === 'Correct'));
    assert.equal(r.result,undefined);
    const crossing = r.cells.findIndex(cell => cell.words.length === 2);
    selectSquare(r,crossing);
    erase(r,false);
    assert.equal(r.checked,null);
    checkWords(r);
    assert.equal(r.checked.filter(state => state === '').length,2);
    assert.deepEqual(gradeCrossword(crosswordAnswers(r,true)),{score:6,total:8});
  });

  test('grid ' + id + ' saves only correct words on an intentional early finish', () => {
    const r = puzzle(id);
    assert.deepEqual(gradeCrossword(crosswordAnswers(r,true)),{score:0,total:8});
    for (const word of [r.words[1],r.words[3]]) {
      for (const i of word.squares) r.letters[i] = r.cells[i].letter;
    }
    r.letters[r.words[0].squares[0]] = 'Z';
    const early = crosswordAnswers(r,true);
    assert.equal(early.letters.length,r.cells.length);
    assert.deepEqual(gradeCrossword(early),{score:2,total:8});
    assert.equal(gradeCrossword(crosswordAnswers(r)),null);
    for (const bad of [
      {...early,score:8},{...early,finishEarly:1},{...early,finishEarly:false},
      {...early,letters:early.letters.slice(1)},{...early,letters:early.letters.replace('.',' ')},
      {...early,letters:r.cells.map(c=>c.letter).join('')}
    ]) assert.equal(gradeCrossword(bad),null);
    r.letters = r.cells.map(c=>c.letter);
    r.letters[r.cells.findIndex(c=>c.words.length===2)] = '';
    assert.deepEqual(gradeCrossword(crosswordAnswers(r,true)),{score:6,total:8});
  });

  test('grid ' + id + ' can be completed from one focused input with no individual cell clicks', () => {
    const r = puzzle(id);
    for (const word of r.words) {
      for (const index of word.squares) typeLetters(r,r.cells[index].letter.toLowerCase());
      assert.ok(filled(r,word));
      assert.ok(correct(r,word));
    }
    const data = crosswordAnswers(r);
    assert.deepEqual(data,{id,letters:r.letters.join('')});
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
