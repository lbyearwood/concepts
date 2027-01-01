import { createCelebration } from './game-celebration.mjs?v=1';
import { api } from './account-api.mjs?v=5';
import { onSessionChange } from './account-session.mjs?v=1';
import { SIZE, LIVES, deal, face, flip, finished, selectable } from './match-round.mjs';
import { icon } from './shoot-art.mjs';

const game = document.getElementById('match-game');
const routes = window.CSRRoutes;
const celebration = createCelebration(game);
const find = selector => game.querySelector(selector);
const heart = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21 3 12C-3 5 6-1 12 6c6-7 15-1 9 6Z"/></svg>';
game.innerHTML = `
  <header class="match-bar">
    <h2 id="match-title"><svg viewBox="0 0 32 32" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round"><path d="M4 9h14v20H4zM14 3h14v20h-6M8 16h6m-3-3v6M19 9h5m-5 4h5m-5 4h5"/></svg>Mix and Match</h2>
    <span class="match-count"></span>
    <span class="match-lives"><span></span>${heart.repeat(LIVES)}</span>
    <button type="button" class="match-sound"></button>
    <button type="button" class="match-close">Close</button>
  </header>
  <div class="match-strip">
    <div role="status" aria-atomic="true"><span class="match-note"></span> <span class="match-save"></span></div>
    <button type="button" class="match-retry" hidden>Retry save</button>
    <button type="button" class="match-again" hidden>Play again</button>
  </div>
  <ul class="match-board" aria-label="Flip cards"></ul>`;

const board = find('.match-board'), mute = find('.match-sound');
const note = find('.match-note'), lives = find('.match-lives'), again = find('.match-again');
const saveStatus = find('.match-save'), retry = find('.match-retry');
const sound = window.CSRTutorialTypingSound.createTypingSound({
  createContext: () => new AudioContext(),
  includeCheer: true,
  baseUrl: new URL('./tutorial-sounds/', import.meta.url),
  isVisible: () => game.open && !document.hidden
});
let cards, round, previous, timer, visit, feedbackTimer, soundTurn = 0;

function showSound() {
  mute.innerHTML = icon(sound.enabled ? 'on' : 'off');
  mute.title = sound.enabled ? 'Mute sound' : 'Turn sound on';
  mute.setAttribute('aria-label', mute.title);
}

function quiet() {
  ++soundTurn;
  clearTimeout(feedbackTimer);
  sound.stop();
}

function playSound(outcome, won) {
  quiet();
  if (!sound.enabled) return;
  const turn = soundTurn;
  void sound.unlock().then(ready => {
    if (turn !== soundTurn) return;
    if (!ready) return showSound();
    sound.cue('flip');
    if (outcome === 'match' || outcome === 'miss') {
      feedbackTimer = setTimeout(() => void sound.answer(outcome === 'match', won), 165);
    }
  });
}

function makeCard(i) {
  const item = document.createElement('li');
  const card = document.createElement('button');
  card.type = 'button';
  card.className = 'match-card';
  card.setAttribute('aria-label', 'Flip');
  card.innerHTML = '<span class="match-turn" aria-hidden="true">' +
    '<span class="match-back"><b>Flip</b></span><span class="match-face"></span></span>';
  card.addEventListener('click', event => play(i, event.detail === 0));
  item.append(card);
  board.append(item);
  return card;
}

function show(i, state) {
  const card = cards[i], { text } = face(round, i);
  card.className = 'match-card up ' + state;
  card.querySelector('.match-face').textContent = text;
  card.setAttribute('aria-label', text + (state === 'paired' ? ' Matched' : ''));
}

function cover(i) {
  cards[i].className = 'match-card';
  cards[i].setAttribute('aria-label', 'Flip');
  cards[i].querySelector('.match-face').textContent = '';
}

