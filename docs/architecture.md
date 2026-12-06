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
| harness | Session、Skills、Extensions、权限和生命周期 |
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

## 10. 实现策略

采用渐进式、项目驱动的开发方式。

优先实现最小可运行 Agent，再逐步扩展 Context、Harness 和应用交互层。

本文描述目标架构，不代表所有模块已经完成。实际架构随着实现与验证持续演进。