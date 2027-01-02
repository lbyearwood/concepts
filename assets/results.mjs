import { pageAccount } from './account-menu.mjs?v=7';
import { onSessionChange } from './account-session.mjs?v=1';
import { api } from './account-api.mjs?v=3';
import { activities, AVG, COUNT, topicScores, result, band } from './markbook-results.mjs?v=3';

const icons = [
  '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><circle cx="6" cy="7" r="3"/><circle cx="6" cy="16" r="3"/><circle cx="6" cy="25" r="3"/><path d="M14 7h14M14 16h5M14 25h14m-6-10 2 2 5-6"/></svg>',
  '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M11 5H6v24h20V5h-5M11 3h10v5H11zM11 14h10M11 19h10M11 24h6"/></svg>',
  '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M4 4h24v24H4zM4 12h24M4 20h24M12 4v24M20 4v24"/><path d="M4 4h8v8H4zM20 12h8v8h-8zM12 20h8v8h-8z" fill="currentColor"/></svg>',
  '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M4 9h14v20H4zM14 3h14v20h-6"/><path d="M8 16h6m-3-3v6M19 9h5m-5 4h5m-5 4h5"/></svg>',
  '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><circle cx="16" cy="16" r="12"/><circle cx="16" cy="16" r="6"/><path d="M16 1v6m0 18v6M1 16h6m18 0h6"/><circle cx="16" cy="16" r="1" fill="currentColor"/></svg>',
  '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M3 4h26v18H3zM16 22v6M9 29l7-3 7 3"/><path d="m13 9 8 4-8 4z" fill="currentColor" stroke="none"/></svg>',
  '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><rect x="3" y="3" width="24" height="24" rx="1"/><path d="M8 8h2m4 0h2m4 0h2M8 14h2m-2 6h2"/><circle cx="19" cy="19" r="6"/><path d="m23.5 23.5 6 6"/></svg>'
];
const order = [5, 0, 1, 2, 3, 4, 6];
const labels = ['Slides', 'Quiz', 'Test', 'Crossword', 'Mix and Match', 'Shoot the answer', 'Wordsearch'];
const routes = window.CSRRoutes;
const menu = pageAccount(document.querySelector('.home-account'));
const chooser = document.querySelector('#unit');
const sheet = document.querySelector('#topics');
const chevron = '<svg aria-hidden="true" class="chev" viewBox="0 0 24 24"><path d="m5 9 7 7 7-7"/></svg>';
const diagonal = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M5 19 19 5M7 5h12v12"/></svg>';
const text = (str) =>
  str.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
let open = null;

function showUnit() {
  const unit = course[chooser.selectedIndex];
  open = null;
  const scores = topicScores(
    currentMarks,
    unit.topics.map((topic) => topic.title)
  );
  sheet.innerHTML = unit.topics
    .map(({ title, file }, i) => {
      const [code, ...rest] = title.split(' ');
      const data = scores[i],
        avg = result(data, AVG);
      const segments = Array.from(
        { length: COUNT },
        (_, at) => '<i class="' + (at < data.complete ? 'done' : '') + '"></i>'
      ).join('');
      const cards = order
        .map((k, j) => {
          const cell = result(data, k),
            mark = data.values[k];
          return (
            '<li class="activity"><div class="act-title ' +
            activities[k] +
            '">' +
            icons[k] +
            '<span>' +
            labels[j] +
            '</span></div>' +
            '<div class="score' +
            (cell.blank ? ' empty' : '') +
            '"><b class="' +
            band(cell.ratio) +
            '">' +
            cell.txt +
            '</b><span>' +
            (mark ? mark.score + ' / ' + mark.total : 'No attempt') +
            '</span></div></li>'
          );
        })
        .join('');
      return (
        '<section class="topic"><h2><button type="button" aria-expanded="false" aria-controls="scores-' +
        i +
        '" class="summary" aria-label="' +
        text(title) +
        ', ' +
        data.complete +
        ' of ' +
        COUNT +
        ' activities scored, ' +
        (avg.blank ? 'no attempts' : 'average ' + avg.txt) +
        '">' +
        '<span class="topic-title"><span class="id">' +
        text(code) +
        '</span><span>' +
        text(rest.join(' ')) +
        '</span></span>' +
        '<span class="progress"><span class="segments" aria-hidden="true">' +
        segments +
        '</span><span>' +
        data.complete +
        ' / ' +
        COUNT +
        '</span></span>' +
        '<span class="avg ' +
        band(avg.ratio) +
        '" title="Average of the latest completed activity scores">' +
        avg.txt +
        '</span>' +
        chevron +
        '</button></h2>' +
        '<div class="detail" id="scores-' +
        i +
        '" hidden><div class="detailhead"><p>Latest scores</p>' +
        '<a class="revise" target="_blank" rel="noopener noreferrer" href="courses/gcse-computer-science/' +
        encodeURIComponent(file) +
        '">Revise this topic ' +
        diagonal +
        '</a></div>' +
        '<ul class="scores" aria-label="' +
        text(title) +
        ' activity scores">' +
        cards +
        '</ul></div></section>'
      );
    })
    .join('');
  sheet.scrollTop = 0;
}
function changePanel(button, expanded) {
  button.setAttribute('aria-expanded', String(expanded));
  document.getElementById(button.getAttribute('aria-controls')).hidden = !expanded;
}
sheet.addEventListener('click', (event) => {
  const button = event.target.closest('button.summary');
  if (!button) return;
  const wasOpen = button === open;
  if (open) changePanel(open, false);
  open = wasOpen ? null : button;
  if (open) changePanel(open, true);
  saveView();
  const rect = button.closest('.topic').getBoundingClientRect(),
    frame = sheet.getBoundingClientRect();
  if (rect.top < frame.top || rect.bottom > frame.bottom) sheet.scrollTop += rect.top - frame.top;
});

