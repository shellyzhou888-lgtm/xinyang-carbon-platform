# 网站与小云总管

## v0.74.0 实时通话与页面任务

打开总管，点击“实时通话”，等状态变成“正在听”再说话。播报期间可以直接插话，或输入文字改变任务。点击“结束通话”、收起总管或隐藏网页会关闭麦克风。初次连接失败最多重试两次，通话结束后需要手动重新开启。原有的“单次语音”仍可用。

| 指令示例 | 操作 |
| --- | --- |
| 打开绿色家居片区，再定位万华生态 | 进入总览，切换片区，匹配企业并移动地图镜头 |
| 切到三维，再放大地图 | 依次切换视角、缩放。还支持卫星图、矢量图、旋转和标识开关 |
| 企业名录搜索光电 | 切换到名录，重置分类和片区筛选，按名称或业务查找 |
| 打开 2025 年 11 月能耗热力图 | 选择数字孪生时间轴上有数据的月份 |
| 画出 2025 年上半年能耗趋势 | 按月份筛选总管图表，也可说“显示企业能耗排名前 5 名” |
| 生成 2025 年减碳策略报告 | 复用报告服务。点击生成的链接，使用浏览器打印或另存 PDF |

页面计划最多 8 步。某步失败时中止其余步骤，已经完成的操作不会撤回。摄像头不参与通话。页面控制限于平台提供的控件，无任意点击、脚本执行或业务写入权限。

实时模式会在开启期间持续向千问发送麦克风音频，包括可能录入的背景声音。千问根据语音决定是否调用园区总管，接收任务的文字回执，最长 1600 字符。普通闲聊由千问直接回应。明确的页面指令和常用图表筛选可直接执行，其他业务分析仍交由 Pi 和 DeepSeek。报告服务向已配置的业务模型发送生成报告所需的指标、预警和措施。仅在获准处理这些数据的环境中使用。

## v0.73.0 页内引导和打断

- 说“本页有哪些图表？”列出当前工作区可定位的指标卡、图表面板和内容标签，再说“标出第二个”。文字定位在浏览器内完成。语音转写和回复播报仍通过千问处理。
- 说“打开排放分析，再标出年度排放额度使用率”。总管会等目标页面加载后再定位。多个标题匹配时会列出候选。仅允许切换平台的内容标签，不能随意点击表单或操作其他应用。
- 执行期间可直接发送新指令或点“打断说话”。旧任务停止展示，已提交的页面跳转及数据库查询不回滚。已检测到讲话后，停顿约 1.15 秒自动发送，可手动结束。麦克风需要手动开启。
- 收起面板停止交互，同一工作区会话内重新打开保留历史。刷新页面或点“新对话”可重新开始。

## v0.72.0 起的使用方式

点击左侧“总管”或右下角小云。输入任务，或点击“语音”说话，再点“结束并发送”。单次录音最长 12 秒。语音任务自动播报回复的前 700 字，可停止播报。关闭面板会停止本次交互，已开始的数据库查询可能继续到完成或超时。

- “打开 2025 年碳流网络”，随后说“切换到 2024 年”。简单导航由服务端白名单直接解析，保留当前子页。页面中的业务内容仍需要数据库。
- “画出 2025 年月度能耗和碳排放趋势”。图表使用工作区相同的统计接口，可展开数据。另支持能源结构和企业能耗前十。
- “运行 2025 年能碳诊断，列出优先策略并打开定位溯源”。诊断卡片展示重点问题、候选策略和预测，点击标题进入完整诊断。总管不执行导入、审批或修改业务记录。

文字和语音共用登录保护下的 `/api/agent`。Pi 与 DeepSeek 负责调度业务工具，千问 Realtime 负责实时转写和语音合成。业务模型会接收任务、上下文和相关工具结果，语音模型接收录音与需播报的回复。仅在获准使用这些模型处理对应数据的环境中启用。配置见[部署说明](deploy-xiaoyun.md)。

## 旧版独立语音架构存档

文档版本：v1.5（2026-10-22）

本文说明单个 Pi 总管 Agent 如何接入 Next.js 网站 `apps/web` 和小云语音助手（`@xiaoyun/voice`），识别业务板块并直接使用相关工具查询同一个数据库。

总览已加入高德/L7地图与ECharts-GL企业3D能耗视图；小云形象改为吸碳云朵动图。高德本机环境变量、企业坐标来源与红线缺口见[地图与来源说明](park-map-and-sources.md)。

