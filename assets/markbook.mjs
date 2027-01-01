import { pageAccount } from './account-menu.mjs?v=5';
import { onSessionChange } from './account-session.mjs?v=1';
import { api } from './account-api.mjs?v=3';
import { activities, makeRow, average, result, percent, band, COUNT, AVG } from './markbook-results.mjs?v=3';

const kindNames = ['Quiz', 'Test', 'Crossword', 'Mix and Match', 'Shoot the answer'];
const icons = [
  '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><circle cx="6" cy="7" r="3"/><circle cx="6" cy="16" r="3"/><circle cx="6" cy="25" r="3"/><path d="M14 7h14M14 16h5M14 25h14m-6-10 2 2 5-6"/></svg>',
  '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M11 5H6v24h20V5h-5M11 3h10v5H11zM11 14h10M11 19h10M11 24h6"/></svg>',
  '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M4 4h24v24H4zM4 12h24M4 20h24M12 4v24M20 4v24"/><path d="M4 4h8v8H4zM20 12h8v8h-8zM12 20h8v8h-8z" fill="currentColor"/></svg>',
  '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M4 9h14v20H4zM14 3h14v20h-6"/><path d="M8 16h6m-3-3v6M19 9h5m-5 4h5m-5 4h5"/></svg>',
  '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><circle cx="16" cy="16" r="12"/><circle cx="16" cy="16" r="6"/><path d="M16 1v6m0 18v6M1 16h6m18 0h6"/><circle cx="16" cy="16" r="1" fill="currentColor"/></svg>'
];
const tones = ['#b1f22c', '#00d6c0', '#3500ed', '#ff9021', '#d90058'];
const $ = (id) => document.getElementById(id);

const routes = window.CSRRoutes;
const menu = pageAccount(document.querySelector('.home-account'));
const group = $('group'),
  filter = $('activity'),
  jump = $('jump'),
  grid = $('sheet'),
  pane = $('window'),
  nav = $('units');
const slidesIcon =
  '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M3 4h26v18H3zM16 22v6M9 29l7-3 7 3"/><path d="m13 9 8 4-8 4z" fill="currentColor" stroke="none"/></svg>';

