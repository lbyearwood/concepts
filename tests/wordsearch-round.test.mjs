import test from 'node:test';
import assert from 'node:assert/strict';
import { entries } from '../assets/wordsearch-bank.mjs';
import { boardFor, findWord, gradeWordsearch, line, newWordsearch, SIZE, TOTAL } from '../assets/wordsearch-round.mjs';

test('every puzzle has eight unambiguous keywords with independent clues and one straight path each', () => {
  const seen = new Set();
  for (let seed=0; seed<160; seed++) {
    // Sample the full 32-bit layout range used by new games.
    const round = newWordsearch(null,() => ((seed * 2654435769) >>> 0) / 4294967296);
    assert.deepEqual(round,boardFor(round.seed));
    assert.equal(round.letters.length,SIZE**2);
    assert.match(round.letters.join(''),/^[A-Z]+$/);
    assert.equal(new Set(round.words.map(w=>w.answer)).size,TOTAL);
    const axes = new Set();
    for (const {start,end,answer,clue} of round.words) {
      seen.add(answer);
      assert.ok(clue.length > 32);
      assert.doesNotMatch(clue,new RegExp('\\b'+answer+'\\b','i'));
      const path = line(start,end);
      assert.equal(path.map(n=>round.letters[n]).join(''),answer);
      axes.add(path[1]-path[0]);
      // Enumerate both directions separately from the board generator.
      let found = 0;
      for (let n=0;n<SIZE**2;n++) {
        if (round.letters[n] !== answer[0]) continue;
        for (const delta of [1,SIZE,SIZE-1,SIZE+1]) for(const sign of [-1,1]) {
          const positions = line(n,n+sign*delta*(answer.length-1));
          if (positions.map(p=>round.letters[p]).join('')===answer) found++;
        }
      }
      assert.equal(found,1);
    }
    assert.equal(axes.size,4);
  }
  assert.equal(seen.size,entries.length);
});

test('only exact endpoints earn a mark, in either direction, once per word', () => {
  const r = newWordsearch();
  for (const [a,b] of [[-1,0],[0,SIZE**2],[1,1],[2,5+SIZE],[null,9],[0,'7']]) {
    assert.equal(findWord(r,a,b),'miss');
  }
  assert.equal(r.paths.length,0);
  for(const [i,w] of r.words.entries()) {
    assert.equal(findWord(r,w.end,w.start),'found');
    assert.equal(findWord(r,w.start,w.end),'repeat');
    assert.deepEqual(gradeWordsearch({seed:r.seed,paths:r.paths}),{score:i+1,total:8});
  }
  const next = newWordsearch(r.seed,()=>r.seed/4294967296);
  assert.notEqual(next.seed,r.seed);
  assert.equal(next.paths.length,0);
  assert.ok(next.words.every(w=>!w.found));
});

test('the service rejects malformed boards, injected marks and repeated selections', () => {
  const {seed,words:[w]} = newWordsearch();
  const ok = {seed,paths:[[w.start,w.end]]};
  assert.deepEqual(gradeWordsearch({seed,paths:[]}),{score:0,total:8});
  for(const bad of [null,{}, {...ok,score:8},{...ok,seed:-1},{...ok,seed:2**32},
      {...ok,seed:String(seed)},{...ok,paths:'invalid'},{seed,paths:Array(9).fill(ok.paths[0])},
      {seed,paths:[[0,0]]},{seed,paths:[[w.end]]},{seed,paths:[...ok.paths,[w.end,w.start]]}])
    assert.equal(gradeWordsearch(bad),null);
});
