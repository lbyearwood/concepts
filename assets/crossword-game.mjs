import { api } from './account-api.mjs?v=5';
import { onSessionChange } from './account-session.mjs?v=1';
import { createCelebration } from './game-celebration.mjs?v=1';
import { icon } from './shoot-art.mjs';
import { newPuzzle, selectWord, selectSquare, typeLetters, erase, move, filled, correct, crosswordAnswers, gradeCrossword } from './crossword-round.mjs?v=2';

const game = document.getElementById('crossword-game');
const routes = window.CSRRoutes;
const celebration = createCelebration(game);
const sound = window.CSRTutorialTypingSound.createTypingSound({
  createContext: () => new AudioContext(), includeCheer: true,
  baseUrl: new URL('./tutorial-sounds/', import.meta.url),
  isVisible: () => game.open && !document.hidden
});
const find = name => game.querySelector('.cw-' + name);
const direction = word => word.direction === 'across' ? 'Across' : 'Down';
const label = word => word.number + ' ' + direction(word);
game.innerHTML = `
  <header class="cw-header">
    <h2 id="crossword-title"><svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 4h24v24H4zM4 12h24M4 20h24M12 4v24M20 4v24"/><path fill="currentColor" d="M4 4h8v8H4zM20 12h8v8h-8zM12 20h8v8h-8z"/></svg>Crossword</h2>
    <span class="cw-progress"></span>
    <button class="cw-mute" type="button"></button>
    <button class="cw-close" type="button">Close</button>
  </header>
  <div class="cw-work">
    <div class="cw-paper">
      <div class="cw-board" role="group" aria-label="Crossword grid">
        <input class="cw-input" type="text" inputmode="text" enterkeyhint="next"
          autocomplete="off" autocorrect="off" autocapitalize="characters" spellcheck="false"
          aria-label="Crossword answer" aria-describedby="cw-description">
      </div>
    </div>
    <section class="cw-clues" aria-label="Clues">
      <div class="cw-picker">
        <button class="cw-prev" type="button" aria-label="Previous clue">${icon('arrow')}</button>
        <button class="cw-current" type="button"><b></b><span></span></button>
        <button class="cw-next" type="button" aria-label="Next clue">${icon('arrow')}</button>
      </div>
      <div class="cw-group"><h3>${icon('arrow')}Across</h3><div class="cw-across"></div></div>
      <div class="cw-group"><h3>${icon('arrow')}Down</h3><div class="cw-down"></div></div>
    </section>
  </div>
  <footer class="cw-footer">
    <div role="status" aria-atomic="true"><span class="cw-note"></span> <span class="cw-save"></span></div>
    <button class="cw-retry" type="button" hidden>Retry save</button>
    <button class="cw-check" type="button">Save and exit</button>
    <button class="cw-again" type="button" hidden>Play again</button>
  </footer>
  <span class="cw-sr" id="cw-description" aria-live="polite"></span>`;

const board = find('board'), input = find('input'), active = find('current');
const check = find('check'), again = find('again'), retry = find('retry');
const mute = find('mute'), note = find('note'), status = find('save');
const launch = document.querySelector('.crossword-launch');
const description = launch.querySelector('.activity-card-description');
const descriptionText = description.textContent;
description.setAttribute('role', 'status');
let round, previous, visit, squares, buttons, composing, receiptTimer;
const current = () => round.words[round.word];
const complete = () => round.letters.every(Boolean);

function showSound() {
  mute.innerHTML = icon(sound.enabled ? 'on' : 'off');
  mute.title = sound.enabled ? 'Mute sound' : 'Turn sound on';
  mute.setAttribute('aria-label', mute.title);
}
function unlock() {
  if (sound.enabled) void sound.unlock().then(showSound);
}

// A single attached input keeps the same keyboard and focus across letters.
// A leading space lets a phone send Backspace even on a fresh square.
function prime() {
  input.value = ' ';
  input.setSelectionRange(1, 1);
}
function focusEntry() {
  if (round.result) return;
  input.focus({ preventScroll:true });
  prime();
  unlock();
}

