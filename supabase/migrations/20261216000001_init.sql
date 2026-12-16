-- Kerstquiz: database schema, security and game logic.
-- All game rules run inside the database (security definer functions), so phones
-- never see correct answers early and timing is measured on the server.

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- A quizmaster is any signed-in user that is not an anonymous player.
create or replace function public.is_quizmaster()
returns boolean
language sql
stable
as $$
  select auth.uid() is not null
     and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false;
$$;

-- ---------------------------------------------------------------------------
-- Quiz content
-- ---------------------------------------------------------------------------

create table public.quizzes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null default 'Nieuwe quiz',
  description text not null default '',
  default_time_limit integer not null default 20 check (default_time_limit between 5 and 600),
  speed_bonus_enabled boolean not null default true,
  speed_bonus_max integer not null default 500 check (speed_bonus_max between 0 and 5000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.themes (
  id uuid primary key default gen_random_uuid(),
  quiz_id uuid not null references public.quizzes (id) on delete cascade,
  title text not null default 'Nieuw thema',
  subtitle text not null default '',
  position integer not null default 0,
  created_at timestamptz not null default now()
);
create index themes_quiz_idx on public.themes (quiz_id, position);

create table public.questions (
  id uuid primary key default gen_random_uuid(),
  theme_id uuid not null references public.themes (id) on delete cascade,
  position integer not null default 0,
  -- How players answer: pick one of four options, or type a text.
  answer_type text not null default 'multiple_choice' check (answer_type in ('multiple_choice', 'open')),
  prompt text not null default '',
  options text[] not null default array['', '', '', '']::text[],
  correct_index integer check (correct_index between 0 and 3),
  correct_answer text not null default '',
  accepted_answers text[] not null default '{}',
  -- Optional media shown on the big screen.
  media_type text not null default 'none' check (media_type in ('none', 'image', 'audio', 'video', 'youtube')),
  media_url text not null default '',
  media_on_phone boolean not null default true,
  points integer not null default 1000 check (points between 0 and 100000),
  time_limit integer check (time_limit between 5 and 600),
  difficulty text not null default 'gemiddeld' check (difficulty in ('makkelijk', 'gemiddeld', 'moeilijk')),
  explanation text not null default '',
  source text not null default '',
  created_at timestamptz not null default now()
);
create index questions_theme_idx on public.questions (theme_id, position);

-- ---------------------------------------------------------------------------
-- Game sessions
-- ---------------------------------------------------------------------------

create table public.game_sessions (
  id uuid primary key default gen_random_uuid(),
  quiz_id uuid references public.quizzes (id) on delete set null,
  host_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  quiz_title text not null default '',
  code text not null unique,
  status text not null default 'active' check (status in ('active', 'finished')),
  phase text not null default 'lobby'
    check (phase in ('lobby', 'theme_intro', 'question', 'closed', 'reveal', 'leaderboard', 'final')),
  theme_index integer not null default 0,
  question_index integer not null default 0,
  current_question_id uuid references public.questions (id) on delete set null,
  question_started_at timestamptz,
  question_deadline timestamptz,
  paused boolean not null default false,
  paused_at timestamptz,
  paused_remaining_ms integer,
  locked boolean not null default false,
  require_approval boolean not null default false,
  speed_bonus_enabled boolean not null default true,
  speed_bonus_max integer not null default 500,
  default_time_limit integer not null default 20,
  final_step integer not null default 0,
  board_previous jsonb not null default '{}'::jsonb,
  board_current jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  ended_at timestamptz
);
create index game_sessions_host_idx on public.game_sessions (host_id, created_at desc);

create table public.players (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.game_sessions (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  status text not null default 'active' check (status in ('pending', 'active', 'kicked')),
  score integer not null default 0,
  correct_count integer not null default 0,
  joined_at timestamptz not null default now(),
  unique (session_id, user_id)
);
create unique index players_name_idx on public.players (session_id, lower(name)) where status <> 'kicked';

-- One row per question as it was played in a session.
create table public.session_questions (
  session_id uuid not null references public.game_sessions (id) on delete cascade,
  question_id uuid not null references public.questions (id) on delete cascade,
  status text not null default 'open' check (status in ('open', 'closed', 'revealed', 'skipped')),
  started_at timestamptz not null default now(),
  time_limit_ms integer not null,
  primary key (session_id, question_id)
);

create table public.answers (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.game_sessions (id) on delete cascade,
  question_id uuid not null references public.questions (id) on delete cascade,
  player_id uuid not null references public.players (id) on delete cascade,
  choice_index integer check (choice_index between 0 and 3),
  text_answer text,
  elapsed_ms integer not null default 0,
  is_correct boolean,
  verdict text check (verdict in ('correct', 'half', 'wrong')),
  points integer not null default 0,
  submitted_at timestamptz not null default now(),
  unique (player_id, question_id)
);
create index answers_session_question_idx on public.answers (session_id, question_id);

create table public.score_adjustments (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.game_sessions (id) on delete cascade,
  player_id uuid not null references public.players (id) on delete cascade,
  delta integer not null,
  reason text not null default '',
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------

alter table public.quizzes enable row level security;
alter table public.themes enable row level security;
alter table public.questions enable row level security;
alter table public.game_sessions enable row level security;
alter table public.players enable row level security;
alter table public.session_questions enable row level security;
alter table public.answers enable row level security;
alter table public.score_adjustments enable row level security;

create policy quizzes_owner on public.quizzes for all
  using (owner_id = auth.uid() and public.is_quizmaster())
  with check (owner_id = auth.uid() and public.is_quizmaster());

create policy themes_owner on public.themes for all
  using (exists (select 1 from public.quizzes q where q.id = quiz_id and q.owner_id = auth.uid()))
  with check (exists (select 1 from public.quizzes q where q.id = quiz_id and q.owner_id = auth.uid()) and public.is_quizmaster());

create policy questions_owner on public.questions for all
  using (exists (select 1 from public.themes t join public.quizzes q on q.id = t.quiz_id
                 where t.id = theme_id and q.owner_id = auth.uid()))
  with check (exists (select 1 from public.themes t join public.quizzes q on q.id = t.quiz_id
                      where t.id = theme_id and q.owner_id = auth.uid()) and public.is_quizmaster());

-- Helpers that bypass RLS, so policies on sessions and players do not recurse.
create or replace function public.is_session_host(p_session uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from game_sessions where id = p_session and host_id = auth.uid());
$$;

create or replace function public.is_session_player(p_session uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from players where session_id = p_session and user_id = auth.uid());
$$;

-- Sessions: the host sees everything. Players can read the session row they play in
-- (it holds no answers), which lets them subscribe to realtime changes.
create policy sessions_host on public.game_sessions for select
  using (host_id = auth.uid());
create policy sessions_player on public.game_sessions for select
  using (public.is_session_player(id));
create policy sessions_host_delete on public.game_sessions for delete
  using (host_id = auth.uid());

create policy players_host on public.players for select
  using (public.is_session_host(session_id));
create policy players_self on public.players for select
  using (user_id = auth.uid());

create policy session_questions_host on public.session_questions for select
  using (public.is_session_host(session_id));

create policy answers_host on public.answers for select
  using (public.is_session_host(session_id));

create policy adjustments_host on public.score_adjustments for select
  using (public.is_session_host(session_id));

-- ---------------------------------------------------------------------------
-- Realtime: clients listen for changes and then fetch fresh state.
-- ---------------------------------------------------------------------------

alter publication supabase_realtime add table public.game_sessions;
alter publication supabase_realtime add table public.players;
alter publication supabase_realtime add table public.answers;

-- ---------------------------------------------------------------------------
-- Ordering helpers
-- ---------------------------------------------------------------------------

-- Themes of a quiz in play order (only themes that have questions).
create or replace function public._themes_in_order(p_quiz uuid)
returns table (theme_id uuid, theme_index integer, question_count integer)
language sql
stable
security definer
set search_path = public
as $$
  select t.id, (row_number() over (order by t.position, t.created_at) - 1)::integer,
         (select count(*) from questions q where q.theme_id = t.id)::integer
  from themes t
  where t.quiz_id = p_quiz
    and exists (select 1 from questions q where q.theme_id = t.id)
  order by t.position, t.created_at;
$$;

create or replace function public._question_at(p_quiz uuid, p_theme_index integer, p_question_index integer)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select q.id
  from public._themes_in_order(p_quiz) t
  join questions q on q.theme_id = t.theme_id
  where t.theme_index = p_theme_index
  order by q.position, q.created_at
  offset greatest(p_question_index, 0) limit 1;
$$;

-- ---------------------------------------------------------------------------
-- Scores
-- ---------------------------------------------------------------------------

-- Recalculates every player's score from scratch. Only questions that have been
-- revealed count, so going back, re-judging or skipping never double counts.
create or replace function public._recalculate_scores(p_session uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update players p set
    score = coalesce((
      select sum(a.points) from answers a
      join session_questions sq on sq.session_id = a.session_id and sq.question_id = a.question_id
      where a.player_id = p.id and sq.status = 'revealed'), 0)
      + coalesce((select sum(delta) from score_adjustments s where s.player_id = p.id), 0),
    correct_count = coalesce((
      select count(*) from answers a
      join session_questions sq on sq.session_id = a.session_id and sq.question_id = a.question_id
      where a.player_id = p.id and sq.status = 'revealed' and a.is_correct), 0)
  where p.session_id = p_session;
$$;

create or replace function public._ranks(p_session uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_object_agg(id, rnk), '{}'::jsonb)
  from (
    select id, rank() over (order by score desc) as rnk
    from players where session_id = p_session and status = 'active'
  ) r;
$$;

-- ---------------------------------------------------------------------------
-- Session creation and joining
-- ---------------------------------------------------------------------------

create or replace function public.create_session(p_quiz uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_quiz quizzes;
  v_code text;
  v_id uuid;
  v_alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
begin
  if not public.is_quizmaster() then
    raise exception 'Alleen de quizmaster kan een quiz starten';
  end if;
  select * into v_quiz from quizzes where id = p_quiz and owner_id = auth.uid();
  if not found then
    raise exception 'Quiz niet gevonden';
  end if;
  loop
    v_code := '';
    for i in 1..6 loop
      v_code := v_code || substr(v_alphabet, 1 + floor(random() * length(v_alphabet))::integer, 1);
    end loop;
    exit when not exists (select 1 from game_sessions where code = v_code);
  end loop;
  insert into game_sessions (quiz_id, host_id, quiz_title, code, speed_bonus_enabled, speed_bonus_max, default_time_limit)
  values (v_quiz.id, auth.uid(), v_quiz.title, v_code, v_quiz.speed_bonus_enabled, v_quiz.speed_bonus_max, v_quiz.default_time_limit)
  returning id into v_id;
  return v_id;
end;
$$;

-- A player joins with a code and a name. Joining again from the same phone
-- returns the existing player, so a refresh never loses points.
create or replace function public.join_session(p_code text, p_name text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session game_sessions;
  v_player players;
  v_name text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
begin
  if auth.uid() is null then
    raise exception 'Niet verbonden, probeer het opnieuw';
  end if;
  select * into v_session from game_sessions where code = upper(btrim(p_code)) and status = 'active';
  if not found then
    raise exception 'Deze code bestaat niet of de quiz is al afgelopen';
  end if;

  select * into v_player from players where session_id = v_session.id and user_id = auth.uid();
  if found then
    if v_player.status = 'kicked' then
      raise exception 'Je bent door de quizmaster verwijderd uit deze quiz';
    end if;
    return jsonb_build_object('session_id', v_session.id, 'player_id', v_player.id);
  end if;

  if v_name = '' then
    raise exception 'Vul een naam in';
  end if;
  if length(v_name) > 24 then
    raise exception 'Kies een naam van maximaal 24 tekens';
  end if;
  if v_session.locked then
    raise exception 'De quizmaster laat op dit moment geen nieuwe spelers toe';
  end if;
  if exists (select 1 from players where session_id = v_session.id and lower(name) = lower(v_name) and status <> 'kicked') then
    raise exception 'Deze naam is al gekozen, kies een andere';
  end if;

  insert into players (session_id, user_id, name, status)
  values (v_session.id, auth.uid(), v_name, case when v_session.require_approval then 'pending' else 'active' end)
  returning * into v_player;
  return jsonb_build_object('session_id', v_session.id, 'player_id', v_player.id);
end;
$$;

-- ---------------------------------------------------------------------------
-- Answering
-- ---------------------------------------------------------------------------

create or replace function public.submit_answer(p_session uuid, p_choice integer, p_text text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session game_sessions;
  v_player players;
  v_question questions;
  v_sq session_questions;
  v_elapsed integer;
  v_correct boolean;
  v_points integer := 0;
  v_bonus integer := 0;
begin
  select * into v_session from game_sessions where id = p_session;
  if not found then raise exception 'Quiz niet gevonden'; end if;
  select * into v_player from players where session_id = p_session and user_id = auth.uid();
  if not found or v_player.status <> 'active' then
    raise exception 'Je doet niet mee aan deze quiz';
  end if;
  if v_session.phase <> 'question' or v_session.current_question_id is null then
    raise exception 'Er staat op dit moment geen vraag open';
  end if;
  if v_session.paused then
    raise exception 'De quiz is gepauzeerd';
  end if;
  -- Half a second of grace for network delay.
  if v_session.question_deadline is not null and now() > v_session.question_deadline + interval '500 milliseconds' then
    raise exception 'De tijd is om';
  end if;

  select * into v_question from questions where id = v_session.current_question_id;
  select * into v_sq from session_questions where session_id = p_session and question_id = v_question.id;
  if v_sq.status <> 'open' then
    raise exception 'Deze vraag is gesloten';
  end if;

  v_elapsed := greatest(0, (extract(epoch from (now() - v_session.question_started_at)) * 1000)::integer);

  if v_question.answer_type = 'multiple_choice' then
    if p_choice is null or p_choice not between 0 and 3 then
      raise exception 'Kies een antwoord';
    end if;
    v_correct := p_choice = v_question.correct_index;
    if v_correct then
      if v_session.speed_bonus_enabled and v_sq.time_limit_ms > 0 then
        v_bonus := round(v_session.speed_bonus_max * greatest(0, 1 - v_elapsed::numeric / v_sq.time_limit_ms));
      end if;
      v_points := v_question.points + v_bonus;
    end if;
    insert into answers (session_id, question_id, player_id, choice_index, elapsed_ms, is_correct, verdict, points)
    values (p_session, v_question.id, v_player.id, p_choice, v_elapsed, v_correct,
            case when v_correct then 'correct' else 'wrong' end, v_points)
    on conflict (player_id, question_id) do nothing;
  else
    if btrim(coalesce(p_text, '')) = '' then
      raise exception 'Typ een antwoord';
    end if;
    insert into answers (session_id, question_id, player_id, text_answer, elapsed_ms)
    values (p_session, v_question.id, v_player.id, left(btrim(p_text), 200), v_elapsed)
    on conflict (player_id, question_id) do nothing;
  end if;

  if not found then
    raise exception 'Je hebt deze vraag al beantwoord';
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

-- ---------------------------------------------------------------------------
-- What a phone is allowed to see
-- ---------------------------------------------------------------------------

create or replace function public.get_player_state(p_session uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_session game_sessions;
  v_player players;
  v_question questions;
  v_theme themes;
  v_answer answers;
  v_sq session_questions;
  v_rank integer;
  v_total integer;
  v_theme_count integer;
  v_question_count integer;
  v_result jsonb;
  v_top jsonb;
begin
  select * into v_session from game_sessions where id = p_session;
  if not found then raise exception 'Quiz niet gevonden'; end if;
  select * into v_player from players where session_id = p_session and user_id = auth.uid();
  if not found then raise exception 'Je doet niet mee aan deze quiz'; end if;

  select count(*) into v_total from players where session_id = p_session and status = 'active';
  select 1 + count(*) into v_rank from players
    where session_id = p_session and status = 'active' and score > v_player.score;
  select count(*) into v_theme_count from public._themes_in_order(v_session.quiz_id);

  v_result := jsonb_build_object(
    'server_now', now(),
    'session', jsonb_build_object(
      'id', v_session.id, 'code', v_session.code, 'title', v_session.quiz_title,
      'status', v_session.status, 'phase', v_session.phase, 'paused', v_session.paused,
      'theme_index', v_session.theme_index, 'question_index', v_session.question_index,
      'theme_count', v_theme_count, 'final_step', v_session.final_step,
      'question_deadline', v_session.question_deadline,
      'paused_remaining_ms', v_session.paused_remaining_ms),
    'player', jsonb_build_object(
      'id', v_player.id, 'name', v_player.name, 'status', v_player.status,
      'score', v_player.score, 'correct_count', v_player.correct_count,
      'rank', v_rank, 'total_players', v_total));

  select t.* into v_theme from public._themes_in_order(v_session.quiz_id) o
    join themes t on t.id = o.theme_id where o.theme_index = v_session.theme_index;
  if found then
    select question_count into v_question_count from public._themes_in_order(v_session.quiz_id)
      where theme_id = v_theme.id;
    v_result := v_result || jsonb_build_object('theme', jsonb_build_object(
      'title', v_theme.title, 'subtitle', v_theme.subtitle, 'question_count', v_question_count));
  end if;

  if v_session.current_question_id is not null and v_session.phase in ('question', 'closed', 'reveal') then
    select * into v_question from questions where id = v_session.current_question_id;
    select * into v_sq from session_questions where session_id = p_session and question_id = v_question.id;
    select * into v_answer from answers where player_id = v_player.id and question_id = v_question.id;

    v_result := v_result || jsonb_build_object('question', jsonb_build_object(
      'id', v_question.id,
      'answer_type', v_question.answer_type,
      'prompt', v_question.prompt,
      'options', case when v_question.answer_type = 'multiple_choice' then to_jsonb(v_question.options) else '[]'::jsonb end,
      'media_type', case when v_question.media_on_phone and v_question.media_type = 'image' then 'image' else 'none' end,
      'media_url', case when v_question.media_on_phone and v_question.media_type = 'image' then v_question.media_url else '' end,
      'media_on_screen', v_question.media_type <> 'none',
      'time_limit_ms', v_sq.time_limit_ms,
      'status', v_sq.status));

    if v_answer.id is not null then
      v_result := v_result || jsonb_build_object('my_answer', jsonb_build_object(
        'choice_index', v_answer.choice_index, 'text_answer', v_answer.text_answer,
        'elapsed_ms', v_answer.elapsed_ms));
    end if;

    -- Only after the reveal do phones learn the right answer and their points.
    if v_session.phase = 'reveal' then
      v_result := v_result || jsonb_build_object('reveal', jsonb_build_object(
        'correct_index', case when v_question.answer_type = 'multiple_choice' then v_question.correct_index end,
        'correct_answer', case when v_question.answer_type = 'open' then v_question.correct_answer
                               else v_question.options[v_question.correct_index + 1] end,
        'explanation', v_question.explanation,
        'skipped', v_sq.status = 'skipped',
        'is_correct', v_answer.is_correct,
        'verdict', v_answer.verdict,
        'points', coalesce(v_answer.points, 0)));
    end if;
  end if;

  if v_session.phase in ('leaderboard', 'final') then
    select coalesce(jsonb_agg(jsonb_build_object('name', name, 'score', score) order by score desc), '[]'::jsonb)
      into v_top
      from (select name, score from players where session_id = p_session and status = 'active'
            order by score desc limit 3) t;
    v_result := v_result || jsonb_build_object('top', v_top);
  end if;

  return v_result;
end;
$$;

-- ---------------------------------------------------------------------------
-- Everything the quizmaster and the big screen need
-- ---------------------------------------------------------------------------

create or replace function public.get_host_state(p_session uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_session game_sessions;
  v_question questions;
  v_sq session_questions;
  v_result jsonb;
  v_themes jsonb;
begin
  select * into v_session from game_sessions where id = p_session and host_id = auth.uid();
  if not found then raise exception 'Quiz niet gevonden'; end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', t.id, 'title', t.title, 'subtitle', t.subtitle,
           'index', o.theme_index, 'question_count', o.question_count) order by o.theme_index), '[]'::jsonb)
    into v_themes
    from public._themes_in_order(v_session.quiz_id) o join themes t on t.id = o.theme_id;

  v_result := jsonb_build_object(
    'server_now', now(),
    'session', to_jsonb(v_session),
    'themes', v_themes,
    'players', (select coalesce(jsonb_agg(to_jsonb(p) order by p.score desc, p.joined_at), '[]'::jsonb)
                from players p where p.session_id = p_session),
    'played', (select coalesce(jsonb_agg(jsonb_build_object('question_id', question_id, 'status', status)), '[]'::jsonb)
               from session_questions where session_id = p_session));

  if v_session.current_question_id is not null then
    select * into v_question from questions where id = v_session.current_question_id;
    select * into v_sq from session_questions where session_id = p_session and question_id = v_question.id;
    v_result := v_result || jsonb_build_object(
      'question', to_jsonb(v_question) || jsonb_build_object(
          'time_limit_ms', v_sq.time_limit_ms, 'status', v_sq.status),
      'answers', (select coalesce(jsonb_agg(jsonb_build_object(
                    'id', a.id, 'player_id', a.player_id, 'player_name', p.name,
                    'choice_index', a.choice_index, 'text_answer', a.text_answer,
                    'elapsed_ms', a.elapsed_ms, 'is_correct', a.is_correct,
                    'verdict', a.verdict, 'points', a.points) order by a.submitted_at), '[]'::jsonb)
                  from answers a join players p on p.id = a.player_id
                  where a.session_id = p_session and a.question_id = v_question.id));
  end if;
  return v_result;
end;
$$;

-- ---------------------------------------------------------------------------
-- Quizmaster controls
-- ---------------------------------------------------------------------------

create or replace function public._open_question(p_session uuid, p_question uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session game_sessions;
  v_limit integer;
  v_sq session_questions;
begin
  select * into v_session from game_sessions where id = p_session;
  select coalesce(q.time_limit, v_session.default_time_limit) * 1000 into v_limit from questions q where q.id = p_question;
  select * into v_sq from session_questions where session_id = p_session and question_id = p_question;

  if found and v_sq.status in ('revealed', 'skipped') then
    -- Going back to a question that was already finished: show its result again.
    update game_sessions set phase = 'reveal', current_question_id = p_question, paused = false,
      paused_at = null, paused_remaining_ms = null, question_deadline = null
      where id = p_session;
    return;
  end if;

  insert into session_questions (session_id, question_id, status, started_at, time_limit_ms)
  values (p_session, p_question, 'open', now(), v_limit)
  on conflict (session_id, question_id) do update set status = 'open', started_at = now(), time_limit_ms = v_limit;

  update game_sessions set
    phase = 'question', current_question_id = p_question,
    question_started_at = now(), question_deadline = now() + make_interval(secs => v_limit / 1000.0),
    paused = false, paused_at = null, paused_remaining_ms = null
  where id = p_session;
end;
$$;

create or replace function public.host_action(p_session uuid, p_action text, p_payload jsonb default '{}'::jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_s game_sessions;
  v_theme_count integer;
  v_question_count integer;
  v_qid uuid;
  v_remaining integer;
  v_q questions;
  v_ranks jsonb;
begin
  select * into v_s from game_sessions where id = p_session and host_id = auth.uid() for update;
  if not found then raise exception 'Quiz niet gevonden'; end if;
  if v_s.status = 'finished' and p_action not in ('reopen') then
    raise exception 'Deze quiz is al beëindigd';
  end if;

  select count(*) into v_theme_count from public._themes_in_order(v_s.quiz_id);
  select question_count into v_question_count from public._themes_in_order(v_s.quiz_id)
    where theme_index = v_s.theme_index;

  case p_action

  when 'start' then
    if v_theme_count = 0 then raise exception 'Deze quiz heeft nog geen vragen'; end if;
    update game_sessions set phase = 'theme_intro', theme_index = 0, question_index = 0,
      current_question_id = null, started_at = coalesce(started_at, now()), locked = false
      where id = p_session;

  when 'next' then
    if v_s.paused then raise exception 'Hervat eerst de quiz'; end if;
    if v_s.phase = 'lobby' then
      perform public.host_action(p_session, 'start');
    elsif v_s.phase = 'theme_intro' then
      update game_sessions set question_index = 0 where id = p_session;
      perform public._open_question(p_session, public._question_at(v_s.quiz_id, v_s.theme_index, 0));
    elsif v_s.phase in ('question', 'closed') then
      perform public.host_action(p_session, 'reveal');
    elsif v_s.phase = 'reveal' then
      if v_s.question_index + 1 < coalesce(v_question_count, 0) then
        update game_sessions set question_index = v_s.question_index + 1 where id = p_session;
        perform public._open_question(p_session, public._question_at(v_s.quiz_id, v_s.theme_index, v_s.question_index + 1));
      else
        perform public.host_action(p_session, 'leaderboard');
      end if;
    elsif v_s.phase = 'leaderboard' then
      if v_s.theme_index + 1 < v_theme_count then
        update game_sessions set phase = 'theme_intro', theme_index = v_s.theme_index + 1,
          question_index = 0, current_question_id = null where id = p_session;
      else
        update game_sessions set phase = 'final', final_step = 0, current_question_id = null where id = p_session;
      end if;
    elsif v_s.phase = 'final' then
      update game_sessions set final_step = least(v_s.final_step + 1, 4) where id = p_session;
    end if;

  when 'previous' then
    if v_s.phase in ('question', 'closed', 'reveal') and v_s.question_index > 0 then
      update game_sessions set question_index = v_s.question_index - 1 where id = p_session;
      perform public._open_question(p_session, public._question_at(v_s.quiz_id, v_s.theme_index, v_s.question_index - 1));
    elsif v_s.phase in ('question', 'closed', 'reveal') then
      update game_sessions set phase = 'theme_intro', current_question_id = null where id = p_session;
    elsif v_s.phase = 'theme_intro' and v_s.theme_index > 0 then
      select question_count into v_question_count from public._themes_in_order(v_s.quiz_id)
        where theme_index = v_s.theme_index - 1;
      update game_sessions set theme_index = v_s.theme_index - 1, question_index = v_question_count - 1 where id = p_session;
      perform public._open_question(p_session, public._question_at(v_s.quiz_id, v_s.theme_index - 1, v_question_count - 1));
    elsif v_s.phase = 'leaderboard' then
      perform public._open_question(p_session, public._question_at(v_s.quiz_id, v_s.theme_index, v_s.question_index));
    elsif v_s.phase = 'final' then
      if v_s.final_step > 0 then
        update game_sessions set final_step = v_s.final_step - 1 where id = p_session;
      else
        update game_sessions set phase = 'leaderboard' where id = p_session;
      end if;
    end if;

  when 'goto_question' then
    update game_sessions set theme_index = (p_payload ->> 'theme_index')::integer,
      question_index = (p_payload ->> 'question_index')::integer where id = p_session;
    v_qid := public._question_at(v_s.quiz_id, (p_payload ->> 'theme_index')::integer, (p_payload ->> 'question_index')::integer);
    if v_qid is null then raise exception 'Vraag niet gevonden'; end if;
    perform public._open_question(p_session, v_qid);

  when 'goto_theme' then
    if (p_payload ->> 'theme_index')::integer not between 0 and v_theme_count - 1 then
      raise exception 'Thema niet gevonden';
    end if;
    update game_sessions set phase = 'theme_intro', theme_index = (p_payload ->> 'theme_index')::integer,
      question_index = 0, current_question_id = null, paused = false where id = p_session;

  when 'close' then
    if v_s.phase = 'question' then
      update session_questions set status = 'closed'
        where session_id = p_session and question_id = v_s.current_question_id and status = 'open';
      update game_sessions set phase = 'closed', question_deadline = least(coalesce(question_deadline, now()), now()),
        paused = false, paused_remaining_ms = null where id = p_session;
    end if;

  when 'reopen_question' then
    if v_s.current_question_id is not null then
      -- Ask the question again from scratch: earlier answers to it are removed.
      delete from answers where session_id = p_session and question_id = v_s.current_question_id;
      delete from session_questions where session_id = p_session and question_id = v_s.current_question_id;
      perform public._open_question(p_session, v_s.current_question_id);
      perform public._recalculate_scores(p_session);
    end if;

  when 'reveal' then
    if v_s.current_question_id is null then raise exception 'Er is geen vraag actief'; end if;
    update session_questions set status = 'revealed'
      where session_id = p_session and question_id = v_s.current_question_id and status <> 'skipped';
    update game_sessions set phase = 'reveal', paused = false, paused_remaining_ms = null,
      question_deadline = least(coalesce(question_deadline, now()), now()) where id = p_session;
    perform public._recalculate_scores(p_session);

  when 'skip' then
    if v_s.current_question_id is not null then
      update session_questions set status = 'skipped'
        where session_id = p_session and question_id = v_s.current_question_id;
      perform public._recalculate_scores(p_session);
      update game_sessions set phase = 'reveal' where id = p_session;
      perform public.host_action(p_session, 'next');
    end if;

  when 'pause' then
    if not v_s.paused then
      if v_s.phase = 'question' and v_s.question_deadline is not null then
        v_remaining := greatest(0, (extract(epoch from (v_s.question_deadline - now())) * 1000)::integer);
      end if;
      update game_sessions set paused = true, paused_at = now(), paused_remaining_ms = v_remaining,
        question_deadline = case when v_s.phase = 'question' then null else question_deadline end
        where id = p_session;
    end if;

  when 'resume' then
    if v_s.paused then
      update game_sessions set paused = false, paused_at = null,
        question_deadline = case when v_s.phase = 'question' and v_s.paused_remaining_ms is not null
                                 then now() + make_interval(secs => v_s.paused_remaining_ms / 1000.0)
                                 else question_deadline end,
        question_started_at = case when v_s.phase = 'question'
                                   then question_started_at + (now() - v_s.paused_at)
                                   else question_started_at end,
        paused_remaining_ms = null
        where id = p_session;
    end if;

  when 'add_time' then
    if v_s.phase = 'question' and not v_s.paused then
      update game_sessions set question_deadline =
        greatest(coalesce(question_deadline, now()), now()) + make_interval(secs => coalesce((p_payload ->> 'seconds')::integer, 10))
        where id = p_session;
    end if;

  when 'leaderboard' then
    perform public._recalculate_scores(p_session);
    v_ranks := public._ranks(p_session);
    update game_sessions set phase = 'leaderboard', board_previous = board_current, board_current = v_ranks,
      paused = false where id = p_session;

  when 'final' then
    perform public._recalculate_scores(p_session);
    update game_sessions set phase = 'final', final_step = 0, current_question_id = null where id = p_session;

  when 'end' then
    perform public._recalculate_scores(p_session);
    update game_sessions set status = 'finished', ended_at = now(), locked = true where id = p_session;

  when 'reopen' then
    update game_sessions set status = 'active', ended_at = null where id = p_session;

  when 'lock' then
    update game_sessions set locked = coalesce((p_payload ->> 'locked')::boolean, true) where id = p_session;

  when 'require_approval' then
    update game_sessions set require_approval = coalesce((p_payload ->> 'value')::boolean, false) where id = p_session;

  when 'approve_player' then
    update players set status = 'active' where id = (p_payload ->> 'player_id')::uuid and session_id = p_session;

  when 'kick_player' then
    update players set status = 'kicked' where id = (p_payload ->> 'player_id')::uuid and session_id = p_session;

  when 'restore_player' then
    update players set status = 'active' where id = (p_payload ->> 'player_id')::uuid and session_id = p_session;

  when 'rename_player' then
    update players set name = left(btrim(p_payload ->> 'name'), 24)
      where id = (p_payload ->> 'player_id')::uuid and session_id = p_session;

  when 'adjust_score' then
    insert into score_adjustments (session_id, player_id, delta, reason)
    values (p_session, (p_payload ->> 'player_id')::uuid, (p_payload ->> 'delta')::integer, coalesce(p_payload ->> 'reason', ''));
    perform public._recalculate_scores(p_session);

  when 'judge' then
    -- Judge open answers: payload {answer_ids: [...], verdict: correct|half|wrong}
    select * into v_q from questions where id = v_s.current_question_id;
    update answers a set
      verdict = p_payload ->> 'verdict',
      is_correct = (p_payload ->> 'verdict') in ('correct', 'half'),
      points = case p_payload ->> 'verdict'
                 when 'correct' then q.points
                 when 'half' then q.points / 2
                 else 0 end
      from questions q
      where q.id = a.question_id and a.session_id = p_session
        and a.id in (select (jsonb_array_elements_text(p_payload -> 'answer_ids'))::uuid);
    perform public._recalculate_scores(p_session);

  when 'override_answer' then
    -- Mark any single answer right or wrong, also for multiple choice.
    update answers a set
      verdict = p_payload ->> 'verdict',
      is_correct = (p_payload ->> 'verdict') in ('correct', 'half'),
      points = case p_payload ->> 'verdict'
                 when 'correct' then q.points
                 when 'half' then q.points / 2
                 else 0 end
      from questions q
      where q.id = a.question_id and a.id = (p_payload ->> 'answer_id')::uuid and a.session_id = p_session;
    perform public._recalculate_scores(p_session);

  else
    raise exception 'Onbekende actie: %', p_action;
  end case;
end;
$$;

-- ---------------------------------------------------------------------------
-- Quiz import / export (backups and the sample quiz)
-- ---------------------------------------------------------------------------

create or replace function public.import_quiz(p_quiz jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_quiz uuid;
  v_theme uuid;
  t jsonb;
  q jsonb;
  ti integer := 0;
  qi integer;
begin
  if not public.is_quizmaster() then raise exception 'Alleen de quizmaster kan quizzen importeren'; end if;
  insert into quizzes (owner_id, title, description, default_time_limit, speed_bonus_enabled, speed_bonus_max)
  values (auth.uid(), coalesce(p_quiz ->> 'title', 'Geïmporteerde quiz'), coalesce(p_quiz ->> 'description', ''),
          coalesce((p_quiz ->> 'default_time_limit')::integer, 20),
          coalesce((p_quiz ->> 'speed_bonus_enabled')::boolean, true),
          coalesce((p_quiz ->> 'speed_bonus_max')::integer, 500))
  returning id into v_quiz;

  for t in select * from jsonb_array_elements(coalesce(p_quiz -> 'themes', '[]'::jsonb)) loop
    insert into themes (quiz_id, title, subtitle, position)
    values (v_quiz, coalesce(t ->> 'title', 'Thema'), coalesce(t ->> 'subtitle', ''), ti)
    returning id into v_theme;
    ti := ti + 1;
    qi := 0;
    for q in select * from jsonb_array_elements(coalesce(t -> 'questions', '[]'::jsonb)) loop
      insert into questions (theme_id, position, answer_type, prompt, options, correct_index, correct_answer,
        accepted_answers, media_type, media_url, media_on_phone, points, time_limit, difficulty, explanation, source)
      values (v_theme, qi,
        coalesce(q ->> 'answer_type', 'multiple_choice'),
        coalesce(q ->> 'prompt', ''),
        coalesce((select array_agg(x) from jsonb_array_elements_text(q -> 'options') x), array['', '', '', '']),
        (q ->> 'correct_index')::integer,
        coalesce(q ->> 'correct_answer', ''),
        coalesce((select array_agg(x) from jsonb_array_elements_text(q -> 'accepted_answers') x), '{}'),
        coalesce(q ->> 'media_type', 'none'),
        coalesce(q ->> 'media_url', ''),
        coalesce((q ->> 'media_on_phone')::boolean, true),
        coalesce((q ->> 'points')::integer, 1000),
        (q ->> 'time_limit')::integer,
        coalesce(q ->> 'difficulty', 'gemiddeld'),
        coalesce(q ->> 'explanation', ''),
        coalesce(q ->> 'source', ''));
      qi := qi + 1;
    end loop;
  end loop;
  return v_quiz;
end;
$$;

create or replace function public.duplicate_quiz(p_quiz uuid, p_title text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_export jsonb;
begin
  if not exists (select 1 from quizzes where id = p_quiz and owner_id = auth.uid()) then
    raise exception 'Quiz niet gevonden';
  end if;
  select to_jsonb(qz) - 'id' - 'owner_id' || jsonb_build_object(
    'title', coalesce(nullif(btrim(p_title), ''), qz.title || ' (kopie)'),
    'themes', coalesce((select jsonb_agg(to_jsonb(t) || jsonb_build_object('questions',
        coalesce((select jsonb_agg(to_jsonb(q) order by q.position, q.created_at) from questions q where q.theme_id = t.id), '[]'::jsonb))
      order by t.position, t.created_at) from themes t where t.quiz_id = qz.id), '[]'::jsonb))
  into v_export from quizzes qz where qz.id = p_quiz;
  return public.import_quiz(v_export);
end;
$$;

-- Keep updated_at fresh on edits.
create or replace function public._touch_quiz()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_table_name = 'quizzes' then
    new.updated_at := now();
  elsif tg_table_name = 'themes' then
    update quizzes set updated_at = now() where id = coalesce(new.quiz_id, old.quiz_id);
  elsif tg_table_name = 'questions' then
    update quizzes set updated_at = now()
      where id = (select quiz_id from themes where id = coalesce(new.theme_id, old.theme_id));
  end if;
  return coalesce(new, old);
end;
$$;

create trigger quizzes_touch before update on public.quizzes for each row execute function public._touch_quiz();
create trigger themes_touch after insert or update or delete on public.themes for each row execute function public._touch_quiz();
create trigger questions_touch after insert or update or delete on public.questions for each row execute function public._touch_quiz();

-- ---------------------------------------------------------------------------
-- Permissions
-- ---------------------------------------------------------------------------

revoke all on function public._themes_in_order(uuid) from public, anon, authenticated;
revoke all on function public._question_at(uuid, integer, integer) from public, anon, authenticated;
revoke all on function public._recalculate_scores(uuid) from public, anon, authenticated;
revoke all on function public._ranks(uuid) from public, anon, authenticated;
revoke all on function public._open_question(uuid, uuid) from public, anon, authenticated;

revoke all on function public.create_session(uuid) from public, anon;
revoke all on function public.join_session(text, text) from public, anon;
revoke all on function public.submit_answer(uuid, integer, text) from public, anon;
revoke all on function public.get_player_state(uuid) from public, anon;
revoke all on function public.get_host_state(uuid) from public, anon;
revoke all on function public.host_action(uuid, text, jsonb) from public, anon;
revoke all on function public.import_quiz(jsonb) from public, anon;
revoke all on function public.duplicate_quiz(uuid, text) from public, anon;

grant execute on function public.create_session(uuid) to authenticated;
grant execute on function public.join_session(text, text) to authenticated;
grant execute on function public.submit_answer(uuid, integer, text) to authenticated;
grant execute on function public.get_player_state(uuid) to authenticated;
grant execute on function public.get_host_state(uuid) to authenticated;
grant execute on function public.host_action(uuid, text, jsonb) to authenticated;
grant execute on function public.import_quiz(jsonb) to authenticated;
grant execute on function public.duplicate_quiz(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Media storage: public read, only quizmasters upload.
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('media', 'media', true, 52428800, array['image/*', 'audio/*', 'video/*'])
on conflict (id) do nothing;

create policy media_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and public.is_quizmaster() and (storage.foldername(name))[1] = auth.uid()::text);
create policy media_update on storage.objects for update to authenticated
  using (bucket_id = 'media' and owner = auth.uid());
create policy media_delete on storage.objects for delete to authenticated
  using (bucket_id = 'media' and owner = auth.uid());
