-- =====================================================================
-- RÉVISIO — Assistant IA : routage de la tâche « rag_rewrite » (reformulation des questions de suivi)
-- FACULTATIF : sans cette ligne, la reformulation utilise le fournisseur IA principal (is_primary).
-- Avec elle : Gemini d'abord, puis Groq (modifiable ensuite dans Admin > Intelligence Artificielle).
-- Idempotent.
-- =====================================================================
insert into public.ai_task_routing (task_name, primary_provider, secondary_provider) values
  ('rag_rewrite', 'gemini', 'groq')
on conflict (task_name) do nothing;