## 1. 整体结构

```text
浏览器 http://localhost:3001（Next.js）
 ├─ 总览页（服务端组件）──── getParkOverview() ──────────────┐
 ├─ 右侧对话框 ── POST /api/agent（SSE）─────────────┐
 └─ 小云组件 ── WebSocket ── 小云后台 :8766 ────┤
                    千问实时语音 ── ask_platform_manager ┤
                                                   ▼
                                 单个 Pi 总管（DeepSeek）
                                                   ↓
                              按任务选择只读数据库工具 → PostgreSQL greensystem
```

- **网站对话**（文字）：每个浏览器会话在服务器内存里保存一个 Pi 总管；它判断问题所属板块，并直接调用总览、能源、碳管理、综合诊断、企业名录或数据治理相关数据库工具；审计记录 `channel='web'`、`agent_name='platform_manager'`。
- **语音**：千问负责听说与页面动作，园区业务问题通过 `ask_platform_manager` 调用同一个 Pi 总管；审计记录 `channel='voice'`、`agent_name='platform_manager'`。
- 总管只有一个 Agent 实例，不创建板块专家，也不调用已部署的板块 Agent。板块清单用于指导工具选择；跨板块问题由同一个总管直接调用多个相关工具并汇总。网页与语音共用 `packages/db-agent/src/manager.ts` 的工具选择规则。

## 2. 为什么这样拆

| 设计 | 原因 |
| --- | --- |
| Agent 跑在服务端（Route Handler），浏览器只收文字流 | 数据库密码和 DeepSeek Key 只在服务器读取；浏览器拿不到。 |
| SSE 流式返回 | Pi 的 `message_update` 事件逐字转发，用户不用等整段答案。 |
| 总管工具只读 | 语音误识别和未实现确认弹窗都不能触发导入、重算、审核或写 SQL；管理操作走现有有权限流程。 |
| `ask_platform_manager` 设为直达工具（voiceDirect） | 千问将完整园区业务问题交给共享总管，不需要在语音层复制板块工具选择规则。 |
| 页面动作只注册 `switch_year` | 只注册网页上真实存在的按钮功能；语音切年份与点击顶部年份按钮效果相同。 |

## 3. 本机启动

前提：仓库根目录 `.env` 中已有 `DATABASE_URL` 与 `DEEPSEEK_API_KEY`；本机有已授权的 SSH 私钥和已核验的服务器指纹。开发启动会自动建立本机 `15432` 数据库隧道（Mac、Linux、Windows 通用）。

1. 安装依赖（首次）：在 `apps/web` 运行 `npm install`。安装、开发启动和生产构建都会自动运行 `npm run voice:assets`，把小云浏览器资源复制到 `public/xiaoyun`；若需手动修复资源，可单独运行该命令。`.env.xiaoyun` 已存在时无需重新生成。
2. 填写 `apps/web/.env.xiaoyun`（已被 .gitignore 忽略，不会上传）：

   | 键 | 值 |
   | --- | --- |
   | `DASHSCOPE_API_KEY` | 千问（阿里云百炼）Key |
   | `QWEN_REALTIME_URL` | 千问实时语音地址。使用 `sk-ws-` 开头的工作空间 Key 时填该工作空间的专属地址 `wss://<工作空间域名>.cn-beijing.maas.aliyuncs.com/api-ws/v1/realtime`；不填则用公共地址 `wss://dashscope.aliyuncs.com/api-ws/v1/realtime` |
   | `DEEPSEEK_API_KEY` | DeepSeek Key |
   | `DEEPSEEK_BASE_URL` | `https://api.deepseek.com` |
   | `DEEPSEEK_MODEL` | `deepseek-v4-flash` |
   | `PYTHON_EXECUTABLE` | `C:\Users\53472\anaconda3\python.exe`（需 3.12+） |
   | `VOICE_PROJECT_MODULE` | `./voice-project.mjs` |
   | `PORT` | `8766` |
   | `ALLOWED_ORIGINS` | `http://localhost:3001,http://127.0.0.1:3001` |

   Key 不要加 `NEXT_PUBLIC_` 前缀，否则会被打包进浏览器代码。
