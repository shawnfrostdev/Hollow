from __future__ import annotations

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    APP_NAME: str = "Hollow API"
    REDIS_URL: str = "redis://localhost:6379"
    CORS_ORIGINS: list[str] = ["http://localhost:3000"]

    # Cloudflare R2 storage. Not used yet.
    R2_ENDPOINT_URL: str = ""
    R2_ACCESS_KEY_ID: str = ""
    R2_SECRET_ACCESS_KEY: str = ""
    R2_BUCKET_NAME: str = "hollow-media"

    # Cookie files for posts and videos that need a login.
    INSTAGRAM_COOKIES_FILE: str = ""
    YOUTUBE_COOKIES_FILE: str = ""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")


settings = Settings()
