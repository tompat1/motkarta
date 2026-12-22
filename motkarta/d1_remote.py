"""Read-only queries against the production D1 database through Wrangler.

Used by the data audit and the duplicate-merge planner. Queries run with
``npx wrangler d1 execute --remote --json`` from a temporary directory, so the
project's ``.env`` (whose API token has no D1 access) is not loaded and the
caller's Wrangler login or environment applies. Set CLOUDFLARE_ACCOUNT_ID.

Nothing here writes to the database: ``query`` refuses anything but SELECT/WITH.
"""

from __future__ import annotations

import json
import os
import re
import subprocess
import tempfile
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
DATABASE = "motkarta-prod"
_READ_ONLY = re.compile(r"^\s*(select|with)\b", re.IGNORECASE)
_WRITE_WORDS = re.compile(r"\b(insert|update|delete|drop|alter|create|replace|attach|pragma\s+\w+\s*=)\b", re.IGNORECASE)


class RemoteQueryError(RuntimeError):
    pass


def query(sql: str, database: str = DATABASE, timeout: int = 180) -> list[dict[str, Any]]:
    """Run one read-only statement and return its rows."""
    if not _READ_ONLY.match(sql) or _WRITE_WORDS.search(sql):
        raise RemoteQueryError("d1_remote.query only runs read-only SELECT/WITH statements")
    if not os.environ.get("CLOUDFLARE_ACCOUNT_ID"):
        raise RemoteQueryError("Set CLOUDFLARE_ACCOUNT_ID to the account that owns the database")
    with tempfile.TemporaryDirectory() as workdir:
        completed = subprocess.run(
            ["npx", "--prefix", str(ROOT), "wrangler", "d1", "execute", database, "--remote", "--json", "--command", sql],
            cwd=workdir,
            capture_output=True,
            text=True,
            timeout=timeout,
            check=False,
        )
    output = completed.stdout
    start, end = output.find("["), output.rfind("]")
    if completed.returncode != 0 or start < 0:
        detail = (completed.stderr or output).strip().splitlines()[-5:]
        raise RemoteQueryError("Wrangler query failed: " + " | ".join(detail))
    payload = json.loads(output[start : end + 1])
    if isinstance(payload, dict) and payload.get("error"):
        raise RemoteQueryError(str(payload["error"]))
    return list(payload[0].get("results") or [])
