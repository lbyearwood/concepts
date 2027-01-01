import test from 'node:test';
import assert from 'node:assert/strict';
import { drawRound, gradeRound, PASSES, LENGTH, SPARES, sets } from '../assets/shoot-1-1.mjs';
import { flightPlan, flightAt, fire, birdEscaped, newRound, startRound, advanceFeedback, complete, countdownNumber, BIRD_KEYS, FEEDBACK_MS } from '../assets/shoot-round.mjs';

function playingRound() {
  const round = newRound();
  assert.equal(startRound(round), true);
  return round;
}

test('the five answer letters stay distinct from any numbers in the answers', () => {
  assert.deepEqual(BIRD_KEYS, ['A', 'B', 'C', 'D', 'E']);
  for (const q of sets.flat()) assert.equal(q.options.length, BIRD_KEYS.length);
});

test('only a resolved non-final question counts down 3, 2, 1 during feedback', () => {
  const game = playingRound();
  for (let i = 0; i < LENGTH; i++) {
    assert.equal(countdownNumber(game), 0);
    if (i === 0) {
      assert.ok(fire(game, null));
      assert.equal(countdownNumber(game), 0);
      assert.equal(advanceFeedback(game, 2000), false);
      birdEscaped(game);
    } else if (i === 1) {
      while (!game.outcome) assert.ok(fire(game, null));
      assert.equal(game.outcome, 'incorrect');
    } else if (i % 2) {
      birdEscaped(game);
    } else {
      assert.ok(fire(game, game.questions[i].answer));
    }
    assert.equal(countdownNumber(game), 0);
    if (i === LENGTH - 1) {
      assert.equal(advanceFeedback(game, 1000), false);
      assert.equal(countdownNumber(game), 0);
      break;
    }
    for (const number of [3, 2, 1]) {
      assert.equal(advanceFeedback(game, 999), false);
      assert.equal(countdownNumber(game), number === 3 ? 0 : number + 1);
      assert.equal(advanceFeedback(game, 1), false);
      assert.equal(countdownNumber(game), number);
      assert.equal(advanceFeedback(game, 0), false);
      assert.equal(countdownNumber(game), number);
    }
    assert.ok(advanceFeedback(game, 1000));
    assert.equal(game.index, i + 1);
  }
});

test('a retry on question ten is unfinished even with ten answer rows', () => {
  const game = playingRound();
  for (let i = 0; i < LENGTH - 1; i++) {
    fire(game, game.questions[i].answer);
    assert.equal(complete(game), false);
    advanceFeedback(game, FEEDBACK_MS);
  }
  assert.ok(fire(game, null));
  assert.equal(game.answers.length, LENGTH);
  assert.equal(complete(game), false);
  assert.equal(game.outcome, null);
  assert.ok(fire(game, game.questions.at(-1).answer));
  assert.equal(complete(game), true);
});

test('the opening prompt stays fixed, with no shots or escape before Start', () => {
  const game = newRound();
  const first = game.questions[0];
  assert.equal(game.started, false);
  for (const choice of [null, ...first.options]) assert.equal(fire(game, choice), false);
  birdEscaped(game);
  assert.equal(advanceFeedback(game, 60000), false);
  assert.equal(game.index, 0);
  assert.equal(game.outcome, null);
  assert.deepEqual(game.answers, []);
  assert.equal(game.spares, 2);
  assert.equal(game.score, 0);
  assert.ok(startRound(game));
  assert.equal(game.questions[0], first);
  assert.equal(startRound(game), false);
  assert.ok(fire(game, first.answer));
  assert.equal(game.score, 1);
});

