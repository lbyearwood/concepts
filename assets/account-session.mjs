// Share only a change signal with other CSRevision tabs. Each receiving
// page must check its own session again before displaying private content.
const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('csrevision-session') : null;

export function sessionChanged() {
  channel?.postMessage(null);
}

export function onSessionChange(callback) {
  channel?.addEventListener('message', callback);
}
