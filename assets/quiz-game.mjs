import { api } from './account-api.mjs?v=5';
import { onSessionChange } from './account-session.mjs?v=1';
import { createCelebration } from './game-celebration.mjs?v=1';
import { icon } from './shoot-art.mjs';
import { newQuiz, complete, describe } from './quiz-round.mjs';

const groups = JSON.parse(document.getElementById('quiz-prompts').textContent);
const game = document.getElementById('quiz-game');
const routes = window.CSRRoutes;
const celebration = createCelebration(game);
const sound = window.CSRTutorialTypingSound.createTypingSound({
  createContext: () => new AudioContext(), includeCheer:true,
  baseUrl:new URL('./tutorial-sounds/',import.meta.url),
  isVisible: () => game.open && !document.hidden
});
const instructions = {
  single:'Choose one answer', boolean:'True or false', multi:'Choose two answers',
  match:'Match the data types', blank:'Fill in the blank', number:'Calculate the result',
  scale:'Use the slider', output:'Predict the output', debug:'Fix the code', trace:'Complete the trace table'
};

game.innerHTML = `
  <header class="qz-top">
    <h2 id="quiz-title"><svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="6" cy="7" r="3"/><circle cx="6" cy="16" r="3"/><circle cx="6" cy="25" r="3"/><path d="M14 7h14M14 16h5M14 25h14m-6-10 2 2 5-6"/></svg>Quiz</h2>
    <span>1.1 Variables, constants, data types and casting</span>
    <button class="qz-mute" type="button"></button>
    <button class="qz-close" type="button">Close</button>
  </header>
  <div class="qz-strip">
    <strong class="qz-progress" role="status"></strong>
    <div class="qz-steps" role="group" aria-label="Questions"></div>
  </div>
  <div class="qz-body">
    <section class="qz-left">
      <div class="qz-question">
        <strong class="qz-type"></strong>
        <p class="qz-scenario"></p>
        <pre class="qz-code"></pre>
        <h3 class="qz-prompt" id="qz-prompt" tabindex="-1"></h3>
      </div>
    </section>
    <div class="qz-right">
      <div class="qz-answers" role="group" aria-labelledby="qz-prompt"></div>
    </div>
  </div>
  <footer class="qz-foot">
    <button type="button" class="qz-back"><span aria-hidden="true">← </span>Back</button>
    <span role="status" class="qz-status"></span>
    <button type="button" class="qz-again" hidden>Try again</button>
    <button type="button" class="qz-next"></button>
  </footer>`;
const get = name => game.querySelector('.qz-' + name);
const answers = get('answers'), status = get('status'), next = get('next'), back = get('back');
const steps = get('steps'), mute = get('mute'), again = get('again');
let attempt, previous;

function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = 'qz-' + className;
  if (text != null) node.textContent = text;
  return node;
}

function setSound() {
  mute.innerHTML = icon(sound.enabled ? 'on' : 'off');
  mute.title = sound.enabled ? 'Mute sound' : 'Turn sound on';
  mute.setAttribute('aria-label',mute.title);
}

function navigation() {
  const { questions, values, result, index, sending } = attempt;
  const firstBlank = questions.findIndex((q,i) => !complete(q,values[i]));
  const last = index === questions.length-1;
  for (const [i,button] of Array.from(steps.children).entries()) {
    const item = result?.review[i];
    const filled = complete(questions[i],values[i]);
    button.className = item ? (item.correct ? 'is-right' : 'is-wrong') : filled ? 'is-filled' : '';
    button.disabled = sending || (!result && firstBlank !== -1 && i > firstBlank);
    const state = item ? (item.correct ? 'correct' : 'incorrect') : filled ? 'answered' : 'unanswered';
    button.setAttribute('aria-label','Question ' + (i+1) + ', ' + state);
    if (i === index) button.setAttribute('aria-current','step');
    else button.removeAttribute('aria-current');
  }
  back.disabled = sending || index === 0;
  next.hidden = !!result && last;
  next.disabled = sending || !complete(questions[index],values[index]) || (last && firstBlank !== -1);
  next.textContent = sending ? 'Submitting…' : last ? 'Submit quiz' : 'Next';
  again.hidden = !result;
  answers.inert = sending;
}

