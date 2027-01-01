// Shared by the topic games. Only a winning round can trigger this once.
// The return value also selects the cheer, independently of visual motion.
export function createCelebration(game) {
  const doc = game.ownerDocument;
  const motion = doc.defaultView.matchMedia('(prefers-reduced-motion: reduce)');
  const colours = ['#ffdf17', '#00cdbb', '#f50064', '#8d54ff', '#ff8d16', '#a8ef15', '#2088ff'];
  const celebrated = new WeakSet();
  let layer, timer;

  function clear() {
    clearTimeout(timer);
    layer?.remove();
    layer = null;
  }

  function finish(round, score, total) {
    if (!game.open || doc.hidden || score !== total || total <= 0 || celebrated.has(round)) return false;
    celebrated.add(round);
    clear();
    if (motion.matches) return true;

    layer = doc.createElement('div');
    layer.className = 'game-confetti';
    layer.setAttribute('aria-hidden', 'true');
    const count = Math.min(112, Math.max(48, Math.round(game.clientWidth / 10)));
    for (let i = 0; i < count; i++) {
      const piece = doc.createElement('span');
      const style = piece.style;
      style.left = (i + Math.random()) * 100 / count + '%';
      style.backgroundColor = colours[i % colours.length];
      style.animationDelay = Math.random() * 460 + 'ms';
      style.animationDuration = (1700 + Math.random() * 500) + 'ms';
      style.setProperty('--sway', (Math.random() - 0.5) * 160 + 'px');
      style.setProperty('--spin', (i % 2 ? 1 : -1) * (360 + Math.random() * 540) + 'deg');
      layer.append(piece);
    }
    game.append(layer);
    timer = setTimeout(clear, 2700);
    return true;
  }

  game.addEventListener('close', clear);
  doc.addEventListener('visibilitychange', () => { if (doc.hidden) clear(); });
  doc.defaultView.addEventListener('pagehide', clear);
  motion.addEventListener('change', clear);
  return { finish, clear };
}
