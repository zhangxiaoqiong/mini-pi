# Day 19：Next.js Agent API、SSE 与真实 Agent 集成

## 1. 本课目标

在 Day 18 的 React Web Console 基础上，将 Mock 事件流替换为真实 Mini Pi AgentHarness，形成一条完整的全栈执行链路：

```text
Browser / React
  → HTTP POST
  → Next.js Route Handler
  → RunManager
  → AgentHarness
  → Model Provider / Tools / Subagents
  → AgentEvent Adapter
  → SSE
  → runSession
  → Reducer / Ordered Parts
```

本课实现：

- Next.js Node.js Route Handler 与后端模块边界。
- Harness Factory 与可测试的 RunManager。
- `POST /api/chat`、`POST /api/abort` 和 `POST /api/session/reset`。
- AgentEvent 到网络事件的适配与运行时 Schema 校验。
- 请求体限量、字节级 SSE Parser 和有界发送队列。
- `run_accepted`、立即 Stop 和真实终态映射。
- 持久化失败后的故障锁定与显式新会话恢复。
- 保留 Day 18 的 RunSession、Reducer、Ordered Parts 和输入保护。

本课不引入 PostgreSQL、Redis、Docker、多用户鉴权或跨进程协调；这些内容属于后续课程。

## 2. 为什么使用 HTTP POST + SSE

Agent 的一次 Run 可能持续产生文本和工具事件。普通 JSON 响应只能等待整个任务结束，SSE 则允许服务端在同一个 HTTP 响应中持续推送事件。

| 方案 | 适用性 |
|---|---|
| 普通 HTTP JSON | 实现简单，但不能实时展示执行过程 |
| SSE | 适合服务端持续发送文本和工具事件 |
| WebSocket | 支持双向通信，但当前场景会增加不必要的连接管理复杂度 |

浏览器原生 EventSource 主要面向 GET。本课需要通过 POST 提交 Prompt，因此使用 `fetch()` 和 ReadableStream 消费 SSE 格式的数据。

Stop 不依赖关闭 SSE 连接，而是通过独立的 Abort API 请求真实 Agent 停止。这样可以继续读取服务端最终的真实终态。

## 3. 三个教学单元

| 单元 | 核心内容 | 建议时长 |
|---|---|---|
| Day 19A | Next.js 模块边界、Harness Factory、依赖注入 | 30 分钟 |
| Day 19B | RunManager、SSE 协议、背压与取消机制 | 45 分钟 |
| Day 19C | React 集成、故障恢复、安全与回归测试 | 45 分钟 |

拆分的目的是让 Module Boundary、Lifecycle Contract 和 Backpressure 得到完整实现，而不是只在验收清单中提出要求。

## 4. 工程结构

```text
src/
├── harness/
│   ├── config.ts              # HarnessConfig
│   └── harness.ts             # lastRunOutcome
└── web-api.ts                 # Web 服务端公开集成入口

web/
├── src/
│   ├── app/api/
│   │   ├── health/route.ts
│   │   ├── chat/route.ts
│   │   ├── abort/route.ts
│   │   └── session/reset/route.ts
│   ├── server/
│   │   ├── create-harness.ts
│   │   ├── run-manager.ts
│   │   ├── run-manager-instance.ts
│   │   ├── chat.ts
│   │   ├── event-adapter.ts
│   │   ├── request-body.ts
│   │   └── sse-writer.ts
│   └── lib/
│       ├── agent-client.ts
│       ├── protocol.ts
│       ├── run-control.ts
│       ├── run-session.ts
│       ├── reducer.ts
│       └── types.ts
└── tests/
    ├── chat.test.ts
    └── protocol.test.ts
```

纯 RunManager、协议校验器和 SSE Parser 不导入 `server-only`。Next.js 服务端单例负责真实 Factory 和 `globalThis` 装配，单元测试可以注入 Fake Harness。

## 5. Day 19A：模块边界与组合根

### 5.1 为什么不直接从 Web 导入全部后端源码

根目录后端使用 NodeNext 和 `.js` 导入路径，Web 则使用 Next.js 的 Bundler Resolution。直接跨项目引用源码会把两套 TypeScript 配置和传递依赖同时暴露给 Next.js。

本课采用显式构建边界：

1. 根目录 TypeScript 开启 `declaration`，先生成 JavaScript 和类型声明。
2. `src/web-api.ts` 只导出 Web 需要的 Harness、Provider、Permission 和事件类型。
3. Next.js 服务端从 `dist/web-api.js` 导入，不加载 CLI 入口。
4. Web 的 `predev`、`precheck`、`pretest` 和 `prebuild` 脚本先构建后端。
5. Turbopack Root 设置为 `mini-pi/`，覆盖 `web/` 和根目录 `dist/`。