function update(value) {
  const {index,questions,values} = attempt;
  values[index] = value;
  const q = questions[index];
  status.textContent = '';
  if (q.kind === 'multi' && value.length > q.count) status.textContent = 'Choose only two.';
  if (q.kind === 'number' && value && !complete(q,value)) status.textContent = 'Enter a number.';
  if (q.kind === 'trace' && value.every(v => v.trim()) && !complete(q,value))
    status.textContent = 'Enter two numbers.';
  navigation();
}

function choices(q, value) {
  const multi = q.kind === 'multi';
  answers.classList.add('qz-choices');
  answers.setAttribute('role',multi ? 'group' : 'radiogroup');
  for (const [i,option] of q.options.entries()) {
    const label = make('label','choice');
    const input = make('input');
    input.type = multi ? 'checkbox' : 'radio';
    input.name = 'choice';
    input.checked = multi ? !!value?.includes(option) : value === option;
    input.value = option;
    input.addEventListener('change',() => {
      update(multi ? Array.from(answers.querySelectorAll('input:checked'), el => el.value) : option);
    });
    const letter = make('span','letter','ABCD'[i]);
    letter.setAttribute('aria-hidden','true');
    label.append(letter,make(['debug','multi'].includes(q.kind) ? 'code' : 'span','option',option),input);
    answers.append(label);
  }
}

function textField(numeric, value) {
  const input = make('input','field');
  input.type = 'text';
  input.autocomplete = 'off';
  input.autocapitalize = 'off';
  input.spellcheck = false;
  input.maxLength = 32;
  if (numeric) input.inputMode = 'decimal';
  input.value = value ?? '';
  return input;
}

function table(q, value) {
  const matching = q.kind === 'match';
  const grid = make('table','table');
  const head = grid.createTHead().insertRow();
  for (const name of matching ? ['Value','Data type'] : ['Variable','Final value']) {
    const th = make('th','',name);
    th.scope = 'col';
    head.append(th);
  }
  const body = grid.createTBody();
  for (const [i,label] of q.labels.entries()) {
    const row = body.insertRow();
    const th = make('th','',label);
    th.scope = 'row';
    row.append(th);
    const control = matching ? make('select','field') : textField(true, value?.[i]);
    if (matching) {
      control.add(new Option('Choose…',''));
      for (const type of q.options) control.add(new Option(type,type));
      control.value = value?.[i] ?? '';
    }
    control.setAttribute('aria-label',(matching ? 'Data type for ' : 'Final value of ') + label);
    control.addEventListener(matching ? 'change' : 'input',() => {
      update(Array.from(grid.querySelectorAll('input,select'), el => el.value));
    });
    row.insertCell().append(control);
  }
  answers.append(grid);
}

function scale(q, value) {
  const input = make('input','slider');
  input.type = 'range';
  input.min = q.min;
  input.max = q.max;
  input.step = 1;
  input.value = value ?? q.min;
  input.setAttribute('aria-label','Value');
  const output = make('output','value',value ?? '–');
  const ticks = make('div','ticks');
  ticks.setAttribute('aria-hidden','true');
  for (let n=q.min;n<=q.max;n++) ticks.append(make('span','',n));
  function set() {
    output.value = input.value;
    update(input.valueAsNumber);
  }
  input.addEventListener('input',set);
  // Choosing the already-displayed minimum is a valid deliberate response.
  input.addEventListener('click',set);
  input.addEventListener('keyup',e => { if (e.key === 'Home' || e.key === 'End') set(); });
  answers.append(output,input,ticks);
}

function fields(q, value) {
  if (q.kind === 'trace' || q.kind === 'match') return table(q,value);
  if (q.kind === 'scale') return scale(q,value);
  if (q.options) return choices(q,value);
  const label = make('label','entry',q.kind === 'output' ? 'Output' : q.kind === 'blank' ? 'Missing code' : 'Answer');
  const input = textField(q.kind === 'number', value);
  input.addEventListener('input',() => update(input.value));
  label.append(input);
  answers.append(label);
  if (q.hint) {
    const hint = make('p','hint',q.hint);
    hint.id = 'qz-hint';
    input.setAttribute('aria-describedby',hint.id);
    answers.append(hint);
  }
}

