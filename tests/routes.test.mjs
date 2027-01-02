import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { catalogue } from '../backend/routes.generated.mjs';
import { shell, lesson } from '../scripts/package-revision.mjs';
import { allowedRoute } from '../backend/history.mjs';
import routes from '../assets/routes.js';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const origin = 'https://csrevision.org.uk';
const group = '12345678-1234-1234-1234-123456789abc';
const pupil = 'abcdabcd-1234-1234-1234-123456789abc';

test('public shells hold no lesson body or answer bank and keep the correct script order', () => {
  const pages = catalogue.pages.filter(p => /^\/(courses|concepts)\//.test(p));
  assert.equal(pages.length, 65);
  for (const path of pages) {
    const source = read(path.slice(1));
    const entry = shell(source), revision = lesson(path, source);
    // These public modules read the signed-in DOM. Only their literal preload
    // tags are allowed here. The JSON bodies must stay behind the Worker.
    const noReaders = entry.replace(/<link rel="modulepreload" href="\/assets\/(?:shoot|match|crossword|wordsearch)-bank\.mjs">/g, '');
    assert.doesNotMatch(noReaders, /data-lesson-src|docs\.google|id="problem-data"|tutorial-guide-data|<aside|<dialog|shoot-bank|match-bank|crossword-bank|wordsearch-bank|quiz-prompts|<iframe/);
    assert.match(entry, /assets\/revision\.mjs/);
    const scripts = [...source.matchAll(/<script [^>]*src="([^"]+)"/g)].map(m => m[1].split('?')[0]).slice(1);
    assert.deepEqual([...entry.matchAll(/<link data-start .+?href="([^"]+)"/g)].map(m => m[1].split('?')[0]), scripts);
    assert.match(revision, /class="revision-account"/);
    if (catalogue.shoot.includes(path)) assert.match(revision, /id="shoot-bank"/);
    assert.equal(revision.includes('id="quiz-prompts"'), catalogue.quiz.includes(path));
    if (catalogue.wordsearch.includes(path)) assert.match(revision, /id="wordsearch-bank"/);
    else assert.doesNotMatch(revision, /id="wordsearch-bank"/);
    if (catalogue.crossword.includes(path)) assert.match(revision, /id="crossword-bank"/);
    else assert.doesNotMatch(revision, /id="crossword-bank"/);
    if (catalogue.match.includes(path)) assert.match(revision, /id="match-bank"/);
    else assert.doesNotMatch(revision, /id="match-bank"/);
    if (!catalogue.shoot.includes(path) && !catalogue.match.includes(path)) assert.equal(revision, source);
  }
  assert.equal(JSON.parse(read('backend/wrangler.jsonc')).assets.run_worker_first, true);
});

test('every published screen and catalogue dialog loads the router and has an allowed address', () => {
  const workflow = read('.github/workflows/sync-lesson-slides.yml');
  assert.equal(catalogue.lessons.length, 60);
  assert.equal(catalogue.keywords.length, 4);
  assert.equal(Object.keys(catalogue.problems).length, 154);
  const check = path => assert.ok(allowedRoute(routes.diagnosticRoute(new URL(path, origin))), path);
  for (const path of catalogue.pages) {
    const html = read(path.slice(1));
    assert.equal(html.split('assets/routes.js').length, 2, path);
    if (/^\/(courses|concepts)\//.test(path)) {
      assert.match(workflow, /node scripts\/package-revision\.mjs public/);
      assert.doesNotMatch(workflow, /cp -R .*\b(?:courses|concepts|data|assets)\b/);
    } else assert.ok(workflow.includes(' ' + path.split('/')[1] + ' '), path);
    check(path);
  }
  for (const path of catalogue.lessons) check(path + '#slides');
  assert.equal(catalogue.shoot.length, 1);
  assert.deepEqual(catalogue.match, catalogue.shoot);
  assert.deepEqual(catalogue.test, catalogue.shoot);
  const written = catalogue.test[0] + '#test';
  assert.equal(routes.diagnosticRoute(new URL(written, origin)), written);
  check(written);
  assert.equal(allowedRoute(catalogue.lessons.find(p => p !== catalogue.test[0]) + '#test'), false);
  assert.deepEqual(catalogue.quiz, catalogue.shoot);
  const quiz = catalogue.quiz[0] + '#quiz';
  assert.equal(routes.diagnosticRoute(new URL(quiz, origin)), quiz);
  check(quiz);
  check('/markbook.html?unit=1&activity=quiz');
  assert.equal(allowedRoute(catalogue.lessons.find(p => p !== catalogue.quiz[0]) + '#quiz'), false);
  assert.deepEqual(catalogue.wordsearch, catalogue.shoot);
  const wordsearch = catalogue.wordsearch[0] + '#wordsearch';
  assert.equal(routes.diagnosticRoute(new URL(wordsearch, origin)), wordsearch);
  check(wordsearch);
  check('/markbook.html?unit=1&activity=wordsearch');
  assert.equal(allowedRoute(catalogue.lessons.find(p => p !== catalogue.wordsearch[0]) + '#wordsearch'), false);
  assert.deepEqual(catalogue.crossword, catalogue.shoot);
  const crossword = catalogue.crossword[0] + '#crossword';
  assert.equal(routes.diagnosticRoute(new URL(crossword, origin)), crossword);
  check(crossword);
  assert.equal(allowedRoute(catalogue.lessons.find(p => p !== catalogue.crossword[0]) + '#crossword'), false);
  const match = catalogue.match[0] + '#mix-match';
  assert.equal(routes.diagnosticRoute(new URL(match, origin)), match);
  check(match);
  assert.equal(allowedRoute(catalogue.lessons.find(p => p !== catalogue.match[0]) + '#mix-match'), false);
  check(catalogue.shoot[0] + '#shoot-the-answer');
  assert.equal(allowedRoute(catalogue.lessons.find(p => p !== catalogue.shoot[0]) + '#shoot-the-answer'), false);
  for (const path of catalogue.keywords) check(path + '#keywords');
  for (const [id, key] of Object.entries(catalogue.problems)) {
    const [level, category] = key.split('/');
    const href = catalogue.programming + '?level=' + level + '&category=' + category + '&problem=' + id;
    check(href + '&view=question');
    check(href + '&view=check&step=1&line=2&check=1');
    check(href + '&view=prediction&step=1&line=2&check=2');
  }
});

test('private details and incoming parameters never become diagnostic data', () => {
  for (const action of ['edit', 'password', 'delete']) {
    const url = new URL('/students.html?email=private#class/' + group + '/student/' + pupil + '/' + action, origin);
    assert.deepEqual(routes.privateView(url.hash), { group, pupil, action });
    assert.equal(routes.diagnosticRoute(url), '/students.html#' + action);
    assert.equal(allowedRoute(url.pathname + url.hash), false);
    assert.ok(allowedRoute(routes.diagnosticRoute(url)));
  }
  assert.deepEqual(routes.privateView('#class/not-a-class/student/x/edit'), {});
  assert.equal(routes.diagnosticRoute(new URL('/classes.html#class/' + group + '/code', origin)), '/classes.html#code');
  assert.equal(routes.diagnosticRoute(new URL('/results.html?unit=2&topic=3&name=Test', origin)), '/results.html?unit=2&topic=3');
  assert.equal(allowedRoute('/results.html?unit=9'), false);
  assert.equal(allowedRoute('/markbook.html?unit=1&unit=2'), false);
  assert.equal(allowedRoute('/markbook.html?unit=1&activity=slides'), true);
  const units = [{ topics: ['T1'] }, { topics: ['T2', 'T3'] }];
  assert.deepEqual(routes.resultView(new URL('/markbook.html?unit=2&topic=2#class/' + group, origin), units),
    { index: 1, topic: 1, activity: null, group });
  assert.equal(routes.resultView(new URL('/results.html?unit=10&topic=60', origin), units).topic, -1);
});

test('navigation replays modal state, reports safe codes once per screen, and stops reporting after logout', () => {
  const handlers = {}, sent = [];
  let location = new URL('/concepts/algorithms/linear-search.html', origin);
  const window = { addEventListener: (event, fn) => { handlers[event] = fn; } };
  const history = {
    pushState(state, title, url) { this.state = state; location.href = url.href; },
    back() { location.hash = ''; handlers.popstate(); }
  };
  vm.runInNewContext(read('assets/routes.js'), {
    URL, URLSearchParams, location, history, window, setTimeout: fn => fn(),
    document: { documentElement: { hasAttribute: () => false } },
    fetch: async (url, opts) => { sent.push(JSON.parse(opts.body)); }
  });
  const router = window.CSRRoutes;
  const dialog = { open: false, isConnected: true, addEventListener: (event, fn) => { handlers[event] = fn; },
    close() { this.open = false; handlers.close(); } };
  const open = router.dialog(dialog, 'keywords', () => { dialog.open = true; });
  router.identify('a'.repeat(32));
  open();
  assert.equal(location.hash, '#keywords');
  handlers.error({ target: window, message: 'private input' });
  handlers.error({ target: window, message: 'another private input' });
  handlers.unhandledrejection({ reason: 'private input' });
  handlers.error({ target: { tagName: 'SCRIPT' } });
  assert.deepEqual(sent.filter(e => e.code).map(e => e.code), ['SCRIPT_ERROR', 'PROMISE_ERROR', 'SCRIPT_LOAD']);
  assert.ok(!JSON.stringify(sent).includes('private'));
  assert.equal(sent.at(-1).route, location.pathname + '#keywords');
  history.back();
  assert.equal(dialog.open, false);
  location.hash = '#keywords';
  handlers.popstate();
  assert.equal(dialog.open, true);
  dialog.close();
  assert.equal(location.hash, '');
  const count = sent.length;
  router.identify(null);
  open();
  assert.equal(sent.length, count);

  // A second tab signs out. Removing the lesson and closing its dialog
  // must not cancel the session reload by traversing local history.
  dialog.isConnected = false;
  dialog.close();
  assert.equal(location.hash, '#keywords');
  handlers.popstate();
  assert.equal(dialog.open, false);
  location.hash = '';
  open();
  assert.equal(location.hash, '');
});

test('active CSRevision tabs signal each other without sharing the page address or account', () => {
  const posts = [], handlers = {};
  class Channel {
    postMessage(value) { posts.push(value); }
    addEventListener(name,fn) { handlers[name]=fn; }
  }
  let focused=false, changes=0;
  const document = {documentElement:{hasAttribute:()=>false},hidden:false,hasFocus:()=>focused};
  const window = {addEventListener:(key,fn)=>{handlers[key]=fn;}};
  window.top=window;
  vm.runInNewContext(read('assets/routes.js'),{
    window,document,location:new URL('/account.html',origin),URL,URLSearchParams,
    BroadcastChannel:Channel,setTimeout:fn=>fn()
  });
  window.CSRRoutes.onOtherPage(()=>changes++);
  handlers.focus();
  focused=true;
  document.hidden=true;
  handlers.focus();
  assert.deepEqual(posts,[]);
  document.hidden=false;
  handlers.focus();
  assert.deepEqual(posts,[null]);
  assert.equal(changes,0);
  handlers.message();
  assert.equal(changes,1);
});

test('first visits authorise immediately and load each activity only when requested', async () => {
  const path = catalogue.quiz[0];
  const entry = shell(read(path.slice(1)));
  const [early] = entry.split('<template');
  assert.ok(early.indexOf('fetch(') > 0 && early.indexOf('fetch(') < early.indexOf('assets/routes.js'));
  assert.doesNotMatch(early,/written-test|shoot-game|quiz-game|crossword-game|match-game|wordsearch-game|tutorial-typing-sound/);
  const templates = [...entry.matchAll(/<template data-activity="(.*?)" data-dialog="(.*?)">([\s\S]*?)<\/template>/g)];
  assert.deepEqual(templates.map(m=>m[1]).sort(),['crossword','mix-match','quiz','shoot-the-answer','test','wordsearch']);
  for (const [, ,name,body] of templates) {
    assert.ok(body.includes(name+'.css') && body.includes(name+'.mjs'));
    assert.equal(body.match(/data-start/g).length,1);
  }
  const requests = [], channels = [];
  class Channel {
    constructor() { channels.push(this); }
    close() { this.closed = true; }
  }
  function begin() {
    const window = {addEventListener(){}};
    const location = { hostname:'csrevision.org.uk', pathname:path, reload(){ this.reloaded = true; } };
    const fetch = async (url,options) => {
      requests.push({url,options});
      return new Response('lesson',{headers:{'X-CSR-Access-Seconds':'60'}});
    };
    vm.runInNewContext(read('assets/revision-request.js'), {
      window,location,fetch,BroadcastChannel:Channel,AbortController,setTimeout,clearTimeout
    });
    return {window,location};
  }
  const first = begin();
  assert.equal(requests.length,1);
  assert.equal(requests[0].url,'https://api.csrevision.org.uk/revision'+path);
  assert.equal(requests[0].options.cache,'no-store');
  assert.equal(requests[0].options.credentials,'include');
  const result = await first.window.takeRevision();
  assert.equal(result.html,'lesson');
  assert.ok(result.expiry > Date.now());
  assert.equal(first.window.takeRevision,undefined);
  assert.ok(channels[0].closed);
  const next = begin();
  assert.equal(requests.length,2);
  channels[1].onmessage();
  assert.equal(requests[1].options.signal.aborted,true);
  assert.ok(next.location.reloaded);
});

test('a teacher message has a shareable review route whose script ID stays out of history', () => {
  const id = '12345678-1234-1234-1234-123456789012';
  const url = new URL('/messages.html#review/' + id,origin);
  assert.ok(catalogue.pages.includes('/messages.html'));
  assert.equal(routes.privateView(url.hash).script,id);
  assert.equal(routes.diagnosticRoute(url),'/messages.html#review');
  assert.equal(allowedRoute('/messages.html#review'),true);
  assert.equal(allowedRoute('/messages.html#review/'+id),false);
  assert.equal(allowedRoute('/account.html#review'),false);
  assert.deepEqual(routes.privateView('#review/student@example.test'),{});
});
