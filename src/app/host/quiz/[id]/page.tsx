"use client";

import { useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { HostGate, HostHeader } from "@/components/HostGate";
import { MediaView } from "@/components/Media";
import { TILE_STYLES, TileShape } from "@/components/Tiles";
import { errorText, supabase } from "@/lib/supabase";
import type { Difficulty, MediaType, Question, Quiz, Theme } from "@/lib/types";

type ThemeWithQuestions = Theme & { questions: Question[] };
type Selection = { kind: "quiz" } | { kind: "theme"; id: string } | { kind: "question"; id: string };

export default function QuizEditorPage() {
  return <HostGate>{(session) => <Editor userId={session.user.id} />}</HostGate>;
}

function Editor({ userId }: { userId: string }) {
  const { id } = useParams<{ id: string }>();
  const [quiz, setQuiz] = useState<Quiz | null>(null);
  const [themes, setThemes] = useState<ThemeWithQuestions[]>([]);
  const [selection, setSelection] = useState<Selection>({ kind: "quiz" });
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [status, setStatus] = useState<string>("");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const sb = supabase();
    const [{ data: q, error: e1 }, { data: t, error: e2 }] = await Promise.all([
      sb.from("quizzes").select("*").eq("id", id).single(),
      sb.from("themes").select("*, questions(*)").eq("quiz_id", id).order("position"),
    ]);
    if (e1 || e2) {
      setError(errorText(e1 ?? e2));
      return;
    }
    setQuiz(q as Quiz);
    setThemes(
      ((t as ThemeWithQuestions[]) ?? []).map((theme) => ({
        ...theme,
        questions: [...theme.questions].sort((a, b) => a.position - b.position),
      })),
    );
  }, [id]);

  useEffect(() => {
    // Fetch on mount; state is only set after the request finishes.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  async function act(label: string, action: () => PromiseLike<{ error: unknown }> | Promise<unknown>) {
    setStatus(label);
    setError(null);
    try {
      const result = (await action()) as { error?: unknown } | undefined;
      if (result && typeof result === "object" && "error" in result && result.error) throw result.error;
      await load();
      setStatus("Opgeslagen");
    } catch (e) {
      setError(errorText(e));
      setStatus("");
    }
  }

  const sb = () => supabase();

  async function swapPositions(table: "themes" | "questions", a: { id: string }, b: { id: string }, indexA: number, indexB: number) {
    await act("Volgorde opslaan…", async () => {
      const r1 = await sb().from(table).update({ position: indexB }).eq("id", a.id);
      if (r1.error) return r1;
      return sb().from(table).update({ position: indexA }).eq("id", b.id);
    });
  }

  async function normalizePositions(theme: ThemeWithQuestions) {
    await Promise.all(theme.questions.map((q, i) => (q.position !== i ? sb().from("questions").update({ position: i }).eq("id", q.id) : null)));
  }

  const selectedQuestion =
    selection.kind === "question" ? themes.flatMap((t) => t.questions).find((q) => q.id === selection.id) : undefined;
  const selectedTheme = selection.kind === "theme" ? themes.find((t) => t.id === selection.id) : undefined;

  if (error && !quiz) return <p className="p-10 text-berry-2">{error}</p>;
  if (!quiz) return <p className="p-10 text-cream/50">Laden…</p>;

  const total = themes.reduce((n, t) => n + t.questions.length, 0);

  return (
    <div className="flex min-h-dvh flex-col">
      <HostHeader title={quiz.title} back={{ href: "/host", label: "Startscherm" }} />
      <div className="flex items-center justify-between gap-3 border-b border-white/5 px-6 py-2 text-sm">
        <span className="text-cream/50">
          {themes.length} thema&apos;s · {total} vragen
        </span>
        <span className={error ? "text-berry-2" : "text-emerald-300/80"}>{error ?? status}</span>
      </div>
      <div className="grid flex-1 gap-0 md:grid-cols-[22rem_1fr]">
        <aside className="border-r border-white/10 p-4 md:max-h-[calc(100dvh-7rem)] md:overflow-y-auto">
          <button
            className={`mb-3 w-full rounded-xl px-4 py-2.5 text-left font-semibold ${selection.kind === "quiz" ? "bg-gold/20 text-gold-2" : "hover:bg-white/5"}`}
            onClick={() => setSelection({ kind: "quiz" })}
          >
            Quizinstellingen
          </button>
          <ol className="space-y-2">
            {themes.map((theme, ti) => (
              <li key={theme.id} className="rounded-xl border border-white/10 bg-white/[0.03]">
                <div className="flex items-center gap-1 px-2 py-1.5">
                  <button
                    className="px-1 text-cream/50"
                    aria-label={open[theme.id] ? "Inklappen" : "Uitklappen"}
                    onClick={() => setOpen({ ...open, [theme.id]: !open[theme.id] })}
                  >
                    {open[theme.id] ? "▾" : "▸"}
                  </button>
                  <button
                    className={`min-w-0 flex-1 truncate rounded-lg px-2 py-1 text-left ${selection.kind === "theme" && selection.id === theme.id ? "bg-gold/20 text-gold-2" : "hover:bg-white/5"}`}
                    onClick={() => {
                      setSelection({ kind: "theme", id: theme.id });
                      setOpen({ ...open, [theme.id]: true });
                    }}
                  >
                    <span className="text-cream/40">{ti + 1}.</span> {theme.title}
                    <span className="ml-1 text-xs text-cream/40">({theme.questions.length})</span>
                  </button>
                  <IconButton label="Omhoog" disabled={ti === 0} onClick={() => swapPositions("themes", theme, themes[ti - 1], ti, ti - 1)}>
                    ↑
                  </IconButton>
                  <IconButton
                    label="Omlaag"
                    disabled={ti === themes.length - 1}
                    onClick={() => swapPositions("themes", theme, themes[ti + 1], ti, ti + 1)}
                  >
                    ↓
                  </IconButton>
                </div>
                {open[theme.id] ? (
                  <ol className="space-y-0.5 px-2 pb-2">
                    {theme.questions.map((q, qi) => (
                      <li key={q.id} className="flex items-center gap-1">
                        <button
                          className={`min-w-0 flex-1 truncate rounded-lg px-2 py-1 text-left text-sm ${selection.kind === "question" && selection.id === q.id ? "bg-gold/20 text-gold-2" : "text-cream/80 hover:bg-white/5"}`}
                          onClick={() => setSelection({ kind: "question", id: q.id })}
                        >
                          <span className="text-cream/40">{qi + 1}.</span> {mediaIcon(q.media_type)}
                          {q.prompt || <em className="text-cream/40">Lege vraag</em>}
                        </button>
                        <IconButton
                          label="Omhoog"
                          disabled={qi === 0}
                          onClick={async () => {
                            await normalizePositions(theme);
                            await swapPositions("questions", q, theme.questions[qi - 1], qi, qi - 1);
                          }}
                        >
                          ↑
                        </IconButton>
                        <IconButton
                          label="Omlaag"
                          disabled={qi === theme.questions.length - 1}
                          onClick={async () => {
                            await normalizePositions(theme);
                            await swapPositions("questions", q, theme.questions[qi + 1], qi, qi + 1);
                          }}
                        >
                          ↓
                        </IconButton>
                      </li>
                    ))}
                    <li>
                      <button
                        className="mt-1 w-full rounded-lg px-2 py-1 text-left text-sm text-gold hover:bg-white/5"
                        onClick={() =>
                          act("Vraag toevoegen…", async () => {
                            const { data, error } = await sb()
                              .from("questions")
                              .insert({ theme_id: theme.id, position: theme.questions.length, prompt: "" })
                              .select()
                              .single();
                            if (error) return { error };
                            setSelection({ kind: "question", id: data.id });
                            return { error: null };
                          })
                        }
                      >
                        + Vraag toevoegen
                      </button>
                    </li>
                  </ol>
                ) : null}
              </li>
            ))}
          </ol>
          <button
            className="btn btn-ghost mt-3 w-full"
            onClick={() =>
              act("Thema toevoegen…", async () => {
                const { data, error } = await sb()
                  .from("themes")
                  .insert({ quiz_id: quiz.id, title: "Nieuw thema", position: themes.length })
                  .select()
                  .single();
                if (error) return { error };
                setSelection({ kind: "theme", id: data.id });
                return { error: null };
              })
            }
          >
            + Thema toevoegen
          </button>
        </aside>

        <section className="p-6 md:max-h-[calc(100dvh-7rem)] md:overflow-y-auto">
          {selection.kind === "quiz" ? (
            <QuizSettings key={quiz.id} quiz={quiz} onSave={(patch) => act("Opslaan…", () => sb().from("quizzes").update(patch).eq("id", quiz.id))} />
          ) : selectedTheme ? (
            <ThemeSettings
              key={selectedTheme.id}
              theme={selectedTheme}
              onSave={(patch) => act("Opslaan…", () => sb().from("themes").update(patch).eq("id", selectedTheme.id))}
              onDelete={() => {
                if (!confirm(`Thema "${selectedTheme.title}" en alle ${selectedTheme.questions.length} vragen erin verwijderen?`)) return;
                setSelection({ kind: "quiz" });
                void act("Verwijderen…", () => sb().from("themes").delete().eq("id", selectedTheme.id));
              }}
            />
          ) : selectedQuestion ? (
            <QuestionEditor
              key={selectedQuestion.id}
              question={selectedQuestion}
              themes={themes}
              defaultTime={quiz.default_time_limit}
              userId={userId}
              onSave={(patch) => act("Opslaan…", () => sb().from("questions").update(patch).eq("id", selectedQuestion.id))}
              onDelete={() => {
                if (!confirm("Deze vraag verwijderen?")) return;
                setSelection({ kind: "theme", id: selectedQuestion.theme_id });
                void act("Verwijderen…", () => sb().from("questions").delete().eq("id", selectedQuestion.id));
              }}
              onDuplicate={() =>
                act("Kopiëren…", async () => {
                  const { id: _id, ...rest } = selectedQuestion;
                  const theme = themes.find((t) => t.id === selectedQuestion.theme_id)!;
                  const { data, error } = await sb()
                    .from("questions")
                    .insert({ ...rest, position: theme.questions.length, prompt: `${rest.prompt} (kopie)` })
                    .select()
                    .single();
                  if (error) return { error };
                  setSelection({ kind: "question", id: data.id });
                  return { error: null };
                })
              }
              onStatus={setStatus}
              onError={setError}
            />
          ) : (
            <p className="text-cream/50">Kies links een thema of vraag.</p>
          )}
        </section>
      </div>
    </div>
  );
}

