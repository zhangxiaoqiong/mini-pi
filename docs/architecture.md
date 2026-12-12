# Mini Pi 系统架构设计

**Version:** 1.0

**Status:** Proposed

## 1. 设计目标

Mini Pi 是一个轻量级、模块化、可扩展的 AI Agent Harness。

核心目标：

- 模型无关（Model Agnostic）
- 工具可组合（Composable Tools）
- 状态可管理（Stateful Runtime）
- 能力可扩展（Extensible Harness）
- 执行可控制（Controlled Execution）
- 系统可观测（Observability）

## 2. 总体架构

```mermaid
flowchart TD
    APP["Application: CLI / Web / API"]
    H["Agent Harness"]
    R["Agent Runtime"]
    M["Model Provider"]
    T["Tool System"]
    C["Context Engine"]
    I["Infrastructure"]
    F["TypeScript / Node.js / OS"]

    APP --> H
    H --> R
    H --> C
    R --> M
    R --> T
    R --> C
    M --> I
    T --> I
    C --> I
    I --> F
```

## 3. 模块职责

| Module | Responsibility |
|---|---|
| ai | 模型接口、消息协议、Provider 与 Streaming |
| agent | Agent Loop、状态、事件、任务执行 |
| tools | 工具定义、注册、校验与执行 |
| context | 上下文组装、Token 预算、Memory、Compaction |
| skills | Skill 发现、元数据校验与渐进式披露 |
| extensions | Extension 注册、生命周期 Hook 与审计 |
| mcp | MCP Client、stdio 连接与外部 Tool Adapter |
| security | 默认拒绝的 Permission Engine 与审批接口 |
| scheduler | DAG 校验、任务依赖与受限并发调度 |
| subagent | 独立 Agent 实例与子任务上下文隔离 |
| harness | Session、Skills、Extensions、权限和生命周期 |
| web | React / Next.js 控制台、UI 事件投影与 SSE |
| cli | 命令行输入、输出及交互 |
| tests | 单元测试、集成测试及回归验证 |

## 4. 依赖原则

- 应用层依赖 Harness。
- Harness 负责编排 Agent Runtime 及相关组件。
- Agent Runtime 通过明确接口调用模型、工具和上下文组件。
- Provider、Tool 和 Context 模块不反向依赖应用层。
- 避免循环依赖。
- 核心运行时不依赖具体 UI 框架。
- 具体模型厂商的 API 差异由 Provider Adapter 处理。

## 5. 核心执行流程

```mermaid
flowchart TD
    A[User Input] --> B[Initialize Task]
    B --> C[Assemble Context]
    C --> D[Model Inference]
    D --> E{Tool Calls?}
    E -->|Yes| F[Validate and Authorize]
    F --> G[Execute Tools]
    G --> H[Update Messages and State]
    H --> C
    E -->|No| I[Return Final Result]
```

实际运行时还需要处理异常、取消、超时、最大执行步数及人工审批。

## 6. 核心数据契约

以下为规划中的核心接口，并非已经实现：

| Contract | Purpose |
|---|---|
| Message | 统一消息协议 |
| ToolCall | 模型产生的工具调用请求 |
| ToolResult | 工具执行结果 |
| ModelProvider | 模型接口抽象 |
| AgentEvent | Agent 运行事件 |
| AgentState | Agent 当前状态 |
| Tool | 工具定义与执行接口 |
| Session | 会话及持久化信息 |

## 7. 数据存储策略

初期采用内存状态管理。

后续根据实际需求逐步引入：

- JSONL：会话及事件记录。
- SQLite：本地结构化数据。
- PostgreSQL：服务端数据持久化。
- Redis：缓存和异步任务协调。

不在初始阶段引入不必要的数据库及分布式基础设施。

## 8. 安全设计

模型生成的内容不能直接被视为可信指令。

工具执行需要逐步引入：

