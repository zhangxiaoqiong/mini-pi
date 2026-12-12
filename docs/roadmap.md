# Mini Pi Development Roadmap

## 目标

通过 21 节实战课程，从零实现一个基于 TypeScript 和 Node.js 的 AI Agent Harness 原型。

## Phase 0 — Engineering Setup

- [x] 创建 GitHub 仓库
- [x] 初始化本地 Git 仓库
- [x] 初始化 npm 项目
- [x] 安装 TypeScript 开发依赖
- [x] 创建项目目录
- [x] 完成首次 Git 提交和推送
- [ ] 验证 TypeScript 开发及编译运行链路
- [ ] 完成项目设计文档

## Phase 1 — Foundation

**Target: v0.1.0**

- [ ] Day 01：TypeScript 类型系统与统一消息协议
- [ ] Day 02：Node.js 异步编程与事件系统
- [ ] Day 03：文件系统、Stream、Shell 与子进程

Deliverable：消息协议、事件系统、基础工具执行能力。

## Phase 2 — Model Engineering

**Target: v0.2.0**

- [ ] Day 04：LLM API 与 Provider
- [ ] Day 05：Streaming、SSE 与异步迭代
- [ ] Day 06：Tool Calling、JSON Schema 与 Mini Chat

Deliverable：支持真实模型调用的 Mini Chat。

## Phase 3 — Agent Runtime

**Target: v0.3.0**

- [ ] Day 07：Agent Loop
- [ ] Day 08：Tool Registry 与 Read / Write / Edit / Bash
- [ ] Day 09：State、Events 与并发
- [ ] Day 10：Cancellation、Steering、异常处理与源码研究

Deliverable：可调用工具并循环执行任务的 Agent。

## Phase 4 — Context Engineering

**Target: v0.4.0**

- [ ] Day 11：Context Assembly 与 Token Budget
- [ ] Day 12：Session、Memory 与持久化
- [ ] Day 13：Compaction、上下文隔离与恢复

Deliverable：支持多轮会话和任务恢复的 Agent。

## Phase 5 — Harness Engineering

**Target: v0.5.0**

- [ ] Day 14：Harness 架构与源码研究
- [x] Day 15：Skills、Extensions、Hooks
- [x] Day 16：MCP、权限与 Sandbox
- [x] Day 17：任务调度、Subagent 与系统集成

Deliverable：可扩展、具备基本执行控制的 Mini Pi Harness。

## Phase 6 — Full-Stack Engineering

**Target: v1.0.0**

- [x] Day 18：React 与 TypeScript UI
- [ ] Day 19：Next.js、Agent API 与流式交互（核心实现和课程文档已完成，最终全量回归与提交验收中）
- [ ] Day 20：PostgreSQL、Redis、Docker 与部署
- [ ] Day 21：Tracing、Evals、验收与架构复盘

Deliverable：可运行的 AI Agent 全栈应用原型。

## Release Criteria

每个阶段发布前需要：

- 完成阶段核心功能。
- 通过类型检查。
- 通过适用的自动化测试。
- 验证关键执行流程。
- 更新架构及使用文档。
- 检查安全边界和已知限制。
- 完成 Git Commit 和阶段性 Tag。

## Notes

- 2026-12-10：Day 15 代码已实现，并通过 79 项自动化测试；课程笔记见 `docs/lessons/day15.md`。
- 2026-12-10：Day 16 代码已实现，并通过 99 项自动化测试；课程笔记见 `docs/lessons/day16.md`。
- 2026-12-11：Day 17 代码已实现，并通过 114 项自动化测试；课程笔记见 `docs/lessons/day17.md`。
- 2026-12-11：Day 18 Web Console 已实现；后端回归 114 项，Web 项目 19 项测试通过；课程笔记见 `docs/lessons/day18.md`。
- 2026-12-12：Day 19 核心实现及课程文档已补齐；实施记录为后端基线 114 项及新增 2 项单独通过、Web 32 项通过，最终全量回归与提交验收待完成；课程笔记见 `docs/lessons/day19.md`。
- 21 课为学习及原型开发路线，不是生产级交付承诺。

课程讲授进度与代码实现进度分别管理。只有实际完成并验证的功能才能标记为已完成。
