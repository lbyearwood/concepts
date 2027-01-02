import { api } from './account-api.mjs?v=3';
import { onSessionChange } from './account-session.mjs?v=1';
import { pageAccount } from './account-menu.mjs?v=6';

const anchor = document.querySelector('.home-account');
const inRevision = !!anchor.closest('.revision-account');
const menu = pageAccount(anchor, () => {
  revision++;
  if (inRevision) location.replace(anchor.href);
  else anchor.focus();
});

function update(user) {
  if (!user && inRevision) {
    document.body.replaceChildren();
    location.replace(anchor.href);
    return;
  }
  menu.update(user);
}

// A late session response must not restore an old menu after a change of account.
let revision = 0;
async function refresh() {
  const current = ++revision;
  try {
    const { account } = await api('/session');
    if (current === revision) update(account);
  } catch {
    if (current === revision) update(null);
  }
}
onSessionChange(() => {
  if (inRevision) return; // The protected page discards and rechecks its content.
  menu.update(null);
  refresh();
});
// The Worker already checked this document's session. A menu needs only
// the role, not the full profile, classes, messages or a second D1 request.
const role = anchor.closest('.revision-account')?.dataset.role;
if (role === 'student' || role === 'teacher') update({teacher:role === 'teacher'});
else refresh();
window.addEventListener('pageshow', event => {
  if (event.persisted) refresh();
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) refresh();
});
