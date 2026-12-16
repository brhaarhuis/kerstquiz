"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { HostGate, HostHeader } from "@/components/HostGate";
import { formatPoints, rankPlayers } from "@/components/Standings";
import { errorText, supabase } from "@/lib/supabase";
import type { GameSession, Player } from "@/lib/types";

type Row = GameSession & { players: Player[] };

export default function HistoryPage() {
  return <HostGate>{() => <History />}</HostGate>;
}

function History() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase()
      .from("game_sessions")
      .select("*, players(*)")
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) setError(errorText(error));
    setRows((data as Row[]) ?? []);
  }, []);

  useEffect(() => {
    // Fetch on mount; state is only set after the request finishes.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  return (
    <div className="min-h-dvh">
      <HostHeader title="Quizgeschiedenis" back={{ href: "/host", label: "Startscherm" }} />
      <main className="mx-auto max-w-4xl px-6 py-10">
        <h1 className="font-display text-4xl">Quizgeschiedenis</h1>
        <p className="mt-2 text-cream/60">Alle gespeelde en lopende quizavonden, met de stand.</p>
        {error ? <p className="mt-4 text-berry-2">{error}</p> : null}
        {rows === null ? <p className="mt-6 text-cream/50">Laden…</p> : null}
        {rows?.length === 0 ? <p className="glass mt-6 rounded-2xl p-6 text-cream/70">Er is nog geen quizavond gespeeld.</p> : null}
        <ul className="mt-6 space-y-3">
          {rows?.map((s) => {
            const ranked = rankPlayers(s.players);
            return (
              <li key={s.id} className="glass rounded-2xl">
                <button className="flex w-full flex-wrap items-center justify-between gap-3 px-5 py-4 text-left" onClick={() => setOpen(open === s.id ? null : s.id)}>
                  <div>
                    <div className="font-display text-xl">{s.quiz_title}</div>
                    <div className="text-sm text-cream/50">
                      {new Date(s.created_at).toLocaleString("nl-NL", { dateStyle: "long", timeStyle: "short" })} · {ranked.length} spelers ·{" "}
                      {s.status === "finished" ? "afgelopen" : "nog bezig"}
                    </div>
                  </div>
                  <div className="text-right">
                    {ranked[0] ? (
                      <div>
                        <span className="text-cream/60">Winnaar: </span>
                        <span className="font-semibold text-gold-2">{ranked[0].name}</span>
                      </div>
                    ) : null}
                  </div>
                </button>
                {open === s.id ? (
                  <div className="border-t border-white/10 px-5 py-4">
                    <ol className="space-y-1">
                      {ranked.map((p) => (
                        <li key={p.id} className="flex justify-between">
                          <span>
                            <span className="mr-2 inline-block w-6 text-right text-gold">{p.rank}.</span>
                            {p.name}
                          </span>
                          <span className="tabular-nums">
                            {formatPoints(p.score)} <span className="text-cream/50">· {p.correct_count} goed</span>
                          </span>
                        </li>
                      ))}
                    </ol>
                    <div className="mt-4 flex flex-wrap gap-2">
                      <Link className="btn btn-pine text-sm" href={`/host/session/${s.id}`}>
                        Openen in bedieningspaneel
                      </Link>
                      <button
                        className="btn btn-ghost text-sm text-berry-2"
                        onClick={async () => {
                          if (!confirm("Deze quizavond uit de geschiedenis verwijderen?")) return;
                          const { error } = await supabase().from("game_sessions").delete().eq("id", s.id);
                          if (error) setError(errorText(error));
                          await load();
                        }}
                      >
                        Verwijderen
                      </button>
                    </div>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      </main>
    </div>
  );
}
