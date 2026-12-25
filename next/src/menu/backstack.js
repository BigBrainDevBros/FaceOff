// Keeps the browser's Back button (and the side button of a mouse) inside the game: one step back in the menu, or the pause menu during a match,
// instead of leaving the page in the middle of a round. One history entry is held while there is somewhere to go back to.
export function createBackGuard(win, onBack) {
  let armed = false, dropping = false, want = false;
  const H = win.history;
  function sync(on) {
    want = on;
    if (dropping || want === armed) return;
    try { // refused inside some embedding pages: then Back simply leaves, as it does everywhere else
      if (want) { H.pushState({ ...(H.state || {}), fxGuard: 1 }, ''); armed = true; }
      else { armed = false; dropping = true; H.back(); }
    } catch { armed = false; dropping = false; }
  }
  win.addEventListener('popstate', () => {
    if (dropping) { dropping = false; sync(want); return; } // our own step back
    if (!armed) return;
    armed = false; onBack(); sync(want);
  });
  return { sync, get armed() { return armed; } };
}
