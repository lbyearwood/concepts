import { onSessionChange } from './account-session.mjs?v=1';
import { protectActivity } from './activity-clipboard.mjs?v=1';

const routes = window.CSRRoutes;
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

function loadElement(element) {
  return new Promise((resolve, reject) => {
    element.onload = resolve;
    element.onerror = () => { element.remove(); reject(new Error('Asset unavailable')); };
    document.head.append(element);
  });
}

function startScript(link) {
  const script = document.createElement('script');
  if (link.rel === 'modulepreload') script.type = 'module';
  script.src = link.getAttribute('href');
  return loadElement(script);
}

// An activity starts only on its first click or direct URL. Its existing
// dialog controller then owns future opens, Close and Back/Forward.
function connectActivities() {
  let shared;
  function load(template) {
    const fragment = template.content.cloneNode(true);
    for (const preload of fragment.querySelectorAll('link[rel="modulepreload"]')) {
      preload.removeAttribute('data-start');
      document.head.append(preload);
    }
    const style = fragment.querySelector('link[rel="stylesheet"]');
    const styleReady = loadElement(style);
    const script = fragment.querySelector('link[as="script"]');
    return script ? Promise.all([styleReady,startScript(script)]) : styleReady;
  }
  function commonAssets() {
    return shared ??= load(document.querySelector('template[data-game-shared]'))
      .catch(error => { shared = null; throw error; });
  }
  for (const template of document.querySelectorAll('template[data-activity]')) {
    const { activity, dialog } = template.dataset;
    const hash = '#' + activity;
    const card = document.querySelector('button[aria-controls="' + dialog + '"]');
    const caption = card.querySelector('.activity-card-description');
    const label = caption.textContent;
    const src = template.content.querySelector('[data-start]').getAttribute('href');
    let loading = false, ready = false;
    async function open() {
      if (inactive || loading || ready) return;
      loading = true;
      card.setAttribute('aria-busy','true');
      caption.textContent = 'Opening…';
      try {
        await Promise.all([load(template), activity !== 'test' && commonAssets()]);
        if (inactive) return;
        caption.textContent = label;
        // The module synchronises with the current URL when it registers,
        // so leaving during a slow download cannot reopen an abandoned game.
        await import(new URL(src, document.baseURI).href);
        ready = true;
        card.removeEventListener('click', choose);
      } catch {
        if (!inactive) {
          routes.failure('course','COURSE_LOAD');
          caption.textContent = 'Couldn’t open. Try again.';
          if (location.hash === hash) routes.write(location.pathname + location.search, true);
        }
      } finally {
        loading = false;
        card.removeAttribute('aria-busy');
      }
    }
    function choose() {
      if (location.hash !== hash) routes.write(hash, false, { overlay:activity });
      void open();
    }
    card.addEventListener('click', choose);
    routes.listen(url => { if (url.hash === hash) void open(); });
    if (location.hash === hash) void open();
  }
}

async function openPage() {
  // Older entry pages can still start a fresh request during deployment.
  if (!window.takeRevision) await import('./revision-request.js');
  const loaded = await window.takeRevision();
  if (inactive) return;
  if (!loaded) throw new Error('Revision unavailable');
  const {response, expiry, html} = loaded;
  if (response.status === 401) return signIn();
  const visit = response.headers.get('X-CSR-Visit');
  if (!response.ok || !visit || !Number.isFinite(expiry)) throw new Error('Revision unavailable');
  if (Date.now() >= expiry) return signIn();
  const page = new DOMParser().parseFromString(html, 'text/html');
  const menu = page.querySelector('.revision-account');
  if (!menu) throw new Error('Missing revision content');
  menu.dataset.role = response.headers.get('X-CSR-Role') || '';

  routes.identify(visit);
  setTimeout(() => { if (!inactive) signIn(); }, expiry - Date.now());
  document.title = page.title;
  document.body.replaceWith(page.body);
  document.querySelectorAll('main, dialog').forEach(protectActivity);
  connectActivities();
  // Preserve the inline concept models. Embedded JSON remains inert.
  for (const original of document.body.querySelectorAll('script:not([type]):not([src])')) {
    const script = document.createElement('script');
    script.textContent = original.textContent;
    original.replaceWith(script);
  }
  for (const link of document.head.querySelectorAll('link[data-start]')) {
    if (inactive) break;
    await startScript(link);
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
