import { api } from './account-api.mjs?v=5';
import { onSessionChange } from './account-session.mjs?v=1';
import { createCelebration } from './game-celebration.mjs?v=1';
import { icon } from './shoot-art.mjs';
import { SIZE, TOTAL, newWordsearch, findWord, line } from './wordsearch-round.mjs';

const game = document.getElementById('wordsearch-game');
const routes = window.CSRRoutes;
const celebration = createCelebration(game);
const sound = window.CSRTutorialTypingSound.createTypingSound({
  createContext: () => new AudioContext(), includeCheer:true,
  baseUrl:new URL('./tutorial-sounds/',import.meta.url),
  isVisible: () => game.open && !document.hidden
});

game.innerHTML = `
  <header class="ws-header">
    <h2 id="wordsearch-title"><svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><rect x="3" y="3" width="24" height="24" rx="1"/><path d="M8 8h2m4 0h2m4 0h2M8 14h2m-2 6h2"/><circle cx="19" cy="19" r="6"/><path d="m23.5 23.5 6 6"/></svg>Wordsearch</h2>
    <strong class="ws-count"></strong>
    <button class="ws-mute" type="button"></button>
    <button class="ws-close" type="button">Close</button>
  </header>
  <div class="ws-work">
    <div class="ws-paper">
      <div class="ws-board" role="group" aria-label="Wordsearch grid" aria-describedby="ws-help">
        <svg aria-hidden="true" viewBox="0 0 ${SIZE*10} ${SIZE*10}"></svg>
      </div>
    </div>
    <section class="ws-clues" aria-label="Clues">
      <div class="ws-heading"><h3>Clues</h3><span>Across, down or diagonally</span></div>
      <ol></ol>
      <div class="ws-picker" role="group" aria-label="Choose a clue"></div>
    </section>
  </div>
  <footer class="ws-footer">
    <div role="status" aria-atomic="true"><span class="ws-message"></span> <span class="ws-save"></span></div>
    <button class="ws-submit" type="button">Save and submit</button>
    <button class="ws-retry" type="button" hidden>Retry save</button>
    <button class="ws-again" type="button" hidden>Play again</button>
  </footer>
  <span id="ws-help">Use the arrow keys to move. Press Enter or Space at each end of a word. Escape cancels a selection.</span>`;

const get = name => game.querySelector('.ws-' + name);
const board = get('board'), overlay = board.querySelector('svg');
const list = game.querySelector('ol'), picker = get('picker');
const mute = get('mute'), submit = get('submit'), again = get('again'), retry = get('retry');
const message = get('message'), status = get('save');
const hint = 'Drag over a word or tap its first and last letters.';
const colours = ['#65eee0','#ffe766','#c1f76a','#ffad63','#98d8ff','#ffc0df','#c8bbff','#83efad'];
let round, previous, visit, cells, active, cursor, anchor, gesture, preview;
board.style.setProperty('--size',SIZE);

function showSound() {
  mute.innerHTML = icon(sound.enabled ? 'on' : 'off');
  mute.title = sound.enabled ? 'Mute sound' : 'Turn sound on';
  mute.setAttribute('aria-label',mute.title);
}

function showClues() {
  get('count').textContent = round.paths.length + ' / ' + TOTAL + ' found';
  round.words.forEach((word,i) => {
    const row = list.children[i], button = picker.children[i];
    const colour = colours[i];
    row.classList.toggle('ws-active', i === active);
    row.classList.toggle('ws-found', !!word.found);
    row.style.setProperty('--marker',colour);
    row.firstChild.textContent = word.found ? '✓' : i+1;
    row.querySelector('strong').textContent = word.found ? word.answer + ' · ' : '';
    row.lastChild.textContent = word.found ? '' : '(' + word.answer.length + ')';
    button.textContent = word.found ? '✓' : i+1;
    button.setAttribute('aria-pressed',String(i === active));
    button.setAttribute('aria-label','Clue ' + (i+1) + (word.found ? ', found' : ''));
    button.style.background = word.found ? colour : '';
  });
}

