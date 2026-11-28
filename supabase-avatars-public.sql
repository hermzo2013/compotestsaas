-- Révisio — Avatars visibles dans le chat (table publique profiles_public, alimentée automatiquement)
-- Pourquoi : user_metadata d'un autre utilisateur n'est pas lisible depuis le navigateur. On expose UNIQUEMENT user_id + avatar_url.
-- À exécuter dans Supabase > SQL Editor (relançable sans risque). Pré-requis : supabase-photos.sql (bucket « avatars »).

create table if not exists public.profiles_public (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  avatar_url text,
  updated_at timestamptz not null default now()
);
alter table public.profiles_public enable row level security;
revoke all on table public.profiles_public from anon, authenticated;
grant select on table public.profiles_public to authenticated;

drop policy if exists "profiles_public lecture" on public.profiles_public;
create policy "profiles_public lecture" on public.profiles_public
  for select to authenticated using (true);
-- Aucune policy INSERT/UPDATE/DELETE : seul le trigger ci-dessous (security definer) écrit dans cette table.

-- Le trigger recopie user_metadata.avatar_url, mais SEULEMENT si l'URL est une URL Storage « avatars » ou un avatar par défaut
-- (user_metadata est modifiable par l'utilisateur : on ne laisse pas passer une URL arbitraire dans le chat des autres).
create or replace function public.sync_profiles_public() returns trigger
language plpgsql security definer set search_path = public as $$
declare v text := new.raw_user_meta_data->>'avatar_url';
begin
  if v is null
     or not (v ~ '^https://[^\s"''<>/]+/storage/v1/object/public/avatars/[^\s"''<>]+$'
          or v ~ '^https://[^\s"''<>/]+/public/avatars/preset-[1-9]\.svg$') then
    v := null;
  end if;
  insert into public.profiles_public (user_id, avatar_url, updated_at) values (new.id, v, now())
  on conflict (user_id) do update set avatar_url = excluded.avatar_url, updated_at = now();
  return new;
exception when others then
  return new;      -- ne JAMAIS bloquer une inscription ou une mise à jour pour une photo
end $$;

drop trigger if exists trg_sync_profiles_public on auth.users;
create trigger trg_sync_profiles_public
  after insert or update of raw_user_meta_data on auth.users
  for each row execute function public.sync_profiles_public();

-- Rattrapage des comptes existants
insert into public.profiles_public (user_id, avatar_url)
select id,
       case when raw_user_meta_data->>'avatar_url' ~ '^https://[^\s"''<>/]+/storage/v1/object/public/avatars/[^\s"''<>]+$'
              or raw_user_meta_data->>'avatar_url' ~ '^https://[^\s"''<>/]+/public/avatars/preset-[1-9]\.svg$'
            then raw_user_meta_data->>'avatar_url' end
from auth.users
on conflict (user_id) do update set avatar_url = excluded.avatar_url;

notify pgrst, 'reload schema';
