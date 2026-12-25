// The moves between pages: a new page slides in a little, and the last page fades out over the match instead of vanishing.
const FADE = 220;
export function createMotion(el, pages) {
  let leaving = false, timer = 0, entering = 0;
  const calm = () => matchMedia('(prefers-reduced-motion:reduce)').matches;
  return {
    get leaving() { return leaving; },
    enter(page) {
      if (!page) return;
      clearTimeout(timer); leaving = false; el.classList.remove('is-leaving');
      clearTimeout(entering); pages.classList.remove('is-new'); void pages.offsetWidth; pages.classList.add('is-new'); entering = setTimeout(() => pages.classList.remove('is-new'), 400);
    },
    leave(done) {
      if (calm()) return;
      leaving = true; el.classList.add('is-leaving'); clearTimeout(timer);
      timer = setTimeout(() => { leaving = false; el.classList.remove('is-leaving'); done(); }, FADE);
    },
    // resolves once the browser has drawn; a hidden page does not draw, so there is a limit
    painted: () => new Promise((r) => { const t = setTimeout(r, 120); requestAnimationFrame(() => requestAnimationFrame(() => { clearTimeout(t); r(); })); }),
  };
}
