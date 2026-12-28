"""A temporary public link to the app running on this computer, through a free Cloudflare quick tunnel.

    uv run python scripts/share_link.py                 # shares http://localhost:8080 (make up)
    uv run python scripts/share_link.py --docker        # without cloudflared installed

It refuses to start unless ADMIN_TOKEN is set (16 characters or more) and the running app says it is
locked with one. Ctrl+C closes the link. No Cloudflare account is needed.

The lock covers what costs money or destroys data. Anyone with the link can still see everything, add and
edit businesses, change campaign text, boards and experiments, and run practice checks: share it only with
people you mean to, and close it afterwards.
"""

from __future__ import annotations

import argparse
import os
import shutil
import subprocess
import sys
from collections.abc import Mapping
from pathlib import Path
from urllib.parse import urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

import httpx  # noqa: E402

from app.config.settings import Settings  # noqa: E402

DEFAULT_TARGET = "http://localhost:8080"
IMAGE = "cloudflare/cloudflared:2026.12.2"
MIN_TOKEN_LENGTH = 16
_LOCAL_HOSTS = ("localhost", "127.0.0.1", "::1")
_PASSED_ON = ("PATH", "HOME", "DOCKER_HOST", "XDG_RUNTIME_DIR")  # the tunnel gets no keys or tokens


class Refused(Exception):
    pass


def locked(target: str) -> bool:
    """Whether the running app says it asks for an admin token (`/health`, behind /api in Docker)."""
    for path in ("/api/health", "/health"):
        try:
            answer = httpx.get(target + path, timeout=10.0).json()
        except (httpx.HTTPError, ValueError):
            continue
        if isinstance(answer, dict) and "admin_locked" in answer:
            return answer["admin_locked"] is True
    raise Refused(f"The app did not answer at {target}. Start it first (make up).")


def preflight(target: str, token: str | None) -> None:
    parts = urlsplit(target)
    if parts.scheme != "http" or parts.hostname not in _LOCAL_HOSTS or parts.path.strip("/"):
        raise Refused("Only the app on this computer can be shared, for example http://localhost:8080")
    token = (token or "").strip()
    if not token:
        raise Refused("ADMIN_TOKEN is not set. Set a long one in .env.local, restart the app, then share it.")
    if len(token) < MIN_TOKEN_LENGTH:
        raise Refused(f"ADMIN_TOKEN is shorter than {MIN_TOKEN_LENGTH} characters. Use a longer one.")
    if not locked(target):
        raise Refused("The running app is not locked: it was started without ADMIN_TOKEN. Restart it (make up).")


def command(target: str, *, docker: bool) -> list[str]:
    tunnel = ["tunnel", "--no-autoupdate", "--url", target]
    if docker:  # the host's network, so that localhost is this computer (Linux)
        return ["docker", "run", "--rm", "--network", "host", IMAGE, *tunnel]
    return ["cloudflared", *tunnel]


def child_env(env: Mapping[str, str]) -> dict[str, str]:
    return {name: env[name] for name in _PASSED_ON if name in env}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--target", default=DEFAULT_TARGET, help=f"the app's local address (default {DEFAULT_TARGET})")
    parser.add_argument("--docker", action="store_true", help="run cloudflared from its Docker image (Linux)")
    args = parser.parse_args(argv)
    target = args.target.rstrip("/")
    try:
        preflight(target, Settings().admin_token)
        run = command(target, docker=args.docker)
        if not shutil.which(run[0]):
            raise Refused(f"{run[0]} is not installed. Install cloudflared, or use --docker.")
    except Refused as exc:
        print(f"Not shared: {exc}")
        return 1
    print("Opening a public link. Cloudflare prints it below (https://....trycloudflare.com). Ctrl+C closes it.\n"
          "Anyone with the link can see and edit a lot, and run practice checks; real AI checks, publishing and "
          "deleting need ADMIN_TOKEN.", flush=True)
    try:
        return subprocess.run(run, env=child_env(os.environ), check=False).returncode
    except KeyboardInterrupt:
        return 0


if __name__ == "__main__":
    sys.exit(main())
