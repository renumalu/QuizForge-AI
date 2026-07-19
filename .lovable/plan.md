
## Goal

Recreate the QuizForge app (from the linked GitHub repo) in this empty Lovable project under the name **QuizForge**, then fix the YouTube feature that currently errors with *"YouTube connection is blocked / YouTube refused to connect"*.

## What "rebuild fully" means here

The source repo is a TanStack Start app with the same stack this template uses (TanStack Start + Tailwind + Supabase/Lovable Cloud + Lovable AI Gateway). The plan is to port it 1:1, not redesign it.

Ported surfaces:
- Routes: `/`, `/auth`, `/quizzes`, `/quiz/$quizId`, `/sitemap.xml`, and the `_authenticated` subtree (`dashboard`, `history`, `library`, `review`, `study`, `planner`, `plan/$planId`, `kit/$kitId`, `attempt/$attemptId`, `quizzes/new`).
- Components: `Header`, `Footer`, `BackButton`, `ThemeToggle`, `Pomodoro`, `MarkdownNotes`, `KitQnA`, plus the shadcn `ui/` set (already present here).
- Server logic (`createServerFn` in `src/lib/*.functions.ts`): study kits (YouTube + text), quiz generation, planner, Q&A with embeddings, quiz attempts/history.
- Backend: enable Lovable Cloud and re-apply the 6 migrations from `supabase/migrations/` (auth profile, user_roles + `has_role`, kits + chunks + embeddings via pgvector, quizzes/questions/attempts, planner, `match_kit_chunks` RPC). Grants + RLS included per the original.
- Root metadata: title/description/OG updated to "QuizForge — AI-Powered Learning Platform" in `src/routes/__root.tsx`; replace the placeholder `src/routes/index.tsx` with the QuizForge landing page.

## YouTube feature — root cause of the current failure

The original app fetches captions server-side with the `youtube-transcript` npm package. On the Cloudflare Workers runtime that Lovable server functions run on, YouTube's `timedtext` endpoint often returns 403/blocks the request from datacenter IPs, and some transports the package uses don't work under `workerd`. That surfaces to the user as *"YouTube connection is blocked / refused to connect"*.

Fix (applied while porting `src/lib/youtube.server.ts`):

1. Drop the `youtube-transcript` dependency and fetch captions directly with `fetch()` from the server function, so we control headers.
2. Send a real browser `User-Agent`, `Accept-Language: en-US,en;q=0.9`, and `Referer: https://www.youtube.com/` on every request. This alone resolves the majority of the 403s.
3. Two-step transcript strategy, each attempted in order and any one succeeding is enough:
   - a. `GET https://www.youtube.com/watch?v=<id>` → parse `ytInitialPlayerResponse` → read `captions.playerCaptionsTracklistRenderer.captionTracks[]` → pick preferred language (English, else first available, else auto-generated ASR) → fetch that `baseUrl` with `&fmt=json3` and parse events into `{ text, offset, duration }` chunks.
   - b. Fallback: `GET https://video.google.com/timedtext?lang=en&v=<id>` (and `lang=en-US`, then no-lang) and parse the XML.
4. Clear, user-facing error mapping (kept from the original `TranscriptError` shape): `bad_url`, `no_captions`, `network`, `blocked`. The UI already handles these codes.
5. Cache successful transcripts in-memory (the existing `TTLCache` in `cache.server.ts`) for 6h keyed by video ID, so retries during the same session don't re-hit YouTube.
6. Keep the existing rate-limit on `generateKitFromYouTube` (transcript + LLM is expensive).

No iframe embedding is added — the app never embedded the video player; the misleading "refused to connect" wording was coming from the transcript fetch failing. If we later want a preview thumbnail, `https://img.youtube.com/vi/<id>/hqdefault.jpg` works without any embed.

## Delivery order

1. Enable Lovable Cloud, then run the 6 migrations (schema + RLS + grants + `has_role` + `match_kit_chunks`).
2. Port shared code: `src/integrations/supabase/*`, `src/lib/*` (utils, cache, embeddings, rate-limit, **rewritten** `youtube.server.ts`, all `*.functions.ts`).
3. Port components and routes; replace the placeholder `index.tsx` and update `__root.tsx` metadata to QuizForge.
4. Verify: build passes, `/` renders the QuizForge landing page, sign-up + email login work, generating a kit from a known-captioned YouTube URL (e.g. a TED talk) succeeds end-to-end and Q&A returns answers.

## Technical notes

- `LOVABLE_API_KEY` is auto-provisioned; used for chat (`google/gemini-3-flash-preview` by default in the original) and embeddings (`openai/text-embedding-3-small`, 1536-dim, matches the `vector(1536)` column).
- No new external API keys are required. YouTube transcript fetching uses public endpoints — no key.
- Everything YouTube-related stays inside `createServerFn` handlers; no client-side calls to youtube.com, so no CORS/X-Frame surface for the browser.
- Google/social sign-in is not enabled unless you ask — the original uses email/password auth, which we'll keep.

## Out of scope

- Visual redesign — this ports the existing look/feel.
- New features beyond what the repo has.
- Importing your original project's live data (kits, attempts) — this is a fresh backend as you chose.