这仍然是一个 monorepo 内的教学集成方案，不是已经发布的独立 npm Package。

### 5.2 Web Harness Factory

`createWebHarness()` 只在服务端执行，要求四项环境变量：

- `LLM_BASE_URL`
- `LLM_API_KEY`
- `LLM_MODEL`
- `MINI_PI_PROJECT_ROOT`

Web 使用独立数据目录：

```text
.mini-pi/
├── sessions/          # CLI
├── workspaces/
├── artifacts/
└── web/
    ├── sessions/      # Web
    ├── workspaces/
    └── artifacts/
```

这样可以继续保持 Session JSONL 的单写者边界，不自动迁移 CLI 历史会话。

### 5.3 Dependency Injection 与 Composition Root

RunManager 通过构造函数接收 `() => Promise<H>`，不直接加载真实 Provider：

```ts
const manager = new RunManager(async () => fakeHarness);
```

真实应用只在 `run-manager-instance.ts` 中装配：

```text
createWebHarness
  → RunManager<AgentHarness>
  → globalThis 单例
  → Route Handler
```

`globalThis` 只能减少开发模式热更新导致的重复实例，不能提供跨 Worker、跨进程或跨容器的一致性，也不是完整的 HMR 资源管理方案。

## 6. Day 19B：身份与网络协议

### 6.1 三种标识不能混用

| 标识 | 生成方 | 用途 |
|---|---|---|
| client requestId | 浏览器 | 请求关联、取消和 UI 隔离 |
| backend runId | Agent Runtime | 后端单次执行追踪 |
| sessionId | AgentHarness | 会话和事件归属 |

网络事件中的 `runId` 保留 Day 18 的字段名称，但其值是客户端 requestId。Adapter 负责将后端事件投影到该请求，不要求浏览器知道真实后端 Run ID。

订阅回调同时检查 sessionId 和当前 backend runId，避免旧 Run 或其他 Session 的事件混入当前响应。

### 6.2 网络事件与本地事件分离

服务端网络事件包括：

- `run_accepted`
- `text_delta`
- `tool_start`
- `tool_end`
- `run_end`

`run_start` 仍由浏览器本地 dispatch，不通过网络发送，避免重复创建 User 和 Assistant 消息。

`web/src/lib/protocol.ts` 使用 Zod 定义严格 Schema。TypeScript 类型断言不能替代网络数据的运行时校验。

### 6.3 终态必须来自真实执行结果

Agent Runtime 发出 `agent_end` 后，Harness 仍可能执行 Session 持久化和后置 Hook。因此只有 `harness.run()` 成功返回后才能发送 `completed`。

本课复用 Harness 内部的 RunOutcome，通过只读 `lastRunOutcome` 获取本次执行结果，没有新增一套平行的异常类型。

| 实际结果 | 网络终态 | errorCode |
|---|---|---|
| 初始化失败 | `failed` | `INITIALIZATION_FAILED` |
| 初始化期间确认取消 | `aborted` | 无 |
| 模型、工具或运行异常 | `failed` | `EXECUTION_FAILED` |
| Runtime 确认取消 | `aborted` | 无 |
| 持久化失败 | `failed` | `PERSISTENCE_FAILED` |
| 持久化成功 | `completed` | 无 |

关键原则：

> Cancellation Requested 不等于 Execution Aborted。

保存期间收到取消请求时，保存成功仍为 `completed`，保存失败仍为 `failed + PERSISTENCE_FAILED`。不能只根据 AbortSignal 判断终态。

## 7. RunManager 与取消协议

### 7.1 先 Reserve，再 Await

RunManager 在第一个异步等待之前同步预留执行权：

```text
validate request
  → reserve(requestId)
  → run_accepted
  → await prepare()
  → subscribe
  → await harness.run()
  → unsubscribe / release
```

初始化、运行和持久化期间都禁止第二个 Run 重入。这里的互斥只在单个 Node.js 进程内有效。

### 7.2 为什么需要 run_accepted

浏览器发送 Chat 后立即点击 Stop 时，Abort 请求可能先于 Chat 的 Run Reservation 到达服务端。如果直接返回 `accepted: false` 并清除取消意图，这次 Stop 就会丢失。

当前协议：

1. 服务端 Reserve 成功后、异步初始化前发送 `run_accepted`。
2. 客户端在收到确认前记录 `cancelRequested`。
3. 收到确认后补发 Abort。
4. `accepted: true` 只表示找到并接受对应 Run 的取消请求，不表示任务已经停止。
5. 页面继续保持 SSE 连接，等待真实 `run_end`。
6. 取消失败或未被确认时显示反馈，并允许重试。
7. 终态后不再发送取消请求，旧请求的异步回调不能污染新 Run。

页面阶段区分为 `connecting`、`running` 和 `cancelling`，它们与 Reducer 的 RunStatus 相关但不完全相同。

