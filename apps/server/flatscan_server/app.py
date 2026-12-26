"""FlatScan Web の AI 処理を引き受ける API。

画像はメモリの中だけで扱い、保存もログへの出力もしない。
"""

import asyncio
import io
import logging
from collections.abc import Callable
from typing import Annotated, Literal

import cv2
import numpy as np
from fastapi import Depends, FastAPI, File, HTTPException, Response
from fastapi.security import HTTPBearer
from PIL import Image as PillowImage
from PIL import ImageOps
from pydantic import BaseModel
from starlette.formparsers import MultiPartParser
from starlette.middleware.cors import CORSMiddleware

from .config import Config, load_config
from .guard import Guard
from .models import Image, LocalModels, Models

logger = logging.getLogger("flatscan")

OCR_VERSION = "RapidOCR 3 / PP-OCRv6"


class Status(BaseModel):
    status: Literal["ok"] = "ok"


class Curve(BaseModel):
    grid: list[float]
    """補正前の画像での位置（0〜1）。31 列×45 行の点を行の順に並べた x、続けて y"""


class Box(BaseModel):
    """位置は画像に対する割合"""

    text: str
    x: float
    y: float
    width: float
    height: float


class TextLine(Box):
    words: list[Box]


class Text(BaseModel):
    lines: list[TextLine]
    confidence: int
    modelVersion: str


ImageFile = Annotated[bytes, File(description="JPEG または PNG の画像")]


def create_app(config: Config, models: Models) -> FastAPI:
    # 受け取った画像が一時ファイルに書かれないよう、上限までメモリに置く
    MultiPartParser.spool_max_size = config.max_bytes + 1

    app = FastAPI(
        title="FlatScan サーバー",
        version="1.0.0",
        description="画像は処理の間だけメモリに置き、保存しません。",
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
        # 実際に確かめるのは Guard で、ここでは API 仕様に載せるだけ
        dependencies=[Depends(HTTPBearer(auto_error=False))],
    )
    app.add_middleware(Guard, config=config)
    # 断ったときの応答にも必要なため、いちばん外側に置く
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(config.origins),
        allow_methods=["GET", "POST"],
        allow_headers=["Authorization"],
    )
    # 同時に動かしてメモリを使い切らないよう、1 つずつ処理する
    turn = asyncio.Semaphore(1)

    def decode(data: bytes, mode: Literal["RGB", "L"]) -> np.ndarray:
        try:
            with PillowImage.open(io.BytesIO(data), formats=("JPEG", "PNG")) as image:
                if image.width * image.height > config.max_pixels:
                    raise HTTPException(413, "画像が大きすぎます")
                return np.array(ImageOps.exif_transpose(image).convert(mode))
        except (OSError, ValueError, SyntaxError, PillowImage.DecompressionBombError):
            raise HTTPException(422, "画像を読み込めません") from None

    async def limited[T](work: Callable[[], T]) -> T:
        expired = False

        async def run() -> T | None:
            async with turn:
                # 順番を待つ間に時間切れになった処理は、始めずに画像を捨てる
                return None if expired else await asyncio.to_thread(work)

        # 始めた処理は途中で止められないため、時間切れの後も終わるまで次を始めない
        task = asyncio.create_task(run())
        task.add_done_callback(lambda done: done.cancelled() or done.exception())
        try:
            return await asyncio.wait_for(asyncio.shield(task), config.timeout)
        except TimeoutError:
            expired = True
            raise HTTPException(504, "時間内に終わりませんでした") from None
        except HTTPException:
            raise
        except Exception as error:
            # 例外の文面に画像や文字が混ざることがあるため、種類だけを残す。
            # そのまま投げると、uvicorn が全文をログに出す
            logger.error("処理に失敗しました: %s", type(error).__name__)
            raise HTTPException(500, "処理できませんでした") from None

    @app.get("/v1/status")
    async def status() -> Status:
        """つながるかと、アクセスキーが合っているかを確かめる。"""
        return Status()

    @app.post("/v1/curve")
    async def curve(image: ImageFile) -> Curve:
        """ページの曲がりを直すための格子を求める。"""
        return Curve(grid=await limited(lambda: models.curve(decode(image, "RGB"))))

    @app.post(
        "/v1/repair",
        response_class=Response,
        responses={200: {"content": {"image/jpeg": {}}}},
    )
    async def repair(
        image: ImageFile,
        mask: Annotated[bytes, File(description="同じ大きさの画像。白い部分を修復する")],
    ) -> Response:
        """塗った範囲を周りに合わせて描き直す。隠れた内容を復元するものではない。"""

        def work() -> bytes:
            pixels: Image = decode(image, "RGB")
            area = (decode(mask, "L") > 127).astype(np.uint8) * 255
            if area.shape != pixels.shape[:2]:
                raise HTTPException(422, "画像と範囲の大きさが違います")
            result = cv2.cvtColor(models.repair(pixels, area), cv2.COLOR_RGB2BGR)
            return cv2.imencode(".jpg", result, [cv2.IMWRITE_JPEG_QUALITY, 95])[1].tobytes()

        return Response(await limited(work), media_type="image/jpeg")

    @app.post("/v1/ocr")
    async def ocr(image: ImageFile) -> Text:
        """文字と位置を読み取る。"""
        lines = await limited(lambda: models.ocr(decode(image, "RGB")))
        scores = [line["score"] for line in lines]
        return Text(
            lines=[TextLine(**line, words=[Box(**line)]) for line in lines],
            confidence=round(100 * sum(scores) / len(scores)) if scores else 0,
            modelVersion=OCR_VERSION,
        )

    return app


def main_app() -> FastAPI:
    """uvicorn --factory から呼ぶ。"""
    config = load_config()
    return create_app(config, LocalModels(config.models))