function marker(start,end,colour) {
  const mark = document.createElementNS(overlay.namespaceURI,'line');
  for (const [n,suffix] of [[start,1],[end,2]]) {
    mark.setAttribute('x'+suffix, n % SIZE * 10 + 5);
    mark.setAttribute('y'+suffix, Math.floor(n / SIZE)*10 + 5);
  }
  mark.setAttribute('stroke',colour);
  overlay.append(mark);
  return mark;
}

function clearSelection() {
  preview?.remove();
  preview = gesture = anchor = null;
}

function highlight(end) {
  preview?.remove();
  const path = line(anchor,end);
  preview = marker(anchor,path.length ? end : anchor,'#ffdc19');
}

function focusCell(n, focus = false) {
  cells[cursor].tabIndex = -1;
  cursor = n;
  cells[n].tabIndex = 0;
  if (focus) cells[n].focus({preventScroll:true});
}

function select(n) {
  if (!round || round.done) return;
  focusCell(n);
  if (anchor == null) {
    anchor = n;
    highlight(n);
    message.textContent = 'Select the other end of the word.';
    return;
  }
  const start = anchor;
  clearSelection();
  if (start === n) {
    message.textContent = hint;
    return;
  }
  const result = findWord(round,start,n);
  if (result !== 'found') {
    message.textContent = result === 'repeat' ? 'Already found. Try another clue.' :
      line(start,n).length ? 'That’s not one of the keywords. Try again.' : 'Select a straight line.';
    if (result === 'miss') void sound.answer(false);
    return;
  }
  const i = round.words.findIndex(w => w.start === start && w.end === n || w.start === n && w.end === start);
  const word = round.words[i];
  marker(start,n,colours[i]);
  for (const pos of line(start,n)) cells[pos].setAttribute('aria-pressed','true');
  if (round.words[active].found) {
    const next = round.words.findIndex(w => !w.found);
    if (next !== -1) active = next;
  }
  showClues();
  if (round.paths.length === TOTAL) finish();
  else {
    message.textContent = word.answer + ' found! ' + (TOTAL - round.paths.length) + ' to go.';
    void sound.answer(true);
  }
}

function squareAt(event) {
  const box = board.getBoundingClientRect();
  const x = Math.floor(SIZE * (event.clientX-box.left) / box.width);
  const y = Math.floor(SIZE * (event.clientY-box.top) / box.height);
  return x >= 0 && x < SIZE && y >= 0 && y < SIZE ? y*SIZE + x : null;
}

// One gesture can span a word, or two separate taps can mark its ends.
board.addEventListener('pointerdown',event => {
  if (!round || round.done || !event.isPrimary || event.button !== 0) return;
  const n = squareAt(event);
  if (n == null) return;
  event.preventDefault();
  board.setPointerCapture(event.pointerId);
  gesture = { id:event.pointerId, start:n, prior:anchor };
  if (anchor == null) anchor = n;
  focusCell(n,true);
  highlight(n);
  if (sound.enabled) void sound.unlock();
});
board.addEventListener('pointermove',event => {
  if (gesture?.id !== event.pointerId) return;
  const n = squareAt(event);
  if (n != null) highlight(n);
});
board.addEventListener('pointerup',event => {
  if (gesture?.id !== event.pointerId) return;
  const n = squareAt(event), { start, prior } = gesture;
  clearSelection();
  if (n == null) { message.textContent = hint; return; }
  anchor = n === start ? prior : prior ?? start;
  select(n);
});
board.addEventListener('lostpointercapture',event => {
  if (gesture?.id === event.pointerId) { clearSelection(); message.textContent = hint; }
});
board.addEventListener('keydown',event => {
  if (!round || round.done) return;
  const x=cursor%SIZE, y=Math.floor(cursor/SIZE);
  const moves = {ArrowRight:x<SIZE-1?1:0, ArrowLeft:x>0?-1:0, ArrowDown:y<SIZE-1?SIZE:0, ArrowUp:y>0?-SIZE:0};
  if (!Object.hasOwn(moves,event.key)) return;
  event.preventDefault();
  focusCell(cursor + moves[event.key],true);
  if (anchor != null) highlight(cursor);
});
game.addEventListener('cancel',event => {
  if (anchor == null) return;
  event.preventDefault();
  clearSelection();
  message.textContent = hint;
});