## 8. 请求与 SSE 资源预算

以下数值是 Mini Pi 当前的工程预算，不是 HTTP、SSE 或 Next.js 官方协议上限：

| 资源 | 上限 |
|---|---:|
| Chat 请求体 | 64 KiB |
| Abort / Reset 请求体 | 4 KiB |
| Prompt | 16 KiB |
| 单个 SSE Frame | 1 MiB |
| Web Streams 发送队列 | 2 MiB |

### 8.1 JSON 解析前限制实际字节数

`request-body.ts` 使用 ReadableStream Reader 累计请求体字节数，超限返回 HTTP 413。Content-Length 只能作为辅助信息，不能替代实际读取限制。

Chat、Abort 和 Reset 共享以下检查：

- 本机 Host 与同源 Origin。
- `Content-Type: application/json`。
- 请求体实际字节预算。
- UTF-8 解码、JSON 解析和严格 Schema 校验。

这些限制发生在应用层，不代表反向代理或 HTTP Server 已具备完整的传输层资源治理。

### 8.2 字节级 SSE Parser

字符串 Parser 如果先查找完整 Frame、执行 JSON.parse，再检查剩余 buffer，会让已经带分隔符的超大 Frame 绕过限制。

当前实现直接逐字节处理：

- 在解码和 JSON.parse 前限制完整及未完成 Frame。
- 正确处理任意网络 Chunk 分片和中文 UTF-8 分片。
- 校验事件 Schema、requestId 和接收确认顺序。
- 要求 `run_accepted` 首先且只出现一次。
- 收到 `run_end` 后结束；无终态断流按失败处理。

### 8.3 有界队列与 Load Shedding

EventBus 是同步发布机制，不能因为 HTTP 消费者较慢就自动暂停 Agent。

本课采用：

```text
ByteLengthQueuingStrategy
  + enqueue 前检查 Frame 与 desiredSize
  + 超限 controller.error()
  + 请求 Harness Abort
  + 等待执行清理后 release
```

只设置 highWaterMark 并不能阻止 enqueue 继续增加队列，必须主动检查。

这是一种 Load Shedding（过载舍弃）策略，不是完整的端到端流量控制。限制只覆盖 Web Streams 内部队列，不包含 Node.js、代理服务器和 TCP 缓冲区的全部内存。

## 9. Day 19C：复用 RunSession

页面没有重新实现一套真实流生命周期，而是保留 Day 18 抽象：

```ts
await runSession({
  runId,
  prompt,
  signal: controller.signal,
  stream: (id, signal) =>
    agentStream(prompt, id, signal, control.accept),
  dispatch
});
```

职责划分：

| 模块 | 职责 |
|---|---|
| `agentStream` | HTTP、SSE 和网络事件解析 |
| `run-control` | 接收确认、取消意图和取消反馈 |
| `runSession` | 本地 run_start、异常和缺失终态处理 |
| `chatReducer` | 消息、工具状态与 Ordered Parts |
| React Page | 用户输入、Stop、New session 和状态展示 |

Mock Stream 继续用于单元测试；生产页面使用真实 Agent Stream。两种数据源共享同一个 RunSession 契约。

## 10. 持久化故障与新会话恢复

Harness 在持久化失败后拒绝继续执行，防止内存消息与磁盘 Session 继续分叉。Web 不直接清除该保护标记。

故障流程：

```text
PERSISTENCE_FAILED
  → RunManager 标记 faulted
  → 后续 Chat 返回 HTTP 503
  → 页面保留已生成内容并提示保存失败
  → 用户显式选择 New session
  → 初始化替代 Harness
  → 成功后释放旧 Harness 并清空本页 UI
```

Reset 与 Run 使用相同的互斥边界。替代 Harness 初始化失败时保留旧实例和故障状态。

Reset 不表示：

- 修复或恢复旧 Session JSONL。
- 撤销已经发生的模型调用或工具操作。
- 同步清空其他标签页。
- 自动加载历史会话。

## 11. 安全配置与可信边界

- 默认 `dev` 和 `start` 均绑定 `127.0.0.1`。
- API Key、Provider 和 Harness 只存在于服务端；不得使用 `NEXT_PUBLIC_` 暴露密钥。
- Host / Origin 检查只是基础跨站请求防护，不等于用户身份认证。
- 仅支持本机、单用户、单进程；所有标签页共享一个服务端会话。
- Web 使用独立 `.mini-pi/web/` 数据目录。
- 允许 `multiply`、`read`、`read_artifact`、`load_skill` 和 `delegate_tasks`。
- 默认拒绝 `write`、`edit`、`bash` 及未声明工具。
- Subagent 使用空工具列表，不能通过委托间接获得文件或 Shell 工具。
- 本课不在 Web 中自动启动 MCP 子进程，CLI 的 MCP 生命周期不变。
- 工具异常结果使用固定提示；正常工具参数和结果仍可能包含工作区敏感数据。
- 模型输出和工具数据均按不可信文本渲染，不使用 `dangerouslySetInnerHTML`。

