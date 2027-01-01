import { createCelebration } from './game-celebration.mjs?v=1';
import { api } from './account-api.mjs?v=5';
import { onSessionChange } from './account-session.mjs?v=1';
import { newRound, startRound, fire, birdEscaped, complete, advanceFeedback, countdownNumber, flightAt, flightPlan, BIRD_KEYS } from './shoot-round.mjs?v=4';
import { LENGTH, SPARES } from './shoot-1-1.mjs';
import { bird, icon } from './shoot-art.mjs';

const launch = document.querySelector('.shoot-launch');
const game = document.getElementById('shoot-game');
const routes = window.CSRRoutes;
const celebration = createCelebration(game);
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const find = selector => game.querySelector(selector);
const make = (tag, cls, text) => {
  const node = document.createElement(tag);
  node.className = cls;
  node.textContent = text;
  return node;
};

game.innerHTML = `
  <div class="hunt-bar">
    <h2 id="shoot-title">${icon('sight')} Shoot the answer</h2>
    <div class="hunt-score">${icon('star')}<span class="hunt-sr">Score</span><span id="hunt-points"></span></div>
    <span class="hunt-spares">Spares <span id="hunt-ammo"></span></span>
    <button type="button" class="hunt-icon hunt-pause"></button>
    <button type="button" class="hunt-icon hunt-audio"></button>
    <button type="button" class="hunt-close">Close</button>
  </div>
  <div class="hunt-progress" aria-hidden="true"></div>
  <section class="hunt-question" aria-live="polite" aria-atomic="true">
    <p class="hunt-index"></p>
    <h3 id="hunt-prompt" tabindex="-1"></h3>
  </section>
  <div class="hunt-sky" role="group" aria-label="Flying answers">
    <div class="hunt-clouds" aria-hidden="true"></div>
    <div class="hunt-sun" aria-hidden="true"></div>
    <div class="hunt-flock"></div>
    <span class="hunt-countdown" role="timer" hidden></span>
    <section class="hunt-intro" aria-labelledby="hunt-how">
      <h3 id="hunt-how">How to play</h3>
      <ul id="hunt-rules">
        <li>${icon('sight')}<span>Click or tap the correct bird, or press its letter <strong>(A–E)</strong>.</span></li>
        <li>${icon('again')}<span>Wait for the right bird. It can fly past up to <strong>3 times</strong>.</span></li>
        <li>${icon('star')}<span><strong>One shot</strong> per question, plus <strong>2 spares</strong> for the whole round.</span></li>
      </ul>
      <button type="button" class="hunt-start" aria-describedby="hunt-prompt hunt-rules">${icon('play')}Start</button>
    </section>
    <button type="button" class="hunt-resume" hidden>${icon('play')} Resume</button>
  </div>
  <div class="hunt-footer">
    <div class="hunt-info" role="status" aria-atomic="true"></div>
    <button type="button" class="hunt-retry" hidden>Retry save</button>
    <button type="button" class="hunt-replay" hidden>Play again${icon('again')}</button>
  </div>`;
const sky = find('.hunt-sky'), flock = find('.hunt-flock'), info = find('.hunt-info');
const pause = find('.hunt-pause'), resume = find('.hunt-resume'), audio = find('.hunt-audio');
const intro = find('.hunt-intro'), startButton = find('.hunt-start'), footer = find('.hunt-footer');
const replay = find('.hunt-replay'), retry = find('.hunt-retry'), title = find('#hunt-prompt');
const countdown = find('.hunt-countdown');
const score = find('#hunt-points'), ammo = find('#hunt-ammo'), progress = find('.hunt-progress');
const sound = window.CSRTutorialTypingSound.createTypingSound({
  createContext: () => new AudioContext(),
  includeCheer: true,
  baseUrl: new URL('./tutorial-sounds/', import.meta.url),
  isVisible: () => game.open && !document.hidden && !paused
});
let round, targets, frame, previous, elapsed, paused, lastShot, account, saving;

function control(button, glyph, label) {
  button.innerHTML = icon(glyph);
  button.setAttribute('aria-label', label);
  button.title = label;
}
function showSound() {
  control(audio, sound.enabled ? 'on' : 'off', sound.enabled ? 'Mute sound' : 'Turn sound on');
}
function updateScore() {
  score.textContent = round.score + ' / ' + LENGTH;
  ammo.setAttribute('aria-label', round.spares + ' of ' + SPARES + ' spare bullets left');
  ammo.replaceChildren(...Array.from({ length: SPARES }, (_, i) =>
    make('i', i < round.spares ? 'loaded' : 'spent', '')));
}
function stop() {
  cancelAnimationFrame(frame);
  previous = null;
}
function setPaused(value) {
  stop();
  paused = round.started && value;
  sky.classList.toggle('paused', paused);
  resume.hidden = !paused;
  control(pause, paused ? 'play' : 'pause', paused ? 'Resume game' : 'Pause game');
  if (paused) sound.stop();
  if (targets) for (const item of targets) item.el.disabled = paused || item.hit || !!round.outcome;
  if (round.started && !paused && game.open && !complete(round)) animate();
}
function togglePause() {
  if (!round.started || complete(round)) return;
  setPaused(!paused);
  (paused ? resume : pause).focus({ preventScroll: true });
}

