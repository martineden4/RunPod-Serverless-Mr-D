import { NextRequest, NextResponse } from "next/server";
import workflowTemplate from "@/lib/workflow-zimage.json";

// This route runs ONLY on the server. Credentials are read from the request
// (entered in the site's Settings panel and stored in YOUR browser) OR from
// server env vars as a fallback. They are never logged or returned to the client.
export const runtime = "nodejs";
export const maxDuration = 300; // allow long-ish cold starts (Vercel function timeout, seconds)

type GenerateBody = {
  prompt?: string;
  loraUrl?: string;
  loraStrength?: number;
  width?: number;
  height?: number;
  steps?: number;
  seed?: number; // -1 or omitted => random
  // Credentials (optional — fall back to server env vars if absent)
  apiKey?: string;
  endpointId?: string;
  hfToken?: string;
};

// Node IDs come from web/lib/workflow-zimage.json (kept stable on purpose).
const NODE = {
  lora: "40",
  positive: "27",
  latent: "13",
  ksampler: "3",
} as const;

function clampInt(n: number, lo: number, hi: number) {
  n = Math.round(Number(n) || 0);
  return Math.max(lo, Math.min(hi, n));
}

function buildWorkflow(body: GenerateBody, hfToken: string) {
  const wf = JSON.parse(JSON.stringify(workflowTemplate)) as Record<string, any>;

  const prompt = (body.prompt ?? "").trim();
  if (!prompt) throw new Error("prompt is required");

  const width = clampInt(body.width ?? 1024, 256, 1536);
  const height = clampInt(body.height ?? 1024, 256, 1536);
  const steps = clampInt(body.steps ?? 8, 1, 30);
  const seed =
    body.seed === undefined || body.seed < 0
      ? Math.floor(Math.random() * 1_000_000_000_000)
      : Math.floor(body.seed);

  wf[NODE.positive].inputs.text = prompt;
  wf[NODE.latent].inputs.width = width;
  wf[NODE.latent].inputs.height = height;
  wf[NODE.ksampler].inputs.steps = steps;
  wf[NODE.ksampler].inputs.seed = seed;

  const loraUrl = (body.loraUrl ?? "").trim();
  wf[NODE.lora].inputs.lora_url = loraUrl;
  if (loraUrl) {
    const strength = typeof body.loraStrength === "number" ? body.loraStrength : 1.0;
    wf[NODE.lora].inputs.strength_model = strength;
    wf[NODE.lora].inputs.strength_clip = strength;
    if (hfToken) wf[NODE.lora].inputs.hf_token = hfToken;
  }

  return { wf, seed };
}

export async function POST(req: NextRequest) {
  let body: GenerateBody;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  // Client-provided credentials win; otherwise fall back to server env vars.
  const apiKey = (body.apiKey ?? "").trim() || process.env.RUNPOD_API_KEY;
  const endpointId = (body.endpointId ?? "").trim() || process.env.RUNPOD_ENDPOINT_ID;
  const hfToken = (body.hfToken ?? "").trim() || process.env.HUGGINGFACE_TOKEN || "";

  if (!apiKey || !endpointId) {
    return NextResponse.json(
      {
        error:
          "Missing RunPod credentials. Open Settings (top-right) and enter your RunPod API key and Endpoint ID.",
      },
      { status: 400 },
    );
  }

  let wf: Record<string, any>;
  let seed: number;
  try {
    ({ wf, seed } = buildWorkflow(body, hfToken));
  } catch (e: any) {
    return NextResponse.json({ error: e.message ?? "Bad request" }, { status: 400 });
  }

  const url = `https://api.runpod.ai/v2/${endpointId}/runsync`;
  let rp: Response;
  try {
    rp = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ input: { workflow: wf } }),
    });
  } catch (e: any) {
    return NextResponse.json({ error: `Failed to reach RunPod: ${e.message}` }, { status: 502 });
  }

  if (!rp.ok) {
    const text = await rp.text();
    return NextResponse.json({ error: `RunPod error ${rp.status}: ${text}` }, { status: 502 });
  }

  const data = await rp.json();

  if (data.status && data.status !== "COMPLETED") {
    return NextResponse.json(
      { error: `Job did not complete (status: ${data.status})`, detail: data },
      { status: 502 },
    );
  }

  const images = data?.output?.images;
  const first = Array.isArray(images) ? images[0] : undefined;
  if (!first) {
    return NextResponse.json(
      { error: "No image returned", detail: data?.output ?? data },
      { status: 502 },
    );
  }

  const image = first.type === "base64" ? `data:image/png;base64,${first.data}` : first.data;

  return NextResponse.json({
    image,
    isUrl: first.type === "s3_url",
    seed,
    executionTimeMs: data.executionTime,
    delayTimeMs: data.delayTime,
  });
}
