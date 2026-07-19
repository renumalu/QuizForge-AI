// Workers-compatible YouTube transcript fetcher.
//
// Improvements in this revision:
//  - Accepts every common YouTube URL shape (direct videos, Shorts, embeds,
//    channel links, @handles, playlist links, mobile/music/nocookie URLs,
//    attribution links, and bare 11-character IDs).
//  - Sends a `CONSENT` cookie so EU/consent-gated responses still surface
//    `ytInitialPlayerResponse`.
//  - Extracts `ytInitialPlayerResponse` with a brace-balanced scanner instead
//    of a greedy regex — handles minified pages where the old regex silently
//    failed and returned "no captions".
//  - Tries multiple caption formats (json3 → srv3 → srv1 → default XML) and
//    parses each one, including srv3's nested <s t="..">…</s> segments that
//    carry the accurate per-word timestamps.
//  - Fills missing durations by looking at the next cue's start time so the
//    transcript timeline stays aligned even when YouTube omits `dur`.
//  - Falls back to the InnerTube `/youtubei/v1/player` endpoint (works when
//    the watch HTML is blocked or served as a consent interstitial).

import { transcriptCache } from "./cache.server";

export class TranscriptError extends Error {
  constructor(
    message: string,
    public code:
      | "no_captions"
      | "disabled"
      | "unavailable"
      | "private"
      | "network"
      | "blocked"
      | "bad_url"
      | "unknown",
  ) {
    super(message);
    this.name = "TranscriptError";
  }
}

export function extractVideoId(input: string): string | null {
  if (!input) return null;
  let s = input.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(s)) return s;

  if (!/^https?:\/\//i.test(s)) s = `https://${s}`;

  let url: URL;
  try {
    url = new URL(s);
  } catch {
    return null;
  }

  const host = url.hostname.replace(/^www\./, "").toLowerCase();

  if (url.pathname === "/attribution_link") {
    const u = url.searchParams.get("u");
    if (u) {
      try {
        return extractVideoId(`https://www.youtube.com${decodeURIComponent(u)}`);
      } catch {
        /* ignore */
      }
    }
  }

  if (host === "youtu.be") {
    const id = url.pathname.slice(1).split("/")[0];
    return id && /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
  }

  if (
    host === "youtube.com" ||
    host === "m.youtube.com" ||
    host === "music.youtube.com" ||
    host === "youtube-nocookie.com" ||
    host.endsWith(".youtube.com")
  ) {
    const v = url.searchParams.get("v");
    if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;

    const parts = url.pathname.split("/").filter(Boolean);
    const keys = new Set(["shorts", "embed", "v", "live", "e"]);
    for (let i = 0; i < parts.length; i++) {
      if (keys.has(parts[i]) && parts[i + 1] && /^[a-zA-Z0-9_-]{11}$/.test(parts[i + 1])) {
        return parts[i + 1];
      }
    }
  }

  return null;
}

/**
 * Strictly validate + normalize any YouTube link/ID to a canonical
 * `https://www.youtube.com/watch?v=<ID>` URL. Preserves `t=` / `start=`
 * timestamps and playlist `list=` context when present. Returns null when the
 * input isn't a recognizable video reference — use as a validation gate
 * before making network requests.
 */
export function normalizeYouTubeUrl(
  input: string,
): { canonical: string; videoId: string; startSeconds: number; list: string | null } | null {
  const videoId = extractVideoId(input);
  if (!videoId) return null;

  let startSeconds = 0;
  let list: string | null = null;
  if (input && /^https?:\/\//i.test(input.trim()) || input?.includes("/") || input?.includes("?")) {
    try {
      const raw = input.trim();
      const parsed = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
      const t = parsed.searchParams.get("t") ?? parsed.searchParams.get("start");
      if (t) startSeconds = parseTimeParam(t);
      const l = parsed.searchParams.get("list");
      if (l && /^[A-Za-z0-9_-]{10,64}$/.test(l)) list = l;
    } catch {
      /* ignore */
    }
  }

  const qs = new URLSearchParams({ v: videoId });
  if (list) qs.set("list", list);
  if (startSeconds > 0) qs.set("t", `${startSeconds}s`);
  return {
    canonical: `https://www.youtube.com/watch?${qs.toString()}`,
    videoId,
    startSeconds,
    list,
  };
}

