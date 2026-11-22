"""多供应商配置：校验、密钥加密与按模型路由查询。"""

from __future__ import annotations

import secrets
from dataclasses import dataclass
from datetime import datetime
from urllib.parse import urlsplit

from app.config import Settings
from app.ledger import Ledger, ProviderRecord
from app.llm_gateway.secrets import SecretBox, SecretKeyError

_MAX_MODELS = 200
_MAX_MODEL_LENGTH = 128


class ProviderValidationError(ValueError):
    """供应商配置不合法（URL/模型/密钥）。"""


class ProviderNotFoundError(LookupError):
    """供应商不存在。"""


class ProviderKeyUnavailableError(RuntimeError):
    """供应商密钥存在但无法解密（主密钥缺失或不匹配）。"""


@dataclass(frozen=True)
class ProviderView:
    provider_id: str
    name: str
    base_url: str
    models: tuple[str, ...]
    enabled: bool
    has_api_key: bool
    created_at: datetime
    updated_at: datetime


@dataclass(frozen=True)
class ProviderCredentials:
    provider_id: str
    base_url: str
    api_key: str


class ProviderService:
    def __init__(self, *, ledger: Ledger, settings: Settings) -> None:
        self._ledger = ledger
        self._settings = settings

    async def list_providers(self) -> list[ProviderView]:
        return [_view(record) for record in await self._ledger.list_llm_providers()]

    async def create(
        self,
        *,
        name: str,
        base_url: str,
        models: list[str],
        enabled: bool,
        api_key: str | None,
    ) -> ProviderView:
        normalized_models = await self._normalize_models(models, exclude_id=None)
        key = (api_key or "").strip()
        ciphertext = None
        if key != "":
            ciphertext = self._secret_box().encrypt(key)
        record = await self._ledger.create_llm_provider(
            provider_id=f"prov-{secrets.token_hex(6)}",
            name=_require_name(name),
            base_url=self._validate_base_url(base_url),
            models=normalized_models,
            enabled=enabled,
            api_key_ciphertext=ciphertext,
        )
        return _view(record)

    async def update(
        self,
        provider_id: str,
        *,
        name: str,
        base_url: str,
        models: list[str],
        enabled: bool,
        api_key: str | None,
    ) -> ProviderView:
        existing = await self._ledger.get_llm_provider(provider_id)
        if existing is None:
            raise ProviderNotFoundError(provider_id)
        normalized_models = await self._normalize_models(models, exclude_id=provider_id)
        key = (api_key or "").strip()
        ciphertext = existing.api_key_ciphertext if key == "" else self._secret_box().encrypt(key)
        record = await self._ledger.update_llm_provider(
            provider_id,
            name=_require_name(name),
            base_url=self._validate_base_url(base_url),
            models=normalized_models,
            enabled=enabled,
            api_key_ciphertext=ciphertext,
        )
        if record is None:
            raise ProviderNotFoundError(provider_id)
        return _view(record)

    async def delete(self, provider_id: str) -> bool:
        return await self._ledger.delete_llm_provider(provider_id)

    async def public_models(self) -> list[dict[str, str]]:
        """启用供应商的模型目录；只暴露模型与供应商名，不含地址与密钥。"""
        providers = await self._ledger.list_llm_providers(enabled_only=True)
        return [
            {
                "model": model,
                "provider_id": provider.provider_id,
                "provider_name": provider.name,
            }
            for provider in providers
            for model in provider.models
        ]

    async def credentials_for_model(self, model: str) -> ProviderCredentials | None:
        if model == "":
            return None
        for provider in await self._ledger.list_llm_providers(enabled_only=True):
            if model not in provider.models:
                continue
            return ProviderCredentials(
                provider_id=provider.provider_id,
                base_url=provider.base_url,
                api_key=self._decrypt_key(provider),
            )
        return None

    def _decrypt_key(self, provider: ProviderRecord) -> str:
        if provider.api_key_ciphertext is None:
            return ""
        try:
            return self._secret_box().decrypt(provider.api_key_ciphertext)
        except SecretKeyError as exc:
            raise ProviderKeyUnavailableError(f"供应商 {provider.name} 的密钥无法解密") from exc

    def _secret_box(self) -> SecretBox:
        try:
            return SecretBox.from_base64(self._settings.llm_provider_secret_key)
        except SecretKeyError as exc:
            raise ProviderValidationError(str(exc)) from exc

    async def _normalize_models(self, models: list[str], *, exclude_id: str | None) -> list[str]:
        cleaned: list[str] = []
        seen: set[str] = set()
        for raw in models:
            model = raw.strip()
            if model == "":
                continue
            if len(model) > _MAX_MODEL_LENGTH or any(ord(char) < 32 for char in model):
                raise ProviderValidationError(f"模型 ID 不合法：{model[:32]}")
            if model not in seen:
                seen.add(model)
                cleaned.append(model)
        if len(cleaned) > _MAX_MODELS:
            raise ProviderValidationError(f"单个供应商最多 {_MAX_MODELS} 个模型")
        for other in await self._ledger.list_llm_providers():
            if other.provider_id == exclude_id:
                continue
            overlap = seen.intersection(other.models)
            if overlap:
                raise ProviderValidationError(
                    f"模型 {sorted(overlap)[0]} 已被供应商 {other.name} 使用"
                )
        return cleaned

    def _validate_base_url(self, value: str) -> str:
        url = value.strip().rstrip("/")
        parsed = urlsplit(url)
        if parsed.scheme not in {"http", "https"}:
            raise ProviderValidationError("base_url 只允许 http/https")
        if not parsed.hostname:
            raise ProviderValidationError("base_url 缺少主机名")
        if parsed.username is not None or parsed.password is not None:
            raise ProviderValidationError("base_url 不允许包含用户信息")
        if parsed.query or parsed.fragment:
            raise ProviderValidationError("base_url 不允许包含查询串或片段")
        allow = self._settings.llm_allow_host_set
        if allow:
            host = parsed.hostname.lower()
            candidate = f"{host}:{parsed.port}" if parsed.port is not None else host
            if host not in allow and candidate not in allow:
                raise ProviderValidationError(f"base_url 主机 {host} 不在允许列表")
        return url


def _require_name(value: str) -> str:
    name = value.strip()
    if name == "":
        raise ProviderValidationError("供应商名称不能为空")
    if len(name) > 128:
        raise ProviderValidationError("供应商名称过长")
    return name


def _view(record: ProviderRecord) -> ProviderView:
    return ProviderView(
        provider_id=record.provider_id,
        name=record.name,
        base_url=record.base_url,
        models=record.models,
        enabled=record.enabled,
        has_api_key=record.api_key_ciphertext is not None,
        created_at=record.created_at,
        updated_at=record.updated_at,
    )
