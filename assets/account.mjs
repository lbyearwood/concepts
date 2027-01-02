import { api, newPassword, signInKeys } from './account-api.mjs?v=5';
import { challengeControl } from './challenge.mjs?v=2';

import { onSessionChange, sessionChanged } from './account-session.mjs?v=1';
import { accountMenu } from './account-menu.mjs?v=7';
import { teacherDashboard } from './teacher.mjs?v=6';

const routes = window.CSRRoutes;
// Only return to a local revision path. Never use a complete external URL.
const requested = new URLSearchParams(location.search).get('next') || '';
const returnTo = /^\/(?:courses|concepts)\/[a-z0-9/-]+\.html(?:\?[a-z0-9=&-]+)?(?:#[a-z0-9-]+)?$/.test(requested)
  ? requested : null;
const protectedPage = () => /\/(account|dashboard|classes|students|messages)\.html$/.test(location.pathname);
const get = id => document.getElementById(id);
const form = get('login-form');
const panel = document.querySelector('.login-layout');
const heading = get('login-title');
const change = get('switch-mode');
const password = get('login-password');
const eye = form.querySelector('.password-toggle');
const submit = form.querySelector('.login-submit');
const onward = document.querySelector('.login-continue');
const headerActions = document.querySelector('.home-header-actions');
const teacher = get('teacher-panel');
const menu = accountMenu(document.querySelector('.home-account'), logout, () => {
  if (!teacher.hidden) dashboard.home();
  else heading.focus();
});
const dashboard = teacherDashboard({ run, feedback, logout, notifications: menu.notifications });
let registering = false;
let busy = false;
let revisit = false;

const address = get('login-email');
const warning = get('attempt-warning');
const timer = get('wait-time');
const check = challengeControl(() => registering ? 'register' : 'login', ready);
let lockedUntil = 0, tick, lastWarning = '', lookup = 0;
const normalAddress = () => address.value.trim().toLowerCase();

const freezeNotice = get('verification-frozen');
const reminder = get('verification-reminder');
let refreshDeadline;
const ukTime = value => new Date(value * 1000).toLocaleString('en-GB', {
  day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London'
});

function pendingVerification(dates) {
  clearTimeout(refreshDeadline);
  reminder.hidden = !dates;
  if (!dates) return;
  get('verify-until').textContent = ukTime(dates.freezeAt);
  get('delete-after').textContent = ukTime(dates.deleteAt);
  // Refresh an open student dashboard at the deadline. The API applies the
  // cutoff using the database clock even when a browser tab is asleep.
  const remaining = dates.freezeAt * 1000 - Date.now();
  if (remaining > 0 && remaining < 24 * 60 * 60 * 1000) {
    refreshDeadline = setTimeout(() => run(restore), remaining + 1000);
  }
}

function ready() {
  submit.disabled = busy || !check.token || Date.now() < lockedUntil;
}

function resetAttempts() {
  lookup++;
  clearInterval(tick);
  lastWarning = '';
  lockedUntil = 0;
  warning.hidden = timer.hidden = true;
}

function displayAttempts(state) {
  resetAttempts();
  if (state.retryAfter > 0) {
    lockedUntil = Date.now() + state.retryAfter * 1000;
    warning.textContent = 'Five incorrect attempts. Sign-in is locked for 10 minutes.';
    warning.hidden = timer.hidden = false;
    check.hide();
    const countdown = () => {
      const left = Math.ceil((lockedUntil - Date.now()) / 1000);
      if (left <= 0) {
        resetAttempts();
        syncChallenge();
        return;
      }
      timer.textContent = 'Try again in ' + Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0');
    };
    tick = setInterval(countdown, 1000);
    countdown();
  } else if (state.lastAttempt) {
    lastWarning = normalAddress();
    warning.textContent = 'One attempt left. Another incorrect password will lock sign-in for 10 minutes.';
    warning.hidden = false;
  }
  ready();
}

async function checkAttempts() {
  if (registering || !address.value || !address.validity.valid || busy) return;
  const email = normalAddress();
  const request = ++lookup;
  try {
    const state = await api('/login/salt', { email });
    if (request === lookup && !busy && email === normalAddress()) displayAttempts(state);
  } catch { /* The login request rechecks the server state before verification. */ }
}

address.addEventListener('input', () => {
  freezeNotice.hidden = true;
  const wasLocked = lockedUntil > 0;
  resetAttempts();
  if (wasLocked) syncChallenge();
  else ready();
});
address.addEventListener('blur', checkAttempts);

function syncChallenge() {
  const visible = !get('auth-panel').hidden && lockedUntil <= Date.now();
  if (visible && !check.active) {
    check.show();
    void checkAttempts();
  } else if (!visible && check.active) check.hide();
  ready();
}

async function credentialSalt(path, data) {
  const state = await api(path, data);
  // A refresh or a fourth failure on another device must not silently spend
  // the final attempt. Show the warning before trying this password.
  if (state.retryAfter || (state.lastAttempt && lastWarning !== data.email)) {
    displayAttempts(state);
    throw new Error('warn_before_try');
  }
  return state;
}

const messages = {
  captcha_failed: 'Please complete the new security check and try again.',
  invalid_name: 'Enter a first name and surname.',
  invalid_email: 'Enter a valid email address.',
  invalid_password: 'Use at least 15 characters for your password.',
  email_taken: 'That email address is already in use. Enter a different one.',
  password_needed: 'Set a new password to change the sign-in email on this older account.',
  student_changed: 'This student record has changed. Close this window and reopen the register.',
  confirm_email: 'Enter the student’s current email address exactly.',
  invalid_login: 'The email address or password is incorrect. Try again.',
  registration_failed: 'We couldn’t create this account. If you’ve registered before, try signing in.',
  signed_out: 'Your session has ended. Sign in again.',
  blocked_cookie: 'Allow cookies for CSRevision, then sign in again.',
  invalid_code: 'We couldn’t find that class. Check the code with your teacher and try again.',
  no_student: 'No registered student was found with that email address.',
  invalid_class_name: 'Enter a class name.',
  class_name_changed: 'The class name has changed. Cancel and reopen Manage classes to check the current name.',
  no_class: 'This class is no longer available.',
  forbidden: 'This action isn’t available for your account.',
  slow_down: 'Too many attempts. Wait a minute and try again.',
  unavailable: 'We couldn’t reach CSRevision. Please try again in a moment.'
};

function feedback(text, failed = false) {
  const error = document.querySelector('dialog[open] .login-error') || get(teacher.hidden ? 'login-error' : 'teacher-error');
  const notice = get(teacher.hidden ? 'account-notice' : 'teacher-status');
  error.hidden = notice.hidden = true;
  if (!text) return;
  const target = failed ? error : notice;
  target.textContent = text;
  target.hidden = false;
  target.focus();
}

function hidePassword() {
  password.type = 'password';
  eye.setAttribute('aria-pressed', 'false');
  eye.setAttribute('aria-label', 'Show password');
}

function showForm(create) {
  pendingVerification(null);
  freezeNotice.hidden = true;
  if (create !== registering && check.active) check.hide();
  resetAttempts();
  get('forgot-password').hidden = create;
  dashboard.reset();
  headerActions.append(menu.wrapper);
  menu.update(null);
  registering = create;
  feedback();
  get('auth-panel').hidden = false;
  get('account-panel').hidden = true;
  get('my-results').hidden = true;
  panel.classList.remove('signed-in');
  get('sign-out').hidden = true;
  panel.classList.toggle('registering', create);
  heading.textContent = submit.textContent = create ? 'Create account' : 'Sign in';
  document.title = heading.textContent + ' | CSRevision';
  get('switch-label').textContent = create ? 'Already registered?' : 'New to CSRevision?';
  change.textContent = create ? 'Sign in' : 'Create an account';
  for (const id of ['name-fields', 'registration-code', 'password-help']) get(id).hidden = !create;
  for (const id of ['first-name', 'surname', 'class-code']) get(id).disabled = !create;
  password.autocomplete = create ? 'new-password' : 'current-password';
  password.minLength = create ? 15 : 1;
  if (create) password.setAttribute('aria-describedby', 'password-help');
  else password.removeAttribute('aria-describedby');
  password.value = '';
  hidePassword();
  onward.hidden = true;
  get('student-classes').replaceChildren();
  get('test-messages').hidden = true;
  get('message-list').replaceChildren();
  get('join-form').reset();
}

async function run(action) {
  if (busy) return;
  busy = true;
  feedback();
  get('login-main').setAttribute('aria-busy', 'true');
  form.querySelector('fieldset').disabled = true;
  for (const control of document.querySelectorAll('button, select, #account-panel input, #teacher-panel input')) control.disabled = true;
  try {
    await action();
  } catch (e) {
    if (protectedPage() && teacher.hidden && get('account-panel').hidden) {
      routes.write('login.html', true);
      get('auth-panel').hidden = false;
    }
    if (e.message === 'verification_required') {
      resetAttempts();
      get('frozen-delete').textContent = ukTime(e.deleteAt);
      freezeNotice.hidden = false;
      freezeNotice.focus();
      return;
    }
    if (e.message === 'warn_before_try' || e.message === 'login_locked' || e.lastAttempt) {
      if (e.message !== 'warn_before_try') displayAttempts(e);
      warning.focus();
      return;
    }
    if (e.message === 'signed_out') {
      showForm(false);
      routes.write('login.html', true);
    }
    if (e.message === 'blocked_cookie') routes.failure('account', 'SESSION_COOKIE');
    feedback(Object.hasOwn(messages, e.message) ? messages[e.message] : messages.unavailable, true);
  } finally {
    get('login-main').removeAttribute('aria-busy');
    form.querySelector('fieldset').disabled = false;
    for (const control of document.querySelectorAll('button, select, #account-panel input, #teacher-panel input')) control.disabled = false;
    busy = false;
    syncChallenge();
    dashboard.refreshControls();
    if (revisit) { revisit = false; void run(restore); }
  }
}

async function showAccount(user) {
  resetAttempts();
  pendingVerification(user.verification);
  check.hide();
  form.reset();
  hidePassword();
  get('auth-panel').hidden = true;
  panel.classList.remove('registering');
  panel.classList.add('signed-in');
  menu.update(user);
  get('my-results').hidden = !!user.teacher;
  if (user.teacher) {
    get('teacher-menu').append(menu.wrapper);
    return dashboard.open(user);
  }
  routes.write('account.html', true);
  get('sign-out').hidden = false;
  get('account-panel').hidden = false;
  heading.textContent = user.firstName + ' ' + user.surname;
  document.title = 'My account | CSRevision';
  onward.textContent = 'Start revising';
  onward.hidden = false;
  get('student-panel').hidden = false;
  get('test-messages').hidden = !user.testMessages?.length;
  get('message-list').replaceChildren(...(user.testMessages || []).map(message => {
    const item = document.createElement('li');
    const date = new Date(message.markedAt).toLocaleDateString('en-GB',{day:'numeric',month:'short'});
    item.textContent = date + ' · ' + message.className + ' · Your 1.1 Test has been marked. You scored ' +
      message.score + '/12 (' + Math.round(message.score / 12 * 100) + '%).';
    return item;
  }));
  get('student-classes').replaceChildren(...user.classes.map(group => {
    const li = document.createElement('li');
    li.textContent = group.name;
    return li;
  }));
}

change.addEventListener('click', () => {
  routes.write(registering ? 'login.html' : 'register.html');
  showForm(!registering);
  syncChallenge();
  get(registering ? 'first-name' : 'login-email').focus();
});
eye.addEventListener('click', () => {
  if (password.type === 'text') return hidePassword();
  password.type = 'text';
  eye.setAttribute('aria-pressed', 'true');
  eye.setAttribute('aria-label', 'Hide password');
});

function onSubmit(id, action) {
  get(id).addEventListener('submit', event => {
    event.preventDefault();
    run(action);
  });
}

onSubmit('login-form', async () => {
  const email = get('login-email').value.trim().toLowerCase();
  if (registering && [...password.value].length < 15) throw new Error('invalid_password');
  const code = get('class-code').value.trim();
  if (!check.token || lockedUntil > Date.now()) return;
  freezeNotice.hidden = true;
  lookup++;
  const credentials = registering ? newPassword(password.value) : signInKeys(email, password.value, credentialSalt);
  password.value = '';
  hidePassword();
  const payload = { email, ...await credentials };
  if (registering) Object.assign(payload, { firstName: get('first-name').value, surname: get('surname').value, code });
  payload.challenge = check.token;
  let result;
  try {
    result = await api(registering ? '/register' : '/login', payload);
  } catch (error) {
    if (error.message !== 'login_locked') check.show();
    throw error;
  }
  check.hide();
  // Confirm the browser actually accepted the session before showing personal details.
  const session = await api('/session');
  if (!session.account || session.account.email !== email) throw new Error('blocked_cookie');
  sessionChanged();
  if (returnTo && !result.failedCode) return location.replace(returnTo);
  await showAccount(session.account);
  (session.account.teacher ? get('admin-title') : heading).focus();
  if (result.failedCode) {
    get('join-code').value = code;
    feedback('Your account is ready. ' + messages.invalid_code, true);
  }
});

onSubmit('join-form', async () => {
  const result = await api('/classes/join', { code: get('join-code').value });
  get('join-form').reset();
  await showAccount(result.account);
  feedback('You’re in the class.');
});

function logout() {
  return run(async () => {
    await api('/logout', {});
    sessionChanged();
    routes.write('login.html', true);
    showForm(false);
    feedback('You’ve signed out.');
  });
}
get('sign-out').addEventListener('click', logout);

async function restore() {
  const create = location.pathname.endsWith('/register.html');
  showForm(create);
  if (protectedPage()) get('auth-panel').hidden = true;
  const result = await api('/session');
  if (result.account && returnTo) return location.replace(returnTo);
  if (result.account) await showAccount(result.account);
  else {
    const screen = create ? 'register.html' : 'login.html';
    routes.write(screen + (returnTo ? '?next=' + encodeURIComponent(returnTo) : ''), true);
    get('auth-panel').hidden = false;
  }
}
routes.listen(() => {
  if (location.hash === '#login-main') return;
  if (busy) revisit = true;
  else void run(restore);
});
// Discard any open dashboard or editor when another tab changes the session.
onSessionChange(() => location.reload());
window.addEventListener('pagehide', () => {
  form.reset();
  check.hide();
  showForm(false);
});
window.addEventListener('pageshow', event => {
  if (event.persisted) run(restore);
});
run(restore);