function parseTimeParam(raw: string): number {
  const s = raw.trim().toLowerCase();
  if (/^\d+$/.test(s)) return Number(s);
  const re = /(\d+)\s*(h|m|s)/g;
  let total = 0;
  let m: RegExpExecArray | null;
  let matched = false;
  while ((m = re.exec(s)) !== null) {
    matched = true;
    const n = Number(m[1]);
    if (m[2] === "h") total += n * 3600;
    else if (m[2] === "m") total += n * 60;
    else total += n;
  }
  if (matched) return total;
  const n = Number(s);
  return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
}

export interface TranscriptPart {
  text: string;
  offset: number; // seconds
  duration: number; // seconds
}

export interface ResolvedYouTubeVideo {
  videoId: string;
  source: "video" | "short" | "embed" | "channel" | "playlist" | "link";
  note?: string;
}

export interface ResolvedTranscriptVideo extends ResolvedYouTubeVideo {
  parts: TranscriptPart[];
}

const BROWSER_HEADERS: Record<string, string> = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
  "Accept-Language": "en-US,en;q=0.9",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  Referer: "https://www.youtube.com/",
  // Bypass the EU consent interstitial that otherwise strips ytInitialPlayerResponse.
  Cookie: "CONSENT=YES+cb; PREF=hl=en&gl=US; SOCS=CAI",
};

const IOS_CLIENT_VERSION = "20.10.38";
const IOS_HEADERS: Record<string, string> = {
  "User-Agent":
    `com.google.ios.youtube/${IOS_CLIENT_VERSION} (iPhone16,2; U; CPU iOS 18_1_0 like Mac OS X;)`,
  "Accept-Language": "en-US,en;q=0.9",
  Accept: "*/*",
  Referer: "https://www.youtube.com/",
  "X-YouTube-Client-Name": "5",
  "X-YouTube-Client-Version": IOS_CLIENT_VERSION,
};

function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, n) => {
      try {
        return String.fromCodePoint(Number(n));
      } catch {
        return "";
      }
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => {
      try {
        return String.fromCodePoint(parseInt(n, 16));
      } catch {
        return "";
      }
    });
}

interface CaptionTrack {
  baseUrl: string;
  languageCode?: string;
  kind?: string; // "asr" for auto-generated
  name?: { simpleText?: string; runs?: { text: string }[] };
}

function pickTrack(tracks: CaptionTrack[]): CaptionTrack | null {
  if (!tracks?.length) return null;
  const manualEn = tracks.find((t) => t.languageCode?.startsWith("en") && !t.kind);
  if (manualEn) return manualEn;
  const manual = tracks.find((t) => !t.kind);
  if (manual) return manual;
  const asrEn = tracks.find((t) => t.languageCode?.startsWith("en") && t.kind === "asr");
  if (asrEn) return asrEn;
  return tracks[0];
}

function uniqueValidVideoIds(ids: Iterable<string | null | undefined>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of ids) {
    if (!id || !/^[a-zA-Z0-9_-]{11}$/.test(id) || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

function parseYouTubeUrl(input: string): URL | null {
  if (!input) return null;
  let s = input.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(s)) return null;
  if (!/^https?:\/\//i.test(s)) s = `https://${s}`;
  try {
    return new URL(s);
  } catch {
    return null;
  }
}

function classifyInput(input: string): ResolvedYouTubeVideo["source"] {
  const url = parseYouTubeUrl(input);
  if (!url) return "video";
  const parts = url.pathname.split("/").filter(Boolean);
  if (parts.includes("shorts")) return "short";
  if (parts.includes("embed") || parts.includes("v")) return "embed";
  if (url.searchParams.has("list") && !url.searchParams.has("v")) return "playlist";
  if (parts[0]?.startsWith("@") || ["channel", "c", "user"].includes(parts[0] ?? "")) return "channel";
  return "link";
}

function extractVideoIdsFromHtml(html: string): string[] {
  const ids: string[] = [];
  const patterns = [
    /"videoId"\s*:\s*"([a-zA-Z0-9_-]{11})"/g,
    /watch\?v=([a-zA-Z0-9_-]{11})/g,
    /\/shorts\/([a-zA-Z0-9_-]{11})/g,
    /\/embed\/([a-zA-Z0-9_-]{11})/g,
  ];
  for (const re of patterns) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(html)) !== null) ids.push(m[1]);
  }
  return uniqueValidVideoIds(ids);
}

