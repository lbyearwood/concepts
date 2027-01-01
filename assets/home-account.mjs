import { api } from './account-api.mjs?v=3';
import { onSessionChange } from './account-session.mjs?v=1';
import { pageAccount } from './account-menu.mjs?v=5';

const anchor = document.querySelector('.home-account');
const inRevision = !!anchor.closest('.revision-account');
const menu = pageAccount(anchor, () => {
  revision++;
  if (inRevision) location.replace(anchor.href);
  else anchor.focus();
});

// A late session response must not restore an old menu after a change of account.
let revision = 0;
async function refresh() {
  const current = ++revision;
  try {
    const { account } = await api('/session');
    if (current === revision) menu.update(account);
  } catch {
    if (current === revision) menu.update(null);
  }
}
onSessionChange(() => {
  menu.update(null);
  refresh();
});
refresh();
window.addEventListener('pageshow', event => {
  if (event.persisted) refresh();
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) refresh();
});
