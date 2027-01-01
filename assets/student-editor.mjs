import { api, newPassword } from './account-api.mjs?v=3';

const routes = window.CSRRoutes;
const get = id => document.getElementById(id);
const dialog = get('student-dialog');
const edit = get('edit-student');
const remove = get('delete-student');
const first = get('edit-first');
const last = get('edit-surname');
const address = get('edit-email');
const reset = get('reset-password');
const password = get('edit-password');
const reveal = get('reveal-new-password');
const confirmation = get('delete-student-email');
const save = edit.querySelector('[type="submit"]');
const destroy = remove.querySelector('[type="submit"]');

export function studentEditor({ run, feedback, loadMembers }) {
  let current = null;
  let classId = null;

  function clearPassword() {
    password.value = '';
    password.type = 'password';
    password.required = false;
    reveal.textContent = 'Show';
  }

  const studentUrl = action => 'students.html#class/' + classId + '/student/' + current.id + '/' + action;

  function close(clearRoute = true) {
    if (current && clearRoute) routes.write('students.html#class/' + classId, true);
    dialog.close();
    current = classId = null;
    edit.reset();
    remove.reset();
    clearPassword();
    reset.open = false;
    get('student-error').hidden = true;
    get('delete-student-name').textContent = get('confirm-student-email').textContent = '';
  }

  function refresh() {
    if (!current) return;
    if (!remove.hidden) {
      destroy.disabled = confirmation.value !== current.email;
      return;
    }
    const emailChanged = address.value.trim().toLowerCase() !== current.email;
    const needsPassword = !!current.legacy && emailChanged;
    get('legacy-email').hidden = !needsPassword;
    if (needsPassword) reset.open = true;
    password.required = needsPassword;
    save.disabled = !emailChanged && first.value === current.firstName && last.value === current.surname &&
      !(reset.open && password.value);
  }

  function open(student, group, action = 'edit') {
    feedback();
    current = student;
    classId = group;
    dialog.classList.remove('deleting');
    get('student-title').textContent = 'Edit student';
    edit.hidden = false;
    remove.hidden = true;
    first.value = student.firstName;
    last.value = student.surname;
    address.value = student.email;
    reset.open = action === 'password';
    routes.write(studentUrl(action));
    refresh();
    dialog.showModal();
    if (action === 'delete') askDelete();
  }

  for (const cancel of dialog.querySelectorAll('.cancel-change')) cancel.addEventListener('click', close);
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    if (!dialog.querySelector('.cancel-change').disabled) close();
  });
  dialog.addEventListener('input', () => {
    get('student-error').hidden = true;
    refresh();
  });
  reveal.addEventListener('click', () => {
    const show = password.type === 'password';
    password.type = show ? 'text' : 'password';
    reveal.textContent = show ? 'Hide' : 'Show';
  });
  reset.addEventListener('toggle', () => {
    if (!reset.open) clearPassword();
    if (current && remove.hidden) routes.write(studentUrl(reset.open ? 'password' : 'edit'));
    refresh();
  });
  get('ask-delete-student').addEventListener('click', askDelete);
  function askDelete() {
    routes.write(studentUrl('delete'));
    feedback();
    clearPassword();
    reset.open = false;
    edit.hidden = true;
    remove.hidden = false;
    dialog.classList.add('deleting');
    get('student-title').textContent = 'Delete student?';
    get('delete-student-name').textContent = current.firstName + ' ' + current.surname;
    get('confirm-student-email').textContent = current.email;
    confirmation.value = '';
    destroy.disabled = true;
    confirmation.focus();
  }

  async function submit(event) {
    event.preventDefault();
    const deleting = event.currentTarget === remove;
    if (!current || event.currentTarget.hidden || (deleting ? destroy : save).disabled) return;
    if (deleting && confirmation.value !== current.email) return;
    const payload = { classId, studentId: current.id, version: current.version };
    await run(async () => {
      if (deleting) {
        await api('/students/delete', { ...payload, confirmEmail: confirmation.value });
      } else {
        const details = { ...payload, firstName: first.value, surname: last.value, email: address.value };
        if (reset.open && password.value) Object.assign(details, await newPassword(password.value));
        await api('/students/save', details);
      }
      close();
      await loadMembers();
      feedback(deleting ? 'Student account deleted.' : 'Student details saved.');
    });
    refresh();
  }
  edit.addEventListener('submit', submit);
  remove.addEventListener('submit', submit);
  return { open, close, refresh };
}
