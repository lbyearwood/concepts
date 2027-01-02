import { api } from './account-api.mjs?v=6';
import { guardQuestion } from './test-visibility.mjs?v=1';
import { onSessionChange } from './account-session.mjs?v=1';

const dialog = document.getElementById('written-test');
const routes = window.CSRRoutes;
const launcher = document.querySelector('.test-launch');
dialog.innerHTML = `
  <header class="wt-header">
    <h2 id="wt-title"><svg width="28" height="28" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" viewBox="0 0 32 32"><path d="M11 5H6v24h20V5h-5M11 3h10v5H11zM11 14h10M11 19h10M11 24h6"/></svg>1.1 Test</h2>
    <span>Variables, constants, data types and casting</span>
    <button type="button" class="wt-close">Close</button>
  </header>
  <div class="wt-alert" role="alert"></div>
  <div class="wt-view" tabindex="-1"></div>
  <footer class="wt-footer"></footer>`;
const find = cls => dialog.querySelector('.wt-' + cls);
const view = find('view');
const footer = find('footer');
const alert = find('alert');
let version = 0, active, classId, busy = false;

function node(tag, text, cls) {
  const el = document.createElement(tag);
  if (cls) el.className = 'wt-' + cls;
  if (text != null) el.textContent = text;
  return el;
}
function button(text, handler, cls = 'action') {
  const b = node('button',text,cls);
  b.type = 'button';
  b.addEventListener('click',handler);
  return b;
}
function show(...content) {
  view.replaceChildren(...content);
  view.scrollTop = 0;
  alert.replaceChildren();
  footer.replaceChildren();
  view.focus({preventScroll:true});
}
function confirmAction(question,action,proceed) {
  const origin = document.activeElement;
  const cancel = button('Cancel',() => { alert.replaceChildren(); origin?.focus(); },'secondary');
  const accept = button(action,() => { alert.replaceChildren(); proceed(); });
  const bar = node('div',null,'toolbar');
  bar.append(node('strong',question),cancel,accept);
  alert.replaceChildren(bar);
  cancel.focus();
}
function note(text) {
  const el = node('span',text,'note');
  el.setAttribute('role','status');
  return el;
}
function request(path,data={}) {
  return api('/tests/'+path,{...data,visit:routes.visit()});
}
async function run(path,data,render) {
  if (busy) return;
  const current = version;
  busy = true;
  dialog.setAttribute('aria-busy','true');
  let result;
  try {
    result = await request(path,data);
  } catch (error) {
    if (current !== version) return;
    if (error.message === 'signed_out') {
      dialog.close();
      location.reload();
      return;
    }
    if (error.message === 'marking_limit' || error.message === 'marking_unavailable') {
      alert.textContent = error.message === 'marking_limit' ?
        'The daily marking limit has been reached. The script is saved. Try again after midnight UTC.' :
        'Marking could not be confirmed. The answers are saved. Check the class list before trying again.';
      return;
    }
    if (error.message === 'test_changed' || error.message === 'forbidden') {
      active = null;
      show(node('h3','The test has changed'),node('p','Open the latest version to continue.'));
      if (launcher) footer.append(button('Refresh',() => load()));
    } else {
      alert.textContent = 'No confirmation received. Check the connection and try again.';
      if (!footer.childElementCount) footer.append(button('Try again',() => run(path,data,render)));
    }
    return;
  } finally {
    if (current === version) {
      busy = false;
      dialog.removeAttribute('aria-busy');
    }
  }
  if (current === version && dialog.open) render(result);
}

const statusLabels = {ready:'Ready',active:'In progress',submitted:'Submitted',marked:'Marked'};
function load(group) {
  if (busy) return;
  show(note('Checking test access…'));
  run('status',{classId:group},data => data.teacher ? register(data) : student(data.tests));
}

