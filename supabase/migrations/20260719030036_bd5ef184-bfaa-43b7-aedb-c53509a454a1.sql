REVOKE EXECUTE ON FUNCTION public.match_kit_chunks(uuid, vector, int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.match_kit_chunks(uuid, vector, int) TO service_role;