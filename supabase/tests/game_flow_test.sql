-- End-to-end test of the game rules: 1 quizmaster, 3 players, 2 themes.
-- Run against a database with supabase_stub.sql and the migrations applied.
\set ON_ERROR_STOP 1
insert into auth.users values
  ('00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-000000000001'),
  ('00000000-0000-0000-0000-000000000002'), ('00000000-0000-0000-0000-000000000003'),
  ('00000000-0000-0000-0000-000000000004'), ('00000000-0000-0000-0000-00000000000b');

create or replace function pg_temp.as_user(p_id text, p_anon boolean) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_id, 'is_anonymous', p_anon)::text, false); $$;

set role authenticated;

do $$
declare
  v_quiz uuid; v_session uuid; v_code text; v_state jsonb; v_p1 uuid; v_p2 uuid; v_p3 uuid; v_err text;
  v_ans uuid[];
begin
  -- Host imports a quiz with 2 themes.
  perform pg_temp.as_user('00000000-0000-0000-0000-00000000000a', false);
  v_quiz := public.import_quiz('{"title":"Test","speed_bonus_max":500,"default_time_limit":20,"themes":[
    {"title":"T1","questions":[
      {"prompt":"2+2?","options":["3","4","5","6"],"correct_index":1},
      {"prompt":"Hoofdstad NL?","answer_type":"open","correct_answer":"Amsterdam"}]},
    {"title":"T2","questions":[{"prompt":"Kleur sneeuw?","options":["wit","rood","groen","blauw"],"correct_index":0}]}]}');
  assert (select count(*) from questions) = 3, 'three questions imported';

  v_session := public.create_session(v_quiz);
  select code into v_code from game_sessions where id = v_session;
  assert length(v_code) = 6, 'code has 6 chars';

  -- Anonymous players cannot create sessions or see quizzes.
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000001', true);
  begin perform public.create_session(v_quiz); v_err := 'no error'; exception when others then v_err := sqlerrm; end;
  assert v_err like 'Alleen de quizmaster%', 'player cannot create session: ' || v_err;
  assert (select count(*) from quizzes) = 0, 'player sees no quizzes';
  assert (select count(*) from questions) = 0, 'player sees no questions (no answers leak)';

  v_p1 := (public.join_session(lower(v_code), 'Anna') ->> 'player_id')::uuid;
  -- Re-joining from the same phone returns the same player.
  assert (public.join_session(v_code, 'Anders') ->> 'player_id')::uuid = v_p1, 'rejoin keeps player';
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000002', true);
  begin perform public.join_session(v_code, 'anna'); v_err := 'no error'; exception when others then v_err := sqlerrm; end;
  assert v_err like 'Deze naam is al gekozen%', 'duplicate name refused: ' || v_err;
  v_p2 := (public.join_session(v_code, 'Bram') ->> 'player_id')::uuid;
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000003', true);
  v_p3 := (public.join_session(v_code, 'Cleo') ->> 'player_id')::uuid;
  -- Players only see their own player row.
  assert (select count(*) from players) = 1, 'player sees only own row';

  -- Host locks the door; a 4th player is refused.
  perform pg_temp.as_user('00000000-0000-0000-0000-00000000000a', false);
  assert (select count(*) from players where session_id = v_session) = 3, 'host sees 3 players';
  perform public.host_action(v_session, 'lock', '{"locked":true}');
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000004', true);
  begin perform public.join_session(v_code, 'Dirk'); v_err := 'no error'; exception when others then v_err := sqlerrm; end;
  assert v_err like '%geen nieuwe spelers%', 'locked session refuses: ' || v_err;

  -- Start: theme intro, then question 1.
  perform pg_temp.as_user('00000000-0000-0000-0000-00000000000a', false);
  perform public.host_action(v_session, 'start');
  assert (select phase from game_sessions where id = v_session) = 'theme_intro', 'theme intro';
  perform public.host_action(v_session, 'next');
  assert (select phase from game_sessions where id = v_session) = 'question', 'question open';

  -- Phone state must not contain the correct answer during the question.
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000001', true);
  v_state := public.get_player_state(v_session);
  assert v_state -> 'reveal' is null, 'no reveal before reveal';
  assert v_state::text not like '%correct_index%', 'correct index hidden';
  perform public.submit_answer(v_session, 1, null);   -- Anna: right
  begin perform public.submit_answer(v_session, 2, null); v_err := 'no error'; exception when others then v_err := sqlerrm; end;
  assert v_err like '%al beantwoord%', 'second answer refused: ' || v_err;
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000002', true);
  perform public.submit_answer(v_session, 0, null);   -- Bram: wrong
  -- Cleo does not answer.

  -- Pause blocks answers, resume allows again.
  perform pg_temp.as_user('00000000-0000-0000-0000-00000000000a', false);
  perform public.host_action(v_session, 'pause');
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000003', true);
  begin perform public.submit_answer(v_session, 1, null); v_err := 'no error'; exception when others then v_err := sqlerrm; end;
  assert v_err like '%gepauzeerd%', 'paused refuses: ' || v_err;
  perform pg_temp.as_user('00000000-0000-0000-0000-00000000000a', false);
  perform public.host_action(v_session, 'resume');
  assert (select question_deadline is not null from game_sessions where id = v_session), 'deadline restored';

  -- Scores stay 0 until the reveal.
  assert (select sum(score) from players where session_id = v_session) = 0, 'no points before reveal';
  perform public.host_action(v_session, 'reveal');
  assert (select score from players where id = v_p1) between 1000 and 1500, 'Anna gets 1000 + speed bonus';
  assert (select score from players where id = v_p2) = 0, 'Bram gets 0';
  assert (select correct_count from players where id = v_p1) = 1, 'Anna 1 correct';

  perform pg_temp.as_user('00000000-0000-0000-0000-000000000001', true);
  v_state := public.get_player_state(v_session);
  assert (v_state -> 'reveal' ->> 'correct_index')::int = 1, 'reveal shows correct index';
  assert (v_state -> 'reveal' ->> 'is_correct')::boolean, 'Anna sees she was right';
  assert (v_state -> 'player' ->> 'rank')::int = 1, 'Anna rank 1';

  -- Question 2: open question with spelling variants.
  perform pg_temp.as_user('00000000-0000-0000-0000-00000000000a', false);
  perform public.host_action(v_session, 'next');
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000001', true);
  perform public.submit_answer(v_session, null, 'amsterdam');
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000002', true);
  perform public.submit_answer(v_session, null, 'Amsterdm');
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000003', true);
  perform public.submit_answer(v_session, null, 'Rotterdam');
  perform pg_temp.as_user('00000000-0000-0000-0000-00000000000a', false);
  perform public.host_action(v_session, 'close');
  select array_agg(a.id) into v_ans from answers a where a.text_answer ilike 'amsterd%';
  perform public.host_action(v_session, 'judge', jsonb_build_object('answer_ids', to_jsonb(v_ans), 'verdict', 'correct'));
  -- Judged but not yet revealed: not counted.
  assert (select score from players where id = v_p2) = 0, 'judged not yet counted';
  perform public.host_action(v_session, 'reveal');
  assert (select score from players where id = v_p2) = 1000, 'Bram 1000 after reveal';
  -- Re-judging after the reveal updates the score without double counting.
  perform public.host_action(v_session, 'judge', jsonb_build_object('answer_ids', to_jsonb(v_ans), 'verdict', 'half'));
  assert (select score from players where id = v_p2) = 500, 'Bram 500 after half';
  perform public.host_action(v_session, 'judge', jsonb_build_object('answer_ids', to_jsonb(v_ans), 'verdict', 'correct'));
  assert (select score from players where id = v_p2) = 1000, 'Bram back to 1000';

  -- Manual correction.
  perform public.host_action(v_session, 'adjust_score', jsonb_build_object('player_id', v_p3, 'delta', 250, 'reason', 'grappig antwoord'));
  assert (select score from players where id = v_p3) = 250, 'Cleo +250';

  -- Going back shows question 1 again (already revealed) without changing scores.
  perform public.host_action(v_session, 'previous');
  assert (select phase from game_sessions where id = v_session) = 'reveal', 'previous shows reveal';
  assert (select question_index from game_sessions where id = v_session) = 0, 'back on question 1';
  assert (select score from players where id = v_p2) = 1000, 'scores unchanged after previous';
  perform public.host_action(v_session, 'next');   -- to question 2 (revealed)
  assert (select phase from game_sessions where id = v_session) = 'reveal', 'question 2 reveal again';
  perform public.host_action(v_session, 'next');   -- end of theme -> leaderboard
  assert (select phase from game_sessions where id = v_session) = 'leaderboard', 'leaderboard after theme';
  assert (select board_current from game_sessions where id = v_session) ->> v_p1::text = '1', 'Anna ranked 1';

  perform pg_temp.as_user('00000000-0000-0000-0000-000000000003', true);
  v_state := public.get_player_state(v_session);
  assert jsonb_array_length(v_state -> 'top') = 3, 'top 3 visible on phone at leaderboard';

  -- Theme 2: skip its only question; skipped questions count for nobody.
  perform pg_temp.as_user('00000000-0000-0000-0000-00000000000a', false);
  perform public.host_action(v_session, 'next');
  assert (select phase || theme_index from game_sessions where id = v_session) = 'theme_intro1', 'theme 2 intro';
  perform public.host_action(v_session, 'next');
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000003', true);
  perform public.submit_answer(v_session, 0, null);
  perform pg_temp.as_user('00000000-0000-0000-0000-00000000000a', false);
  perform public.host_action(v_session, 'skip');
  assert (select phase from game_sessions where id = v_session) = 'leaderboard', 'skip of last question goes to leaderboard';
  assert (select score from players where id = v_p3) = 250, 'skipped question gives no points';

  -- Kick a player: they disappear from ranking and cannot rejoin.
  perform public.host_action(v_session, 'kick_player', jsonb_build_object('player_id', v_p3));
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000003', true);
  begin perform public.join_session(v_code, 'Cleo2'); v_err := 'no error'; exception when others then v_err := sqlerrm; end;
  assert v_err like '%verwijderd%', 'kicked cannot rejoin: ' || v_err;

  -- Final and end.
  perform pg_temp.as_user('00000000-0000-0000-0000-00000000000a', false);
  perform public.host_action(v_session, 'next');
  assert (select phase from game_sessions where id = v_session) = 'final', 'final';
  perform public.host_action(v_session, 'next');
  perform public.host_action(v_session, 'next');
  assert (select final_step from game_sessions where id = v_session) = 2, 'final steps';
  perform public.host_action(v_session, 'end');
  assert (select status from game_sessions where id = v_session) = 'finished', 'finished';

  -- Reopen question flow: duplicate quiz and check the copy.
  v_quiz := public.duplicate_quiz(v_quiz, 'Kopie');
  assert (select count(*) from questions q join themes t on t.id = q.theme_id where t.quiz_id = v_quiz) = 3, 'duplicate copies questions';
  assert (select title from quizzes where id = v_quiz) = 'Kopie', 'copy title';
  -- A second quizmaster sees and can run the same quizzes and sessions.
  perform pg_temp.as_user('00000000-0000-0000-0000-00000000000b', false);
  assert (select count(*) from quizzes where id = v_quiz) = 1, 'second quizmaster sees quiz';
  update questions set prompt = 'Aangepast door B'
    where theme_id = (select id from themes where quiz_id = v_quiz order by position limit 1)
      and position = (select min(position) from questions q2 where q2.theme_id = questions.theme_id);
  assert exists (select 1 from questions q join themes t on t.id = q.theme_id where t.quiz_id = v_quiz and q.prompt = 'Aangepast door B'), 'second quizmaster edits quiz';
  v_session := public.create_session(v_quiz);
  perform pg_temp.as_user('00000000-0000-0000-0000-00000000000a', false);
  v_state := public.get_host_state(v_session);
  perform public.host_action(v_session, 'start');
  assert (select phase from game_sessions where id = v_session) = 'theme_intro', 'first quizmaster runs session of second';
  assert (select count(*) from game_sessions where id = v_session) = 1, 'first quizmaster sees session';
  -- Players still cannot see quizzes.
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000002', true);
  assert (select count(*) from quizzes) = 0, 'players see no quizzes';
  begin perform public.get_host_state(v_session); v_err := 'no error'; exception when others then v_err := sqlerrm; end;
  assert v_err <> 'no error', 'player cannot read host state';
  raise notice 'ALL GAME FLOW TESTS PASSED';
end $$;
