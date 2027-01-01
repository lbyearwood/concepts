import { api } from './account-api.mjs?v=3';
import { pageAccount } from './account-menu.mjs?v=5';
import { onSessionChange } from './account-session.mjs?v=1';

const get = id => document.getElementById(id);
const menu = pageAccount(document.querySelector('.home-account'));
const nav = document.querySelector('nav');
const timeline = get('timeline');
const message = get('message');
const date = seconds => new Date(seconds * 1000);
const stamp = seconds => date(seconds).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
const make = (tag, text) => {
  const el = document.createElement(tag);
  el.textContent = text;
  return el;
};

function describe(route) {
  const url = new URL(route, location.origin);
  const name = url.pathname.split('/').pop().replace(/\.html$/, '');
  const labels = { index: url.pathname === '/index.html' ? 'Home' : 'Course overview',
    account: 'My account', history: 'Session history', results: 'My results', classes: 'Manage classes',
    students: 'Manage students', login: 'Sign in', register: 'Create account', '404': 'Page not found' };
  const title = labels[name] || (name[0].toUpperCase() + name.slice(1)).replaceAll('-', ' ');
  const p = url.searchParams;
  const extra = [url.hash.slice(1), p.get('problem') || p.get('category'), p.get('view'), p.get('activity')];
  for (const key of ['unit', 'topic', 'line']) if (p.has(key)) extra.push(key + ' ' + p.get(key));
  return [title, ...extra.filter(Boolean)].join(' · ');
}

function render(events, current) {
  const groups = new Map();
  for (const event of events) {
    if (!groups.has(event.visit)) {
      const section = document.createElement('section');
      const title = make('h2', stamp(event.started));
      title.append(make('span', event.visit === current ? 'This session' :
        event.ended ? 'Ended ' + stamp(event.ended) : 'Active'));
      const list = document.createElement('ol');
      section.append(title, list);
      timeline.append(section);
      groups.set(event.visit, list);
    }
    const row = document.createElement('li');
    const time = make('time', date(event.time).toLocaleTimeString('en-GB'));
    time.dateTime = date(event.time).toISOString();
    const label = make('div', describe(event.route));
    label.append(make('small', event.route));
    row.append(time, label);
    if (event.code) row.append(make('strong', [event.feature, event.status, event.code].filter(Boolean).join(' · ')));
    groups.get(event.visit).append(row);
  }
}

let generation = 0;
function clear() {
  generation++;
  timeline.replaceChildren();
  message.textContent = 'Checking your account…';
  nav.hidden = get('action').hidden = get('back').hidden = true;
  menu.update(null);
}
async function load() {
  clear();
  if (document.hidden) return;
  const id = generation;
  try {
    const { account } = await api('/session');
    if (generation !== id) return;
    if (!account) throw new Error('signed_out');
    const cursor = Number(new URL(location.href).searchParams.get('before'));
    const before = Number.isSafeInteger(cursor) && cursor > 0 ? cursor : undefined;
    const { events, more, current } = await api('/history/list', { before });
    if (generation !== id) return;
    menu.update(account);
    const back = get('back');
    back.hidden = false;
    back.href = account.teacher ? 'dashboard.html' : 'account.html';
    back.textContent = account.teacher ? '← Dashboard' : '← My account';
    message.textContent = events.length ? 'Screens visited and errors during signed-in sessions. Times are local to this device.' : 'No earlier visits to show.';
    render(events, current);
    get('latest').hidden = !before;
    get('older').hidden = !more;
    if (more) get('older').href = 'history.html?before=' + events.at(-1).id;
    nav.hidden = !before && !more;
  } catch (error) {
    if (generation !== id) return;
    const signedOut = error.message === 'signed_out';
    message.textContent = signedOut ? 'Sign in to see your session history.' : 'Your session history couldn’t load.';
    get('action').hidden = false;
    get('action').href = signedOut ? 'login.html' : 'history.html';
    get('action').textContent = signedOut ? 'Sign in' : 'Try again';
  }
}
onSessionChange(load);
window.addEventListener('pagehide', clear);
document.addEventListener('visibilitychange', load);
window.addEventListener('pageshow', event => { if (event.persisted) load(); });
load();
