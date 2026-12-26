"""環境変数から読む設定。"""

import os
from dataclasses import dataclass
from pathlib import Path

MIN_TOKEN_LENGTH = 32


@dataclass(frozen=True)
class Config:
    token: str
    """利用者だけが知るアクセスキー"""
    origins: tuple[str, ...]
    """接続を許す FlatScan Web のアドレス"""
    models: Path = Path(__file__).resolve().parents[1] / "models"
    timeout: float = 50.0
    """1 回の処理にかける時間の上限（秒）"""
    max_bytes: int = 20 * 1024 * 1024
    max_pixels: int = 20_000_000

    def __post_init__(self) -> None:
        if len(self.token) < MIN_TOKEN_LENGTH:
            raise ValueError(f"FLATSCAN_TOKEN は {MIN_TOKEN_LENGTH} 文字以上にしてください")
        if "*" in self.origins:
            raise ValueError("FLATSCAN_ORIGINS に * は使えません")


def load_config() -> Config:
    origins = os.environ.get("FLATSCAN_ORIGINS", "").split(",")
    return Config(
        token=os.environ.get("FLATSCAN_TOKEN", ""),
        origins=tuple(origin.strip() for origin in origins if origin.strip()),
    )
