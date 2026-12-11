# Mini Pi Web Console

Day 18 的独立 Next.js 前端原型，用于验证 Agent 事件如何投影到聊天界面。

## 当前能力

- Mock 流式文本与工具调用。
- 有序 `MessagePart`：文本和工具卡片按事件顺序交错渲染。
- Run 生命周期：本地初始化、完成、失败、取消。
- 工具成功、失败、取消状态。
- Enter 发送、Shift+Enter 换行、中文输入法组合态保护。

## Commands

```bash
npm install
npm run dev
npm run check
npm test
npm run lint
npm run build
```

`web/` 是独立 npm 项目，根目录的 `npm test` 与 `npm run build` 不会包含本目录。

## 边界

- 当前没有真实 Agent API；`src/lib/mock-agent.ts` 只生成 Mock 事件。
- 工具卡片展示的是 Mock 数据，不会执行文件或 Shell 操作。
- `UIEvent.runId` 在 Day 18 是客户端请求关联 ID；Day 19 由 API Adapter 映射到后端 Run ID。
- 尚未实现 Session 侧栏、真实 Context Usage、审批界面和 Markdown 渲染。
