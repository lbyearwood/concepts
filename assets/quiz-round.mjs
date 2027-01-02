// The lesson provides question prompts only. The Worker holds the mark scheme.
export function newQuiz(groups, previous = [], random = Math.random) {
  const questions = groups.map(group => group[Math.floor(random() * group.length)]);
  if (questions.every((q,i) => previous[i]?.id === q.id)) {
    const i = groups.findIndex(g => g.length > 1);
    if (i >= 0) questions[i] = groups[i].find(q => q.id !== previous[i].id);
  }
  return questions.map(q => {
    if (!q.shuffle) return q;
    const options = q.options.slice();
    for (let i = options.length-1; i > 0; i--) {
      const j = Math.floor(random() * (i+1));
      [options[i],options[j]] = [options[j],options[i]];
    }
    return {...q,options};
  });
}

const text = s => typeof s === 'string' && s.length <= 32 && !!s.trim();
const numeric = s => text(s) && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(s.trim());

// Completion rules are independent of correctness. A zero is a valid answer.
export function complete(q, value) {
  switch (q.kind) {
    case 'single':
    case 'boolean':
    case 'debug':
      return q.options.includes(value);
    case 'multi':
      return Array.isArray(value) && value.length === q.count && new Set(value).size === q.count &&
        value.every(v => q.options.includes(v));
    case 'match':
    case 'trace':
      return Array.isArray(value) && value.length === q.labels.length &&
        value.every(v => q.kind === 'match' ? q.options.includes(v) : numeric(v));
    case 'scale':
      return Number.isInteger(value) && value >= q.min && value <= q.max;
    case 'number': return numeric(value);
    case 'blank':
    case 'output': return text(value);
    default: return false;
  }
}

export function describe(q, value) {
  if (q.labels) return q.labels.map((label,i) => label + ' → ' + value[i]).join('   ·   ');
  return Array.isArray(value) ? value.join(', ') : String(value).trim();
}
