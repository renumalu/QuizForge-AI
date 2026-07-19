import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useCallback, useEffect, useRef, useState } from "react";
import { Header } from "@/components/Header";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { BackButton } from "@/components/BackButton";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import { Mic, MicOff, Play, Loader2, Volume2, Download, RotateCw, CheckCircle2, XCircle, Keyboard, ShieldAlert, Info } from "lucide-react";
import { startVivaSession, submitVivaAnswer } from "@/lib/viva.functions";
import { supabase } from "@/integrations/supabase/client";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";

export const Route = createFileRoute("/_authenticated/viva/$kitId")({
  component: VivaPage,
});

interface Rubric {
  correctness: number;
  completeness: number;
  clarity: number;
}

interface Turn {
  index: number;
  difficulty: string;
  topic: string;
  question: string;
  answer?: string;
  score?: number;
  feedback?: string;
  correct_points?: string[];
  missed_points?: string[];
  evidence?: string[];
  rubric?: Rubric;
  wpm?: number;
  filler_count?: number;
}

interface Report {
  sessionId: string;
  kitTitle: string;
  finalScore: number;
  avgWpm: number;
  fillerCount: number;
  weakTopics: string[];
  strongTopics: string[];
  overallFeedback: string;
  turns: Turn[];
}

type MicPerm = "unknown" | "prompt" | "granted" | "denied" | "unsupported";

function encodeWav(chunks: Float32Array[], sampleRate: number): Blob {
  const total = chunks.reduce((s, c) => s + c.length, 0);
  const merged = new Float32Array(total);
  let off = 0;
  for (const c of chunks) { merged.set(c, off); off += c.length; }
  const buffer = new ArrayBuffer(44 + merged.length * 2);
  const view = new DataView(buffer);
  const writeStr = (o: number, s: string) => { for (let i = 0; i < s.length; i++) view.setUint8(o + i, s.charCodeAt(i)); };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + merged.length * 2, true);
  writeStr(8, "WAVE"); writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  writeStr(36, "data"); view.setUint32(40, merged.length * 2, true);
  let p = 44;
  for (let i = 0; i < merged.length; i++) {
    const s = Math.max(-1, Math.min(1, merged[i]));
    view.setInt16(p, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    p += 2;
  }
  return new Blob([buffer], { type: "audio/wav" });
}

function speak(text: string, onEnd?: () => void) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) { onEnd?.(); return; }
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.rate = 0.98; u.pitch = 1; u.volume = 1;
  const voices = window.speechSynthesis.getVoices();
  const preferred = voices.find((v) => /en-US|en-GB/i.test(v.lang) && /Google|Samantha|Daniel|Karen/i.test(v.name))
    ?? voices.find((v) => /en/i.test(v.lang));
  if (preferred) u.voice = preferred;
  u.onend = () => onEnd?.();
  u.onerror = () => onEnd?.();
  window.speechSynthesis.speak(u);
}

function difficultyColor(d: string) {
  if (d === "hard") return "bg-red-500/10 text-red-500 border-red-500/30";
  if (d === "medium") return "bg-amber-500/10 text-amber-500 border-amber-500/30";
  return "bg-emerald-500/10 text-emerald-500 border-emerald-500/30";
}

function scoreColor(s: number) {
  if (s >= 8) return "text-emerald-500";
  if (s >= 5) return "text-amber-500";
  return "text-red-500";
}