function measure() {
  if (!game.open || !targets) return;
  const height = flock.clientHeight / targets.length;
  const width = flock.clientWidth;
  sky.classList.toggle('short', height < 46);
  flock.style.setProperty('--lane', height + 'px');
  for (const [i, item] of targets.entries()) {
    item.region.style.top = height * i + 'px';
    item.width = width;
    item.height = height;
  }
  for (const item of targets) item.size = item.el.offsetWidth;
  position();
}

function position() {
  for (const [i, item] of targets.entries()) {
    if (item.hit) continue;
    const flight = flightAt(item.plan, elapsed);
    const visible = flight.visible && !flight.gone;
    item.el.style.visibility = visible ? '' : 'hidden';
    if (!visible) {
      item.active = false;
      if (flight.gone && item.choice === question().answer && !round.outcome) {
        birdEscaped(round);
        sound.cue('escape');
        reveal();
        return;
      }
      continue;
    }
    // With reduced motion the same opportunities are shown as still targets.
    const distance = item.width + item.size;
    const x = reduced.matches ? (item.width - item.size) * [0.19,0.74,0.39,0.85,0.12][i] :
      flight.x * distance - item.size;
    const y = reduced.matches ? 0 : Math.sin(elapsed / 640 + i * 2) * item.height * .066;
    item.active = x + item.size > 0 && x < item.width;
    item.el.classList.toggle('west', !flight.east);
    item.el.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0)';
    item.el.tabIndex = item.active && !round.outcome && !paused ? 0 : -1;
  }
}
function animate(now = performance.now()) {
  if (!game.open || !round?.started || paused || document.hidden || complete(round)) return;
  const delta = previous === null ? 0 : Math.max(0, now - previous);
  previous = now;
  if (round.outcome) {
    if (advanceFeedback(round, delta)) return present();
    showCountdown();
  } else {
    elapsed += Math.min(100, delta);
    position();
  }
  if (!complete(round)) frame = requestAnimationFrame(animate);
}
function question() { return round.questions[round.index]; }
function makeTarget(choice, i) {
  const key = BIRD_KEYS[i];
  const region = make('div', 'hunt-lane', '');
  const el = make('button', 'hunt-target bird-' + i, '');
  el.type = 'button';
  el.innerHTML = `<span class="hunt-carrier">${bird}<span class="hunt-banner"><kbd>${key}</kbd><span></span></span></span>`;
  el.querySelector('.hunt-banner span').textContent = choice;
  el.setAttribute('aria-label', key + '. ' + choice);
  el.setAttribute('aria-keyshortcuts', key);
  const target = { region, el, choice, plan: flightPlan(i, round.index), hit: false };
  el.addEventListener('click', event => {
    event.stopPropagation();
    shoot(target);
  });
  region.append(el);
  return target;
}

function present() {
  stop();
  sound.stop();
  elapsed = 0;
  lastShot = -Infinity;
  footer.hidden = countdown.hidden = replay.hidden = retry.hidden = true;
  sky.classList.remove('resolved');
  pause.disabled = false;
  find('.hunt-index').textContent = '1.1  /  Question ' + (round.index + 1) + ' of ' + LENGTH;
  title.replaceChildren(...question().prompt.split('`').map((s,i) =>
    i % 2 ? make('code','',s) : document.createTextNode(s)));
  info.className = 'hunt-info';
  info.replaceChildren();
  updateScore();
  if (!round.started) {
    targets = null;
    flock.replaceChildren();
    intro.hidden = false;
    pause.hidden = true;
    setPaused(false);
    startButton.focus({ preventScroll: true });
    return;
  }
  releaseBirds();
}
function releaseBirds() {
  intro.hidden = true;
  pause.hidden = false;
  targets = question().options.map(makeTarget);
  flock.replaceChildren(...targets.map(item => item.region));
  measure();
  setPaused(false);
  title.focus({ preventScroll: true });
}
function showCountdown() {
  const number = countdownNumber(round);
  if (!number || (!countdown.hidden && countdown.textContent === String(number))) return;
  countdown.textContent = String(number);
  countdown.setAttribute('aria-label', 'Next question in ' + number + (number === 1 ? ' second' : ' seconds'));
  countdown.hidden = false;
  sound.cue('tick');
}
function reveal() {
  // Keep the same animation clock for flights and feedback. Pause and Close stop both.
  previous = null;
  const correct = round.outcome === 'correct';
  const final = complete(round);
  const q = question();
  sky.classList.add('resolved');
  footer.hidden = false;
  pause.disabled = final;
  for (const item of targets) {
    item.el.disabled = true;
    item.el.classList.toggle('solution', item.choice === q.answer);
  }
  progress.children[round.index].className = correct ? 'won' : 'lost';
  info.className = 'hunt-info ' + (correct ? 'won' : 'lost');
  const lead = correct ? 'Correct! ' : round.outcome === 'escaped' ? 'It got away. ' : 'Answer: ';
  const line = make('strong', '', lead + q.answer + '.');
  info.replaceChildren(line, document.createTextNode(' ' + q.why));
  if (final) {
    find('.hunt-index').textContent = 'Round complete · ' + round.score + ' out of ' + LENGTH;
    title.textContent = Math.round(round.score * 100 / LENGTH) + '%';
    game.classList.add('finished');
    replay.hidden = false;
    replay.focus({ preventScroll: true });
    void save(round);
  }
}

