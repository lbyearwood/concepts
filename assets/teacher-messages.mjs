import { api } from './account-api.mjs?v=5';

const routes = window.CSRRoutes;
const date = new Intl.DateTimeFormat('en-GB', { dateStyle:'medium', timeStyle:'short' });

function loadStyles() {
  return new Promise((resolve,reject) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = 'assets/written-test.css?v=4';
    link.onload = resolve;
    link.onerror = () => { link.remove(); reject(new Error('style')); };
    document.head.append(link);
  });
}

export function teacherMessages() {
  const bell = document.getElementById('message-bell');
  const badge = bell.querySelector('span');
  const announcement = document.getElementById('bell-status');
  const list = document.getElementById('submissions');
  const status = document.getElementById('inbox-status');
  const dialog = document.getElementById('written-test');
  let enabled = false, inbox = false, sequence = 0, timer, styles, currentId;
  let lastList = '';

  function count(n) {
    const label = n ? 'Messages, ' + n + (n === 1 ? ' unread test' : ' unread tests') : 'Messages';
    if (bell.title === label) return;
    bell.title = label;
    bell.setAttribute('aria-label',label);
    announcement.textContent = n ? label : 'No unread tests';
    badge.hidden = !n;
    badge.textContent = n > 99 ? '99+' : String(n);
    bell.classList.toggle('unread',n > 0);
  }

  function row(item) {
    const li = document.createElement('li');
    const link = document.createElement('a');
    link.href = '#review/' + item.id;
    link.setAttribute('aria-haspopup','dialog');
    link.classList.toggle('unread',!!item.unread);
    const who = document.createElement('strong');
    who.textContent = item.name;
    const details = document.createElement('span');
    details.textContent = item.className + ' · ' + item.topic + ' Test';
    const when = document.createElement('time');
    when.dateTime = new Date(item.submittedAt).toISOString();
    when.textContent = date.format(item.submittedAt);
    const action = document.createElement('span');
    action.className = 'review-link';
    action.textContent = item.status === 'marked' ? 'Marked' : 'Review';
    if (item.unread) {
      const tag = document.createElement('small');
      tag.textContent = 'New';
      who.append(tag);
    }
    link.append(who,details,when,action);
    link.addEventListener('click',event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      if (!currentId) void review(item.id);
    });
    li.append(link);
    return li;
  }

  async function review(id) {
    currentId = id;
    const here = ++sequence;
    clearTimeout(timer);
    try {
      styles ??= loadStyles().catch(error => { styles = null; throw error; });
      const [{reviewSubmission}] = await Promise.all([import('./written-test.mjs?v=4'),styles]);
      if (here !== sequence) return;
      if (location.hash !== '#review/' + id) routes.write('#review/' + id);
      reviewSubmission(id);
    } catch {
      if (here !== sequence) return;
      currentId = null;
      status.textContent = 'Couldn’t open the test. Select it again to retry.';
      schedule();
    }
  }

  function schedule() {
    clearTimeout(timer);
    if (enabled && !document.hidden && !currentId) timer = setTimeout(refresh,30000);
  }

  async function refresh() {
    clearTimeout(timer);
    if (!enabled || document.hidden || currentId) return;
    const here = ++sequence;
    try {
      const data = await api('/tests/messages',{visit:routes.visit(),summary:!inbox});
      if (here !== sequence) return;
      count(data.unread);
      if (!inbox) return;
      status.textContent = data.messages.length ? '' : 'No students have submitted a test yet.';
      const nextList = JSON.stringify(data.messages);
      if (lastList === nextList) return;
      // Preserve keyboard focus when a new submission arrives.
      const focus = list.contains(document.activeElement) && document.activeElement.hash;
      list.replaceChildren(...data.messages.map(row));
      lastList = nextList;
      if (focus) list.querySelector('a[href="' + focus + '"]')?.focus({preventScroll:true});
    } catch (error) {
      if (here !== sequence) return;
      if (error.message === 'signed_out' || error.message === 'forbidden') {
        reset();
        location.reload();
        return;
      }
      if (inbox) status.textContent = 'Couldn’t refresh messages. Trying again shortly.';
    } finally {
      if (here === sequence) schedule();
    }
  }

  function reset() {
    enabled = inbox = false;
    currentId = null;
    sequence++;
    clearTimeout(timer);
    dialog.close();
    list.replaceChildren();
    lastList = '';
    status.textContent = '';
    count(0);
    announcement.textContent = '';
  }
  dialog.addEventListener('close',() => {
    if (!currentId || dialog.open) return;
    currentId = null;
    if (routes.privateView(location.hash).script) routes.write('messages.html',true);
    void refresh();
  });
  document.addEventListener('visibilitychange',() => {
    if (document.hidden) clearTimeout(timer);
    else void refresh();
  });
  return {
    reset,
    enter(showList,id) {
      // A tab change can happen before the lazy review module has loaded.
      sequence++;
      currentId = null;
      enabled = true;
      inbox = showList;
      if (!inbox) {
        lastList = '';
        list.replaceChildren();
      }
      if (inbox && !list.children.length) status.textContent = 'Checking for completed tests…';
      if (inbox && id) void review(id);
      else void refresh();
    }
  };
}
