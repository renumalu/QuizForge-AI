import { createFileRoute } from "@tanstack/react-router";

/**
 * Transcribe an audio blob via Lovable AI Gateway.
 * Auth: uses the caller's Supabase bearer token to gate access to authenticated users only.
 */
export const Route = createFileRoute("/api/transcribe")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const authHeader = request.headers.get("authorization") ?? "";
        if (!authHeader.startsWith("Bearer ")) {
          return new Response("Unauthorized", { status: 401 });
        }
        // Verify the Supabase user token.
        try {
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const { data: claim } = await supabaseAdmin.auth.getClaims(authHeader.slice(7));
          if (!claim?.claims?.sub) return new Response("Unauthorized", { status: 401 });
        } catch {
          return new Response("Unauthorized", { status: 401 });
        }

        const key = process.env.LOVABLE_API_KEY;
        if (!key) return new Response("AI not configured", { status: 500 });

        const inbound = await request.formData();
        const file = inbound.get("file");
        if (!(file instanceof Blob)) {
          return Response.json({ error: "Missing audio file" }, { status: 400 });
        }
        if (file.size < 1024) {
          return Response.json({ error: "Recording is too short — try again." }, { status: 400 });
        }
        if (file.size > 20 * 1024 * 1024) {
          return Response.json({ error: "Recording is too large (max 20 MB)." }, { status: 413 });
        }

        const upstream = new FormData();
        upstream.append("model", "openai/gpt-4o-mini-transcribe");
        upstream.append("file", file, "answer.wav");

        const res = await fetch("https://ai.gateway.lovable.dev/v1/audio/transcriptions", {
          method: "POST",
          headers: { Authorization: `Bearer ${key}` },
          body: upstream,
        });

        if (!res.ok) {
          const errText = await res.text().catch(() => "");
          if (res.status === 429) {
            return Response.json({ error: "Rate limited — wait a moment and try again." }, { status: 429 });
          }
          if (res.status === 402) {
            return Response.json({ error: "AI credits exhausted. Ask the admin to top up." }, { status: 402 });
          }
          return Response.json(
            { error: `Transcription failed (${res.status}). ${errText.slice(0, 200)}` },
            { status: 502 },
          );
        }

        const json = (await res.json()) as { text?: string };
        return Response.json({ text: (json.text ?? "").trim() });
      },
    },
  },
});
