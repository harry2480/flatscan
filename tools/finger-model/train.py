"""指の領域を見つける小さなモデルを学習し、ONNX で書き出す。

使い方: uv run --python 3.12 --with torch --with onnx --with onnxscript --with onnxruntime \
        --with opencv-python-headless --with pillow python tools/finger-model/train.py
"""

import argparse
import os
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
import torch
from torch import nn
from torch.nn import functional as F

from data import H, W, sample

OUTPUT = Path(__file__).resolve().parents[2] / "apps/webapp/src/ai/models/finger.onnx"


def block(a: int, b: int, stride: int = 1) -> nn.Sequential:
    return nn.Sequential(
        nn.Conv2d(a, a, 3, stride, 1, groups=a, bias=False), nn.BatchNorm2d(a), nn.ReLU(),
        nn.Conv2d(a, b, 1, bias=False), nn.BatchNorm2d(b), nn.ReLU(),
    )  # fmt: skip


class FingerNet(nn.Module):
    def __init__(self, widths=(16, 32, 64, 96, 128)):
        super().__init__()
        self.stem = nn.Sequential(nn.Conv2d(3, widths[0], 3, 2, 1, bias=False), nn.BatchNorm2d(widths[0]), nn.ReLU())
        self.down = nn.ModuleList(
            nn.Sequential(block(a, b, 2), block(b, b), block(b, b)) for a, b in zip(widths, widths[1:])
        )
        self.up = nn.ModuleList(
            nn.Sequential(block(a + b, b), block(b, b)) for a, b in zip(widths[:0:-1], widths[-2::-1])
        )
        self.head = nn.Conv2d(widths[0], 1, 1)

    def forward(self, image):
        x = self.stem(image / 127.5 - 1)
        skips = []
        for layer in self.down:
            skips.append(x)
            x = layer(x)
        for layer, skip in zip(self.up, reversed(skips)):
            x = layer(torch.cat([F.interpolate(x, scale_factor=2.0, mode="nearest"), skip], 1))
        return torch.sigmoid(F.interpolate(self.head(x), scale_factor=2.0, mode="bilinear", align_corners=False))


def build(seeds: range) -> tuple[torch.Tensor, torch.Tensor]:
    with ProcessPoolExecutor(max(1, (os.cpu_count() or 2) - 2)) as pool:
        pairs = list(pool.map(sample, seeds, chunksize=32))
    images = torch.from_numpy(np.stack([p[0] for p in pairs])).permute(0, 3, 1, 2)
    return images, torch.from_numpy(np.stack([p[1] for p in pairs]))[:, None]


def main() -> None:
    args = argparse.ArgumentParser()
    args.add_argument("--samples", type=int, default=12000)
    args.add_argument("--epochs", type=int, default=24)
    options = args.parse_args()
    torch.manual_seed(0)
    device = "cuda" if torch.cuda.is_available() else "mps" if torch.backends.mps.is_available() else "cpu"
    images, masks = build(range(options.samples))
    test_images, test_masks = build(range(10_000_000, 10_001_000))
    model = FingerNet().to(device)
    print(sum(p.numel() for p in model.parameters()), "parameters", device, flush=True)
    optimizer = torch.optim.AdamW(model.parameters(), 3e-3, weight_decay=1e-3)
    batch = 64
    steps = len(images) // batch
    schedule = torch.optim.lr_scheduler.OneCycleLR(optimizer, 4e-3, total_steps=steps * options.epochs)
    for epoch in range(options.epochs):
        model.train()
        order = torch.randperm(len(images))
        for step in range(steps):
            index = order[step * batch : (step + 1) * batch]
            x, y = images[index].to(device).float(), masks[index].to(device).float()
            if torch.rand(()) < 0.5:
                x, y = x.flip(3), y.flip(3)
            p = model(x).clamp(1e-5, 1 - 1e-5)
            dice = 1 - (2 * (p * y).sum((1, 2, 3)) + 1) / (p.sum((1, 2, 3)) + y.sum((1, 2, 3)) + 1)
            loss = F.binary_cross_entropy(p, y) * 2 + dice.mean()
            optimizer.zero_grad()
            loss.backward()
            optimizer.step()
            schedule.step()
        print(epoch, round(loss.item(), 4), flush=True)

    model.eval().cpu()
    with torch.no_grad():
        found = torch.cat([model(x.float()) for x in test_images.split(64)]) > 0.5
    truth = test_masks > 0
    has = truth.sum((1, 2, 3)) > 20
    inter, union = (found & truth).sum((1, 2, 3)), (found | truth).sum((1, 2, 3))
    iou = (inter / union.clamp(min=1))[has]
    print("合成画像での評価: 指あり", int(has.sum()), "IoU平均", round(iou.mean().item(), 3), "IoU0.5以上", round((iou > 0.5).float().mean().item(), 3))
    print("指なしの誤検出率", round((found[~has].sum((1, 2, 3)) > 60).float().mean().item(), 3))

    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    torch.onnx.export(model, torch.zeros(1, 3, H, W), str(OUTPUT), input_names=["image"], output_names=["mask"], opset_version=17, dynamo=False)
    print(OUTPUT, OUTPUT.stat().st_size)


if __name__ == "__main__":
    main()
