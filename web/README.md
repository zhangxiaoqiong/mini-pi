# Mini Pi Web Console

Day 19 的 Next.js Web Console 通过 HTTP API 和 SSE 连接真实 Mini Pi AgentHarness，支持流式文本、工具调用、多轮对话、协作式取消和持久化故障后的显式新会话恢复。

> 当前仅限本机、单用户、单进程使用。所有标签页共享一个服务端会话，真实模型调用可能产生费用。

## 当前能力

- 真实模型流式文本与工具卡片。
- 有序 `MessagePart`：文本和工具调用按事件顺序交错渲染。
- `run_accepted`、立即 Stop 和取消失败反馈。
- 保留部分内容但严格区分 `completed`、`failed` 和 `aborted`。
- 多轮对话与显式 New session。
- 持久化失败后锁定故障 Harness，避免不一致会话继续执行。
- 请求体限量、网络事件 Zod 校验、字节级 SSE Frame 限制和有界发送队列。
- Enter 发送、Shift+Enter 换行、中文输入法组合态保护。

`src/lib/mock-agent.ts` 仍用于确定性的单元测试；生产页面使用 `src/lib/agent-client.ts`。

## 环境配置

先在仓库根目录和 `web/` 分别安装 lockfile 对应依赖：

```bash
npm ci
cd web
npm ci
```

在 `web/.env.local` 配置服务端环境变量：

```dotenv
LLM_BASE_URL=your_api_base_url
LLM_API_KEY=your_api_key
LLM_MODEL=your_model_name
MINI_PI_PROJECT_ROOT=/absolute/path/to/mini-pi
```

`MINI_PI_PROJECT_ROOT` 必须是绝对路径。不要将 API Key 放入 `NEXT_PUBLIC_*` 变量、客户端源码或 Next.js 公开 `env` 配置。`web/.gitignore` 已忽略 `.env*` 文件，但仍应检查 Git 状态，避免意外提交凭据。

也可以使用 Node.js 的 `--env-file` 显式加载已有服务端环境文件；不要把包含真实密钥的文件复制到客户端可访问目录。

## 启动

```bash
cd web
npm run dev
```

访问：<http://127.0.0.1:3000>

默认脚本绑定 `127.0.0.1`。生产模式同样默认仅监听本机：

```bash
npm run build
npm start
```

Web 生命周期脚本会先构建根目录后端，再从 `dist/web-api.js` 加载公开集成入口。修改后端源码后应重新启动开发服务。

健康检查：

```bash
curl http://127.0.0.1:3000/api/health
```

预期返回 `status: "ok"` 和当前 `maxTurns`。

## Commands

```bash
npm run dev      # 构建后端并启动 Next.js 开发服务
npm run check    # 构建后端、Next.js typegen、TypeScript 检查
npm test         # 构建后端并运行 Web 单元与集成测试
npm run lint     # ESLint
npm run build    # 构建后端和 Next.js 生产产物
npm start        # 在 127.0.0.1 启动生产服务
```

根目录和 `web/` 是两个 npm 项目，测试数量分别统计。Web 的 npm 脚本会通过 `npm --prefix .. run build` 构建后端，但不会执行后端测试。

## API

| Endpoint | 用途 |
|---|---|
| `GET /api/health` | 最小后端模块集成检查 |
| `POST /api/chat` | 提交 Prompt，通过 SSE 返回 Agent 事件 |
| `POST /api/abort` | 按客户端 requestId 请求取消活动 Run |
| `POST /api/session/reset` | 创建替代 Harness 和独立新 Session |

Chat、Abort 和 Reset 均要求本机 Host、同源 Origin、`application/json`、限量请求体和严格字段校验。Origin 检查不等于用户身份认证。

`POST /api/abort` 返回 `accepted: true` 只表示取消请求已被对应活动 Run 接受，不表示任务已经停止；最终状态以 SSE 的 `run_end` 为准。

## 生命周期与故障恢复

```text
run_start（本地）
  → run_accepted
  → text_delta / tool_start / tool_end
  → run_end: completed | failed | aborted
```

只有 `harness.run()` 成功完成模型执行、Session 持久化和后置 Hook 后，服务端才发送 `completed`。

持久化失败时：

- 页面保留已经生成的内容，显示 `PERSISTENCE_FAILED`。
- RunManager 标记故障，后续 Chat 返回 HTTP 503。
- 用户必须显式选择 New session。
- 替代 Harness 初始化成功后才会释放旧实例并清空本页消息。

Reset 不会修复旧 Session、撤销工具操作、同步其他标签页或加载历史会话。

## 工具权限与数据边界

Web 使用独立的 `.mini-pi/web/` 数据目录，不与 CLI 共用 Session、Workspace 或 Artifact 存储。

默认权限：

| 工具 | 策略 |
|---|---|
| `multiply` | allow |
| `read` | allow |
| `read_artifact` | allow |
| `load_skill` | allow |
| `delegate_tasks` | allow |
| `write` / `edit` / `bash` | deny |
| 未声明工具 | deny |

Subagent 没有文件、Shell 或递归委托工具。Web 不自动启动 MCP 子进程，CLI 的 MCP 功能不受影响。

正常工具参数和结果可能包含工作区数据，模型输出也属于不可信内容。页面按文本渲染，不使用 `dangerouslySetInnerHTML`；不要在共享会话中输入密码、API Key 等凭据。

## 资源预算

| 资源 | 当前上限 |
|---|---:|
| Chat 请求体 | 64 KiB |
| Abort / Reset 请求体 | 4 KiB |
| Prompt | 16 KiB |
| 单个 SSE Frame | 1 MiB |
| Web Streams 发送队列 | 2 MiB |

这些数值是应用工程预算，不是协议标准上限。发送队列超限时会中断 Stream 并请求协作式取消，但仍等待 Harness 清理后释放 Run Reservation。该机制不覆盖代理、TCP 或整个 Node.js 进程的全部缓冲。

## 已知限制

- 没有多用户鉴权、跨进程锁或 Serverless 实例协调。
- 所有标签页共享会话；刷新页面不会恢复 UI 历史，其他标签页不会自动同步 Reset。
- 没有历史 Session 侧栏、权限审批、Context Usage 和 Subagent 实时事件展示。
- HMR 期间全局 Manager 可能保留旧实例和旧配置。
- 工具参数与正常结果尚未实现通用脱敏。
- 当前 localhost 默认配置不适用于直接容器部署；Day 20 需要显式调整容器监听地址和端口映射。
