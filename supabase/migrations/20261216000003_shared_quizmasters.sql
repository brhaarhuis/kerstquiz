-- Alle quizmasters delen dezelfde quizzen en quizavonden.
-- Een quizmaster is elk ingelogd account dat geen anonieme speler is.

-- Quizzen, thema's en vragen: iedere quizmaster mag alles zien en bewerken.
drop policy if exists quizzes_owner on public.quizzes;
drop policy if exists themes_owner on public.themes;
drop policy if exists questions_owner on public.questions;
create policy quizzes_quizmasters on public.quizzes for all
  using (public.is_quizmaster()) with check (public.is_quizmaster());
create policy themes_quizmasters on public.themes for all
  using (public.is_quizmaster()) with check (public.is_quizmaster());
create policy questions_quizmasters on public.questions for all
  using (public.is_quizmaster()) with check (public.is_quizmaster());

-- Quizavonden: iedere quizmaster mag elke avond zien en bedienen.
create or replace function public.is_session_host(p_session uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_quizmaster() and exists (select 1 from game_sessions where id = p_session);
$$;

drop policy if exists sessions_host on public.game_sessions;
drop policy if exists sessions_host_delete on public.game_sessions;
create policy sessions_host on public.game_sessions for select
  using (public.is_quizmaster());
create policy sessions_host_delete on public.game_sessions for delete
  using (public.is_quizmaster());

-- Media: iedere quizmaster mag geüploade bestanden vervangen of verwijderen.
drop policy if exists media_update on storage.objects;
drop policy if exists media_delete on storage.objects;
create policy media_update on storage.objects for update to authenticated
  using (bucket_id = 'media' and public.is_quizmaster());
create policy media_delete on storage.objects for delete to authenticated
  using (bucket_id = 'media' and public.is_quizmaster());

-- Spelfuncties: vervang de eigenaarscontrole door "is quizmaster".
do $$
declare
  f text;
  d text;
begin
  foreach f in array array[
    'public.create_session(uuid)',
    'public.get_host_state(uuid)',
    'public.host_action(uuid, text, jsonb)',
    'public.duplicate_quiz(uuid, text)'
  ] loop
    d := pg_get_functiondef(f::regprocedure);
    d := replace(d, 'and owner_id = auth.uid()', 'and public.is_quizmaster()');
    d := replace(d, 'and host_id = auth.uid()', 'and public.is_quizmaster()');
    if d like '%owner_id = auth.uid()%' or d like '%host_id = auth.uid()%' then
      raise exception 'Eigenaarscontrole niet volledig vervangen in %', f;
    end if;
    execute d;
  end loop;
end $$;
