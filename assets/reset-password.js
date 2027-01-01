// Read the email link once, before any router or analytics code runs. Keep
// the token in this closure only. Opening a link never consumes it.
(() => {
  let token = location.hash.slice(1);
  history.replaceState(null, '', location.pathname);
  document.addEventListener('DOMContentLoaded', () => {
    const form = document.getElementById('recovery');
    const fields = form.querySelector('fieldset');
    const first = document.getElementById('new-password');
    const confirm = document.getElementById('confirm-password');
    const error = document.getElementById('login-error');
    const notice = document.getElementById('account-notice');
    function message(text) {
      error.textContent = text;
      error.hidden = false;
      error.focus();
    }
    function invalid() {
      token = '';
      form.reset();
      form.hidden = true;
      document.getElementById('request-new').hidden = false;
      message('This link is invalid or has expired. Request a new link to reset your password.');
    }

    if (!/^[a-f0-9]{64}$/.test(token)) return invalid();
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (fields.disabled || !token) return;
      if ([...first.value].length < 15) return message('Use at least 15 characters for your password.');
      if (first.value !== confirm.value) return message('The passwords don’t match. Enter the same password in both boxes.');
      fields.disabled = true;
      error.hidden = true;
      try {
        const [{ api, newPassword }, { sessionChanged }] = await Promise.all([
          import('./account-api.mjs?v=4'), import('./account-session.mjs?v=1')
        ]);
        const credentials = await newPassword(first.value);
        form.reset();
        await api('/password/reset', { ...credentials, token });
        token = '';
        form.hidden = true;
        notice.hidden = false;
        notice.focus();
        sessionChanged();
      } catch (e) {
        if (e.message === 'invalid_reset') return invalid();
        fields.disabled = false;
        message('We couldn’t update your password. Please try again in a moment.');
      }
    });
    fields.disabled = false;
    window.addEventListener('pagehide', () => { token = ''; form.reset(); fields.disabled = true; });
    window.addEventListener('pageshow', event => { if (event.persisted) invalid(); });
  }, { once: true });
})();
