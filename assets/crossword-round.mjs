import { clues, grids } from './crossword-bank.mjs';

export const CROSSWORD_TOPIC = '1.1';

// A crossing has one shared square, so an edit changes both answers.
export function puzzle(id) {
  if (!Number.isInteger(id) || !grids[id]) return null;
  const words = [], cells = [], positions = new Map();
  for (const [direction, entries] of Object.entries(grids[id])) {
    for (const [answer, row, col] of entries) {
      const squares = Array.from(answer, (letter, i) => {
        const y = row + (direction === 'down' ? i : 0);
        const x = col + (direction === 'across' ? i : 0);
        const key = y + ',' + x;
        if (!positions.has(key)) {
          positions.set(key, cells.length);
          cells.push({ x, y, letter, words: [] });
        }
        const index = positions.get(key);
        cells[index].words.push(words.length);
        return index;
      });
      words.push({ direction, clue: clues[answer], squares });
    }
  }
  const starts = [...new Set(words.map(w => w.squares[0]))];
  starts.sort((a,b) => cells[a].y - cells[b].y || cells[a].x - cells[b].x);
  starts.forEach((index, i) => { cells[index].number = i + 1; });
  for (const w of words) w.number = cells[w.squares[0]].number;
  const cols = 1 + Math.max(...cells.map(c => c.x));
  const rows = 1 + Math.max(...cells.map(c => c.y));
  return { id, words, cells, cols, rows, letters: cells.map(() => ''), word: 0, cursor: 0, after: false };
}

export function newPuzzle(previous, random = Math.random) {
  const ids = grids.map((_, i) => i).filter(id => id !== previous);
  return puzzle(ids[Math.floor(random() * ids.length)]);
}

export function selectSquare(round, index) {
  const choices = round.cells[index].words;
  const at = choices.indexOf(round.word);
  const same = round.words[round.word].squares[round.cursor] === index;
  if (at < 0 || same) round.word = choices[(at + 1) % choices.length];
  round.cursor = round.words[round.word].squares.indexOf(index);
  round.after = false;
}

export function selectWord(round, word) {
  round.word = (word + round.words.length) % round.words.length;
  round.cursor = 0;
  round.after = false;
}

export function filled(round, word) {
  return word.squares.every(i => round.letters[i]);
}

function nextBlank(round) {
  for (let i = 1; i <= round.words.length; ++i) {
    const next = (round.word + i) % round.words.length;
    if (!filled(round, round.words[next])) {
      selectWord(round, next);
      return true;
    }
  }
  return false;
}

// A learner can type an entire answer, including letters at crossings.
// Keep the last square selected until the next keystroke or clue selection.
export function typeLetters(round, text) {
  for (const char of text) {
    if (!/^[a-z]$/i.test(char)) continue;
    if (round.after && !nextBlank(round)) return;
    const squares = round.words[round.word].squares;
    round.checked = null;
    round.letters[squares[round.cursor]] = char.toUpperCase();
    round.after = round.cursor === squares.length - 1;
    if (!round.after) ++round.cursor;
  }
}

export function erase(round, backwards) {
  round.checked = null;
  if (backwards && !round.after && round.cursor > 0) --round.cursor;
  round.after = false;
  round.letters[round.words[round.word].squares[round.cursor]] = '';
}

export function move(round, key) {
  const index = round.words[round.word].squares[round.cursor];
  const {x, y} = round.cells[index];
  const dx = key === 'ArrowRight' ? 1 : key === 'ArrowLeft' ? -1 : 0;
  const dy = key === 'ArrowDown' ? 1 : key === 'ArrowUp' ? -1 : 0;
  const target = round.cells.findIndex(c => c.x === x + dx && c.y === y + dy);
  if (target < 0) return;
  const word = round.cells[target].words.find(i => round.cells[index].words.includes(i));
  if (word === undefined) return;
  round.word = word;
  round.cursor = round.words[word].squares.indexOf(target);
  round.after = false;
}

export function correct(round, word) {
  return word.squares.every(i => round.letters[i] === round.cells[i].letter);
}

// A check gives feedback on whole entries without finishing the attempt.
// Editing any square invalidates the check, including both words at a crossing.
export function checkWords(round) {
  round.checked = round.words.map(word => {
    if (!filled(round, word)) return '';
    return correct(round, word) ? 'Correct' : 'Incorrect';
  });
}

// Preserve every square's position, including gaps before and between answers.
export function crosswordAnswers(round, finishEarly = false) {
  const letters = round.letters.map(letter => letter || '.').join('');
  return finishEarly ? { id: round.id, letters, finishEarly: true } : { id: round.id, letters };
}

// Only an explicit early submission can include blanks. The Worker derives the mark.
export function gradeCrossword(answers) {
  const early = answers?.finishEarly === true;
  if (!answers || Object.keys(answers).length !== (early ? 3 : 2)) return null;
  const round = puzzle(answers.id);
  const { letters } = answers;
  if (!round || typeof letters !== 'string' || letters.length !== round.cells.length ||
      /[^A-Z.]/.test(letters) || letters.includes('.') !== early) return null;
  round.letters = letters;
  return { score: round.words.filter(w => correct(round, w)).length, total: round.words.length };
}
