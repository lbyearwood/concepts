(() => {
  'use strict';

  // Private selections stay in fragments. The diagnostics endpoint receives only
  // the screen name, never the class or student IDs, arbitrary queries or anchors.
  const queryKeys = ['level', 'category', 'problem', 'view', 'step', 'line', 'check', 'unit', 'topic', 'activity'];
  const screens = new Set(['slides', 'keywords', 'shoot-the-answer', 'mix-match', 'crossword', 'wordsearch', 'quiz', 'test', 'review', 'edit', 'delete', 'password', 'code', 'about', 'how-it-helps', 'your-revision']);
  const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/;
  function privateView(hash) {
    if (hash.startsWith('#review/') && uuid.test(hash.slice(8))) return { script:hash.slice(8), action:'review' };
    const [, group, type, pupil, action] = hash.split('/');
    if (!hash.startsWith('#class/') || !uuid.test(group)) return {};
    if (type === 'student' && uuid.test(pupil) && ['edit', 'password', 'delete'].includes(action)) {
      return { group, pupil, action };
    }
    return { group, action: ['edit', 'delete', 'code'].includes(type) ? type : '' };
  }

  function diagnosticRoute(url) {
    let path = url.pathname;
    if (path.endsWith('/')) path += 'index.html';
    const params = new URLSearchParams();
    for (const key of queryKeys) {
      const value = url.searchParams.get(key);
      if (/^[a-z0-9-]{1,55}$/.test(value || '')) params.set(key, value);
    }
    const screen = privateView(url.hash).action || url.hash.slice(1);
    return path + (params.size ? '?' + params : '') + (screens.has(screen) ? '#' + screen : '');
  }

  function resultView(url, units) {
    const p = url.searchParams;
    const unit = Number(p.get('unit')) - 1;
    const index = Number.isInteger(unit) && units[unit] ? unit : 0;
    const topic = Number(p.get('topic')) - 1;
    const items = units[index].topics ?? units[index].titles;
    return { index, topic: Number.isInteger(topic) && items[topic] ? topic : -1,
      activity: p.get('activity'), group: privateView(url.hash).group };
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { diagnosticRoute, privateView, resultView };
    return;
  }

  const local = ['localhost', '127.0.0.1'].includes(location.hostname);
  const host = local ? 'http://' + location.hostname + ':8787' :
    location.origin === 'https://csrevision.org.uk' ? 'https://api.csrevision.org.uk' : null;
  const read = () => new URL(location.href);
  const missing = document.documentElement.hasAttribute('data-missing');
  const route = () => missing ? '/404.html' : diagnosticRoute(read());
  const options = { credentials: 'include', redirect: 'error', cache: 'no-store', referrerPolicy: 'no-referrer' };
  let visit, last, probing = false;
  const pending = [];
  const failures = new Set();

  function send(event) {
    if (!host || !visit) return;
    // No tracking request blocks rendering or calls the reporting code on failure.
    void fetch(host + '/history/events', {
      ...options, method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ visit, ...event })
    }).catch(() => {});
  }
  function viewed() {
    if (missing || !visit || last === route()) return;
    last = route();
    failures.clear();
    send({ route: last });
  }
  function identify(id) {
    const next = /^[0-9a-f]{32}$/.test(id || '') ? id : null;
    if (visit !== next) { last = null; failures.clear(); }
    visit = next;
    // Let the page resolve the authorised landing screen before saving its address.
    if (visit) setTimeout(viewed, 0);
    for (const event of pending.splice(0)) send(event);
  }
  function failure(feature, code, status, at = route()) {
    if (!host || visit === null) return;
    const key = [at, feature, code, status].join('|');
    if (failures.has(key) || failures.size >= 12) return;
    failures.add(key);
    const event = { route: at, feature, code, ...(status >= 400 && status <= 599 && { status }) };
    if (visit) return send(event);
    pending.push(event);
    if (probing) return;
    // Even a broken page bundle can report a missing script. Never send an
    // anonymous event, and do not buffer failures across a change of account.
    probing = true;
    void fetch(host + '/session', options).then(r => {
      if (visit === undefined) identify(r.headers.get('X-CSR-Visit'));
    }).catch(() => {}).finally(() => { probing = false; });
  }

  const listeners = new Set();
  function write(target, replace = false, state = {}) {
    const url = new URL(target, location.href);
    if (url.origin !== location.origin) throw new Error('External route');
    const same = url.href === location.href;
    history[replace || same ? 'replaceState' : 'pushState'](state, '', url);
    viewed();
  }
  function restore() {
    for (const listener of listeners) listener(read());
    viewed();
  }

  // Use one history entry per overlay. Closing an incoming deep link must
  // never send its visitor back to another website.
  function dialog(element, name, open, close = () => element.close()) {
    const hash = '#' + name;
    function sync(url) {
      // Signing out removes the private page before the session reload.
      // A detached dialog must neither reopen nor change the return address.
      if (!element.isConnected) return;
      if (url.hash === hash && !element.open) open();
      else if (url.hash !== hash && element.open) close();
    }
    listeners.add(sync);
    element.addEventListener('close', () => {
      if (!element.isConnected || element.open || location.hash !== hash) return;
      if (history.state?.overlay === name) history.back();
      else write(location.pathname + location.search, true);
    });
    sync(read());
    return () => {
      if (!element.isConnected || element.open) return;
      write(hash, false, { overlay: name });
      open();
    };
  }
  async function loadCourse() {
    let response;
    try {
      response = await fetch('data/gcse-course.json');
      if (!response.ok) throw new Error('course');
      const { units } = await response.json();
      if (!Array.isArray(units) || !units.length) throw new Error('course');
      return units;
    } catch (error) {
      failure('course', 'COURSE_LOAD', response?.status);
      throw error;
    }
  }
  // Edge can keep two pages visible (for example in a split view). Signal
  // focus moving to another top-level CSRevision page without sharing its
  // address, identity, answers or any persistent browser data.
  const pages = typeof BroadcastChannel === 'function' ? new BroadcastChannel('csrevision-active-page') : null;
  function announceFocus() {
    if (window.top === window && !document.hidden && document.hasFocus()) pages?.postMessage(null);
  }
  window.addEventListener('focus', announceFocus);
  window.addEventListener('pageshow', announceFocus);
  window.CSRRoutes = { onOtherPage: callback => pages?.addEventListener('message',callback), loadCourse, read, write, privateView, resultView, dialog, identify, failure, route, visit: () => visit,
    listen: listener => listeners.add(listener) };
  window.addEventListener('popstate', restore);
  window.addEventListener('pageshow', event => {
    if (event.persisted) { visit = undefined; last = null; pending.length = 0; }
  });
  window.addEventListener('error', event => {
    const resource = { SCRIPT: ['script', 'SCRIPT_LOAD'], LINK: ['style', 'STYLE_LOAD'],
      IMG: ['image', 'IMAGE_LOAD'], IFRAME: ['slides', 'FRAME_LOAD'] }[event.target?.tagName];
    if (resource) failure(...resource);
    else if (event.target === window) failure('page', 'SCRIPT_ERROR');
  }, true);
  window.addEventListener('unhandledrejection', () => failure('page', 'PROMISE_ERROR'));
  if (missing) failure('page', 'HTTP_404', 404);
})();
