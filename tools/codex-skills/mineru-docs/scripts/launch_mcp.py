#!/usr/bin/env python3
"""Launch the official MinerU MCP without putting credentials in config/argv."""
import os
from pathlib import Path
import sys


def main():
    token = os.environ.get("MINERU_API_TOKEN", "").strip()
    if not token:
        credential = Path.home() / ".config/mineru/api-token"
        if not credential.is_file():
            sys.exit("MinerU token missing: set MINERU_API_TOKEN or ~/.config/mineru/api-token")
        if credential.stat().st_mode & 0o077:
            sys.exit("MinerU credential must be private: chmod 600 ~/.config/mineru/api-token")
        token = credential.read_text().strip()
    if not token:
        sys.exit("MinerU token is empty; refusing to silently switch to Flash mode")
    runtime = Path.home() / ".local/share/mineru-mcp"
    server = runtime / "venv/bin/mineru-open-mcp"
    if not server.is_file():
        sys.exit("MinerU runtime missing; run scripts/install.py")
    os.environ["MINERU_API_TOKEN"] = token
    os.environ["MINERU_LOG_LEVEL"] = "WARNING"
    os.environ.setdefault("OUTPUT_DIR", str(Path.home() / ".cache/mineru-docs/mcp"))
    # Avoid discovering a project's unrelated .env through upstream load_dotenv().
    os.chdir(runtime)
    os.execv(str(server), [str(server)])


if __name__ == "__main__":
    main()