function register(data,announcement) {
  classId = data.classId;
  if (!data.groups.length) {
    show(node('h3','Set a written test'),node('p','Create a class and add students first.'));
    return;
  }
  const toolbar = node('div',null,'toolbar');
  const label = node('label','Class');
  const select = node('select');
  for (const group of data.groups) select.add(new Option(group.name, group.id, false, group.id === classId));
  select.onchange = () => load(select.value);
  label.append(select);
  toolbar.append(label,button('Refresh',() => load(classId),'secondary'));
  const unassigned = data.students.filter(item => !item.status);
  const setAgain = row => run('assign',{classId,student:row.student,previous:row.id},
    result => register(result,'Test set for ' + row.name + '.'));
  show(node('h3','Written test'),node('p','Four questions · 12 marks · Allow 15 minutes · One attempt per student','sub'),toolbar);
  if (announcement) view.append(note(announcement));
  if (!data.students.length) view.append(node('p','This class has no students yet.'));
  // Each register starts with a fresh selection. Send only the checked IDs,
  // even when every student shown has been selected.
  const choices = new Map();
  if (unassigned.length) {
    const all = node('input');
    all.type = 'checkbox';
    const label = node('label',null,'pick');
    label.append(all,node('strong','Select all'));
    view.append(label);
    const count = note('');
    const selected = () => [...choices].filter(([,box]) => box.checked).map(([id]) => id);
    const assign = button('Set test',() => {
      const students = selected();
      if (!students.length) return;
      run('assign',{classId,students},result => register(result,
        'Test set for ' + students.length + (students.length === 1 ? ' student.' : ' students.')));
    });
    function update() {
      const n = selected().length;
      all.checked = n === choices.size;
      all.indeterminate = n > 0 && n < choices.size;
      count.textContent = n + ' of ' + choices.size + ' selected';
      assign.disabled = n === 0;
    }
    all.onchange = () => {
      for (const box of choices.values()) box.checked = all.checked;
      update();
    };
    for (const row of unassigned) {
      const box = node('input');
      box.type = 'checkbox';
      box.onchange = update;
      choices.set(row.student,box);
    }
    update();
    footer.append(count,assign);
  }
  for (const row of data.students) {
    const line = node('div',null,'row');
    const box = choices.get(row.student);
    const identity = box ? node('label',null,'pick') : node('div');
    if (box) identity.append(box);
    identity.append(node('strong',row.name));
    if (row.alerts) identity.append(node('small',row.alerts === 1 ? '1 question void' : row.alerts + ' questions void','flag'));
    const state = row.status === 'marked' ? 'Marked · ' + row.score + '/12' :
      row.status === 'ready' && row.position ? 'In progress' : statusLabels[row.status] || 'Not set';
    line.append(identity,node('span',state,'state'));
    if (['submitted','marked'].includes(row.status)) {
      const tools = node('div',null,'actions');
      tools.append(button(row.status === 'marked' ? 'View script' : 'Review',
        () => run('script',{id:row.id},script),row.status === 'marked' ? 'secondary' : 'action'));
      if (row.status === 'marked') tools.append(button('Set again',() => {
        confirmAction('Give ' + row.name + ' one new attempt? The current mark stays until the new test is marked.','Set new test',() => setAgain(row));
      },'secondary'));
      line.append(tools);
    }
    view.append(line);
  }
  if (!unassigned.length) footer.append(note('Refresh to see new submissions and alerts.'));
}

