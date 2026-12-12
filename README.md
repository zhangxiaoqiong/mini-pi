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

Day 19 通过 Next.js 和 SSE 调用真实模型，可能产生费用。仅限本机单用户，所有标签页共享一个会话。先在根目录安装后端依赖，再安装 Web 依赖。

```bash
npm ci
cd web
npm ci
MINI_PI_PROJECT_ROOT="$(cd .. && pwd)" node --env-file=../.env "$(command -v npm)" run dev
```

上例使用 Node.js 24 和根目录已有的模型配置。也可将四项服务端变量放入 `web/.env.local` 后执行 `npm run dev`，见 [Web 配置](web/README.md)。访问 http://127.0.0.1:3000 。修改后端后重新启动开发服务。

从仓库根目录验证 Web 项目：

```bash
cd web
npm run check
npm test
npm run lint
npm run build
```

两个 npm 项目的测试分别统计。Web 使用独立的 `.mini-pi/web/`，默认拒绝 write、edit、bash，未启用 MCP。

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
├── web-api.ts  # Web 服务端公开集成入口
└── index.ts    # CLI 程序入口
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

[Day 19](docs/lessons/day19.md) 已接入真实 Agent、工具调用、取消和故障后新建会话。历史会话选择、多用户鉴权和部署仍待实现。

## Design Philosophy

Simple Core, Explicit Contracts, Composable Tools, Controlled Execution.