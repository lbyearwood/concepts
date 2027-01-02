import { api } from './account-api.mjs?v=3';
import { sessionChanged } from './account-session.mjs?v=1';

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
  wrapper.append(anchor, trigger, list);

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
    wrapper, close,
    update(user) {
      close();
      anchor.hidden = !!user;
      trigger.hidden = !user;
      results.hidden = !user || !!user.teacher;
      messages.hidden = !user?.teacher;
      link.href = new URL(user?.teacher ? 'dashboard.html' : 'account.html', anchor.href).href;
      link.textContent = user?.teacher ? 'Dashboard' : 'My account';
    }
  };
}