const labels = [
  'Programming',
  'Hardware',
  'Software',
  'Data representation',
  'Networks',
  'Cyber security',
  'Algorithms',
  'Societal implications'
];
const SLIDES = 5;
const order = [SLIDES, 0, 1, 2, 3, 4, 6, COUNT, AVG];
kindNames.push('Slides', 'Wordsearch', 'Activities scored', 'Topic average');
tones.push('#ffe929', '#75dcff', '#e0e4f4', '#373265');
icons.push(
  slidesIcon,
  '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><rect x="3" y="3" width="24" height="24" rx="1"/><path d="M8 8h2m4 0h2m4 0h2M8 14h2m-2 6h2"/><circle cx="19" cy="19" r="6"/><path d="m23.5 23.5 6 6"/></svg>',
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6l2 2 4-4M3 16l2 2 4-4M13 6h8M13 16h8"/></svg>',
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20V14M11 20V9M18 20V4" stroke-width="3"/></svg>'
);
const down = '<svg aria-hidden="true"><use href="#down"/></svg>';
const colName = (n) => {
  let s = '';
  while (n) {
    s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
};
const escapeText = (str) =>
  str.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const detail = () => filter.value === 'topic';
const overview = () => filter.value === 'overview';
const metric = () => (overview() ? AVG : Number(filter.value));

const letters = (k) => colName(k + 2);
let current = 0,
  target = 0,
  kind = AVG,
  pupil = 0,
  columns = [],
  left = 0,
  cellWidth = 0,
  selected = null,
  selectionRow = null,
  selectionHead = null;

let course = [],
  rows = [],
  names = [],
  requestNumber = 0;
const attempt = (topic, student) => rows[student].topics[topic];
const bandFor = (ratio) => (ratio == null ? '' : ' data-band="' + band(ratio) + '"');

function showMessage(text, next = '') {
  rows = names = [];
  selected = selectionRow = selectionHead = null;
  document.body.classList.remove('transposed');
  document.body.classList.add('pending');
  grid.hidden = true;
  for (const key of [
    'phoneTitle',
    'widths',
    'headers',
    'marks',
    'means',
    'address',
    'name',
    'topic',
    'kind',
    'raw',
    'info',
    'students'
  ]) {
    $(key).replaceChildren();
  }
  jump.disabled = filter.disabled = true;
  $('message').textContent = text;
  $('action').hidden = !next;
  $('action').textContent = next;
  $('action').href = next === 'Try again' ? location.href : next === 'Back to dashboard' ? 'dashboard.html' : 'login.html';
  $('state').hidden = false;
}

function unavailable(error) {
  if (error.message === 'signed_out' || error.message === 'forbidden') {
    group.replaceChildren();
    document.body.classList.add('private');
    showMessage(
      error.message === 'signed_out'
        ? 'Sign in as a teacher to see your markbook.'
        : 'Only teachers can view a markbook.',
      'Go to sign in'
    );
  } else {
    showMessage('The markbook couldn’t load. Please try again.', 'Try again');
  }
}

function saveView(replace = false) {
  const url = new URL('markbook.html', location.href);
  url.searchParams.set('unit', current + 1);
  if (detail()) url.searchParams.set('topic', target + 1);
  else if (!overview()) url.searchParams.set('activity', activities[metric()]);
  if (group.value) url.hash = 'class/' + group.value;
  routes.write(url, replace);
}

function restoreView(url) {
  const selected = routes.resultView(url, course);
  const i = activities.indexOf(selected.activity);
  const item = [...group.options].find(option => option.value === selected.group);
  group.selectedIndex = item?.index ?? 0;
  current = selected.index;
  pupil = 0;
  target = Math.max(0, selected.topic);
  filter.value = selected.topic >= 0 ? 'topic' : i >= 0 ? String(i) : 'overview';
  kind = detail() ? AVG : metric();
  saveView(true);
  loadUnit();
}

async function loadUnit() {
  const id = ++requestNumber;
  // Remove the previous roster before displaying a new class or unit.
  showMessage('Loading results…');
  pane.scrollTop = pane.scrollLeft = 0;
  for (const b of nav.children) {
    if (Number(b.dataset.unit) === current) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  }
  try {
    const data = await api('/classes/markbook', { classId: group.value, unit: current + 1 });
    if (id !== requestNumber) return;
    if (!data.students.length) {
      showMessage('There are no students in this class yet.', 'Back to dashboard');
      return;
    }
    rows = data.students.map((student) => makeRow(student, course[current].titles));
    names = rows.map((row) => row.name);
    document.body.classList.remove('pending');
    $('state').hidden = true;
    grid.hidden = jump.disabled = filter.disabled = false;
    build();
  } catch (error) {
    if (id === requestNumber) unavailable(error);
  }
}

async function start() {
  const id = ++requestNumber;
  try {
    const { account } = await api('/session');
    if (id !== requestNumber) return;
    menu.update(account);
    if (!account?.teacher) throw new Error(account ? 'forbidden' : 'signed_out');
    if (!account.owned.length) {
      showMessage('Create a class on your dashboard to start using the markbook.', 'Back to dashboard');
      return;
    }
    const units = await routes.loadCourse();
    if (id !== requestNumber) return;
    course = units.map((unit) => ({ name: unit.title, titles: unit.topics.map((topic) => topic.title) }));
    for (const item of account.owned) group.add(new Option(item.name, item.id));
    group.selectedIndex = 0;
    document.body.classList.remove('private');
    init();
  } catch (error) {
    if (id === requestNumber) unavailable(error);
  }
}

// A page restored from browser history must check the session again.
function clearMarkbook() {
  requestNumber++;
  group.replaceChildren();
  document.body.classList.add('private');
  showMessage('Loading markbook…');
}
window.addEventListener('pagehide', clearMarkbook);
onSessionChange(() => {
  clearMarkbook();
  location.reload();
});
window.addEventListener('pageshow', (event) => {
  if (event.persisted) location.reload();
});

function topicView(t, focus) {
  const keep = !detail() ? metric() : kind;
  target = t;
  kind = keep;
  filter.value = 'topic';
  saveView();
  build();
  if (focus === 'cell' || !focus) choose(pupil, order.indexOf(kind), true);
  else if (focus === 'previous' || focus === 'next') {
    const control = $(focus);
    (control.disabled ? $(focus === 'previous' ? 'next' : 'previous') : control).focus({
      preventScroll: true
    });
  }
}
function overviewView() {
  filter.value = 'overview';
  kind = AVG;
  saveView();
  build();
  const heading = $('headers').querySelector('[data-topic="' + target + '"]');
  if (heading) heading.focus({ preventScroll: true });
}

let transposed = false;
function phoneWidth() {
  return detail() && innerWidth < 850;
}
function valueCell(a, c, name) {
  const info = result(a, c.k);
  return (
    '<td tabindex="-1" class="' +
    classFor(c.k) +
    (info.blank ? ' empty' : '') +
    '"' +
    bandFor(info.ratio) +
    ' aria-label="' +
    escapeText(name) +
    ', ' +
    escapeText(c.title) +
    ', ' +
    kindNames[c.k] +
    ', ' +
    info.aria +
    '">' +
    info.txt +
    '</td>'
  );
}
function phoneBuild(u, roster) {
  $('phoneTitle').innerHTML = lessonNav(u);
  $('widths').innerHTML = '<col>' + roster.map(() => '<col>').join('') + '<col>';
  $('headers').innerHTML =
    '<tr class="letters"><th>A</th>' +
    roster.map((_, i) => '<th>' + letters(i) + '</th>').join('') +
    '<th>' +
    letters(roster.length) +
    '</th></tr>' +
    '<tr class="topics"><th class="overview">' +
    collapse +
    '</th>' +
    roster.map((name) => '<th scope="col" class="who">' + escapeText(name) + '</th>').join('') +
    '<th scope="col" class="who">Class average</th></tr>';
  const records = roster.map((_, i) => attempt(target, i));
  $('marks').innerHTML = columns
    .map((c) => {
      const ratio = average(records.map((a) => result(a, c.k).ratio));
      const mean = ratio === null ? (c.k === COUNT ? '' : '—') : percent(ratio);
      return (
        '<tr><th scope="row" class="label" data-act="' +
        c.k +
        '"><div>' +
        icons[c.k] +
        '<span>' +
        kindNames[c.k] +
        '</span></div></th>' +
        records.map((a, i) => valueCell(a, c, roster[i])).join('') +
        '<td class="group-average"' +
        bandFor(ratio) +
        '>' +
        mean +
        '</td></tr>'
      );
    })
    .join('');
  $('means').innerHTML = '';
  size();
  choose(pupil, order.indexOf(kind), false);
  centre();
}
function phoneSize(w) {
  left = w <= 355 ? 116 : w <= 450 ? 126 : 155;
  const room = w - left;
  const visible = Math.max(1, Math.min(names.length + 1, Math.floor(room / (w < 400 ? 79 : 92))));
  cellWidth = room / visible;
  grid.style.width = Math.round(left + cellWidth * (names.length + 1)) + 'px';
  const specs = $('widths').children;
  specs[0].style.width = left + 'px';
  for (let j = 1; j < specs.length; j++)
    specs[j].style.width = Math.round(j * cellWidth) - Math.round((j - 1) * cellWidth) + 'px';
  grid.style.setProperty('--title', innerHeight <= 650 ? '36px' : '47px');
  grid.style.setProperty(
    '--row',
    Math.max(
      innerHeight <= 650 ? 28 : 40,
      Math.min(82, Math.floor((pane.clientHeight - $('headers').offsetHeight - 1) / order.length))
    ) + 'px'
  );
}
function phoneChoose(i, j, focus) {
  if (selected) {
    selected.tabIndex = -1;
    selected.removeAttribute('aria-selected');
    selectionRow.cells[0].classList.remove('current');
    selectionHead.classList.remove('active-col');
    $('headers').rows[1].cells[pupil + 1].classList.remove('active-row');
  }
  const c = columns[j];
  target = c.t;
  kind = c.k;
  pupil = i;
  selectionRow = $('marks').rows[j];
  selected = selectionRow.cells[i + 1];
  selectionHead = $('headers').rows[0].cells[i + 1];
  selected.setAttribute('aria-selected', 'true');
  selected.tabIndex = 0;
  selectionRow.cells[0].classList.add('current');
  selectionHead.classList.add('active-col');
  $('headers').rows[1].cells[pupil + 1].classList.add('active-row');
  const info = result(attempt(target, i), kind);
  $('address').textContent = letters(pupil) + (j + 2);
  $('name').textContent = names[pupil];
  $('topic').textContent = c.title;
  $('kind').textContent = kindNames[kind];
  $('raw').textContent = info.raw;
  if (focus) {
    selected.focus({ preventScroll: true });
    reveal();
  }
}

function init() {
  filter.add(new Option('All activities', 'topic'));
  const comparisons = document.createElement('optgroup');
  comparisons.label = 'Compare across topics';
  for (const i of order.slice(0, COUNT)) comparisons.append(new Option(kindNames[i], i));
  filter.append(comparisons);
  filter.value = 'overview';
  nav.innerHTML = course
    .map(
      (u, i) =>
        '<button type="button" title="' +
        escapeText(u.name) +
        '" aria-label="' +
        escapeText(u.name) +
        '" data-unit="' +
        i +
        '">' +
        (i + 1) +
        ' ' +
        labels[i] +
        '</button>'
    )
    .join('');
  group.addEventListener('change', () => {
    pupil = 0;
    saveView();
    loadUnit();
  });
  filter.addEventListener('change', () => {
    if (!detail()) kind = metric();
    saveView();
    build();
  });
  jump.addEventListener('change', () => {
    if (jump.value !== '') topicView(Number(jump.value));
  });
  $('paint').addEventListener('change', () => grid.classList.toggle('colour', $('paint').checked));
  nav.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const id = Number(b.dataset.unit);
    if (id === current) return;
    if (detail()) filter.value = 'overview';
    current = id;
    target = 0;
    kind = metric();
    saveView();
    loadUnit();
    b.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  });
  document.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b) {
      if (b.hasAttribute('data-topic')) topicView(Number(b.dataset.topic), 'cell');
      else if (b.id === 'allTopics') overviewView();
      else if (b.id === 'previous' || b.id === 'next')
        topicView(target + (b.id === 'previous' ? -1 : 1), b.id);
      return;
    }
    const cell = e.target.closest('tbody td');
    if (!cell || cell.classList.contains('group-average')) return;
    if (transposed) choose(cell.cellIndex - 1, cell.parentNode.sectionRowIndex, true);
    else choose(cell.parentNode.sectionRowIndex, cell.cellIndex - 2, true);
  });
  grid.addEventListener('keydown', move);
  window.addEventListener('resize', () => {
    if (!rows.length) return;
    if (transposed !== phoneWidth()) build();
    else {
      size();
      centre();
    }
  });
  grid.classList.toggle('colour', $('paint').checked);
  routes.listen(restoreView);
  restoreView(routes.read());
}
const shortTopics = [
  'Variables',
  'Input & output',
  'Operators',
  'Selection',
  'Nested if',
  'Loops',
  '1D arrays',
  'Routines',
  'Nested loops',
  '2D arrays',
  'Files',
  'Records',
  'SQL',
  'Defensive design',
  'Testing',
  'Translators',
  'IDEs'
];
const collapse =
  '<button type="button" id="allTopics" aria-label="Collapse to topic averages" aria-expanded="true" title="Show one percentage per topic in this unit"><svg aria-hidden="true" viewBox="0 0 20 20"><rect x="1.5" y="1.5" width="17" height="17" rx="1"/><path d="M6 10h8"/></svg><span>Collapse to topic averages</span></button>';
