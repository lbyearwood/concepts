import { api } from './account-api.mjs?v=2';
import { sessionChanged } from './account-session.mjs?v=1';
import { accountMenu } from './account-menu.mjs?v=3';

const menu = accountMenu(document.querySelector('.home-account'), async () => {
  await api('/logout', {});
  sessionChanged();
  menu.update(null);
  menu.wrapper.querySelector('a').focus();
});
menu.update(null);
// Restore the correct menu on Back and after signing in on another tab.
async function refresh() {
  try { menu.update((await api('/session')).account); }
  catch { menu.update(null); }
}
// Start as soon as the menu exists, without waiting for images to finish loading.
refresh();
window.addEventListener('pageshow', event => {
  if (event.persisted) refresh();
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) refresh();
});
