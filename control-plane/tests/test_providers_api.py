"""多供应商管理面：权限、密钥不回显、模型目录与网关路由。"""

from __future__ import annotations

import base64
from pathlib import Path
from typing import cast

import httpx
from fastapi.testclient import TestClient

from app.bootstrap import Components
from app.bridge.hub import SessionHub
from app.config import Settings
from app.main import create_app
from tests.fakes.components import build_test_components

ADMIN_TOKEN = "admin-token"
MASTER_KEY = base64.b64encode(b"k" * 32).decode()
HEADERS = {"Authorization": f"Bearer {ADMIN_TOKEN}"}


def _settings(tmp_path: Path, *, admin_subjects: str = "", allow_hosts: str = "") -> Settings:
    return Settings(
        public_base_url="http://cp:8000",
        p1_auth_token=ADMIN_TOKEN,
        p1_owner="admin",
        admin_subjects=admin_subjects,
        opensandbox_base_url="http://osb",
        sandbox_image="img:test",
        sandbox_start_timeout_seconds=5,
        max_active_sessions=4,
        workspace_host_root=str(tmp_path / "volumes"),
        database_url=f"sqlite+aiosqlite:///{tmp_path / 'providers.db'}",
        volume_backend="host",
        llm_upstream_base_url="http://global/v1",
        llm_api_key="global-key",
        llm_provider_secret_key=MASTER_KEY,
        llm_upstream_allow_hosts=allow_hosts,
    )


def _client(
    tmp_path: Path,
    *,
    admin_subjects: str = "",
    allow_hosts: str = "",
    upstream: httpx.MockTransport | None = None,
) -> TestClient:
    settings = _settings(tmp_path, admin_subjects=admin_subjects, allow_hosts=allow_hosts)

    async def factory(resolved: Settings, hub: SessionHub) -> Components:
        return await build_test_components(resolved, hub, llm_transport=upstream)

    return TestClient(create_app(settings=settings, components_factory=factory))


def _create_provider(
    client: TestClient,
    *,
    name: str = "Provider A",
    base_url: str = "http://provider-a/v1",
    models: list[str] | None = None,
    api_key: str = "provider-key",
) -> dict[str, object]:
    response = client.post(
        "/api/admin/providers",
        headers=HEADERS,
        json={
            "name": name,
            "base_url": base_url,
            "models": models if models is not None else ["model-a", "model-b"],
            "enabled": True,
            "api_key": api_key,
        },
    )
    assert response.status_code == 201, response.text
    return cast(dict[str, object], response.json())


def test_provider_admin_requires_admin_subject(tmp_path: Path) -> None:
    with _client(tmp_path, admin_subjects="someone-else") as client:
        assert client.get("/api/admin/providers", headers=HEADERS).status_code == 403
        assert (
            client.post(
                "/api/admin/providers",
                headers=HEADERS,
                json={"name": "A", "base_url": "http://a/v1", "models": []},
            ).status_code
            == 403
        )


def test_provider_crud_never_returns_the_key(tmp_path: Path) -> None:
    with _client(tmp_path) as client:
        created = _create_provider(client)
        assert created["has_api_key"] is True
        assert created["models"] == ["model-a", "model-b"]
        assert "api_key" not in created
        assert "api_key_ciphertext" not in created

        listed = client.get("/api/admin/providers", headers=HEADERS)
        assert listed.status_code == 200
        assert listed.json()[0]["provider_id"] == created["provider_id"]
        assert "provider-key" not in listed.text

        provider_id = created["provider_id"]
        updated = client.put(
            f"/api/admin/providers/{provider_id}",
            headers=HEADERS,
            json={
                "name": "Provider A+",
                "base_url": "http://provider-a/v1",
                "models": ["model-a"],
                "enabled": False,
                "api_key": "",
            },
        )
        assert updated.status_code == 200
        assert updated.json()["has_api_key"] is True
        assert updated.json()["enabled"] is False

        assert (
            client.delete(f"/api/admin/providers/{provider_id}", headers=HEADERS).status_code == 204
        )
        assert client.get("/api/admin/providers", headers=HEADERS).json() == []


def test_provider_rejects_invalid_url_and_duplicate_models(tmp_path: Path) -> None:
    with _client(tmp_path) as client:
        for base_url in (
            "ftp://provider-a/v1",
            "http://user:pass@provider-a/v1",
            "http://provider-a/v1?x=1",
        ):
            response = client.post(
                "/api/admin/providers",
                headers=HEADERS,
                json={"name": "Bad", "base_url": base_url, "models": []},
            )
            assert response.status_code == 400

        _create_provider(client)
        duplicate = client.post(
            "/api/admin/providers",
            headers=HEADERS,
            json={
                "name": "Provider B",
                "base_url": "http://provider-b/v1",
                "models": ["model-b"],
            },
        )
        assert duplicate.status_code == 400
        assert "model-b" in duplicate.json()["detail"]


def test_provider_base_url_respects_host_allowlist(tmp_path: Path) -> None:
    with _client(tmp_path, allow_hosts="provider-a") as client:
        allowed = _create_provider(client)
        assert allowed["base_url"] == "http://provider-a/v1"

        blocked = client.post(
            "/api/admin/providers",
            headers=HEADERS,
            json={"name": "B", "base_url": "http://provider-b/v1", "models": []},
        )
        assert blocked.status_code == 400


def test_public_model_list_uses_session_token(tmp_path: Path) -> None:
    with _client(tmp_path) as client:
        _create_provider(client)
        session = client.post("/api/sessions", headers=HEADERS)
        token = session.json()["session_token"]

        models = client.get("/api/models", params={"token": token})
        assert models.status_code == 200
        payload = models.json()["models"]
        assert [(entry["model"], entry["provider_name"]) for entry in payload] == [
            ("model-a", "Provider A"),
            ("model-b", "Provider A"),
        ]
        assert len({entry["provider_id"] for entry in payload}) == 1
        assert "provider-key" not in models.text
        assert client.get("/api/models", params={"token": "wrong"}).status_code == 401


def test_gateway_routes_by_model_and_falls_back(tmp_path: Path) -> None:
    captured: list[httpx.Request] = []

    def upstream(request: httpx.Request) -> httpx.Response:
        captured.append(request)
        return httpx.Response(
            200,
            headers={"content-type": "text/event-stream"},
            content=b'data: {"delta":"ok"}\n\n',
        )

    with _client(tmp_path, upstream=httpx.MockTransport(upstream)) as client:
        _create_provider(client)
        session = client.post("/api/sessions", headers=HEADERS)
        token = session.json()["session_token"]

        routed = client.post(
            "/llm/v1/responses",
            headers={"Authorization": f"Bearer {token}"},
            json={"model": "model-a"},
        )
        assert routed.status_code == 200
        fallback = client.post(
            "/llm/v1/responses",
            headers={"Authorization": f"Bearer {token}"},
            json={"model": "unknown-model"},
        )
        assert fallback.status_code == 200

    assert str(captured[0].url) == "http://provider-a/v1/responses"
    assert captured[0].headers["authorization"] == "Bearer provider-key"
    assert str(captured[1].url) == "http://global/v1/responses"
    assert captured[1].headers["authorization"] == "Bearer global-key"
