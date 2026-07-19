import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { askKitQuestion } from "@/lib/study-kit.functions";
import { MessagesSquare, Send, ExternalLink, Loader2 } from "lucide-react";

function fmt(sec: number) {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r.toString().padStart(2, "0")}`;
}

interface Msg {
  q: string;
  answer: string;
  confident: boolean;
  citations: { position: number; start_sec: number; end_sec: number; text: string }[];
  videoId: string | null;
}

export function KitQnA({ kitId }: { kitId: string }) {
  const [question, setQuestion] = useState("");
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const m = useMutation({
    mutationFn: (q: string) => askKitQuestion({ data: { kitId, question: q } }),
    onSuccess: (res, q) => {
      setMsgs((prev) => [
        ...prev,
        {
          q,
          answer: res.answer,
          confident: res.confident ?? true,
          citations: res.citations ?? [],
          videoId: res.videoId ?? null,
        },
      ]);
      setQuestion("");
    },
  });

  const suggestions = [
    "Summarise the key idea in 3 lines",
    "What formulas were mentioned?",
    "Give me an easy example",
  ];

  return (
    <Card className="p-6">
      <div className="flex items-center gap-2">
        <MessagesSquare className="h-4 w-4 text-primary" />
        <h2 className="text-lg font-semibold">Ask this video</h2>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        Ask any doubt — answers are grounded in the transcript with jump-to-timestamp citations.
      </p>

      <div className="mt-4 grid gap-3">
        {msgs.map((msg, i) => (
          <div key={i} className="rounded-lg border border-border/60 bg-muted/30 p-3">
            <p className="text-xs font-medium text-muted-foreground">You asked</p>
            <p className="text-sm">{msg.q}</p>
            <p className="mt-2 text-xs font-medium text-muted-foreground">
              Answer {msg.confident ? "" : "(low confidence — transcript may not cover this)"}
            </p>
            <p className="whitespace-pre-wrap text-sm leading-relaxed">{msg.answer}</p>
            {msg.citations.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {msg.citations.map((c) => {
                  const href = msg.videoId
                    ? `https://youtu.be/${msg.videoId}?t=${c.start_sec}`
                    : undefined;
                  const chip = (
                    <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] text-primary">
                      <ExternalLink className="h-3 w-3" />
                      [{c.position}] {fmt(c.start_sec)}
                    </span>
                  );
                  return href ? (
                    <a
                      key={c.position}
                      href={href}
                      target="_blank"
                      rel="noreferrer"
                      title={c.text}
                      className="hover:opacity-80"
                    >
                      {chip}
                    </a>
                  ) : (
                    <span key={c.position} title={c.text}>{chip}</span>
                  );
                })}
              </div>
            )}
          </div>
        ))}
      </div>

      {msgs.length === 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {suggestions.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => m.mutate(s)}
              disabled={m.isPending}
              className="rounded-full border border-border/60 px-3 py-1 text-xs text-muted-foreground hover:border-primary/60 hover:text-foreground disabled:opacity-50"
            >
              {s}
            </button>
          ))}
        </div>
      )}

      <form
        className="mt-4 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const q = question.trim();
          if (!q || m.isPending) return;
          m.mutate(q);
        }}
      >
        <Input
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask a question about this video…"
          disabled={m.isPending}
        />
        <Button type="submit" disabled={m.isPending || !question.trim()}>
          {m.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
        </Button>
      </form>
      {m.isError && (
        <p className="mt-2 text-xs text-destructive">
          {m.error instanceof Error ? m.error.message : "Something went wrong. Try again."}
        </p>
      )}
    </Card>
  );
}
