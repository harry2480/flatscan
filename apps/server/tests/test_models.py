"""取得済みのモデルを実際に動かす。モデルがない環境では飛ばす。"""

from pathlib import Path

import cv2
import numpy as np
import pytest

from flatscan_server.models import LocalModels

FOLDER = Path(__file__).resolve().parents[1] / "models"
needs_models = pytest.mark.skipif(
    not (FOLDER / "lama.onnx").exists(), reason="node scripts/fetch-models.mjs server が必要"
)


def page() -> np.ndarray:
    image = np.full((1000, 700, 3), 245, np.uint8)
    for y in range(100, 900, 60):
        cv2.putText(image, "FlatScan 2026", (80, y), cv2.FONT_HERSHEY_SIMPLEX, 1.2, (30, 30, 30), 3)
    return image


@needs_models
def test_平らなページの格子はほぼ均等になる():
    grid = np.array(LocalModels(FOLDER).curve(page())).reshape(2, 45, 31)
    assert (np.diff(grid[0], axis=1) > 0).all()
    assert (np.diff(grid[1], axis=0) > 0).all()
    # ページの端を切り落とさない
    assert np.abs(grid[0, :, [0, -1]] - [[0], [1]]).max() < 0.03
    assert np.abs(grid[1, [0, -1]] - [[0], [1]]).max() < 0.06


@needs_models
def test_指の跡を紙の色に近づける():
    image = page()
    mask = np.zeros(image.shape[:2], np.uint8)
    mask[930:, 300:380] = 255
    image[mask > 0] = (200, 140, 110)
    result = LocalModels(FOLDER).repair(image, mask)
    assert np.abs(result[960, 340].astype(int) - 245).max() < 25


def test_文字を読み取る():
    lines = LocalModels(FOLDER).ocr(page())
    assert len(lines) == 14
    assert lines[0]["text"].replace(" ", "") == "FlatScan2026"
    assert 0 < lines[0]["x"] < lines[0]["x"] + lines[0]["width"] < 1
