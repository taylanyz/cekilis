// Minik canvas konfeti motoru. Canvas kendi ekran boyutuna göre ölçeklenir.
// prefers-reduced-motion açıksa hiç oynatılmaz.

const COLORS = ['#f5c451', '#e2475a', '#2fbf71', '#ffffff', '#7cc6ff', '#ff9f43'];

export function confettiBurst(canvas, { x, y, count = 160, duration = 3400 } = {}) {
  if (!canvas || !canvas.getContext) return;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const ctx = canvas.getContext('2d');
  const rect = canvas.getBoundingClientRect();
  const w = rect.width;
  const h = rect.height;
  if (!w || !h) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const ox = x ?? w / 2;
  const oy = y ?? h * 0.35;

  const parts = Array.from({ length: count }, () => {
    const a = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.15;
    const sp = 5 + Math.random() * 10;
    return {
      x: ox,
      y: oy,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp,
      w: 6 + Math.random() * 6,
      h: 8 + Math.random() * 9,
      rot: Math.random() * Math.PI,
      vr: (Math.random() - 0.5) * 0.35,
      tilt: Math.random() * Math.PI * 2,
      color: COLORS[(Math.random() * COLORS.length) | 0],
      circle: Math.random() < 0.28,
    };
  });

  const start = performance.now();
  let last = start;

  function frame(t) {
    const dt = Math.min(32, t - last) / 16.67;
    last = t;
    const elapsed = t - start;
    const fade = elapsed > duration - 900 ? Math.max(0, (duration - elapsed) / 900) : 1;
    ctx.clearRect(0, 0, w, h);
    for (const p of parts) {
      const drag = Math.pow(0.985, dt);
      p.vx *= drag;
      p.vy = p.vy * drag + 0.27 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
      p.tilt += 0.12 * dt;
      if (p.y > h + 20) continue;
      ctx.save();
      ctx.globalAlpha = fade;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      if (p.circle) {
        ctx.beginPath();
        ctx.arc(0, 0, p.w / 2.4, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const sh = p.h * Math.abs(Math.cos(p.tilt));
        ctx.fillRect(-p.w / 2, -sh / 2, p.w, sh);
      }
      ctx.restore();
    }
    if (elapsed < duration) requestAnimationFrame(frame);
    else ctx.clearRect(0, 0, w, h);
  }
  requestAnimationFrame(frame);
}
