import { api } from './account-api.mjs?v=5';
import { onSessionChange } from './account-session.mjs?v=1';
import { newRound, fire, finishQuestion, nextQuestion, flightAt, flightPlan } from './shoot-round.mjs';
import { LENGTH, SPARES } from './shoot-1-1.mjs';
import { bird, icon } from './shoot-art.mjs';

const launch = document.querySelector('.shoot-launch');
const game = document.getElementById('shoot-game');
const routes = window.CSRRoutes;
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
    <h3 tabindex="-1"></h3>
  </section>
  <div class="hunt-sky" role="group" aria-label="Flying answers">
    <div class="hunt-sun" aria-hidden="true"></div>
    <div class="hunt-flock"></div>
    <button type="button" class="hunt-resume" hidden>${icon('play')} Resume</button>
  </div>
  <div class="hunt-footer">
    <div class="hunt-info" role="status" aria-atomic="true"></div>
    <button type="button" class="hunt-retry" hidden>Retry save</button>
    <button type="button" class="hunt-next" hidden></button>
  </div>`;
const sky = find('.hunt-sky'), flock = find('.hunt-flock'), info = find('.hunt-info');
const pause = find('.hunt-pause'), resume = find('.hunt-resume'), audio = find('.hunt-audio');
const onward = find('.hunt-next'), retry = find('.hunt-retry'), title = find('h3');
const score = find('#hunt-points'), ammo = find('#hunt-ammo'), progress = find('.hunt-progress');
const sound = window.CSRTutorialTypingSound.createTypingSound({
  createContext: () => new AudioContext(),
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
  paused = value;
  sky.classList.toggle('paused', paused);
  resume.hidden = !value;
  control(pause, paused ? 'play' : 'pause', paused ? 'Resume game' : 'Pause game');
  if (paused) sound.stop();
  if (targets) for (const item of targets) item.el.disabled = paused || item.hit || !!round.outcome;
  if (!paused && game.open && !round.outcome) animate();
}
function togglePause() {
  if (round.outcome) return;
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
        finishQuestion(round, 'escaped');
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
  if (paused || document.hidden || !game.open || round.outcome) return;
  if (previous !== null) elapsed += Math.min(100, Math.max(0, now - previous));
  previous = now;
  position();
  if (!round.outcome) frame = requestAnimationFrame(animate);
}
function question() { return round.questions[round.index]; }
function makeTarget(choice, i) {
  const region = make('div', 'hunt-lane', '');
  const el = make('button', 'hunt-target bird-' + i, '');
  el.type = 'button';
  el.innerHTML = `<span class="hunt-carrier">${bird}<span class="hunt-banner"><kbd>${i + 1}</kbd><span></span></span></span>`;
  el.querySelector('.hunt-banner span').textContent = choice;
  el.setAttribute('aria-label', (i + 1) + '. ' + choice);
  el.setAttribute('aria-keyshortcuts', String(i + 1));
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
  onward.hidden = retry.hidden = true;
  sky.classList.remove('resolved');
  pause.disabled = false;
  find('.hunt-index').textContent = '1.1  /  Question ' + (round.index + 1) + ' of ' + LENGTH;
  title.replaceChildren(...question().prompt.split('`').map((s,i) =>
    i % 2 ? make('code','',s) : document.createTextNode(s)));
  info.className = 'hunt-info';
  info.innerHTML = '<strong>Tap a bird or press 1–5.</strong> <span>One shot per question, two spares for the round. Each bird flies past up to 3 times.</span>';
  targets = question().options.map(makeTarget);
  flock.replaceChildren(...targets.map(item => item.region));
  updateScore();
  measure();
  setPaused(false);
  title.focus({ preventScroll: true });
}
function action(label, glyph) {
  onward.hidden = false;
  onward.innerHTML = label + icon(glyph);
}
function reveal() {
  stop();
  const correct = round.outcome === 'correct';
  const final = round.index === LENGTH - 1;
  const q = question();
  sky.classList.add('resolved');
  pause.disabled = true;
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
    action('Play again', 'again');
    void save(round);
  } else action('Next', 'arrow');
  onward.focus({ preventScroll:true });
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
  void sound.answer(round.outcome === 'correct');
  if (round.outcome) return reveal();
  info.className = 'hunt-info lost';
  info.replaceChildren(make('strong', '', target ? 'Wrong bird.' : 'Missed!'),
    document.createTextNode(' Shoot again with a spare or skip this question.'));
  action('Skip', 'arrow');
}

async function save(attempt) {
  if (saving) return;
  const status = make('span', 'hunt-save', 'Checking score…');
  info.querySelector('.hunt-save')?.remove();
  info.append(status);
  retry.hidden = true;
  saving = true;
  try {
    const visit = await account;
    if (!visit) {
      status.textContent = 'Practice round';
      return;
    }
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

function start() {
  game.classList.remove('finished');
  saving = false;
  round = newRound();
  // Bind the round to the current visit. No account or class ID is sent.
  account = routes.visit() === undefined
    ? api('/session').then(() => routes.visit()).catch(() => null)
    : Promise.resolve(routes.visit());
  progress.replaceChildren(...round.questions.map(() => make('i','','')));
  showSound();
  present();
  void sound.unlock();
}
function open() {
  game.showModal();
  start();
}
function end() {
  stop();
  sound.stop();
  targets = null;
  flock.replaceChildren();
}
const openGame = routes.dialog(game, 'shoot-the-answer', open);
launch.addEventListener('click', openGame);
game.addEventListener('close', () => { if (!game.open) end(); });
find('.hunt-close').addEventListener('click', () => game.close());
pause.addEventListener('click', togglePause);
resume.addEventListener('click', togglePause);
audio.addEventListener('click', () => { sound.setEnabled(!sound.enabled); showSound(); });
onward.addEventListener('click', () => {
  if (!round.outcome) {
    finishQuestion(round, 'skipped');
    return reveal();
  }
  if (nextQuestion(round)) present();
  else start();
});
retry.addEventListener('click', () => void save(round));
sky.addEventListener('click', event => {
  if (paused || round.outcome || event.target.closest('button')) return;
  const box = sky.getBoundingClientRect();
  const mark = make('i', 'hunt-mark', '');
  mark.style.left = event.clientX - box.left + 'px';
  mark.style.top = event.clientY - box.top + 'px';
  sky.append(mark);
  setTimeout(() => mark.remove(), 340);
  shoot(null);
});
game.addEventListener('keydown', event => {
  if (event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
  if (/^[1-5]$/.test(event.key)) {
    event.preventDefault();
    shoot(targets[Number(event.key) - 1]);
  } else if (event.key.toLowerCase() === 'p') togglePause();
});
new ResizeObserver(measure).observe(sky);
onSessionChange(() => { if (game.open) game.close(); });
document.addEventListener('visibilitychange', () => {
  if (!game.open || !document.hidden) return;
  sound.stop();
  if (!round.outcome) setPaused(true);
});
window.addEventListener('pagehide', () => { stop(); sound.dispose(); });
window.addEventListener('pageshow', e => { if (e.persisted && game.open && !round.outcome) setPaused(true); });
