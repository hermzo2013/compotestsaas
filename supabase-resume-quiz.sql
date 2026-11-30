-- Révisio — Reprise d'un quiz sur un autre appareil (utilisée par resume-quiz.js ; la table n'existait dans aucun script SQL du projet)
-- Chaque utilisateur ne voit / n'écrit QUE ses propres lignes.
create table if not exists public.resume_quiz (
  user_id    uuid not null references auth.users(id) on delete cascade,
  quiz_id    text not null,
  state      jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, quiz_id)
);
alter table public.resume_quiz enable row level security;
revoke all on table public.resume_quiz from anon;
grant select, insert, update, delete on table public.resume_quiz to authenticated;

drop policy if exists "resume_quiz lecture perso"     on public.resume_quiz;
drop policy if exists "resume_quiz insertion perso"   on public.resume_quiz;
drop policy if exists "resume_quiz mise à jour perso" on public.resume_quiz;
drop policy if exists "resume_quiz suppression perso" on public.resume_quiz;
create policy "resume_quiz lecture perso"     on public.resume_quiz for select to authenticated using (user_id = auth.uid());
create policy "resume_quiz insertion perso"   on public.resume_quiz for insert to authenticated with check (user_id = auth.uid());
create policy "resume_quiz mise à jour perso" on public.resume_quiz for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "resume_quiz suppression perso" on public.resume_quiz for delete to authenticated using (user_id = auth.uid());

-- Ménage : sauvegardes de plus de 2 jours (le client ignore déjà celles de plus de 24 h)
delete from public.resume_quiz where updated_at < now() - interval '2 days';
notify pgrst, 'reload schema';
