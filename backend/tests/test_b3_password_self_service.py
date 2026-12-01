from urllib.parse import parse_qs, urlparse

import pytest

from app.core.cache import cache
from app.core.security import digest


@pytest.mark.asyncio
async def test_b3_own_password_change_and_session_invalidation(client, accounts):
    # Wrong current password -> 401
    assert (
        await client.post(
            "/api/v1/auth/change-password",
            json={
                "current_password": "wrong-password",
                "new_password": "new-secure-password-123",
                "confirm_password": "new-secure-password-123",
            },
            headers=accounts["tech"],
        )
    ).status_code == 401

    # Mismatched confirmation -> 422
    assert (
        await client.post(
            "/api/v1/auth/change-password",
            json={
                "current_password": "correct-horse-battery",
                "new_password": "new-secure-password-123",
                "confirm_password": "other-password-123",
            },
            headers=accounts["tech"],
        )
    ).status_code == 422

    # Valid own password change -> 200 and revokes old session
    ok = await client.post(
        "/api/v1/auth/change-password",
        json={
            "current_password": "correct-horse-battery",
            "new_password": "new-secure-password-123",
            "confirm_password": "new-secure-password-123",
        },
        headers=accounts["tech"],
    )
    assert ok.status_code == 200
    assert (
        await client.get("/api/v1/auth/me", headers=accounts["tech"])
    ).status_code == 401

    # New password logs in cleanly
    login = await client.post(
        "/api/v1/auth/login",
        json={"username": "tech", "password": "new-secure-password-123"},
    )
    assert login.status_code == 200


@pytest.mark.asyncio
async def test_b3_owner_recovery_single_use_and_expiry(client, accounts):
    # Unknown account returns generic 200 without recovery_url
    unknown = await client.post(
        "/api/v1/auth/password-recovery/request",
        json={"identifier": "nobody@example.com"},
    )
    assert unknown.status_code == 200
    assert "recovery_url" not in unknown.json()

    # Valid request issues single-use token
    req = await client.post(
        "/api/v1/auth/password-recovery/request",
        json={"identifier": "tech2"},
    )
    assert req.status_code == 200
    token = parse_qs(urlparse(req.json()["recovery_url"]).query)["token"][0]

    # Expired/missing token rejected -> 400
    assert (
        await client.post(
            "/api/v1/auth/password-recovery/confirm",
            json={
                "token": "invalid-or-expired-token-123456",
                "new_password": "recovered-password-123",
                "confirm_password": "recovered-password-123",
            },
        )
    ).status_code == 400

    # Valid confirm succeeds and revokes old session
    conf = await client.post(
        "/api/v1/auth/password-recovery/confirm",
        json={
            "token": token,
            "new_password": "recovered-password-123",
            "confirm_password": "recovered-password-123",
        },
    )
    assert conf.status_code == 200
    assert (
        await client.get("/api/v1/auth/me", headers=accounts["tech2"])
    ).status_code == 401

    # Single-use: reuse fails -> 400
    reuse = await client.post(
        "/api/v1/auth/password-recovery/confirm",
        json={
            "token": token,
            "new_password": "another-password-1234",
            "confirm_password": "another-password-1234",
        },
    )
    assert reuse.status_code == 400

    # Expired token in Redis fails -> 400
    req2 = await client.post(
        "/api/v1/auth/password-recovery/request",
        json={"identifier": "intern"},
    )
    token2 = parse_qs(urlparse(req2.json()["recovery_url"]).query)["token"][0]
    await cache.delete("pwrec:" + digest(token2))
    assert (
        await client.post(
            "/api/v1/auth/password-recovery/confirm",
            json={
                "token": token2,
                "new_password": "expired-password-1234",
                "confirm_password": "expired-password-1234",
            },
        )
    ).status_code == 400
