// Simulates a quiz night: one quizmaster and many phones at the same time.
// Usage: SUPABASE_URL=... SUPABASE_KEY=... HOST_EMAIL=... HOST_PASSWORD=... PLAYERS=30 node scripts/loadtest.mjs
import { createClient } from "@supabase/supabase-js";

const { SUPABASE_URL, SUPABASE_KEY, HOST_EMAIL, HOST_PASSWORD } = process.env;
const PLAYERS = Number(process.env.PLAYERS ?? 30);
if (!SUPABASE_URL || !SUPABASE_KEY || !HOST_EMAIL || !HOST_PASSWORD) {
  console.error("Set SUPABASE_URL, SUPABASE_KEY, HOST_EMAIL and HOST_PASSWORD");
  process.exit(1);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const client = () =>
  createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const must = ({ data, error }, what) => {
  if (error) throw new Error(`${what}: ${error.message}`);
  return data;
};
const results = [];
const check = (ok, label) => {
  results.push({ ok, label });
  console.log(`${ok ? "OK  " : "FAIL"} ${label}`);
};

const host = client();
must(await host.auth.signInWithPassword({ email: HOST_EMAIL, password: HOST_PASSWORD }), "host login");

const quizId = must(
  await host.rpc("import_quiz", {
    p_quiz: {
      title: "Belastingtest (mag weg)",
      default_time_limit: 20,
      speed_bonus_enabled: true,
      speed_bonus_max: 500,
      themes: [
        { title: "Test A", questions: [
          { prompt: "Kies B", options: ["A", "B", "C", "D"], correct_index: 1 },
          { prompt: "Typ kerst", answer_type: "open", correct_answer: "kerst" },
        ] },
        { title: "Test B", questions: [{ prompt: "Kies A", options: ["A", "B", "C", "D"], correct_index: 0 }] },
      ],
    },
  }),
  "import quiz",
);
const sessionId = must(await host.rpc("create_session", { p_quiz: quizId }), "create session");
const code = must(await host.from("game_sessions").select("code").eq("id", sessionId).single(), "read code").code;
console.log(`Session ${code}, ${PLAYERS} players`);

// --- Players join at the same time -------------------------------------------------
const players = [];
const t0 = Date.now();
await Promise.all(
  Array.from({ length: PLAYERS }, async (_, i) => {
    const sb = client();
    must(await sb.auth.signInAnonymously(), `anon sign-in ${i}`);
    const joined = must(await sb.rpc("join_session", { p_code: code, p_name: `Speler ${i + 1}` }), `join ${i}`);
    const p = { i, sb, playerId: joined.player_id, seen: [], answers: {} };
    const ch = sb.channel(`lt-${i}`).on(
      "postgres_changes",
      { event: "UPDATE", schema: "public", table: "game_sessions", filter: `id=eq.${sessionId}` },
      (msg) => p.seen.push({ at: Date.now(), phase: msg.new.phase, q: msg.new.current_question_id }),
    );
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`realtime subscribe timeout ${i}`)), 15000);
      ch.subscribe((s) => {
        if (s === "SUBSCRIBED") { clearTimeout(timer); resolve(); }
      });
    });
    players.push(p);
  }),
);
check(players.length === PLAYERS, `${PLAYERS} telefoons tegelijk aangesloten in ${Date.now() - t0} ms`);
const hostPlayers = must(await host.from("players").select("id").eq("session_id", sessionId), "host players");
check(hostPlayers.length === PLAYERS, `quizmaster ziet ${hostPlayers.length} spelers`);

async function hostDo(action, payload = {}) {
  const at = Date.now();
  must(await host.rpc("host_action", { p_session: sessionId, p_action: action, p_payload: payload }), action);
  return at;
}

async function waitForPhase(phase, since, label) {
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    const got = players.map((p) => p.seen.find((s) => s.phase === phase && s.at >= since));
    if (got.every(Boolean)) {
      const lat = got.map((g) => g.at - since).sort((a, b) => a - b);
      check(true, `${label}: alle ${PLAYERS} telefoons kregen het seintje (mediaan ${lat[lat.length >> 1]} ms, max ${lat.at(-1)} ms)`);
      return;
    }
    await sleep(50);
  }
  const missing = players.filter((p) => !p.seen.find((s) => s.phase === phase && s.at >= since));
  check(false, `${label}: ${missing.length} telefoons kregen geen realtime-seintje binnen 10 s (wel gezien: ${missing.map((p) => p.seen.map((s) => s.phase).join("/") || "niets").join(", ")})`);
}

