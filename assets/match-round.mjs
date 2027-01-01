import { pairs } from './match-bank.mjs';

export const MATCH_TOPIC = '1.1';
export const SIZE = 6;
export const LIVES = 5;
const faces = new Map();
for (const [id, word, text] of pairs) {
  const clue = id + '-description';
  faces.set(id, { id, text: word, partner: clue });
  faces.set(clue, { id, text, partner: id });
}

function shuffle(values, random) {
  const cards = [...values];
  for (let i = cards.length - 1; i > 0; --i) {
    const j = Math.floor(random() * (i + 1));
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return cards;
}

function start(board) {
  return { board, first: null, seen: new Set(), matched: new Set(), lives: LIVES, turns: [] };
}

export function deal(previous, random = Math.random) {
  const picked = shuffle(pairs, random).slice(0, SIZE);
  const board = shuffle(picked.flatMap(([id]) => [id, faces.get(id).partner]), random);
  // Even a repeated random stream must give a different layout on replay.
  if (previous?.every((key, i) => board[i] === key)) board.push(board.shift());
  return start(board);
}

export function face(round, pos) {
  return faces.get(round.board[pos]);
}

export function finished(round) {
  return round.lives === 0 || round.matched.size === SIZE;
}

export function selectable(round, pos) {
  return Number.isInteger(pos) && pos >= 0 && pos < 2 * SIZE && !finished(round) &&
    round.first !== pos && !round.matched.has(face(round, pos).id);
}

export function flip(round, pos) {
  if (!selectable(round, pos)) return null;
  if (round.first === null) {
    round.first = pos;
    return 'first';
  }
  const first = round.first;
  round.first = null;
  const key = round.board[first], second = round.board[pos];
  const { id, partner } = faces.get(key);
  const match = partner === second;
  // Only earlier turns count. The learner may start with either card.
  const known = round.seen.has(key) && round.seen.has(partner);
  if (match) round.matched.add(id);
  else if (known) round.lives--;
  // Repeating a free guess with no discoveries changes nothing to replay.
  if (match || known || !round.seen.has(key) || !round.seen.has(second)) round.turns.push([first, pos]);
  round.seen.add(key);
  round.seen.add(second);
  return match ? 'match' : known ? 'miss' : 'discover';
}

// Replay only a complete deal of six distinct pairs. At most twelve turns
// discover a card, six score a pair and five cost a life.
export function gradeMatch(answers) {
  if (!answers || Object.keys(answers).length !== 2) return null;
  const { board, turns } = answers;
  if (!Array.isArray(board) || board.length !== 2 * SIZE ||
      !Array.isArray(turns) || turns.length > 3 * SIZE + LIVES) return null;
  const keys = new Set(board);
  if (keys.size !== board.length || board.some(key => !keys.has(faces.get(key)?.partner))) return null;
  const round = start(board);
  for (const turn of turns) {
    if (!Array.isArray(turn) || turn.length !== 2 || !flip(round, turn[0]) || !flip(round, turn[1])) return null;
  }
  return finished(round) ? { score: round.matched.size, total: SIZE } : null;
}
