import { useEffect, useRef } from "react";

const COLORS = ["#0F3D2E", "#9F1239", "#C89B3C", "#EFE6D5"];

export default function ConfettiBurst({ active }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    if (!active) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      return;
    }

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const width = (canvas.width = canvas.offsetWidth || 640);
    const height = (canvas.height = canvas.offsetHeight || 360);

    const particles = Array.from({ length: 34 }, () => {
      const angle = -Math.PI / 2 + (Math.random() - 0.5) * 1.3;
      const speed = 2.2 + Math.random() * 3.4;
      return {
        x: width / 2 + (Math.random() - 0.5) * 120,
        y: height * 0.36,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 0.8,
        size: 5 + Math.random() * 4,
        color: COLORS[Math.floor(Math.random() * COLORS.length)],
        rotation: Math.random() * Math.PI * 2,
        vr: (Math.random() - 0.5) * 0.12,
        alpha: 0.9,
      };
    });

    let frameId = 0;
    let tick = 0;

    const render = () => {
      tick += 1;
      ctx.clearRect(0, 0, width, height);

      let alive = false;
      for (const p of particles) {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.11; // soft drifting gravity
        p.vx *= 0.985;
        p.rotation += p.vr;
        if (tick > 52) {
          p.alpha = Math.max(0, p.alpha - 0.018);
        }
        if (p.alpha > 0.02 && p.y < height + 20) {
          alive = true;
          ctx.save();
          ctx.globalAlpha = p.alpha;
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rotation);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size * 0.55);
          ctx.restore();
        }
      }

      if (alive && tick < 110) {
        frameId = requestAnimationFrame(render);
      } else {
        ctx.clearRect(0, 0, width, height);
      }
    };

    frameId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(frameId);
  }, [active]);

  if (!active) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full"
    />
  );
}