function render() {
  const word = current(), done = !!round.result;
  const count = round.words.filter(w => filled(round, w)).length;
  find('progress').textContent = done ? round.result.score + ' / ' + round.words.length :
    count + ' / ' + round.words.length + ' filled';
  active.querySelector('b').textContent = label(word) + ' (' + word.squares.length + ')' +
    (done ? (correct(round, word) ? ' ✓' : ' ✕') : '');
  active.querySelector('span').textContent = word.clue;
  squares.forEach((el, i) => {
    el.lastChild.textContent = round.letters[i];
    const column = word.squares.indexOf(i);
    el.classList.toggle('cw-lit', column !== -1);
    if (column !== -1) el.style.setProperty('--place', column + 1);
    el.classList.toggle('cw-here', !done && word.squares[round.cursor] === i);
    if (done) el.classList.add(round.letters[i] === round.cells[i].letter ? 'cw-right' : 'cw-wrong');
  });
  buttons.forEach((button,i) => {
    const w = round.words[i];
    button.setAttribute('aria-current', String(i === round.word));
    const state = done ? (correct(round, w) ? 'Correct' : 'Incorrect') : filled(round, w) ? 'Filled' : '';
    button.dataset.state = state;
    button.setAttribute('aria-label', label(w) + '. ' + w.clue + ' ' + w.squares.length + ' letters. ' + state);
  });
  if (!done) {
    const full = complete();
    check.textContent = full ? 'Check answers' : 'Save and exit';
    const index = word.squares[round.cursor];
    board.style.setProperty('--length', word.squares.length);
    input.style.setProperty('--place', round.cursor + 1);
    input.style.gridArea = squares[index].style.gridArea;
    input.setAttribute('aria-label', label(word) + '. ' + word.clue);
    find('sr').textContent = label(word) + ', letter ' + (round.cursor + 1) + ' of ' + word.squares.length +
      ', ' + (round.letters[index] || 'blank') + '. ' + word.squares.map(i => round.letters[i] || '–').join(' ');
    note.textContent = full ? 'All words filled. Ready to check?' :
      round.after && filled(round, word) ? 'Choose the next clue or press Enter.' :
      'Choose a clue and type. Blanks score zero.';
  }
}

function choose(index) {
  selectWord(round, index);
  render();
  focusEntry();
}
function step(delta) { choose(round.word + delta); }

function build() {
  const {rows, cols} = round;
  board.style.setProperty('--cols', cols);
  board.style.setProperty('--rows', rows);
  squares = round.cells.map(({ x, y, number }, index) => {
    const square = document.createElement('span');
    square.className = 'cw-square';
    square.style.gridArea = (y + 1) + ' / ' + (x + 1);
    square.setAttribute('aria-hidden', 'true');
    const digit = document.createElement('small');
    digit.textContent = number || '';
    square.append(digit, document.createElement('b'));
    square.addEventListener('click', () => {
      selectSquare(round, index);
      render();
      focusEntry();
    });
    board.append(square);
    return square;
  });
  buttons = round.words.map((word, i) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.innerHTML = '<b></b><span></span><small></small>';
    button.firstChild.textContent = word.number;
    button.querySelector('span').textContent = word.clue;
    button.lastChild.textContent = '(' + word.squares.length + ')';
    button.addEventListener('click', () => choose(i));
    find(word.direction).append(button);
    return button;
  });
}

// Keep the input mounted even when the on-screen keyboard changes the viewport.
function resize() {
  if (!game.open) return;
  const view = window.visualViewport;
  game.style.setProperty('--view-height', (view?.height ?? innerHeight) + 'px');
  game.style.setProperty('--view-top', (view?.offsetTop ?? 0) + 'px');
}

function clear() {
  celebration.clear();
  sound.stop();
  round = visit = composing = null;
  board.replaceChildren(input);
  find('across').replaceChildren();
  find('down').replaceChildren();
  status.textContent = find('sr').textContent = '';
  retry.hidden = again.hidden = true;
  input.hidden = check.hidden = false;
  freezeEntry(false);
  game.classList.remove('cw-done');
}
function prepare() {
  clearReceipt();
  clear();
  round = newPuzzle(previous);
  previous = round.id;
  visit = routes.visit();
  resize();
  build();
  prime();
  render();
  showSound();
  if (matchMedia('(pointer: fine)').matches) input.focus({ preventScroll:true });
  else game.focus({ preventScroll:true });
}

function clearReceipt() {
  clearTimeout(receiptTimer);
  description.textContent = descriptionText;
}

function freezeEntry(saving) {
  find('work').inert = saving;
  check.disabled = find('close').disabled = saving;
}

