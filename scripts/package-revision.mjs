// Only the Worker receives lesson bodies. GitHub Pages publishes the same
// addresses, loading code and styles, with no embedded questions or deck URLs.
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

export function shell(html) {
  // Preserve the authored script order. Preloads don't execute during sign-in.
  const links = [...html.matchAll(/<link rel="stylesheet" href="[^"]+">/g)].map(m => m[0]);
  for (const [tag, src] of html.matchAll(/<script [^>]*src="([^"]+)"[^>]*><\/script>/g)) {
    if (src.includes('/routes.js')) continue;
    const preload = tag.includes('type="module"') ? 'rel="modulepreload"' : 'rel="preload" as="script"';
    const current = src.replace('home-account.mjs?v=5', 'home-account.mjs?v=6');
    links.push('<link data-start ' + preload + ' href="' + current + '">');
  }
  return [
    '<!doctype html>', '<html lang="en-GB"><head>', '<meta charset="UTF-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="robots" content="noindex">', '<title>CSRevision</title>',
    '<script src="/assets/routes.js?v=6"></script>', ...links,
    '<script type="module" src="/assets/revision.mjs?v=2"></script>',
    '</head><body><main style="margin:3rem auto;max-width:36rem;padding:1rem;font:1.125rem/1.5 Arial,sans-serif">',
    '<p role="status">Checking sign-in…</p>',
    '<noscript>Turn on JavaScript to sign in and revise.</noscript>',
    '<a href="/index.html">Home</a> · <a href="/login.html">Sign in</a>',
    '</main></body></html>', ''
  ].join('\n');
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
    // Results and markbooks need topic headings, never Slides locations.
    const { units } = JSON.parse(await read('data/gcse-course.json'));
    const titles = units.map(({title,topics}) => ({title,topics:topics.map(({title,file}) => ({title,file}))}));
    await put(dest, 'data/gcse-course.json', JSON.stringify({ units:titles }));
  }
  for (const page of pages) {
    const html = await read(page);
    await put(dest, page, isPublic ? shell(html) : lesson(page, html));
  }
  console.log('Prepared', pages.length, isPublic ? 'revision entry pages' : 'protected revision pages');
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const mode = process.argv[2];
  await pack(mode, mode === 'worker' ? join(root,'backend','.revision') : process.argv[3]);
}
