import { api } from './account-api.mjs?v=3';
import { sessionChanged } from './account-session.mjs?v=1';

// The teacher bell follows the account icon on every page. Only the inbox
// subscribes to the full list. Other headers receive a single unread count.
function teacherBell(href) {
  const bell = document.createElement('a');
  bell.id = 'message-bell';
  bell.href = href;
  bell.hidden = true;
  bell.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18.5 10a6.5 6.5 0 0 0-13 0c0 5-2.5 5-2.5 7h18c0-2-2.5-2-2.5-7Z"/><path d="M10 20a2.4 2.4 0 0 0 4 0M12 2v1.5"/></svg>';
  const badge = document.createElement('span');
  badge.setAttribute('aria-hidden','true');
  bell.append(badge);
  const status = document.createElement('span');
  status.id = 'bell-status';
  status.setAttribute('role','status');
  let timer, inbox, paused = false, generation = 0;
  function count(n) {
    const label = n ? 'Messages, ' + n + (n === 1 ? ' unread test' : ' unread tests') : 'Messages, no unread tests';
    if (bell.title === label) return;
    bell.title = label;
    bell.setAttribute('aria-label',label);
    badge.hidden = !n;
    badge.textContent = n > 99 ? '99+' : String(n);
    bell.classList.toggle('unread',n > 0);
    status.textContent = bell.hidden ? '' : label;
  }
  function cancel() {
    generation++;
    clearTimeout(timer);
  }
  function schedule(delay = 0) {
    cancel();
    if (!bell.hidden && !document.hidden && !paused) timer = setTimeout(refresh,delay);
  }
  async function refresh() {
    const here = generation;
    const routes = window.CSRRoutes;
    try {
      const visit = routes.visit();
      if (!visit) return;
      const data = await api('/tests/messages',{visit,summary:!inbox});
      if (here !== generation || visit !== routes.visit()) return;
      count(data.unread);
      inbox?.(data.messages);
    } catch (error) {
      if (here !== generation) return;
      if (error.message === 'signed_out' || error.message === 'forbidden') {
        update(false);
        location.reload();
        return;
      }
      inbox?.(null);
    } finally {
      if (here === generation) schedule(30000);
    }
  }
  function update(teacher) {
    if (teacher === !bell.hidden) return;
    bell.hidden = !teacher;
    inbox = null;
    paused = false;
    bell.title = 'Messages';
    bell.setAttribute('aria-label','Open messages');
    bell.classList.remove('unread');
    badge.hidden = true;
    badge.textContent = status.textContent = '';
    schedule();
  }
  document.addEventListener('visibilitychange',() => schedule());
  window.addEventListener('pagehide',() => update(false));
  // A teacher can also open a script from the class register on a lesson.
  document.addEventListener('close',event => {
    if (event.target.id === 'written-test' && !inbox) schedule();
  },true);
  return {
    bell, status, update,
    watch(render) {
      inbox = render;
      paused = false;
      schedule();
    },
    pause() {
      paused = true;
      cancel();
    }
  };
}

// The sign-in link always points to the site root, even on nested revision pages.
export function pageAccount(anchor, afterSignOut) {
  const menu = accountMenu(anchor, async () => {
    await api('/logout', {});
    sessionChanged();
    menu.update(null);
    if (afterSignOut) afterSignOut();
    else location.replace(anchor.href);
  });
  menu.update(null);
  return menu;
}

// The link remains usable without JavaScript and for signed-out visitors.
export function accountMenu(anchor, signOut, goToAccount) {
  const wrapper = document.createElement('div');
  wrapper.className = 'account-menu';
  anchor.replaceWith(wrapper);
  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'home-account';
  trigger.setAttribute('aria-label', 'Account menu');
  trigger.setAttribute('aria-expanded', 'false');
  trigger.setAttribute('aria-controls', 'account-options');
  trigger.append(anchor.querySelector('img').cloneNode());
  const list = document.createElement('div');
  list.id = 'account-options';
  list.hidden = true;
  const link = document.createElement('a');
  link.href = anchor.href;
  const results = document.createElement('a');
  results.href = new URL('results.html', anchor.href).href;
  results.textContent = 'My results';
  results.hidden = true;
  const messages = document.createElement('a');
  messages.href = new URL('messages.html', anchor.href).href;
  messages.textContent = 'Messages';
  messages.hidden = true;
  const visits = document.createElement('a');
  visits.href = new URL('history.html', anchor.href).href;
  visits.textContent = 'Session history';
  const revise = document.createElement('a');
  revise.href = new URL('courses/gcse-computer-science/index.html', anchor.href).href;
  revise.textContent = 'Start revising';
  const home = document.createElement('a');
  home.href = new URL('index.html', anchor.href).href;
  home.textContent = 'Home';
  const out = document.createElement('button');
  out.type = 'button';
  out.textContent = 'Sign out';
  const error = document.createElement('p');
  error.setAttribute('role', 'alert');
  error.hidden = true;
  list.append(link, results, messages, visits, revise, home, out, error);
  const notifications = teacherBell(messages.href);
  wrapper.append(notifications.bell, notifications.status, anchor, trigger, list);

  function close() {
    list.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
    error.hidden = true;
  }
  function open() {
    list.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
    link.focus();
  }
  trigger.addEventListener('click', () => list.hidden ? open() : close());
  trigger.addEventListener('keydown', event => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      open();
    }
  });
  wrapper.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !list.hidden) {
      event.preventDefault();
      close();
      trigger.focus();
    }
  });
  wrapper.addEventListener('focusout', event => {
    if (event.relatedTarget && !wrapper.contains(event.relatedTarget)) close();
  });
  document.addEventListener('pointerdown', event => {
    if (!wrapper.contains(event.target)) close();
  });
  link.addEventListener('click', event => {
    if (!goToAccount || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    close();
    goToAccount();
  });
  out.addEventListener('click', async () => {
    try {
      out.disabled = true;
      await signOut();
      close();
    } catch {
      error.textContent = 'Couldn’t sign out. Please try again.';
      error.hidden = false;
    } finally { out.disabled = false; }
  });
  return {
    wrapper, close, notifications,
    update(user) {
      close();
      anchor.hidden = !!user;
      trigger.hidden = !user;
      results.hidden = !user || !!user.teacher;
      messages.hidden = !user?.teacher;
      notifications.update(!!user?.teacher);
      link.href = new URL(user?.teacher ? 'dashboard.html' : 'account.html', anchor.href).href;
      link.textContent = user?.teacher ? 'Dashboard' : 'My account';
    }
  };
}