3. 网页文字对话读取仓库根目录 `.env` 的 `DEEPSEEK_API_KEY`（或启动时的环境变量），请在根目录 `.env` 中补上这一行。
4. 启动小云后台：在 `apps/web` 运行 `npm run voice`（等于 `xiaoyun start --env .env.xiaoyun`）。
   - 小云后台用 dotenv 读取 `.env.xiaoyun`，**已存在的进程环境变量优先**。若启动脚本向进程注入了旧 Key，会覆盖文件里的新 Key；换 Key 后请直接用 `npm run voice` 启动，并用 `http://127.0.0.1:8766/api/health` 确认 `voiceReady`、`agentReady` 均为 `true`。
   - 语音接不通时依次检查：8766 端口是否在监听（后台进程停止后网页不会报错，只是不出现小云）；`.env.xiaoyun` 中两个 Key 是否为空；千问 Key 与 `QWEN_REALTIME_URL` 是否属于同一工作空间。
5. 启动网站：在 `apps/web` 运行 `npm run dev`（会先检查/启动数据库隧道，再自动构建 `packages/db-agent`），打开 http://localhost:3001 。未登录访问任何页面都会跳转到 `/login`。
   - 网站已运行但数据库断开时，可单独执行 `npm run db:tunnel`，恢复后刷新页面。SSH 重连日志在仓库根目录 `storage/db-tunnel/tunnel.log`；可用隧道会复用。
   - 开发服务器运行期间若修改了 `packages/db-agent/src` 的导出，先在 `packages/db-agent` 运行 `npm run build`，再重启网站开发服务器；`predev` 只在启动时构建一次，旧的 `dist/index.mjs` 会导致“Export ... doesn't exist in target module”。
6. 登录账户写在 `apps/web/.env.local`（不提交 Git）：`AUTH_USERNAME`、`AUTH_PASSWORD`、`AUTH_SECRET`。修改后重启网站。这是本机演示用的单账户签名 Cookie 会话（12 小时），多用户部署需改为用户表。

### 2026-10-28 全连接启动检查

- 本机 SSH 隧道仍正常，网站 `3001` 与小云 `8766` 后台未运行；重新以独立后台进程启动两个服务，日志放在 Git 忽略的 `storage/runtime/`，不依赖当前终端会话。
- 九项检查通过：SSH 隧道后的 PostgreSQL 实际查询、网页 DeepSeek 与语音 DeepSeek 的最小生成请求、千问实时语音 `session.updated`、项目 WebSocket `ready`、网站认证后健康接口、首页服务端渲染、小云浏览器资源和高德配置/SDK 下载。
- 网站健康接口数据库查询约 138 ms。千问检查未发送麦克风音频，实际收音和扬声器播放仍需用户在页面唤醒后验证；本轮未开启麦克风。
- 碳价同步已有进程复用，最近日志显示 CEA 分时源可用，CCER 官方站暂不可达时使用已实现的转载来源，未因检查直接写库。地图检查到配置与 SDK 可访问，未将其等同于所有瓦片和实际浏览器绘制均已验证。
- 临时检查明细保存在 `storage/runtime/connections-check.json`，不含 API 密钥、数据库连接串或登录会话；本次未修改应用源代码与本机凭据。

### 2026-10-27 Mac 本机语音连接验证

- 本次离线原因是 `8766` 小云后台没有运行；现有 `.env.xiaoyun` 已配置本机 Python、语音与 Agent 密钥及项目模块，无需更换凭据。
- 在 `apps/web` 执行 `npm run voice` 后，`http://127.0.0.1:8766/api/health` 返回 `mode=live`、`voiceReady=true`、`agentReady=true`。
- 使用网站 origin 对 `/voice` 发起 WebSocket `hello`，项目 `xinyang-park` 返回 `ready`；刷新网站后右下角显示“唤醒小云”，连接状态显示“全部在线”。
- 本轮检查到后台与项目协议握手；未开启麦克风、未验证实际收音及上游语音合成。用户点击小云后按浏览器提示允许麦克风即可开始真实语音验证。健康接口的 ready 字段表示密钥已配置，不等同于上游调用成功。
- 网站与语音后台是两个独立进程：仅启动 `npm run dev` 不会启动小云。若小云离线，重新运行 `npm run voice`，保持进程运行；页面会定期重试，也可刷新立即重连。

### 3.2 连接状态与常见“数据连接异常”（2026-10-21）

顶栏右侧的状态胶囊每分钟调用 `GET /api/health`，点击可查看三项：

