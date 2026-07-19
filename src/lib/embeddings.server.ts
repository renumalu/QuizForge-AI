// Server-only embedding helper. Uses Lovable AI Gateway.
// text-embedding-3-small returns 1536-dim vectors → matches vector(1536).
import { embeddingCache } from "./cache.server";

const GATEWAY_URL = "https://ai.gateway.lovable.dev/v1/embeddings";
const MODEL = "openai/text-embedding-3-small";

async function embedBatch(inputs: string[]): Promise<number[][]> {
  const key = process.env.LOVABLE_API_KEY;
  if (!key) throw new Error("Missing LOVABLE_API_KEY");
  const res = await fetch(GATEWAY_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Lovable-API-Key": key,
    },
    body: JSON.stringify({ model: MODEL, input: inputs }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Embedding request failed (${res.status}): ${body.slice(0, 200)}`);
  }
  const json = (await res.json()) as { data: { embedding: number[]; index: number }[] };
  const out = new Array<number[]>(inputs.length);
  for (const row of json.data) out[row.index] = row.embedding;
  return out;
}

export async function embedTexts(texts: string[]): Promise<number[][]> {
  if (!texts.length) return [];
  const CHUNK = 96;
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += CHUNK) {
    const slice = texts.slice(i, i + CHUNK);
    const vecs = await embedBatch(slice);
    out.push(...vecs);
  }
  return out;
}

/** Cached single-query embedding (used for interactive Q&A). */
export async function embedQuery(text: string): Promise<number[]> {
  const key = text.trim().toLowerCase().slice(0, 500);
  const hit = embeddingCache.get(key);
  if (hit) return hit;
  const [vec] = await embedBatch([text]);
  embeddingCache.set(key, vec);
  return vec;
}