function mediaIcon(type: MediaType) {
  return { none: "", image: "🖼 ", audio: "🎵 ", video: "🎬 ", youtube: "🎬 " }[type];
}

function IconButton({ children, label, disabled, onClick }: { children: React.ReactNode; label: string; disabled?: boolean; onClick: () => void }) {
  return (
    <button aria-label={label} title={label} disabled={disabled} onClick={onClick} className="rounded px-1.5 text-cream/50 hover:bg-white/10 hover:text-cream disabled:opacity-20">
      {children}
    </button>
  );
}

/** Keeps a local copy of a record and saves changes shortly after typing stops. */
function useAutosave<T extends object>(initial: T, onSave: (patch: Partial<T>) => void, delay = 700) {
  const [draft, setDraft] = useState<T>(initial);
  const pending = useRef<Partial<T>>({});
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveRef = useRef(onSave);
  useEffect(() => {
    saveRef.current = onSave;
  });
  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (Object.keys(pending.current).length) {
      saveRef.current(pending.current);
      pending.current = {};
    }
  }, []);
  useEffect(() => flush, [flush]);
  const update = (patch: Partial<T>) => {
    setDraft((d) => ({ ...d, ...patch }));
    pending.current = { ...pending.current, ...patch };
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(flush, delay);
  };
  return { draft, update, flush };
}

