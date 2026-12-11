# Day 18：React、TypeScript 与 Agent Web Console

## 1. 本课目标

在 Day 17 的 Harness、Scheduler 与 Subagent 基础上，实现一个独立的 Web 前端原型，验证 Agent 执行事件如何投影到聊天界面。

本课只实现：

- 消息列表与用户输入。
- Mock 流式文本。
- 工具卡片。
- 有序 `MessagePart`：文本与工具调用按真实事件顺序交错。
- Run 生命周期、错误反馈与 Mock 取消。
- Enter 发送、Shift+Enter 换行和中文 IME 保护。

本课不实现真实 Agent API、Session 恢复、权限审批、Context Usage、Turn 耗时、Markdown 渲染和 Subagent 进度。

## 2. 工程结构

```text
web/
├── src/
│   ├── app/
│   │   ├── globals.css
│   │   ├── layout.tsx
│   │   └── page.tsx
│   ├── components/
│   │   └── tool-card.tsx
│   └── lib/
│       ├── types.ts        # UIEvent、ChatState、MessagePart
│       ├── reducer.ts      # 纯函数状态投影
│       ├── run-session.ts  # Run 生命周期与流消费
│       └── mock-agent.ts   # 确定性 Mock 事件流
└── tests/
    ├── reducer.test.ts
    └── mock-agent.test.ts
```

`web/` 是独立 npm 项目，不进入根目录 TypeScript 编译范围。根目录 `npm test` 与 `npm run build` 不会覆盖 Web 项目。

## 3. 初始化与工程配置

使用 Next.js App Router：

```bash
npx create-next-app@latest web \
  --use-npm \
  --disable-git \
  --ts \
  --eslint \
  --no-tailwind \
  --no-react-compiler \
  --src-dir \
  --app \
  --import-alias "@/*" \
  --no-agents-md \
  --no-agent-feedback \
  --yes
```

实际版本：

| 依赖 | 版本 |
|---|---|
| Next.js | 16.5.1 |
| React | 19.3.1 |
| TypeScript | 5.x |
| ESLint | 10.x |
| 测试运行器 | `tsx --test` |

工程决策：

- `--disable-git` 避免 `web/.git` 成为嵌套仓库。
- 关闭 Tailwind，使用普通 CSS。
- 移除 `next/font/google`，避免构建时下载外部字体。
- 在根 `.gitignore` 补充 `out/`；`web/.gitignore` 也覆盖 `.next/`、`node_modules/` 和 `out/`。
- `next.config.ts` 设置 `turbopack.root`，避免 Next.js 因根目录和 `web/` 都有 `package-lock.json` 而错误推断 workspace root。
- Next.js 16 的 `next build` 不再自动运行 Linter，因此验收需要单独执行 `npm run lint`。

## 4. 三个核心契约

Day 18 的重点不是 React 语法，而是前端事件协议。

### 4.1 Lifecycle Contract

一次 Run 的生命周期：

```text
idle
  → run_start（客户端本地初始化）
  → running
  → completed | failed | aborted
```

关键点：`run_start` 由 `runSession()` 在调用 stream 之前本地 dispatch，而不是等待 Mock Stream 或真实 API 的第一个事件。

原因：真实网络请求可能在收到第一个 SSE 事件之前失败。若 Reducer 只有在 `run_start` 后才接受 `run_end`，此时错误会被忽略，界面没有任何反馈。

当前实现：

```ts
await runSession({
  runId,
  prompt,
  signal: controller.signal,
  stream: mockAgentStream,
  dispatch
});
```

`runSession()` 的职责：

1. 先 dispatch `run_start`。
2. 迭代 stream 并转发事件。
3. stream 抛出异常时 dispatch `run_end`，根据 AbortSignal 映射为 `failed` 或 `aborted`。
4. stream 正常结束但未收到 terminal 事件时，兜底为 `failed`。

`running` 表示客户端请求生命周期已经开始，不保证后端 Agent 已经开始推理。Day 19 可以进一步区分 `connecting`、`running` 和 `cancelling`。

### 4.2 Identity Contract

浏览器、Next.js API Adapter 和 Agent Runtime 不应强行共用一个 ID。

| 标识 | 生成方 | 职责 |
|---|---|---|
| client runId | 浏览器 | UI 请求关联与状态隔离 |
| backend runId | Agent Runtime | 后端执行追踪 |
| sessionId | Harness | 持久化会话标识 |

Day 18 的 `UIEvent.runId` 暂时视为客户端请求关联 ID。Day 19 由 API Adapter 维护：

```text
client requestId ↔ backend runId
```

不能把 `agent_end` 直接映射为成功的 `run_end`。最终状态必须等 `harness.run()` 真正结束，包括 Session 保存和后置 Hook。

### 4.3 Rendering Contract

Assistant 消息不是“文本 + 工具列表”两个独立区域，而是有序 Part 集合：

```ts
type MessagePart =
  | {
      type: "text";
      id: string;
      content: string;
    }
  | {
      type: "tool";
      id: string;
      toolCallId: string;
    };
```

工具详情只保存在 `ChatState.tools`，Part 仅保存引用：

```text
Assistant Message
  text  "I will inspect..."
  tool  call-read-agent
  text  "The abort path is clear..."
  tool  call-edit-events
  text  "Done."
```

这样多轮工具调用不会把全部工具卡片统一堆到回答上方，渲染顺序与真实事件顺序一致。

## 5. Reducer 规则

