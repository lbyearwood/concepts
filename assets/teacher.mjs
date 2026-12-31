import { api } from './account-api.mjs?v=2';
import { studentEditor } from './student-editor.mjs?v=1';

const get = id => document.getElementById(id);
const root = get('teacher-panel');
const picker = get('class-picker');
const title = get('admin-title');
const cards = get('class-cards');
const roster = get('class-members');
const create = get('create-class');
const add = get('add-student');
const tabs = [...root.querySelectorAll('[data-view]')];
const formatCode = code => code.match(/.{1,4}/g).join('-');

export function teacherDashboard({ run, feedback, logout }) {
  const editor = studentEditor({ run, feedback, loadMembers });
  let view = 'dashboard';
  let groups = [];
  const dialog = get('class-dialog');
  const input = get('class-change-name');
  const confirm = dialog.querySelector('[type="submit"]');
  const cancel = dialog.querySelector('.cancel-change');
  let selectedClass = null;
  let deleting = false;

  function closeChange() {
    dialog.close();
    selectedClass = null;
    input.value = '';
    get('class-change-label').replaceChildren();
    get('class-change-error').hidden = true;
  }

  function canConfirm() {
    if (!selectedClass) return false;
    if (deleting) return input.value === selectedClass.name;
    const name = input.value.trim().replace(/\s+/gu, ' ');
    return name !== selectedClass.name && /[\p{L}\p{N}]/u.test(name);
  }

  function openChange(group, remove) {
    feedback();
    selectedClass = group;
    deleting = remove;
    dialog.classList.toggle('deleting', remove);
    get('class-dialog-title').textContent = remove ? 'Delete class?' : 'Edit class name';
    get('delete-warning').hidden = !remove;
    const label = get('class-change-label');
    if (remove) {
      const name = document.createElement('strong');
      name.textContent = group.name;
      label.replaceChildren('Type ', name, ' exactly to confirm.');
    } else {
      label.textContent = 'Class name';
    }
    input.value = remove ? '' : group.name;
    confirm.textContent = remove ? 'Delete class' : 'Save name';
    confirm.disabled = true;
    dialog.showModal();
    if (!remove) input.select();
  }

  input.addEventListener('input', () => { confirm.disabled = !canConfirm(); });
  cancel.addEventListener('click', closeChange);
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    if (!cancel.disabled) closeChange();
  });
  get('class-change').addEventListener('submit', async event => {
    event.preventDefault();
    if (!canConfirm() || confirm.disabled) return;
    const group = selectedClass;
    await run(async () => {
      const classId = group.id;
      let message;
      if (deleting) {
        await api('/classes/delete', { classId, confirmName: input.value });
        groups = groups.filter(item => item.id !== classId);
        message = group.name + ' deleted.';
      } else {
        const result = await api('/classes/rename', { classId, currentName: group.name, name: input.value });
        group.name = result.name;
        message = 'Class renamed to ' + group.name + '.';
      }
      closeChange();
      draw();
      feedback(message);
    });
    confirm.disabled = !canConfirm();
  });

  function reset() {
    editor.close();
    closeChange();
    root.hidden = true;
    document.body.classList.remove('show-teacher');
    get('teacher-name').textContent = get('teacher-email').textContent = '';
    get('teacher-status').textContent = get('teacher-error').textContent = '';
    get('teacher-status').hidden = get('teacher-error').hidden = true;
    groups = [];
    cards.replaceChildren();
    picker.replaceChildren();
    roster.replaceChildren();
    add.reset();
    create.reset();
  }

  function renderMembers({ members }) {
    get('roster').hidden = false;
    get('no-members').hidden = members.length > 0;
    get('roster-title').textContent = 'Students (' + members.length + ')';
    roster.replaceChildren(...members.map(student => {
      const item = document.createElement('li');
      const email = document.createElement('small');
      const name = document.createElement('span');
      name.textContent = student.firstName + ' ' + student.surname;
      email.textContent = student.email;
      if (student.id) {
        const button = document.createElement('button');
        button.type = 'button';
        button.setAttribute('aria-haspopup', 'dialog');
        button.append(name, email);
        button.addEventListener('click', () => editor.open(student, picker.value));
        item.append(button);
      } else {
        item.append(name, email);
      }
      return item;
    }));
  }

  async function loadMembers() {
    roster.replaceChildren();
    get('roster').hidden = true;
    add.reset();
    if (picker.value) renderMembers(await api('/classes/members', { classId: picker.value }));
  }

  function renderCard(group) {
    const card = get('class-template').content.firstElementChild.cloneNode(true);
    card.querySelector('h3').textContent = group.name;
    card.querySelector('.student-count span').textContent =
      group.studentCount + (group.studentCount === 1 ? ' student' : ' students');
    const code = card.querySelector('.code-value');
    code.textContent = group.code ? formatCode(group.code) : 'Not saved';
    const copy = card.querySelector('.copy-code');
    copy.hidden = !group.code;
    copy.setAttribute('aria-label', 'Copy class code for ' + group.name);
    copy.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(code.textContent);
        if (card.isConnected) feedback('Class code copied.');
      } catch {
        if (card.isConnected) feedback('Select the class code to copy it manually.', true);
      }
    });
    const students = card.querySelector('.view-students');
    students.hidden = view === 'classes';
    students.setAttribute('aria-label', 'View students in ' + group.name);
    students.addEventListener('click', () => navigate('students', group.id));
    const tools = card.querySelector('.class-tools');
    tools.hidden = view !== 'classes';
    const rename = tools.querySelector('.rename-class');
    rename.setAttribute('aria-label', 'Edit name of ' + group.name);
    rename.addEventListener('click', () => openChange(group, false));
    const remove = tools.querySelector('.delete-class');
    remove.setAttribute('aria-label', 'Delete class ' + group.name);
    remove.addEventListener('click', () => openChange(group, true));
    const replace = card.querySelector('.replace-code');
    replace.hidden = view !== 'classes';
    replace.querySelector('summary').setAttribute('aria-label', 'Replace class code for ' + group.name);
    replace.querySelector('button').addEventListener('click', () => run(async () => {
      const result = await api('/classes/code', { classId: group.id });
      group.code = result.code;
      code.textContent = formatCode(result.code);
      copy.hidden = false;
      replace.open = false;
      feedback('The new code for ' + group.name + ' is ready.');
    }));
    return card;
  }

  function draw() {
    get('no-classes').hidden = groups.length !== 0;
    cards.replaceChildren(...groups.map(renderCard));
  }

  async function show(next, id, focus = true) {
    view = next;
    for (const tab of tabs) {
      if (tab.dataset.view === view) {
        tab.setAttribute('aria-current', 'page');
        title.textContent = tab.textContent;
      } else tab.removeAttribute('aria-current');
    }
    document.title = title.textContent + ' | CSRevision';
    get('classes-view').hidden = view !== 'classes';
    get('dashboard-view').hidden = view === 'students';
    get('students-view').hidden = view !== 'students';
    get('new-class').hidden = view !== 'dashboard';
    get('no-classes').hidden = get('no-register').hidden = true;
    get('register-fields').hidden = get('roster').hidden = true;
    cards.replaceChildren();
    roster.replaceChildren();
    if (focus) title.focus();
    const selected = id || picker.value;
    groups = (await api('/classes/cards', {})).classes;
    if (view !== 'students') return draw();
    get('no-register').hidden = !!groups.length;
    get('new-class').hidden = !!groups.length;
    get('register-fields').hidden = !groups.length;
    picker.replaceChildren(...groups.map(group => new Option(group.name, group.id)));
    if (groups.some(group => group.id === selected)) picker.value = selected;
    await loadMembers();
  }

  function navigate(next, id) {
    return run(() => show(next, id));
  }
  for (const tab of tabs) tab.addEventListener('click', () => navigate(tab.dataset.view));
  get('teacher-sign-out').addEventListener('click', logout);
  get('new-class').addEventListener('click', async () => {
    await navigate('classes');
    if (view === 'classes') get('class-name').focus();
  });
  picker.addEventListener('change', () => run(loadMembers));
  create.addEventListener('submit', event => {
    event.preventDefault();
    run(async () => {
      const result = await api('/classes', { name: get('class-name').value });
      create.reset();
      groups.unshift({ ...result, studentCount: 0 });
      draw();
      feedback(result.name + ' created.');
    });
  });
  add.addEventListener('submit', event => {
    event.preventDefault();
    run(async () => {
      const result = await api('/classes/add', { classId: picker.value, email: get('student-email').value });
      add.reset();
      renderMembers(result);
      feedback('The student is in this class.');
    });
  });
  return {
    reset, home: () => navigate('dashboard'),
    async open(user) {
      get('teacher-name').textContent = user.firstName + ' ' + user.surname;
      get('teacher-email').textContent = user.email;
      root.hidden = false;
      document.body.classList.add('show-teacher');
      await show('dashboard', null, false);
    }
  };
}
