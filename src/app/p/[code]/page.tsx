"use client";

import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Brand, Snow } from "@/components/Decorations";
import { formatPoints, useConfetti } from "@/components/Standings";
import { TILE_STYLES, TileShape } from "@/components/Tiles";
import { TimerRing } from "@/components/TimerRing";
import { useCountdown, useLiveState, useServerOffset } from "@/lib/live";
import { ensurePlayerAuth, errorText, supabase } from "@/lib/supabase";
import type { PlayerState } from "@/lib/types";

const storageKey = (code: string) => `kerstquiz:player:${code}`;

export default function PlayerPage() {
  const params = useParams<{ code: string }>();
  const code = (params.code ?? "").toUpperCase();
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [checking, setChecking] = useState(true);
  const [setupError, setSetupError] = useState<string | null>(null);

  // Rejoin automatically after a refresh or a locked screen.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await ensurePlayerAuth();
        const saved = localStorage.getItem(storageKey(code));
        if (saved) {
          const { data } = await supabase().rpc("join_session", { p_code: code, p_name: "" });
          if (!cancelled && data?.session_id) setSessionId(data.session_id);
          else localStorage.removeItem(storageKey(code));
        }
      } catch (e) {
        if (!cancelled) setSetupError(errorText(e));
      } finally {
        if (!cancelled) setChecking(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [code]);

  return (
    <main className="relative flex min-h-dvh flex-col overflow-hidden">
      <Snow density={35} />
      <div className="relative z-10 flex min-h-dvh flex-col px-5 pb-[max(env(safe-area-inset-bottom),1.25rem)] pt-5">
        {checking ? (
          <Centered>
            <Brand />
            <p className="mt-4 text-cream/60">Verbinden…</p>
          </Centered>
        ) : setupError ? (
          <Centered>
            <Brand />
            <p className="mt-6 text-berry-2">{setupError}</p>
            <button className="btn btn-ghost mt-6" onClick={() => location.reload()}>
              Opnieuw proberen
            </button>
          </Centered>
        ) : sessionId ? (
          <Game sessionId={sessionId} code={code} />
        ) : (
          <JoinForm
            code={code}
            onJoined={(id) => {
              localStorage.setItem(storageKey(code), id);
              setSessionId(id);
            }}
          />
        )}
      </div>
    </main>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-1 flex-col items-center justify-center text-center animate-rise">{children}</div>;
}

function JoinForm({ code, onJoined }: { code: string; onJoined: (sessionId: string) => void }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Centered>
      <Brand size="md" />
      <p className="mt-2 text-cream/60">
        Code <span className="font-semibold tracking-widest text-gold">{code}</span>
      </p>
      <form
        className="glass mt-8 w-full max-w-sm space-y-4 rounded-3xl p-6 text-left"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          const { data, error } = await supabase().rpc("join_session", { p_code: code, p_name: name });
          setBusy(false);
          if (error) setError(errorText(error));
          else onJoined(data.session_id);
        }}
      >
        <label htmlFor="name" className="label">
          Jouw naam
        </label>
        <input
          id="name"
          className="input py-3 text-xl"
          maxLength={24}
          autoComplete="nickname"
          placeholder="Bijvoorbeeld Kerstman Kees"
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoFocus
        />
        {error ? <p className="text-sm text-berry-2">{error}</p> : null}
        <button className="btn btn-gold w-full py-4 text-lg" disabled={busy || name.trim() === ""}>
          {busy ? "Even geduld…" : "Doe mee"}
        </button>
      </form>
    </Centered>
  );
}

function Game({ sessionId, code }: { sessionId: string; code: string }) {
  const load = useCallback(async () => {
    const { data, error } = await supabase().rpc("get_player_state", { p_session: sessionId });
    if (error) throw error;
    return data as PlayerState;
  }, [sessionId]);
  const [playerId, setPlayerId] = useState<string | null>(null);
  const tables = [
    { table: "game_sessions", filter: `id=eq.${sessionId}` },
    ...(playerId ? [{ table: "players", filter: `id=eq.${playerId}` }] : []),
  ];
  const { data: state, error, connected, refresh } = useLiveState(load, {
    channel: `player-${sessionId}`,
    tables,
    pollMs: 3000,
  });
  useEffect(() => {
    if (state?.player.id) setPlayerId(state.player.id);
  }, [state?.player.id]);
  const offset = useServerOffset(state?.server_now);

  if (!state) {
    return (
      <Centered>
        <Brand />
        <p className="mt-4 text-cream/60">{error ? errorText(error) : "Laden…"}</p>
      </Centered>
    );
  }

  const { session, player } = state;

  return (
    <>
      <header className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="truncate font-semibold">{player.name}</div>
          <div className="text-xs text-cream/50">
            {connected ? "Verbonden" : "Opnieuw verbinden…"} · code {code}
          </div>
        </div>
        <div className="text-right">
          <div className="font-display text-2xl font-semibold text-gold tabular-nums">{formatPoints(player.score)}</div>
          <div className="text-xs text-cream/50">
            {player.status === "active" && session.phase !== "lobby" ? `plek ${player.rank} van ${player.total_players}` : "punten"}
          </div>
        </div>
      </header>
      <div className="flex flex-1 flex-col">
        <Screen state={state} offset={offset} onAnswered={refresh} />
      </div>
    </>
  );
}