function problem(q,index,count) {
  const section = node('section',null,'question');
  const top = node('div',null,'top');
  top.append(node('strong','Question ' + (index+1) + ' of ' + count,'kicker'),node('b',q.marks + ' marks','badge'));
  section.append(top,node('p',q.context));
  if (q.code) section.append(node('pre',q.code));
  const tasks = node('div',null,'tasks');
  for (const part of q.question.split('\n')) {
    const text = part.match(/^(.*) (\(\d+ marks?\))$/);
    const task = node('p',text ? text[1] : part);
    if (text) task.append(' ',node('span',text[2]));
    tasks.append(task);
  }
  section.append(tasks);
  return section;
}
function script(data) {
  const points = data.points;
  show(node('h3',data.name),node('p',points ? 'Marked script' :
    'Approving sends the written answers to Cloudflare Workers AI. The mark goes straight to the student’s Messages and your markbook.','sub'));
  for (const [i,q] of data.paper.entries()) {
    const row = node('article',null,'script');
    const response = node('section',null,'response');
    response.append(node('strong','Student answer','kicker'));
    if (q.voided) response.append(node('p','Test screen left during this question. Void · 0 marks.','flag'));
    else response.append(node('p',q.answer,'answer'));
    if (points && !q.voided) {
      for (const [n,criterion] of q.criteria.entries()) {
        const line = node('p',criterion,'criterion');
        const earned = points[i][n];
        line.prepend(node('strong',earned ? '1/1' : '0/1',earned ? 'yes' : 'no'));
        response.append(line);
      }
    }
    row.append(problem(q,i,data.paper.length),response);
    view.append(row);
  }
  if (launcher) footer.append(button('Class list',() => load(classId),'secondary'));
  if (points) {
    footer.append(note('Marked · ' + points.flat().filter(Boolean).length + '/12'));
  } else {
    const approve = button('Approve AI marking',async () => {
      if (busy) return;
      approve.disabled = true;
      approve.textContent = 'Marking…';
      await run('approve',{id:data.id},result => {
        if (!launcher) return run('script',{id:data.id},script);
        run('status',{classId},latest =>
          register(latest,'Sent ' + result.score + '/12 to ' + data.name + ' in Messages.'));
      });
      approve.disabled = false;
      approve.textContent = 'Approve AI marking';
    });
    footer.append(approve);
  }
}

function student(tests) {
  const start = tests.some(t => ['ready','active'].includes(t.status));
  const info = node('section',null,'intro');
  info.append(node('h3',start ? 'Before you start' :
    !tests.length ? 'Waiting for your teacher' : tests.some(t => t.status === 'submitted') ? 'Test submitted' : 'Test marked'));
  if (!tests.length) info.append(node('p','Your teacher needs to set this test for your class before you can start.'));
  const scoreNotice = 'Once your work is marked, your score will appear in Messages on your account page.';
  if (start) {
    info.append(node('p','Four questions · 12 marks · Allow 15 minutes · One attempt','sub'),
      node('p','Write each answer in your own words. Copy and paste are disabled. Once you move on, you cannot go back.'),
      node('p',scoreNotice));
    const warning = node('p',null,'warning');
    warning.append(node('strong','IMPORTANT: Stay on this tab.'),
      ' If you switch tabs, minimise the browser or leave before saving, you’ll get zero marks for that question. Your teacher will see an alert.');
    info.append(warning);
  }
  for (const t of tests) {
    const item = node('div',null,'sitting');
    item.append(node('strong',t.name));
    if (t.status === 'marked') item.append(node('strong',t.score + '/12 · ' + Math.round(t.score/12*100) + '%','badge'));
    else if (t.status === 'submitted') item.append(node('span','Submitted'));
    else item.append(button(t.status === 'active' || t.position ? 'Continue test' : 'Start test',() => openQuestion(t.id,t.position)));
    info.append(item);
  }
  if (!start && tests.some(t => t.status === 'submitted')) info.append(node('p',scoreNotice));
  if (tests.some(t => t.status === 'marked')) info.append(node('p','Only your teacher can set another attempt.'));
  show(info);
  footer.append(button('Refresh',() => load(),'secondary'));
}

function confirmNext(entry,number,input,save) {
  if (entry.confirmation) return;
  const wasLocked = entry.voided;
  const prompt = node('dialog',null,'confirm');
  entry.confirmation = prompt;
  const title = node('h3','Are you sure?');
  title.id = 'wt-confirm-title';
  const message = node('p',wasLocked
    ? 'This question is locked for 0 marks. Move on to question ' + number + '?'
    : 'Once you move on to question ' + number + ', you cannot change this answer.');
  message.id = 'wt-confirm-message';
  prompt.setAttribute('aria-labelledby',title.id);
  prompt.setAttribute('aria-describedby',message.id);
  const actions = node('div',null,'actions');
  actions.append(button('Cancel',() => prompt.close(),'secondary'),
    button('Yes, move on',() => prompt.close('next')));
  prompt.append(title,message,actions);
  prompt.addEventListener('close',() => {
    prompt.remove();
    entry.confirmation = null;
    if (active !== entry || !dialog.open || document.hidden || entry.voided !== wasLocked) return;
    if (prompt.returnValue === 'next') save();
    else if (!entry.voided) input.focus({preventScroll:true});
  },{once:true});
  dialog.append(prompt);
  prompt.showModal();
}

