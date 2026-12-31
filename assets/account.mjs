import { api, loginKey } from './account-api.mjs?v=1';

const get = id => document.getElementById(id);
const form = get('login-form');
const panel = document.querySelector('.login-layout');
const heading = get('login-title');
const change = get('switch-mode');
const password = get('login-password');
const eye = form.querySelector('.password-toggle');
const submit = form.querySelector('.login-submit');
const onward = document.querySelector('.login-continue');
const picker = get('class-picker');
const error = get('login-error');
const notice = get('account-notice');
let registering = false;
let busy = false;

const messages = {
  invalid_name: 'Enter a first name and surname.',
  invalid_email: 'Enter a valid email address.',
  invalid_password: 'Use at least 15 characters for your password.',
  invalid_login: 'The email address or password is incorrect. Try again.',
  registration_failed: 'We couldn’t create this account. If you’ve registered before, try signing in.',
  signed_out: 'Your session has ended. Sign in again.',
  blocked_cookie: 'Allow cookies for CSRevision, then sign in again.',
  invalid_code: 'We couldn’t find that class. Check the code with your teacher and try again.',
  no_student: 'No registered student was found with that email address.',
  invalid_class_name: 'Enter a class name.',
  no_class: 'This class is no longer available.',
  forbidden: 'This action isn’t available for your account.',
  slow_down: 'Too many attempts. Wait a minute and try again.',
  unavailable: 'We couldn’t reach CSRevision. Please try again in a moment.'
};

function feedback(text, failed = false) {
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
  registering = create;
  feedback();
  get('auth-panel').hidden = false;
  get('account-panel').hidden = true;
  panel.classList.remove('signed-in', 'teacher-mode');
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
  onward.textContent = 'Continue without signing in';
  get('account-email').textContent = get('new-code').textContent = get('account-reference').textContent = '';
  document.querySelector('.account-info').open = false;
  for (const id of ['class-members', 'class-picker', 'student-classes']) get(id).replaceChildren();
  for (const id of ['join-form', 'create-class', 'add-student']) get(id).reset();
  get('manage-class').hidden = get('roster').hidden = get('issued-code').hidden = true;
  get('replace-code').open = false;
}

async function run(action) {
  if (busy) return;
  busy = true;
  feedback();
  panel.setAttribute('aria-busy', 'true');
  form.querySelector('fieldset').disabled = true;
  for (const control of panel.querySelectorAll('button, select, #account-panel input')) control.disabled = true;
  try {
    await action();
  } catch (e) {
    if (e.message === 'signed_out') showForm(false);
    feedback(Object.hasOwn(messages, e.message) ? messages[e.message] : messages.unavailable, true);
  } finally {
    panel.removeAttribute('aria-busy');
    form.querySelector('fieldset').disabled = false;
    for (const control of panel.querySelectorAll('button, select, #account-panel input')) control.disabled = false;
    busy = false;
  }
}

function item(text, detail) {
  const li = document.createElement('li');
  li.textContent = text;
  if (detail) {
    const small = document.createElement('small');
    small.textContent = detail;
    li.append(small);
  }
  return li;
}

function showMembers(result) {
  get('roster-title').textContent = 'Students (' + result.members.length + ')';
  get('class-members').replaceChildren(...result.members.map(m => item(m.firstName + ' ' + m.surname, m.email)));
}

function hideCode() {
  get('issued-code').hidden = true;
  get('new-code').textContent = '';
  get('replace-code').open = false;
}

function showCode(code) {
  get('new-code').textContent = code.match(/.{4}/g).join('-');
  get('issued-code').hidden = false;
  get('replace-code').open = false;
}

async function loadMembers() {
  hideCode();
  get('add-student').reset();
  get('class-members').replaceChildren();
  get('roster-title').textContent = 'Students';
  showMembers(await api('/classes/members', { classId: picker.value }));
}

async function showAccount(user) {
  form.reset();
  hidePassword();
  get('auth-panel').hidden = true;
  panel.classList.remove('registering');
  panel.classList.add('signed-in');
  panel.classList.toggle('teacher-mode', user.teacher);
  get('sign-out').hidden = false;
  get('account-panel').hidden = false;
  heading.textContent = user.firstName + ' ' + user.surname;
  document.title = 'My account | CSRevision';
  get('account-email').textContent = user.email;
  get('account-reference').textContent = user.reference;
  onward.textContent = 'Start revising';
  get('student-panel').hidden = user.teacher;
  get('teacher-panel').hidden = !user.teacher;
  if (user.teacher) {
    picker.replaceChildren(...user.owned.map(c => new Option(c.name, c.id)));
    get('manage-class').hidden = get('roster').hidden = !user.owned.length;
    if (user.owned.length) await loadMembers();
  } else {
    get('student-classes').replaceChildren(...user.classes.map(c => item(c.name)));
  }
}

change.addEventListener('click', () => {
  showForm(!registering);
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
  const key = loginKey(email, password.value);
  password.value = '';
  hidePassword();
  const payload = { email, key: await key };
  if (registering) Object.assign(payload, { firstName: get('first-name').value, surname: get('surname').value, code });
  const result = await api(registering ? '/register' : '/login', payload);
  // Confirm the browser actually accepted the session before showing personal details.
  const session = await api('/session');
  if (!session.account || session.account.email !== email) throw new Error('blocked_cookie');
  await showAccount(session.account);
  heading.focus();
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

onSubmit('create-class', async () => {
  const group = await api('/classes', { name: get('class-name').value });
  get('create-class').reset();
  get('add-student').reset();
  picker.add(new Option(group.name, group.id));
  picker.value = group.id;
  get('manage-class').hidden = get('roster').hidden = false;
  showMembers({ members: [] });
  showCode(group.code);
});

picker.addEventListener('change', () => run(loadMembers));
get('renew-code').addEventListener('click', () => run(async () => {
  const result = await api('/classes/code', { classId: picker.value });
  showCode(result.code);
}));
onSubmit('add-student', async () => {
  const result = await api('/classes/add', { classId: picker.value, email: get('student-email').value });
  get('add-student').reset();
  showMembers(result);
  feedback('The student is in this class.');
});

get('sign-out').addEventListener('click', () => run(async () => {
  await api('/logout', {});
  showForm(false);
  feedback('You’ve signed out.');
}));

async function restore() {
  showForm(false);
  const result = await api('/session');
  if (result.account) await showAccount(result.account);
}
window.addEventListener('pagehide', () => {
  form.reset();
  showForm(false);
});
window.addEventListener('pageshow', event => {
  if (event.persisted) run(restore);
});
run(restore);
