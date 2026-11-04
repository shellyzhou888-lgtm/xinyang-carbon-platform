# MinerU 文档阅读接入

本项目从 v0.66.0 起保留 `tools/codex-skills/mineru-docs/` 作为全局技能的可恢复源文件。用户希望在所有项目需要阅读 PDF、Word 时自动通过 MinerU MCP 转为 Markdown。实际技能安装于用户 Codex 目录，不依赖打开本项目。

## 安装与配置

在项目根目录运行：

```bash
python3 tools/codex-skills/mineru-docs/scripts/install.py --set-token
```

令牌通过隐藏输入录入，不放在命令参数中。安装器将官方 `mineru-open-mcp==1.0.22` 装入 `~/.local/share/mineru-mcp/venv/`，将技能复制到 `~/.codex/skills/mineru-docs/`，向 `~/.codex/config.toml` 添加 `mineru` stdio 服务，并向全局 `~/.codex/AGENTS.md` 添加跨项目阅读偏好。已有令牌时可省略 `--set-token`。已有不同的同名 MCP 配置时停止并明确提示，不覆盖。

令牌保存在 `~/.config/mineru/api-token`（权限 600），或由 `MINERU_API_TOKEN` 环境变量提供。启动器读取令牌后启动官方 MCP；配置和仓库只含启动路径，不含密钥。新开聊天或重新加载 MCP 后可发现直接工具。现有聊天可立即用配套客户端调用相同 MCP 协议。

## 阅读

```bash
~/.local/share/mineru-mcp/venv/bin/python \
  ~/.codex/skills/mineru-docs/scripts/convert.py "/absolute/path/report.pdf"
```

也可传入 `.doc`、`.docx` 或多个独立文件参数。PDF 支持 `--pages 1-10`；Word 不传页码。输出是每文件一行 JSON，包含 Markdown 与清单的绝对路径。读取 Markdown 正文后再分析文件。结果默认保存在源文件旁的 `.mineru/`，本项目已忽略该目录；其他项目也应将其加入忽略规则，或通过 `--output-dir` 指向仓库外的目录。

缓存校验源文件 SHA-256、绝对路径、请求页码、转换器版本以及 Markdown 自身 SHA-256；源文件或 Markdown 变化后不使用旧缓存。`--force` 新建一次结果，保留旧结果，不修改源文件。单文件 MCP 内联结果过长时从 MCP 保存的完整文本读取，避免缓存截断正文。

解析会将当前阅读任务涉及的文件上传到 MinerU 云端，这是用户已明确要求的工作方式；不后台扫描全部项目，也不上传无关文件。用户后续要求文件留在本地时遵从新要求。Markdown 中的表格、公式和图像引用保留；图片资源或视觉布局需核验时查看原文件。默认每次转换等待上限为 900 秒；鉴权、额度、解析失败时报告错误，不无限重试或静默切换免令牌模式。

## 官方参考

- [MinerU 官方 MCP 源码与说明](https://github.com/opendatalab/MinerU-Ecosystem/tree/main/mcp)
- [MinerU API 文档及当前限额](https://mineru.net/apiManage/docs)
- [Codex MCP 配置](https://developers.openai.com/codex/mcp)

## 已完成验证（2026-11-04）

- 官方 MCP stdio 初始化、工具发现、OCR 语言查询成功；Codex CLI 确认可读取全局 `mineru` 配置。
- 在临时目录生成单页 PDF 与含中文、HTML 表格内容的 DOCX，真实上传转换后核对两份文档中的独立验证文本以及 Word 表格；未上传项目业务文档。旧版 `.doc` 受官方支持，本次未单独制作测试文件。
- 同一文档再次调用直接命中本地 Markdown 缓存，无需启动 MCP；源文件 SHA-256 与清单一致。源摘要不符或缓存正文损坏时拒绝复用，无效文件/Word 页码参数在上传前拒绝。
- 技能验证器通过，`pip check` 无损坏依赖；全局安装与仓库源码一致，原有 `node_repl` MCP 配置保留，凭据文件权限为 600。
