"use client";

import { useEffect, useMemo, useState } from "react";
import lorasConfig from "@/lib/loras.json";

type Lora = {
  id: string;
  label: string;
  url: string;
  trigger?: string;
  defaultStrength?: number;
};

const SAVED_LORAS = (lorasConfig.loras as Lora[]) ?? [];
const CUSTOM = "__custom__";

const SIZES = [
  { label: "Square", sub: "1024", w: 1024, h: 1024 },
  { label: "Portrait", sub: "832×1216", w: 832, h: 1216 },
  { label: "Landscape", sub: "1216×832", w: 1216, h: 832 },
];

type Creds = { apiKey: string; endpointId: string; hfToken: string };
const CREDS_KEY = "zimage_creds_v1";

export default function Home() {
  // ---- generation form state ----
  const [prompt, setPrompt] = useState("");
  const [loraId, setLoraId] = useState(SAVED_LORAS[0]?.id ?? "none");
  const [customUrl, setCustomUrl] = useState("");
  const [customTrigger, setCustomTrigger] = useState("");
  const [strength, setStrength] = useState(1.0);
  const [sizeIdx, setSizeIdx] = useState(0);
  const [steps, setSteps] = useState(8);

  // ---- credentials (persisted in this browser) ----
  const [creds, setCreds] = useState<Creds>({ apiKey: "", endpointId: "", hfToken: "" });
  const [showSettings, setShowSettings] = useState(false);
  const [draft, setDraft] = useState<Creds>(creds);

  // ---- result state ----
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [image, setImage] = useState<string | null>(null);
  const [meta, setMeta] = useState<{ seed?: number; ms?: number } | null>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(CREDS_KEY);
      if (raw) {
        const c = JSON.parse(raw);
        setCreds({ apiKey: c.apiKey ?? "", endpointId: c.endpointId ?? "", hfToken: c.hfToken ?? "" });
      }
    } catch {}
  }, []);

  const configured = Boolean(creds.apiKey && creds.endpointId);

  const selected = useMemo(() => SAVED_LORAS.find((l) => l.id === loraId), [loraId]);
  const isCustom = loraId === CUSTOM;
  const effectiveUrl = (isCustom ? customUrl : selected?.url ?? "").trim();
  const effectiveTrigger = (isCustom ? customTrigger : selected?.trigger ?? "").trim();

  function openSettings() {
    setDraft(creds);
    setShowSettings(true);
  }
  function saveSettings() {
    const next = {
      apiKey: draft.apiKey.trim(),
      endpointId: draft.endpointId.trim(),
      hfToken: draft.hfToken.trim(),
    };
    setCreds(next);
    try {
      localStorage.setItem(CREDS_KEY, JSON.stringify(next));
    } catch {}
    setShowSettings(false);
  }

  function insertTrigger() {
    const t = effectiveTrigger;
    if (!t) return;
    setPrompt((p) => (p.includes(t) ? p : (p ? p.trim() + ", " : "") + t + " "));
  }

  async function run() {
    setError(null);
    setImage(null);
    setMeta(null);
    if (!configured) {
      openSettings();
      return;
    }
    if (!prompt.trim()) {
      setError("Please enter a prompt.");
      return;
    }
    if (isCustom && !effectiveUrl) {
      setError("Paste your Hugging Face LoRA URL, or pick a different option.");
      return;
    }
    setLoading(true);
    try {
      const size = SIZES[sizeIdx];
      const res = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: prompt.trim(),
          loraUrl: effectiveUrl,
          loraStrength: strength,
          width: size.w,
          height: size.h,
          steps,
          seed: -1,
          apiKey: creds.apiKey,
          endpointId: creds.endpointId,
          hfToken: creds.hfToken,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error ?? `Request failed (${res.status})`);
      setImage(data.image);
      setMeta({ seed: data.seed, ms: data.executionTimeMs });
    } catch (e: any) {
      setError(e.message ?? "Something went wrong");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="wrap">
      <div className="head">
        <div>
          <h1 className="title">Z-Image Generator</h1>
          <p className="sub">Z-Image Turbo + your LoRA · powered by RunPod</p>
        </div>
        <button className="gear" onClick={openSettings}>
          <span className={`dot ${configured ? "green" : "red"}`} />
          Settings
        </button>
      </div>

      <div className="card">
        <label>Prompt</label>
        <textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="Describe the image you want…"
        />
        {effectiveTrigger ? (
          <div className="hint">
            Trigger word: <b>{effectiveTrigger}</b> ·{" "}
            <span className="linklike" onClick={insertTrigger}>
              insert
            </span>
          </div>
        ) : null}

        <label>Model / LoRA</label>
        <select value={loraId} onChange={(e) => setLoraId(e.target.value)}>
          {SAVED_LORAS.map((l) => (
            <option key={l.id} value={l.id}>
              {l.label}
            </option>
          ))}
          <option value={CUSTOM}>➕ Custom LoRA (paste URL)…</option>
        </select>

        {isCustom ? (
          <>
            <label>Hugging Face LoRA URL</label>
            <input
              type="text"
              value={customUrl}
              onChange={(e) => setCustomUrl(e.target.value)}
              placeholder="https://huggingface.co/you/repo/resolve/main/my_lora.safetensors"
            />
            <div className="hint">
              The direct download link to your <code>.safetensors</code> (the “…/resolve/main/…”
              URL). It downloads on first use, then caches.
            </div>
            <label>Trigger word (optional)</label>
            <input
              type="text"
              value={customTrigger}
              onChange={(e) => setCustomTrigger(e.target.value)}
              placeholder="e.g. mytoken"
            />
          </>
        ) : null}

        {effectiveUrl ? (
          <>
            <div className="valrow">
              <label style={{ margin: "16px 0 0" }}>LoRA strength</label>
              <span className="v">{strength.toFixed(2)}</span>
            </div>
            <input
              type="range"
              min={0}
              max={1.5}
              step={0.05}
              value={strength}
              onChange={(e) => setStrength(parseFloat(e.target.value))}
            />
          </>
        ) : null}

        <label>Size</label>
        <div className="seg">
          {SIZES.map((s, i) => (
            <button
              key={s.label}
              className={i === sizeIdx ? "active" : ""}
              onClick={() => setSizeIdx(i)}
            >
              {s.label}
              <br />
              <span style={{ fontSize: 11, opacity: 0.8 }}>{s.sub}</span>
            </button>
          ))}
        </div>

        <div className="valrow">
          <label style={{ margin: "16px 0 0" }}>Steps</label>
          <span className="v">{steps}</span>
        </div>
        <input
          type="range"
          min={4}
          max={16}
          step={1}
          value={steps}
          onChange={(e) => setSteps(parseInt(e.target.value))}
        />

        <button className="run" onClick={run} disabled={loading}>
          {loading ? (
            <>
              <span className="spinner" />
              Generating…
            </>
          ) : configured ? (
            "Run"
          ) : (
            "Add your RunPod keys to start"
          )}
        </button>
      </div>

      {error ? (
        <div className="card">
          <div className="error">{error}</div>
        </div>
      ) : null}

      {loading ? (
        <div className="card">
          <div className="skeleton" />
          <div className="hint" style={{ marginTop: 12 }}>
            First run after idle can take ~10–30s (worker cold start). Warm runs take a few seconds.
          </div>
        </div>
      ) : null}

      {image ? (
        <div className="card result">
          <img src={image} alt="Generated" />
          <div className="meta">
            <span>seed: {meta?.seed ?? "—"}</span>
            <span>{meta?.ms ? `${(meta.ms / 1000).toFixed(1)}s` : ""}</span>
          </div>
          <a className="download" href={image} download="z-image.png">
            ↓ Download
          </a>
        </div>
      ) : null}

      {showSettings ? (
        <div className="overlay" onClick={() => setShowSettings(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h2>Connection settings</h2>
            <p className="note">
              Connect your RunPod endpoint. These are saved only in this browser and sent straight to
              RunPod when you generate.
            </p>

            <label>RunPod API key</label>
            <input
              type="password"
              value={draft.apiKey}
              onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })}
              placeholder="rpa_…"
            />

            <label>RunPod Endpoint ID</label>
            <input
              type="text"
              value={draft.endpointId}
              onChange={(e) => setDraft({ ...draft, endpointId: e.target.value })}
              placeholder="e.g. abc123xyz"
            />

            <label>Hugging Face token (only for private LoRAs)</label>
            <input
              type="password"
              value={draft.hfToken}
              onChange={(e) => setDraft({ ...draft, hfToken: e.target.value })}
              placeholder="hf_…  (optional)"
            />

            <div className="warn">
              ⚠ Keys are stored in this browser’s local storage. Use this on your own device. To keep
              keys fully off the browser, leave these blank and set them as Vercel environment
              variables instead.
            </div>

            <div className="actions">
              <button className="btn-ghost" onClick={() => setShowSettings(false)}>
                Cancel
              </button>
              <button className="btn-primary" onClick={saveSettings}>
                Save
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </main>
  );
}