function feedback(q, value, item) {
  const mark = make('strong',item.correct ? 'correct' : 'incorrect',item.correct ? '✓ Correct' : '× Incorrect');
  const line = (title, text) => {
    const row = make('div','response');
    row.append(make('strong','',title), make('span','',text));
    return row;
  };
  answers.append(mark,line('Your answer',describe(q,value)));
  if (!item.correct) answers.append(line('Correct answer',item.solution));
  answers.append(make('p','why',item.why));
}

function render(index) {
  const {questions,values,result} = attempt;
  attempt.index = index;
  const q = questions[index];
  const position = 'Question ' + (index+1) + ' of ' + questions.length;
  get('progress').textContent = result ? 'Score ' + result.score + '/' + result.total + ' · ' +
    Math.round(100*result.score/result.total) + '%' : position;
  status.textContent = result ? (result.saved ? 'Saved to My results' : 'Practice round') : '';
  get('type').textContent = result ? position : instructions[q.kind];
  get('scenario').textContent = q.context ?? '';
  get('code').textContent = q.code ?? '';
  get('prompt').textContent = q.prompt;
  get('prompt').setAttribute('aria-label',position + '. ' + q.prompt);
  answers.replaceChildren();
  answers.className = 'qz-answers';
  answers.setAttribute('role','group');
  if (result) feedback(q,values[index],result.review[index]);
  else fields(q,values[index]);
  navigation();
  get('prompt').focus({preventScroll:true});
}

async function submit(round) {
  if (round.sending || round.result || !round.visit || round.visit !== routes.visit()) {
    if (!round.sending && !round.result) status.textContent = 'Sign in again to submit.';
    return;
  }
  const entries = round.questions.map(({id},i) => ({id,value:round.values[i]}));
  if (!round.questions.every((q,i) => complete(q,entries[i].value))) return;
  round.sending = true;
  if (sound.enabled) void sound.unlock();
  navigation();
  status.textContent = '';
  try {
    const result = await api('/activities/quiz/complete',{visit:round.visit,answers:entries});
    if (round !== attempt || !game.open || round.visit !== routes.visit()) return;
    if (result.review?.length !== entries.length) throw new Error('Invalid response');
    round.sending = false;
    round.result = result;
    render(Math.max(0,result.review.findIndex(item => !item.correct)));
    if (celebration.finish(round,result.score,result.total)) void sound.answer(true,true);
  } catch {
    if (round !== attempt || !game.open) return;
    round.sending = false;
    navigation();
    status.textContent = routes.visit() ? 'Not saved. Try again.' : 'Please sign in again.';
    next.focus();
  }
}

function start() {
  celebration.clear();
  sound.stop();
  const questions = newQuiz(groups,previous);
  previous = questions;
  attempt = { questions, visit:routes.visit(), values:[], sending:false };
  steps.replaceChildren();
  questions.forEach((_,i) => {
    const button = make('button','',i+1);
    button.type = 'button';
    button.addEventListener('click',() => render(i));
    steps.append(button);
  });
  setSound();
  render(0);
}

function clear() {
  sound.stop();
  celebration.clear();
  attempt = null;
  answers.replaceChildren();
  steps.replaceChildren();
  status.textContent = '';
}

const openQuiz = routes.dialog(game,'quiz',() => { game.showModal(); start(); });
document.querySelector('.quiz-launch').addEventListener('click',openQuiz);
get('close').addEventListener('click',() => game.close());
mute.addEventListener('click',() => { sound.setEnabled(!sound.enabled); setSound(); });
back.addEventListener('click',() => render(attempt.index-1));
next.addEventListener('click',() => {
  if (attempt.index + 1 < attempt.questions.length) render(attempt.index+1);
  else if (!attempt.result) void submit(attempt);
});
again.addEventListener('click',start);
game.addEventListener('close',() => { if (!game.open) clear(); });
document.addEventListener('visibilitychange',() => { if (document.hidden) sound.stop(); });
onSessionChange(() => { if (game.open) game.close(); });
window.addEventListener('pagehide',() => { clear(); sound.dispose(); });
