// Only the Worker receives lesson bodies. GitHub Pages publishes the same
// addresses, loading code and styles, with no embedded questions or deck URLs.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { catalogue } from '../backend/routes.generated.mjs';
import { sets } from '../assets/shoot-bank.mjs';
import { pairs } from '../assets/match-bank.mjs';
import { clues, grids } from '../assets/crossword-bank.mjs';
import { entries } from '../assets/wordsearch-bank.mjs';
import { quizPrompts } from '../backend/quiz-1-1.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = file => readFile(join(root, file), 'utf8');
const pages = catalogue.pages.filter(page => /^\/(courses|concepts)\//.test(page));

const request = readFileSync(join(root,'assets/revision-request.js'),'utf8').replaceAll('\r\n','\n');
const activities = new Map([
  ['shoot-game','shoot-the-answer'], ['match-game','mix-match'], ['crossword-game','crossword'],
  ['wordsearch-game','wordsearch'], ['quiz-game','quiz'], ['written-test','test']
]);

// Native module preloads keep a first launch from discovering imports one
// round trip at a time. Only include public URLs, never the module contents.
const dependencies = new Map();
function moduleLinks(src, seen = new Set()) {
  const name = src.split('/').pop().split('?')[0];
  if (!/^[a-z0-9-]+\.mjs$/.test(name)) throw new Error('Invalid module ' + name);
  if (!dependencies.has(name)) {
    const code = readFileSync(join(root,'assets',name),'utf8');
    dependencies.set(name,[...code.matchAll(/^import .* from ['"]\.\/([\w.-]+\.mjs(?:\?v=\d+)?)['"]/gm)].map(m=>m[1]));
  }
  const links = [];
  for (const dep of dependencies.get(name)) {
    if (seen.has(dep)) continue;
    seen.add(dep);
    links.push('<link rel="modulepreload" href="/assets/' + dep + '">',...moduleLinks(dep,seen));
  }
  return links;
}

export function shell(html) {
  const links = [], lazy = [], styles = new Map();
  const games = html.includes('/shoot-game.mjs');
  const common = new Set();
  const controller = '/assets/revision.mjs?v=3';
  for (const [tag,src] of html.matchAll(/<link rel="stylesheet" href="([^"]+)">/g)) {
    const name = src.split('/').pop().split('.')[0];
    if (activities.has(name) || name === 'game-celebration') styles.set(name,tag);
    else links.push(tag);
  }
  links.push(...moduleLinks(controller,common));
  // Templates stay inert until a card or its direct URL is chosen.
  for (const [tag,src] of html.matchAll(/<script [^>]*src="([^"]+)"[^>]*><\/script>/g)) {
    if (src.includes('/routes.js')) continue;
    const name = src.split('/').pop().split('.')[0];
    const module = tag.includes('type="module"');
    const preload = module ? 'rel="modulepreload"' : 'rel="preload" as="script"';
    const current = src.replace('home-account.mjs?v=5','home-account.mjs?v=9');
    const marker = '<link data-start ' + preload + ' href="' + current + '">';
    if (games && name === 'tutorial-typing-sound') {
      lazy.push('<template data-game-shared>',styles.get('game-celebration'),marker,'</template>');
    } else if (activities.has(name)) {
      if (!styles.has(name)) throw new Error('Missing activity stylesheet for ' + name);
      lazy.push('<template data-activity="' + activities.get(name) + '" data-dialog="' + name + '">',
        styles.get(name),marker,...moduleLinks(current,new Set(common)),'</template>');
    } else {
      links.push(marker);
      if (module) links.push(...moduleLinks(current,common));
    }
  }
  return [
    '<!doctype html>', '<html lang="en-GB"><head>', '<meta charset="UTF-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="robots" content="noindex">', '<title>CSRevision</title>',
    '<script>' + request + '</script>',
    '<script defer src="/assets/routes.js?v=7"></script>',
    '<script type="module" src="' + controller + '"></script>', ...links, ...lazy,
    '</head><body><main style="margin:3rem auto;max-width:36rem;padding:1rem;font:1.125rem/1.5 Arial,sans-serif">',
    '<p role="status">Checking sign-in…</p>',
    '<noscript>Turn on JavaScript to sign in and revise.</noscript>',
    '<a href="/index.html">Home</a> · <a href="/login.html">Sign in</a>',
    '</main></body></html>', ''
  ].join('\n');
}

// Group ordered, public styles and independent classic scripts by page type.
// Keep bundles in /assets so relative URLs inside CSS continue to resolve.
// Nothing from the signed-in document is included in these files.
function publicBundles(dest) {
  const built = new Map();
  async function combine(tags, kind) {
    const names = tags.map(tag => tag.match(/href="(?:\.\.\/)*assets\/([a-z0-9-]+\.(?:js|css))[\?"]/)[1]);
    const key = names.join(',');
    if (built.has(key)) return built.get(key);
    const parts = await Promise.all(names.map(name => read('assets/'+name)));
    const body = parts.map(s=>s.replaceAll('\r\n','\n')).join(kind === 'js' ? '\n;\n' : '\n');
    const hash = createHash('sha256').update(body).digest('hex').slice(0,16);
    const file = 'assets/page-' + hash + '.' + kind;
    await put(dest,file,body);
    built.set(key,file);
    return file;
  }
  return async html => {
    const end = html.search(/<template data-|<\/head>/);
    let head = html.slice(0,end);
    for (const [kind,pattern] of [
      ['css',/<link (?=[^>]*rel="stylesheet")(?=[^>]*href="(?:\.\.\/)*assets\/)[^>]+>/g],
      ['js',/<link data-start rel="preload" as="script" [^>]+>/g]
    ]) {
      const tags = head.match(pattern) || [];
      if (tags.length < 2) continue;
      const file = await combine(tags,kind);
      let first = true;
      head = head.replace(pattern,tag => {
        if (!first) return '';
        first = false;
        return tag.replace(/href="[^"]+"/,'href="/' + file + '"');
      });
    }
    return head + html.slice(end);
  };
}

export function lesson(path, html) {
  const bank = (id, data) => '<script id="' + id + '" type="application/json">' +
    JSON.stringify(data).replaceAll('<', '\\u003c') + '</script>';
  const banks = (catalogue.shoot.includes(path) ? bank('shoot-bank', sets) : '') +
    (catalogue.match.includes(path) ? bank('match-bank', pairs) : '') +
    (catalogue.crossword.includes(path) ? bank('crossword-bank', { clues, grids }) : '') +
    (catalogue.wordsearch.includes(path) ? bank('wordsearch-bank', entries) : '') +
    (catalogue.quiz.includes(path) ? bank('quiz-prompts', quizPrompts) : '');
  return html.replace('</body>', () => banks + '</body>');
}

async function put(dest, file, source) {
  const out = join(dest, file);
  await mkdir(dirname(out), { recursive:true });
  await writeFile(out, source);
}

export async function pack(mode, dest) {
  if (!['worker', 'public'].includes(mode) || !dest) throw new Error('Expected worker or public destination');
  const isPublic = mode === 'public';
  const bundle = publicBundles(dest);
  if (isPublic) {
    // Build into an empty staging area, never over the site sources.
    await mkdir(dest, { recursive:true });
    const names = await readdir(dest);
    if (['assets','courses','concepts','data'].some(n => names.includes(n))) throw new Error('Use a fresh public staging directory');
    for (const entry of await readdir(join(root, 'assets'), { withFileTypes:true })) {
      if (['shoot-bank.mjs','match-bank.mjs','crossword-bank.mjs','wordsearch-bank.mjs'].includes(entry.name)) continue;
      if (entry.isDirectory() && !['homepage','icons','tutorial-sounds'].includes(entry.name)) continue;
      if (!entry.isDirectory() && !/\.(?:css|js|mjs|svg|png)$|^site-revision\.txt$/.test(entry.name)) continue;
      await cp(join(root, 'assets', entry.name), join(dest, 'assets', entry.name), { recursive:true });
    }
    await put(dest, 'assets/shoot-bank.mjs',
      "export const sets = JSON.parse(document.getElementById('shoot-bank').textContent);\n");
    await put(dest, 'assets/match-bank.mjs',
      "export const pairs = JSON.parse(document.getElementById('match-bank').textContent);\n");
    await put(dest, 'assets/crossword-bank.mjs',
      "export const { clues, grids } = JSON.parse(document.getElementById('crossword-bank').textContent);\n");
    await put(dest, 'assets/wordsearch-bank.mjs',
      "export const entries = JSON.parse(document.getElementById('wordsearch-bank').textContent);\n");
    // Public account pages retain their strict CSP. Group styles, defer the
    // router and fetch known module dependencies alongside the entry module.
    for (const path of catalogue.pages.filter(p => /^\/[a-z0-9-]+\.html$/.test(p))) {
      let html = await read(path);
      const app = html.match(/<script type="module" src="assets\/([^"]+\.mjs[^"]*)"/);
      if (app && html.includes('<script src="assets/routes.js')) {
        const seen = new Set([...html.matchAll(/rel="modulepreload" href="assets\/([^"]+)"/g)].map(m => m[1]));
        const early = ['<link rel="preconnect" href="https://api.csrevision.org.uk" crossorigin="use-credentials">',
          ...moduleLinks(app[1],seen)];
        html = html.replace('<script src="assets/routes.js',early.join('\n') + '\n<script defer src="assets/routes.js');
      }
      await put(dest,path,await bundle(html));
    }
    // Results and markbooks need topic headings, never Slides locations.
    const { units } = JSON.parse(await read('data/gcse-course.json'));
    const titles = units.map(({title,topics}) => ({title,topics:topics.map(({title,file}) => ({title,file}))}));
    await put(dest, 'data/gcse-course.json', JSON.stringify({ units:titles }));
  }
  for (const page of pages) {
    const html = await read(page);
    await put(dest, page, isPublic ? await bundle(shell(html)) : lesson(page, html));
  }
  console.log('Prepared', pages.length, isPublic ? 'revision entry pages' : 'protected revision pages');
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const mode = process.argv[2];
  await pack(mode, mode === 'worker' ? join(root,'backend','.revision') : process.argv[3]);
}
