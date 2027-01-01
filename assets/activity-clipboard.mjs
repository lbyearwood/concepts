// Only mounted on CSRevision activity areas, never the login or account screens.
export function protectActivity(root) {
  const owner = root.ownerDocument;
  const notice = root.querySelector('.tutorial-copy-notice');
  const types = ['copy','cut','paste','dragstart','drop','contextmenu','selectstart','beforeinput','keydown'];
  const clear = () => { if (notice) notice.textContent = ''; };
  function guard(event) {
    if (root.open === false) return;
    const type = event.type;
    const target = event.target === owner || event.target === owner.body ? owner.activeElement : event.target;
    if (!target || !root.contains(target)) {
      if (type !== 'copy' && type !== 'cut') return;
      const range = owner.getSelection?.();
      if (!range || range.isCollapsed || !(root.contains(range.anchorNode) || root.contains(range.focusNode))) return;
    }
    if (type === 'beforeinput' && !/^(insertFrom(Paste|Drop|Yank)|deleteBy(Cut|Drag))/.test(event.inputType)) return;
    const editable = target?.closest?.('textarea, select, input:not([type="radio"]):not([type="checkbox"]), [contenteditable="true"]');
    if (type === 'selectstart' && (editable || !notice)) return;
    if (type === 'keydown') {
      const key = event.key.toLowerCase();
      const command = event.ctrlKey || event.metaKey;
      if (event.altKey) return;
      const clipboard = command && (key === 'v' || (!event.shiftKey && ['c','x'].includes(key)));
      const alternative = key === 'insert' && (event.ctrlKey || event.shiftKey) ||
        key === 'delete' && event.shiftKey && !command;
      if (!clipboard && !alternative && !(notice && !editable && command && key === 'a')) return;
    }
    event.preventDefault();
    if (notice && !['selectstart','dragstart'].includes(type)) {
      notice.textContent = 'Copying, cutting and pasting are disabled. Type the code into your own editor.';
    }
  }
  if (notice) root.classList.add('tutorial-copy-protected');
  for (const type of types) owner.addEventListener(type, guard, true);
  root.addEventListener('close', clear);
  return () => {
    for (const type of types) owner.removeEventListener(type, guard, true);
    root.removeEventListener('close', clear);
    if (notice) root.classList.remove('tutorial-copy-protected');
    clear();
  };
}
