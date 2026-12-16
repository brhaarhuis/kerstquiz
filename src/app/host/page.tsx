"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { HostGate, HostHeader } from "@/components/HostGate";
import { errorText, supabase } from "@/lib/supabase";
import type { GameSession, Quiz } from "@/lib/types";

type QuizRow = Quiz & { themes: { id: string; questions: { count: number }[] }[] };

export default function HostHome() {
  return <HostGate>{() => <Dashboard />}</HostGate>;
}

function Dashboard() {
  const router = useRouter();
  const [quizzes, setQuizzes] = useState<QuizRow[] | null>(null);
  const [running, setRunning] = useState<GameSession[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const sb = supabase();
    const [{ data: q, error }, { data: s }] = await Promise.all([
      sb.from("quizzes").select("*, themes(id, questions(count))").order("updated_at", { ascending: false }),
      sb.from("game_sessions").select("*").eq("status", "active").order("created_at", { ascending: false }).limit(5),
    ]);
    if (error) setMessage(errorText(error));
    setQuizzes((q as QuizRow[]) ?? []);
    setRunning((s as GameSession[]) ?? []);
  }, []);

  useEffect(() => {
    // Fetch on mount; state is only set after the request finishes.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  async function run<T>(label: string, action: () => Promise<T>) {
    setBusy(label);
    setMessage(null);
    try {
      return await action();
    } catch (e) {
      setMessage(errorText(e));
    } finally {
      setBusy(null);
    }
  }

  async function startSession(quizId: string) {
    await run("start-" + quizId, async () => {
      const { data, error } = await supabase().rpc("create_session", { p_quiz: quizId });
      if (error) throw error;
      router.push(`/host/session/${data}`);
    });
  }

  async function importQuiz(json: unknown) {
    const { data, error } = await supabase().rpc("import_quiz", { p_quiz: json });
    if (error) throw error;
    await load();
    return data as string;
  }

  async function exportQuiz(quiz: QuizRow) {
    await run("export-" + quiz.id, async () => {
      const { data, error } = await supabase()
        .from("quizzes")
        .select("title, description, default_time_limit, speed_bonus_enabled, speed_bonus_max, themes(title, subtitle, position, questions(*))")
        .eq("id", quiz.id)
        .single();
      if (error) throw error;
      const themes = [...(data.themes ?? [])]
        .sort((a, b) => a.position - b.position)
        .map((t) => ({
          title: t.title,
          subtitle: t.subtitle,
          questions: [...(t.questions ?? [])]
            .sort((a: { position: number }, b: { position: number }) => a.position - b.position)
            .map((q: Record<string, unknown>) => {
              const { id: _id, theme_id: _t, created_at: _c, position: _p, ...rest } = q;
              return rest;
            }),
        }));
      const blob = new Blob([JSON.stringify({ ...data, themes }, null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${quiz.title.replace(/[^\w-]+/g, "-")}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
    });
  }

  const questionCount = (q: QuizRow) => q.themes.reduce((n, t) => n + (t.questions?.[0]?.count ?? 0), 0);

  return (
    <div className="min-h-dvh">
      <HostHeader />
      <main className="mx-auto max-w-5xl px-6 py-10">
        <h1 className="font-display text-4xl">Welkom, quizmaster</h1>
        <p className="mt-2 text-cream/60">Kies een quiz om te spelen of te bewerken.</p>

        <div className="mt-8 grid gap-4 sm:grid-cols-3">
          <BigAction
            title="Nieuwe quiz maken"
            text="Begin met een lege quiz en voeg zelf thema's en vragen toe."
            onClick={() =>
              run("new", async () => {
                const { data, error } = await supabase().from("quizzes").insert({ title: "Nieuwe quiz" }).select().single();
                if (error) throw error;
                router.push(`/host/quiz/${data.id}`);
              })
            }
          />
          <BigAction
            title="Voorbeeldquiz laden"
            text="Laad de kerstquiz met 10 thema's en 100 vragen als startpunt."
            onClick={() =>
              run("sample", async () => {
                const res = await fetch("/sample-quiz.json");
                await importQuiz(await res.json());
                setMessage("De voorbeeldquiz staat klaar.");
              })
            }
          />
          <BigAction
            title="Quizgeschiedenis"
            text="Bekijk eerdere quizavonden en hun eindstanden."
            href="/host/history"
          />
        </div>

        {running.length ? (
          <section className="mt-10">
            <h2 className="font-display text-2xl">Lopende quizavonden</h2>
            <ul className="mt-3 space-y-2">
              {running.map((s) => (
                <li key={s.id} className="glass flex items-center justify-between gap-4 rounded-2xl px-5 py-3">
                  <div>
                    <div className="font-semibold">{s.quiz_title}</div>
                    <div className="text-sm text-cream/50">
                      Code {s.code} · gestart {new Date(s.created_at).toLocaleString("nl-NL")}
                    </div>
                  </div>
                  <Link href={`/host/session/${s.id}`} className="btn btn-gold">
                    Verder bedienen
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <section className="mt-10">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <h2 className="font-display text-2xl">Mijn quizzen</h2>
            <button className="btn btn-ghost text-sm" onClick={() => fileInput.current?.click()}>
              Quiz importeren (bestand)
            </button>
            <input
              ref={fileInput}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                void run("import", async () => {
                  await importQuiz(JSON.parse(await file.text()));
                  setMessage(`"${file.name}" is geïmporteerd.`);
                });
                e.target.value = "";
              }}
            />
          </div>
          {message ? <p className="mt-3 rounded-xl bg-white/5 px-4 py-2 text-sm text-gold-2">{message}</p> : null}
          {quizzes === null ? (
            <p className="mt-4 text-cream/50">Laden…</p>
          ) : quizzes.length === 0 ? (
            <p className="glass mt-4 rounded-2xl p-6 text-cream/70">
              Je hebt nog geen quizzen. Klik op <strong>Voorbeeldquiz laden</strong> om direct te beginnen.
            </p>
          ) : (
            <ul className="mt-4 space-y-3">
              {quizzes.map((q) => (
                <li key={q.id} className="glass flex flex-wrap items-center justify-between gap-4 rounded-2xl px-5 py-4">
                  <div className="min-w-0">
                    <div className="truncate font-display text-xl">{q.title}</div>
                    <div className="text-sm text-cream/50">
                      {q.themes.length} thema&apos;s · {questionCount(q)} vragen · gewijzigd{" "}
                      {new Date(q.updated_at).toLocaleDateString("nl-NL")}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button className="btn btn-gold" disabled={busy !== null || questionCount(q) === 0} onClick={() => startSession(q.id)}>
                      Start quizavond
                    </button>
                    <Link className="btn btn-pine" href={`/host/quiz/${q.id}`}>
                      Bewerken
                    </Link>
                    <button
                      className="btn btn-ghost"
                      disabled={busy !== null}
                      onClick={() =>
                        run("copy", async () => {
                          const title = prompt("Naam van de kopie", `${q.title} (kopie)`);
                          if (!title) return;
                          const { error } = await supabase().rpc("duplicate_quiz", { p_quiz: q.id, p_title: title });
                          if (error) throw error;
                          await load();
                        })
                      }
                    >
                      Kopiëren
                    </button>
                    <button className="btn btn-ghost" disabled={busy !== null} onClick={() => exportQuiz(q)}>
                      Back-up
                    </button>
                    <button
                      className="btn btn-ghost text-berry-2"
                      disabled={busy !== null}
                      onClick={() =>
                        run("delete", async () => {
                          if (!confirm(`Weet je zeker dat je "${q.title}" wilt verwijderen? Dit kan niet ongedaan worden.`)) return;
                          const { error } = await supabase().from("quizzes").delete().eq("id", q.id);
                          if (error) throw error;
                          await load();
                        })
                      }
                    >
                      Verwijderen
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </div>
  );
}

function BigAction({ title, text, onClick, href }: { title: string; text: string; onClick?: () => void; href?: string }) {
  const body = (
    <>
      <div className="font-display text-xl text-gold-2">{title}</div>
      <p className="mt-1 text-sm text-cream/60">{text}</p>
    </>
  );
  const cls = "glass block rounded-2xl p-5 text-left transition hover:-translate-y-0.5 hover:border-gold/40";
  return href ? (
    <Link href={href} className={cls}>
      {body}
    </Link>
  ) : (
    <button className={cls} onClick={onClick}>
      {body}
    </button>
  );
}