function extractChannelIdFromHtml(html: string): string | null {
  const patterns = [
    /"channelId"\s*:\s*"(UC[a-zA-Z0-9_-]{22})"/,
    /"externalId"\s*:\s*"(UC[a-zA-Z0-9_-]{22})"/,
    /youtube\.com\/channel\/(UC[a-zA-Z0-9_-]{22})/,
    /<link\s+rel="canonical"\s+href="https:\/\/www\.youtube\.com\/channel\/(UC[a-zA-Z0-9_-]{22})"/,
  ];
  for (const re of patterns) {
    const m = re.exec(html);
    if (m?.[1]) return m[1];
  }
  return null;
}

async function fetchText(url: string, init?: RequestInit): Promise<string | null> {
  try {
    const headers = new Headers(BROWSER_HEADERS);
    new Headers(init?.headers).forEach((value, key) => headers.set(key, value));
    const res = await fetch(url, { ...init, headers });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  }
}

async function candidateVideosFromFeed(channelId: string): Promise<string[]> {
  const xml = await fetchText(`https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`);
  if (!xml) return [];
  const ids: string[] = [];
  const re = /<yt:videoId>([a-zA-Z0-9_-]{11})<\/yt:videoId>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) !== null) ids.push(m[1]);
  return uniqueValidVideoIds(ids);
}

async function candidateVideosFromPage(input: string): Promise<{ source: ResolvedYouTubeVideo["source"]; ids: string[] }> {
  const url = parseYouTubeUrl(input);
  if (!url) return { source: "video", ids: [] };

  const source = classifyInput(input);
  const pageUrls: string[] = [];
  const parts = url.pathname.split("/").filter(Boolean);

  if (source === "playlist") {
    const list = url.searchParams.get("list");
    if (list) pageUrls.push(`https://www.youtube.com/playlist?list=${encodeURIComponent(list)}`);
  } else if (source === "channel") {
    const tabNames = new Set(["videos", "shorts", "streams", "featured", "playlists", "community", "about"]);
    const baseParts = parts[0]?.startsWith("@")
      ? [parts[0]]
      : [parts[0], parts[1]].filter(Boolean);
    if (tabNames.has(baseParts[baseParts.length - 1] ?? "")) baseParts.pop();
    const basePath = `/${baseParts.join("/")}`;
    pageUrls.push(`https://www.youtube.com${basePath}/videos`, `https://www.youtube.com${basePath}/shorts`, url.toString());
  } else {
    pageUrls.push(url.toString());
  }

  const ids: string[] = [];
  for (const pageUrl of pageUrls) {
    const html = await fetchText(pageUrl);
    if (!html) continue;
    ids.push(...extractVideoIdsFromHtml(html));
    const channelId = source === "channel" ? extractChannelIdFromHtml(html) : null;
    if (channelId) ids.push(...(await candidateVideosFromFeed(channelId)));
    if (ids.length >= 20) break;
  }
  return { source, ids: uniqueValidVideoIds(ids).slice(0, 20) };
}

// Brace-balanced extraction of a top-level JSON object starting at `start`.
function sliceJsonObject(src: string, start: number): string | null {
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < src.length; i++) {
    const ch = src[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === "\\") esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  return null;
}

