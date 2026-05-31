# Z-Image Generator — mobile website on RunPod (pay-per-second, no storage fees)

A mobile-friendly website where you type a prompt, pick a LoRA, hit **Run**, and get an image
generated with **Z-Image Turbo** on RunPod's GPUs. You only pay for the **GPU seconds** during
generation — no RunPod storage fees, and everything else (site, image, LoRA) is hosted free.

## How it works

```
Your phone  →  Vercel site (Next.js)  →  /api/generate (holds RunPod key, server-only)
                                              │
                                              ▼
                                    RunPod Serverless endpoint
                                    (ComfyUI + Z-Image baked into the image)
                                              │  first use only, then cached
                                              ▼
                                    Hugging Face (your LoRA, free)
```

- **No storage fees:** the Z-Image base model is **baked into the Docker image** (Docker Hub stores
  it free). We do **not** use a RunPod Network Volume (that's the thing that charges $/GB/month).
- **LoRA, free + flexible:** LoRAs live on **Hugging Face** and are **downloaded by the worker on
  first use**, then cached on the warm worker. Add new LoRAs anytime — **no image rebuild**.
- **Pay only when generating:** the endpoint scales to **zero** when idle; RunPod bills per second
  of execution.

## Repository layout

```
worker/                         RunPod worker image (→ Docker Hub)
  Dockerfile                    base = runpod/worker-comfyui + Z-Image models + LoRA node
  custom_nodes/url_lora_loader/ tiny node: download a LoRA from a URL at runtime
.github/workflows/build.yml     auto-build & push the image to Docker Hub on every push
web/                            Next.js site (→ Vercel)
  app/page.tsx                  mobile UI
  app/api/generate/route.ts     secure proxy that calls RunPod (holds the API key)
  lib/workflow-zimage.json      the ComfyUI Z-Image workflow (API format)
  lib/loras.json                your LoRA catalog (edit this to add LoRAs)
  .env.example                  the secrets the proxy needs
```

---

## Setup (one time)

You'll need free accounts on **GitHub**, **Docker Hub**, **Hugging Face**, and your **RunPod**
account. Do the steps in order.

### 1. Put this project on GitHub

```bash
cd "4 RunPod Automation"
git init && git add . && git commit -m "Z-Image generator"
# create an empty repo on github.com, then:
git remote add origin https://github.com/<you>/<repo>.git
git push -u origin main
```

### 2. Build the worker image (GitHub Actions → Docker Hub)

1. On Docker Hub, create an **access token**: Account Settings → Security → New Access Token.
2. In your GitHub repo: **Settings → Secrets and variables → Actions → New repository secret**, add:
   - `DOCKERHUB_USERNAME` — your Docker Hub username
   - `DOCKERHUB_TOKEN` — the token from step 1
3. Push any change (or run the workflow manually under the **Actions** tab). It builds and pushes
   `your-dockerhub-username/zimage-worker:latest`. First build takes a while (it downloads the
   ~20 GB of models); later builds are cached and fast.

> **Updating the worker later:** edit anything under `worker/`, push to `main`, and the image
> rebuilds automatically. Then redeploy the endpoint (step 3, "New release").

### 3. Create the RunPod Serverless endpoint

1. RunPod console → **Serverless → New Endpoint**.
2. **Source = Docker image:** `your-dockerhub-username/zimage-worker:latest`.
3. **GPU:** any 16 GB or 24 GB class (e.g. RTX 4090 / A5000) — plenty for Z-Image Turbo.
4. **Workers:** Min = **0** (scale to zero = no idle cost), Max = 1–2. **Idle timeout:** ~5 s.
   Make sure **FlashBoot** is enabled (default).
5. **Environment variables (optional):** add `HUGGINGFACE_TOKEN` only if your LoRA repo is private.
6. Create it, then copy the **Endpoint ID** (Overview page) and grab an **API key** from
   RunPod → Settings → API Keys.

#### Smoke-test the endpoint (before touching the website)

```bash
curl -X POST \
  -H "Authorization: Bearer <RUNPOD_API_KEY>" \
  -H "Content-Type: application/json" \
  -d @web/lib/smoke_test_input.json \
  https://api.runpod.ai/v2/<ENDPOINT_ID>/runsync
```

Don't have that file? Just wrap the workflow: send `{"input":{"workflow": <contents of
web/lib/workflow-zimage.json with node 27's text set to a prompt> }}`. A `COMPLETED` response with
`output.images[0].data` (a long base64 string) means Z-Image works. If it errors about an unknown
node type or CLIP type, bump the `FROM` tag in `worker/Dockerfile` to the newest worker-comfyui
release and rebuild.

### 4. Host your LoRA on Hugging Face

1. Create a (free) HF model repo and upload your trained `.safetensors`.
2. Copy its **direct download URL** — it looks like:
   `https://huggingface.co/<you>/<repo>/resolve/main/my_lora.safetensors`
3. Add an entry to `web/lib/loras.json`:
   ```json
   { "id": "myface", "label": "My Face", "url": "https://huggingface.co/.../my_lora.safetensors", "trigger": "mytoken", "defaultStrength": 1.0 }
   ```
   Adding a LoRA = edit this file + redeploy the site. **No image rebuild needed.**

### 5. Deploy the website on Vercel

**One-click deploy** — this clones the repo into your account and deploys it as your own Vercel
project (root directory is preset to `web`):

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fmartineden4%2FRunPod-Serverless-Mr-D&root-directory=web&project-name=zimage-generator&repository-name=zimage-generator)