function QuizSettings({ quiz, onSave }: { quiz: Quiz; onSave: (patch: Partial<Quiz>) => void }) {
  const { draft, update } = useAutosave(quiz, onSave);
  return (
    <div className="max-w-2xl space-y-5">
      <h2 className="font-display text-3xl">Quizinstellingen</h2>
      <Field label="Naam van de quiz">
        <input className="input" value={draft.title} onChange={(e) => update({ title: e.target.value })} />
      </Field>
      <Field label="Omschrijving (alleen voor jezelf)">
        <textarea className="input min-h-20" value={draft.description} onChange={(e) => update({ description: e.target.value })} />
      </Field>
      <Field label="Standaard bedenktijd per vraag (seconden)">
        <input
          type="number"
          min={5}
          max={600}
          className="input w-40"
          value={draft.default_time_limit}
          onChange={(e) => update({ default_time_limit: clamp(Number(e.target.value), 5, 600) })}
        />
      </Field>
      <div className="glass space-y-4 rounded-2xl p-5">
        <label className="flex items-center gap-3">
          <input
            type="checkbox"
            className="h-5 w-5 accent-[#d9b45a]"
            checked={draft.speed_bonus_enabled}
            onChange={(e) => update({ speed_bonus_enabled: e.target.checked })}
          />
          <span className="font-semibold">Snelheidsbonus voor snelle goede antwoorden</span>
        </label>
        <Field label="Maximale bonus (punten)">
          <input
            type="number"
            min={0}
            max={5000}
            step={50}
            className="input w-40"
            disabled={!draft.speed_bonus_enabled}
            value={draft.speed_bonus_max}
            onChange={(e) => update({ speed_bonus_max: clamp(Number(e.target.value), 0, 5000) })}
          />
        </Field>
        <p className="text-sm text-cream/60">
          Wie direct goed antwoordt krijgt de volle bonus, wie op het laatste moment antwoordt bijna niets. Geldt voor
          meerkeuzevragen. Een wijziging geldt voor quizavonden die je daarna start.
        </p>
      </div>
    </div>
  );
}