## 12. 自动化测试

Day 18 基线为后端 114 项、Web 19 项。本课新增：

- 后端 2 个终态相关测试场景。
- Web 13 个测试场景，Web 总数变为 32 项。

覆盖重点：

| 类别 | 场景 |
|---|---|
| Module Integration | 后端构建入口与 Next.js 模块加载 |
| RunManager | 初始化失败重试、并发拒绝、Factory 注入 |
| Lifecycle | 执行失败、持久化失败、资源清理 |
| Cancellation | 初始化取消、立即 Stop、错误 requestId、保存期间取消 |
| Request Validation | 超大请求体、非法 JSON、Origin 和严格字段 |
| SSE Parser | 任意字节分片、中文、超大完整与未完成 Frame |
| SSE Writer | 慢消费者、队列超限、只触发一次取消 |
| Event Protocol | 非法事件、错误 ID、接收顺序和缺失终态 |
| Recovery | 故障拒绝、Reset 互斥、替代实例初始化 |
| UI Regression | Ordered Parts、部分内容保留、RunSession 行为 |

执行命令：

```bash
# Backend
npm run check
npm run check:test
npm test
npm run build

# Web
cd web
npm run check
npm test
npm run lint
npm run build
```

### 当前实施记录

截至 2026-12-12，已有实施记录显示：

- 后端原 114 项基线通过，新增 2 项测试单独通过。
- Web 32 项测试通过，TypeScript、ESLint 和生产构建通过。
- 已记录真实模型、multiply、多轮对话、Subagent、权限拒绝、Stop、立即 Stop、持久化失败和新会话恢复的手动验收。

最终收尾修改后的后端全量回归和前后端联合验收仍需重新执行。Roadmap 在最终回归与提交完成前保留未勾选状态。

## 13. 手动验收

启动服务后访问 `http://127.0.0.1:3000`：

1. 输入“请使用 multiply 工具计算 37 × 41”，确认工具结果为 1517。
2. 继续询问“刚才的计算结果是多少？”，检查多轮上下文。
3. 使用 `delegate_tasks` 比较两个主题，确认主 Agent 能汇总无工具 Subagent 的分析。
4. 要求创建文件或执行 Shell，确认 `write`、`edit`、`bash` 被拒绝，并检查文件系统没有对应变化。
5. 分别测试普通 Stop 和提交后的立即 Stop，以服务端 `run_end` 为准。
6. 模拟持久化失败，确认页面显示失败而非成功或取消，并通过 New session 显式恢复。
7. 检查断流时已有文本仍保留，但 Run 不得被标记为成功。

真实模型测试可能产生 API 费用，模型文本和工具调用顺序不必与示例完全一致。

## 14. 已知限制

- 没有多用户隔离和 API 鉴权，不应暴露到公共网络。
- 没有跨进程锁、共享 RunManager 或 Serverless 实例协调。
- 页面刷新不会加载服务端历史，其他标签页也不会自动同步 Reset。
- 没有历史 Session 选择、审批交互、Context Usage 和 Subagent 实时事件展示。
- 持久化故障只提供显式新会话恢复，不自动修复旧 Session。
- 有界 SSE 队列不等于整个进程或网络链路的完整背压。
- HMR 期间全局 Manager 可能保留旧实例和旧配置。
- 工具参数与正常结果尚未做通用脱敏。
- Next.js 仍依赖根目录先构建 `dist/`，后端修改后需要重新启动开发服务。
- 默认 localhost 配置不适合直接放入容器；Day 20 需要显式调整容器监听地址，同时限制宿主机端口暴露。

## 15. 思考题参考答案

**问题：Agent 已发出 `agent_end`，但 Session 保存发生磁盘错误，Web UI 应展示什么？**

应展示 `failed`，并保留已经生成的内容作为部分结果。

原因是模型推理结束不等于应用级 Run 成功。持久化是本次 Harness Run 的组成部分，失败意味着内存状态与磁盘状态可能不一致。此时应报告 `PERSISTENCE_FAILED`、拒绝继续复用故障会话，并让用户显式创建新会话，而不是显示 `completed`、继续等待或删除已有输出。

## 16. 下一课边界

Day 20 再讨论 PostgreSQL、Redis、Docker 和部署：

- PostgreSQL 面向 Session、Message 和 Run 持久化。
- Redis 面向分布式状态和跨实例协调。
- Docker 面向可复现运行环境。
- 部署时必须重新审查监听地址、密钥、工具权限和资源隔离。

本课先保证单进程真实执行链路正确，不以提前引入基础设施替代生命周期与协议的正确性。
