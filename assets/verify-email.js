// Keep the link out of history and diagnostics. Opening it is read-only, so
// a preview or an email scanner cannot use up the student's confirmation.
(() => {
  let token = location.hash.slice(1);
  history.replaceState(null, '', location.pathname);
  document.addEventListener('DOMContentLoaded', () => {
    const form = document.getElementById('recovery');
    const submit = form.querySelector('button');
    const error = document.getElementById('login-error');
    const notice = document.getElementById('account-notice');
    function message(text) {
      error.textContent = text;
      error.hidden = false;
      error.focus();
    }
    function invalid() {
      token = '';
      form.hidden = true;
      document.getElementById('request-new').hidden = false;
      message('This verification link is invalid, has expired or has already been used.');
    }

    if (!/^[a-f0-9]{64}$/.test(token)) return invalid();
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (submit.disabled || !token) return;
      submit.disabled = true;
      error.hidden = true;
      try {
        const [{ api }, { sessionChanged }] = await Promise.all([
          import('./account-api.mjs?v=5'), import('./account-session.mjs?v=1')
        ]);
        if (!token) return;
        await api('/email/verify', { token });
        token = '';
        form.hidden = true;
        notice.hidden = false;
        notice.focus();
        sessionChanged();
      } catch (e) {
        if (e.message === 'invalid_verification') return invalid();
        submit.disabled = false;
        message('We couldn’t verify your email. Please try again in a moment.');
      }
    });
    submit.disabled = false;
    window.addEventListener('pagehide', () => { token = ''; submit.disabled = true; });
    window.addEventListener('pageshow', event => { if (event.persisted && notice.hidden) invalid(); });
  }, { once: true });
})();