function findPlayerResponse(html: string): {
  captions?: {
    playerCaptionsTracklistRenderer?: { captionTracks?: CaptionTrack[] };
  };
  playabilityStatus?: { status?: string; reason?: string };
} | null {
  const markers = [
    'ytInitialPlayerResponse = {',
    'ytInitialPlayerResponse={',
    '"ytInitialPlayerResponse":{',
    "var ytInitialPlayerResponse = {",
  ];
  for (const m of markers) {
    const idx = html.indexOf(m);
    if (idx === -1) continue;
    const braceIdx = html.indexOf("{", idx);
    if (braceIdx === -1) continue;
    const slice = sliceJsonObject(html, braceIdx);
    if (!slice) continue;
    try {
      return JSON.parse(slice);
    } catch {
      /* try next */
    }
  }
  return null;
}

function partsFromJson3(text: string): TranscriptPart[] {
  const data = JSON.parse(text) as {
    events?: Array<{
      tStartMs?: number;
      dDurationMs?: number;
      segs?: Array<{ utf8?: string; tOffsetMs?: number }>;
    }>;
  };
  const out: TranscriptPart[] = [];
  for (const ev of data.events ?? []) {
    if (!ev.segs) continue;
    const text = ev.segs
      .map((s) => s.utf8 ?? "")
      .join("")
      .replace(/\s+/g, " ")
      .trim();
    if (!text) continue;
    const start = (ev.tStartMs ?? 0) / 1000;
    const dur = (ev.dDurationMs ?? 0) / 1000;
    out.push({
      text: decodeEntities(text),
      offset: Math.max(0, start),
      duration: Math.max(0, dur),
    });
  }
  return out;
}

// srv3 / srv1 / default XML: `<text start="1.2" dur="3.4">...</text>`.
// srv3 nests <s> children carrying word-level offsets; we roll them up.
function partsFromXml(xml: string): TranscriptPart[] {
  const parts: TranscriptPart[] = [];
  const re = /<(?:text|p)\s+([^>]*?)>([\s\S]*?)<\/(?:text|p)>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) !== null) {
    const attrs = m[1];
    const startAttr = /(?:^|\s)(?:start|t)="([\d.]+)"/.exec(attrs);
    const durAttr = /(?:^|\s)(?:dur|d)="([\d.]+)"/.exec(attrs);
    if (!startAttr) continue;
    // srv3 uses milliseconds in t/d for <p>; heuristic: values > 3600 imply ms.
    let start = Number(startAttr[1]);
    let dur = durAttr ? Number(durAttr[1]) : 0;
    if (start > 3600 && attrs.includes(' t="')) {
      start /= 1000;
      dur /= 1000;
    }
    const inner = m[2]
      .replace(/<s\b[^>]*>/g, "")
      .replace(/<\/s>/g, "")
      .replace(/<[^>]+>/g, "")
      .replace(/\s+/g, " ");
    const text = decodeEntities(inner).trim();
    if (!text) continue;
    parts.push({
      text,
      offset: Math.max(0, start),
      duration: Math.max(0, dur),
    });
  }
  return parts;
}

/**
 * Timestamp alignment / drift correction.
 *
 * Handles the messy realities across YouTube caption formats:
 *   - Sorts cues by start offset (some srv1 streams arrive slightly out of order).
 *   - Drops cues with non-finite / negative offsets.
 *   - Merges exact duplicates (same offset + text) that ASR tracks emit.
 *   - Back-fills missing/zero durations from the next cue's start.
 *   - Clamps overlapping durations so a cue never extends past the next cue's
 *     start (fixes the visible "two lines showing at once" drift on srv3).
 *   - Fills gaps ≤ 100 ms by nudging the next offset back to the previous end,
 *     which keeps the running clock monotonic without falsifying long silences.
 */
