import pytest


@pytest.mark.asyncio
async def test_b2_auto_generated_usernames_and_collisions(client, accounts):
    # 1. Unusual name with accents & punctuation normalizes cleanly
    res1 = await client.post(
        "/api/v1/account-requests",
        json={
            "request_type": "create",
            "email": "juan1@example.com",
            "full_name": "Juán Dela-Cruz, Jr.!",
            "role": "it",
        },
        headers=accounts["admin"],
    )
    assert res1.status_code == 201, res1.text
    assert res1.json()["username"] == "juan.dela.cruz.jr"

    # 2. Second request with same name gets collision suffix 2
    res2 = await client.post(
        "/api/v1/account-requests",
        json={
            "request_type": "create",
            "email": "juan2@example.com",
            "full_name": "Juan Dela Cruz Jr",
            "role": "intern",
        },
        headers=accounts["admin"],
    )
    assert res2.status_code == 201, res2.text
    assert res2.json()["username"] == "juan.dela.cruz.jr2"

    # 3. Approve first request and confirm user is created with normalized username
    app1 = await client.post(
        f"/api/v1/account-requests/{res1.json()['id']}/approve",
        headers=accounts["supervisor"],
    )
    assert app1.status_code == 200, app1.text
    assert app1.json()["user"]["username"] == "juan.dela.cruz.jr"
