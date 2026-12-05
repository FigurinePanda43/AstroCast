"""Websocket commands used by the phone horizon tool of the card."""

from __future__ import annotations

from homeassistant.core import HomeAssistant

from custom_components.astrocast.const import CONF_HORIZON


async def test_sky_position(hass: HomeAssistant, setup_integration, hass_ws_client) -> None:
    client = await hass_ws_client(hass)
    await client.send_json({"id": 1, "type": "astrocast/sky_position"})
    msg = await client.receive_json()
    assert msg["success"], msg
    result = msg["result"]
    assert result["time"].startswith("2026-10-13T19:00")
    for body in ("sun", "moon"):
        assert 0 <= result[body]["azimuth"] < 360
        assert -90 <= result[body]["altitude"] <= 90
    # 19:00 UTC in mid-October: the Sun has set, in the west.
    assert result["sun"]["altitude"] < 0
    assert 230 < result["sun"]["azimuth"] < 320


async def test_save_measured_horizon(
    hass: HomeAssistant, setup_integration, hass_ws_client
) -> None:
    entry = setup_integration
    client = await hass_ws_client(hass)
    points = [[2.5, 10.04], [92.5, 21.0], [182.5, 4.96], [272.5, 15.0], [362.5, 12.0]]
    await client.send_json({"id": 1, "type": "astrocast/horizon", "points": points})
    msg = await client.receive_json()
    assert msg["success"], msg
    assert msg["result"]["horizon"] == "2.5:12, 92.5:21, 182.5:5, 272.5:15"
    await hass.async_block_till_done()
    assert entry.options[CONF_HORIZON] == "2.5:12, 92.5:21, 182.5:5, 272.5:15"
    # The site reloaded with the new profile.
    assert entry.runtime_data.site.horizon == (
        (2.5, 12.0),
        (92.5, 21.0),
        (182.5, 5.0),
        (272.5, 15.0),
    )

    await client.send_json({"id": 2, "type": "astrocast/horizon", "points": [[10, 95]]})
    msg = await client.receive_json()
    assert not msg["success"]
    assert msg["error"]["code"] == "invalid_horizon"

    await client.send_json({"id": 3, "type": "astrocast/horizon", "points": [[10, 5, 1]]})
    msg = await client.receive_json()
    assert not msg["success"]

    # An empty list removes the profile.
    await client.send_json({"id": 4, "type": "astrocast/horizon", "points": []})
    msg = await client.receive_json()
    assert msg["success"], msg
    await hass.async_block_till_done()
    assert CONF_HORIZON not in entry.options
    assert entry.runtime_data.site.horizon == ()


async def test_horizon_needs_an_administrator(
    hass: HomeAssistant, setup_integration, hass_ws_client, hass_read_only_access_token
) -> None:
    client = await hass_ws_client(hass, hass_read_only_access_token)
    await client.send_json({"id": 1, "type": "astrocast/horizon", "points": [[0, 10]]})
    msg = await client.receive_json()
    assert not msg["success"]
    assert msg["error"]["code"] == "unauthorized"
    assert CONF_HORIZON not in setup_integration.options