export function alignTimestamps(input: TranscriptPart[]): TranscriptPart[] {
  const parts = input
    .filter((p) => Number.isFinite(p.offset) && p.offset >= 0 && p.text)
    .slice()
    .sort((a, b) => a.offset - b.offset);

  // Dedupe adjacent duplicates (same offset within 10ms and same text).
  const deduped: TranscriptPart[] = [];
  for (const p of parts) {
    const last = deduped[deduped.length - 1];
    if (last && Math.abs(last.offset - p.offset) < 0.01 && last.text === p.text) continue;
    deduped.push({ ...p });
  }

  for (let i = 0; i < deduped.length; i++) {
    const cur = deduped[i];
    const next = deduped[i + 1];

    // Back-fill missing durations
    if (!Number.isFinite(cur.duration) || cur.duration <= 0) {
      cur.duration = next ? Math.max(0.2, next.offset - cur.offset) : 2;
    }

    if (next) {
      const gap = next.offset - (cur.offset + cur.duration);
      // Clamp overlap: cur runs past next.offset -> shorten cur.
      if (gap < 0) {
        cur.duration = Math.max(0.2, next.offset - cur.offset);
      } else if (gap > 0 && gap <= 0.1) {
        // Tiny gap (<100ms) — extend cur to close it and keep the clock tight.
        cur.duration = next.offset - cur.offset;
      }
    }

    // Round to millisecond precision to keep JSON stable.
    cur.offset = Math.round(cur.offset * 1000) / 1000;
    cur.duration = Math.round(cur.duration * 1000) / 1000;
  }
  return deduped;
}

