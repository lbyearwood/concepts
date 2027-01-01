import { onSessionChange } from './account-session.mjs?v=1';
import { protectActivity } from './activity-clipboard.mjs?v=1';

const routes = window.CSRRoutes;
const local = ['localhost', '127.0.0.1'].includes(location.hostname);
const origin = local ? 'http://' + location.hostname + ':8787' : 'https://api.csrevision.org.uk';
let inactive = false;
function clear() {
  inactive = true;
  document.body.replaceChildren();
}
function signIn() {
  clear();
  location.replace('/login.html?next=' + encodeURIComponent(routes.route()));
}

// Never restore a previously signed-in view from a second tab or browser history.
onSessionChange(() => { clear(); location.reload(); });
window.addEventListener('pagehide', clear);
window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });

async function openPage() {
  let path = location.pathname.replace(/\/$/, '/index.html');
  if (!path.endsWith('.html')) path += '.html';
  const response = await fetch(origin + '/revision' + path, {
    credentials:'include', cache:'no-store', redirect:'error', referrerPolicy:'no-referrer',
    signal:AbortSignal.timeout(15000)
  });
  if (inactive) return;
  if (response.status === 401) return signIn();
  const visit = response.headers.get('X-CSR-Visit');
  const seconds = Number(response.headers.get('X-CSR-Access-Seconds'));
  if (!response.ok || !visit || !(seconds > 0)) throw new Error('Revision unavailable');
  const expiry = Date.now() + seconds * 1000;
  const html = await response.text();
  if (inactive) return;
  if (Date.now() >= expiry) return signIn();
  const page = new DOMParser().parseFromString(html, 'text/html');
  if (!page.querySelector('.revision-account')) throw new Error('Missing revision content');

  routes.identify(visit);
  setTimeout(() => { if (!inactive) signIn(); }, expiry - Date.now());
  document.title = page.title;
  document.body.replaceWith(page.body);
  document.querySelectorAll('main, dialog').forEach(protectActivity);
  // Preserve the inline concept models. Embedded JSON remains inert.
  for (const original of document.body.querySelectorAll('script:not([type]):not([src])')) {
    const script = document.createElement('script');
    script.textContent = original.textContent;
    original.replaceWith(script);
  }
  for (const link of document.head.querySelectorAll('link[data-start]')) {
    if (inactive) break;
    const script = document.createElement('script');
    if (link.rel === 'modulepreload') script.type = 'module';
    script.src = link.href;
    await new Promise((resolve, reject) => {
      script.onload = resolve;
      script.onerror = reject;
      document.head.append(script);
    });
  }
}

openPage().catch(() => {
  if (inactive) return;
  routes.failure('course','COURSE_LOAD');
  const message = document.createElement('p');
  message.setAttribute('role', 'alert');
  message.textContent = 'Couldn’t load this page. Please refresh to try again.';
  const home = document.createElement('a');
  home.href = '/index.html';
  home.textContent = 'Home';
  document.body.replaceChildren(message, home);
});