function VivaPage() {
  const { kitId } = Route.useParams();
  const navigate = useNavigate();
  const startFn = useServerFn(startVivaSession);
  const submitFn = useServerFn(submitVivaAnswer);

  const [phase, setPhase] = useState<"idle" | "asking" | "listening" | "recording" | "grading" | "done">("idle");
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [kitTitle, setKitTitle] = useState("");
  const [current, setCurrent] = useState<{ index: number; total: number; topic: string; difficulty: string; question: string } | null>(null);
  const [lastGrade, setLastGrade] = useState<Turn | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [micLevel, setMicLevel] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [micPerm, setMicPerm] = useState<MicPerm>("unknown");
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string>("");

  const recordingRef = useRef<{
    stream: MediaStream; ctx: AudioContext; processor: ScriptProcessorNode;
    source: MediaStreamAudioSourceNode; chunks: Float32Array[]; startedAt: number;
    analyser: AnalyserNode; rafId: number | null;
    voicedMs: number; lastTickAt: number; noiseFloor: number; calibrationSamples: number;
  } | null>(null);

  // Query mic permission state (Chrome/Edge/Opera).
  useEffect(() => {
    let cancelled = false;
    const nav = typeof navigator !== "undefined" ? navigator : null;
    if (!nav?.mediaDevices?.getUserMedia) { setMicPerm("unsupported"); return; }
    const perms = (nav as Navigator & { permissions?: { query: (d: { name: PermissionName }) => Promise<PermissionStatus> } }).permissions;
    if (!perms?.query) { setMicPerm("prompt"); return; }
    perms.query({ name: "microphone" as PermissionName })
      .then((status) => {
        if (cancelled) return;
        setMicPerm(status.state as MicPerm);
        status.onchange = () => setMicPerm(status.state as MicPerm);
      })
      .catch(() => setMicPerm("prompt"));
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.getVoices();
      window.speechSynthesis.onvoiceschanged = () => window.speechSynthesis.getVoices();
    }
    return () => { window.speechSynthesis?.cancel(); };
  }, []);

  useEffect(() => {
    if (phase !== "recording") return;
    const id = window.setInterval(() => {
      if (recordingRef.current) setElapsed(Date.now() - recordingRef.current.startedAt);
    }, 200);
    return () => window.clearInterval(id);
  }, [phase]);

  // Announce phase changes to screen readers.
  useEffect(() => {
    const map: Record<typeof phase, string> = {
      idle: "",
      asking: "AI is asking the question.",
      listening: "Ready. Press space or the record button to answer.",
      recording: "Recording your answer.",
      grading: "Grading your answer.",
      done: "Viva complete. Report is ready.",
    };
    setStatusMsg(map[phase]);
  }, [phase]);

  const askQuestion = useCallback((q: string) => {
    setPhase("asking");
    speak(q, () => setPhase("listening"));
  }, []);

  const startSession = useMutation({
    mutationFn: async () => startFn({ data: { kitId } }),
    onSuccess: (res) => {
      setSessionId(res.sessionId);
      setKitTitle(res.kitTitle);
      setCurrent({ index: res.index, total: res.total, topic: res.topic, difficulty: res.difficulty, question: res.question });
      setLastGrade(null); setError(null);
      askQuestion(res.question);
    },
    onError: (e: Error) => setError(e.message),
  });

  const startRecording = useCallback(async () => {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      setMicPerm("granted");
      const ctx = new AudioContext();
      const source = ctx.createMediaStreamSource(stream);
      const processor = ctx.createScriptProcessor(4096, 1, 1);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.5;
      const chunks: Float32Array[] = [];
      processor.onaudioprocess = (e) => chunks.push(new Float32Array(e.inputBuffer.getChannelData(0)));
      source.connect(analyser);
      source.connect(processor);
      processor.connect(ctx.destination);

      const buf = new Uint8Array(analyser.frequencyBinCount);
      const startedAt = Date.now();
      recordingRef.current = {
        stream, ctx, processor, source, chunks, startedAt, analyser, rafId: null,
        voicedMs: 0, lastTickAt: startedAt, noiseFloor: 0, calibrationSamples: 0,
      };

      const tick = () => {
        const r = recordingRef.current;
        if (!r) return;
        analyser.getByteFrequencyData(buf);
        // Focus on speech frequency band (~85 Hz - 3.5 kHz) for VAD.
        const nyquist = ctx.sampleRate / 2;
        const binHz = nyquist / buf.length;
        const lo = Math.max(1, Math.floor(85 / binHz));
        const hi = Math.min(buf.length - 1, Math.ceil(3500 / binHz));
        let sum = 0; for (let i = lo; i <= hi; i++) sum += buf[i];
        const avg = sum / (hi - lo + 1);
        setMicLevel(Math.min(1, avg / 128));

        // Calibrate noise floor over first ~500ms of the recording.
        const now = Date.now();
        if (now - r.startedAt < 500) {
          r.noiseFloor = (r.noiseFloor * r.calibrationSamples + avg) / (r.calibrationSamples + 1);
          r.calibrationSamples += 1;
        } else {
          // Voice activity if signal is meaningfully above the noise floor.
          const threshold = Math.max(r.noiseFloor + 12, 18);
          const dt = now - r.lastTickAt;
          if (avg > threshold) r.voicedMs += dt;
        }
        r.lastTickAt = now;
        r.rafId = requestAnimationFrame(tick);
      };
      recordingRef.current.rafId = requestAnimationFrame(tick);
      setElapsed(0);
      setPhase("recording");
    } catch (err) {
      const name = (err as { name?: string })?.name;
      if (name === "NotAllowedError" || name === "SecurityError") {
        setMicPerm("denied");
        setError("Microphone blocked. Click the mic/lock icon in your browser's address bar → allow microphone, then retry.");
      } else if (name === "NotFoundError") {
        setError("No microphone found. Plug in a mic or check your OS input device.");
      } else {
        setError("Couldn't start the microphone. Check your OS privacy settings and try again.");
      }
    }
  }, []);

  const stopAndSubmit = useCallback(async () => {
    const r = recordingRef.current;
    if (!r || !sessionId) return;
    const durationMs = Date.now() - r.startedAt;
    const voicedMs = Math.round(r.voicedMs);
    if (r.rafId) cancelAnimationFrame(r.rafId);
    r.processor.disconnect(); r.source.disconnect(); r.analyser.disconnect();
    r.stream.getTracks().forEach((t) => t.stop());
    const wav = encodeWav(r.chunks, r.ctx.sampleRate);
    await r.ctx.close();
    recordingRef.current = null;
    setMicLevel(0);

    if (wav.size < 2048 || durationMs < 800) {
      setError("That was too short. Speak your answer clearly for a few seconds.");
      setPhase("listening");
      return;
    }

    setPhase("grading");
    try {
      const { data: sess } = await supabase.auth.getSession();
      const token = sess.session?.access_token;
      if (!token) { setError("Sign-in expired. Please refresh."); setPhase("listening"); return; }
      const fd = new FormData();
      fd.append("file", wav, "answer.wav");
      const stt = await fetch("/api/transcribe", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: fd,
      });
      if (!stt.ok) {
        const j = await stt.json().catch(() => ({ error: "Transcription failed" }));
        setError(j.error ?? "Transcription failed"); setPhase("listening"); return;
      }
      const { text } = (await stt.json()) as { text: string };
      if (!text || text.length < 2) {
        setError("We couldn't hear your answer. Try again in a quieter spot.");
        setPhase("listening"); return;
      }

      const result = await submitFn({ data: { sessionId, answer: text, durationMs, voicedMs } });
      const graded: Turn = {
        index: current!.index,
        difficulty: current!.difficulty,
        topic: current!.topic,
        question: current!.question,
        answer: text,
        score: result.grade.score,
        feedback: result.grade.feedback,
        correct_points: result.grade.correct_points,
        missed_points: result.grade.missed_points,
        evidence: result.grade.evidence,
        rubric: result.grade.rubric,
        wpm: result.grade.wpm,
        filler_count: result.grade.filler_count,
      };
      setLastGrade(graded);

      if (result.done) {
        setReport(result.report);
        setPhase("done");
      } else {
        setCurrent({
          index: result.next.index, total: result.next.total,
          topic: result.next.topic, difficulty: result.next.difficulty,
          question: result.next.question,
        });
        const bridge = `${result.grade.score >= 7 ? "Good." : result.grade.score >= 4 ? "Partial credit." : "Not quite."} Next question.`;
        speak(bridge, () => askQuestion(result.next.question));
        setPhase("asking");
      }
    } catch (e) {
      setError((e as Error).message);
      setPhase("listening");
    }
  }, [sessionId, current, submitFn, askQuestion]);

  const cancelRecording = useCallback(() => {
    const r = recordingRef.current;
    if (!r) return;
    if (r.rafId) cancelAnimationFrame(r.rafId);
    r.processor.disconnect(); r.source.disconnect(); r.analyser.disconnect();
    r.stream.getTracks().forEach((t) => t.stop());
    r.ctx.close();
    recordingRef.current = null;
    setMicLevel(0); setElapsed(0);
    setPhase("listening");
  }, []);

  const replay = useCallback(() => {
    if (current) askQuestion(current.question);
  }, [current, askQuestion]);

  // Keyboard shortcuts: Space = record/stop, R = replay, Esc = cancel, ? = shortcuts.
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || target?.isContentEditable) return;
      if (e.key === "?" || (e.shiftKey && e.key === "/")) {
        e.preventDefault(); setShowShortcuts((v) => !v); return;
      }
      if (e.key === "Escape" && phase === "recording") { e.preventDefault(); cancelRecording(); return; }
      if (e.key.toLowerCase() === "r" && current && (phase === "listening" || phase === "asking")) {
        e.preventDefault(); replay(); return;
      }
      if (e.code === "Space") {
        if (phase === "listening") { e.preventDefault(); startRecording(); }
        else if (phase === "recording") { e.preventDefault(); stopAndSubmit(); }
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [phase, current, replay, cancelRecording, startRecording, stopAndSubmit]);

  const downloadReportPdf = useCallback(() => {
    if (!report) return;
    const doc = new jsPDF({ unit: "pt", format: "a4" });
    const margin = 48;
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    let y = margin;
    const ensureRoom = (needed: number) => { if (y + needed > pageH - margin) { doc.addPage(); y = margin; } };

    doc.setFont("helvetica", "bold"); doc.setFontSize(20);
    doc.text("QuizForge — Viva Report", margin, y); y += 28;

    doc.setFont("helvetica", "normal"); doc.setFontSize(11);
    doc.setTextColor(90);
    const titleLines = doc.splitTextToSize(`Kit: ${report.kitTitle}`, pageW - margin * 2);
    doc.text(titleLines, margin, y); y += titleLines.length * 14 + 4;
    doc.text(`Generated: ${new Date().toLocaleString()}`, margin, y); y += 22;
    doc.setTextColor(20);

    doc.setDrawColor(200); doc.setLineWidth(0.5);
    doc.roundedRect(margin, y, pageW - margin * 2, 90, 8, 8);
    doc.setFont("helvetica", "bold"); doc.setFontSize(36);
    doc.text(`${report.finalScore.toFixed(1)}/10`, margin + 16, y + 46);
    doc.setFont("helvetica", "normal"); doc.setFontSize(10);
    doc.setTextColor(90);
    doc.text("Final Score", margin + 16, y + 62);
    doc.setTextColor(20); doc.setFontSize(11);
    const stats = [
      `Speaking pace: ${report.avgWpm} WPM`,
      `Filler words: ${report.fillerCount}`,
      `Questions: ${report.turns.length}`,
    ];
    const sx = pageW - margin - 180;
    stats.forEach((s, i) => doc.text(s, sx, y + 26 + i * 18));
    y += 108;

    doc.setFont("helvetica", "bold"); doc.setFontSize(13);
    doc.text("Overall Feedback", margin, y); y += 16;
    doc.setFont("helvetica", "normal"); doc.setFontSize(11);
    const overall = doc.splitTextToSize(report.overallFeedback, pageW - margin * 2);
    doc.text(overall, margin, y); y += overall.length * 14 + 12;

    const drawList = (title: string, items: string[], color: [number, number, number]) => {
      ensureRoom(40);
      doc.setFont("helvetica", "bold"); doc.setFontSize(12);
      doc.setTextColor(color[0], color[1], color[2]);
      doc.text(title, margin, y); y += 14;
      doc.setTextColor(20); doc.setFont("helvetica", "normal"); doc.setFontSize(11);
      if (!items.length) { doc.setTextColor(150); doc.text("None", margin + 12, y); doc.setTextColor(20); y += 14; }
      else {
        const uniq = Array.from(new Set(items));
        uniq.forEach((it) => {
          const lines = doc.splitTextToSize(`• ${it}`, pageW - margin * 2 - 12);
          ensureRoom(lines.length * 14);
          doc.text(lines, margin + 12, y); y += lines.length * 14;
        });
      }
      y += 8;
    };
    drawList("Weak Topics (revisit these)", report.weakTopics, [200, 50, 50]);
    drawList("Strong Topics", report.strongTopics, [30, 140, 70]);

    ensureRoom(40);
    doc.setFont("helvetica", "bold"); doc.setFontSize(13);
    doc.text("Question Breakdown", margin, y); y += 8;

    autoTable(doc, {
      startY: y + 4,
      head: [["#", "Topic", "Difficulty", "Score", "WPM", "Fillers"]],
      body: report.turns.map((t) => [
        String(t.index + 1),
        t.topic,
        t.difficulty,
        t.score != null ? `${t.score}/10` : "-",
        String(t.wpm ?? "-"),
        String(t.filler_count ?? "-"),
      ]),
      styles: { fontSize: 10, cellPadding: 6 },
      headStyles: { fillColor: [60, 60, 80] },
      margin: { left: margin, right: margin },
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    y = (doc as any).lastAutoTable.finalY + 20;

    report.turns.forEach((t, i) => {
      ensureRoom(80);
      doc.setFont("helvetica", "bold"); doc.setFontSize(12);
      const qLines = doc.splitTextToSize(`Q${i + 1}. ${t.question}`, pageW - margin * 2);
      doc.text(qLines, margin, y); y += qLines.length * 14 + 4;

      doc.setFont("helvetica", "italic"); doc.setFontSize(10); doc.setTextColor(90);
      const aLines = doc.splitTextToSize(`Your answer: ${t.answer ?? "(no answer)"}`, pageW - margin * 2);
      ensureRoom(aLines.length * 12);
      doc.text(aLines, margin, y); y += aLines.length * 12 + 4;
      doc.setTextColor(20);

      // Rubric row
      if (t.rubric) {
        ensureRoom(16);
        doc.setFont("helvetica", "bold"); doc.setFontSize(10);
        doc.setTextColor(60);
        doc.text(
          `Rubric — Correctness: ${t.rubric.correctness}/10   Completeness: ${t.rubric.completeness}/10   Clarity: ${t.rubric.clarity}/10`,
          margin, y,
        );
        doc.setTextColor(20); y += 14;
      }

      doc.setFont("helvetica", "normal"); doc.setFontSize(11);
      const fLines = doc.splitTextToSize(`Feedback (${t.score}/10): ${t.feedback ?? ""}`, pageW - margin * 2);
      ensureRoom(fLines.length * 14);
      doc.text(fLines, margin, y); y += fLines.length * 14 + 4;

      if (t.missed_points?.length) {
        ensureRoom(14);
        doc.setTextColor(180, 60, 60); doc.setFontSize(10);
        doc.text("Missed:", margin, y); y += 12;
        doc.setTextColor(20);
        t.missed_points.forEach((p) => {
          const lines = doc.splitTextToSize(`• ${p}`, pageW - margin * 2 - 12);
          ensureRoom(lines.length * 12);
          doc.text(lines, margin + 12, y); y += lines.length * 12;
        });
      }

      if (t.evidence?.length) {
        ensureRoom(18);
        doc.setFont("helvetica", "bold"); doc.setFontSize(10);
        doc.setTextColor(70, 90, 160);
        doc.text("Kit evidence used to grade:", margin, y); y += 12;
        doc.setTextColor(40); doc.setFont("helvetica", "italic"); doc.setFontSize(10);
        t.evidence.forEach((ex) => {
          const lines = doc.splitTextToSize(`" ${ex} "`, pageW - margin * 2 - 12);
          ensureRoom(lines.length * 12 + 4);
          doc.text(lines, margin + 12, y); y += lines.length * 12 + 2;
        });
        doc.setTextColor(20); doc.setFont("helvetica", "normal");
      }
      y += 10;
    });

    const pages = doc.getNumberOfPages();
    for (let p = 1; p <= pages; p++) {
      doc.setPage(p); doc.setFontSize(9); doc.setTextColor(150);
      doc.text(`Page ${p} of ${pages} — QuizForge Viva Report`, pageW / 2, pageH - 20, { align: "center" });
    }

    const safe = (report.kitTitle || "viva").replace(/[^a-z0-9]+/gi, "-").toLowerCase().replace(/^-+|-+$/g, "");
    doc.save(`${safe || "viva"}-report.pdf`);
  }, [report]);

  const progressPct = current ? Math.round(((current.index) / current.total) * 100) : 0;
  const seconds = Math.floor(elapsed / 1000);

  const micHelp = micPerm === "denied"
    ? { icon: <ShieldAlert className="h-4 w-4" />, tone: "text-red-500", text: "Microphone is blocked. Click the mic/lock icon in the browser address bar → Allow, then reload." }
    : micPerm === "unsupported"
    ? { icon: <ShieldAlert className="h-4 w-4" />, tone: "text-red-500", text: "This browser can't access the microphone. Try Chrome, Edge, Firefox, or Safari." }
    : micPerm === "prompt" || micPerm === "unknown"
    ? { icon: <Info className="h-4 w-4" />, tone: "text-muted-foreground", text: "Your browser will ask to use the microphone the first time you record. Click Allow." }
    : null;

  return (
    <div className="min-h-screen bg-background">
      <Header />
      <div className="container mx-auto px-4 py-8 max-w-3xl">
        <BackButton fallback={`/kit/${kitId}`} />

        {/* Screen-reader live region for phase changes */}
        <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
          {statusMsg}
        </div>

        {/* Shortcuts panel */}
        {showShortcuts && (
          <Card className="p-4 mt-4" role="dialog" aria-label="Keyboard shortcuts">
            <div className="flex items-center justify-between mb-2">
              <h2 className="font-semibold flex items-center gap-2"><Keyboard className="h-4 w-4" /> Keyboard shortcuts</h2>
              <Button variant="ghost" size="sm" onClick={() => setShowShortcuts(false)} aria-label="Close shortcuts">Close</Button>
            </div>
            <ul className="text-sm space-y-1 text-muted-foreground">
              <li><kbd className="px-1.5 py-0.5 rounded border bg-muted text-foreground">Space</kbd> Start / stop recording</li>
              <li><kbd className="px-1.5 py-0.5 rounded border bg-muted text-foreground">R</kbd> Replay the question</li>
              <li><kbd className="px-1.5 py-0.5 rounded border bg-muted text-foreground">Esc</kbd> Cancel a recording in progress</li>
              <li><kbd className="px-1.5 py-0.5 rounded border bg-muted text-foreground">?</kbd> Toggle this help</li>
            </ul>
          </Card>
        )}

        {phase === "idle" && !report && (
          <Card className="p-8 mt-4 bg-gradient-to-br from-primary/10 via-background to-purple-500/5 border-primary/20">
            <div className="flex items-center gap-3 mb-4">
              <div className="p-3 rounded-full bg-primary/15 text-primary" aria-hidden="true"><Mic className="h-6 w-6" /></div>
              <div>
                <h1 className="text-2xl font-bold">Adaptive Viva Mode</h1>
                <p className="text-sm text-muted-foreground">AI oral examiner powered by your kit content</p>
              </div>
            </div>
            <ul className="space-y-2 text-sm text-muted-foreground mb-6 list-disc list-inside">
              <li>6 spoken questions, difficulty adapts to your performance</li>
              <li>You answer out loud — AI transcribes and grades vs your notes</li>
              <li>Voice-activity based speaking pace (WPM) + filler-word detection</li>
              <li>Per-question rubric with the exact kit excerpts used as evidence</li>
              <li>Full Viva Report PDF at the end</li>
            </ul>

            {micHelp && (
              <div className={`flex items-start gap-2 text-xs mb-4 ${micHelp.tone}`} role="note">
                <span className="mt-0.5">{micHelp.icon}</span>
                <span>{micHelp.text}</span>
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              <Button
                size="lg"
                onClick={() => startSession.mutate()}
                disabled={startSession.isPending || micPerm === "unsupported"}
                className="w-full sm:w-auto"
                aria-label="Start viva session"
              >
                {startSession.isPending ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" /> Preparing...</> : <><Play className="mr-2 h-4 w-4" aria-hidden="true" /> Start Viva</>}
              </Button>
              <Button size="lg" variant="outline" onClick={() => setShowShortcuts(true)} aria-label="View keyboard shortcuts">
                <Keyboard className="mr-2 h-4 w-4" aria-hidden="true" /> Shortcuts
              </Button>
            </div>
            {error && <p role="alert" className="text-sm text-red-500 mt-4">{error}</p>}
          </Card>
        )}

        {current && phase !== "done" && (
          <div className="mt-4 space-y-4">
            <Card className="p-4">
              <div className="flex items-center justify-between mb-2">
                <div className="text-sm text-muted-foreground truncate min-w-0 flex-1">{kitTitle}</div>
                <div className="text-sm font-medium ml-2" aria-label={`Question ${current.index + 1} of ${current.total}`}>
                  Q {current.index + 1} / {current.total}
                </div>
              </div>
              <Progress value={progressPct} className="h-2" aria-label="Session progress" />
            </Card>

            <Card className="p-6" aria-labelledby="viva-question">
              <div className="flex items-center gap-2 mb-3 flex-wrap">
                <Badge variant="outline" className={difficultyColor(current.difficulty)}>{current.difficulty}</Badge>
                <Badge variant="secondary" className="truncate max-w-[200px]">{current.topic}</Badge>
                <Button variant="ghost" size="sm" onClick={replay} disabled={phase === "asking" || phase === "grading"} aria-label="Replay question (R)">
                  <Volume2 className="mr-2 h-4 w-4" aria-hidden="true" /> Replay <kbd className="ml-2 text-[10px] px-1 rounded border bg-muted">R</kbd>
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setShowShortcuts((v) => !v)} aria-label="Show keyboard shortcuts">
                  <Keyboard className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>
              <p id="viva-question" className="text-lg font-medium leading-relaxed">{current.question}</p>

              {phase === "asking" && (
                <div className="mt-6 flex items-center gap-2 text-primary" aria-live="polite">
                  <span className="relative flex h-3 w-3" aria-hidden="true">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-primary opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-3 w-3 bg-primary"></span>
                  </span>
                  <span className="text-sm">AI is speaking...</span>
                </div>
              )}

              {phase === "listening" && (
                <div className="mt-6">
                  <Button
                    size="lg"
                    onClick={startRecording}
                    className="w-full sm:w-auto"
                    aria-label="Record your answer. Shortcut: Space"
                    disabled={micPerm === "unsupported"}
                  >
                    <Mic className="mr-2 h-5 w-5" aria-hidden="true" /> Record your answer
                    <kbd className="ml-2 text-[10px] px-1 rounded border bg-primary-foreground/20">Space</kbd>
                  </Button>
                  <p className="text-xs text-muted-foreground mt-2">Speak clearly. Press <kbd className="px-1 rounded border bg-muted">Space</kbd> again to stop, or <kbd className="px-1 rounded border bg-muted">Esc</kbd> to cancel.</p>
                  {micHelp && (
                    <p className={`text-xs mt-2 flex items-start gap-1 ${micHelp.tone}`} role="note">
                      <span className="mt-0.5">{micHelp.icon}</span> <span>{micHelp.text}</span>
                    </p>
                  )}
                </div>
              )}

              {phase === "recording" && (
                <div className="mt-6 space-y-3">
                  <div className="flex items-center gap-3" aria-label="Recording indicator">
                    <div className="relative flex h-4 w-4" aria-hidden="true">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-500 opacity-75"></span>
                      <span className="relative inline-flex rounded-full h-4 w-4 bg-red-500"></span>
                    </div>
                    <span className="text-sm font-mono" aria-live="off">
                      {String(Math.floor(seconds / 60)).padStart(2, "0")}:{String(seconds % 60).padStart(2, "0")}
                    </span>
                    <div
                      className="flex-1 h-2 bg-muted rounded overflow-hidden"
                      role="meter"
                      aria-label="Microphone input level"
                      aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(micLevel * 100)}
                    >
                      <div className="h-full bg-red-500 transition-all" style={{ width: `${micLevel * 100}%` }} />
                    </div>
                  </div>
                  <div className="flex gap-2 flex-wrap">
                    <Button size="lg" onClick={stopAndSubmit} aria-label="Stop and submit answer. Shortcut: Space">
                      <MicOff className="mr-2 h-5 w-5" aria-hidden="true" /> Stop & Submit
                      <kbd className="ml-2 text-[10px] px-1 rounded border bg-primary-foreground/20">Space</kbd>
                    </Button>
                    <Button size="lg" variant="ghost" onClick={cancelRecording} aria-label="Cancel recording. Shortcut: Escape">
                      Cancel <kbd className="ml-2 text-[10px] px-1 rounded border bg-muted">Esc</kbd>
                    </Button>
                  </div>
                </div>
              )}

              {phase === "grading" && (
                <div className="mt-6 flex items-center gap-2 text-muted-foreground" aria-live="polite">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span className="text-sm">Transcribing and grading...</span>
                </div>
              )}

              {error && <p role="alert" className="text-sm text-red-500 mt-4">{error}</p>}
            </Card>

            {lastGrade && (
              <Card
                className="p-5 border-l-4"
                style={{ borderLeftColor: (lastGrade.score ?? 0) >= 7 ? "#10b981" : (lastGrade.score ?? 0) >= 4 ? "#f59e0b" : "#ef4444" }}
                aria-label="Previous answer feedback"
              >
                <div className="flex items-center justify-between mb-2">
                  <div className="text-sm text-muted-foreground">Previous answer</div>
                  <div className={`text-2xl font-bold ${scoreColor(lastGrade.score ?? 0)}`}>{lastGrade.score}/10</div>
                </div>
                <p className="text-sm italic text-muted-foreground mb-2 line-clamp-2">"{lastGrade.answer}"</p>
                {lastGrade.rubric && (
                  <div className="grid grid-cols-3 gap-2 mb-3 text-xs">
                    {(["correctness", "completeness", "clarity"] as const).map((k) => (
                      <div key={k} className="rounded border bg-muted/40 px-2 py-1.5">
                        <div className="text-muted-foreground capitalize">{k}</div>
                        <div className="font-semibold">{lastGrade.rubric![k]}/10</div>
                      </div>
                    ))}
                  </div>
                )}
                <p className="text-sm">{lastGrade.feedback}</p>
                {(lastGrade.missed_points?.length ?? 0) > 0 && (
                  <div className="mt-2 text-xs text-muted-foreground">
                    <span className="font-medium text-red-500">Missed:</span> {lastGrade.missed_points!.join("; ")}
                  </div>
                )}
                {(lastGrade.evidence?.length ?? 0) > 0 && (
                  <div className="mt-3 border-t pt-3">
                    <div className="text-xs font-semibold text-primary mb-1">Kit evidence used to grade</div>
                    <ul className="space-y-1">
                      {lastGrade.evidence!.map((ex, i) => (
                        <li key={i} className="text-xs italic text-muted-foreground border-l-2 border-primary/40 pl-2">"{ex}"</li>
                      ))}
                    </ul>
                  </div>
                )}
                <div className="mt-2 flex gap-3 text-xs text-muted-foreground">
                  <span>{lastGrade.wpm} WPM</span>
                  <span>{lastGrade.filler_count} filler words</span>
                </div>
              </Card>
            )}
          </div>
        )}

        {report && phase === "done" && (
          <div className="mt-4 space-y-4">
            <Card className="p-8 bg-gradient-to-br from-primary/10 via-background to-purple-500/5 border-primary/20">
              <div className="text-center">
                <div className="text-sm text-muted-foreground mb-2">Viva complete</div>
                <div className={`text-6xl font-bold ${scoreColor(report.finalScore)}`}>{report.finalScore.toFixed(1)}<span className="text-2xl text-muted-foreground">/10</span></div>
                <p className="mt-4 text-sm max-w-lg mx-auto">{report.overallFeedback}</p>
              </div>
              <div className="grid grid-cols-3 gap-3 mt-6 text-center">
                <div className="p-3 rounded-lg bg-muted/50">
                  <div className="text-2xl font-bold">{report.avgWpm}</div>
                  <div className="text-xs text-muted-foreground">Avg WPM</div>
                </div>
                <div className="p-3 rounded-lg bg-muted/50">
                  <div className="text-2xl font-bold">{report.fillerCount}</div>
                  <div className="text-xs text-muted-foreground">Filler words</div>
                </div>
                <div className="p-3 rounded-lg bg-muted/50">
                  <div className="text-2xl font-bold">{report.turns.length}</div>
                  <div className="text-xs text-muted-foreground">Questions</div>
                </div>
              </div>
            </Card>

            <div className="grid md:grid-cols-2 gap-4">
              <Card className="p-5 min-w-0">
                <h3 className="font-semibold mb-3 flex items-center gap-2 text-red-500"><XCircle className="h-4 w-4" aria-hidden="true" /> Weak Topics</h3>
                {report.weakTopics.length === 0 ? <p className="text-sm text-muted-foreground">None — well done!</p> : (
                  <ul className="space-y-1 text-sm">
                    {Array.from(new Set(report.weakTopics)).map((t) => <li key={t} className="truncate">• {t}</li>)}
                  </ul>
                )}
              </Card>
              <Card className="p-5 min-w-0">
                <h3 className="font-semibold mb-3 flex items-center gap-2 text-emerald-500"><CheckCircle2 className="h-4 w-4" aria-hidden="true" /> Strong Topics</h3>
                {report.strongTopics.length === 0 ? <p className="text-sm text-muted-foreground">Keep practicing to build strengths.</p> : (
                  <ul className="space-y-1 text-sm">
                    {Array.from(new Set(report.strongTopics)).map((t) => <li key={t} className="truncate">• {t}</li>)}
                  </ul>
                )}
              </Card>
            </div>

            <Card className="p-5">
              <h3 className="font-semibold mb-3">Question Breakdown</h3>
              <div className="space-y-5">
                {report.turns.map((t, i) => (
                  <div key={i} className="border-l-2 pl-3" style={{ borderLeftColor: (t.score ?? 0) >= 7 ? "#10b981" : (t.score ?? 0) >= 4 ? "#f59e0b" : "#ef4444" }}>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <div className="text-xs text-muted-foreground truncate min-w-0 flex-1">Q{i + 1} · {t.topic} · {t.difficulty}</div>
                      <div className={`text-sm font-bold shrink-0 ${scoreColor(t.score ?? 0)}`}>{t.score}/10</div>
                    </div>
                    <p className="text-sm font-medium">{t.question}</p>
                    <p className="text-xs italic text-muted-foreground mt-1 line-clamp-2">"{t.answer}"</p>

                    {t.rubric && (
                      <div className="grid grid-cols-3 gap-2 mt-2 text-xs">
                        {(["correctness", "completeness", "clarity"] as const).map((k) => (
                          <div key={k} className="rounded border bg-muted/40 px-2 py-1">
                            <div className="text-muted-foreground capitalize">{k}</div>
                            <div className="font-semibold">{t.rubric![k]}/10</div>
                          </div>
                        ))}
                      </div>
                    )}

                    <p className="text-xs mt-2">{t.feedback}</p>

                    {(t.evidence?.length ?? 0) > 0 && (
                      <details className="mt-2">
                        <summary className="text-xs font-semibold text-primary cursor-pointer">
                          Evidence from kit ({t.evidence!.length})
                        </summary>
                        <ul className="mt-2 space-y-1">
                          {t.evidence!.map((ex, j) => (
                            <li key={j} className="text-xs italic text-muted-foreground border-l-2 border-primary/40 pl-2">"{ex}"</li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </div>
                ))}
              </div>
            </Card>

            <div className="flex flex-wrap gap-2">
              <Button onClick={downloadReportPdf}><Download className="mr-2 h-4 w-4" aria-hidden="true" /> Download Viva Report PDF</Button>
              <Button variant="outline" onClick={() => {
                setPhase("idle"); setSessionId(null); setCurrent(null); setLastGrade(null); setReport(null);
              }}><RotateCw className="mr-2 h-4 w-4" aria-hidden="true" /> Retake</Button>
              <Button variant="ghost" onClick={() => navigate({ to: "/kit/$kitId", params: { kitId } })}>Back to kit</Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
