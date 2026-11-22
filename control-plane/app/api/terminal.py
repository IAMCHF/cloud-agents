"""Web 终端、文件树与附件上传：execd 管理面代理（不属于 Codex 执行协议）。

- `WS /api/sessions/{id}/terminal?token=...`：浏览器 ↔ 控制面 ↔ execd PTY。
- `GET /api/sessions/{id}/files?path=...`：列目录。
- `GET /api/sessions/{id}/file?path=...`：读取文本文件（预览上限 512KiB）。
- `POST /api/sessions/{id}/uploads?token=...`：上传附件到工作区固定隐藏目录。
"""

from __future__ import annotations

import contextlib
import logging
import uuid
from typing import Annotated, Any

from fastapi import (
    APIRouter,
    File,
    HTTPException,
    Query,
    Request,
    UploadFile,
    WebSocket,
    WebSocketDisconnect,
)
from fastapi.responses import PlainTextResponse
from starlette.websockets import WebSocketState

from app.api.common import components_from, hub_from, running_record_by_token
from app.api.wsrelay import relay_websockets
from app.bridge.hub import CLOSE_CONFLICT, CLOSE_UNAUTHORIZED
from app.sandbox import OpenSandboxError

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/sessions", tags=["terminal"])

_EXECD_PORT = 44772
_UPLOAD_CHUNK = 1 << 20
_MAX_FILENAME = 120


def _strip_execd_frames(data: bytes) -> bytes | None:
    """execd PTY 二进制帧：0x01 数据去头，0x03 控制帧丢弃。"""
    if data[:1] == b"\x01":
        return data[1:]
    if data[:1] == b"\x03":
        return None
    return data


def _safe_filename(filename: str | None) -> str:
    """只保留文件名部分并清理特殊字符，防路径穿越与不可见字符。"""
    base = (filename or "").replace("\\", "/").rsplit("/", 1)[-1].strip().lstrip(".")
    cleaned = "".join(
        char if (char.isalnum() or char in "._- ()") else "_" for char in base
    ).strip()
    if cleaned in {"", ".", ".."}:
        return "file"
    return cleaned[:_MAX_FILENAME]


async def _read_upload(file: UploadFile, max_bytes: int) -> bytes:
    chunks: list[bytes] = []
    total = 0
    while chunk := await file.read(_UPLOAD_CHUNK):
        total += len(chunk)
        if total > max_bytes:
            raise HTTPException(status_code=413, detail=f"文件超过上传上限 {max_bytes} 字节")
        chunks.append(chunk)
    return b"".join(chunks)


@router.get("/{session_id}/files")
async def list_files(
    session_id: str,
    request: Request,
    token: str = Query(default=""),
    path: str = Query("/workspace"),
) -> dict[str, Any]:
    components = components_from(request)
    record = await running_record_by_token(components, hub_from(request), session_id, token)
    if record.sandbox_id is None:  # pragma: no cover - 由 running_record_by_token 保证
        raise HTTPException(status_code=409, detail="会话未运行，请先恢复会话")
    try:
        entries = await components.client.execd_list_directory(record.sandbox_id, path)
    except OpenSandboxError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    return {"path": path, "entries": entries}


@router.get("/{session_id}/file", response_class=PlainTextResponse)
async def read_file(
    session_id: str,
    request: Request,
    token: str = Query(default=""),
    path: str = Query(...),
) -> PlainTextResponse:
    components = components_from(request)
    record = await running_record_by_token(components, hub_from(request), session_id, token)
    if record.sandbox_id is None:  # pragma: no cover - 由 running_record_by_token 保证
        raise HTTPException(status_code=409, detail="会话未运行，请先恢复会话")
    try:
        content = await components.client.execd_read_file(record.sandbox_id, path)
    except OpenSandboxError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    return PlainTextResponse(content.decode("utf-8", errors="replace"))


@router.post("/{session_id}/uploads")
async def upload_file(
    session_id: str,
    request: Request,
    file: Annotated[UploadFile, File()],
    token: str = Query(default=""),
) -> dict[str, Any]:
    """上传附件到工作区隐藏目录；返回沙箱内绝对路径供 codex localImage/mention 引用。"""
    components = components_from(request)
    record = await running_record_by_token(components, hub_from(request), session_id, token)
    if record.sandbox_id is None:  # pragma: no cover - 由 running_record_by_token 保证
        raise HTTPException(status_code=409, detail="会话未运行，请先恢复会话")
    settings = components.settings
    name = _safe_filename(file.filename)
    try:
        content = await _read_upload(file, settings.upload_max_bytes)
    finally:
        await file.close()
    if not content:
        raise HTTPException(status_code=400, detail="文件为空")
    directory = (
        f"{settings.workspace_mount_path.rstrip('/')}/"
        f"{settings.upload_subdir.strip('/')}/{uuid.uuid4().hex}"
    )
    path = f"{directory}/{name}"
    try:
        await components.client.execd_upload_file(
            record.sandbox_id,
            path,
            filename=name,
            content=content,
            content_type=file.content_type or "application/octet-stream",
        )
    except OpenSandboxError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    return {"path": path, "name": name, "size": len(content)}


@router.websocket("/{session_id}/terminal")
async def terminal_socket(
    websocket: WebSocket,
    session_id: str,
    token: str = Query(default=""),
) -> None:
    hub = hub_from(websocket)
    components = components_from(websocket)
    try:
        record = await running_record_by_token(components, hub, session_id, token)
    except HTTPException as exc:
        await websocket.accept()
        code = CLOSE_UNAUTHORIZED if exc.status_code == 401 else CLOSE_CONFLICT
        await websocket.close(code=code, reason=str(exc.detail))
        return

    sandbox_id = record.sandbox_id
    if sandbox_id is None:  # pragma: no cover - 由 running_record_by_token 保证
        await websocket.accept()
        await websocket.close(code=CLOSE_CONFLICT, reason="session not running")
        return

    await websocket.accept()
    pty_id: str | None = None
    try:
        pty_id = await components.client.execd_create_pty(sandbox_id)
        endpoint = await components.client.endpoint(sandbox_id, _EXECD_PORT)
        base = endpoint if endpoint.startswith(("ws://", "wss://")) else f"ws://{endpoint}"
        headers = (
            {"X-EXECD-ACCESS-TOKEN": components.settings.execd_access_token}
            if components.settings.execd_access_token
            else {}
        )
        from websockets.asyncio.client import connect

        async with connect(
            f"{base.rstrip('/')}/pty/{pty_id}/ws",
            additional_headers=headers,
            max_size=None,
        ) as exec_ws:
            await relay_websockets(websocket, exec_ws, to_browser_bytes=_strip_execd_frames)
    except WebSocketDisconnect:
        pass
    except Exception:
        logger.exception("终端代理失败：%s", session_id)
        if websocket.client_state == WebSocketState.CONNECTED:
            with contextlib.suppress(Exception):
                await websocket.close(code=1011)
    finally:
        if pty_id is not None:
            await components.client.execd_delete_pty(sandbox_id, pty_id)
