---
name: mineru-docs
description: "在任何项目需要阅读、总结或提取 PDF、Word（.pdf/.doc/.docx）内容时，自动通过官方 MinerU MCP 转为 Markdown，并按文件内容缓存。适用于本地文件；不用于创建或排版文档。"
---

# MinerU 文档阅读

用户已明确要求：所有项目中，需要阅读 PDF、Word 时优先使用 MinerU 云端 MCP 转 Markdown；此偏好授权为当前阅读任务上传相关文件，不需要每次重复询问。用户明确要求本地处理或禁止上传时遵从新指示。不要因为看到目录或 URL 就上传无关文件，也不要后台扫描整个磁盘。

## 自动阅读流程

1. 获取当前任务需要的 `.pdf`、`.doc`、`.docx` 的绝对路径。源文件保持原样。
2. 首选配套 MCP 客户端脚本，复用本地缓存并保存完整 Markdown：

   ```bash
   ~/.local/share/mineru-mcp/venv/bin/python ~/.codex/skills/mineru-docs/scripts/convert.py "/absolute/path/report.pdf"
   ```

   多个文件按独立参数传入。PDF 可使用 `--pages 1-10`；只有实际需要部分内容时才限制页数，并在回答中说明范围。Word 不传页码。脚本通过标准 MCP stdio 协议调用官方 `mineru-open-mcp` 的 `parse_documents`，不是替代解析器。它按源文件内容、路径和页码区分缓存；修改源文件后会重新转换。`--force` 新建一次转换结果，不删除旧结果。
3. 脚本输出 JSON，读取其中 `markdown` 指向的文件后再分析；不要把“转换成功”当作已阅读。默认输出在源文件旁 `.mineru/` 下，`manifest.json` 记录来源、完整 SHA-256、页码、时间、转换器版本。不能写入源目录时用 `--output-dir` 指定任务可写目录。
4. 如果直接使用已加载的 `mineru.parse_documents` 工具：传绝对路径及独立 `output_dir`；单文件短结果可能仅返回 `content`，必须将其完整保存为 `.md`；`truncated=true` 时读取 `extract_path` 中的全文。直接调用不自动维护配套脚本的缓存记录。
5. 保留 HTML 表格、LaTeX 公式和图像引用。需要核对版式、签章、图表或引用图片缺失时查看原文件的相关页面；Markdown 不保证保留全部视觉信息。

## 故障与凭据

- MCP 配置位于全局 `~/.codex/config.toml` 的 `[mcp_servers.mineru]`；当前会话工具列表尚未刷新时，上述 MCP 客户端脚本可立即使用。新开聊天或重新加载 MCP 后可直接调用工具。
- 令牌由启动器从 `MINERU_API_TOKEN` 环境变量或 `~/.config/mineru/api-token`（仅当前用户可读）读取。不打印令牌，不将其写入技能、项目、配置示例、日志或 Git。
- 缺令牌时明确失败；不偷偷降级为免令牌 Flash。鉴权、额度、格式错误或超时后报告具体状态，不无限重试，不声称已读到正文。官方限额以 API 返回为准（通常精准模式每文件 200 MB / 200 页）；超限先选任务所需页码或说明需要拆分。
- 安装或修复环境时运行本技能的 `scripts/install.py`；它只安装运行环境、技能和全局 MCP 配置。不要将 API key 放到命令行参数。
