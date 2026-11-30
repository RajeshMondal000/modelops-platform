
import hashlib
import hmac
import secrets
import string
import threading
import time


PAIRING_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


class RuntimeAuthError(Exception):
    def __init__(self, message: str, status_code: int):
        self.message = message
        self.status_code = status_code
        super().__init__(message)


class RuntimeAuthManager:

    def __init__(
        self,
        pairing_ttl: int = 600,
        session_ttl: int = 43200,
    ):
        self.pairing_ttl = pairing_ttl
        self.session_ttl = session_ttl

        self._lock = threading.RLock()

        self._pairing_code_hash: str | None = None
        self._pairing_expires_at = 0.0

        self._runtime_id: str | None = None

        # Store token hashes, never raw tokens.
        self._sessions: dict[str, float] = {}

        self._failed_attempts = 0
        self._locked_until = 0.0

    @staticmethod
    def _hash(value: str) -> str:
        return hashlib.sha256(value.encode("utf-8")).hexdigest()

    def start(self) -> str:
        """
        Initialize a fresh runtime pairing session.
        Called once when FastAPI starts.
        """

        with self._lock:
            code = "".join(
                secrets.choice(PAIRING_ALPHABET)
                for _ in range(10)
            )

            self._pairing_code_hash = self._hash(code)

            self._pairing_expires_at = (
                time.monotonic() + self.pairing_ttl
            )

            self._runtime_id = secrets.token_hex(16)

            self._sessions.clear()

            self._failed_attempts = 0
            self._locked_until = 0.0

            # Display code in a readable format.
            return f"{code[:5]}-{code[5:]}"

    @property
    def runtime_id(self) -> str | None:
        return self._runtime_id

    
    def create_session(self, pairing_code: str) -> str:
        """
        Validate a one-time pairing code and issue a bearer token.
        """

        normalized = "".join(
            char
            for char in pairing_code.upper()
            if char.isalnum()
        )

        if len(normalized) != 10:
            raise RuntimeAuthError(
                "Invalid pairing code.",
                401,
            )

        with self._lock:

            now = time.monotonic()

            if now < self._locked_until:
                raise RuntimeAuthError(
                    "Too many failed attempts. Try again later.",
                    429,
                )

            if (
                self._pairing_code_hash is None
                or now > self._pairing_expires_at
            ):
                raise RuntimeAuthError(
                    "Pairing code expired. Generate a new code from the local runtime.",
                    410,
                )

            candidate_hash = self._hash(normalized)

            if not hmac.compare_digest(
                candidate_hash,
                self._pairing_code_hash,
            ):

                self._failed_attempts += 1

                if self._failed_attempts >= 5:
                    self._locked_until = now + 60
                    self._failed_attempts = 0

                    raise RuntimeAuthError(
                        "Too many failed attempts. Pairing is locked for 60 seconds.",
                        429,
                    )

                raise RuntimeAuthError(
                    "Incorrect pairing code.",
                    401,
                )

            # Consume the pairing code exactly once.
            self._pairing_code_hash = None
            self._pairing_expires_at = 0.0

            self._failed_attempts = 0

            return self.create_access_session()


    def get_session_ttl(self, token: str) -> int | None:

        token_hash = self._hash(token)

        with self._lock:

            expires_at = self._sessions.get(token_hash)

            if expires_at is None:
                return None

            remaining = expires_at - time.monotonic()

            if remaining <= 0:
                self._sessions.pop(token_hash, None)
                return None

            return max(1, int(remaining))

    def revoke_session(self, token: str) -> bool:

        token_hash = self._hash(token)

        with self._lock:
            return self._sessions.pop(token_hash, None) is not None

    def stop(self) -> None:

        with self._lock:

            self._pairing_code_hash = None
            self._pairing_expires_at = 0.0

            self._sessions.clear()

            self._runtime_id = None

    
    def create_access_session(self) -> str:
        """
        Issue a fresh short-lived access token.

        This is used by both initial pairing and remembered-device
        refresh operations.
        """

        with self._lock:

            if self._runtime_id is None:
                raise RuntimeAuthError(
                    "Runtime has not been initialized.",
                    503,
                )

            token = secrets.token_urlsafe(32)

            token_hash = self._hash(token)

            self._sessions[token_hash] = (
                time.monotonic() + self.session_ttl
            )

            return token