async function save(attempt, exit = false) {
  if (!attempt || attempt !== round || attempt.saving) return;
  if (exit ? attempt.result || complete() : !attempt.result) return;
  attempt.saving = true;
  retry.hidden = true;
  if (exit) {
    freezeEntry(true);
    note.textContent = '';
  }
  status.textContent = 'Saving…';
  try {
    if (!visit || visit !== routes.visit()) throw new Error('signed_out');
    const answers = exit ? crosswordAnswers(attempt, true) : attempt.answers;
    const saved = await api('/activities/crossword/complete', { visit, answers });
    if (round !== attempt || !game.open) return;
    if (exit) {
      const { score, total } = saved.saved ? saved : gradeCrossword(answers);
      game.close();
      description.textContent = (saved.saved ? 'Saved' : 'Practice only') +
        ' · ' + score + '/' + total + ' (' + Math.round(score * 100 / total) + '%)';
      receiptTimer = setTimeout(clearReceipt, 8000);
    } else {
      status.textContent = saved.saved ? 'Saved to My results' : 'Practice round';
    }
  } catch {
    if (round !== attempt) return;
    status.textContent = exit ? 'Score not saved. Try again.' : 'Score not saved';
    retry.hidden = exit;
  } finally {
    attempt.saving = false;
    if (exit && round === attempt) {
      freezeEntry(false);
      if (game.open) check.focus({ preventScroll:true });
    }
  }
}

function finish() {
  if (!round || round.result || !complete()) return;
  round.answers = crosswordAnswers(round);
  round.result = gradeCrossword(round.answers);
  const {score, total} = round.result;
  const won = celebration.finish(round, score, total);
  void sound.answer(score === total, won).then(showSound);
  game.classList.add('cw-done');
  input.hidden = check.hidden = true;
  find('sr').textContent = '';
  again.hidden = false;
  note.textContent = (score === total ? 'All correct! ' : score + ' of ' + total + ' correct · ') +
    Math.round(score * 100 / total) + '%';
  render();
  again.focus({ preventScroll:true });
  void save(round);
}

input.addEventListener('keydown', event => {
  if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey || !round || round.result) return;
  const key = event.key;
  if (key === 'Enter') {
    event.preventDefault();
    if (complete()) check.focus();
    else step(event.shiftKey ? -1 : 1);
    return;
  }
  if (key === 'Backspace' || key === 'Delete') erase(round, key === 'Backspace');
  else if (['ArrowRight','ArrowLeft','ArrowDown','ArrowUp'].includes(key)) move(round, key);
  else return;
  event.preventDefault();
  prime();
  render();
});
// Some mobile keyboards send the whole composing word on every keystroke.
// Replace that provisional text rather than appending its prefix repeatedly.
function previewText(text) {
  if (!round || round.result || !composing) return;
  Object.assign(round, composing, { letters: [...composing.letters] });
  typeLetters(round, text);
  render();
}
input.addEventListener('compositionstart', () => {
  if (!round || round.result) return;
  composing = { word:round.word, cursor:round.cursor, after:round.after, letters:[...round.letters] };
});
input.addEventListener('compositionend', event => {
  previewText(event.data || '');
  composing = null;
  prime();
});
function readInput(event) {
  if (!round || round.result) return;
  if (composing) return previewText(input.value.trim());
  const kind = event.inputType || '';
  if (kind === 'deleteContentBackward' || kind === 'deleteContentForward') {
    erase(round, kind === 'deleteContentBackward');
  } else if (!kind || ['insertText','insertCompositionText','insertFromComposition'].includes(kind)) {
    const text = input.value.trim();
    typeLetters(round, text);
    if (/[a-z]/i.test(text)) { unlock(); sound.tap(text); }
  }
  prime();
  render();
}
input.addEventListener('input', readInput);
input.addEventListener('focus', prime);
find('prev').addEventListener('click', () => step(-1));
find('next').addEventListener('click', () => step(1));
active.addEventListener('click', focusEntry);
check.addEventListener('click', () => {
  if (complete()) finish();
  else void save(round, true);
});
game.addEventListener('cancel', event => {
  if (round?.saving && !round.result) event.preventDefault();
});
retry.addEventListener('click', () => void save(round));
again.addEventListener('click', prepare);
mute.addEventListener('click', () => {
  sound.setEnabled(!sound.enabled);
  showSound();
});
find('close').addEventListener('click', () => game.close());
const openGame = routes.dialog(game, 'crossword', () => { game.showModal(); prepare(); });
launch.addEventListener('click', openGame);
game.addEventListener('close', () => { if (!game.open) clear(); });
window.visualViewport?.addEventListener('resize', resize);
window.visualViewport?.addEventListener('scroll', resize);
document.addEventListener('visibilitychange', () => { if (document.hidden) sound.stop(); });
onSessionChange(() => { clearReceipt(); if (game.open) game.close(); });
window.addEventListener('pagehide', () => { clearReceipt(); clear(); sound.dispose(); });