function shoot(target) {
  if (paused || document.hidden || round.outcome || !game.open || performance.now() - lastShot < 380) return;
  if (target && (!target.active || target.hit)) return;
  if (!fire(round, target?.choice ?? null)) return;
  lastShot = performance.now();
  if (target) {
    target.hit = true;
    target.el.disabled = true;
    target.el.classList.add('falling');
  }
  updateScore();
  const won = complete(round) && celebration.finish(round, round.score, LENGTH);
  void sound.answer(round.outcome === 'correct', won);
  if (round.outcome) return reveal();
  footer.hidden = false;
  info.className = 'hunt-info lost';
  info.replaceChildren(make('strong', '', target ? 'Wrong bird.' : 'Missed!'),
    document.createTextNode(' Try again with a spare before the correct bird flies away.'));
}

async function save(attempt) {
  // Retry uses this same gate. A last question with a retry left is still in play.
  if (!game.open || !attempt || attempt !== round || !complete(attempt) || saving) return;
  const status = make('span', 'hunt-save', 'Checking score…');
  info.querySelector('.hunt-save')?.remove();
  info.append(status);
  retry.hidden = true;
  saving = true;
  try {
    const visit = account;
    if (!visit || visit !== routes.visit()) throw new Error('signed_out');
    const result = await api('/activities/shoot/complete', { visit, answers: attempt.answers });
    status.textContent = result.saved ? 'Saved to My results' : 'Practice round';
  } catch {
    if (round === attempt && game.open) {
      status.textContent = 'Score not saved';
      retry.hidden = false;
    }
  } finally {
    if (round === attempt) saving = false;
  }
}

function prepareRound() {
  celebration.clear();
  game.classList.remove('finished');
  saving = false;
  round = newRound();
  // The authenticated page establishes its visit before the game loads.
  account = routes.visit();
  progress.replaceChildren(...round.questions.map(() => make('i','','')));
  showSound();
  present();
}
function open() {
  game.showModal();
  prepareRound();
}
function end() {
  stop();
  sound.stop();
  round = account = targets = null;
  flock.replaceChildren();
  progress.replaceChildren();
  info.replaceChildren();
  countdown.hidden = footer.hidden = retry.hidden = replay.hidden = true;
  sky.querySelectorAll('.hunt-mark').forEach(mark => mark.remove());
}
const openGame = routes.dialog(game, 'shoot-the-answer', open);
launch.addEventListener('click', openGame);
game.addEventListener('close', () => { if (!game.open) end(); });
find('.hunt-close').addEventListener('click', () => game.close());
pause.addEventListener('click', togglePause);
resume.addEventListener('click', togglePause);
audio.addEventListener('click', () => { sound.setEnabled(!sound.enabled); showSound(); });
startButton.addEventListener('click', () => {
  if (!game.open || document.hidden || !startRound(round)) return;
  void sound.unlock();
  releaseBirds();
});
replay.addEventListener('click', prepareRound);
retry.addEventListener('click', () => void save(round));
sky.addEventListener('click', event => {
  if (!round.started || paused || round.outcome || event.target.closest('button')) return;
  const box = sky.getBoundingClientRect();
  const mark = make('i', 'hunt-mark', '');
  mark.style.left = event.clientX - box.left + 'px';
  mark.style.top = event.clientY - box.top + 'px';
  sky.append(mark);
  setTimeout(() => mark.remove(), 340);
  shoot(null);
});
game.addEventListener('keydown', event => {
  if (!round?.started || event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
  const index = BIRD_KEYS.indexOf(event.key.toUpperCase());
  if (index !== -1) {
    event.preventDefault();
    shoot(targets[index]);
  } else if (event.key.toLowerCase() === 'p') togglePause();
});
new ResizeObserver(measure).observe(sky);
onSessionChange(() => { if (game.open) game.close(); });
document.addEventListener('visibilitychange', () => {
  if (!game.open || !round?.started || !document.hidden) return;
  sound.stop();
  if (!complete(round)) setPaused(true);
});
// A tab switch pauses play. Leaving the page discards an unfinished round
// even when the browser later restores the document from its back/forward cache.
window.addEventListener('pagehide', () => {
  if (round && !complete(round)) end();
  sound.dispose();
});
window.addEventListener('pageshow', event => {
  if (event.persisted && game.open && !round) prepareRound();
});
