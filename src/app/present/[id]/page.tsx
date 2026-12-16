"use client";

import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Brand, FairyLights, Snow, StarIcon } from "@/components/Decorations";
import { HostGate } from "@/components/HostGate";
import { MediaView } from "@/components/Media";
import { QrCode } from "@/components/QrCode";
import { formatPoints, Podium, rankPlayers, RankingList, useConfetti } from "@/components/Standings";
import { TILE_STYLES, TileShape } from "@/components/Tiles";
import { TimerRing } from "@/components/TimerRing";
import { displayHost, joinUrl, useHostState } from "@/lib/hostState";
import { useCountdown } from "@/lib/live";
import type { HostState } from "@/lib/types";

export default function PresentPage() {
  return <HostGate>{() => <Presentation />}</HostGate>;
}

function Presentation() {
  const { id } = useParams<{ id: string }>();
  const { data: state, error, offset } = useHostState(id, "present");
  const [isFull, setIsFull] = useState(false);

  useEffect(() => {
    const onChange = () => setIsFull(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  return (
    <main className="relative h-dvh w-full overflow-hidden">
      <Snow density={90} />
      <FairyLights count={32} />
      {!isFull ? (
        <button
          className="btn btn-ghost absolute bottom-4 right-4 z-30 text-xs opacity-40 hover:opacity-100"
          onClick={() => document.documentElement.requestFullscreen?.()}
        >
          Volledig scherm
        </button>
      ) : null}
      <div className="relative z-10 flex h-full w-full items-center justify-center">
        {/* A fixed 16:9 stage that scales to any screen. */}
        <div className="relative flex aspect-video max-h-full w-full max-w-[177.78vh] flex-col px-[4%] pb-[3%] pt-[4%]">
          {state ? <Scene state={state} offset={offset} /> : <p className="m-auto text-2xl text-cream/60">{error ? String(error) : "Laden…"}</p>}
        </div>
      </div>
    </main>
  );
}

function Scene({ state, offset }: { state: HostState; offset: number }) {
  const { session } = state;
  if (session.paused) {
    return (
      <Center>
        <p className="font-display text-[6vh] text-gold-2">Even pauze</p>
        <p className="mt-4 text-[3vh] text-cream/70">Vul je glas bij. We gaan zo verder.</p>
      </Center>
    );
  }
  if (session.status === "finished" && session.phase !== "final") return <Final state={state} forceAll />;
  switch (session.phase) {
    case "lobby":
      return <Lobby state={state} />;
    case "theme_intro":
      return <ThemeIntro state={state} />;
    case "question":
    case "closed":
      return <QuestionScene state={state} offset={offset} />;
    case "reveal":
      return <Reveal state={state} />;
    case "leaderboard":
      return <Leaderboard state={state} />;
    case "final":
      return <Final state={state} />;
  }
}

function Center({ children }: { children: React.ReactNode }) {
  return <div className="m-auto flex flex-col items-center text-center animate-rise">{children}</div>;
}

function Lobby({ state }: { state: HostState }) {
  const { session } = state;
  const players = state.players.filter((p) => p.status === "active");
  const url = joinUrl(session.code);
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-start justify-between">
        <Brand size="md" />
        <div className="text-right text-[2.2vh] text-cream/60">{session.quiz_title}</div>
      </div>
      <div className="mt-[3vh] grid flex-1 grid-cols-[auto_1fr] gap-[5vh]">
        <div className="flex flex-col items-center justify-center">
          <QrCode value={url} size={Math.round(typeof window !== "undefined" ? window.innerHeight * 0.32 : 260)} />
          <p className="mt-4 text-[2.2vh] text-cream/70">Scan met je telefoon</p>
        </div>
        <div className="flex flex-col justify-center">
          <p className="text-[2.4vh] uppercase tracking-[0.3em] text-gold">Doe mee via</p>
          <p className="mt-2 font-display text-[5vh] font-medium">{displayHost()}</p>
          <p className="mt-6 text-[2.4vh] uppercase tracking-[0.3em] text-gold">met de code</p>
          <p className="mt-2 font-display text-[12vh] font-semibold leading-none tracking-[0.12em] gold-text">{session.code}</p>
          {session.locked ? <p className="mt-4 text-[2.2vh] text-berry-2">De deur is dicht: nieuwe spelers kunnen niet meer meedoen.</p> : null}
        </div>
      </div>
      <div className="mt-[2vh]">
        <p className="mb-3 text-[2.4vh] text-cream/70">
          <span className="font-semibold text-gold-2">{players.length}</span> {players.length === 1 ? "speler" : "spelers"} aangesloten
        </p>
        <div className="flex max-h-[18vh] flex-wrap gap-2 overflow-hidden">
          {players.map((p) => (
            <span key={p.id} className="glass animate-pop rounded-full px-4 py-1.5 text-[2.2vh]">
              {p.name}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

function ThemeIntro({ state }: { state: HostState }) {
  const theme = state.themes[state.session.theme_index];
  return (
    <Center>
      <p className="text-[2.6vh] uppercase tracking-[0.4em] text-gold">
        Thema {state.session.theme_index + 1} van {state.themes.length}
      </p>
      <StarIcon className="my-[3vh] h-[6vh] w-[6vh] text-gold animate-pop drop-shadow-[0_0_24px_rgba(217,180,90,0.8)]" />
      <h1 className="font-display text-[10vh] font-semibold leading-tight">{theme?.title}</h1>
      {theme?.subtitle ? <p className="mt-[2vh] max-w-[70%] text-[3vh] text-cream/70">{theme.subtitle}</p> : null}
      <p className="mt-[4vh] text-[2.2vh] text-cream/50">{theme?.question_count} vragen</p>
    </Center>
  );
}

function ProgressBar({ state }: { state: HostState }) {
  const theme = state.themes[state.session.theme_index];
  const total = theme?.question_count ?? 1;
  return (
    <div className="flex items-center gap-4 text-[2vh] text-cream/70">
      <span className="font-semibold text-gold">{theme?.title}</span>
      <div className="flex flex-1 gap-1.5">
        {Array.from({ length: total }, (_, i) => (
          <span
            key={i}
            className={`h-1.5 flex-1 rounded-full ${i < state.session.question_index ? "bg-gold" : i === state.session.question_index ? "bg-gold-2 shadow-[0_0_10px_rgba(241,215,143,0.8)]" : "bg-white/15"}`}
          />
        ))}
      </div>
      <span>
        Vraag {state.session.question_index + 1}/{total} · Thema {state.session.theme_index + 1}/{state.themes.length}
      </span>
    </div>
  );
}

function QuestionScene({ state, offset }: { state: HostState; offset: number }) {
  const q = state.question;
  const remaining = useCountdown(state.session.question_deadline, offset);
  if (!q) return null;
  const active = state.players.filter((p) => p.status === "active").length;
  const answered = state.answers?.length ?? 0;
  const hasMedia = q.media_type !== "none" && q.media_url;
  const closed = state.session.phase === "closed" || remaining === 0;

  return (
    <div className="flex h-full flex-col">
      <ProgressBar state={state} />
      <div className={`flex items-start gap-[3vh] ${hasMedia ? "mt-[3vh]" : "mt-[3vh] min-h-0 flex-1 items-center"}`}>
        <h1
          key={q.id}
          className={`flex-1 font-display font-medium leading-tight animate-rise ${hasMedia ? "text-[5.2vh]" : "text-[7vh] text-center"}`}
        >
          {q.prompt}
        </h1>
        <div className="flex flex-col items-center gap-2">
          <TimerRing remainingMs={remaining} totalMs={q.time_limit_ms} size={Math.round(typeof window !== "undefined" ? window.innerHeight * 0.13 : 110)} />
          <span className="text-[1.9vh] text-cream/70">
            {answered}/{active} antwoorden
          </span>
        </div>
      </div>
      <div className={`flex min-h-0 items-center justify-center py-[2.5vh] ${hasMedia ? "flex-1" : ""}`}>
        {hasMedia ? (
          <div className="flex h-full max-h-full w-full items-center justify-center">
            <MediaView type={q.media_type} url={q.media_url} className="max-h-[42vh]" />
          </div>
        ) : q.answer_type === "open" ? (
          <p className="text-[3vh] text-cream/70">Typ je antwoord op je telefoon</p>
        ) : null}
      </div>
      {q.answer_type === "multiple_choice" ? (
        <div className="grid grid-cols-2 gap-[1.6vh]">
          {q.options.map((option, i) => (
            <div
              key={i}
              className={`flex items-center gap-[2vh] rounded-2xl px-[2.5vh] py-[2.2vh] text-[3.2vh] font-semibold shadow-xl animate-rise ${TILE_STYLES[i].bg}`}
              style={{ animationDelay: `${150 + i * 90}ms` }}
            >
              <TileShape index={i} className="h-[4vh] w-[4vh] shrink-0" />
              <span className="leading-tight">{option}</span>
            </div>
          ))}
        </div>
      ) : (
        <div className="glass mx-auto rounded-2xl px-8 py-4 text-[2.6vh]">Open vraag · {q.points.toLocaleString("nl-NL")} punten</div>
      )}
      {closed ? <p className="mt-[1.5vh] text-center text-[2.4vh] text-gold-2">De tijd is om!</p> : null}
    </div>
  );
}

function Reveal({ state }: { state: HostState }) {
  const q = state.question;
  const skipped = q?.status === "skipped";
  const answers = state.answers ?? [];
  const correct = answers.filter((a) => a.is_correct).length;
  const wrong = answers.length - correct;
  useConfetti(!skipped && correct > 0);
  if (!q) return null;
  if (skipped) {
    return (
      <Center>
        <p className="font-display text-[6vh]">Deze vraag is overgeslagen</p>
      </Center>
    );
  }
  const counts = [0, 1, 2, 3].map((i) => answers.filter((a) => a.choice_index === i).length);
  const max = Math.max(1, ...counts);
  const correctText = q.answer_type === "open" ? q.correct_answer : q.options[q.correct_index ?? 0];
  const fastest = answers.filter((a) => a.is_correct).sort((a, b) => a.elapsed_ms - b.elapsed_ms)[0];

  return (
    <div className="flex h-full flex-col">
      <ProgressBar state={state} />
      <h1 className="mt-[3vh] font-display text-[4.4vh] font-medium leading-tight text-cream/90">{q.prompt}</h1>
      {q.answer_type === "multiple_choice" ? (
        <div className="mt-[3vh] flex flex-1 items-end justify-center gap-[3vh]">
          {q.options.map((option, i) => {
            const isRight = i === q.correct_index;
            return (
              <div key={i} className={`flex w-[22%] flex-col items-center ${isRight ? "" : "opacity-45"}`}>
                <span className="mb-2 text-[3vh] font-semibold">{counts[i]}</span>
                <div
                  className={`w-full rounded-t-xl ${TILE_STYLES[i].bg} ${isRight ? "animate-glow" : ""}`}
                  style={{ height: `${Math.max(1.5, (counts[i] / max) * 26)}vh`, transition: "height 0.8s cubic-bezier(.2,.8,.2,1)" }}
                />
                <div
                  className={`mt-2 flex w-full items-center gap-2 rounded-xl px-3 py-3 text-[2.4vh] font-semibold ${TILE_STYLES[i].bg} ${isRight ? "ring-4 ring-gold-2" : ""}`}
                >
                  <TileShape index={i} className="h-[2.8vh] w-[2.8vh] shrink-0" />
                  <span className="flex-1 leading-tight">{option}</span>
                  {isRight ? <span className="text-[3vh]">✓</span> : null}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center">
          <p className="text-[2.4vh] uppercase tracking-[0.3em] text-gold">Het juiste antwoord</p>
          <p className="mt-3 font-display text-[9vh] font-semibold gold-text animate-pop">{correctText}</p>
          <AnswerCloud state={state} />
        </div>
      )}
      <div className="mt-[3vh] flex items-center justify-between gap-6 text-[2.6vh]">
        <div className="flex gap-6">
          <span className="rounded-xl bg-pine-2/70 px-4 py-2">✓ {correct} goed</span>
          <span className="rounded-xl bg-berry/60 px-4 py-2">✗ {wrong} fout</span>
          {fastest ? (
            <span className="rounded-xl bg-white/10 px-4 py-2">
              Snelste: <strong>{fastest.player_name}</strong> ({(fastest.elapsed_ms / 1000).toFixed(1)} s)
            </span>
          ) : null}
        </div>
        {q.explanation ? <p className="max-w-[45%] text-right text-[2.2vh] text-cream/70">{q.explanation}</p> : null}
      </div>
    </div>
  );
}

function AnswerCloud({ state }: { state: HostState }) {
  const right = (state.answers ?? []).filter((a) => a.is_correct);
  if (!right.length) return null;
  return (
    <div className="mt-[4vh] flex max-w-[80%] flex-wrap justify-center gap-2">
      {right.map((a) => (
        <span key={a.id} className="rounded-full bg-pine-2/70 px-4 py-1.5 text-[2.2vh] animate-pop">
          {a.player_name}
          {a.verdict === "half" ? " (half)" : ""}
        </span>
      ))}
    </div>
  );
}

function Leaderboard({ state }: { state: HostState }) {
  const ranked = rankPlayers(state.players);
  const last = state.session.theme_index + 1 >= state.themes.length;
  return (
    <div className="flex h-full flex-col">
      <div className="text-center">
        <p className="text-[2.4vh] uppercase tracking-[0.4em] text-gold">
          {last ? "Stand na het laatste thema" : `Tussenstand na thema ${state.session.theme_index + 1}`}
        </p>
        <h1 className="font-display text-[6vh] font-semibold">{state.themes[state.session.theme_index]?.title}</h1>
      </div>
      {ranked.length > 3 ? (
        <div className="mt-[2vh] grid min-h-0 flex-1 grid-cols-[1.1fr_1fr] items-end gap-[4vh]">
          <div className="pb-[2vh]">
            <Podium players={ranked} />
          </div>
          <div className="max-h-full self-center overflow-hidden">
            <RankingList players={ranked} previous={state.session.board_previous} start={3} limit={9} />
          </div>
        </div>
      ) : (
        <div className="flex flex-1 items-end justify-center pb-[2vh]">
          <Podium players={ranked} />
        </div>
      )}
    </div>
  );
}

function Final({ state, forceAll = false }: { state: HostState; forceAll?: boolean }) {
  const ranked = rankPlayers(state.players);
  const step = forceAll ? 4 : state.session.final_step;
  useConfetti(step >= 3, true);
  const revealFrom = step >= 3 ? 1 : step === 2 ? 2 : step === 1 ? 3 : 4;
  const winner = ranked[0];
  return (
    <div className="flex h-full flex-col">
      <div className="text-center">
        <p className="text-[2.4vh] uppercase tracking-[0.4em] text-gold">De grote finale</p>
        <h1 className="font-display text-[7vh] font-semibold leading-tight">
          {step === 0 ? "Wie wordt de kerstquizkampioen?" : step >= 3 && winner ? (
            <>
              Gefeliciteerd, <span className="gold-text">{winner.name}</span>!
            </>
          ) : step === 1 ? (
            "Op de derde plaats…"
          ) : (
            "Op de tweede plaats…"
          )}
        </h1>
      </div>
      <div className="flex flex-1 items-end justify-center gap-[5vh] pb-[1vh]">
        <Podium players={ranked} revealFrom={revealFrom} />
        {step >= 4 && ranked.length > 3 ? (
          <div className="w-[38%] self-center">
            <RankingList players={ranked} start={3} limit={8} />
          </div>
        ) : null}
      </div>
      {step >= 3 && winner ? (
        <p className="text-center text-[2.6vh] text-cream/70">
          {formatPoints(winner.score)} punten · {winner.correct_count} goede antwoorden
        </p>
      ) : null}
    </div>
  );
}
