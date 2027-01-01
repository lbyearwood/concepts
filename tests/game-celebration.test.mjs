import test from 'node:test';
import assert from 'node:assert/strict';
import { createCelebration } from '../assets/game-celebration.mjs';
import { deal, face, flip, finished, SIZE, LIVES } from '../assets/match-round.mjs';
import { startRound, newRound, fire, advanceFeedback, birdEscaped, complete, FEEDBACK_MS } from '../assets/shoot-round.mjs';

function setup(t) {
  t.mock.timers.enable({ apis:['setTimeout'] });
  const game = new EventTarget(), doc = new EventTarget(), motion = new EventTarget();
  game.open = true;
  game.clientWidth = 900;
  doc.defaultView = new EventTarget();
  doc.defaultView.matchMedia = () => motion;
  doc.createElement = () => ({
    style: { setProperty(name, value) { this[name] = value; } },
    setAttribute(name, value) { this[name] = value; },
    children: [],
    append(item) { this.children.push(item); },
    remove() { if (game.layer === this) game.layer = null; }
  });
  game.ownerDocument = doc;
  game.append = layer => { assert.ok(!game.layer); game.layer = layer; };
  return { game, doc, motion, effect:createCelebration(game) };
}

test('a matching win drops confetti once, a five-life loss never does', t => {
  const {game,effect} = setup(t);
  const r = deal();
  const locations = r.board.flatMap((key,i) => key === face(r,i).id ?
    [[i,r.board.indexOf(face(r,i).partner)]] : []);
  const finish = round => finished(round) && effect.finish(round,round.matched.size,SIZE);
  const losing = deal();
  const wrong = losing.board.findIndex((_,i) => face(losing,i).id !== face(losing,0).id);
  const mate = losing.board.indexOf(face(losing,0).partner);
  for (const a of [0,mate,...Array(LIVES).fill(0)]) {
    flip(losing,a); flip(losing,wrong);
    assert.equal(finish(losing),false);
  }
  assert.equal(losing.lives,0);
  assert.ok(!game.layer);
  for (const [i,[a,b]] of locations.entries()) {
    flip(r,a);
    assert.equal(finish(r),false);
    flip(r,b);
    assert.equal(finish(r),i === SIZE-1);
  }
  const original = game.layer;
  assert.equal(original['aria-hidden'],'true');
  assert.equal(original.children.length,90);
  assert.equal(finish(r),false);
  assert.equal(game.layer,original);
  t.mock.timers.tick(2700);
  assert.ok(!game.layer);
  assert.equal(finish(r),false);
});

test('bird wins include recovered shots, but an escape followed by a correct last answer is not a win', t => {
  const {game,effect} = setup(t);
  for (const miss of [true,false]) {
    const r = newRound();
    startRound(r);
    for (const [i,q] of r.questions.entries()) {
      if (i === 0 && miss) birdEscaped(r);
      else {
        if (i === 0) fire(r,null);
        fire(r,q.answer);
      }
      const win = complete(r) && effect.finish(r,r.score,r.questions.length);
      assert.equal(win,!miss && i === r.questions.length-1);
      assert.equal(!!game.layer,win);
      advanceFeedback(r,FEEDBACK_MS);
    }
  }
});

test('replay, close, hide, motion changes and page exit remove the drop immediately', t => {
  const {game,doc,motion,effect} = setup(t);
  for (const cancel of [effect.clear, () => game.dispatchEvent(new Event('close')),
    () => { doc.hidden = true; doc.dispatchEvent(new Event('visibilitychange')); },
    () => motion.dispatchEvent(new Event('change')),
    () => doc.defaultView.dispatchEvent(new Event('pagehide'))]) {
    doc.hidden = false;
    const round = {};
    assert.equal(effect.finish(round,6,6),true);
    assert.ok(game.layer);
    cancel();
    assert.ok(!game.layer);
    assert.equal(effect.finish(round,6,6),false);
  }
  motion.matches = true;
  assert.equal(effect.finish({},10,10),true, 'a reduced-motion player can still hear the cheer');
  assert.ok(!game.layer);
  game.open = false;
  assert.equal(effect.finish({},10,10),false);
});
