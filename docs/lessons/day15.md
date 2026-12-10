# Day 15：Skills、Extensions 与 Hooks

## 1. 本课目标

在 Day 14 的 Harness 基础上，为 Mini Pi 增加可扩展能力：

- Skill：项目级专业知识与操作流程，按需加载。
- Extension：注册自定义工具与生命周期 Hook 的模块。
- Hook：在 Run 和 Tool 执行前后进行控制或观察。

核心原则：通过扩展现有 Tool 协议与 Harness 生命周期增加能力，不修改 Agent Loop 的核心逻辑。

## 2. 实现结构

```text
.agents/skills/<name>/SKILL.md   # 项目 Skill

src/
├── skills/
│   ├── loader.ts                # 发现、解析、校验 SKILL.md
│   ├── limits.ts                # Skill 资源预算
│   └── format.ts                # 工具结果序列化
├── extensions/
│   ├── types.ts                 # Extension / Hook 数据契约
│   ├── manager.ts               # Hook 调度与 Tool 装饰
│   ├── execution.ts             # Hook 超时与取消
│   └── audit.ts                 # 示例观察型 Extension
├── tools/skill.ts               # load_skill 工具
├── harness/
│   ├── agent-factory.ts         # Skill / Extension 装配
│   └── harness.ts               # Run 生命周期与取消
└── index.ts                     # CLI 接入
```

## 3. 关键设计决策

### 3.1 Skill 元数据放在工具描述中

`load_skill` 的工具描述只包含 Skill 的 name 和 description；完整指令通过工具调用的结果返回。

这样做的原因：

- 复用 Day 11 的工具定义 Token 统计。
- 不修改 System Prompt 快照机制。
- 恢复旧 Session 时可以重新发现当前 Skill。

代价：Skill Catalog 不属于 Session Prompt 快照，恢复会话后可见的 Skill 可能与旧会话不同。

### 3.2 Progressive Disclosure

- 启动时扫描 `.agents/skills/`，只加载元数据。
- 模型判断需要某项 Skill 时调用 `load_skill`，再获取完整 `SKILL.md`。
- 本课只实现 Level 1（metadata）和 Level 2（SKILL.md），不提供 Level 3 资源读取或脚本执行。

### 3.3 Hook 策略

| Hook | 时机 | 失败策略 |
|---|---|---|
| `beforeRun` | Agent 执行前 | fail-closed，阻止 Run |
| `afterRun` | Run 与持久化结束后 | 异常隔离，不影响结果 |
| `beforeToolCall` | Schema 校验通过、工具执行前 | fail-closed，阻止工具 |
| `afterToolCall` | 工具实际执行结束后 | 异常隔离，不影响结果 |

参数会以 `structuredClone` 副本传给 Hook，Hook 不能修改实际工具参数，从而避免绕过 JSON Schema 校验。

Hook 使用 Harness 级 `AbortController` 与协作式超时。超时会通过 `Promise.race` 释放 Harness，但不会强制终止仍在运行的 Hook；控制型 Hook 应当幂等并响应 `signal`。

### 3.4 Session Prepare / Commit

`newSession()` 改为：

1. `SessionStore.prepare()` 生成会话 ID 和 Header。
2. `AgentFactory.create()` 加载 Skill、校验工具 Schema、创建 Agent。
3. `SessionStore.commitNew()` 写入 JSONL。
4. 绑定 Agent。

这样 Skill 或工具初始化失败时不会留下孤儿 Session 文件。

## 4. 本课修复的集成问题

| 问题 | 处理 |
|---|---|
| `load_skill` 结果超过 8 KiB 会被 Offload 截断 | 序列化结果上限 6 KiB，低于 `ToolResultOffloader` 阈值 |
| Skill Catalog 无上限 | 限制 20 个 Skill、单个描述 256 字符、Catalog 4 KiB |
| Hook 不可取消、无超时 | Harness 级 AbortController + 协作式超时 |
| 初始化失败留下孤儿 Session | Prepare → Commit |
| Skill BOM / 控制字符 | 去除 BOM；拒绝异常控制字符 |
| Skill 路径越界 | 真实路径必须位于项目根目录内 |
| Prompt Injection 基础防护 | Skill 结果附带“仅为指导、不授予权限”声明 |

## 5. 已知限制

- Skill 只支持自包含的 `SKILL.md`，不能访问 references、assets 或执行 scripts。
- Hook 只能拒绝或观察，不能改写工具参数或工具结果；完整 Middleware 留待后续设计。
- Extension 是可信本地 TypeScript 代码，运行在 Node.js 主进程内，没有插件沙箱。
- Hook 已做协作式超时，但同步死循环仍可能阻塞 Event Loop。
- 超时通过 `Promise.race` 释放控制流，但不会终止仍在运行的 Hook；Hook 必须幂等并响应 `signal`。
- Session 与 workspace/artifact 目录不在同一事务中；`commitNew()` 失败时仍可能留下空目录。
- 工具审计以 Agent 事件为主；Hook 层不覆盖 Schema 校验失败和前置 Hook 拒绝的完整审计。
- Skill 路径检查仍存在检查与读取之间的 TOCTOU 竞态。

## 6. 验证结果

执行命令：

```bash
npm run check
npm run check:test
npm test
npm run build
```

结果：

- TypeScript 类型检查通过。
- 自动化测试 79 项全部通过（Day 14 基线 57 项 + 本课新增 22 项）。
- 构建通过。

本课未使用真实模型 API 进行端到端验收；Agent 行为由 Mock Provider 和集成测试覆盖。
