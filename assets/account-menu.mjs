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
  results.href = 'results.html';
  results.textContent = 'My results';
  results.hidden = true;
  const revise = document.createElement('a');
  revise.href = 'courses/gcse-computer-science/index.html';
  revise.textContent = 'Start revising';
  const home = document.createElement('a');
  home.href = 'index.html';
  home.textContent = 'Home';
  const out = document.createElement('button');
  out.type = 'button';
  out.textContent = 'Sign out';
  const error = document.createElement('p');
  error.setAttribute('role', 'alert');
  error.hidden = true;
  list.append(link, results, revise, home, out, error);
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
      link.textContent = user?.teacher ? 'Dashboard' : 'My account';
    }
  };
}