function controls() {
  find('.match-count').textContent = 'Pairs ' + round.matched.size + '/' + SIZE;
  lives.firstElementChild.textContent = round.lives + (round.lives === 1 ? ' life' : ' lives');
  lives.querySelectorAll('svg').forEach((svg, i) => svg.classList.toggle('lost', i >= round.lives));
  cards.forEach((card, i) => {
    const enabled = !timer && selectable(round, i);
    card.setAttribute('aria-disabled', String(!enabled));
    card.tabIndex = enabled ? 0 : -1;
  });
}

function play(i, keyboard) {
  if (timer || !round || !game.open || document.hidden) return;
  const first = round.first;
  const outcome = flip(round, i);
  if (!outcome) return;
  const won = finished(round) && celebration.finish(round, round.matched.size, SIZE);
  playSound(outcome, won);
  if (outcome === 'first') {
    show(i, 'chosen');
    note.textContent = 'Flip another card to find its match.';
  } else {
    const match = outcome === 'match';
    for (const pos of [first, i]) show(pos, match ? 'paired' : 'missed');
    if (finished(round)) {
      controls();
      const points = round.matched.size;
      const result = Math.round(100 * points / SIZE) + '%';
      note.textContent = round.lives ? 'All pairs matched! ' + result : 'Out of lives. ' + points + '/' + SIZE + ' pairs (' + result + ').';
      again.hidden = false;
      again.focus();
      void save(round);
      return;
    }
    if (match) {
      const left = SIZE - round.matched.size;
      note.textContent = 'That’s a match! ' + left + (left === 1 ? ' pair left.' : ' pairs left.');
    } else {
      note.textContent = outcome === 'miss'
        ? 'You’ve seen both halves of that pair. One life lost. ' + round.lives + (round.lives === 1 ? ' life left.' : ' lives left.')
        : 'No match. You hadn’t seen both halves of that pair yet, so you keep your lives.';
      timer = setTimeout(() => {
        timer = null;
        cover(first);
        cover(i);
        controls();
      }, 1800);
    }
  }
  controls();
  if (keyboard && !timer) {
    const order = [...cards.slice(i + 1), ...cards.slice(0, i)];
    order.find(card => card.tabIndex === 0)?.focus();
  }
}

async function save(attempt) {
  if (!attempt || !finished(attempt)) return;
  retry.hidden = true;
  saveStatus.textContent = 'Saving…';
  try {
    if (!visit || visit !== routes.visit()) throw new Error('signed_out');
    const { board, turns } = attempt;
    const result = await api('/activities/mix-match/complete', { visit, answers: { board, turns } });
    if (round === attempt) saveStatus.textContent = result.saved ? 'Saved to My results' : 'Practice round';
  } catch {
    if (round !== attempt) return;
    saveStatus.textContent = 'Score not saved';
    retry.hidden = false;
  }
}

function clear() {
  celebration.clear();
  quiet();
  clearTimeout(timer);
  round = timer = visit = cards = null;
  board.replaceChildren();
  note.textContent = saveStatus.textContent = '';
  again.hidden = retry.hidden = true;
}

function prepare() {
  clear();
  round = deal(previous);
  previous = round.board;
  visit = routes.visit();
  note.textContent = 'Match each keyword to its description. A mistake only costs a life once you’ve seen both cards in that pair.';
  cards = round.board.map((_, i) => makeCard(i));
  controls();
  showSound();
  cards[0].focus();
}

const openGame = routes.dialog(game, 'mix-match', () => { game.showModal(); prepare(); });
document.querySelector('.match-launch').addEventListener('click', openGame);
find('.match-close').addEventListener('click', () => game.close());
game.addEventListener('close', () => { if (!game.open) clear(); });
again.addEventListener('click', prepare);
retry.addEventListener('click', () => void save(round));
mute.addEventListener('click', () => {
  quiet();
  sound.setEnabled(!sound.enabled);
  showSound();
});
document.addEventListener('visibilitychange', () => { if (document.hidden) quiet(); });
onSessionChange(() => { if (game.open) game.close(); });
window.addEventListener('pagehide', () => { clear(); sound.dispose(); });