let course;
let currentMarks = [];
let attempt = 0;
let savedTopic = null;
let savedTop = 0;
const status = document.querySelector('#status');
const action = document.querySelector('#action');
const picker = document.querySelector('.picker');
const listHead = document.querySelector('.listhead');
const footer = document.querySelector('footer');
const app = document.querySelector('.app');

function setMessage(message, label = '', href = 'login.html') {
  document.querySelector('#message').textContent = message;
  action.textContent = label;
  action.href = href;
  action.hidden = !label;
  status.hidden = !message;
  picker.hidden = listHead.hidden = sheet.hidden = footer.hidden = !!message;
  app.classList.toggle('pending', !!message);
}

async function getCourse() {
  if (course) return course;
  return routes.loadCourse();
}

// The view keeps only navigation preferences on a hidden tab. Recheck the
// current session before showing results, even when returning from a lesson.
function clearPrivateResults() {
  attempt++;
  if (!sheet.hidden) {
    savedTopic = open?.getAttribute('aria-controls') || null;
    savedTop = sheet.scrollTop;
  }
  open = null;
  currentMarks = [];
  sheet.replaceChildren();
  setMessage('Loading results…');
}

function saveView(replace = false) {
  const url = new URL('results.html', location.href);
  url.searchParams.set('unit', chooser.selectedIndex + 1);
  if (open) url.searchParams.set('topic', [...sheet.querySelectorAll('.summary')].indexOf(open) + 1);
  routes.write(url, replace);
}

function restoreView(url) {
  if (!course || sheet.hidden) return;
  const { index, topic } = routes.resultView(url, course);
  chooser.selectedIndex = index;
  showUnit();
  if (topic >= 0) {
    open = sheet.querySelectorAll('.summary')[topic];
    changePanel(open, true);
    open.scrollIntoView({ block: 'nearest' });
  }
  saveView(true);
}
routes.listen(restoreView);

async function load() {
  if (document.hidden) return;
  const id = ++attempt;
  try {
    const [units, data] = await Promise.all([getCourse(), api('/students/results')]);
    if (id !== attempt || document.hidden) return;
    if (!course) {
      course = units;
      for (const unit of units) chooser.add(new Option(unit.title));
      chooser.selectedIndex = 0;
    }
    // A successful response is restricted to students. Reuse it without a second session request.
    menu.update({ teacher: false });
    currentMarks = data.results;
    setMessage('');
    restoreView(routes.read());
    if (savedTopic || savedTop) sheet.scrollTop = savedTop;
    savedTopic = null;
    savedTop = 0;
  } catch (error) {
    if (id !== attempt) return;
    clearPrivateResults();
    // The student-only response lacks a visit ID when a teacher opens this link.
    const session = error.message === 'forbidden' ? await api('/session').catch(() => null) : null;
    if (id !== attempt) return;
    menu.update(session?.account);
    if (error.message === 'signed_out') setMessage('Sign in to see your results.', 'Go to sign in');
    else if (error.message === 'forbidden')
      setMessage('Teachers can view results in the markbook.', 'Open markbook', 'markbook.html');
    else setMessage('Your results couldn’t load. Please try again.', 'Try again', 'results.html');
  }
}
onSessionChange(() => {
  menu.update(null);
  clearPrivateResults();
  savedTopic = null;
  savedTop = 0;
  if (course) chooser.selectedIndex = 0;
  load();
});
chooser.addEventListener('change', () => { showUnit(); saveView(); });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) clearPrivateResults();
  else load();
});
window.addEventListener('pagehide', clearPrivateResults);
window.addEventListener('pageshow', (e) => {
  if (e.persisted) load();
});
load();
