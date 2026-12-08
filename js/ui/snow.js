// Canvas kar yağışı efekti. start()/stop() ile kontrol edilir.
// prefers-reduced-motion açıkken (kullanıcı yine de açarsa) çok yavaş ve sakin hareket eder.

export function createSnow(canvas) {
  if (!canvas || !canvas.getContext) return { start() {}, stop() {}, get running() { return false; } };
  const ctx = canvas.getContext('2d');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let flakes = [];
  let raf = 0;
  let running = false;
  let w = 0;
  let h = 0;
  let last = 0;

  const make = (anywhere) => ({
    x: Math.random() * w,
    y: anywhere ? Math.random() * h : -8 - Math.random() * 40,
    r: 0.8 + Math.random() * 2.6,
    s: 0.35 + Math.random() * 0.9,
    d: Math.random() * Math.PI * 2,
    sway: 0.2 + Math.random() * 0.5,
    o: 0.3 + Math.random() * 0.55,
  });

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = window.innerWidth;
    h = window.innerHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const n = Math.round(Math.min(160, Math.max(40, (w * h) / 9000)));
    flakes = Array.from({ length: n }, () => make(true));
  }

  function frame(t) {
    const dt = last ? Math.min(50, t - last) / 16.67 : 1;
    last = t;
    const speed = reduced.matches ? 0.3 : 1;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#ffffff';
    for (const f of flakes) {
      f.d += 0.012 * dt;
      f.y += f.s * (0.6 + f.r / 3) * dt * speed;
      f.x += Math.sin(f.d) * f.sway * dt * speed;
      if (f.y > h + 6) Object.assign(f, make(false));
      if (f.x > w + 6) f.x = -6;
      else if (f.x < -6) f.x = w + 6;
      ctx.globalAlpha = f.o;
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    raf = requestAnimationFrame(frame);
  }

  return {
    get running() {
      return running;
    },
    start() {
      if (running) return;
      running = true;
      canvas.hidden = false;
      resize();
      window.addEventListener('resize', resize);
      last = 0;
      raf = requestAnimationFrame(frame);
    },
    stop() {
      if (!running) return;
      running = false;
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      ctx.clearRect(0, 0, w, h);
      canvas.hidden = true;
    },
  };
}
