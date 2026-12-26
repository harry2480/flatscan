"""画像を受け取る前に、アクセスキーと大きさを確かめる。"""

import secrets

from starlette.datastructures import Headers
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from .config import Config


class TooLarge(Exception):
    pass


class Guard:
    """FastAPI は本文を読み終えてから認証するため、その手前で断る。"""

    def __init__(self, app: ASGIApp, config: Config) -> None:
        self.app = app
        self.config = config

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        headers = Headers(scope=scope)
        expected = f"Bearer {self.config.token}".encode()
        given = headers.get("authorization", "").encode()
        if not secrets.compare_digest(given, expected):
            await JSONResponse({"detail": "認証できません"}, 401)(scope, receive, send)
            return

        limit = self.config.max_bytes
        too_large = JSONResponse({"detail": "画像が大きすぎます"}, 413)
        length = headers.get("content-length", "0")
        if not length.isdigit() or int(length) > limit:
            await too_large(scope, receive, send)
            return

        received = 0

        async def limited() -> Message:
            # 大きさを偽ったり、書かずに送ったりしたときも止める
            nonlocal received
            message = await receive()
            received += len(message.get("body", b""))
            if received > limit:
                raise TooLarge
            return message

        try:
            await self.app(scope, limited, send)
        except TooLarge:
            await too_large(scope, receive, send)