/** SRT parser — timestamps `HH:MM:SS,mmm --> HH:MM:SS,mmm`. */
export function parseSrt(src: string): TranscriptPart[] {
  const parts: TranscriptPart[] = [];
  const blocks = src.replace(/\r/g, "").split(/\n\n+/);
  const timeRe =
    /(\d{2}):(\d{2}):(\d{2})[,.](\d{1,3})\s*-->\s*(\d{2}):(\d{2}):(\d{2})[,.](\d{1,3})/;
  for (const block of blocks) {
    const m = timeRe.exec(block);
    if (!m) continue;
    const start = +m[1] * 3600 + +m[2] * 60 + +m[3] + +m[4] / 1000;
    const end = +m[5] * 3600 + +m[6] * 60 + +m[7] + +m[8] / 1000;
    const textLines = block
      .split("\n")
      .filter((l) => !/^\d+$/.test(l.trim()) && !timeRe.test(l))
      .join(" ")
      .replace(/<[^>]+>/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (!textLines) continue;
    parts.push({
      text: decodeEntities(textLines),
      offset: Math.max(0, start),
      duration: Math.max(0, end - start),
    });
  }
  return parts;
}

/** WebVTT parser — timestamps `HH:MM:SS.mmm --> HH:MM:SS.mmm` (hours optional). */
export function parseVtt(src: string): TranscriptPart[] {
  const parts: TranscriptPart[] = [];
  const clean = src.replace(/\r/g, "").replace(/^WEBVTT.*?\n\n/, "");
  const blocks = clean.split(/\n\n+/);
  const timeRe =
    /(?:(\d{2}):)?(\d{2}):(\d{2})\.(\d{1,3})\s*-->\s*(?:(\d{2}):)?(\d{2}):(\d{2})\.(\d{1,3})/;
  for (const block of blocks) {
    const m = timeRe.exec(block);
    if (!m) continue;
    const start = (+(m[1] ?? 0)) * 3600 + +m[2] * 60 + +m[3] + +m[4] / 1000;
    const end = (+(m[5] ?? 0)) * 3600 + +m[6] * 60 + +m[7] + +m[8] / 1000;
    const textLines = block
      .split("\n")
      .filter((l) => !timeRe.test(l) && !/^NOTE\b/.test(l) && l.trim())
      .join(" ")
      .replace(/<[^>]+>/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (!textLines) continue;
    parts.push({
      text: decodeEntities(textLines),
      offset: Math.max(0, start),
      duration: Math.max(0, end - start),
    });
  }
  return parts;
}

// Expose internal parsers so tests can exercise them.
export const __parsers = { partsFromJson3, partsFromXml };


async function fetchTrack(baseUrl: string, headersForRequest: Record<string, string> = BROWSER_HEADERS): Promise<TranscriptPart[] | null> {
  const stripped = baseUrl.replace(/([?&])fmt=[^&]*/g, "$1").replace(/[?&]$/, "");
  const sep = stripped.includes("?") ? "&" : "?";
  const formats = ["json3", "srv3", "srv1", ""];
  for (const fmt of formats) {
    const url = fmt ? `${stripped}${sep}fmt=${fmt}` : stripped;
    let body: string;
    try {
      const res = await fetch(url, { headers: headersForRequest });
      if (!res.ok) continue;
      body = await res.text();
    } catch {
      continue;
    }
    if (!body) continue;
    try {
      let parts: TranscriptPart[] = [];
      if (fmt === "json3" || body.trimStart().startsWith("{")) {
        parts = partsFromJson3(body);
      } else if (body.includes("<text") || body.includes("<p ")) {
        parts = partsFromXml(body);
      }
      if (parts.length) return alignTimestamps(parts);
    } catch {
      /* try next format */
    }
  }
  return null;
}

async function fetchFromPlayerResponse(videoId: string): Promise<TranscriptPart[] | null> {
  const watchUrl = `https://www.youtube.com/watch?v=${videoId}&hl=en&bpctr=9999999999&has_verified=1`;
  let html: string;
  try {
    const res = await fetch(watchUrl, { headers: BROWSER_HEADERS });
    if (!res.ok) return null;
    html = await res.text();
  } catch {
    return null;
  }

  const player = findPlayerResponse(html);
  if (!player) return null;

  const status = player.playabilityStatus?.status;
  if (status === "UNPLAYABLE" || status === "ERROR") {
    throw new TranscriptError(
      player.playabilityStatus?.reason ??
        "This video is unavailable (private, deleted, or region-locked).",
      "unavailable",
    );
  }
  if (status === "LOGIN_REQUIRED") {
    throw new TranscriptError("This video is private or age-restricted.", "private");
  }

  const tracks = player.captions?.playerCaptionsTracklistRenderer?.captionTracks;
  if (!tracks?.length) return null;
  const track = pickTrack(tracks);
  if (!track?.baseUrl) return null;
  return fetchTrack(track.baseUrl);
}

// Mobile/iOS InnerTube currently returns caption URLs that do not require the
// browser player proof token (`pot`). This avoids empty 200 responses from
// modern `exp=xpe` timedtext URLs while staying fully server-side.
async function fetchFromIosPlayer(videoId: string): Promise<TranscriptPart[] | null> {
  const url =
    "https://www.youtube.com/youtubei/v1/player?prettyPrint=false&key=AIzaSyAO_FJ2SlqU8Q4STEHLGCilw_Y9_11qcW8";
  const body = {
    context: {
      client: {
        clientName: "IOS",
        clientVersion: IOS_CLIENT_VERSION,
        deviceMake: "Apple",
        deviceModel: "iPhone16,2",
        hl: "en",
        gl: "US",
        osName: "iPhone",
        osVersion: "18.1.0.22B83",
        platform: "MOBILE",
      },
    },
    videoId,
  };
  let data: {
    captions?: {
      playerCaptionsTracklistRenderer?: { captionTracks?: CaptionTrack[] };
    };
    playabilityStatus?: { status?: string; reason?: string };
  };
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        ...IOS_HEADERS,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) return null;
    data = await res.json();
  } catch {
    return null;
  }

  const status = data.playabilityStatus?.status;
  if (status === "LOGIN_REQUIRED") {
    throw new TranscriptError("This video is private or age-restricted.", "private");
  }
  if (status === "UNPLAYABLE" || status === "ERROR") {
    throw new TranscriptError(
      data.playabilityStatus?.reason ?? "This video is unavailable.",
      "unavailable",
    );
  }

  const tracks = data.captions?.playerCaptionsTracklistRenderer?.captionTracks;
  if (!tracks?.length) return null;
  const track = pickTrack(tracks);
  if (!track?.baseUrl) return null;
  return fetchTrack(track.baseUrl, IOS_HEADERS);
}

