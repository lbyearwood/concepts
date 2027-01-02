// Inlined first in the public shell. Start a new authorised request for this
// document while its styles, navigation and modules are still downloading.
(() => {
  const local = ['localhost', '127.0.0.1'].includes(location.hostname);
  const origin = local ? 'http://' + location.hostname + ':8787' : 'https://api.csrevision.org.uk';
  let path = location.pathname.replace(/\/$/, '/index.html');
  if (!path.endsWith('.html')) path += '.html';

  // A sign-out during startup must invalidate the in-flight response too.
  const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('csrevision-session') : null;
  const controller = new AbortController();
  const stop = () => { controller.abort(); channel?.close(); };
  if (channel) channel.onmessage = () => { stop(); location.reload(); };
  window.addEventListener('pagehide', stop, {once:true});
  const timer = setTimeout(() => controller.abort(), 15000);
  const request = fetch(origin + '/revision' + path, {
    credentials:'include', cache:'no-store', redirect:'error', referrerPolicy:'no-referrer',
    signal:controller.signal
  }).then(async response => {
    const seconds = Number(response.headers.get('X-CSR-Access-Seconds'));
    const expiry = Date.now() + seconds * 1000;
    const html = response.ok ? await response.text() : '';
    return {response, expiry, html};
  }).catch(() => null).finally(() => clearTimeout(timer));

  // Hand off once, after revision.mjs has installed its own session listener.
  window.takeRevision = () => {
    delete window.takeRevision;
    channel?.close();
    return request;
  };
})();
