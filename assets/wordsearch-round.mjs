import { entries } from './wordsearch-bank.mjs';

export const WORDSEARCH_TOPIC = '1.1';
export const SIZE = 11;
export const TOTAL = 8;
const directions = [[1,0],[0,1],[1,1],[-1,1]];

// Recreate a board from its number on both the page and the Worker.
// The random sequence is only for puzzle layout.
function generator(seed) {
  let state = seed;
  return limit => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor(state / 4294967296 * limit);
  };
}

function shuffle(values, pick) {
  for (let i = values.length - 1; i > 0; --i) {
    const j = pick(i + 1);
    [values[i], values[j]] = [values[j], values[i]];
  }
  return values;
}

const valid = n => Number.isInteger(n) && n >= 0 && n < SIZE * SIZE;
export function line(start, end) {
  if (!valid(start) || !valid(end)) return [];
  const dx = end % SIZE - start % SIZE;
  const dy = Math.floor(end / SIZE) - Math.floor(start / SIZE);
  if (dx && dy && Math.abs(dx) !== Math.abs(dy)) return [];
  const step = Math.sign(dx) + SIZE * Math.sign(dy);
  return Array.from({length:Math.max(Math.abs(dx), Math.abs(dy)) + 1}, (_,i) => start + i * step);
}

// Count all occurrences in either direction, including any accidental word
// made by the filler letters. Reject an ambiguous puzzle before displaying it.
function unique(letters, words) {
  let count = 0;
  for (const [dx,dy] of directions) {
    for (let y = 0; y < SIZE; ++y) for (let x = 0; x < SIZE; ++x) {
      if (x-dx >= 0 && x-dx < SIZE && y-dy >= 0) continue;
      let row = '';
      for (let i=x, j=y; i>=0 && i<SIZE && j<SIZE; i+=dx, j+=dy) row += letters[j*SIZE+i];
      const back = [...row].reverse().join('');
      for (const {answer} of words) {
        for (const text of [row,back]) {
          const at = text.indexOf(answer);
          if (at < 0) continue;
          if (text.indexOf(answer, at + 1) >= 0 || ++count > TOTAL) return false;
        }
      }
    }
  }
  return count === TOTAL;
}

export function boardFor(seed) {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) return null;
  const pick = generator(seed);
  const words = shuffle([...entries], pick).slice(0, TOTAL).map(([answer, clue]) => ({answer,clue}));
  const letters = Array(SIZE * SIZE).fill('');
  const axes = shuffle([0,0,0,1,1,1,2,3], pick);
  const used = new Set();
  // Longer words have fewer possible positions. Place them first, but keep
  // the original shuffled clue order independent of the layout.
  for (const word of [...words].sort((a,b) => b.answer.length - a.answer.length)) {
    const axis = axes.pop(), [dx,dy] = directions[axis], last = word.answer.length - 1;
    const width = SIZE - Math.abs(dx) * last;
    const height = SIZE - dy * last;
    const positions = shuffle(Array.from({length:width * height}, (_,i) => i), pick);
    for (const pos of positions) {
      const x = pos % width + (dx < 0 ? last : 0), y = Math.floor(pos / width);
      const track = axis + ':' + (x * dy - y * dx);
      if (used.has(track)) continue;
      const start = y * SIZE + x, end = start + (dx + dy * SIZE) * last;
      const cells = line(start, end);
      if (cells.some((n,i) => letters[n] && letters[n] !== word.answer[i])) continue;
      cells.forEach((n,i) => { letters[n] = word.answer[i]; });
      used.add(track);
      word.start = start;
      word.end = end;
      break;
    }
    if (word.start === undefined) return null;
  }
  for (let n=0; n<letters.length; ++n) {
    if (!letters[n]) letters[n] = String.fromCharCode(65 + pick(26));
  }
  return unique(letters,words) ? { seed, letters, words, paths:[] } : null;
}

export function newWordsearch(previous, random = Math.random) {
  const first = Math.floor(random() * 4294967296);
  for (let n=0; n<64; ++n) {
    const seed = (first+n) >>> 0;
    if (seed === previous) continue;
    const board = boardFor(seed);
    if (board) return board;
  }
  throw new Error('Unable to place the words');
}

// A match must cover the exact ends of one keyword. Either end can be first.
export function findWord(round, start, end) {
  if (!valid(start) || !valid(end)) return 'miss';
  const word = round.words.find(w =>
    (w.start === start && w.end === end) || (w.start === end && w.end === start));
  if (!word) return 'miss';
  if (word.found) return 'repeat';
  word.found = true;
  round.paths.push([start,end]);
  return 'found';
}

export function gradeWordsearch(answers) {
  if (!answers || Object.keys(answers).length !== 2 || !Array.isArray(answers.paths) ||
      answers.paths.length > TOTAL) return null;
  const board = boardFor(answers.seed);
  if (!board) return null;
  for (const pair of answers.paths) {
    if (!Array.isArray(pair) || pair.length !== 2 || findWord(board,...pair) !== 'found') return null;
  }
  return {score:board.paths.length, total:TOTAL};
}