// InnerTube fallback: uses YouTube's internal player endpoint. Works when
// the watch HTML is served as an interstitial or blocks datacenter IPs.
async function fetchFromInnerTube(videoId: string): Promise<TranscriptPart[] | null> {
  const url =
    "https://www.youtube.com/youtubei/v1/player?prettyPrint=false&key=AIzaSyAO_FJ2SlqU8Q4STEHLGCilw_Y9_11qcW8";
  const body = {
    context: {
      client: {
        clientName: "WEB",
        clientVersion: "2.20240726.00.00",
        hl: "en",
        gl: "US",
      },
    },
    videoId,
  };
  let data: {
    captions?: {
      playerCaptionsTracklistRenderer?: { captionTracks?: CaptionTrack[] };
    };
    playabilityStatus?: { status?: string; reason?: string };
  };
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        ...BROWSER_HEADERS,
        "Content-Type": "application/json",
        Origin: "https://www.youtube.com",
        "X-YouTube-Client-Name": "1",
        "X-YouTube-Client-Version": "2.20240726.00.00",
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) return null;
    data = await res.json();
  } catch {
    return null;
  }

  const status = data.playabilityStatus?.status;
  if (status === "LOGIN_REQUIRED") {
    throw new TranscriptError("This video is private or age-restricted.", "private");
  }
  if (status === "UNPLAYABLE" || status === "ERROR") {
    throw new TranscriptError(
      data.playabilityStatus?.reason ?? "This video is unavailable.",
      "unavailable",
    );
  }

  const tracks = data.captions?.playerCaptionsTracklistRenderer?.captionTracks;
  if (!tracks?.length) return null;
  const track = pickTrack(tracks);
  if (!track?.baseUrl) return null;
  return fetchTrack(track.baseUrl);
}

async function fetchFromTimedText(videoId: string): Promise<TranscriptPart[] | null> {
  for (const lang of ["en", "en-US", "en-GB", ""]) {
    for (const fmt of ["srv3", "json3", ""]) {
      const url =
        `https://video.google.com/timedtext?v=${videoId}` +
        (lang ? `&lang=${lang}` : "") +
        (fmt ? `&fmt=${fmt}` : "");
      let body: string;
      try {
        const res = await fetch(url, { headers: BROWSER_HEADERS });
        if (!res.ok) continue;
        body = await res.text();
      } catch {
        continue;
      }
      if (!body) continue;
      try {
        let parts: TranscriptPart[] = [];
        if (body.trimStart().startsWith("{")) parts = partsFromJson3(body);
        else if (body.includes("<text") || body.includes("<p ")) parts = partsFromXml(body);
        if (parts.length) return alignTimestamps(parts);
      } catch {
        /* next */
      }
    }
  }
  return null;
}

export async function fetchTranscriptParts(
  videoId: string,
  retries = 2,
): Promise<TranscriptPart[]> {
  if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
    throw new TranscriptError("Invalid YouTube video ID or URL.", "bad_url");
  }

  const cacheKey = `parts:${videoId}`;
  const cached = transcriptCache.get(cacheKey) as TranscriptPart[] | undefined;
  if (cached) return cached;

  let lastErr: unknown = null;
  const strategies: Array<() => Promise<TranscriptPart[] | null>> = [
    () => fetchFromIosPlayer(videoId),
    () => fetchFromPlayerResponse(videoId),
    () => fetchFromInnerTube(videoId),
    () => fetchFromTimedText(videoId),
  ];

  for (let attempt = 0; attempt <= retries; attempt++) {
    for (const strat of strategies) {
      try {
        const parts = await strat();
        if (parts && parts.length) {
          transcriptCache.set(cacheKey, parts);
          return parts;
        }
      } catch (e) {
        if (e instanceof TranscriptError) throw e;
        lastErr = e;
      }
    }
    if (attempt < retries) await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
  }

  const msg = lastErr instanceof Error ? lastErr.message.toLowerCase() : "";
  if (msg.includes("fetch") || msg.includes("network")) {
    throw new TranscriptError(
      "Couldn't reach YouTube. Please try again in a moment.",
      "network",
    );
  }
  throw new TranscriptError(
    "This video has no captions available. Try another video with captions enabled (look for the CC icon on YouTube).",
    "no_captions",
  );
}

