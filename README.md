# Mini Pi

A lightweight, modular and extensible AI Agent harness built from scratch with TypeScript and Node.js.

## 项目介绍

Mini Pi 是一个参考 Pi 设计思想、从零自主实现的 AI Agent 工程项目，旨在深入理解 Agent Runtime、Context Engineering、Tool Engineering、Harness Engineering 与 AI 全栈产品开发。

项目采用渐进式开发方式，不依赖现成的 Agent 编排框架实现核心运行时。

## 核心能力规划

- 多模型 Provider 统一接口
- LLM Streaming 与 Tool Calling
- Agent Loop 与状态管理
- 文件操作与外部程序执行
- Session、Memory 与上下文压缩
- Skills、Extensions 与 MCP
- 权限管理与执行环境隔离
- CLI、Web UI 与 API
- Tracing、Testing 与 Evals

## 技术栈

| 分类 | 技术 |
|---|---|
| Language | TypeScript |
| Runtime | Node.js |
| Package Manager | npm |
| Module System | ES Modules |
| Version Control | Git / GitHub |
| Frontend | React 19 / Next.js 16 |
| Storage（规划） | JSONL / SQLite / PostgreSQL |
| Deployment（规划） | Docker |

## Quick Start

```bash
npm ci
npm run check
npm run dev
```

## Build

```bash
npm run build
npm start
```

## Web Console

Day 18 的 Web UI 是独立的 Next.js 项目：

```bash
cd web
npm install
npm run dev
```

验证命令：

```bash
cd web
npm run check
npm test
npm run lint
npm run build
```

Web 项目使用 Mock 事件流，当前不会调用真实 Agent API，也不会执行工具。根目录与 `web/` 是两个独立的 npm 项目，测试数量分别统计。

## 项目结构

```text
.agents/
└── skills/   # 项目级 Skill（SKILL.md）
src/
├── ai/         # 模型接口与适配
├── agent/      # Agent Runtime
├── tools/      # 工具系统
├── context/    # 上下文工程
├── skills/     # Skill 发现与渐进式披露
├── extensions/ # Extension 与生命周期 Hook
├── mcp/        # MCP Client、Server 与 Tool Adapter
├── security/   # Permission Engine 与审批接口
├── scheduler/  # DAG 任务调度与并发控制
├── subagent/   # 独立子任务执行器
├── harness/    # Agent 运行环境
└── index.ts    # 程序入口
web/            # Next.js Web Console（独立 npm 项目）
tests/          # 自动化测试
docs/           # 技术文档
```

## Development

- [Architecture](docs/architecture.md)
- [Roadmap](docs/roadmap.md)
- [Learning Notes](docs/lessons/)
- [Web Console](web/README.md)
- [Agent Development Guidelines](AGENTS.md)

## Project Status

Early development.

Day 18 已完成 React / Next.js Web Console 原型，当前使用 Mock 事件流；真实 Agent API、会话恢复和审批界面将在后续课程实现。上述能力为规划，并非已经全部实现。

## Design Philosophy

Simple Core, Explicit Contracts, Composable Tools, Controlled Execution.