function ThemeSettings({ theme, onSave, onDelete }: { theme: ThemeWithQuestions; onSave: (patch: Partial<Theme>) => void; onDelete: () => void }) {
  const { draft, update } = useAutosave<Theme>(theme, onSave);
  return (
    <div className="max-w-2xl space-y-5">
      <h2 className="font-display text-3xl">Thema</h2>
      <Field label="Naam van het thema">
        <input className="input" value={draft.title} onChange={(e) => update({ title: e.target.value })} />
      </Field>
      <Field label="Ondertitel (verschijnt op het introscherm)">
        <input className="input" value={draft.subtitle} onChange={(e) => update({ subtitle: e.target.value })} />
      </Field>
      <p className="text-sm text-cream/60">{theme.questions.length} vragen in dit thema.</p>
      <button className="btn btn-ghost text-berry-2" onClick={onDelete}>
        Thema verwijderen
      </button>
    </div>
  );
}

function QuestionEditor({
  question,
  themes,
  defaultTime,
  userId,
  onSave,
  onDelete,
  onDuplicate,
  onStatus,
  onError,
}: {
  question: Question;
  themes: ThemeWithQuestions[];
  defaultTime: number;
  userId: string;
  onSave: (patch: Partial<Question>) => void;
  onDelete: () => void;
  onDuplicate: () => void;
  onStatus: (s: string) => void;
  onError: (s: string | null) => void;
}) {
  const { draft, update, flush } = useAutosave(question, onSave);
  const [uploading, setUploading] = useState(false);
  const mc = draft.answer_type === "multiple_choice";

  async function upload(file: File) {
    if (file.size > 50 * 1024 * 1024) {
      onError("Dit bestand is groter dan 50 MB. Maak het kleiner of gebruik een YouTube-link.");
      return;
    }
    const type: MediaType = file.type.startsWith("image/") ? "image" : file.type.startsWith("audio/") ? "audio" : file.type.startsWith("video/") ? "video" : "none";
    if (type === "none") {
      onError("Kies een foto, geluidsbestand of video.");
      return;
    }
    setUploading(true);
    onStatus("Uploaden…");
    const path = `${userId}/${crypto.randomUUID()}-${file.name.replace(/[^\w.-]+/g, "_")}`;
    const { error } = await supabase().storage.from("media").upload(path, file, { contentType: file.type });
    setUploading(false);
    if (error) {
      onError(errorText(error));
      return;
    }
    const { data } = supabase().storage.from("media").getPublicUrl(path);
    update({ media_type: type, media_url: data.publicUrl, media_on_phone: type === "image" ? draft.media_on_phone : false });
    flush();
  }

  return (
    <div className="max-w-3xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-3xl">Vraag</h2>
        <div className="flex gap-2">
          <button className="btn btn-ghost" onClick={onDuplicate}>
            Kopiëren
          </button>
          <button className="btn btn-ghost text-berry-2" onClick={onDelete}>
            Verwijderen
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {(
          [
            ["multiple_choice", "Meerkeuze (4 opties)"],
            ["open", "Open vraag (typen)"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            className={`btn ${draft.answer_type === value ? "btn-gold" : "btn-ghost"}`}
            onClick={() => update({ answer_type: value })}
          >
            {label}
          </button>
        ))}
      </div>

      <Field label="Vraag">
        <textarea className="input min-h-24 text-lg" value={draft.prompt} onChange={(e) => update({ prompt: e.target.value })} />
      </Field>

      {mc ? (
        <div className="space-y-2">
          <span className="label">Antwoordmogelijkheden (klik op het rondje bij het juiste antwoord)</span>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex items-center gap-3">
              <button
                aria-label={`Optie ${i + 1} is juist`}
                onClick={() => update({ correct_index: i })}
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-2 ${draft.correct_index === i ? "border-emerald-300 bg-emerald-500/30 text-emerald-200" : "border-white/20 text-transparent hover:border-white/40"}`}
              >
                ✓
              </button>
              <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${TILE_STYLES[i].bg}`}>
                <TileShape index={i} className="h-5 w-5" />
              </span>
              <input
                className="input"
                value={draft.options[i] ?? ""}
                placeholder={`Optie ${i + 1}`}
                onChange={(e) => {
                  const options = [...draft.options];
                  while (options.length < 4) options.push("");
                  options[i] = e.target.value;
                  update({ options });
                }}
              />
            </div>
          ))}
          {draft.correct_index == null ? <p className="text-sm text-berry-2">Kies nog welk antwoord juist is.</p> : null}
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Juiste antwoord">
            <input className="input" value={draft.correct_answer} onChange={(e) => update({ correct_answer: e.target.value })} />
          </Field>
          <Field label="Ook goed (gescheiden door komma's)">
            <input
              className="input"
              defaultValue={draft.accepted_answers.join(", ")}
              placeholder="Bijv. Sinterklaas, Sint"
              onChange={(e) =>
                update({
                  accepted_answers: e.target.value
                    .split(",")
                    .map((s) => s.trim())
                    .filter(Boolean),
                })
              }
            />
          </Field>
          <p className="text-sm text-cream/60 md:col-span-2">
            Je beoordeelt de antwoorden zelf tijdens de quiz. Antwoorden met een klein spelfoutje worden voor je
            gemarkeerd als &quot;lijkt goed&quot;.
          </p>
        </div>
      )}

      <div className="glass space-y-4 rounded-2xl p-5">
        <span className="label">Foto, geluid of video (optioneel)</span>
        <div className="flex flex-wrap items-center gap-3">
          <label className={`btn btn-pine cursor-pointer ${uploading ? "opacity-50" : ""}`}>
            {uploading ? "Uploaden…" : draft.media_url ? "Bestand vervangen" : "Bestand uploaden"}
            <input
              type="file"
              accept="image/*,audio/*,video/*"
              className="hidden"
              disabled={uploading}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void upload(file);
                e.target.value = "";
              }}
            />
          </label>
          <span className="text-sm text-cream/50">of</span>
          <input
            className="input max-w-sm"
            placeholder="Plak een YouTube-link"
            value={draft.media_type === "youtube" ? draft.media_url : ""}
            onChange={(e) => update({ media_type: e.target.value ? "youtube" : "none", media_url: e.target.value })}
          />
          {draft.media_type !== "none" ? (
            <button className="btn btn-ghost text-berry-2" onClick={() => update({ media_type: "none", media_url: "" })}>
              Media weghalen
            </button>
          ) : null}
        </div>
        {draft.media_type !== "none" && draft.media_url ? (
          <div className="max-h-72 overflow-hidden">
            <MediaView type={draft.media_type} url={draft.media_url} className="max-h-72" />
          </div>
        ) : null}
        {draft.media_type === "image" ? (
          <label className="flex items-center gap-3 text-sm">
            <input
              type="checkbox"
              className="h-4 w-4 accent-[#d9b45a]"
              checked={draft.media_on_phone}
              onChange={(e) => update({ media_on_phone: e.target.checked })}
            />
            Foto ook op de telefoons tonen
          </label>
        ) : null}
        <p className="text-xs text-cream/50">Maximaal 50 MB per bestand. Video&apos;s en geluid spelen af op het grote scherm.</p>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Field label="Punten">
          <input type="number" min={0} step={100} className="input" value={draft.points} onChange={(e) => update({ points: clamp(Number(e.target.value), 0, 100000) })} />
        </Field>
        <Field label={`Bedenktijd (leeg = ${defaultTime} sec)`}>
          <input
            type="number"
            min={5}
            max={600}
            className="input"
            value={draft.time_limit ?? ""}
            onChange={(e) => update({ time_limit: e.target.value === "" ? null : clamp(Number(e.target.value), 5, 600) })}
          />
        </Field>
        <Field label="Moeilijkheid">
          <select className="input" value={draft.difficulty} onChange={(e) => update({ difficulty: e.target.value as Difficulty })}>
            <option value="makkelijk">Makkelijk</option>
            <option value="gemiddeld">Gemiddeld</option>
            <option value="moeilijk">Moeilijk</option>
          </select>
        </Field>
      </div>

      <Field label="Toelichting bij het antwoord (verschijnt bij de onthulling)">
        <textarea className="input min-h-16" value={draft.explanation} onChange={(e) => update({ explanation: e.target.value })} />
      </Field>
      <Field label="Bron (alleen voor jezelf)">
        <input className="input" value={draft.source} onChange={(e) => update({ source: e.target.value })} />
      </Field>
      <Field label="Thema">
        <select className="input max-w-sm" value={draft.theme_id} onChange={(e) => update({ theme_id: e.target.value, position: 999 })}>
          {themes.map((t) => (
            <option key={t.id} value={t.id}>
              {t.title}
            </option>
          ))}
        </select>
      </Field>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
    </label>
  );
}

function clamp(n: number, min: number, max: number) {
  if (Number.isNaN(n)) return min;
  return Math.min(max, Math.max(min, n));
}
