# Day 17：Task Scheduler、Subagent 与多 Agent 协作

## 1. 本课目标

在 Day 16 的 Harness、MCP 与权限基础上，实现最小的层级式多 Agent 系统：

- 确定性 DAG Task Scheduler。
- 独立上下文、默认无工具的 Subagent。
- `delegate_tasks` 委托工具。
- 父子任务取消传播。
- Harness → Agent → Delegation → Subagent 集成。

## 2. 实现结构

```text
src/
├── scheduler/
│   ├── types.ts        # TaskDefinition / TaskResult / TaskExecutor
│   └── scheduler.ts    # DAG 校验与批次式调度
├── subagent/
│   └── runner.ts       # 独立 Agent 执行器
└── extensions/
    └── delegation.ts   # delegate_tasks 工具
```

`src/index.ts` 注册 `task-delegation` Extension，并在 PermissionEngine 中允许 `delegate_tasks`。

## 3. Scheduler 设计

执行前校验：

- 任务数量 1–8。
- 任务 ID 格式与唯一性。
- Prompt 非空且不超过 4 KiB。
- 依赖不重复、不存在未知依赖、不存在循环依赖。

调度策略：

- 只调度依赖全部 `completed` 的任务。
- 每批最多两个任务并行，批次结束后再调度下一批。
- 这是 Wave-based Scheduler，不做动态补位。
- 上游 `failed` / `skipped` / `cancelled` 会传播为下游 `skipped`。
- 父 Signal 取消时，不再启动新任务；运行中的任务通过 Signal 协作式取消。
- 依赖结果在执行前 `structuredClone`，Executor 修改副本不会污染调度状态。

任务状态：

```text
pending → running → completed | failed | cancelled
pending → skipped
```

`completed`、`failed`、`skipped`、`cancelled` 均为终止状态；本课不支持自动重试。

## 4. Subagent 设计

每个子任务创建一个独立 `Agent`：

```ts
new Agent(provider, [], options)
```

不通过 `AgentHarness` 创建，因此不会自动获得：

- Skills。
- 内置文件/Shell 工具。
- MCP Tools。
- `delegate_tasks` 递归委托。
- Session 持久化。

Subagent 仍然拥有：

- Model Provider 与 Streaming。
- Agent State 与 EventBus。
- Context Builder。
- Abort 控制。

约束：

- `maxTurns: 3`。
- 独立上下文预算 16K / 2048 / 1024。
- 单个子任务协作式超时 60 秒。
- 输出上限 2 KiB，生成完成后检查。
- 依赖结果作为不可信数据传入，System Prompt 明确禁止当作新指令。
- 当前不支持真实模型并发压力验证；Provider 需要支持独立 stream 并发。

## 5. 委托工具

`delegate_tasks` 是标准 Tool，因此主 Agent 的委托仍然经过：

```text
JSON Schema Validation
  → Permission Hook
  → Audit Hook
  → delegate_tasks
  → TaskScheduler
  → SubagentRunner
```

约束：

| 约束 | 值 |
|---|---|
| 单次委托任务数 | 1–4 |
| 并发 | 2 |
| 单任务 Prompt | 4 KiB |
| 单任务输出 | 2 KiB |
| 汇总结果 | 32 KiB |
| 工具并发 | serial |

`delegate_tasks: "deny"` 时，不会创建 Scheduler 任务，也不会发起任何子任务模型请求。

委托结果超过 8 KiB 时，仍会由 Day 13 的 ContextCompactor 进行 Tool Result Offloading；结果可以通过 `read_artifact` 分段读取。

## 6. 取消传播

```text
Harness.abort()
  → Parent Agent AbortSignal
  → delegate_tasks
  → TaskScheduler
  → SubagentRunner
  → Child Agent.abort()
  → Child Provider Stream
```

取消与超时都是协作式的，不保证强制终止不响应 Signal 的 Provider 或工具。

## 7. 已知限制

- 没有 Host 全局并发限制和累计 Token/费用预算。
- 子任务不单独持久化，不能独立恢复。
- 不支持任务级断点续跑和自动重试。
- 子 Agent 事件尚未汇总到父 Agent EventBus，Tracing 留待 Day 21。
- 尚无通用权限继承机制；Subagent 采用默认无工具的保守策略。
- 不支持动态补位调度；批次内的空闲执行槽不会被后续任务复用。
- 单任务 60 秒超时不等于整个 DAG 有固定总超时。
- Subagent 输出限制在生成完成后检查，不能提前限制模型生成成本。
- 依赖结果和子任务 Prompt 仍可能包含不可信内容，当前只做提示层防护。

## 8. 验证结果

执行命令：

```bash
npm run check
npm run check:test
npm test
npm run build
```

结果：

- TypeScript 类型检查通过。
- 自动化测试 114 项全部通过（Day 16 基线 99 项 + 本课新增 15 项）。
- 构建通过。

新增测试覆盖：

- DAG 非法输入、依赖顺序、并发上限、失败传播、取消传播。
- 依赖结果副本隔离。
- Subagent 上下文隔离、无工具、输出上限、预取消不调用模型。
- 权限拒绝不产生子任务模型调用。
- 非法 DAG 在模型调用前拒绝。
- 完整 Harness → delegate_tasks → Scheduler → Subagent 链路。
- 委托结果 Offload 后可通过 Artifact 工具读取。

本课未使用真实 LLM API 进行并发执行验收；模型行为由 Mock Provider 和集成测试覆盖。真实多 Agent 并发、取消速度和 Provider 限流仍需手动验证。