function lessonNav(u) {
  const title = escapeText(u.titles[target]);
  return (
    '<div class="lesson-nav">' +
    '<button type="button" id="previous" aria-label="Previous topic" title="Previous topic" ' +
    (target === 0 ? 'disabled' : '') +
    '>' +
    down +
    '</button>' +
    '<span>' +
    title +
    '</span>' +
    '<button type="button" id="next" aria-label="Next topic" title="Next topic" ' +
    (target === u.titles.length - 1 ? 'disabled' : '') +
    '>' +
    down +
    '</button></div>'
  );
}
function heading(u) {
  const mainTitle =
    '<th class="number">1</th><th class="student" title="' +
    escapeText(u.name) +
    '">Unit ' +
    (current + 1) +
    (detail() ? '' : '<span class="minor">' + (overview() ? 'Topic averages' : kindNames[kind]) + '</span>') +
    '</th>';
  if (!detail())
    return (
      mainTitle +
      u.titles
        .map((str, t) => {
          const clean = escapeText(str),
            split = clean.indexOf(' ');
          const brief =
            overview() && current === 0
              ? '<span class="brief-title">' + escapeText(shortTopics[t]) + '</span>'
              : '';
          return (
            '<th scope="col" class="topic ' +
            ([2, 4, AVG].includes(kind) ? 'light' : '') +
            '"><button type="button" aria-expanded="false" aria-label="Show all activities for ' +
            clean +
            '" title="' +
            clean +
            '" data-topic="' +
            t +
            '"><b>' +
            clean.slice(0, split) +
            '</b><span class="long-title">' +
            clean.slice(split + 1) +
            '</span>' +
            brief +
            '</button></th>'
          );
        })
        .join('')
    );
  return (
    mainTitle +
    '<th scope="colgroup" class="lesson" colspan="' + COUNT + '">' +
    lessonNav(u) +
    '</th><th class="overview" colspan="2">' +
    collapse +
    '</th>'
  );
}
function classFor(k) {
  return k === COUNT ? 'marks-total' : k === AVG ? 'mean' : '';
}
function build() {
  const u = course[current],
    roster = names;
  pupil = Math.min(pupil, roster.length - 1);
  selected = selectionRow = selectionHead = null;

  jump.options.length = 1;
  u.titles.forEach((title, t) => jump.add(new Option(title, t)));
  jump.value = '';
  columns = detail()
    ? order.map((k) => ({ title: u.titles[target], t: target, k }))
    : u.titles.map((title, t) => ({ title, t, k: metric() }));
  grid.classList.toggle('unit-summary', overview());
  grid.classList.toggle('single', !detail());
  grid.classList.toggle('topic-mode', detail());
  grid.style.setProperty('--accent', overview() ? '#3500ed' : tones[kind]);
  grid.setAttribute(
    'aria-label',
    detail()
      ? u.titles[target] + ' activity results'
      : u.name + ' ' + (overview() ? 'topic averages' : kindNames[kind])
  );
  transposed = phoneWidth();
  document.body.classList.toggle('transposed', transposed);
  $('phoneTitle').innerHTML = '';
  $('students').textContent = roster.length + (roster.length === 1 ? ' student' : ' students');
  $('info').textContent = detail()
    ? 'Each completed activity counts equally towards the topic average.'
    : 'Select a topic heading to see all activity scores.';
  if (transposed) return phoneBuild(u, roster);
  $('widths').innerHTML = '<col><col>' + columns.map(() => '<col>').join('');
  $('headers').innerHTML =
    '<tr class="letters"><th class="number corner"></th><th class="student">A</th>' +
    columns.map((c, i) => '<th>' + letters(i) + '</th>').join('') +
    '</tr>' +
    '<tr class="topics">' +
    heading(u) +
    '</tr>' +
    (detail()
      ? '<tr class="activity-row"><th class="number">2</th><th class="student" scope="col">Student</th>' +
        columns
          .map(
            (c) =>
              '<th scope="col" class="label" title="' +
              kindNames[c.k] +
              '" aria-label="' +
              kindNames[c.k] +
              '" data-act="' +
              c.k +
              '">' +
              icons[c.k] +
              '<span>' +
              kindNames[c.k] +
              '</span></th>'
          )
          .join('') +
        '</tr>'
      : '');
  const totals = columns.map(() => []);
  $('marks').innerHTML = roster
    .map((name, i) => {
      const lesson = detail() ? attempt(target, i) : null;
      return (
        '<tr><th class="number">' +
        (i + (detail() ? 3 : 2)) +
        '</th><th scope="row" class="student">' +
        escapeText(name) +
        '</th>' +
        columns
          .map((c, j) => {
            const info = result(lesson || attempt(c.t, i), c.k);
            if (info.ratio !== undefined) totals[j].push(info.ratio);
            return valueCell(lesson || attempt(c.t, i), c, name);
          })
          .join('') +
        '</tr>'
      );
    })
    .join('');
  $('means').innerHTML =
    '<tr><th class="number">Σ</th><th class="student" scope="row">Class average</th>' +
    totals
      .map((ratios, i) => {
        const count = ratios.length;
        const k = columns[i].k;
        if (k === COUNT) return '<td class="' + classFor(k) + '" aria-label="Not scored"></td>';
        const ratio = average(ratios);
        const raw = ratio === null ? '—' : percent(ratio);
        return (
          '<td class="' +
          classFor(k) +
          '"' +
          bandFor(ratio) +
          ' title="' +
          count +
          ' of ' +
          roster.length +
          ' students">' +
          raw +
          '</td>'
        );
      })
      .join('') +
    '</tr>';
  size();
  choose(
    pupil,
    columns.findIndex((c) => c.t === target && c.k === kind),
    false
  );
  centre();
}
function size(measured) {
  const w = measured || pane.clientWidth,
    mini = innerWidth <= 650;
  if (transposed) {
    phoneSize(w);
    if (!measured && pane.clientWidth !== w) size(pane.clientWidth);
    return;
  }
  const num = mini ? 27 : 39,
    nameWidth = mini ? 119 : Math.min(overview() ? 177 : 235, Math.max(149, Math.round(w * 0.166)));
  left = nameWidth + num;
  grid.style.setProperty('--num', num + 'px');
  grid.style.setProperty('--left', left + 'px');
  const available = w - left;
  let widths;
  if (detail()) {
    const minima = [70, 54, 54, 85, 76, 79, 94, 80, 75];
    const base = minima.reduce((a, b) => a + b, 0);
    const extra = Math.max(0, available - base);
    widths = minima.map(v => v + extra * v / base);
  } else if (overview()) {
    const visible = Math.min(columns.length, Math.max(1, Math.floor(available / (mini ? 56 : 48))));
    cellWidth = available / visible;
    widths = columns.map(() => cellWidth);
  } else {
    const visible = Math.min(columns.length, Math.max(1, Math.floor(available / 155)));
    cellWidth = Math.max(144, available / visible);
    widths = columns.map(() => cellWidth);
  }
  const narrow = overview() && cellWidth < 118;
  const numbers = narrow && (current !== 0 || cellWidth < 65);
  grid.classList.toggle('narrow', narrow);
  grid.classList.toggle('numbers', numbers);
  const specs = $('widths').children;
  const out = [num, nameWidth, ...widths];
  let offset = 0;
  out.forEach((v, i) => {
    const start = Math.round(offset);
    offset += v;
    specs[i].style.width = Math.round(offset) - start + 'px';
  });
  grid.style.width = Math.round(offset) + 'px';
  const short = innerHeight <= 480;
  grid.style.setProperty(
    '--title',
    (numbers
      ? 48
      : narrow
        ? 64
        : !detail()
          ? short
            ? 74
            : 88
          : mini
            ? 64
            : short
              ? 34
              : innerHeight <= 800
                ? 41
                : 49) + 'px'
  );
  grid.style.setProperty(
    '--sub',
    (short ? 36 : mini ? 54 : innerWidth < 1200 ? 58 : innerHeight <= 800 ? 46 : 57) + 'px'
  );
  const head = $('headers').offsetHeight;
  const row = Math.max(
    short ? 26 : mini ? 32 : 26,
    Math.min(44, Math.floor((pane.clientHeight - head - 7) / (rows.length + 1)))
  );
  grid.style.setProperty('--row', row + 'px');
  if (!measured && pane.clientWidth !== w) size(pane.clientWidth);
}
function centre() {
  if (transposed) {
    pane.scrollLeft = Math.round(
      Math.max(0, pupil - Math.floor((pane.clientWidth - left) / cellWidth / 2)) * cellWidth
    );
  } else if (detail()) pane.scrollLeft = 0;
  else {
    const idx = columns.findIndex((c) => c.t === target),
      room = pane.clientWidth - left;
    pane.scrollLeft = Math.max(
      0,
      idx * cellWidth - Math.max(0, Math.floor((room / cellWidth - 1) / 2 + 0.01)) * cellWidth
    );
  }
  reveal();
}
function reveal() {
  if (!selected) return;
  let pos = selected.getBoundingClientRect(),
    viewport = pane.getBoundingClientRect();
  const top = $('headers').getBoundingClientRect().height;
  const bottom = transposed ? 0 : $('means').getBoundingClientRect().height;
  if (pos.left < viewport.left + left - 1) pane.scrollLeft += pos.left - viewport.left - left;
  else if (pos.right > viewport.left + pane.clientWidth + 1)
    pane.scrollLeft += pos.right - viewport.left - pane.clientWidth;
  if (pos.top < viewport.top + top - 1) pane.scrollTop += pos.top - viewport.top - top;
  else if (pos.bottom > viewport.top + pane.clientHeight - bottom + 1)
    pane.scrollTop += pos.bottom - viewport.top - pane.clientHeight + bottom;
}
function choose(i, j, focus) {
  if (i < 0 || j < 0 || j >= columns.length || i >= names.length) return;
  if (transposed) return phoneChoose(i, j, focus);
  if (selected) {
    selected.tabIndex = -1;
    selected.removeAttribute('aria-selected');
    selectionRow.cells[0].classList.remove('active-row');
    selectionRow.cells[1].classList.remove('active-row');
    selectionHead.classList.remove('active-col');
  }
  const c = columns[j];
  target = c.t;
  kind = c.k;
  pupil = i;
  selectionRow = $('marks').rows[i];
  selected = selectionRow.cells[j + 2];
  selectionHead = $('headers').rows[0].cells[j + 2];
  selected.setAttribute('aria-selected', 'true');
  selected.tabIndex = 0;
  for (let p of [0, 1]) selectionRow.cells[p].classList.add('active-row');
  selectionHead.classList.add('active-col');
  if (overview()) {
    const prior = $('headers').querySelector('.active-topic');
    if (prior) prior.classList.remove('active-topic');
    $('headers')
      .querySelector('[data-topic="' + target + '"]')
      .classList.add('active-topic');
  }
  const info = result(attempt(target, i), kind);
  $('address').textContent = letters(j) + (pupil + (detail() ? 3 : 2));
  $('name').textContent = names[pupil];
  $('topic').textContent = c.title;
  $('kind').textContent = kindNames[kind];
  $('raw').textContent = info.raw;
  if (focus) {
    selected.focus({ preventScroll: true });
    reveal();
  }
}
function move(e) {
  if (!e.target.closest('tbody td')) return;
  if (transposed) {
    let i = pupil,
      j = order.indexOf(kind);
    switch (e.key) {
      case 'ArrowLeft':
        i--;
        break;
      case 'ArrowRight':
        i++;
        break;
      case 'ArrowDown':
        j++;
        break;
      case 'ArrowUp':
        j--;
        break;
      case 'Home':
        i = 0;
        if (e.ctrlKey) j = 0;
        break;
      case 'End':
        i = names.length - 1;
        if (e.ctrlKey) j = order.length - 1;
        break;
      default:
        return;
    }
    e.preventDefault();
    choose(i, j, true);
    return;
  }
  let i = pupil,
    j = selected.cellIndex - 2;
  switch (e.key) {
    case 'Enter':
      if (!detail()) {
        e.preventDefault();
        topicView(target, 'cell');
      }
      return;
    case 'ArrowLeft':
      j--;
      break;
    case 'ArrowRight':
      j++;
      break;
    case 'ArrowDown':
      i++;
      break;
    case 'ArrowUp':
      i--;
      break;
    case 'Home':
      j = 0;
      if (e.ctrlKey) i = 0;
      break;
    case 'End':
      j = columns.length - 1;
      if (e.ctrlKey) i = names.length - 1;
      break;
    default:
      return;
  }
  e.preventDefault();
  choose(i, j, true);
}
start();
