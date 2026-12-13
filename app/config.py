"""Typed settings. The application reads the root .env; only public flags reach the browser."""
from functools import lru_cache
from pathlib import Path
import secrets
from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT = Path(__file__).resolve().parents[1]
VERSION = "listed-1.0.0"
ALGO = "listed-algo-1"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=str(ROOT / ".env"), extra="ignore")
    app_mode: str = "fixture"
    data_dir: str = "./var"
    public_origin: str = "http://localhost:8000"
    coingecko_api_key: str = ""
    solana_rpc_url: str = ""
    cg_rpm: int = 100
    cg_day_limit: int = 6000
    rpc_rpm: int = 30
    cg_access_until: str = "2026-12-31"
    sender_hmac_key: str = ""
    page_cap: int = 160
    peer_page_cap: int = 40
    publication_ttl_hours: int = 168

    @property
    def data_path(self) -> Path:
        p = Path(self.data_dir)
        p = p if p.is_absolute() else ROOT / p
        p.mkdir(parents=True, exist_ok=True)
        return p

    @property
    def db_path(self) -> Path:
        # the live database is always separate from the fixture database
        return self.data_path / f"listed-{self.app_mode}.db"

    def hmac_key(self) -> bytes:
        """Project-only random secret (>=32 bytes), generated once outside Git."""
        if self.sender_hmac_key:
            raw = self.sender_hmac_key.encode()
            if len(raw) < 32:
                raise RuntimeError("SENDER_HMAC_KEY must be at least 32 bytes")
            return raw
        f = self.data_path / "sender.key"
        if not f.exists():
            f.write_text(secrets.token_hex(32))
            f.chmod(0o600)
        return f.read_text().strip().encode()

    def require_live(self):
        if self.app_mode not in ("fixture", "live"):
            raise RuntimeError("APP_MODE must be fixture or live")
        if self.app_mode == "live" and not self.coingecko_api_key.strip():
            raise RuntimeError("live mode refused: COINGECKO_API_KEY is missing")


@lru_cache
def settings() -> Settings:
    return Settings()
