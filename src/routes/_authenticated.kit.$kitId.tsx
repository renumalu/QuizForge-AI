import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { Header } from "@/components/Header";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { getStudyKit } from "@/lib/study-kit.functions";
import { Download, ExternalLink, RotateCw, FileText, Brain, Mic } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { KitQnA } from "@/components/KitQnA";
import { MarkdownNotes } from "@/components/MarkdownNotes";
import { BackButton } from "@/components/BackButton";

export const Route = createFileRoute("/_authenticated/kit/$kitId")({
  component: KitPage,
});

function safeName(s: string) {
  return s.replace(/[^a-z0-9]+/gi, "-").toLowerCase().replace(/^-+|-+$/g, "") || "study-kit";
}

function extractYouTubeId(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    if (u.hostname.includes("youtu.be")) {
      const id = u.pathname.slice(1).split("/")[0];
      return id?.length === 11 ? id : null;
    }
    if (u.hostname.includes("youtube.com")) {
      const v = u.searchParams.get("v");
      if (v && v.length === 11) return v;
      const parts = u.pathname.split("/").filter(Boolean);
      const idx = parts.findIndex((p) => ["shorts", "embed", "v", "live"].includes(p));
      if (idx >= 0 && parts[idx + 1]?.length === 11) return parts[idx + 1];
    }
  } catch {
    /* ignore */
  }
  return null;
}




