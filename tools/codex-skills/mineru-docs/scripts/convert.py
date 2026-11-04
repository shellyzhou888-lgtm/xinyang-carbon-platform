#!/usr/bin/env python3
"""Convert relevant local PDFs/Word through the official MCP, with content cache."""
import argparse
import asyncio
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import re
import sys
import uuid

CONVERTER = "mineru-open-mcp==1.0.22/cache-v1"


def digest(path):
    h = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            h.update(block)
    return h.hexdigest()


def prepare(source, args):
    source = Path(source).expanduser().resolve(strict=True)
    if not source.is_file() or source.suffix.lower() not in {".pdf", ".doc", ".docx"}:
        raise ValueError(f"Expected a local PDF or Word file: {source}")
    if args.pages and source.suffix.lower() != ".pdf":
        raise ValueError("--pages is only supported for PDFs")
    identity = {"source": str(source), "sha256": digest(source),
                "pages": args.pages, "converter": CONVERTER}
    cache_id = hashlib.sha256(json.dumps(identity, sort_keys=True).encode()).hexdigest()[:20]
    root = Path(args.output_dir).expanduser().resolve() if args.output_dir else source.parent / ".mineru"
    folder = root / f"{source.name}-{cache_id}"
    # Reparse into a new folder, retaining existing outputs.
    if args.force:
        folder = folder.with_name(folder.name + "-" + uuid.uuid4().hex[:12])
    return source, identity, folder


def cached(identity, folder):
    manifest, markdown = folder / "manifest.json", folder / "document.md"
    try:
        data = json.loads(manifest.read_text())
        if (all(data.get(k) == v for k, v in identity.items())
                and data.get("status") == "success"
                and markdown.is_file() and markdown.stat().st_size
                and data.get("markdown_sha256") == digest(markdown)):
            return {"source": identity["source"], "status": "cached", "markdown": str(markdown),
                    "manifest": str(manifest), "pages": identity["pages"]}
    except (OSError, ValueError):
        pass
    return None


def response_data(result):
    # MCP Python SDK 2 uses snake_case; SDK 1 exposed JSON field names.
    data = getattr(result, "structured_content", None) or getattr(result, "structuredContent", None)
    if isinstance(data, dict):
        return data
    for item in result.content:
        if getattr(item, "type", None) == "text":
            try:
                return json.loads(item.text)
            except (ValueError, TypeError):
                continue
    raise RuntimeError("MCP did not return a structured parse result")


async def run(args):
    # Validate every input before any upload.
    prepared = [prepare(source, args) for source in args.files]
    results, pending = [], []
    for source, identity, folder in prepared:
        hit = cached(identity, folder)
        if hit:
            results.append(hit)
        else:
            pending.append((source, identity, folder))
    if pending:
        from mcp import ClientSession, StdioServerParameters
        from mcp.client.stdio import stdio_client
        launcher = Path(__file__).with_name("launch_mcp.py")
        parameters = StdioServerParameters(command=sys.executable, args=[str(launcher)])
        async with stdio_client(parameters) as (reader, writer):
            async with ClientSession(reader, writer) as session:
                await session.initialize()
                for source, identity, folder in pending:
                    folder.mkdir(parents=True, exist_ok=True)
                    entry = {"source": str(source), **({"pages": args.pages} if args.pages else {})}
                    raw = await session.call_tool("parse_documents", {
                        "file_sources": [entry], "language": "ch", "output_dir": str(folder)
                    })
                    data = response_data(raw)
                    parsed = data.get("results", [])
                    if (getattr(raw, "is_error", False) or getattr(raw, "isError", False)
                            or data.get("status") != "success"
                            or len(parsed) != 1 or parsed[0].get("status") != "success"):
                        raise RuntimeError("MinerU conversion failed: " + json.dumps(data, ensure_ascii=False))
                    item = parsed[0]
                    if item.get("truncated"):
                        full_path = Path(item["extract_path"]).resolve()
                        if not full_path.is_relative_to(folder.resolve()):
                            raise RuntimeError("MCP returned a full-text path outside the output directory")
                        content = full_path.read_text(encoding="utf-8")
                    else:
                        content = item.get("content", "")
                    if not isinstance(content, str) or not content.strip():
                        raise RuntimeError("MinerU returned empty Markdown")
                    # Never associate changed input with the old digest.
                    if digest(source) != identity["sha256"]:
                        raise RuntimeError(f"Source changed during conversion: {source}; rerun")
                    markdown = folder / "document.md"
                    markdown.write_text(content, encoding="utf-8")
                    manifest = folder / "manifest.json"
                    manifest.write_text(json.dumps({**identity, "status": "success",
                        "converted_at": datetime.now(timezone.utc).isoformat(),
                        "markdown_sha256": digest(markdown), "characters": len(content),
                        "transport": "mcp-stdio", "tool": "parse_documents"
                    }, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
                    result = {"source": str(source), "status": "converted", "markdown": str(markdown),
                              "manifest": str(manifest), "pages": args.pages}
                    results.append(result)
                    # Report completed paths even if a later file fails.
                    print(json.dumps(result, ensure_ascii=False), flush=True)
    for result in results:
        if result["status"] == "cached":
            print(json.dumps(result, ensure_ascii=False), flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("files", nargs="+")
    parser.add_argument("--pages", help="PDF range: N or N-M")
    parser.add_argument("--output-dir", help="Cache root; default: .mineru beside each source")
    parser.add_argument("--force", action="store_true")
    parser.add_argument("--timeout", type=int, default=900)
    args = parser.parse_args()
    if args.pages:
        if not re.fullmatch(r"[1-9]\d*(?:-[1-9]\d*)?", args.pages):
            parser.error("--pages must be N or N-M (positive page numbers)")
        parts = [int(n) for n in args.pages.split("-")]
        if len(parts) == 2 and parts[0] > parts[1]:
            parser.error("Page range must be ascending")
    if args.timeout <= 0:
        parser.error("--timeout must be positive")
    try:
        asyncio.run(asyncio.wait_for(run(args), timeout=args.timeout))
    except Exception as exc:
        # Exception groups can obscure an underlying tool/auth error.
        def leaves(error):
            nested = getattr(error, "exceptions", None)
            return [s for e in nested for s in leaves(e)] if nested else [str(error) or type(error).__name__]
        print(json.dumps({"status": "error", "errors": leaves(exc)}, ensure_ascii=False), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
