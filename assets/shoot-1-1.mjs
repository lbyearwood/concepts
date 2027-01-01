import { sets } from './shoot-bank.mjs';
export { sets };
// One independent question bank for 1.1. Each set has a common pool of plausible targets.
export const TOPIC = '1.1';
export const SPARES = 2;
export const PASSES = 3;
const perSet = 2;
export const LENGTH = sets.length * perSet;
const index = new Map(sets.flatMap((pool, group) => pool.map(item => [item.id, { item, group }])));

function shuffled(values, random) {
  const order = values.slice();
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

export function drawRound(random = Math.random) {
  const picked = sets.flatMap(pool => shuffled(pool, random).slice(0, perSet));
  return shuffled(picked, random).map(item => ({ ...item, options: shuffled(item.options, random) }));
}

// A null shot missed the flock. An empty list means the last pass got away.
// Validate and grade the entire round again in the Worker using the canonical bank.
export function gradeRound(answers) {
  if (!Array.isArray(answers) || answers.length !== LENGTH) return null;
  const seen = new Set(), counts = sets.map(() => 0);
  let score = 0, spare = SPARES;
  for (const row of answers) {
    const entry = index.get(row?.id);
    if (!entry || seen.has(row.id) || !Array.isArray(row.shots) || row.shots.length > 1 + spare) return null;
    if (++counts[entry.group] > perSet) return null;
    seen.add(row.id);
    spare -= Math.max(0, row.shots.length - 1);
    const hit = new Set();
    for (const choice of row.shots) {
      if (hit.has(entry.item.answer)) return null;
      if (choice === null) continue;
      if (!entry.item.options.includes(choice) || hit.has(choice)) return null;
      hit.add(choice);
      if (choice === entry.item.answer) score++;
    }
  }
  return { score, total: LENGTH };
}
