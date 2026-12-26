"""AI モデル。画像は引数と戻り値だけで受け渡し、ファイルには書かない。"""

import logging
from collections.abc import Callable
from functools import cached_property
from pathlib import Path
from typing import Protocol, TypedDict

import cv2
import numpy as np
import onnxruntime as ort

Image = np.ndarray
"""RGB の uint8（高さ×幅×3）"""

GRID_OUTPUT = "Add.83"
MARGIN = 0.06
"""ページの周りに足す黒い余白の割合。余白がないと、UVDoc はページの端を切り落とす"""


class Line(TypedDict):
    text: str
    x: float
    y: float
    width: float
    height: float
    score: float


class Models(Protocol):
    """モデルを差し替えても、API は変わらない。"""

    def curve(self, image: Image) -> list[float]: ...

    def repair(self, image: Image, mask: np.ndarray) -> Image: ...

    def ocr(self, image: Image) -> list[Line]: ...


def expose_output(model: bytes, name: str) -> bytes:
    """モデルの途中の値を出力に加える。

    ONNX は protobuf なので、graph.output だけを持つ ModelProto を末尾につなぐと結合される。
    """

    def field(tag: int, body: bytes) -> bytes:
        return bytes([tag, len(body)]) + body

    value = field(0x0A, name.encode()) + bytes([0x12, 0x04, 0x0A, 0x02, 0x08, 0x01])
    return model + field(0x3A, field(0x62, value))


def inpaint(image: Image, mask: np.ndarray, fill: Callable[[Image, np.ndarray], Image]) -> Image:
    """塗った範囲ごとに、周りを含めて切り出して fill（512×512）に渡す。範囲の外は変えない。"""
    result = image.copy()
    height, width = mask.shape
    near = cv2.dilate(mask, np.ones((31, 31), np.uint8))
    count, _, stats, _ = cv2.connectedComponentsWithStats(near)
    for x, y, w, h, _ in stats[1:count]:
        side = min(max(512, 2 * w, 2 * h), max(height, width))
        left = int(np.clip(x + w // 2 - side // 2, 0, max(0, width - side)))
        top = int(np.clip(y + h // 2 - side // 2, 0, max(0, height - side)))
        area = np.s_[top : top + side, left : left + side]
        part, part_mask = result[area], mask[area]
        size = (part.shape[1], part.shape[0])
        filled = fill(
            cv2.resize(part, (512, 512), interpolation=cv2.INTER_AREA),
            cv2.resize(part_mask, (512, 512), interpolation=cv2.INTER_NEAREST),
        )
        filled = cv2.resize(filled, size, interpolation=cv2.INTER_CUBIC)
        result[area] = np.where(part_mask[..., None] > 0, filled, part)
    return result


class LocalModels:
    """初めて使うときに読み込む。"""

    def __init__(self, folder: Path) -> None:
        self.folder = folder

    @cached_property
    def _curve(self) -> ort.InferenceSession:
        model = (self.folder / "uvdoc.onnx").read_bytes()
        return ort.InferenceSession(expose_output(model, GRID_OUTPUT))

    @cached_property
    def _lama(self) -> ort.InferenceSession:
        return ort.InferenceSession(str(self.folder / "lama.onnx"))

    @cached_property
    def _ocr(self):
        from rapidocr import RapidOCR

        # 読み取った内容がログに残らないようにする
        # 行の上下を見分ける処理は、正しい向きの行を逆さまにして誤読することがあるため使わない
        engine = RapidOCR(params={"Global.log_level": "critical", "Global.use_cls": False})
        logging.getLogger("RapidOCR").setLevel(logging.CRITICAL)
        return engine

    def curve(self, image: Image) -> list[float]:
        height, width = image.shape[:2]
        x, y = round(width * MARGIN), round(height * MARGIN)
        framed = cv2.copyMakeBorder(image, y, y, x, x, cv2.BORDER_CONSTANT)
        small = cv2.resize(framed, (488, 712), interpolation=cv2.INTER_AREA)
        tensor = small.transpose(2, 0, 1)[None].astype(np.float32) / 255
        (grid,) = self._curve.run([GRID_OUTPUT], {self._curve.get_inputs()[0].name: tensor})
        ratio = (grid + 1) / 2 * (1 + 2 * MARGIN) - MARGIN
        return [round(float(value), 5) for value in ratio.ravel()]

    def repair(self, image: Image, mask: np.ndarray) -> Image:
        def fill(part: Image, part_mask: np.ndarray) -> Image:
            inputs = {
                "image": part.transpose(2, 0, 1)[None].astype(np.float32) / 255,
                "mask": (part_mask[None, None] > 0).astype(np.float32),
            }
            (output,) = self._lama.run(None, inputs)
            return output[0].transpose(1, 2, 0).clip(0, 255).astype(np.uint8)

        return inpaint(image, mask, fill)

    def ocr(self, image: Image) -> list[Line]:
        result = self._ocr(cv2.cvtColor(image, cv2.COLOR_RGB2BGR))
        if result.boxes is None:
            return []
        height, width = image.shape[:2]
        lines: list[Line] = []
        for box, text, score in zip(result.boxes, result.txts, result.scores, strict=True):
            left, top = box.min(axis=0)
            right, bottom = box.max(axis=0)
            lines.append(
                Line(
                    text=text,
                    x=float(left / width),
                    y=float(top / height),
                    width=float((right - left) / width),
                    height=float((bottom - top) / height),
                    score=float(score),
                )
            )
        return lines
