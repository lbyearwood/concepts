import test from 'node:test';
import assert from 'node:assert/strict';
import { drawRound, gradeRound, PASSES, LENGTH, SPARES, sets } from '../assets/shoot-1-1.mjs';
import { flightPlan, flightAt, fire, finishQuestion, newRound, nextQuestion } from '../assets/shoot-round.mjs';

test('1.1 contains 30 independent questions with exactly one correct target each', () => {
  const all = sets.flat();
  assert.equal(all.length, 30);
  assert.equal(new Set(all.map(q => q.id)).size, 30);
  for (const { prompt, options, answer, why } of all) {
    assert.equal(new Set(options).size, 5);
    assert.equal(options.length, 5);
    assert.equal(options.filter(s => s === answer).length, 1);
    assert.ok(why.length > 35);
    assert.equal(prompt.split('`').length % 2, 1);
  }
});

test('a new draw changes the questions, order and birds while sampling every skill', () => {
  const seen = new Set(), positions = new Set();
  let seed = 745;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let i = 0; i < 100; i++) {
    const round = drawRound(random);
    const ids = new Set(round.map(q => q.id));
    assert.equal(ids.size, 10);
    for (const pool of sets) assert.equal(pool.filter(q => ids.has(q.id)).length, 2);
    for (const q of round) { seen.add(q.id); positions.add(q.options.indexOf(q.answer)); }
    assert.deepEqual(gradeRound(round.map(q => ({ id: q.id, shots: [q.answer] }))), { score: 10, total: 10 });
  }
  assert.equal(seen.size, 30);
  assert.equal(positions.size, 5);
});

test('five flight lanes cover both directions, leave gaps and reverse on up to three passes', () => {
  assert.equal(PASSES, 3);
  for (let q = 0; q < LENGTH; q++) {
    const lanes = Array.from({length:5}, (_,i) => flightPlan(i,q));
    assert.equal(new Set(lanes.map(x => x.right)).size, 2);
    assert.equal(new Set(lanes.map(x => x.duration)).size, 5);
    assert.ok(lanes.some(x => !flightAt(x,0).visible));
    for (const plan of lanes) {
      const directions = new Map();
      for (let t = 0; t < 42000; t += 100) {
        const flight = flightAt(plan, t);
        if (flight.visible) {
          assert.ok(flight.x >= 0 && flight.x <= 1);
          directions.set(flight.pass, flight.east);
        }
      }
      assert.deepEqual([...directions.values()], [plan.right, !plan.right, plan.right]);
      assert.equal(flightAt(plan, 42000).gone, true);
    }
  }
});

test('only two retries in a round, misses cost a shot, no borrowing or duplicate hits', () => {
  const game = newRound();
  const current = () => game.questions[game.index];
  const wrong = () => current().options.find(x => x !== current().answer);
  assert.equal(game.spares, SPARES);
  assert.equal(nextQuestion(game), false);
  assert.equal(fire(game, wrong()), true);
  assert.equal(fire(game, wrong()), false);
  assert.equal(game.spares, 2);
  assert.equal(fire(game, current().answer), true);
  assert.equal(game.score, 1);
  assert.equal(fire(game, null), false);
  assert.equal(game.spares, 1);
  assert.ok(nextQuestion(game));
  assert.ok(fire(game, null));
  assert.equal(game.spares, 1);
  assert.ok(fire(game, null));
  assert.equal(game.spares, 0);
  assert.equal(game.outcome, 'incorrect');
  assert.ok(nextQuestion(game));
  assert.equal(game.spares, 0);
  assert.ok(fire(game, wrong()));
  assert.equal(game.outcome, 'incorrect');
  while (nextQuestion(game)) fire(game, current().answer);
  assert.deepEqual(gradeRound(game.answers), { score: 8, total: 10 });
  assert.equal(game.score, 8);
  assert.equal(newRound().spares, 2);
});

test('a bird escaping or a learner skipping never uses a spare or awards points', () => {
  const game = newRound();
  do {
    if (game.index % 2) fire(game, null);
    finishQuestion(game, game.index % 2 ? 'skipped' : 'escaped');
    assert.equal(fire(game, game.questions[game.index].answer), false);
  } while (nextQuestion(game));
  assert.equal(game.spares, 2);
  assert.deepEqual(gradeRound(game.answers), { score: 0, total: 10 });
});

test('the grader rejects missing questions, duplicate choices, unexpected answers and extra bullets', () => {
  const qs = drawRound();
  const rows = qs.map(q => ({id:q.id, shots:[q.answer]}));
  const wrong = qs[0].options.find(s => s !== qs[0].answer);
  for (const shots of [[wrong, wrong], [qs[0].answer, wrong], [null,null,null,wrong], ['other'], null]) {
    assert.equal(gradeRound([{ ...rows[0], shots }, ...rows.slice(1)]), null);
  }
  assert.equal(gradeRound([...rows.slice(0,9), rows[0]]), null);
  assert.equal(gradeRound(rows.slice(1)), null);
  assert.equal(gradeRound(rows.map(r => ({ ...r, shots:[null, ...r.shots] }))), null);
});
