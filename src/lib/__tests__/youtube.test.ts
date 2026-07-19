import { describe, it, expect } from "vitest";
import {
  extractVideoId,
  normalizeYouTubeUrl,
  alignTimestamps,
  parseSrt,
  parseVtt,
  __parsers,
  type TranscriptPart,
} from "../youtube.server";

const ID = "dQw4w9WgXcQ";

describe("URL validation + normalization", () => {
  it("accepts a bare 11-char video ID", () => {
    expect(extractVideoId(ID)).toBe(ID);
    expect(normalizeYouTubeUrl(ID)?.canonical).toBe(`https://www.youtube.com/watch?v=${ID}`);
  });

  it("normalizes youtu.be short links", () => {
    const r = normalizeYouTubeUrl(`https://youtu.be/${ID}?t=90`);
    expect(r?.videoId).toBe(ID);
    expect(r?.startSeconds).toBe(90);
    expect(r?.canonical).toBe(`https://www.youtube.com/watch?v=${ID}&t=90s`);
  });

  it("normalizes /shorts, /embed, /live, /v links", () => {
    for (const u of [
      `https://www.youtube.com/shorts/${ID}`,
      `https://www.youtube.com/embed/${ID}`,
      `https://www.youtube.com/live/${ID}`,
      `https://www.youtube.com/v/${ID}`,
      `https://m.youtube.com/watch?v=${ID}`,
      `https://music.youtube.com/watch?v=${ID}`,
      `https://www.youtube-nocookie.com/embed/${ID}`,
    ]) {
      expect(normalizeYouTubeUrl(u)?.videoId, u).toBe(ID);
    }
  });

  it("preserves playlist context", () => {
    const r = normalizeYouTubeUrl(
      `https://www.youtube.com/watch?v=${ID}&list=PLabcdefghij&index=3`,
    );
    expect(r?.list).toBe("PLabcdefghij");
    expect(r?.canonical).toContain(`v=${ID}`);
    expect(r?.canonical).toContain("list=PLabcdefghij");
  });

  it("parses hms t= timestamps", () => {
    expect(normalizeYouTubeUrl(`https://youtu.be/${ID}?t=1h2m3s`)?.startSeconds).toBe(3723);
  });

  it("rejects non-YouTube inputs", () => {
    expect(normalizeYouTubeUrl("https://example.com/watch?v=abc")).toBeNull();
    expect(normalizeYouTubeUrl("not a url")).toBeNull();
    expect(normalizeYouTubeUrl("")).toBeNull();
  });
});

describe("SRT parser", () => {
  it("parses standard SRT blocks", () => {
    const srt = `1
00:00:01,000 --> 00:00:03,500
Hello world

2
00:00:03,500 --> 00:00:06,000
Second cue`;
    const p = parseSrt(srt);
    expect(p).toHaveLength(2);
    expect(p[0]).toMatchObject({ text: "Hello world", offset: 1, duration: 2.5 });
    expect(p[1].offset).toBe(3.5);
  });
});

describe("VTT parser", () => {
  it("parses WebVTT with hours optional", () => {
    const vtt = `WEBVTT

00:00.000 --> 00:02.000
Line A

00:02.000 --> 00:04.500
Line B`;
    const p = parseVtt(vtt);
    expect(p).toHaveLength(2);
    expect(p[0]).toMatchObject({ offset: 0, duration: 2, text: "Line A" });
    expect(p[1]).toMatchObject({ offset: 2, duration: 2.5 });
  });
});

describe("YouTube XML parser", () => {
  it("parses srv1/timedtext-style XML", () => {
    const xml = `<?xml version="1.0" encoding="utf-8"?>
<transcript>
  <text start="0" dur="1.5">First &amp; foremost</text>
  <text start="1.5" dur="2">Next line</text>
</transcript>`;
    const p = __parsers.partsFromXml(xml);
    expect(p).toHaveLength(2);
    expect(p[0].text).toBe("First & foremost");
    expect(p[1].offset).toBe(1.5);
  });
});

describe("YouTube json3 parser", () => {
  it("parses json3 events", () => {
    const json = JSON.stringify({
      events: [
        { tStartMs: 0, dDurationMs: 1500, segs: [{ utf8: "Hello " }, { utf8: "world" }] },
        { tStartMs: 1500, dDurationMs: 2000, segs: [{ utf8: "again" }] },
      ],
    });
    const p = __parsers.partsFromJson3(json);
    expect(p).toEqual([
      { text: "Hello world", offset: 0, duration: 1.5 },
      { text: "again", offset: 1.5, duration: 2 },
    ]);
  });
});

describe("alignTimestamps (drift correction)", () => {
  it("back-fills missing durations from next offset", () => {
    const parts: TranscriptPart[] = [
      { text: "a", offset: 0, duration: 0 },
      { text: "b", offset: 3, duration: 0 },
    ];
    const out = alignTimestamps(parts);
    expect(out[0].duration).toBe(3);
    expect(out[1].duration).toBe(2); // trailing fallback
  });

  it("clamps overlaps so cur never runs past next.offset", () => {
    const parts: TranscriptPart[] = [
      { text: "a", offset: 0, duration: 5 },
      { text: "b", offset: 2, duration: 2 },
    ];
    const out = alignTimestamps(parts);
    expect(out[0].offset + out[0].duration).toBeLessThanOrEqual(out[1].offset + 1e-6);
  });

  it("closes tiny sub-100ms gaps to keep the clock monotonic", () => {
    const parts: TranscriptPart[] = [
      { text: "a", offset: 0, duration: 1 },
      { text: "b", offset: 1.05, duration: 1 },
    ];
    const out = alignTimestamps(parts);
    expect(out[0].duration).toBeCloseTo(1.05, 3);
  });

  it("preserves long gaps (silence) unchanged", () => {
    const parts: TranscriptPart[] = [
      { text: "a", offset: 0, duration: 1 },
      { text: "b", offset: 10, duration: 1 },
    ];
    const out = alignTimestamps(parts);
    expect(out[0].duration).toBe(1);
    expect(out[1].offset).toBe(10);
  });

  it("sorts out-of-order cues and dedupes exact duplicates", () => {
    const parts: TranscriptPart[] = [
      { text: "b", offset: 2, duration: 1 },
      { text: "a", offset: 0, duration: 1 },
      { text: "a", offset: 0, duration: 1 },
    ];
    const out = alignTimestamps(parts);
    expect(out.map((p) => p.text)).toEqual(["a", "b"]);
  });

  it("drops invalid (negative / NaN) offsets and empty text", () => {
    const parts: TranscriptPart[] = [
      { text: "", offset: 0, duration: 1 },
      { text: "bad", offset: -1, duration: 1 },
      { text: "nan", offset: NaN, duration: 1 },
      { text: "ok", offset: 5, duration: 1 },
    ];
    const out = alignTimestamps(parts);
    expect(out).toHaveLength(1);
    expect(out[0].text).toBe("ok");
  });
});