function Screen({ state, offset, onAnswered }: { state: PlayerState; offset: number; onAnswered: () => void }) {
  const { session, player } = state;

  if (player.status === "kicked") {
    return (
      <Centered>
        <p className="font-display text-3xl">Je bent verwijderd</p>
        <p className="mt-2 text-cream/60">De quizmaster heeft je uit deze quiz gehaald.</p>
      </Centered>
    );
  }
  if (player.status === "pending") {
    return (
      <Centered>
        <p className="font-display text-3xl">Bijna binnen</p>
        <p className="mt-2 text-cream/60">De quizmaster laat je zo toe.</p>
      </Centered>
    );
  }
  if (session.status === "finished") {
    return <FinalScreen state={state} />;
  }
  if (session.paused) {
    return (
      <Centered>
        <p className="font-display text-4xl">Pauze</p>
        <p className="mt-2 text-cream/60">Tijd voor een glühwein. We gaan zo verder.</p>
      </Centered>
    );
  }

  switch (session.phase) {
    case "lobby":
      return (
        <Centered>
          <p className="font-display text-4xl leading-tight">Je doet mee!</p>
          <p className="mt-3 text-cream/60">Kijk naar het grote scherm. De quiz begint zo.</p>
        </Centered>
      );
    case "theme_intro":
      return (
        <Centered>
          <p className="text-sm uppercase tracking-[0.3em] text-gold">
            Thema {session.theme_index + 1} van {session.theme_count}
          </p>
          <p className="mt-3 font-display text-4xl leading-tight">{state.theme?.title}</p>
          {state.theme?.subtitle ? <p className="mt-2 text-cream/60">{state.theme.subtitle}</p> : null}
        </Centered>
      );
    case "question":
    case "closed":
      return <QuestionScreen state={state} offset={offset} onAnswered={onAnswered} />;
    case "reveal":
      return <RevealScreen state={state} />;
    case "leaderboard":
      return (
        <Centered>
          <p className="text-sm uppercase tracking-[0.3em] text-gold">Tussenstand</p>
          <p className="mt-3 font-display text-6xl">#{player.rank}</p>
          <p className="mt-1 text-cream/60">
            {formatPoints(player.score)} punten · {player.correct_count} goed
          </p>
          <TopThree top={state.top} />
        </Centered>
      );
    case "final":
      return <FinalScreen state={state} />;
  }
}

function TopThree({ top }: { top?: { name: string; score: number }[] }) {
  if (!top?.length) return null;
  return (
    <ol className="glass mt-8 w-full max-w-sm space-y-1 rounded-2xl p-4 text-left">
      {top.map((t, i) => (
        <li key={t.name} className="flex justify-between">
          <span>
            <span className="mr-2 text-gold">{i + 1}.</span>
            {t.name}
          </span>
          <span className="tabular-nums">{formatPoints(t.score)}</span>
        </li>
      ))}
    </ol>
  );
}

