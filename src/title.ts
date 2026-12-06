/**
 * Title screen backdrop: the doors of many stages, each held about five seconds while it drifts
 * closer, cross-fading into the next (images in public/title/, listed in index.json).
 */
export function startTitleSlides(base = `${import.meta.env.BASE_URL}title/`): void {
  const title = document.getElementById('title');
  const layers = [...document.querySelectorAll<HTMLElement>('#title .slide')];
  if (!title || layers.length < 2) return;
  void (async () => {
    let list: string[];
    try {
      list = (await (await fetch(`${base}index.json`)).json()) as string[];
    } catch {
      return;
    }
    if (!list.length) return;
    // Shuffle, so each visit opens on a different door.
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    // Warm the cache so each fade starts on a loaded image.
    list.forEach((f) => (new Image().src = base + f));
    let n = 0;
    let front = 0;
    const show = () => {
      if (title.style.display === 'none') return void clearInterval(timer);
      const next = layers[1 - front];
      next.style.backgroundImage = `url("${base}${list[n % list.length]}")`;
      // Restart the drift on the incoming layer.
      next.classList.remove('on');
      void next.offsetWidth;
      next.classList.add('on');
      layers[front].classList.remove('on');
      front = 1 - front;
      n++;
    };
    show();
    const timer = window.setInterval(show, 5000);
  })();
}
