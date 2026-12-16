"use client";

/** Circular countdown. `remainingMs` null means no timer. */
export function TimerRing({
  remainingMs,
  totalMs,
  size = 120,
  paused = false,
}: {
  remainingMs: number | null;
  totalMs: number;
  size?: number;
  paused?: boolean;
}) {
  if (remainingMs == null) return null;
  const seconds = Math.ceil(remainingMs / 1000);
  const fraction = totalMs > 0 ? Math.max(0, Math.min(1, remainingMs / totalMs)) : 0;
  const r = 45;
  const circumference = 2 * Math.PI * r;
  const urgent = seconds <= 5 && seconds > 0 && !paused;
  const color = seconds === 0 ? "#6b7280" : urgent ? "#d9455a" : "#d9b45a";
  return (
    <div className="relative" style={{ width: size, height: size }} aria-label={`${seconds} seconden`}>
      <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
        <circle cx="50" cy="50" r={r} stroke="rgba(255,255,255,0.12)" strokeWidth="7" fill="rgba(10,20,40,0.6)" />
        <circle
          cx="50"
          cy="50"
          r={r}
          stroke={color}
          strokeWidth="7"
          fill="none"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - fraction)}
          style={{ transition: "stroke-dashoffset 0.25s linear, stroke 0.3s" }}
        />
      </svg>
      <div
        className={`absolute inset-0 flex items-center justify-center font-display font-semibold ${urgent ? "animate-pulse" : ""}`}
        style={{ fontSize: size * 0.36, color }}
      >
        {paused ? "II" : seconds}
      </div>
    </div>
  );
}