test('Start is only needed once per round, including after replay', () => {
  const game = playingRound();
  for (let i = 0; i < LENGTH; i++) {
    assert.equal(game.index, i);
    assert.ok(fire(game, game.questions[i].answer));
    assert.equal(advanceFeedback(game, FEEDBACK_MS), i < LENGTH - 1);
  }
  assert.ok(complete(game));
  const replay = newRound();
  assert.equal(replay.started, false);
  assert.equal(fire(replay, null), false);
  assert.equal(replay.spares, SPARES);
  assert.ok(startRound(replay));
  assert.ok(fire(replay, replay.questions[0].answer));
});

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
  const game = playingRound();
  const current = () => game.questions[game.index];
  const wrong = () => current().options.find(x => x !== current().answer);
  assert.equal(game.spares, SPARES);
  assert.equal(advanceFeedback(game, FEEDBACK_MS), false);
  assert.equal(fire(game, wrong()), true);
  assert.equal(fire(game, wrong()), false);
  assert.equal(game.spares, 2);
  assert.equal(fire(game, current().answer), true);
  assert.equal(game.score, 1);
  assert.equal(fire(game, null), false);
  assert.equal(game.spares, 1);
  assert.ok(advanceFeedback(game, FEEDBACK_MS));
  assert.ok(fire(game, null));
  assert.equal(game.spares, 1);
  assert.ok(fire(game, null));
  assert.equal(game.spares, 0);
  assert.equal(game.outcome, 'incorrect');
  assert.ok(advanceFeedback(game, FEEDBACK_MS));
  assert.equal(game.spares, 0);
  assert.ok(fire(game, wrong()));
  assert.equal(game.outcome, 'incorrect');
  while (advanceFeedback(game, FEEDBACK_MS)) fire(game, current().answer);
  assert.deepEqual(gradeRound(game.answers), { score: 8, total: 10 });
  assert.equal(game.score, 8);
  assert.equal(newRound().spares, 2);
});

test('a bird escaping with or without a first shot never uses a spare or awards points', () => {
  const game = playingRound();
  do {
    if (game.index % 2) fire(game, null);
    birdEscaped(game);
    assert.equal(fire(game, game.questions[game.index].answer), false);
  } while (advanceFeedback(game, FEEDBACK_MS));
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

test('a correct hit shows four seconds of feedback and advances once without a click', () => {
  const game = playingRound();
  assert.equal(FEEDBACK_MS, 4000);
  assert.equal(advanceFeedback(game, 8000), false);
  assert.ok(fire(game, game.questions[0].answer));
  assert.equal(advanceFeedback(game, 1500), false);
  assert.equal(game.feedbackLeft, 2500);
  assert.equal(advanceFeedback(game, 0), false);
  assert.equal(advanceFeedback(game, 2499), false);
  assert.equal(game.index, 0);
  assert.ok(advanceFeedback(game, 1));
  assert.equal(game.index, 1);
  assert.equal(game.score, 1);
  assert.equal(game.feedbackLeft, FEEDBACK_MS);
  assert.equal(advanceFeedback(game, 5000), false);
  assert.equal(game.index, 1);
});

test('spares stay playable until the answer escapes or shots are exhausted', () => {
  const game = playingRound();
  assert.ok(fire(game, null));
  assert.equal(advanceFeedback(game, FEEDBACK_MS), false);
  assert.equal(game.spares, 2);
  birdEscaped(game);
  assert.equal(advanceFeedback(game, FEEDBACK_MS - 1), false);
  assert.ok(advanceFeedback(game, 30));
  for (let i = 0; i < 3; i++) assert.ok(fire(game, null));
  assert.equal(game.outcome, 'incorrect');
  assert.equal(advanceFeedback(game, FEEDBACK_MS - 1), false);
  assert.ok(advanceFeedback(game, 32));
  assert.equal(game.index, 2);
  assert.equal(game.spares, 0);
});

test('the last question holds the completed score and a new round has a fresh clock', () => {
  const game = playingRound();
  for (let i = 0; i < LENGTH; i++) {
    assert.equal(complete(game), false);
    assert.ok(fire(game, game.questions[i].answer));
    assert.equal(advanceFeedback(game, FEEDBACK_MS), i < LENGTH - 1);
  }
  assert.ok(complete(game));
  assert.equal(advanceFeedback(game, FEEDBACK_MS * 3), false);
  assert.equal(game.index, LENGTH - 1);
  assert.equal(game.score, LENGTH);
  assert.equal(game.answers.length, LENGTH);
  const restart = newRound();
  assert.equal(restart.index, 0);
  assert.equal(restart.feedbackLeft, FEEDBACK_MS);
  assert.equal(complete(restart), false);
});
