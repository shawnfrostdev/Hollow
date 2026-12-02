from __future__ import annotations

import asyncio
from typing import Any

from arq.connections import RedisSettings

from app.config import settings


async def health_ping_task(ctx: dict[str, Any]) -> dict[str, str]:
    """Sample arq background task to verify worker health."""
    await asyncio.sleep(0.1)
    return {"status": "ok"}


class WorkerSettings:
    """arq worker configuration."""

    redis_settings = RedisSettings.from_dsn(settings.REDIS_URL)
    functions = [health_ping_task]
    max_jobs = 4
    job_timeout = 600
