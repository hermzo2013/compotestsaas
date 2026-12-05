-- =====================================================================
-- RÉVISIO — Assistant IA : RECHERCHE HYBRIDE (vectoriel + plein texte, fusion RRF)
-- À exécuter APRÈS supabase-ai-tutor.sql (idempotent). Ne supprime rien : kb_match / kb_search_fts restent disponibles.
--
-- match_knowledge_base(query_text, query_embedding, match_count, min_similarity, rrf_k, candidate_count)
--   A. Vectoriel : les `candidate_count` passages les plus proches (similarité cosinus ≥ min_similarity).
--   B. Plein texte français : plainto_tsquery('french', texte) — les mots sont combinés en OU (et non ET) pour qu'une question
--      entière retrouve des passages même si tous ses mots n'y figurent pas ; ts_rank_cd classe par pertinence.
--      Un terme exact (« natrémie », « chapitre 3 ») est donc retrouvé même quand la similarité sémantique est faible.
--   C. Fusion RRF : score(passage) = 1/(rrf_k + rang_vectoriel) + 1/(rrf_k + rang_plein_texte)   (rrf_k = 60 : valeur classique).
--   Si query_embedding est NULL (embeddings indisponibles), seule la branche plein texte est utilisée.
-- Remarque : l'index plein texte (colonne tsv) couvre le titre ET le contenu du passage.
-- =====================================================================
create or replace function public.match_knowledge_base(
  query_text       text,
  query_embedding  extensions.vector(768) default null,
  match_count      integer default 10,
  min_similarity   double precision default 0.5,
  rrf_k            integer default 60,
  candidate_count  integer default 20
)
returns table (
  id uuid, doc_id uuid, title text, content text, source_url text, chunk_index integer,
  similarity double precision, fts_rank real, rrf_score double precision
)
language sql stable
set search_path = public, extensions
as $$
  with q as (
    -- « mot1 & mot2 » → « mot1 | mot2 » ; NULL si la question ne contient que des mots vides
    select nullif(plainto_tsquery('french', coalesce(query_text, ''))::text, '') as t
  ),
  tsq as (
    select case when t is null then null else replace(t, ' & ', ' | ')::tsquery end as tq from q
  ),
  vec as (
    select k.id,
           1 - (k.embedding <=> query_embedding) as sim,
           row_number() over (order by k.embedding <=> query_embedding) as rnk
    from public.ai_knowledge_base k
    where query_embedding is not null
      and k.embedding is not null
      and 1 - (k.embedding <=> query_embedding) >= min_similarity
    order by k.embedding <=> query_embedding
    limit greatest(candidate_count, 1)
  ),
  fts as (
    select k.id,
           ts_rank_cd(k.tsv, tsq.tq) as rk,
           row_number() over (order by ts_rank_cd(k.tsv, tsq.tq) desc) as rnk
    from public.ai_knowledge_base k, tsq
    where tsq.tq is not null and k.tsv @@ tsq.tq
    order by ts_rank_cd(k.tsv, tsq.tq) desc
    limit greatest(candidate_count, 1)
  ),
  fused as (
    select coalesce(v.id, f.id) as id,
           v.sim, f.rk,
           coalesce(1.0 / (rrf_k + v.rnk), 0) + coalesce(1.0 / (rrf_k + f.rnk), 0) as score
    from vec v full outer join fts f on f.id = v.id
  )
  select k.id, k.doc_id, k.title, k.content, k.source_url, k.chunk_index,
         fu.sim::double precision, fu.rk::real, fu.score::double precision
  from fused fu
  join public.ai_knowledge_base k on k.id = fu.id
  order by fu.score desc
  limit least(greatest(match_count, 1), 50);
$$;

-- Seul le serveur (service_role) peut l'appeler
revoke execute on function public.match_knowledge_base(text, extensions.vector, integer, double precision, integer, integer) from public, anon, authenticated;
grant  execute on function public.match_knowledge_base(text, extensions.vector, integer, double precision, integer, integer) to service_role;

-- Test rapide (remplace par un terme présent dans un de tes cours ; sans vecteur = plein texte seul) :
--   select title, left(content, 80), fts_rank, rrf_score from public.match_knowledge_base('natrémie', null, 5);
