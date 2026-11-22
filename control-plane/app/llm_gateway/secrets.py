"""供应商密钥加密：AES-256-GCM，主密钥只从环境变量读取。

密文格式 `v1.<base64url(nonce||ciphertext||tag)>`，绑定固定 associated data，
避免同一密文被挪用到其他字段。
"""

from __future__ import annotations

import base64
import binascii
import os

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

_AAD = b"cloud-agents/llm-provider-key"
_NONCE_BYTES = 12
_VERSION = "v1."


class SecretKeyError(RuntimeError):
    """主密钥缺失、格式错误或密文无法解密。"""


def decode_master_key(value: str) -> bytes:
    raw = value.strip()
    if not raw:
        raise SecretKeyError("未配置 LLM_PROVIDER_SECRET_KEY")
    try:
        key = base64.b64decode(raw, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise SecretKeyError("LLM_PROVIDER_SECRET_KEY 不是合法 base64") from exc
    if len(key) != 32:
        raise SecretKeyError("LLM_PROVIDER_SECRET_KEY 必须解码为 32 字节")
    return key


class SecretBox:
    def __init__(self, key: bytes) -> None:
        if len(key) != 32:
            raise SecretKeyError("AES-256-GCM 需要 32 字节密钥")
        self._aes = AESGCM(key)

    @classmethod
    def from_base64(cls, value: str) -> SecretBox:
        return cls(decode_master_key(value))

    def encrypt(self, plaintext: str) -> str:
        nonce = os.urandom(_NONCE_BYTES)
        payload = self._aes.encrypt(nonce, plaintext.encode("utf-8"), _AAD)
        return _VERSION + base64.urlsafe_b64encode(nonce + payload).decode("ascii")

    def decrypt(self, token: str) -> str:
        if not token.startswith(_VERSION):
            raise SecretKeyError("不支持的密文版本")
        try:
            raw = base64.urlsafe_b64decode(token[len(_VERSION) :].encode("ascii"))
        except (binascii.Error, ValueError) as exc:
            raise SecretKeyError("密文格式无效") from exc
        if len(raw) <= _NONCE_BYTES:
            raise SecretKeyError("密文长度无效")
        nonce, payload = raw[:_NONCE_BYTES], raw[_NONCE_BYTES:]
        try:
            return self._aes.decrypt(nonce, payload, _AAD).decode("utf-8")
        except (InvalidTag, UnicodeDecodeError) as exc:
            raise SecretKeyError("供应商密钥解密失败") from exc
