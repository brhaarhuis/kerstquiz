"use client";

import confetti from "canvas-confetti";
import { useEffect } from "react";
import type { Player } from "@/lib/types";
import { StarIcon } from "./Decorations";

export function rankPlayers(players: Player[]) {
  const active = players.filter((p) => p.status === "active").sort((a, b) => b.score - a.score || a.joined_at.localeCompare(b.joined_at));
  let lastScore: number | null = null;
  let lastRank = 0;
  return active.map((p, i) => {
    const rank = p.score === lastScore ? lastRank : i + 1;
    lastScore = p.score;
    lastRank = rank;
    return { ...p, rank };
  });
}

export function formatPoints(n: number) {
  return n.toLocaleString("nl-NL");
}

const PODIUM = [
  { place: 2, height: "h-40", color: "from-[#c9ced6] to-[#7d8796]", label: "2" },
  { place: 1, height: "h-56", color: "from-[#f1d78f] to-[#a8812f]", label: "1" },
  { place: 3, height: "h-28", color: "from-[#d9a273] to-[#8a5430]", label: "3" },
];

/**
 * Podium for the top 3. `visible` controls how many places are revealed (3 = only third place,
 * 1 = all), used by the dramatic final.
 */
export function Podium({ players, revealFrom = 1 }: { players: ReturnType<typeof rankPlayers>; revealFrom?: number }) {
  const byPlace = (place: number) => players[place - 1];
  return (
    <div className="flex items-end justify-center gap-6">
      {PODIUM.map((slot) => {
        const p = byPlace(slot.place);
        const shown = slot.place >= revealFrom && p;
        return (
          <div key={slot.place} className="flex w-56 flex-col items-center">
            <div className={`mb-3 min-h-24 text-center transition-all duration-700 ${shown ? "opacity-100" : "translate-y-4 opacity-0"}`}>
              {shown ? (
                <div className="animate-pop">
                  {slot.place === 1 ? <StarIcon className="mx-auto mb-1 h-9 w-9 text-gold drop-shadow-[0_0_16px_rgba(217,180,90,0.9)]" /> : null}
                  <div className="font-display text-3xl font-semibold leading-tight">{p.name}</div>
                  <div className="text-xl text-gold-2">{formatPoints(p.score)} punten</div>
                </div>
              ) : null}
            </div>
            <div
              className={`relative flex w-full ${slot.height} items-start justify-center rounded-t-2xl bg-gradient-to-b ${slot.color} pt-3 shadow-[0_-10px_40px_rgba(0,0,0,0.35)]`}
            >
              <span className="font-display text-6xl font-bold text-black/40">{slot.label}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function RankingList({
  players,
  previous,
  start = 0,
  limit = 20,
}: {
  players: ReturnType<typeof rankPlayers>;
  previous?: Record<string, number>;
  start?: number;
  limit?: number;
}) {
  const rows = players.slice(start, start + limit);
  return (
    <ol className="space-y-2">
      {rows.map((p, i) => {
        const before = previous?.[p.id];
        const moved = before ? before - p.rank : 0;
        return (
          <li
            key={p.id}
            className="glass flex animate-rise items-center gap-4 rounded-xl px-5 py-2.5"
            style={{ animationDelay: `${i * 60}ms` }}
          >
            <span className="w-10 text-right font-display text-2xl font-semibold text-gold">{p.rank}</span>
            <span className="flex-1 truncate text-xl font-medium">{p.name}</span>
            <span className="w-14 text-sm">
              {moved > 0 ? <span className="text-emerald-300">▲ {moved}</span> : moved < 0 ? <span className="text-rose-300">▼ {-moved}</span> : null}
            </span>
            <span className="w-24 text-right text-sm text-cream/60">{p.correct_count} goed</span>
            <span className="w-32 text-right text-xl font-semibold tabular-nums">{formatPoints(p.score)}</span>
          </li>
        );
      })}
    </ol>
  );
}

export function useConfetti(active: boolean, big = false) {
  useEffect(() => {
    if (!active) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const colors = ["#f1d78f", "#d9b45a", "#d9455a", "#ffffff", "#3fa37f"];
    confetti({ particleCount: big ? 160 : 80, spread: big ? 110 : 70, origin: { y: 0.6 }, colors });
    if (!big) return;
    const end = Date.now() + 3500;
    const id = setInterval(() => {
      if (Date.now() > end) return clearInterval(id);
      confetti({ particleCount: 6, angle: 60, spread: 60, origin: { x: 0 }, colors });
      confetti({ particleCount: 6, angle: 120, spread: 60, origin: { x: 1 }, colors });
    }, 120);
    return () => clearInterval(id);
  }, [active, big]);
}
