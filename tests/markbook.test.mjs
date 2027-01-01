import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  makeRow,
  topicScores,
  result,
  average,
  band,
  percent,
  COUNT,
  AVG,
  activities
} from '../assets/markbook-results.mjs';

const read = (file) => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const row = (results) => makeRow({ firstName: 'A', surname: 'B', results }, ['1.1 Example']).topics[0];

test('all course topics have independent columns and each supports all seven activities', () => {
  const { units } = JSON.parse(read('data/gcse-course.json'));
  assert.equal(units.length, 8);
  const titles = units.flatMap((u) => u.topics.map((t) => t.title));
  const codes = titles.map((title) => title.split(' ')[0]);
  assert.equal(new Set(codes).size, 60);
  assert.equal(COUNT, 7);
  const results = codes.flatMap((topic, i) =>
    activities.map((activity, j) => ({ topic, activity, score: i + j, total: 100 }))
  );
  const { topics } = makeRow({ firstName: 'A', surname: 'B', results }, titles);
  for (const [i, a] of topics.entries()) {
    assert.equal(result(a, COUNT).txt, '7/7');
    for (const [j] of activities.entries()) assert.equal(result(a, j).txt, i + j + '%');
  }
});

test('a real zero counts, an unattempted activity does not and maximum marks do not weight the mean', () => {
  const none = row([]);
  assert.equal(result(none, AVG).txt, '—');
  assert.equal(result(none, 0).blank, true);
  assert.equal(result(none, COUNT).txt, '0/7');
  const part = row([
    { topic: '1.1', activity: 'quiz', score: 0, total: 20 },
    { topic: '1.1', activity: 'slides', score: 1, total: 3 }
  ]);
  assert.equal(result(part, COUNT).txt, '2/7');
  assert.equal(result(part, 0).txt, '0%');
  assert.equal(result(part, 5).raw, '1/3 · 33%');
  assert.equal(result(part, AVG).txt, '17%');
  const full = row([{ topic: '1.1', activity: 'test', score: 10, total: 10 }]);
  assert.equal(percent(average([part.average, full.average, none.average])), '58%');
  assert.equal(average([null, undefined]), null);
});

test('class and student colour bands follow the displayed rounded percentage', () => {
  for (const [n, colour] of [
    [0, 'red'],
    [50, 'red'],
    [50.49, 'red'],
    [50.5, 'amber'],
    [51, 'amber'],
    [79, 'amber'],
    [79.49, 'amber'],
    [79.5, 'green'],
    [80, 'green'],
    [100, 'green']
  ]) {
    assert.equal(band(n / 100), colour);
    assert.equal(band(average([n / 100, undefined, n / 100])), colour);
  }
  assert.equal(band(null), '');
  assert.equal(band(result(row([]), COUNT).ratio), '');
});

test('the teacher dashboard links to the published markbook with no bundled demo data', () => {
  assert.match(read('login.html'), /class="markbook-link" href="markbook.html"/);
  assert.match(read('.github/workflows/sync-lesson-slides.yml'), /cp -R .*markbook\.html/);
  const js = read('assets/markbook.mjs');
  assert.match(js, /api\('\/classes\/markbook'/);
  assert.doesNotMatch(js + read('markbook.html'), /Sample data|const examples=|@school\.test/);
  assert.match(read('markbook.html'), /value="overview" selected/);
});

test('the personal results page and markbook share topic scores without packaging sample data', () => {
  const titles = ['1.1 First', '1.10 Tenth', '1.16 Sixteenth'];
  const results = [
    { topic: '1.1', activity: 'quiz', score: 0, total: 10 },
    { topic: '1.16', activity: 'slides', score: 1, total: 2 },
    { topic: '1.16', activity: 'test', score: 8, total: 10 }
  ];
  const personal = topicScores(results, titles);
  assert.deepEqual(personal, makeRow({ firstName: 'A', surname: 'B', results }, titles).topics);
  assert.deepEqual(
    personal.map((topic) => result(topic, AVG).txt),
    ['0%', '—', '65%']
  );
  assert.deepEqual(
    personal.map((topic) => result(topic, COUNT).txt),
    ['1/7', '0/7', '2/7']
  );
  const html = read('results.html');
  const js = read('assets/results.mjs');
  assert.match(read('login.html'), /id="my-results" href="results.html" hidden/);
  assert.match(read('assets/account-menu.mjs'), /results\.hidden = !user \|\| !!user.teacher/);
  assert.match(read('.github/workflows/sync-lesson-slides.yml'), /cp -R .*results\.html/);
  assert.match(js, /api\('\/students\/results'\)/);
  assert.match(js, /topicScores\(\s*currentMarks/);
  assert.doesNotMatch(
    js + html,
    /classes\/markbook|Sample scores|const sample|@school\.test|localStorage|sessionStorage/
  );
});