// --- Question 1: multiple choice, everybody answers at once ---------------------------
await hostDo("start");
let at = await hostDo("next");
await waitForPhase("question", at, "Vraag 1 verschijnt");
const states = await Promise.all(players.map((p) => p.sb.rpc("get_player_state", { p_session: sessionId })));
check(states.every((s) => !s.error && s.data.question?.prompt === "Kies B"), "elke telefoon ziet de vraag");
check(states.every((s) => !JSON.stringify(s.data).includes("correct_index\":1")), "juiste antwoord nog verborgen op telefoons");
const choose = (i) => (i % 3 === 0 ? 0 : 1); // two thirds answer correctly
await Promise.all(players.map(async (p) => {
  const r = await p.sb.rpc("submit_answer", { p_session: sessionId, p_choice: choose(p.i), p_text: null });
  p.answers.q1 = r.error ? r.error.message : "ok";
}));
check(players.every((p) => p.answers.q1 === "ok"), "alle antwoorden tegelijk verwerkt");
let hs = must(await host.rpc("get_host_state", { p_session: sessionId }), "host state");
check(hs.answers.length === PLAYERS, `quizmaster ziet ${hs.answers.length}/${PLAYERS} antwoorden live`);
at = await hostDo("reveal");
await waitForPhase("reveal", at, "Onthulling");
const expectedRight = players.filter((p) => choose(p.i) === 1).length;
hs = must(await host.rpc("get_host_state", { p_session: sessionId }), "host state");
const right = hs.players.filter((p) => p.score >= 1000).length;
check(right === expectedRight, `${right} spelers kregen punten (verwacht ${expectedRight})`);
check(hs.players.every((p) => p.score === 0 || (p.score >= 1000 && p.score <= 1500)), "punten tussen 1000 en 1500 inclusief snelheidsbonus");
const winnerPhone = players.find((p) => choose(p.i) === 1);
const mine = await winnerPhone.sb.rpc("get_player_state", { p_session: sessionId });
check(mine.data.reveal?.is_correct === true && mine.data.reveal.points >= 1000, "speler ziet eigen punten na onthulling");

// --- Question 2: open question --------------------------------------------------------
at = await hostDo("next");
await waitForPhase("question", at, "Vraag 2 verschijnt");
const typed = ["kerst", "Kerst", "krest", "pasen"];
await Promise.all(players.map((p) => p.sb.rpc("submit_answer", { p_session: sessionId, p_choice: null, p_text: typed[p.i % 4] })));
await hostDo("close");
hs = must(await host.rpc("get_host_state", { p_session: sessionId }), "host state");
const goodIds = hs.answers.filter((a) => ["kerst", "krest"].includes(a.text_answer.toLowerCase())).map((a) => a.id);
await hostDo("judge", { answer_ids: goodIds, verdict: "correct" });
await hostDo("reveal");
hs = must(await host.rpc("get_host_state", { p_session: sessionId }), "host state");
check(hs.answers.filter((a) => a.is_correct).length === goodIds.length, `open vraag: ${goodIds.length} antwoorden goedgekeurd`);

// --- Leaderboard after theme 1 --------------------------------------------------------
at = await hostDo("next");
await waitForPhase("leaderboard", at, "Tussenstand");
const top = await players[0].sb.rpc("get_player_state", { p_session: sessionId });
check(top.data.top?.length === 3, "top 3 zichtbaar op telefoon bij tussenstand");

// --- Theme 2 and the final -----------------------------------------------------------
await hostDo("next");
at = await hostDo("next");
await waitForPhase("question", at, "Vraag 3 verschijnt");
await Promise.all(players.map((p) => p.sb.rpc("submit_answer", { p_session: sessionId, p_choice: 0, p_text: null })));
await hostDo("reveal");
await hostDo("next"); // leaderboard
at = await hostDo("next"); // final
await waitForPhase("final", at, "Finale");
hs = must(await host.rpc("get_host_state", { p_session: sessionId }), "host state");
const ranking = [...hs.players].sort((a, b) => b.score - a.score);
check(ranking[0].score >= ranking.at(-1).score && ranking[0].score > 0, `winnaar: ${ranking[0].name} met ${ranking[0].score} punten`);
await hostDo("end");

// --- Clean up --------------------------------------------------------------------------
await Promise.all(players.map((p) => p.sb.removeAllChannels()));
await host.from("game_sessions").delete().eq("id", sessionId);
await host.from("quizzes").delete().eq("id", quizId);
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks geslaagd`);
process.exit(failed ? 1 : 0);
