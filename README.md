# QuizForge — AI-Powered Learning Platform

QuizForge turns any YouTube video, playlist, or channel into a complete study kit:
structured notes, flashcards with spaced repetition, an AI quiz generator, a
grounded Q&A tutor with jump-to-timestamp citations, and a personal study
planner with a Pomodoro timer.

Built as a full-stack TypeScript app for learners who want to convert passive
watching into active, exam-ready practice.

---

## Features

- **YouTube ingestion** — Paste any `youtu.be`, `watch`, `shorts`, `embed`,
  `live`, playlist, or `@channel` link. The pipeline normalizes the URL,
  resolves channels/playlists to the latest captioned video, and fetches
  captions across JSON3, SRV1/3, XML, SRT, and WebVTT formats with drift-
  corrected timestamp alignment.
- **AI notes generator** — Streams a structured markdown summary from the
  transcript with headings, bullets, and key concepts.
- **Flashcards + SM-2 SRS** — Auto-generated Q/A cards scheduled with the
  SuperMemo-2 spaced repetition algorithm.
- **Quiz builder** — Generates MCQ / true-false / short-answer questions,
  auto-grades attempts, and tracks history + accuracy.
- **Grounded Q&A tutor** — Retrieval-augmented answers over transcript chunks
  stored as `pgvector` embeddings, with citation chips that deep-link into the
  original video at the exact timestamp.
- **Study planner** — Break a topic into a multi-day plan with a built-in
  Pomodoro timer.
- **Exports** — Download notes and flashcards as properly typeset PDF, or
  notes as Markdown.
- **Auth + persistence** — Email/password + Google OAuth, per-user library,
  RLS-protected data.

---

## Architecture

```text
              ┌────────────────────────────────────────┐
              │              Browser (SPA)             │
              │   React 19 + TanStack Router + Query   │
              │   Tailwind v4 + shadcn/ui + framer     │
              └───────────┬───────────────┬────────────┘
                          │ RPC           │ auth
                (createServerFn)     (JWT bearer)
                          │               │
              ┌───────────▼───────────────▼────────────┐
              │      TanStack Start SSR (Edge)         │
              │  Server functions · /api routes · SSR  │
              │  - youtube.server.ts (transcript)      │
              │  - study-kit.functions.ts (AI + RAG)   │
              │  - quiz / planner / srs functions      │
              └───────────┬───────────────┬────────────┘
                          │               │
              ┌───────────▼──────┐   ┌────▼──────────────┐
              │  Postgres +      │   │  AI Gateway        │
              │  pgvector        │   │  chat + embeddings │
              │  RLS policies    │   │  (OpenAI-compat)   │
              │  Auth (JWT)      │   └────────────────────┘
              └──────────────────┘
```

**Layers**

| Layer | Tech |
| --- | --- |
| Framework | TanStack Start v1 (React 19, Vite 7) |
| Styling | Tailwind CSS v4, shadcn/ui, framer-motion |
| Data / auth | Postgres + pgvector, Row Level Security, JWT auth |
| Server logic | `createServerFn` (typed RPC) + `createFileRoute` server handlers |
| AI | OpenAI-compatible gateway — chat + `text-embedding-3-small` (1536-d) |
| Transcripts | Custom fetch pipeline (iOS InnerTube fallback, multi-format parsers) |
| PDF | `jspdf` + `jspdf-autotable` |
| Tests | Vitest (URL normalization, caption parsers, timestamp alignment) |

**Key server modules**

- `src/lib/youtube.server.ts` — URL normalization, InnerTube resolution,
  caption parsing (JSON3 / SRV1 / SRV3 / XML / SRT / VTT), drift correction,
  in-memory TTL cache.
- `src/lib/study-kit.functions.ts` — kit creation, chunking, embedding,
  retrieval-augmented Q&A.
- `src/lib/quiz.functions.ts`, `srs.functions.ts`, `planner.functions.ts` —
  quiz generation/grading, SM-2 scheduling, planner CRUD.
- `src/lib/embeddings.server.ts` — batched embeddings with a per-isolate cache.

**Database (public schema, RLS on all tables)**

`profiles`, `study_kits`, `kit_chunks (vector 1536)`, `flashcards`,
`quiz_attempts`, `quizzes`, `quiz_questions`, `plans`, `plan_tasks`,
`user_roles` (+ `has_role` security-definer function).

---

## Getting Started (run locally)

### Prerequisites

- **Bun** ≥ 1.1 (or Node ≥ 20 + npm — bun is recommended)
- A Postgres 15+ database with the `pgvector` extension available
- An OpenAI-compatible chat + embeddings endpoint (any provider that speaks
  `/v1/chat/completions` and `/v1/embeddings`)

### 1. Clone and install

```bash
git clone <your-repo-url> quizforge
cd quizforge
bun install
```

### 2. Environment variables

Create a `.env` file in the project root:

```env
# Public (client + server)
VITE_SUPABASE_URL=https://<your-project>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=<publishable-anon-key>
VITE_SUPABASE_PROJECT_ID=<project-id>

# Server-only
SUPABASE_URL=https://<your-project>.supabase.co
SUPABASE_PUBLISHABLE_KEY=<publishable-anon-key>
SUPABASE_SERVICE_ROLE_KEY=<service-role-key>

# AI gateway (OpenAI-compatible)
LOVABLE_API_KEY=<your-ai-gateway-key>
```

> Any OpenAI-compatible provider works — swap the base URL in
> `src/lib/ai-gateway.server.ts` and `src/lib/embeddings.server.ts` if you're
> not using the default gateway.

### 3. Apply the database schema

Run every SQL file in `supabase/migrations/` against your Postgres database
in filename order. From `psql`:

```bash
for f in supabase/migrations/*.sql; do
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f "$f";
done
```

This creates all tables, enables `pgvector`, sets up RLS policies, GRANTs, and
seeds a demo quiz.

### 4. Run the dev server

```bash
bun run dev
```

Open **http://localhost:8080**, sign up, paste a YouTube link, and generate
your first study kit.

### 5. Tests

```bash
bunx vitest run
```

Covers URL normalization, all caption parsers, and timestamp drift correction.

### 6. Production build

```bash
bun run build      # emits an edge-ready SSR bundle
bun run start      # serves the production build
```

Deploy the bundle to any edge/serverless host that supports the Web fetch API
(Cloudflare Workers, Vercel Edge, Netlify Edge, Deno Deploy).

---

## Project Structure

```text
src/
├── routes/                   # File-based routes (TanStack Router)
│   ├── __root.tsx            # HTML shell + head metadata
│   ├── index.tsx             # Landing page
│   ├── auth.tsx              # Sign in / up
│   ├── _authenticated.*.tsx  # Gated app (dashboard, study, kit, quiz, planner…)
│   └── api/                  # HTTP route handlers (public APIs / webhooks)
├── components/               # UI: KitQnA, Pomodoro, MarkdownNotes, Header…
├── lib/
│   ├── youtube.server.ts     # Caption pipeline + tests
│   ├── study-kit.functions.ts
│   ├── quiz.functions.ts
│   ├── srs.core.ts / srs.functions.ts
│   ├── planner.functions.ts
│   ├── embeddings.server.ts
│   └── ai-gateway.server.ts
├── integrations/supabase/    # Generated DB client + auth middleware
├── hooks/                    # use-auth, use-mobile
└── styles.css                # Tailwind v4 tokens
supabase/migrations/          # SQL schema + seed
```

---

Made with love by C R RENUKA

FINAL YEAR BE CSE STUDENT