Or paste this link:

```
https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fmartineden4%2FRunPod-Serverless-Mr-D&root-directory=web&project-name=zimage-generator&repository-name=zimage-generator
```

> You can now also enter your RunPod API key + Endpoint ID directly in the website's **Settings**
> panel (stored in your browser), so setting Vercel env vars is optional. For keys that never touch
> the browser, set them as env vars instead (below).

**Or manually:**

1. Go to vercel.com → **New Project** → import your GitHub repo.
2. **Root Directory:** set to `web`.
3. **Environment Variables:** add (from `web/.env.example`):
   - `RUNPOD_API_KEY` — your RunPod API key
   - `RUNPOD_ENDPOINT_ID` — the endpoint ID from step 3
   - `HUGGINGFACE_TOKEN` — only if your LoRA repo is private
4. Deploy. Open the URL on your phone → enter a prompt → pick your LoRA → **Run**.

#### Run locally instead (optional)

```bash
cd web
cp .env.example .env.local   # fill in the values
npm install
npm run dev                  # http://localhost:3000
```

---

## Costs

| Thing            | Cost                                            |
| ---------------- | ----------------------------------------------- |
| Vercel (site)    | Free tier                                       |
| Docker Hub       | Free                                            |
| Hugging Face     | Free                                            |
| GitHub Actions   | Free                                            |
| RunPod GPU       | **Per second of generation only** (scales to 0) |

A warm Z-Image Turbo image is a few seconds → a fraction of a cent. The first request after idle
spins up a worker (cold start, a few seconds, FlashBoot helps); after that, runs are fast.

## Notes / trade-offs

- **Cold starts:** with min-workers = 0 you pay nothing while idle, at the cost of an occasional
  cold start. To eliminate cold starts you could set min-workers = 1, but that bills idle GPU time —
  against your "pay only when generating" goal, so we default to scale-to-zero.
- **Negative prompts:** Z-Image Turbo runs at CFG 1.0, where negative prompts have no effect (the
  workflow uses `ConditioningZeroOut`). That's why the UI omits a negative box.
- **First use of each LoRA** per fresh worker adds ~1–2 s to download from Hugging Face, then it's
  cached. This is the price of not paying for a network volume — and it's tiny.

## Training your first LoRA (separate, later)

Rent a **temporary** RunPod *Pod* (not serverless) with a ≥16 GB GPU, train with **AI-Toolkit** on
**Z-Image-Base** (`training_adapter: V2`, linear rank 64, ~70–80 photos, ~4000 steps, ~30–40 min on
a 4090/5090), then upload the resulting `.safetensors` to your Hugging Face repo and add it to
`web/lib/loras.json`. You only pay for the ~1 hr of GPU time, then terminate the pod. Ask and I'll
write this up in full when you're ready.
