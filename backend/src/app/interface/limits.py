"""Refuse request bodies far larger than anything the app sends, before they are read into memory."""

from __future__ import annotations

from typing import Any

MAX_BODY_BYTES = 5 * 1024 * 1024  # the same cap as frontend/nginx.conf


class BodyLimit:
    def __init__(self, app: Any, max_bytes: int = MAX_BODY_BYTES) -> None:
        self.app, self.max_bytes = app, max_bytes

    async def __call__(self, scope: dict, receive: Any, send: Any) -> None:
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        length = dict(scope["headers"]).get(b"content-length", b"")
        if length.isdigit() and int(length) > self.max_bytes:
            return await self._refuse(send)

        # Without a length (chunked), count what arrives.
        messages: list[dict] = []
        if not length and scope["method"] in ("POST", "PUT", "PATCH"):
            size = 0
            while True:
                message = await receive()
                messages.append(message)
                size += len(message.get("body", b""))
                if size > self.max_bytes:
                    return await self._refuse(send)
                if not message.get("more_body"):
                    break

        async def replay() -> dict:
            return messages.pop(0) if messages else await receive()

        await self.app(scope, replay, send)

    @staticmethod
    async def _refuse(send: Any) -> None:
        body = b'{"detail":"That is too much to send in one go"}'
        headers = [(b"content-type", b"application/json"), (b"content-length", str(len(body)).encode())]
        await send({"type": "http.response.start", "status": 413, "headers": headers})
        await send({"type": "http.response.body", "body": body})
