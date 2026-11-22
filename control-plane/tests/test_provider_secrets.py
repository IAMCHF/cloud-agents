"""供应商密钥加密：往返、篡改与错误主密钥。"""

from __future__ import annotations

import base64

import pytest

from app.llm_gateway.secrets import SecretBox, SecretKeyError, decode_master_key

KEY = base64.b64encode(b"k" * 32).decode()


def test_secret_box_roundtrip_and_random_nonce() -> None:
    box = SecretBox.from_base64(KEY)

    first = box.encrypt("sk-provider")
    second = box.encrypt("sk-provider")

    assert first.startswith("v1.")
    assert first != second
    assert box.decrypt(first) == "sk-provider"
    assert box.decrypt(second) == "sk-provider"


def test_secret_box_rejects_tampering_and_wrong_key() -> None:
    box = SecretBox.from_base64(KEY)
    token = box.encrypt("secret")
    tampered = token[:-2] + ("AA" if token.endswith("BB") else "BB")

    with pytest.raises(SecretKeyError, match="解密失败"):
        box.decrypt(tampered)
    with pytest.raises(SecretKeyError, match="解密失败"):
        SecretBox.from_base64(base64.b64encode(b"x" * 32).decode()).decrypt(token)
    with pytest.raises(SecretKeyError, match="版本"):
        box.decrypt("v2.invalid")


def test_decode_master_key_validates_format() -> None:
    with pytest.raises(SecretKeyError, match="未配置"):
        decode_master_key("")
    with pytest.raises(SecretKeyError, match="base64"):
        decode_master_key("not-base64!!")
    with pytest.raises(SecretKeyError, match="32 字节"):
        decode_master_key(base64.b64encode(b"short").decode())