function KitPage() {
  const { kitId } = Route.useParams();
  const { user } = useAuth();
  const fetchStudyKit = useServerFn(getStudyKit);
  const { data, isLoading, error } = useQuery({
    queryKey: ["kit", kitId],
    queryFn: () => fetchStudyKit({ data: { kitId } }),
  });
  const [flipped, setFlipped] = useState<Record<string, boolean>>({});

  if (isLoading) {
    return (
      <>
        <Header />
        <div className="mx-auto max-w-4xl px-4 py-10 text-sm text-muted-foreground">Loading kit…</div>
      </>
    );
  }
  if (error || !data) {
    return (
      <>
        <Header />
        <div className="mx-auto max-w-4xl px-4 py-10">
          <Card className="p-6 text-sm">
            {error instanceof Error ? error.message : "Kit unavailable."}
          </Card>
        </div>
      </>
    );
  }

  function downloadBlob(blob: Blob, filename: string) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  function downloadMarkdown() {
    if (!data) return;
    const blob = new Blob([`# ${data.kit.title}\n\n${data.kit.summary_md}`], { type: "text/markdown" });
    downloadBlob(blob, `${safeName(data.kit.title)}.md`);
  }

  async function downloadNotesPdf() {
    if (!data) return;
    const { jsPDF } = await import("jspdf");
    const doc = new jsPDF({ unit: "pt", format: "a4" });
    const margin = 56;
    const width = doc.internal.pageSize.getWidth() - margin * 2;
    const pageH = doc.internal.pageSize.getHeight();
    let y = margin;

    const ensureSpace = (needed: number) => {
      if (y + needed > pageH - margin) {
        doc.addPage();
        y = margin;
      }
    };
    const writeLines = (
      text: string,
      opts: { font?: "bold" | "normal"; size?: number; lh?: number; indent?: number } = {},
    ) => {
      const { font = "normal", size = 11, lh = 1.45, indent = 0 } = opts;
      doc.setFont("helvetica", font);
      doc.setFontSize(size);
      const lines = doc.splitTextToSize(text, width - indent);
      const lineH = size * lh;
      for (const line of lines) {
        ensureSpace(lineH);
        doc.text(line, margin + indent, y);
        y += lineH;
      }
    };

    writeLines(data.kit.title, { font: "bold", size: 20, lh: 1.3 });
    y += 6;

    if (data.kit.source_url) {
      doc.setTextColor(120);
      writeLines(`Source: ${data.kit.source_url}`, { size: 9 });
      doc.setTextColor(0);
      y += 8;
    } else {
      y += 4;
    }

    const rawLines = data.kit.summary_md.replace(/\r\n/g, "\n").split("\n");
    let paraBuf: string[] = [];
    const flushPara = () => {
      const text = paraBuf.join(" ").replace(/\s+/g, " ").trim();
      paraBuf = [];
      if (!text) return;
      writeLines(text, { size: 11 });
      y += 6;
    };

    for (const raw of rawLines) {
      const line = raw
        .replace(/`([^`]+)`/g, "$1")
        .replace(/\*\*([^*]+)\*\*/g, "$1")
        .replace(/\*([^*]+)\*/g, "$1");
      const trimmed = line.trim();
      if (!trimmed) {
        flushPara();
        continue;
      }
      const heading = trimmed.match(/^(#{1,6})\s+(.+)$/);
      if (heading) {
        flushPara();
        y += 6;
        const level = heading[1].length;
        const size = level <= 1 ? 15 : level === 2 ? 13 : 12;
        writeLines(heading[2], { font: "bold", size, lh: 1.35 });
        y += 4;
        continue;
      }
      const bullet = trimmed.match(/^[-*•]\s+(.+)$/);
      if (bullet) {
        flushPara();
        const size = 11;
        const lineH = size * 1.45;
        const wrapped = doc.splitTextToSize(bullet[1], width - 18);
        ensureSpace(lineH);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(size);
        doc.text("•", margin + 4, y);
        for (let i = 0; i < wrapped.length; i++) {
          if (i > 0) ensureSpace(lineH);
          doc.text(wrapped[i], margin + 18, y);
          y += lineH;
        }
        continue;
      }
      const numbered = trimmed.match(/^(\d+)[.)]\s+(.+)$/);
      if (numbered) {
        flushPara();
        const size = 11;
        const lineH = size * 1.45;
        const label = `${numbered[1]}.`;
        const wrapped = doc.splitTextToSize(numbered[2], width - 24);
        ensureSpace(lineH);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(size);
        doc.text(label, margin + 2, y);
        for (let i = 0; i < wrapped.length; i++) {
          if (i > 0) ensureSpace(lineH);
          doc.text(wrapped[i], margin + 24, y);
          y += lineH;
        }
        continue;
      }
      paraBuf.push(trimmed);
    }
    flushPara();

    const pageCount = doc.getNumberOfPages();
    for (let i = 1; i <= pageCount; i++) {
      doc.setPage(i);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
      doc.setTextColor(150);
      doc.text(`${i} / ${pageCount}`, doc.internal.pageSize.getWidth() - margin, pageH - 20, {
        align: "right",
      });
      doc.setTextColor(0);
    }

    doc.save(`${safeName(data.kit.title)}-notes.pdf`);
  }


  async function downloadFlashcardsPdf() {
    if (!data || !data.cards.length) return;
    const { jsPDF } = await import("jspdf");
    const autoTable = (await import("jspdf-autotable")).default;
    const doc = new jsPDF({ unit: "pt", format: "a4" });
    doc.setFont("helvetica", "bold");
    doc.setFontSize(16);
    doc.text(`${data.kit.title} — Flashcards`, 40, 48);
    autoTable(doc, {
      startY: 68,
      head: [["#", "Question", "Answer"]],
      body: data.cards.map((c, i) => [String(i + 1), c.front, c.back]),
      styles: { fontSize: 10, cellPadding: 6, valign: "top" },
      headStyles: { fillColor: [37, 99, 235] },
      columnStyles: { 0: { cellWidth: 28 }, 1: { cellWidth: 220 } },
    });
    doc.save(`${safeName(data.kit.title)}-flashcards.pdf`);
  }

  return (
    <>
      <Header />
      <div className="mx-auto max-w-4xl px-4 py-8">
        <BackButton fallback="/study" />

        <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">{data.kit.title}</h1>
            {(() => {
              const vid = (data.kit as any).video_id || extractYouTubeId(data.kit.source_url);
              const href = vid ? `https://www.youtube.com/watch?v=${vid}` : data.kit.source_url;
              if (!href) return null;
              return (
                <a
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-1 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                >
                  <ExternalLink className="h-3 w-3" /> Open source video on YouTube
                </a>
              );
            })()}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={downloadNotesPdf}>
              <FileText className="mr-2 h-4 w-4" /> Notes PDF
            </Button>
            <Button variant="outline" size="sm" onClick={downloadMarkdown}>
              <Download className="mr-2 h-4 w-4" /> Markdown
            </Button>
            {data.cards.length > 0 && (
              <Button variant="outline" size="sm" onClick={downloadFlashcardsPdf}>
                <FileText className="mr-2 h-4 w-4" /> Flashcards PDF
              </Button>
            )}
            {user && data.cards.length > 0 && (
              <Button asChild size="sm">
                <Link to="/review" search={{ kitId: kitId }}>
                  <Brain className="mr-2 h-4 w-4" /> Review with SRS
                </Link>
              </Button>
            )}
            {data.quizId && (
              <Button asChild size="sm">
                <Link to="/quiz/$quizId" params={{ quizId: data.quizId }}>
                  Take the quiz
                </Link>
              </Button>
            )}
            {user && (
              <Button asChild size="sm" className="bg-gradient-to-r from-primary to-purple-500 hover:opacity-90">
                <Link to="/viva/$kitId" params={{ kitId: kitId }}>
                  <Mic className="mr-2 h-4 w-4" /> Start Viva
                </Link>
              </Button>
            )}
          </div>
        </div>

        {(() => {
          const ytId = (data.kit as any).video_id || extractYouTubeId(data.kit.source_url);
          if (!ytId || !/^[a-zA-Z0-9_-]{11}$/.test(ytId)) return null;
          const watchUrl = `https://www.youtube.com/watch?v=${ytId}`;
          const thumb = `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`;
          return (
            <Card className="mb-6 overflow-hidden p-0">
              <a
                href={watchUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="group relative block aspect-video w-full"
                aria-label="Play video on YouTube"
              >
                <img
                  src={thumb}
                  alt={data.kit.title}
                  className="absolute inset-0 h-full w-full object-cover"
                  loading="lazy"
                />
                <span className="absolute inset-0 bg-black/30 transition group-hover:bg-black/40" />
                <span className="absolute inset-0 flex items-center justify-center">
                  <span className="flex h-16 w-24 items-center justify-center rounded-xl bg-red-600 text-white shadow-lg transition group-hover:scale-105">
                    <svg viewBox="0 0 24 24" fill="currentColor" className="h-8 w-8">
                      <path d="M8 5v14l11-7z" />
                    </svg>
                  </span>
                </span>
                <span className="absolute bottom-3 right-3 inline-flex items-center gap-1 rounded-full bg-black/70 px-3 py-1 text-xs text-white">
                  <ExternalLink className="h-3 w-3" /> Watch on YouTube
                </span>
              </a>
            </Card>
          );
        })()}


        <Card className="p-6">
          <h2 className="text-lg font-semibold">AI-generated notes</h2>
          <div className="mt-3">
            <MarkdownNotes content={data.kit.summary_md} />
          </div>
        </Card>

        <div className="mt-6">
          <KitQnA kitId={kitId} />
        </div>


        {data.cards.length > 0 && (
          <>
            <h2 className="mt-8 mb-3 text-lg font-semibold">Flashcards ({data.cards.length})</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {data.cards.map((c) => (
                <button
                  key={c.id}
                  onClick={() => setFlipped((f) => ({ ...f, [c.id]: !f[c.id] }))}
                  className="group relative h-40 rounded-lg border border-border/60 bg-card p-5 text-left transition hover:border-primary/60"
                >
                  <div className="absolute right-3 top-3 text-xs text-muted-foreground">
                    <RotateCw className="h-3 w-3" />
                  </div>
                  <div className="flex h-full items-center justify-center text-center">
                    <p className="text-sm leading-relaxed">
                      {flipped[c.id] ? c.back : c.front}
                    </p>
                  </div>
                  <div className="absolute bottom-2 left-3 text-[10px] uppercase tracking-wide text-muted-foreground">
                    {flipped[c.id] ? "answer" : "question"}
                  </div>
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </>
  );
}