- Runtime Schema Validation
- Workspace Isolation
- Permission Control
- Human Approval
- Timeout and Cancellation
- Output Limits
- Sandbox

## 9. 工程质量

- TypeScript strict 类型检查
- 自动化测试
- 结构化事件与日志
- 可观测性与模型调用追踪
- Agent Evals 与回归测试
- Git 版本管理

## 10. 扩展机制

Mini Pi 的扩展能力分为四层：

| 机制 | 作用 | 当前实现 |
|---|---|---|
| Tool | 可执行的函数能力 | Read / Write / Edit / Bash / load_skill |
| Skill | 专业知识与操作流程 | `.agents/skills/<name>/SKILL.md` |
| Hook | 执行生命周期拦截与观察 | beforeRun / afterRun / beforeToolCall / afterToolCall |
| Extension | 注册工具与 Hook 的模块 | 本地 TypeScript 模块 |

Skill 采用渐进式披露：启动时只加载元数据，模型通过 `load_skill` 工具按需获取完整指令。Skill 内容被视为数据，不授予额外权限，也不能覆盖 Runtime 策略。

Hook 分为控制型与观察型：

- 前置 Hook（`beforeRun`、`beforeToolCall`）采用 fail-closed 策略，异常会阻止执行。
- 后置 Hook（`afterRun`、`afterToolCall`）采用异常隔离策略，观察失败不会改变已完成的执行结果。

当前限制：

- Skill 只支持 Level 1/2（元数据与 SKILL.md），不提供 Level 3 资源访问或脚本执行。
- Hook 只能拒绝或观察，不支持改写工具参数或工具结果。
- Extension 作为可信本地代码运行在 Node.js 主进程内，没有插件沙箱。
- Hook 使用协作式取消与超时；不响应 AbortSignal 的同步阻塞代码仍可能阻塞 Event Loop。

## 11. MCP、权限与沙箱

MCP 用于标准化外部能力的发现和调用，不替代 Tool Calling 或 Tool Registry。

当前实现：

- `McpConnection` 通过 stdio 启动受信任的本地 MCP Server。
- 只注册宿主配置的 `allowedTools`，不直接信任远端发现的全部工具。
- 工具名称加 `mcp_<server-id>_` 前缀；描述和 JSON Schema 由宿主控制。
- 权限通过 `beforeToolCall` Extension 执行，默认拒绝未知工具，支持 `allow`、`deny`、`ask`。
- `ask` 只支持程序化 ApprovalHandler；没有 Handler 时默认拒绝。
- 资源预算：最多 10 个工具、Catalog 4 KiB、单次结果 64 KiB、Transport Buffer 1 MiB。

安全边界：

- MCP 子进程是进程隔离，不是操作系统沙箱；它仍拥有当前用户的文件和网络权限。
- 对 MCP Server 的信任必须在进程启动前建立，不能依赖工具调用阶段的 Permission Hook。
- 尚未实现参数级/资源级权限、完整人工审批和 OS/Container Sandbox。
- MCP 返回内容仍是不可信数据；System Prompt 和工具描述中的说明只能降低注入风险，不构成强制边界。

## 12. 多 Agent 协作

职责分离：

| 模块 | 职责 |
|---|---|
| Planner | 由模型决定任务拆解方式 |
| Scheduler | 确定性 DAG 调度、依赖与并发控制 |
| Executor | 独立执行单个任务 |
| Orchestrator | 规划、委托、汇总与最终判断 |

当前实现：

- `TaskScheduler` 执行前校验重复 ID、未知依赖和循环依赖。
- 采用批次式调度，单次委托最多两个子任务并行。
- 上游失败、跳过或取消时，下游任务标记为 `skipped`。
- `SubagentRunner` 为每个任务创建独立 `Agent`，不继承父 Agent 的完整消息历史。
- Subagent 默认不注册任何工具，不加载 Skills、MCP 或委托工具，避免权限扩张和递归委托。
- `delegate_tasks` 是标准 Tool，仍然经过 Schema 校验、Permission Hook 和 Audit Hook。
- 父 Agent 的 AbortSignal 会传播到 Scheduler、Subagent 和 Provider。

