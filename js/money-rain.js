/*
  money-rain.js — one-shot "money rain" celebration overlay.

  Usage:
    <script src="/js/money-rain.js" defer></script>
    MoneyRain.play();               // play once (ignored during cooldown)
    MoneyRain.play({ force: true }) // play even during cooldown

  Rules built in:
  - One shared <video> for the whole page, created lazily.
  - Preloads quietly when the browser is idle, so the first play is instant.
  - Mobile (<768px wide or Save-Data) gets the 640px file (~220 KB).
  - Fades in/out because the clip starts and ends mid-shower.
  - Cooldown so it never spams (default 8s).
  - Skipped entirely for prefers-reduced-motion users.
  - Clicks pass straight through it; it never blocks the UI.
*/
(function () {
  const SRC_DESKTOP = '/media/money-rain.mp4';
  const SRC_MOBILE = '/media/money-rain-mobile.mp4';
  const FADE_MS = 350;
  const COOLDOWN_MS = 8000;

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let video = null;
  let lastPlay = 0;
  let hideTimer = null;

  function pickSrc() {
    const saveData = navigator.connection && navigator.connection.saveData;
    return window.innerWidth < 768 || saveData ? SRC_MOBILE : SRC_DESKTOP;
  }

  function ensureVideo() {
    if (video) return video;
    video = document.createElement('video');
    video.className = 'money-rain';
    video.src = pickSrc();
    video.muted = true;
    video.playsInline = true;
    video.setAttribute('playsinline', '');
    video.setAttribute('aria-hidden', 'true');
    video.preload = 'auto';
    Object.assign(video.style, {
      position: 'fixed',
      inset: '0',
      width: '100vw',
      height: '100vh',
      objectFit: 'cover',
      mixBlendMode: 'screen', // black background disappears
      pointerEvents: 'none',
      zIndex: '9999',
      opacity: '0',
      transition: `opacity ${FADE_MS}ms ease`,
      willChange: 'opacity',
    });
    video.addEventListener('timeupdate', () => {
      // start fading out just before the end so it never hard-cuts
      if (video.duration && video.duration - video.currentTime < FADE_MS / 1000) {
        video.style.opacity = '0';
      }
    });
    video.addEventListener('ended', hide);
    document.body.appendChild(video);
    return video;
  }

  function hide() {
    if (!video) return;
    video.style.opacity = '0';
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => video && video.pause(), FADE_MS);
  }

  function play(opts = {}) {
    if (reducedMotion.matches) return false;
    const now = Date.now();
    if (!opts.force && now - lastPlay < COOLDOWN_MS) return false;
    lastPlay = now;

    const v = ensureVideo();
    clearTimeout(hideTimer);
    v.currentTime = 0;
    const p = v.play();
    if (p && p.catch) p.catch(() => hide()); // autoplay blocked: fail silently
    requestAnimationFrame(() => (v.style.opacity = '0.9'));
    return true;
  }

  // Warm the file in the background once the page is idle.
  function warm() {
    if (reducedMotion.matches) return;
    const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 1500));
    idle(() => ensureVideo().load());
  }
  if (document.readyState === 'complete') warm();
  else window.addEventListener('load', warm);

  // Stop instantly if the tab is hidden mid-play.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) hide();
  });

  window.MoneyRain = { play, hide };
})();