function openQuestion(id,position) {
  if (busy || document.hidden) return;
  const key = {id,position,ticket:crypto.randomUUID()};
  show(note('Opening question…'));
  run('open',key,data => {
    const entry = {key,voided:data.voided};
    active = entry;
    const row = node('div',null,'work');
    const pad = node('section',null,'pad');
    const label = node('label','Your answer');
    const input = node('textarea');
    input.id = 'wt-input';
    input.maxLength = 700;
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.autocapitalize = 'off';
    label.htmlFor = input.id;
    const counter = node('small','0 / 700');
    const last = position+1 === data.count;
    const canSave = () => !busy && active === entry && !document.hidden && (entry.voided || input.value.trim());
    const next = button(last ? 'Submit test' : 'Next question',() => {
      if (!canSave()) return;
      if (last) saveAnswer();
      else confirmNext(entry,position+2,input,saveAnswer);
    });
    async function saveAnswer() {
      if (!canSave()) return;
      if (entry.pending) await entry.pending;
      if (!canSave()) return;
      input.disabled = true;
      entry.saving = true;
      await run('answer',{...key,answer:entry.voided ? '' : input.value,voided:entry.voided},result => {
        active = null;
        if (result.done || document.hidden) load();
        else openQuestion(id,result.position);
      });
      if (active === entry) {
        entry.saving = false;
        input.disabled = entry.voided;
        if (document.hidden) leave();
      }
    }
    input.oninput = () => {
      counter.textContent = input.value.length + ' / 700';
      next.disabled = !input.value.trim();
    };
    next.disabled = true;
    pad.append(label,input,counter);
    row.append(problem(data.question,position,data.count),pad);
    show(row);
    footer.append(note('Answers lock when you move on.'),next);
    entry.warn = () => {
      entry.confirmation?.close();
      input.value = '';
      const locked = node('div',null,'locked');
      locked.setAttribute('role','alert');
      locked.append(node('strong','Question locked · 0 marks'),
        node('p','The test screen was left while this question was open. Your teacher can see the alert.'),
        node('p',last ? 'Select Submit test to finish.' : 'Select Next question to continue.'));
      pad.replaceChildren(locked);
      next.disabled = false;
    };
    if (entry.voided) entry.warn();
    else if (document.hidden) leave();
    else if (window.matchMedia('(pointer: fine)').matches) input.focus({preventScroll:true});
  });
}

const leave = guardQuestion(document,() => active,entry => {
  entry.warn();
  // Also send the flag on Next if the browser drops the background request.
  // An abandoned ticket is voided on the server before a question can resume.
  entry.pending = request('void',entry.key).catch(() => {});
});
routes.onOtherPage?.(leave);
function closeTest() {
  if (active && !active.voided && !active.saving) {
    confirmAction('This question will score zero. You can return to finish the test.','Leave test',() => dialog.close());
    return;
  }
  dialog.close();
}
function clear() {
  active?.confirmation?.close();
  leave();
  active = null;
  version++;
  busy = false;
  dialog.removeAttribute('aria-busy');
  view.replaceChildren();
  footer.replaceChildren();
  alert.replaceChildren();
}
find('close').onclick = closeTest;
dialog.addEventListener('cancel',e => { e.preventDefault(); closeTest(); });
dialog.addEventListener('close',() => { if (!dialog.open) clear(); });
window.addEventListener('pagehide',clear);
onSessionChange(() => { clear(); dialog.close(); });
if (launcher) {
  const open = routes.dialog(dialog,'test',() => { dialog.showModal(); load(); });
  launcher.addEventListener('click',open);
}

// Messages opens only the selected script. A review never approves marking.
export function reviewSubmission(id) {
  if (launcher || dialog.open) return;
  dialog.showModal();
  show(note('Opening submission…'));
  run('script',{id},script);
}