当前限制：

- 批次式调度不会动态补位；一个批次必须等待全部任务结束。
- 没有 Host 全局并发限制和累计 Token/费用预算。
- 子任务不单独持久化，不支持断点续跑或自动重试。
- 子 Agent 事件尚未汇总到父 Agent EventBus。
- 尚无通用权限继承机制；Subagent 采用“无工具”保守策略。
- 取消和超时都是协作式的，依赖 Provider 正确响应 AbortSignal。

## 13. Web UI 与事件投影

Web 的 npm 生命周期脚本先编译后端，Next.js 服务端从 `dist/web-api.js` 加载 ESM 与类型声明。CLI 入口不会被导入。客户端只引用协议和 UI 模块。

进程内的 RunManager 注入 Harness Factory。Chat 请求先通过 Origin、Host、JSON 字节限制和字段校验，再同步预留、发送接收确认、异步准备 Harness。订阅按 Session 与 Runtime Run ID 过滤，向 UI 映射客户端 ID。只有 Harness 保存成功才发送 completed。退出时解除订阅并释放预留。Reset 与整个过程互斥，先准备新会话，成功后替换并释放旧实例。

```text
AgentHarness → event-adapter → SSE → agentStream → runSession
  → UIEvent
  → chatReducer
  → ChatState
  → React
```

核心契约：

- `UIEvent` 是前端 DTO，与后端 `AgentEvent` 解耦，不直接复用后端类型。
- `run_start` 由客户端在发起请求前本地 dispatch。这样即使请求在首个事件前失败，`run_end` 仍能把 Run 标记为 `failed`，而不是被 Reducer 忽略。
- `ChatMessage.parts` 是有序联合类型：`text` 与 `tool` 按真实事件顺序交错。工具详情只保存在 `ChatState.tools`，Part 仅保存引用，避免双重状态更新。
- Reducer 只接受当前 active run 的事件；迟到事件、重复 `tool_start` 和跨 Run 事件均被忽略。
- `run_end` 会把仍未结束的工具标记为 `cancelled` 或 `error`。
- 输入框支持 Enter 发送、Shift+Enter 换行，并通过 `nativeEvent.isComposing` 避免中文 IME 确认候选词时误发送。

身份边界：

| 标识 | 生成方 | 用途 |
|---|---|---|
| client runId | 浏览器 | UI 请求关联与状态隔离 |
| backend runId | Agent Runtime | Day 19 由 Adapter 映射 |
| sessionId | Harness | Day 19 会话关联 |

## 14. 取消、故障和边界

- Stop 先记录意图，收到 run_accepted 后调用 Abort。请求成功仅表明找到了该 Run，页面继续消费 run_end。断连或发送队列超限时请求协作取消，等待 Harness 清理。
- tool_end 的成功内容映射为 result，工具异常返回固定提示。工具失败可以由 Agent 处理，整个 Run 仍可能完成。工具参数与正常结果以文本展示，可能含工作区数据。
- 保存失败锁定当前会话，保留 UI 输出。New session 成功后清空本页消息。其他标签页不会自动同步，刷新页面也不会自动加载历史。
- 仅支持本机 HTTP 单用户单进程。Origin 检查无法替代身份认证。队列限制只覆盖 Web Streams 本身。没有跨实例锁、审批界面或自动恢复。
- 模型和工具参数可能包含敏感数据，不要向共享会话输入凭据。API Key 只由服务端 Provider 使用。

## 15. 实现策略

采用渐进式、项目驱动的开发方式。

优先实现最小可运行 Agent，再逐步扩展 Context、Harness 和应用交互层。

本文描述目标架构，不代表所有模块已经完成。实际架构随着实现与验证持续演进。