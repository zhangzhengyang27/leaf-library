#!/usr/bin/env python
"""E-20 / D-05 真实语义基线：Chinese-CLIP ViT-B/16 ONNX 跑 50 图固定评估集。

不依赖 torch/transformers：
  - onnxruntime 推理 model.onnx
  - tokenizers 加载 tokenizer.json
  - Pillow 预处理（直接 resize 224，均值/方差同 preprocessor_config）

输出 `e2e/fixtures/ai-eval/chinese-clip-report.json`：
  - 10 个有目标查询的 top1/top5
  - 10 个无目标查询在若干阈值下的误放率
  - 每个查询的 top5 命中与最高分

用法：
  python scripts/ai-probe/eval-chinese-clip.py
  （模型缓存默认 .cache/clip，可用 LEAF_CLIP_MODEL_DIR 覆盖）
"""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path

import numpy as np
import onnxruntime as ort
from PIL import Image
from tokenizers import Tokenizer

ROOT = Path(__file__).resolve().parents[2]
FIXTURES = Path(os.environ.get("LEAF_AI_EVAL_DIR", ROOT / "e2e" / "fixtures" / "ai-eval"))


def find_snapshot() -> Path:
    env = os.environ.get("LEAF_CLIP_MODEL_DIR")
    if env:
        return Path(env)
    hits = list((ROOT / ".cache" / "clip").rglob("model.onnx"))
    if not hits:
        sys.exit("找不到 model.onnx；先下载 Xenova/chinese-clip-vit-base-patch16")
    return hits[0].parent.parent


def preprocess(path: Path) -> np.ndarray:
    img = Image.open(path).convert("RGB").resize((224, 224), Image.BICUBIC)
    x = np.asarray(img, dtype=np.float32) / 255.0
    mean = np.array([0.48145466, 0.4578275, 0.40821073], dtype=np.float32)
    std = np.array([0.26862954, 0.26130258, 0.27577711], dtype=np.float32)
    x = (x - mean) / std
    return np.transpose(x, (2, 0, 1))


def main() -> None:
    manifest = json.loads((FIXTURES / "manifest.json").read_text(encoding="utf-8"))
    snap = find_snapshot()
    session = ort.InferenceSession(
        str(snap / "onnx" / "model.onnx"), providers=["CPUExecutionProvider"]
    )
    tokenizer = Tokenizer.from_file(str(snap / "tokenizer.json"))
    tokenizer.enable_truncation(max_length=52)
    tokenizer.enable_padding(pad_id=0, pad_token="[PAD]", length=52)

    def text_inputs(text: str) -> dict[str, np.ndarray]:
        enc = tokenizer.encode(text)
        return {
            "input_ids": np.array([enc.ids], dtype=np.int64),
            "attention_mask": np.array([enc.attention_mask], dtype=np.int64),
            "pixel_values": np.zeros((1, 3, 224, 224), dtype=np.float32),
        }

    images = [preprocess(FIXTURES / im["file"]) for im in manifest["images"]]
    image_embeds: list[np.ndarray] = []
    for i in range(0, len(images), 10):
        batch = np.stack(images[i : i + 10])
        dummy = tokenizer.encode("图片")
        feeds = {
            "input_ids": np.array([dummy.ids], dtype=np.int64),
            "attention_mask": np.array([dummy.attention_mask], dtype=np.int64),
            "pixel_values": batch,
        }
        out = session.run(["image_embeds"], feeds)[0]
        image_embeds.append(out)
    img = np.concatenate(image_embeds, axis=0)
    img = img / np.linalg.norm(img, axis=1, keepdims=True)

    rows = []
    for q in manifest["queries"]:
        out = session.run(["text_embeds"], text_inputs(q["text"]))[0][0]
        t = out / np.linalg.norm(out)
        scores = img @ t
        order = np.argsort(-scores)
        top5 = [
            {
                "id": manifest["images"][int(idx)]["id"],
                "category": manifest["images"][int(idx)]["category"],
                "score": round(float(scores[int(idx)]), 4),
            }
            for idx in order[:5]
        ]
        rows.append(
            {
                "id": q["id"],
                "text": q["text"],
                "expect": q["expect"],
                "top1": top5[0]["id"],
                "top1Category": top5[0]["category"],
                "top1Score": top5[0]["score"],
                "top5": top5,
            }
        )

    hits = [r for r in rows if r["expect"]]
    misses = [r for r in rows if not r["expect"]]
    metrics = {
        "top1": sum(r["top1Category"] == r["expect"] for r in hits) / len(hits),
        "top5": sum(any(x["category"] == r["expect"] for x in r["top5"]) for r in hits) / len(hits),
    }
    thresholds = [0.2, 0.25, 0.3, 0.35, 0.38, 0.4, 0.41, 0.42, 0.43, 0.44, 0.45, 0.5, 0.55, 0.6]
    sweep = []
    for th in thresholds:
        miss_fp = sum(r["top1Score"] >= th for r in misses) / len(misses)
        hit_pass = sum(r["top1Score"] >= th and r["top1Category"] == r["expect"] for r in hits) / len(hits)
        sweep.append(
            {
                "threshold": th,
                "missFalsePositiveRate": round(miss_fp, 3),
                "hitTop1PassRate": round(hit_pass, 3),
            }
        )
    best = min(
        (s for s in sweep if s["missFalsePositiveRate"] <= 0.1),
        key=lambda s: -s["hitTop1PassRate"],
    )
    report = {
        "model": "Xenova/chinese-clip-vit-base-patch16 (ONNX, 512d)",
        "generatedAt": __import__("datetime").datetime.now().astimezone().isoformat(timespec="seconds"),
        "images": len(manifest["images"]),
        "queries": {"hits": len(hits), "misses": len(misses)},
        "metrics": {k: round(v, 3) for k, v in metrics.items()},
        "recommendedThreshold": best["threshold"],
        "thresholdSweep": sweep,
        "rows": rows,
    }
    out = FIXTURES / "chinese-clip-report.json"
    out.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"model={report['model']}")
    print(f"top1={metrics['top1']:.2f} top5={metrics['top5']:.2f} recommended={best['threshold']}")
    for r in rows:
        print(f"{r['id']:8} {r['text']:12} -> {r['top1']:10} {r['top1Score']:.3f} expect={r['expect']}")
    print(f"report: {out}")


if __name__ == "__main__":
    main()
