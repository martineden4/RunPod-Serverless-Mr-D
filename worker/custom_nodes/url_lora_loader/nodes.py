"""URLLoraLoader — download a LoRA from any URL at runtime, cache it, and apply it.

Why a custom node instead of the stock LoraLoader?
ComfyUI's stock LoraLoader exposes `lora_name` as a *combo* (dropdown) whose allowed
values are validated against files present on disk at graph-validation time. That makes
it impossible to pass an arbitrary, not-yet-downloaded LoRA via the API. This node takes
the LoRA location as a plain STRING, downloads it on first use (then caches on the warm
worker), and applies it — so you can add new LoRAs on Hugging Face and use them
immediately with NO image rebuild.

If `lora_url` is empty, the node is a pass-through (plain base-model generation).
"""

import hashlib
import os
import urllib.request

import comfy.sd
import comfy.utils
import folder_paths


def _cache_path(lora_url: str) -> str:
    lora_dir = folder_paths.get_folder_paths("loras")[0]
    os.makedirs(lora_dir, exist_ok=True)
    # Deterministic filename from the URL so repeated requests reuse the cached file.
    digest = hashlib.sha256(lora_url.encode("utf-8")).hexdigest()[:16]
    return os.path.join(lora_dir, f"url_{digest}.safetensors")


def _download(lora_url: str, dest: str, hf_token: str) -> None:
    req = urllib.request.Request(lora_url, headers={"User-Agent": "comfyui-url-lora"})
    token = hf_token or os.environ.get("HUGGINGFACE_TOKEN", "")
    if token and "huggingface.co" in lora_url:
        req.add_header("Authorization", f"Bearer {token}")
    tmp = dest + ".part"
    with urllib.request.urlopen(req) as resp, open(tmp, "wb") as fh:
        while True:
            chunk = resp.read(1024 * 1024)
            if not chunk:
                break
            fh.write(chunk)
    os.replace(tmp, dest)


class URLLoraLoader:
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "model": ("MODEL",),
                "clip": ("CLIP",),
                "lora_url": ("STRING", {"default": "", "multiline": False}),
                "strength_model": ("FLOAT", {"default": 1.0, "min": -10.0, "max": 10.0, "step": 0.01}),
                "strength_clip": ("FLOAT", {"default": 1.0, "min": -10.0, "max": 10.0, "step": 0.01}),
            },
            "optional": {
                "hf_token": ("STRING", {"default": ""}),
            },
        }

    RETURN_TYPES = ("MODEL", "CLIP")
    RETURN_NAMES = ("MODEL", "CLIP")
    FUNCTION = "apply"
    CATEGORY = "loaders"

    def apply(self, model, clip, lora_url, strength_model, strength_clip, hf_token=""):
        lora_url = (lora_url or "").strip()
        if not lora_url or (strength_model == 0.0 and strength_clip == 0.0):
            return (model, clip)

        dest = _cache_path(lora_url)
        if not os.path.exists(dest):
            _download(lora_url, dest, hf_token)

        lora = comfy.utils.load_torch_file(dest, safe_load=True)
        model, clip = comfy.sd.load_lora_for_models(model, clip, lora, strength_model, strength_clip)
        return (model, clip)


NODE_CLASS_MAPPINGS = {"URLLoraLoader": URLLoraLoader}
NODE_DISPLAY_NAME_MAPPINGS = {"URLLoraLoader": "Load LoRA from URL"}
