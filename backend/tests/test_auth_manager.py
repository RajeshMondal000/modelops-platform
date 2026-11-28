
import re

import pytest

import app.auth.manager as manager_module
from app.auth.manager import RuntimeAuthError, RuntimeAuthManager


def test_start_generates_valid_pairing_code():
    manager = RuntimeAuthManager()

    code = manager.start()

    assert re.fullmatch(r"[A-Z2-9]{5}-[A-Z2-9]{5}", code)


def test_pairing_code_can_only_be_used_once():
    manager = RuntimeAuthManager()
    code = manager.start()

    token = manager.create_session(code)

    assert isinstance(token, str)
    assert manager.get_session_ttl(token) is not None

    with pytest.raises(RuntimeAuthError) as error:
        manager.create_session(code)

    assert error.value.status_code == 410


def test_incorrect_attempts_trigger_lockout():
    manager = RuntimeAuthManager()
    correct_code = manager.start()

    for _ in range(4):
        with pytest.raises(RuntimeAuthError) as error:
            manager.create_session("0000000000")

        assert error.value.status_code == 401

    with pytest.raises(RuntimeAuthError) as error:
        manager.create_session("0000000000")

    assert error.value.status_code == 429

    with pytest.raises(RuntimeAuthError) as error:
        manager.create_session(correct_code)

    assert error.value.status_code == 429


def test_pairing_code_expires(monkeypatch):
    clock = [100.0]

    monkeypatch.setattr(
        manager_module.time,
        "monotonic",
        lambda: clock[0],
    )

    manager = RuntimeAuthManager(
        pairing_ttl=10,
        session_ttl=30,
    )

    code = manager.start()
    clock[0] = 111.0

    with pytest.raises(RuntimeAuthError) as error:
        manager.create_session(code)

    assert error.value.status_code == 410


def test_session_expires(monkeypatch):
    clock = [100.0]

    monkeypatch.setattr(
        manager_module.time,
        "monotonic",
        lambda: clock[0],
    )

    manager = RuntimeAuthManager(
        pairing_ttl=60,
        session_ttl=30,
    )

    code = manager.start()
    token = manager.create_session(code)

    assert manager.get_session_ttl(token) == 30

    clock[0] = 131.0

    assert manager.get_session_ttl(token) is None


def test_session_can_be_revoked():
    manager = RuntimeAuthManager()

    code = manager.start()
    token = manager.create_session(code)

    assert manager.get_session_ttl(token) is not None
    assert manager.revoke_session(token) is True
    assert manager.get_session_ttl(token) is None
    assert manager.revoke_session(token) is False


def test_stop_clears_sessions():
    manager = RuntimeAuthManager()

    code = manager.start()
    token = manager.create_session(code)

    manager.stop()

    assert manager.get_session_ttl(token) is None

    with pytest.raises(RuntimeAuthError) as error:
        manager.create_session(code)

    assert error.value.status_code == 410
