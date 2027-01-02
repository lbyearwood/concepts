// Act on the browser's page visibility signal. Losing focus alone can also
// mean the student is using a browser control or an accessibility tool.
export function guardQuestion(page, current, onVoid) {
  function leave() {
    const entry = current();
    if (!entry || entry.saving || entry.voided) return;
    entry.voided = true;
    onVoid(entry);
  }
  page.addEventListener('visibilitychange', () => { if (page.hidden) leave(); });
  return leave;
}
