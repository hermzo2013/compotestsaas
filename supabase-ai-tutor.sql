-- =====================================================================
-- RÉVISIO — MODULE 1 : Assistant IA « cours uniquement » (RAG)
-- À exécuter UNE FOIS dans Supabase > SQL Editor (idempotent : peut être relancé sans danger).
--
-- Tables
--   ai_knowledge_base    morceaux (chunks) des cours uploadés par l'admin + embedding (pgvector) + index plein texte
--   unanswered_questions questions que l'assistant n'a pas pu traiter (cours manquant) → liste pour l'admin
--
-- Sécurité (important)
--   • Toute lecture/écriture passe par le serveur Node (clé service_role, jamais dans le navigateur).
--   • RLS activée : un étudiant ne peut RIEN lire dans ai_knowledge_base en direct ; il peut seulement
--     enregistrer SA propre question sans réponse. L'admin a accès à tout (claim app_metadata, comme le reste de l'app).
--   • Les fonctions de recherche ne sont appelables que par service_role (pas par anon / authenticated).
-- =====================================================================

-- 0) pgvector (disponible sur Supabase). Dimension 768 = Gemini « gemini-embedding-001 » en outputDimensionality 768.
create extension if not exists vector with schema extensions;

-- 1) Utilitaire RLS : l'utilisateur connecté est-il admin ? (même règle que le serveur : app_metadata.is_admin / role)
create or replace function public.rv_is_admin()
returns boolean
language sql stable
set search_path = public
as $$
  select coalesce((auth.jwt() -> 'app_metadata' ->> 'is_admin') = 'true', false)
      or coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'admin';
$$;

-- 2) Base de connaissances
create table if not exists public.ai_knowledge_base (
  id          uuid primary key default gen_random_uuid(),
  doc_id      uuid not null,                         -- regroupe tous les morceaux d'un même document
  title       text not null,                         -- titre du cours / du document
  content     text not null,                         -- le morceau de texte (≈ 900 caractères)
  chunk_index integer not null default 0,
  source_url  text,                                  -- lien vers le document d'origine (facultatif)
  embedding   extensions.vector(768),                -- NULL si le fournisseur d'embeddings était indisponible (la recherche plein texte prend le relais)
  tsv         tsvector generated always as (to_tsvector('french', coalesce(title, '') || ' ' || content)) stored,
  created_at  timestamptz not null default now()
);
create index if not exists ai_kb_doc_idx   on public.ai_knowledge_base (doc_id, chunk_index);
create index if not exists ai_kb_tsv_idx   on public.ai_knowledge_base using gin (tsv);
create index if not exists ai_kb_vec_idx   on public.ai_knowledge_base using hnsw (embedding extensions.vector_cosine_ops);

-- 3) Questions restées sans réponse
create table if not exists public.unanswered_questions (
  id          uuid primary key default gen_random_uuid(),
  question    text not null,
  user_id     uuid references auth.users(id) on delete set null,
  status      text not null default 'open' check (status in ('open', 'resolved')),
  created_at  timestamptz not null default now(),
  resolved_at timestamptz
);
create index if not exists unanswered_status_idx on public.unanswered_questions (status, created_at desc);

-- 4) RLS
alter table public.ai_knowledge_base    enable row level security;
alter table public.unanswered_questions enable row level security;

drop policy if exists kb_admin_all on public.ai_knowledge_base;
create policy kb_admin_all on public.ai_knowledge_base
  for all to authenticated using (public.rv_is_admin()) with check (public.rv_is_admin());

drop policy if exists uq_insert_own on public.unanswered_questions;
create policy uq_insert_own on public.unanswered_questions
  for insert to authenticated with check (user_id = auth.uid());

drop policy if exists uq_admin_all on public.unanswered_questions;
create policy uq_admin_all on public.unanswered_questions
  for all to authenticated using (public.rv_is_admin()) with check (public.rv_is_admin());

revoke all on public.ai_knowledge_base    from anon;
revoke all on public.unanswered_questions from anon;

-- 5) Recherche vectorielle (similarité cosinus ; 1 = identique)
create or replace function public.kb_match(
  query_embedding extensions.vector(768),
  match_count     integer default 5,
  min_similarity  double precision default 0.6
)
returns table (id uuid, title text, content text, source_url text, similarity double precision)
language sql stable
set search_path = public, extensions
as $$
  select k.id, k.title, k.content, k.source_url,
         1 - (k.embedding <=> query_embedding) as similarity
  from public.ai_knowledge_base k
  where k.embedding is not null
    and 1 - (k.embedding <=> query_embedding) >= min_similarity
  order by k.embedding <=> query_embedding
  limit least(greatest(match_count, 1), 20);
$$;

-- 6) Recherche plein texte (repli si les embeddings sont indisponibles). query_text : « mot1 | mot2 | mot3 » déjà nettoyé par le serveur.
create or replace function public.kb_search_fts(query_text text, match_count integer default 5)
returns table (id uuid, title text, content text, source_url text, rank real)
language sql stable
set search_path = public
as $$
  select k.id, k.title, k.content, k.source_url, ts_rank_cd(k.tsv, q) as rank
  from public.ai_knowledge_base k, to_tsquery('french', query_text) q
  where k.tsv @@ q
  order by rank desc
  limit least(greatest(match_count, 1), 20);
$$;

-- Seul le serveur (service_role) peut appeler ces fonctions
revoke execute on function public.kb_match(extensions.vector, integer, double precision) from public, anon, authenticated;
revoke execute on function public.kb_search_fts(text, integer)                           from public, anon, authenticated;
grant  execute on function public.kb_match(extensions.vector, integer, double precision) to service_role;
grant  execute on function public.kb_search_fts(text, integer)                           to service_role;

-- 7) Routage IA : la tâche « rag_tutor » utilise Gemini puis Groq (modifiable dans Admin > Intelligence Artificielle)
insert into public.ai_task_routing (task_name, primary_provider, secondary_provider) values
  ('rag_tutor', 'gemini', 'groq')
on conflict (task_name) do nothing;
