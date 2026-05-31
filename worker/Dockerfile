# Z-Image Turbo serverless worker for RunPod.
#
# Strategy (see ../README.md):
#  - Base = official RunPod ComfyUI serverless worker (clean, no models).
#  - Bake the Z-Image Turbo base model files into the image at BUILD time
#    (stored for free on Docker Hub -> no RunPod storage/network-volume fees).
#  - Bundle a tiny custom node that downloads a LoRA from any URL at RUN time
#    (so you add new LoRAs on Hugging Face without rebuilding this image).
#
# Image ends up ~20 GB. That's expected and fine — Docker Hub stores it free and
# RunPod caches it on workers; FlashBoot keeps cold starts short.

# Pin the base worker version. Check https://github.com/runpod-workers/worker-comfyui/releases
# If Z-Image fails to load on this tag, bump to a newer one (its bundled ComfyUI must
# support Z-Image: CLIP type "lumina2", ModelSamplingAuraFlow, sampler "res_multistep").
FROM runpod/worker-comfyui:5.8.5-base

# --- 1. (Optional) ensure ComfyUI is new enough for Z-Image -------------------
# The pinned base usually already supports Z-Image. If a future base lags behind,
# uncomment to force-update ComfyUI core to the latest release:
# RUN comfy --skip-prompt --workspace /comfyui update comfyui || true

# --- 2. Bake in the Z-Image Turbo base model files ----------------------------
# These three files are all that Z-Image Turbo needs. Downloaded once at build time.
ARG HF_BASE=https://huggingface.co/Comfy-Org/z_image_turbo/resolve/main/split_files

RUN set -eux; \
    mkdir -p /comfyui/models/diffusion_models \
             /comfyui/models/text_encoders \
             /comfyui/models/vae \
             /comfyui/models/loras; \
    wget -q --show-progress -O /comfyui/models/diffusion_models/z_image_turbo_bf16.safetensors \
      "${HF_BASE}/diffusion_models/z_image_turbo_bf16.safetensors"; \
    wget -q --show-progress -O /comfyui/models/text_encoders/qwen_3_4b.safetensors \
      "${HF_BASE}/text_encoders/qwen_3_4b.safetensors"; \
    wget -q --show-progress -O /comfyui/models/vae/ae.safetensors \
      "${HF_BASE}/vae/ae.safetensors"

# --- 3. Bundle the runtime URL LoRA loader custom node ------------------------
COPY custom_nodes/url_lora_loader /comfyui/custom_nodes/url_lora_loader

# Nothing else to do — the base image's handler + CMD already serve the
# RunPod serverless API. Models are on disk; LoRAs download on first use.