| 项 | 判断方式 | 不可用时的处理 |
| --- | --- | --- |
| 园区数据库 | 服务端执行一次只读 `SELECT 1`（`packages/db-agent` 的 `ping()`），6 秒超时 | 在 `apps/web` 运行 `npm run db:tunnel`（跨平台）；Windows 也可用 `scripts/start-db-tunnel.ps1`；账号错误时检查根目录 `.env` 的 `DATABASE_URL` |
| AI 数据助手 | 服务端是否读取到 `DEEPSEEK_API_KEY`（只返回是否配置，不返回 Key） | 在根目录 `.env` 加 `DEEPSEEK_API_KEY=sk-…` 后重启网站；页面数据不受影响 |
| 小云语音 | 浏览器探测 `127.0.0.1:8766`（页面加载和手动重新检测时） | 在 `apps/web` 运行 `npm run voice`，并在 `.env.xiaoyun` 填写两个 Key |

2026-10-21 排查结论：隧道与数据库正常（应用查询约 0.2–0.4 秒）；文字助手报错是因为正在运行的网站进程没有 `DEEPSEEK_API_KEY`（根目录 `.env` 与 `.env.xiaoyun` 中都没有保存 Key）；语音 WebSocket 报错是因为小云后台未启动。小云组件现在先探测后台，离线时不挂载，避免浏览器反复重连报错。

端口说明：本机 3000 和 8765 已被另一个项目（另一套小云后台和网站）占用，因此本项目用 3001 / 8766，两套互不影响。改端口时要同时改 `.env.xiaoyun` 的 `PORT`、`ALLOWED_ORIGINS`，`components/VoiceAssistant.tsx` 的 `BACKEND_URL`，以及 `package.json` 的 `--port`。

## 3.1 本机测试记录（2026-10-20）

| 测试 | 结果 |
| --- | --- |
| 总览页读取数据库 | 2025 年 83,890 tce、288,428 tCO₂、增加值 177,874 万元、19 项中 6 项达标，与命令行 Agent 一致；显示模拟数据提示条 |
| 网页文字对话 | 原有数据库 Agent 测试记录；共享总管上线后的端到端记录见本次版本日志 |
| 小云直达工具 | 原有 `park_overview` 测试记录；当前入口已改为 `ask_platform_manager` |
| 小云页面动作 | “把页面切换到2024年”→ 执行 switch_year，网页切到 2024 |
| 小云后台分析（DeepSeek/Pi） | 原有单数据库 Agent 测试记录；当前业务分析由共享总管直接调用数据库工具 |

文字测试用小云公开的 `submitText`，与语音走同一条会话；麦克风需要在浏览器里实际说话验证。

## 4. 文件说明

| 文件 | 作用 |
| --- | --- |
| `apps/web/app/page.tsx` | 总览：综合能耗、碳排放、增加值、已达标指标、荣誉；含模拟数据时显示提示条 |
| `apps/web/app/api/agent/route.ts` | 总管文字对话接口，SSE 事件：start / text / tool_start / tool_end / done / error |
| `packages/db-agent/src/manager.ts` | 单个 Pi 总管、板块工具指引和双入口共用调用函数 |
| `apps/web/lib/server.ts` | 服务端单例：连接池、按会话缓存 Agent |
| `apps/web/components/ChatPanel.tsx` | 右侧对话框 |
| `apps/web/components/VoiceAssistant.tsx` | 挂载小云，注册 `switch_year`，年份变化时 `updateContext` |
| `apps/web/voice-project.mjs` | 小云后台项目模块（id `xinyang-park`），只注册总管入口和 Skill |
| `apps/web/app/admin/page.tsx` | 数据治理页（/admin）：治理工单、语义目录、问答对、关联图的审核（v0.13 起） |
| `apps/web/voice/skills/park-energy-carbon/SKILL.md` | 告诉 Pi 什么问题用哪个工具、怎么回答 |
| `packages/db-agent/src/voice-tools.ts` | 将总管入口适配为小云直达工具 |
| `packages/db-agent/src/overview.ts` | 总览查询，网页和语音共用 |

## 5. 已知限制

- 共享总管目前只读；导入、重算与审批需经现有有权限的管理流程，不受 `AGENT_WRITE_MODE=auto` 影响。
- 对话记忆保存在 Next.js 进程内存里，重启服务后清空（审计表里仍有完整记录）。
- 麦克风只能在 localhost 或 HTTPS 下使用；部署到别的机器需要 HTTPS 和同源代理。
- 目前大部分能耗与统计数据为模拟值，网页与语音都会提示“仅供演示”。
