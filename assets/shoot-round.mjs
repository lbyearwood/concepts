import { drawRound, SPARES, PASSES } from './shoot-1-1.mjs';

export const FEEDBACK_MS = 4000;
export const BIRD_KEYS = ['A', 'B', 'C', 'D', 'E'];

export function newRound(random = Math.random) {
  return { questions: drawRound(random), started: false, index: 0, score: 0, spares: SPARES, answers: [], outcome: null, feedbackLeft: FEEDBACK_MS };
}

// The learner can read the first prompt before play. Keep the original draw.
export function startRound(round) {
  if (round.started) return false;
  round.started = true;
  return true;
}

// One initial shot belongs to each question. Only a second or third shot
// consumes a spare. Letting a bird escape cannot bank the initial shot.
export function fire(round, choice) {
  if (!round.started || round.outcome) return false;
  const q = round.questions[round.index];
  const row = round.answers[round.index] ??= { id: q.id, shots: [] };
  if (choice !== null && (!q.options.includes(choice) || row.shots.includes(choice))) return false;
  if (row.shots.length) {
    if (!round.spares) return false;
    round.spares--;
  }
  row.shots.push(choice);
  if (choice === q.answer) {
    round.score++;
    round.outcome = 'correct';
  } else if (!round.spares) {
    round.outcome = 'incorrect';
  }
  return true;
}

export function birdEscaped(round) {
  if (!round.started || round.outcome) return;
  round.answers[round.index] ??= { id: round.questions[round.index].id, shots: [] };
  round.outcome = 'escaped';
}

export function complete(round) {
  return round.started && !!round.outcome && round.index === round.questions.length - 1 &&
    round.answers.length === round.questions.length;
}

// Leave the first second clear for the result, then count down over the
// remaining feedback time. Use the same pausable clock as the next flight.
export function countdownNumber(round) {
  if (!round.outcome || complete(round) || round.feedbackLeft > 3000) return 0;
  return Math.ceil(round.feedbackLeft / 1000);
}

// Only time spent viewing a resolved question counts. The final result stays put.
export function advanceFeedback(round, activeMs) {
  if (!round.outcome || complete(round)) return false;
  round.feedbackLeft -= activeMs;
  if (round.feedbackLeft > 0) return false;
  round.index++;
  round.outcome = null;
  round.feedbackLeft = FEEDBACK_MS;
  return true;
}

// Each bird owns a separate flight lane. Its starting position, speed and
// direction are independent of the answer key. Two start offstage on some
// questions. No wrap at the end of the third crossing.
export function flightPlan(index, roundIndex) {
  const slot = (index * 3 + roundIndex) % 5;
  const duration = [10100, 11300, 9200, 10800, 9800][slot];
  const delay = [-0.43, -0.21, -0.63, -0.06, 0.12][slot] * duration;
  return { duration, delay, right: (index + roundIndex) % 2 === 0, lane: index };
}

export function flightAt(plan, elapsed) {
  const { duration, delay, right } = plan;
  const interval = duration + 550;
  const time = elapsed - delay;
  if (time < 0) return { visible: false, gone: false };
  const pass = Math.floor(time / interval);
  const fraction = (time % interval) / duration;
  if (pass >= PASSES || (pass === PASSES - 1 && fraction >= 1)) return { visible: false, gone: true };
  if (fraction >= 1) return { visible: false, gone: false };
  const east = pass % 2 ? !right : right;
  return { visible: true, gone: false, pass: pass + 1, east, x: east ? fraction : 1 - fraction };
}
