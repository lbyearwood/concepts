// The order here matches the activity icons and colours in the markbook.
export const activities = ['quiz', 'test', 'crossword', 'mix-match', 'shoot', 'slides', 'wordsearch'];
export const COUNT = activities.length;
export const AVG = COUNT + 1;
export const roundedPercent = (ratio) => Math.round(ratio * 100 + 1e-8);
export const percent = (ratio) => roundedPercent(ratio) + '%';

export function band(ratio) {
  if (ratio == null) return '';
  const mark = roundedPercent(ratio);
  return mark <= 50 ? 'red' : mark < 80 ? 'amber' : 'green';
}

export function average(ratios) {
  const values = ratios.filter((n) => n != null);
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
}

// The server returns one latest completion per topic and activity.
// Keep earned points and possible points together for the selected-cell readout.
export function topicScores(results, titles) {
  const byTopic = new Map();
  for (const mark of results) {
    if (!byTopic.has(mark.topic)) byTopic.set(mark.topic, new Map());
    byTopic.get(mark.topic).set(mark.activity, mark);
  }
  return titles.map((title) => {
    const topic = byTopic.get(title.split(' ')[0]);
    const values = activities.map((key) => topic?.get(key) ?? null);
    const completed = values.filter(Boolean);
    return {
      values,
      complete: completed.length,
      average: average(completed.map((mark) => mark.score / mark.total))
    };
  });
}

export function makeRow(student, titles) {
  return { name: student.firstName + ' ' + student.surname, topics: topicScores(student.results, titles) };
}

export function result(attempt, key) {
  const count = attempt.complete + '/' + COUNT;
  if (key === COUNT) {
    const raw = attempt.complete + ' of ' + COUNT;
    return { txt: count, raw, aria: raw };
  }
  const mark = attempt.values[key];
  const ratio = key === AVG ? attempt.average : mark ? mark.score / mark.total : null;
  if (ratio === null) return { txt: '—', raw: 'No attempt', aria: 'No attempt', blank: true };
  const txt = percent(ratio);
  const raw = key === AVG ? txt + ' · ' + count + ' scored' : mark.score + '/' + mark.total + ' · ' + txt;
  return { txt, raw, ratio, aria: raw };
}
