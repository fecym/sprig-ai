from __future__ import annotations

from typing import Annotated, Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel

from app.api.schemas.common import ApiResponse, success_response
from app.core.config import Settings, get_settings

router = APIRouter(tags=["system"])


class HealthData(BaseModel):
    status: Literal["ok"] = "ok"
    service: str
    version: str
    environment: str


@router.get("/health", response_model=ApiResponse[HealthData], summary="Service health check")
async def health_check(
    settings: Annotated[Settings, Depends(get_settings)],
) -> ApiResponse[HealthData]:
    return success_response(
        HealthData(
            service=settings.app_name,
            version=settings.app_version,
            environment=settings.app_env.value,
        )
    )
