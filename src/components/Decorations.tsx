"use client";

import { useEffect, useRef } from "react";

/** Gentle falling snow on a canvas behind everything. */
export function Snow({ density = 70 }: { density?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    let width = 0;
    let height = 0;
    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);
    const flakes = Array.from({ length: density }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      r: 0.6 + Math.random() * 2.2,
      speed: 0.25 + Math.random() * 0.7,
      drift: Math.random() * Math.PI * 2,
      alpha: 0.25 + Math.random() * 0.55,
    }));
    let frame = 0;
    const draw = () => {
      ctx.clearRect(0, 0, width, height);
      for (const f of flakes) {
        f.y += f.speed;
        f.drift += 0.01;
        f.x += Math.sin(f.drift) * 0.3;
        if (f.y > height + 5) {
          f.y = -5;
          f.x = Math.random() * width;
        }
        ctx.beginPath();
        ctx.fillStyle = `rgba(255,255,255,${f.alpha})`;
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fill();
      }
      frame = requestAnimationFrame(draw);
    };
    draw();
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
    };
  }, [density]);
  return <canvas ref={ref} aria-hidden className="pointer-events-none fixed inset-0 h-full w-full" />;
}

const BULB_COLORS = ["#f1d78f", "#d9455a", "#7fd1a8", "#8fc3e8"];

/** A string of warm fairy lights along the top edge. */
export function FairyLights({ count = 24 }: { count?: number }) {
  const points = Array.from({ length: count }, (_, i) => {
    const x = (i + 0.5) * (1000 / count);
    const y = 14 + Math.sin((i / count) * Math.PI * 4) * 6 + 8;
    return { x, y, color: BULB_COLORS[i % BULB_COLORS.length], delay: (i * 0.37) % 3 };
  });
  const path = points.map((p, i) => `${i === 0 ? "M" : "L"}${p.x} ${p.y - 6}`).join(" ");
  return (
    <svg aria-hidden viewBox="0 0 1000 40" preserveAspectRatio="none" className="pointer-events-none absolute inset-x-0 top-0 h-10 w-full">
      <path d={path} stroke="rgba(255,255,255,0.18)" strokeWidth="1.2" fill="none" />
      {points.map((p) => (
        <g key={p.x} className="animate-twinkle" style={{ animationDelay: `${p.delay}s` }}>
          <circle cx={p.x} cy={p.y} r="7" fill={p.color} opacity="0.18" />
          <ellipse cx={p.x} cy={p.y} rx="2.6" ry="3.6" fill={p.color} />
        </g>
      ))}
    </svg>
  );
}

export function StarIcon({ className = "h-6 w-6" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <path
        d="M12 1.8l2.6 6.4 6.9.5-5.3 4.4 1.7 6.7L12 16.1l-5.9 3.7 1.7-6.7L2.5 8.7l6.9-.5z"
        fill="currentColor"
      />
    </svg>
  );
}

export function Brand({ size = "md" }: { size?: "sm" | "md" | "lg" }) {
  const text = size === "lg" ? "text-6xl md:text-7xl" : size === "md" ? "text-3xl" : "text-xl";
  const star = size === "lg" ? "h-10 w-10" : size === "md" ? "h-6 w-6" : "h-4 w-4";
  return (
    <div className="inline-flex items-center gap-2">
      <StarIcon className={`${star} text-gold drop-shadow-[0_0_12px_rgba(217,180,90,0.7)]`} />
      <span className={`font-display font-semibold tracking-tight ${text}`}>
        <span className="gold-text">Kerst</span>quiz
      </span>
    </div>
  );
}
