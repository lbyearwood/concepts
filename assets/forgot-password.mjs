import { api } from './account-api.mjs?v=5';
import { challengeControl } from './challenge.mjs?v=2';

const verifying = location.pathname.endsWith('/resend-verification.html');
const form = document.getElementById('recovery');
const submit = form.querySelector('.login-submit');
const address = document.getElementById('recovery-email');
const notice = document.getElementById('account-notice');
const error = document.getElementById('login-error');
const check = challengeControl(verifying ? 'verification' : 'recovery', () => { submit.disabled = !check.token; });
const fields = form.querySelector('fieldset');

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (!check.token || fields.disabled) return;
  fields.disabled = true;
  error.hidden = true;
  try {
    await api(verifying ? '/email/request' : '/password/forgot', { email: address.value.trim(), challenge: check.token });
    check.hide();
    form.reset();
    form.hidden = true;
    notice.hidden = false;
    notice.focus();
  } catch (e) {
    error.textContent = e.message === 'captcha_failed' ? 'Complete the security check again.' :
      e.message === 'invalid_email' ? 'Enter a valid email address.' :
      e.message === 'slow_down' ? 'Please wait a minute before trying again.' :
      'We couldn’t process the request. Please try again in a moment.';
    error.hidden = false;
    fields.disabled = false;
    check.show();
    error.focus();
  }
});
fields.disabled = false;
check.show();
window.addEventListener('pagehide', () => { form.reset(); check.hide(); });
window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