export async function resolveTranscriptForInput(
  input: string,
  retries = 2,
): Promise<ResolvedTranscriptVideo> {
  const trimmed = (input ?? "").trim();
  const resolveKey = `resolve:${trimmed.toLowerCase()}`;
  const cachedResolve = transcriptCache.get(resolveKey) as ResolvedTranscriptVideo | undefined;
  if (cachedResolve) return cachedResolve;

  const directVideoId = extractVideoId(trimmed);
  const source = classifyInput(trimmed);

  if (directVideoId) {
    const parts = await fetchTranscriptParts(directVideoId, retries);
    const out: ResolvedTranscriptVideo = { videoId: directVideoId, source, parts };
    transcriptCache.set(resolveKey, out);
    return out;
  }


  const candidates = await candidateVideosFromPage(input);
  if (!candidates.ids.length) {
    throw new TranscriptError(
      candidates.source === "channel"
        ? "I couldn't find a public video in this YouTube channel. Paste a channel, @handle, /videos page, playlist, Shorts link, or video link."
        : candidates.source === "playlist"
          ? "I couldn't find videos in this YouTube playlist. Make sure the playlist is public or paste a video link from it."
          : "That doesn't look like a YouTube video, playlist, or channel link.",
      "bad_url",
    );
  }

  let lastErr: TranscriptError | null = null;
  for (const videoId of candidates.ids) {
    try {
      const parts = await fetchTranscriptParts(videoId, retries);
      const out: ResolvedTranscriptVideo = {
        videoId,
        source: candidates.source,
        parts,
        note:
          candidates.source === "channel"
            ? "Selected the latest captioned video from this channel."
            : candidates.source === "playlist"
              ? "Selected the first captioned video from this playlist."
              : undefined,
      };
      transcriptCache.set(resolveKey, out);
      return out;
    } catch (e) {
      if (e instanceof TranscriptError) {
        lastErr = e;
        if (["no_captions", "unavailable", "private"].includes(e.code)) continue;
      }
      throw e;
    }
  }


  throw new TranscriptError(
    candidates.source === "channel"
      ? "I found videos in this channel, but none of the recent videos had usable captions. Try a specific captioned lecture video from the channel."
      : candidates.source === "playlist"
        ? "I found videos in this playlist, but none of the first videos had usable captions. Try a specific captioned video from the playlist."
        : (lastErr?.message ?? "No usable captions were found."),
    lastErr?.code ?? "no_captions",
  );
}

export async function fetchTranscript(videoId: string, retries = 2): Promise<string> {
  const parts = await fetchTranscriptParts(videoId, retries);
  return parts
    .map((p) => p.text)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

export function chunkTranscript(
  parts: TranscriptPart[],
  targetChars = 700,
): { position: number; start_sec: number; end_sec: number; text: string }[] {
  const chunks: { position: number; start_sec: number; end_sec: number; text: string }[] = [];
  let buf: string[] = [];
  let start = parts[0]?.offset ?? 0;
  let end = start;
  let pos = 1;

  const flush = () => {
    if (!buf.length) return;
    chunks.push({
      position: pos++,
      start_sec: Math.max(0, Math.round(start)),
      end_sec: Math.max(Math.round(start), Math.round(end)),
      text: buf.join(" ").replace(/\s+/g, " ").trim(),
    });
    buf = [];
  };

  for (const p of parts) {
    if (buf.length === 0) start = p.offset;
    buf.push(p.text);
    end = p.offset + p.duration;
    if (buf.join(" ").length >= targetChars) flush();
  }
  flush();
  return chunks;
}
