"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useMemo, useState } from "react";
import { HostGate, HostHeader } from "@/components/HostGate";
import { QrCode } from "@/components/QrCode";
import { formatPoints, rankPlayers } from "@/components/Standings";
import { TILE_STYLES, TileShape } from "@/components/Tiles";
import { TimerRing } from "@/components/TimerRing";
import { groupAnswers } from "@/lib/grading";
import { hostAction, joinUrl, useHostState } from "@/lib/hostState";
import { useCountdown } from "@/lib/live";
import { errorText } from "@/lib/supabase";
import type { HostState, Player, Verdict } from "@/lib/types";

const PHASE_LABEL: Record<string, string> = {
  lobby: "Wachtruimte",
  theme_intro: "Introductie thema",
  question: "Vraag staat open",
  closed: "Antwoorden gesloten",
  reveal: "Antwoord onthuld",
  leaderboard: "Tussenstand",
  final: "Finale",
};

export default function SessionControlPage() {
  return <HostGate>{() => <Control />}</HostGate>;
}

function Control() {
  const { id } = useParams<{ id: string }>();
  const { data: state, error, connected, refresh, offset } = useHostState(id, "control");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function act(action: string, payload: Record<string, unknown> = {}) {
    setBusy(true);
    setMessage(null);
    try {
      await hostAction(id, action, payload);
      await refresh();
    } catch (e) {
      setMessage(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  if (!state) return <p className="p-10 text-cream/60">{error ? errorText(error) : "Laden…"}</p>;
  const { session } = state;

  return (
    <div className="min-h-dvh">
      <HostHeader title={session.quiz_title} back={{ href: "/host", label: "Startscherm" }} />
      <div className="mx-auto grid max-w-7xl gap-6 px-6 py-6 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-6">
          <TopBar state={state} connected={connected} />
          {message ? <p className="rounded-xl bg-berry/30 px-4 py-2 text-sm">{message}</p> : null}
          {session.status === "finished" ? (
            <div className="glass rounded-2xl p-5">
              <p className="font-display text-2xl">Deze quiz is beëindigd.</p>
              <p className="mt-1 text-cream/60">De eindstand is bewaard in de quizgeschiedenis.</p>
              <div className="mt-4 flex gap-2">
                <button className="btn btn-ghost" disabled={busy} onClick={() => act("reopen")}>
                  Toch heropenen
                </button>
                <Link href="/host" className="btn btn-gold">
                  Naar het startscherm
                </Link>
              </div>
            </div>
          ) : (
            <Controls state={state} busy={busy} act={act} />
          )}
          <CurrentQuestion state={state} busy={busy} act={act} offset={offset} />
        </div>
        <PlayersPanel state={state} busy={busy} act={act} />
      </div>
    </div>
  );
}

function TopBar({ state, connected }: { state: HostState; connected: boolean }) {
  const { session } = state;
  const active = state.players.filter((p) => p.status === "active").length;
  return (
    <div className="glass flex flex-wrap items-center justify-between gap-4 rounded-2xl p-4">
      <div className="flex items-center gap-4">
        {session.phase === "lobby" ? <QrCode value={joinUrl(session.code)} size={88} /> : null}
        <div>
          <div className="text-xs uppercase tracking-widest text-cream/50">Deelnamecode</div>
          <div className="font-display text-4xl font-semibold tracking-[0.15em] text-gold">{session.code}</div>
          <div className="text-xs text-cream/50">{joinUrl(session.code)}</div>
        </div>
      </div>
      <div className="text-center">
        <div className="text-3xl font-semibold">{active}</div>
        <div className="text-xs text-cream/50">spelers</div>
      </div>
      <div className="text-right">
        <div className="text-sm">
          <span className={`mr-2 inline-block h-2.5 w-2.5 rounded-full ${connected ? "bg-emerald-400" : "bg-amber-400 animate-pulse"}`} />
          {session.paused ? "Gepauzeerd" : PHASE_LABEL[session.phase]}
        </div>
        <div className="text-xs text-cream/50">
          Thema {session.theme_index + 1}/{state.themes.length} · vraag {session.question_index + 1}
        </div>
        <button
          className="btn btn-pine mt-2 text-sm"
          onClick={() => window.open(`/present/${session.id}`, "kerstquiz-scherm", "popup,width=1280,height=720")}
        >
          Open presentatiescherm ↗
        </button>
      </div>
    </div>
  );
}

function primaryAction(state: HostState): { label: string; action: string } | null {
  const { session } = state;
  const theme = state.themes[session.theme_index];
  const lastQuestion = theme ? session.question_index + 1 >= theme.question_count : true;
  const lastTheme = session.theme_index + 1 >= state.themes.length;
  switch (session.phase) {
    case "lobby":
      return { label: "Start de quiz", action: "start" };
    case "theme_intro":
      return { label: "Eerste vraag tonen", action: "next" };
    case "question":
      return state.question?.answer_type === "open"
        ? { label: "Sluit antwoorden en beoordeel", action: "close" }
        : { label: "Onthul het antwoord", action: "reveal" };
    case "closed":
      return { label: "Onthul het antwoord", action: "reveal" };
    case "reveal":
      return lastQuestion ? { label: "Toon de tussenstand", action: "leaderboard" } : { label: "Volgende vraag", action: "next" };
    case "leaderboard":
      return lastTheme ? { label: "Naar de finale", action: "final" } : { label: "Start het volgende thema", action: "next" };
    case "final":
      if (session.final_step === 0) return { label: "Onthul plaats 3", action: "next" };
      if (session.final_step === 1) return { label: "Onthul plaats 2", action: "next" };
      if (session.final_step === 2) return { label: "Onthul de winnaar", action: "next" };
      if (session.final_step === 3) return { label: "Toon de volledige ranglijst", action: "next" };
      return { label: "Quiz beëindigen", action: "end" };
  }
}

function Controls({ state, busy, act }: { state: HostState; busy: boolean; act: (a: string, p?: Record<string, unknown>) => void }) {
  const { session } = state;
  const primary = primaryAction(state);
  const inQuestion = ["question", "closed", "reveal"].includes(session.phase);
  return (
    <div className="glass space-y-4 rounded-2xl p-5">
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn btn-ghost px-5 py-4" disabled={busy || session.phase === "lobby"} onClick={() => act("previous")}>
          ← Vorige
        </button>
        {primary ? (
          <button
            className="btn btn-gold flex-1 py-4 text-xl"
            disabled={busy || session.paused}
            onClick={() => {
              if (primary.action === "end" && !confirm("De quiz beëindigen? De eindstand wordt bewaard.")) return;
              act(primary.action);
            }}
          >
            {primary.label} →
          </button>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-2">
        {session.paused ? (
          <button className="btn btn-berry" disabled={busy} onClick={() => act("resume")}>
            ▶ Hervat
          </button>
        ) : (
          <button className="btn btn-ghost" disabled={busy || session.phase === "lobby"} onClick={() => act("pause")}>
            ❚❚ Pauze
          </button>
        )}
        <button className="btn btn-ghost" disabled={busy || session.phase !== "question" || session.paused} onClick={() => act("add_time", { seconds: 10 })}>
          +10 sec
        </button>
        <button className="btn btn-ghost" disabled={busy || session.phase !== "question"} onClick={() => act("close")}>
          Sluit antwoorden
        </button>
        <button
          className="btn btn-ghost"
          disabled={busy || !inQuestion}
          onClick={() => confirm("Deze vraag overslaan? Hij telt dan voor niemand mee.") && act("skip")}
        >
          Vraag overslaan
        </button>
        <button
          className="btn btn-ghost"
          disabled={busy || !inQuestion}
          onClick={() => confirm("Deze vraag opnieuw stellen? De gegeven antwoorden op deze vraag worden gewist.") && act("reopen_question")}
        >
          Opnieuw stellen
        </button>
        <button className="btn btn-ghost" disabled={busy || session.phase === "lobby"} onClick={() => act("leaderboard")}>
          Tussenstand tonen
        </button>
        <select
          className="input py-2"
          style={{ width: "auto" }}
          value=""
          disabled={busy}
          onChange={(e) => e.target.value && act("goto_theme", { theme_index: Number(e.target.value) })}
        >
          <option value="">Spring naar thema…</option>
          {state.themes.map((t) => (
            <option key={t.id} value={t.index}>
              {t.index + 1}. {t.title}
            </option>
          ))}
        </select>
        <button
          className="btn btn-ghost text-berry-2"
          disabled={busy}
          onClick={() => confirm("De quiz nu beëindigen? De huidige stand wordt de eindstand.") && act("end")}
        >
          Quiz beëindigen
        </button>
      </div>
      {session.phase === "lobby" ? (
        <div className="flex flex-wrap gap-5 border-t border-white/10 pt-4 text-sm">
          <label className="flex items-center gap-2">
            <input type="checkbox" className="h-4 w-4 accent-[#d9b45a]" checked={session.locked} onChange={(e) => act("lock", { locked: e.target.checked })} />
            Deur dicht (geen nieuwe spelers)
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              className="h-4 w-4 accent-[#d9b45a]"
              checked={session.require_approval}
              onChange={(e) => act("require_approval", { value: e.target.checked })}
            />
            Nieuwe spelers eerst zelf toelaten
          </label>
        </div>
      ) : null}
    </div>
  );
}

function CurrentQuestion({
  state,
  busy,
  act,
  offset,
}: {
  state: HostState;
  busy: boolean;
  act: (a: string, p?: Record<string, unknown>) => void;
  offset: number;
}) {
  const remaining = useCountdown(state.session.question_deadline, offset, state.session.paused ? state.session.paused_remaining_ms : null);
  const q = state.question;
  if (!q || !["question", "closed", "reveal"].includes(state.session.phase)) return null;
  const answers = state.answers ?? [];
  const active = state.players.filter((p) => p.status === "active").length;

  return (
    <div className="glass space-y-4 rounded-2xl p-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="text-xs uppercase tracking-widest text-gold">
            {q.answer_type === "open" ? "Open vraag" : "Meerkeuze"} · {q.difficulty} · {formatPoints(q.points)} punten
          </div>
          <h2 className="mt-1 font-display text-2xl">{q.prompt}</h2>
        </div>
        <div className="flex flex-col items-center">
          {state.session.phase === "question" ? <TimerRing remainingMs={remaining} totalMs={q.time_limit_ms} size={70} paused={state.session.paused} /> : null}
          <div className="mt-1 text-sm text-cream/60">
            {answers.length}/{active} geantwoord
          </div>
        </div>
      </div>

      {q.answer_type === "multiple_choice" ? (
        <div className="grid gap-2 sm:grid-cols-2">
          {q.options.map((o, i) => {
            const count = answers.filter((a) => a.choice_index === i).length;
            return (
              <div key={i} className={`flex items-center gap-3 rounded-xl px-3 py-2 ${TILE_STYLES[i].bg} ${i === q.correct_index ? "ring-2 ring-gold-2" : "opacity-70"}`}>
                <TileShape index={i} className="h-5 w-5" />
                <span className="flex-1">{o}</span>
                {i === q.correct_index ? <span title="Juiste antwoord">✓</span> : null}
                <span className="rounded-md bg-black/25 px-2 text-sm">{count}</span>
              </div>
            );
          })}
        </div>
      ) : (
        <OpenJudging state={state} busy={busy} act={act} />
      )}

      {q.answer_type === "multiple_choice" && answers.length ? (
        <details className="text-sm">
          <summary className="cursor-pointer text-cream/60">Antwoorden per speler (en handmatig goed- of afkeuren)</summary>
          <ul className="mt-2 space-y-1">
            {answers.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-2 rounded-lg bg-white/5 px-3 py-1.5">
                <span>
                  {a.player_name}: <strong>{q.options[a.choice_index ?? 0]}</strong>{" "}
                  <span className="text-cream/50">({(a.elapsed_ms / 1000).toFixed(1)} s, {formatPoints(a.points)} p)</span>
                </span>
                <span className="flex gap-1">
                  <button className="rounded px-2 hover:bg-white/10" disabled={busy} onClick={() => act("override_answer", { answer_id: a.id, verdict: "correct" })}>
                    ✓
                  </button>
                  <button className="rounded px-2 hover:bg-white/10" disabled={busy} onClick={() => act("override_answer", { answer_id: a.id, verdict: "wrong" })}>
                    ✗
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {q.explanation ? <p className="text-sm text-cream/60">Toelichting: {q.explanation}</p> : null}
    </div>
  );
}

function OpenJudging({ state, busy, act }: { state: HostState; busy: boolean; act: (a: string, p?: Record<string, unknown>) => void }) {
  const q = state.question!;
  const answers = state.answers;
  const groups = useMemo(() => groupAnswers(answers ?? [], q.correct_answer, q.accepted_answers), [answers, q.correct_answer, q.accepted_answers]);
  const unjudgedLikely = groups.filter((g) => g.suggestion !== "unlikely" && g.items.some((i) => i.verdict == null));
  const judge = (ids: string[], verdict: Verdict) => act("judge", { answer_ids: ids, verdict });

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm">
          Juiste antwoord: <strong className="text-gold-2">{q.correct_answer}</strong>
          {q.accepted_answers.length ? <span className="text-cream/50"> (ook goed: {q.accepted_answers.join(", ")})</span> : null}
        </p>
        {unjudgedLikely.length ? (
          <button
            className="btn btn-pine text-sm"
            disabled={busy}
            onClick={() => judge(unjudgedLikely.flatMap((g) => g.items.map((i) => i.id)), "correct")}
          >
            Keur alle &quot;lijkt goed&quot; goed
          </button>
        ) : null}
      </div>
      {state.session.phase === "question" ? (
        <p className="text-sm text-cream/60">Je kunt al beoordelen terwijl er nog antwoorden binnenkomen.</p>
      ) : null}
      {groups.length === 0 ? <p className="text-cream/50">Nog geen antwoorden.</p> : null}
      <ul className="space-y-2">
        {groups.map((g) => {
          const verdicts = new Set(g.items.map((i) => i.verdict));
          const verdict = verdicts.size === 1 ? [...verdicts][0] : null;
          const ids = g.items.map((i) => i.id);
          return (
            <li
              key={g.key}
              className={`flex flex-wrap items-center gap-3 rounded-xl px-3 py-2 ${
                verdict === "correct" ? "bg-pine-2/60" : verdict === "half" ? "bg-amber-600/40" : verdict === "wrong" ? "bg-berry/40" : "bg-white/5"
              }`}
            >
              <div className="min-w-0 flex-1">
                <span className="font-semibold">&ldquo;{g.label}&rdquo;</span>
                {g.suggestion === "match" ? (
                  <span className="ml-2 rounded bg-emerald-500/30 px-1.5 text-xs">juist</span>
                ) : g.suggestion === "close" ? (
                  <span className="ml-2 rounded bg-amber-500/30 px-1.5 text-xs">lijkt goed</span>
                ) : null}
                <div className="truncate text-xs text-cream/60">{g.items.map((i) => i.player_name).join(", ")}</div>
              </div>
              <div className="flex gap-1">
                <button className={`btn px-3 py-1.5 text-sm ${verdict === "correct" ? "btn-gold" : "btn-ghost"}`} disabled={busy} onClick={() => judge(ids, "correct")}>
                  Goed
                </button>
                <button className={`btn px-3 py-1.5 text-sm ${verdict === "half" ? "btn-gold" : "btn-ghost"}`} disabled={busy} onClick={() => judge(ids, "half")}>
                  Half
                </button>
                <button className={`btn px-3 py-1.5 text-sm ${verdict === "wrong" ? "btn-berry" : "btn-ghost"}`} disabled={busy} onClick={() => judge(ids, "wrong")}>
                  Fout
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function PlayersPanel({ state, busy, act }: { state: HostState; busy: boolean; act: (a: string, p?: Record<string, unknown>) => void }) {
  const ranked = rankPlayers(state.players);
  const pending = state.players.filter((p) => p.status === "pending");
  const kicked = state.players.filter((p) => p.status === "kicked");
  const answeredIds = new Set((state.answers ?? []).map((a) => a.player_id));
  const showAnswered = state.session.phase === "question" || state.session.phase === "closed";

  function adjust(p: Player) {
    const value = prompt(`Hoeveel punten erbij voor ${p.name}? Gebruik een minteken om af te trekken, bijvoorbeeld -500.`, "500");
    if (!value) return;
    const delta = Number(value.replace(/[^\d-]/g, ""));
    if (!delta) return;
    const reason = prompt("Reden (optioneel)") ?? "";
    act("adjust_score", { player_id: p.id, delta, reason });
  }

  return (
    <aside className="glass h-fit space-y-4 rounded-2xl p-4">
      <h2 className="font-display text-xl">Spelers en stand</h2>
      {pending.length ? (
        <div className="space-y-1">
          <p className="text-xs uppercase tracking-widest text-amber-300">Wachten op toelating</p>
          {pending.map((p) => (
            <div key={p.id} className="flex items-center justify-between rounded-lg bg-amber-500/10 px-3 py-1.5">
              <span>{p.name}</span>
              <span className="flex gap-1">
                <button className="btn btn-pine px-2 py-1 text-xs" disabled={busy} onClick={() => act("approve_player", { player_id: p.id })}>
                  Toelaten
                </button>
                <button className="btn btn-ghost px-2 py-1 text-xs" disabled={busy} onClick={() => act("kick_player", { player_id: p.id })}>
                  Weigeren
                </button>
              </span>
            </div>
          ))}
        </div>
      ) : null}
      {ranked.length === 0 ? <p className="text-sm text-cream/50">Nog niemand aangesloten.</p> : null}
      <ol className="space-y-1">
        {ranked.map((p) => (
          <li key={p.id} className="group flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-white/5">
            <span className="w-6 text-right text-sm text-gold">{p.rank}</span>
            <span className="min-w-0 flex-1 truncate">
              {showAnswered ? <span className={`mr-1.5 inline-block h-2 w-2 rounded-full ${answeredIds.has(p.id) ? "bg-emerald-400" : "bg-white/20"}`} /> : null}
              {p.name}
            </span>
            <span className="text-sm tabular-nums">{formatPoints(p.score)}</span>
            <span className="flex gap-0.5 opacity-50 group-hover:opacity-100">
              <button title="Punten corrigeren" className="rounded px-1 text-xs hover:bg-white/10" disabled={busy} onClick={() => adjust(p)}>
                ±
              </button>
              <button
                title="Naam wijzigen"
                className="rounded px-1 text-xs hover:bg-white/10"
                disabled={busy}
                onClick={() => {
                  const name = prompt("Nieuwe naam", p.name);
                  if (name) act("rename_player", { player_id: p.id, name });
                }}
              >
                ✎
              </button>
              <button
                title="Verwijderen"
                className="rounded px-1 text-xs text-berry-2 hover:bg-white/10"
                disabled={busy}
                onClick={() => confirm(`${p.name} verwijderen uit de quiz?`) && act("kick_player", { player_id: p.id })}
              >
                ✕
              </button>
            </span>
          </li>
        ))}
      </ol>
      <p className="text-xs text-cream/40">± corrigeert punten, ✎ wijzigt de naam, ✕ verwijdert een speler.</p>
      {kicked.length ? (
        <details className="text-sm">
          <summary className="cursor-pointer text-cream/50">Verwijderde spelers ({kicked.length})</summary>
          {kicked.map((p) => (
            <div key={p.id} className="mt-1 flex items-center justify-between">
              <span className="text-cream/60">{p.name}</span>
              <button className="text-xs text-gold hover:underline" disabled={busy} onClick={() => act("restore_player", { player_id: p.id })}>
                Terughalen
              </button>
            </div>
          ))}
        </details>
      ) : null}
    </aside>
  );
}
