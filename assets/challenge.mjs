// Initialise Turnstile only when the signed-out form is actually visible.
export function challengeControl(action, update) {
  const block = document.getElementById('security-check');
  const widget = document.getElementById('captcha');
  const status = document.getElementById('captcha-status');
  const retry = document.getElementById('captcha-retry');
  let widgetId, token, script, stale, compact, generation = 0;
  const small = () => block.clientWidth < 310;
  // Turnstile's flexible layout needs at least 300px. Recreate the widget
  // on breakpoint changes so rotating a phone cannot cut off the challenge.
  const resize = new ResizeObserver(() => {
    if (!block.hidden && block.clientWidth && compact !== small()) show();
  });
  resize.observe(block);

  function state(value, message = '', failed = false) {
    token = value;
    status.textContent = message;
    status.hidden = !message;
    retry.hidden = !failed;
    update();
  }

  function hide() {
    generation++;
    clearTimeout(stale);
    if (widgetId !== undefined) window.turnstile.remove(widgetId);
    widgetId = undefined;
    block.hidden = true;
    state('');
  }

  function show() {
    hide();
    const current = generation;
    block.hidden = false;
    compact = small();
    state('', 'Loading security check…');
    function fail() {
      if (current === generation && !token) state('', 'The security check couldn’t load.', true);
    }
    stale = setTimeout(fail, 16000);
    function render() {
      if (current !== generation) return;
      try {
        widgetId = window.turnstile.render(widget, {
          sitekey: '0x4AAAAAAHMvvPx2bqgH8WCF',
          action: typeof action === 'function' ? action() : action,
          theme: 'light', size: compact ? 'compact' : 'flexible',
          'response-field': false, 'refresh-expired': 'auto',
          'before-interactive-callback'() { if (current === generation) clearTimeout(stale); },
          callback(value) {
            if (current === generation) { clearTimeout(stale); state(value); }
          },
          'expired-callback'() {
            if (current === generation) state('', 'Checking again…', true);
          },
          'error-callback'() { fail(); return true; },
          'timeout-callback': fail
        });
        if (!token && retry.hidden) state('');
      } catch { fail(); }
    }
    if (window.turnstile) return render();
    script?.remove();
    script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.onload = render;
    script.onerror = fail;
    document.head.append(script);
  }

  retry.addEventListener('click', show);
  return { show, hide, get token() { return token; }, get active() { return !block.hidden; } };
}
