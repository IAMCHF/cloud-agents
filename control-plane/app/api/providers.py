"""多供应商管理面：管理员 CRUD 与会话 token 可读的模型目录。"""

from __future__ import annotations

from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field

from app.api.common import components_from
from app.auth import Principal, require_admin
from app.llm_gateway import (
    ProviderNotFoundError,
    ProviderService,
    ProviderValidationError,
    ProviderView,
)

admin_router = APIRouter(prefix="/api/admin/providers", tags=["providers"])
public_router = APIRouter(prefix="/api", tags=["providers"])

_ACTIVE_STATUSES = {"creating", "running"}


class ProviderPayload(BaseModel):
    name: str = Field(min_length=1, max_length=128)
    base_url: str = Field(min_length=1, max_length=512)
    models: list[str] = Field(default_factory=list, max_length=200)
    enabled: bool = True
    api_key: str | None = Field(default=None, max_length=4096)


class ProviderResponse(BaseModel):
    provider_id: str
    name: str
    base_url: str
    models: list[str]
    enabled: bool
    has_api_key: bool
    created_at: datetime
    updated_at: datetime


class ModelEntry(BaseModel):
    model: str
    provider_id: str
    provider_name: str


class ModelListResponse(BaseModel):
    models: list[ModelEntry]


def _providers(request: Request) -> ProviderService:
    service = getattr(request.app.state, "providers", None)
    if not isinstance(service, ProviderService):
        raise HTTPException(status_code=503, detail="provider service not configured")
    return service


def _response(view: ProviderView) -> ProviderResponse:
    return ProviderResponse(
        provider_id=view.provider_id,
        name=view.name,
        base_url=view.base_url,
        models=list(view.models),
        enabled=view.enabled,
        has_api_key=view.has_api_key,
        created_at=view.created_at,
        updated_at=view.updated_at,
    )


@admin_router.get("", response_model=list[ProviderResponse])
async def list_providers(
    request: Request,
    _admin: Annotated[Principal, Depends(require_admin)],
) -> list[ProviderResponse]:
    return [_response(view) for view in await _providers(request).list_providers()]


@admin_router.post("", response_model=ProviderResponse, status_code=201)
async def create_provider(
    payload: ProviderPayload,
    request: Request,
    _admin: Annotated[Principal, Depends(require_admin)],
) -> ProviderResponse:
    try:
        view = await _providers(request).create(
            name=payload.name,
            base_url=payload.base_url,
            models=payload.models,
            enabled=payload.enabled,
            api_key=payload.api_key,
        )
    except ProviderValidationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return _response(view)


@admin_router.put("/{provider_id}", response_model=ProviderResponse)
async def update_provider(
    provider_id: str,
    payload: ProviderPayload,
    request: Request,
    _admin: Annotated[Principal, Depends(require_admin)],
) -> ProviderResponse:
    try:
        view = await _providers(request).update(
            provider_id,
            name=payload.name,
            base_url=payload.base_url,
            models=payload.models,
            enabled=payload.enabled,
            api_key=payload.api_key,
        )
    except ProviderNotFoundError as exc:
        raise HTTPException(status_code=404, detail="供应商不存在") from exc
    except ProviderValidationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return _response(view)


@admin_router.delete("/{provider_id}", status_code=204)
async def delete_provider(
    provider_id: str,
    request: Request,
    _admin: Annotated[Principal, Depends(require_admin)],
) -> None:
    if not await _providers(request).delete(provider_id):
        raise HTTPException(status_code=404, detail="供应商不存在")


@public_router.get("/models", response_model=ModelListResponse)
async def list_models(
    request: Request,
    token: str = Query(default=""),
) -> ModelListResponse:
    """会话 token 可读的模型目录（无密钥）；供输入区合并原生 model/list。"""
    components = components_from(request)
    record = await components.ledger.find_session_by_token(token)
    if record is None or record.status not in _ACTIVE_STATUSES:
        raise HTTPException(status_code=401, detail="session token invalid")
    entries = await _providers(request).public_models()
    return ModelListResponse(models=[ModelEntry(**entry) for entry in entries])