function QuestionScreen({ state, offset, onAnswered }: { state: PlayerState; offset: number; onAnswered: () => void }) {
  const q = state.question!;
  const remaining = useCountdown(state.session.question_deadline, offset);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [picked, setPicked] = useState<number | null>(null);
  const closed = state.session.phase === "closed" || (remaining !== null && remaining <= 0);
  const answered = Boolean(state.my_answer) || picked !== null;

  async function send(choice: number | null, typed: string | null) {
    setBusy(true);
    setError(null);
    if (choice !== null) setPicked(choice);
    const { error } = await supabase().rpc("submit_answer", {
      p_session: state.session.id,
      p_choice: choice,
      p_text: typed,
    });
    setBusy(false);
    if (error && !/al beantwoord/.test(error.message)) {
      setPicked(null);
      setError(errorText(error));
    }
    onAnswered();
    if ("vibrate" in navigator) navigator.vibrate?.(30);
  }

  const chosen = state.my_answer?.choice_index ?? picked;

  return (
    <div className="flex flex-1 flex-col gap-4 pt-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs uppercase tracking-[0.25em] text-gold">
          {state.theme?.title} · vraag {state.session.question_index + 1}
        </p>
        <TimerRing remainingMs={remaining} totalMs={q.time_limit_ms} size={54} />
      </div>
      <h1 className="font-display text-2xl leading-snug">{q.prompt}</h1>
      {q.media_type === "image" && q.media_url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={q.media_url} alt="" className="max-h-56 w-full rounded-2xl object-contain" />
      ) : q.media_on_screen ? (
        <p className="text-sm text-cream/60">Kijk en luister naar het grote scherm.</p>
      ) : null}

      {answered && q.answer_type === "open" ? (
        <Waiting title="Antwoord verstuurd" text={`“${state.my_answer?.text_answer ?? text}”`} />
      ) : q.answer_type === "multiple_choice" ? (
        <div className="mt-auto grid flex-1 grid-cols-2 gap-3 pb-2">
          {q.options.map((option, i) => {
            const isChosen = chosen === i;
            const dimmed = (answered && !isChosen) || closed;
            return (
              <button
                key={i}
                disabled={answered || closed || busy}
                onClick={() => send(i, null)}
                className={`flex min-h-28 flex-col items-start justify-between gap-2 rounded-2xl p-4 text-left text-lg font-semibold text-white shadow-lg transition ${TILE_STYLES[i].bg} ${
                  isChosen ? `ring-4 ${TILE_STYLES[i].ring} scale-[1.02]` : ""
                } ${dimmed && !isChosen ? "opacity-35" : ""} active:scale-95`}
              >
                <TileShape index={i} className="h-6 w-6" />
                <span className="leading-tight">{option}</span>
              </button>
            );
          })}
        </div>
      ) : closed ? (
        <Waiting title="De tijd is om" text="Je hebt deze vraag niet beantwoord." />
      ) : (
        <form
          className="mt-auto space-y-3 pb-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim()) void send(null, text);
          }}
        >
          <input
            className="input py-4 text-xl"
            placeholder="Typ je antwoord"
            maxLength={200}
            value={text}
            onChange={(e) => setText(e.target.value)}
            autoFocus
          />
          <button className="btn btn-gold w-full py-4 text-lg" disabled={busy || !text.trim()}>
            Versturen
          </button>
        </form>
      )}
      {answered && q.answer_type === "multiple_choice" ? (
        <p className="text-center text-cream/70">Antwoord vastgelegd. Wachten op de rest…</p>
      ) : null}
      {closed && !answered && q.answer_type === "multiple_choice" ? (
        <p className="text-center text-cream/70">De tijd is om.</p>
      ) : null}
      {error ? <p className="text-center text-berry-2">{error}</p> : null}
    </div>
  );
}

function Waiting({ title, text }: { title: string; text: string }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center text-center animate-pop">
      <p className="font-display text-3xl">{title}</p>
      <p className="mt-2 break-words text-cream/70">{text}</p>
    </div>
  );
}

function RevealScreen({ state }: { state: PlayerState }) {
  const r = state.reveal;
  const right = r?.is_correct === true;
  const half = r?.verdict === "half";
  const pending = state.question?.answer_type === "open" && state.my_answer && r?.verdict == null;
  useConfetti(right && !half);
  if (!r) return null;
  if (r.skipped) {
    return (
      <Centered>
        <p className="font-display text-3xl">Vraag overgeslagen</p>
        <p className="mt-2 text-cream/60">Deze vraag telt niet mee.</p>
      </Centered>
    );
  }
  return (
    <Centered>
      <div
        className={`flex h-28 w-28 items-center justify-center rounded-full text-6xl animate-pop ${
          pending ? "bg-white/10" : right ? "bg-pine-2 shadow-[0_0_60px_rgba(63,163,127,0.6)]" : "bg-berry shadow-[0_0_60px_rgba(217,69,90,0.5)]"
        }`}
      >
        {pending ? "…" : right ? "✓" : "✗"}
      </div>
      <p className="mt-5 font-display text-4xl">
        {pending ? "Wordt beoordeeld" : !state.my_answer ? "Geen antwoord" : half ? "Half goed!" : right ? "Goed!" : "Helaas"}
      </p>
      {right ? <p className="mt-1 text-2xl text-gold-2">+{formatPoints(r.points)} punten</p> : null}
      <p className="mt-6 text-sm text-cream/60">Het juiste antwoord</p>
      <p className="mt-1 text-xl font-semibold">{r.correct_answer}</p>
      {r.explanation ? <p className="mt-3 max-w-sm text-sm text-cream/60">{r.explanation}</p> : null}
    </Centered>
  );
}

function FinalScreen({ state }: { state: PlayerState }) {
  const { player, session } = state;
  const revealed = session.status === "finished" || session.final_step >= 3;
  useConfetti(revealed && player.rank <= 3, player.rank === 1);
  return (
    <Centered>
      <p className="text-sm uppercase tracking-[0.3em] text-gold">Finale</p>
      {revealed ? (
        <>
          <p className="mt-3 font-display text-7xl">#{player.rank}</p>
          <p className="mt-2 text-xl">{player.rank === 1 ? "Jij bent de kerstquizkampioen!" : "Bedankt voor het meespelen!"}</p>
          <p className="mt-1 text-cream/60">
            {formatPoints(player.score)} punten · {player.correct_count} goed
          </p>
          <TopThree top={state.top} />
        </>
      ) : (
        <p className="mt-4 font-display text-3xl">Kijk naar het grote scherm…</p>
      )}
    </Centered>
  );
}
