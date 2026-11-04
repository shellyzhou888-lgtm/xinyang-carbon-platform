#!/usr/bin/env python3
"""Install the user-wide skill/runtime/MCP config, leaving unrelated config intact."""
import argparse
import getpass
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tomllib
import venv


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--set-token", action="store_true", help="Prompt privately for a new API token")
    args = parser.parse_args()
    credential = Path.home() / ".config/mineru/api-token"
    if args.set_token:
        token = getpass.getpass("MinerU API token (hidden): ").strip()
        if not token:
            sys.exit("No token provided")
        credential.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        with os.fdopen(os.open(credential, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as f:
            f.write(token + "\n")
        credential.chmod(0o600)
    elif not credential.is_file() and not os.environ.get("MINERU_API_TOKEN"):
        sys.exit("Run with --set-token to store the key privately")

    codex_home = Path(os.environ.get("CODEX_HOME", Path.home() / ".codex"))
    config_path = codex_home / "config.toml"
    text = config_path.read_text() if config_path.exists() else ""
    config = tomllib.loads(text)
    target = codex_home / "skills/mineru-docs"
    runtime = Path.home() / ".local/share/mineru-mcp/venv"
    python = runtime / "bin/python"
    launcher = target / "scripts/launch_mcp.py"
    existing = config.get("mcp_servers", {}).get("mineru")
    if existing and (existing.get("command") != str(python) or existing.get("args") != [str(launcher)]):
        sys.exit("A different mineru MCP config exists; inspect it before changing it")
    if not python.is_file():
        venv.create(runtime, with_pip=True)
    source = Path(__file__).resolve().parents[1]
    subprocess.run([str(python), "-m", "pip", "install", "--disable-pip-version-check",
                    "-r", str(source / "requirements.txt")], check=True)
    if source != target.resolve():
        for relative in ["SKILL.md", "requirements.txt", "agents/openai.yaml", "scripts/launch_mcp.py",
                         "scripts/convert.py", "scripts/install.py"]:
            destination = target / relative
            destination.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(source / relative, destination)
    if not existing:
        addition = ("\n[mcp_servers.mineru]\ncommand = " + json.dumps(str(python))
                    + "\nargs = [" + json.dumps(str(launcher)) + "]\n"
                    + "startup_timeout_sec = 30\ntool_timeout_sec = 900\nenabled = true\n")
        tomllib.loads(text + addition)
        codex_home.mkdir(parents=True, exist_ok=True)
        if config_path.exists():
            backup = config_path.with_name("config.toml.before-mineru")
            if not backup.exists():
                shutil.copy2(config_path, backup)
                backup.chmod(0o600)
        config_path.write_text(text + addition)
    preference = ("\n## PDF / Word 阅读\n\n"
        "- 在任何项目需要阅读、总结或提取 PDF、Word（.pdf/.doc/.docx）时，自动使用全局 "
        "`mineru-docs` 技能（`~/.codex/skills/mineru-docs/SKILL.md`），通过官方 MinerU MCP "
        "转换并缓存 Markdown 后阅读。用户已授权为阅读任务上传相关文件到 MinerU，"
        "不必每次重复确认；不扫描或上传无关文件。用户要求本地处理或禁止上传时遵从新指示。\n"
        "- 密钥仅保存在本机受限凭据文件或环境变量中，不能写入项目或 Git；源文件不改动，"
        "已有有效缓存直接复用。\n")
    agents = codex_home / "AGENTS.md"
    original = agents.read_text() if agents.exists() else ""
    if "~/.codex/skills/mineru-docs/SKILL.md" not in original:
        agents.write_text(original + preference)
    print(json.dumps({"skill": str(target), "config": str(config_path),
                      "credential_configured": True, "reload_mcp_for_direct_tools": True}))


if __name__ == "__main__":
    main()
