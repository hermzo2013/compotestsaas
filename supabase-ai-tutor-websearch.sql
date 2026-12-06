-- =====================================================================
-- RÉVISIO — Assistant IA : interrupteur « recherche web de secours » (Admin > 📚 Cours IA)
-- FACULTATIF mais nécessaire pour pouvoir désactiver la recherche web depuis l'interface.
-- Sans cette colonne : la recherche web est ACTIVE (désactivable seulement avec la variable d'environnement WEB_FALLBACK=off).
-- Idempotent. La table ai_settings n'est accessible que par le serveur (RLS verrouillée dans ai_engine.sql).
-- =====================================================================
alter table public.ai_settings add column if not exists web_search_enabled boolean not null default true;
