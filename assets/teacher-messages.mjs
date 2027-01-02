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

export function teacherMessages(notifications) {
  const list = document.getElementById('submissions');
  const status = document.getElementById('inbox-status');
  const dialog = document.getElementById('written-test');
  let sequence = 0, styles, currentId, lastList = '';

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
    notifications.pause();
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
      notifications.watch(render);
    }
  }

  function render(items) {
    if (!items) {
      status.textContent = 'Couldn’t refresh messages. Trying again shortly.';
      return;
    }
    status.textContent = items.length ? '' : 'No students have submitted a test yet.';
    const nextList = JSON.stringify(items);
    if (lastList === nextList) return;
    // Preserve keyboard focus when a new submission arrives.
    const focus = list.contains(document.activeElement) && document.activeElement.hash;
    list.replaceChildren(...items.map(row));
    lastList = nextList;
    if (focus) list.querySelector('a[href="' + focus + '"]')?.focus({preventScroll:true});
  }

  function reset() {
    notifications.pause();
    currentId = null;
    sequence++;
    dialog.close();
    list.replaceChildren();
    lastList = '';
    status.textContent = '';
  }
  dialog.addEventListener('close',() => {
    if (!currentId || dialog.open) return;
    currentId = null;
    if (routes.privateView(location.hash).script) routes.write('messages.html',true);
    notifications.watch(render);
  });
  return {
    reset,
    enter(inbox,id) {
      // A tab change can happen before the lazy review module has loaded.
      sequence++;
      currentId = null;
      if (!inbox) {
        lastList = '';
        list.replaceChildren();
      }
      if (inbox && !list.children.length) status.textContent = 'Checking for completed tests…';
      if (inbox && id) void review(id);
      else notifications.watch(inbox ? render : null);
    }
  };
}
