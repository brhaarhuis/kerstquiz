-- Newer Supabase projects do not grant table access to signed-in users by default.
-- Row level security still decides which rows each user may see or change.
grant usage on schema public to anon, authenticated;

grant select, insert, update, delete on public.quizzes, public.themes, public.questions to authenticated;
grant select, delete on public.game_sessions to authenticated;
grant select on public.players, public.session_questions, public.answers, public.score_adjustments to authenticated;

grant execute on function public.is_quizmaster() to authenticated;
grant execute on function public.is_session_host(uuid) to authenticated;
grant execute on function public.is_session_player(uuid) to authenticated;
