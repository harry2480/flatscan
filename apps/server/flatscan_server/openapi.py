"""API 仕様を openapi.json に書き出す。使い方: uv run python -m flatscan_server.openapi"""

import json
from pathlib import Path

from .app import create_app
from .config import MIN_TOKEN_LENGTH, Config
from .models import LocalModels

PATH = Path(__file__).resolve().parents[1] / "openapi.json"


def render() -> str:
    config = Config(token="x" * MIN_TOKEN_LENGTH, origins=())
    app = create_app(config, LocalModels(config.models))
    return json.dumps(app.openapi(), ensure_ascii=False, indent="\t") + "\n"


if __name__ == "__main__":
    PATH.write_text(render(), encoding="utf-8")