async function save(attempt) {
  if (attempt !== round || !attempt?.done || attempt.saving) return;
  attempt.saving = true;
  retry.hidden = true;
  status.textContent = 'Saving…';
  try {
    if (!visit || visit !== routes.visit()) throw new Error('signed_out');
    const {seed,paths} = attempt;
    const result = await api('/activities/wordsearch/complete',{visit,answers:{seed,paths}});
    if (attempt === round) status.textContent = result.saved ? 'Saved to My results' : 'Practice round';
  } catch {
    if (attempt !== round) return;
    status.textContent = 'Score not saved';
    retry.hidden = false;
  } finally { attempt.saving = false; }
}

function finish() {
  if (!round || round.done) return;
  clearSelection();
  round.done = true;
  const score = round.paths.length;
  message.textContent = (score === TOTAL ? 'All words found! ' : score + ' of ' + TOTAL + ' found · ') +
    Math.round(score*100/TOTAL) + '%';
  board.inert = true;
  submit.hidden = true;
  again.hidden = false;
  again.focus({preventScroll:true});
  if (score === TOTAL) void sound.answer(true,celebration.finish(round,score,TOTAL));
  else sound.stop();
  void save(round);
}

function clear() {
  celebration.clear();
  sound.stop();
  clearSelection();
  round = visit = null;
  board.replaceChildren(overlay);
  overlay.replaceChildren();
  list.replaceChildren();
  picker.replaceChildren();
  status.textContent = '';
}

function prepare() {
  clear();
  round = newWordsearch(previous);
  previous = round.seed;
  visit = routes.visit();
  active = cursor = 0;
  board.inert = false;
  retry.hidden = again.hidden = true;
  submit.hidden = false;
  message.textContent = hint;
  cells = round.letters.map((letter,n) => {
    const cell = document.createElement('button');
    cell.type = 'button';
    cell.tabIndex = n ? -1 : 0;
    cell.textContent = letter;
    cell.setAttribute('aria-label',letter + ', row ' + (Math.floor(n/SIZE)+1) + ', column ' + (n%SIZE+1));
    cell.setAttribute('aria-pressed','false');
    // Keyboard and assistive activations have no pointer click count.
    cell.addEventListener('click',event => { if (!event.detail) select(n); });
    board.append(cell);
    return cell;
  });
  round.words.forEach(({clue},i) => {
    const row = document.createElement('li');
    row.innerHTML = '<b></b><span><strong></strong></span><small></small>';
    row.querySelector('span').append(clue);
    list.append(row);
    const button = document.createElement('button');
    button.type = 'button';
    button.addEventListener('click',() => { active = i; showClues(); });
    picker.append(button);
  });
  showSound();
  showClues();
  cells[0].focus({preventScroll:true});
}

const openGame = routes.dialog(game,'wordsearch',() => { game.showModal(); prepare(); });
document.querySelector('.wordsearch-launch').addEventListener('click',openGame);
get('close').addEventListener('click',() => game.close());
mute.addEventListener('click',() => { sound.setEnabled(!sound.enabled); showSound(); });
submit.addEventListener('click',finish);
retry.addEventListener('click',() => void save(round));
again.addEventListener('click',prepare);
game.addEventListener('close',() => { if (!game.open) clear(); });
document.addEventListener('visibilitychange',() => {
  if (document.hidden) { sound.stop(); clearSelection(); }
});
onSessionChange(() => { if (game.open) game.close(); });
window.addEventListener('pagehide',() => { clear(); sound.dispose(); });
