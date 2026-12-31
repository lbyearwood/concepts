import { api } from './account-api.mjs?v=1';
import { accountMenu } from './account-menu.mjs?v=1';

const menu = accountMenu(document.querySelector('.home-account'), async () => {
  await api('/logout', {});
  menu.update(null);
  menu.wrapper.querySelector('a').focus();
});
menu.update(null);
// Restore the correct menu on Back and after signing in on another tab.
async function refresh() {
  try { menu.update((await api('/session')).account); }
  catch { menu.update(null); }
}
window.addEventListener('pageshow', refresh);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) refresh();
});