Reducer 是纯函数，不生成随机 ID，也不执行副作用。

| 事件 | 处理 |
|---|---|
| `run_start` | 创建 User 消息和空 Assistant 消息；设置 active run |
| `text_delta` | 追加到最后一个 Text Part；若最后不是文本则新建 Part |
| `tool_start` | 创建 `ToolExecution`，追加 Tool Part 引用 |
| `tool_end` | 更新对应 `ToolExecution` 的 success/error 状态 |
| `run_end` | 结束 Run；未完成工具标记为 cancelled 或 error |

隔离规则：

- 只接受 `state.status === "running"` 且 `state.runId === event.runId` 的事件。
- 重复 `tool_start` 不会产生重复工具或 Part。
- 迟到 `tool_end` 在 Run 结束后被忽略。
- 来自其他 Run 的事件被忽略。
- 同一 Run ID 的重复 `run_start` 被忽略。

确定性 ID：

- 消息：`user-<runId>`、`assistant-<runId>`。
- 文本 Part：`text-<runId>-<index>`。
- 工具 Part：`tool-part-<runId>-<toolCallId>`。
- 工具执行：`<runId>:<toolCallId>`。

## 6. Mock 事件流

`mockAgentStream(runId, signal)` 生成固定顺序：

```text
text_delta
tool_start read_file
tool_end
text_delta
tool_start edit_file
tool_end
text_delta
run_end completed
```

Mock 不产生 `run_start`，由页面本地初始化。每个步骤之间使用可取消的 `sleep`；Abort 后抛出 `AbortError`，页面将其映射为 `aborted`。

页面还保留：

- `useRef<AbortController>` 同步重入保护。
- 组件卸载时取消当前请求。
- Run ID 隔离。
- 留下未收到 `run_end` 的兜底错误，避免界面永久停在 `running`。

## 7. 输入交互

- Enter 发送。
- Shift+Enter 换行。
- `event.nativeEvent.isComposing` 为真时不提交，避免中文输入法确认候选词时误发送。
- 运行中显示 Stop，Send 禁用。
- Stop 只取消 Mock Stream，不执行任何真实后端操作。

## 8. 安全与可信边界

当前 Web 只是 Mock 控制台：

- 不调用真实 LLM API。
- 不执行文件、Shell 或 MCP 工具。
- 工具参数和结果由 Mock 生成。
- 不使用 `dangerouslySetInnerHTML`；文本通过 React 默认转义渲染。
- 尚未实现 Markdown 渲染，因此不存在 Markdown 注入面。
- Day 19 接入真实事件后，模型输出、工具参数和工具结果仍应视为不可信数据。

## 9. 测试

Web 测试使用 `tsx --test`，共 19 项：

- `run_start` 创建用户和空 Assistant 消息。
- 连续 `text_delta` 追加到同一个 Text Part。
- `tool_start` 创建运行中的工具和 Tool Part。
- 工具成功状态。
- 工具失败状态。
- 重复 `tool_start` 不产生重复卡片。
- `run_end` 完成 Run 并保留消息。
- 多次 Run 保留消息与工具历史。
- 启动前失败通过本地 `run_start` 正常显示。
- 迟到 `tool_end` 被忽略。
- Abort 后未完成工具标记为 `cancelled`。
- 文本与工具 Part 顺序正确。
- 其他 Run 的事件被忽略。
- Mock Stream 顺序正确且不产生 `run_start`。
- Mock Stream 在 Abort 后停止。
- `runSession` 在调用 stream 前 dispatch `run_start`。
- 首个流事件前失败映射为 `run_end failed`。
- stream 无 terminal 事件时兜底为 `failed`。
- Abort 映射为 `aborted`。

## 10. 验证结果

后端回归：

```bash
npm run check
npm run check:test
npm test
npm run build
```

- TypeScript 类型检查通过。
- 自动化测试 114 项全部通过。
- 构建通过。

Web：

```bash
cd web
npm run check
npm test
npm run lint
npm run build
```

- TypeScript 类型检查通过。
- 19 项 Web 测试全部通过。
- ESLint 通过。
- Next.js 生产构建通过，`/` 为静态预渲染页面。

## 11. 已知限制

- 没有真实 Agent API，没有 SSE/Streaming 适配层。
- 没有 Session 侧栏、会话恢复、Context Usage、Turn 耗时和权限审批。
- 没有 Markdown 渲染和代码高亮。
- 没有真实工具执行，也没有 Subagent 进度和 MCP 状态展示。
- `run_end` 只表示客户端请求生命周期结束；Day 19 需要结合 `harness.run()` 的最终结果。
- Web 项目的 `npm test`、`npm run build` 与根目录完全独立，需要分别执行。
- 前端测试覆盖 Reducer 与 Mock Stream，不包含浏览器 E2E；流式显示、快速重复提交、Stop 和中文输入法仍需手动验证。

## 12. Day 19 适配计划

| 后端事件/字段 | UI 映射 |
|---|---|
| `tool_end.content` | `UIEvent.result` |
| `tool_end.isError` | `UIEvent.isError` |
| `tool_start.arguments` | `UIEvent.arguments` |
| `agent_end` | 不能直接当作成功 |
| `agent_error` | `run_end failed` |
| `state_change` | Run 状态投影 |
| 后端 `runId` | 由 Adapter 关联到 client runId |
| Harness `sessionId` | 会话关联与恢复 |

Day 19 的主要工作应集中在数据来源和协议适配层，而不是重新设计整个 UI。
