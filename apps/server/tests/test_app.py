import io
import logging
import tempfile
import time

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image

from flatscan_server.app import create_app
from flatscan_server.config import Config
from flatscan_server.models import inpaint
from flatscan_server.openapi import PATH, render

TOKEN = "t" * 32
ORIGIN = "https://scan.example"
AUTH = {"Authorization": f"Bearer {TOKEN}"}


class FakeModels:
    def __init__(self) -> None:
        self.calls = 0

    def curve(self, image):
        self.calls += 1
        return [0.5] * (2 * 45 * 31)

    def repair(self, image, mask):
        self.calls += 1
        result = image.copy()
        result[mask > 0] = (255, 0, 0)
        return result

    def ocr(self, image):
        self.calls += 1
        return [{"text": "秘密の文", "x": 0, "y": 0, "width": 1, "height": 0.1, "score": 0.9}]


def picture(width=60, height=80, color=(200, 200, 200), kind="JPEG") -> bytes:
    out = io.BytesIO()
    Image.new("RGB", (width, height), color).save(out, kind)
    return out.getvalue()


def client(models=None, **options) -> TestClient:
    config = Config(token=TOKEN, origins=(ORIGIN,), **options)
    return TestClient(create_app(config, models or FakeModels()), raise_server_exceptions=False)


@pytest.mark.parametrize("headers", [{}, {"Authorization": "Bearer x"}, {"Authorization": TOKEN}])
def test_アクセスキーが違うと処理しない(headers):
    models = FakeModels()
    response = client(models).post("/v1/curve", files={"image": picture()}, headers=headers)
    assert response.status_code == 401
    assert models.calls == 0


def test_短いアクセスキーとすべての接続元の許可では起動しない():
    with pytest.raises(ValueError, match="32"):
        Config(token="short", origins=())
    with pytest.raises(ValueError, match="ORIGINS"):
        Config(token=TOKEN, origins=("*",))


def test_許した接続元だけに応答を読ませる():
    app = client()
    asked = {"Access-Control-Request-Method": "POST"}
    allowed = app.options("/v1/curve", headers={**asked, "Origin": ORIGIN})
    denied = app.options("/v1/curve", headers={**asked, "Origin": "https://evil.example"})
    assert allowed.headers["access-control-allow-origin"] == ORIGIN
    assert "access-control-allow-origin" not in denied.headers
    # 断った応答も、理由を画面に出せるように読める必要がある
    refused = app.get("/v1/status", headers={"Origin": ORIGIN})
    assert refused.status_code == 401
    assert refused.headers["access-control-allow-origin"] == ORIGIN


def test_曲がりを直す格子を返す():
    response = client().post("/v1/curve", files={"image": picture()}, headers=AUTH)
    assert response.status_code == 200
    assert len(response.json()["grid"]) == 2 * 45 * 31


def test_白く塗った範囲だけを修復する():
    mask = np.zeros((80, 60), np.uint8)
    mask[:40] = 255
    files = {"image": picture(), "mask": cv2.imencode(".png", mask)[1].tobytes()}
    response = client().post("/v1/repair", files=files, headers=AUTH)
    assert response.status_code == 200
    result = np.array(Image.open(io.BytesIO(response.content)))
    assert result.shape == (80, 60, 3)
    assert result[10, 30, 0] > 240 and result[10, 30, 1] < 20
    assert abs(int(result[70, 30, 1]) - 200) < 5


def test_文字と位置を返す():
    body = client().post("/v1/ocr", files={"image": picture()}, headers=AUTH).json()
    assert body["confidence"] == 90
    assert body["lines"][0]["text"] == "秘密の文"
    assert body["lines"][0]["words"][0]["height"] == 0.1


def test_読み込めない画像と大きすぎる画像を断る():
    app = client(max_bytes=5000, max_pixels=10_000)
    bad = app.post("/v1/curve", files={"image": b"not an image"}, headers=AUTH)
    pixels = app.post("/v1/curve", files={"image": picture(200, 200)}, headers=AUTH)
    size = app.post("/v1/curve", files={"image": b"0" * 6000}, headers=AUTH)

    def stream():
        yield b"--x\r\n" + b"0" * 6000

    form = {"Content-Type": "multipart/form-data; boundary=x"}
    unknown = app.post("/v1/curve", content=stream(), headers={**AUTH, **form})
    assert [r.status_code for r in (bad, pixels, size)] == [422, 413, 413]
    # 大きさを書かずに送られたときは、読んでいる途中で止める
    assert unknown.status_code == 400


def test_大きさの違う範囲を断る():
    files = {"image": picture(), "mask": picture(10, 10)}
    assert client().post("/v1/repair", files=files, headers=AUTH).status_code == 422


def test_時間内に終わらないと_504_を返し_その後も使える():
    class Slow(FakeModels):
        def curve(self, image):
            time.sleep(0.4)
            return super().curve(image)

    with client(Slow(), timeout=0.1) as app:
        files = {"image": picture()}
        assert app.post("/v1/curve", files=files, headers=AUTH).status_code == 504
        time.sleep(0.5)
        assert app.post("/v1/ocr", files=files, headers=AUTH).status_code == 200


def test_画像をファイルに書かず_内容をログに残さない(monkeypatch, caplog):
    class Broken(FakeModels):
        def ocr(self, image):
            raise RuntimeError("秘密の文")

    def refuse(*_):
        raise AssertionError("一時ファイルに書こうとした")

    monkeypatch.setattr(tempfile.SpooledTemporaryFile, "rollover", refuse)
    noise = np.random.default_rng(0).integers(0, 255, (1200, 1200, 3), np.uint8)
    large = cv2.imencode(".png", noise)[1].tobytes()
    assert len(large) > 2 * 1024 * 1024
    app = client(Broken())
    with caplog.at_level(logging.DEBUG):
        assert app.post("/v1/curve", files={"image": large}, headers=AUTH).status_code == 200
        failed = app.post("/v1/ocr", files={"image": large}, headers=AUTH)
    assert failed.status_code == 500
    assert "秘密の文" not in failed.text
    assert "秘密の文" not in caplog.text
    assert "RuntimeError" in caplog.text


def test_修復は塗った範囲の外を変えない():
    image = np.random.default_rng(1).integers(0, 255, (900, 700, 3), np.uint8)
    mask = np.zeros((900, 700), np.uint8)
    mask[850:, 300:360] = 255
    mask[100:140, :30] = 255
    result = inpaint(image, mask, lambda part, _: np.full_like(part, 7))
    assert (result[mask > 0] == 7).all()
    assert (result[mask == 0] == image[mask == 0]).all()


def test_openapi_json_が今の_API_と一致する():
    # 違うときは uv run python -m flatscan_server.openapi で書き出し直す
    assert PATH.read_text(encoding="utf-8") == render()
