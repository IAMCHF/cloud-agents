# Cloud Agents

> 多租户、按会话隔离的云端 Coding Agent 执行服务：把固定版本的 Codex app-server 装进临时沙箱，用原生 JSON-RPC 提供任务执行、审批、终端、文件与预览能力。

[![CI](https://github.com/IAMCHF/cloud-agents/actions/workflows/ci.yml/badge.svg?branch=dev)](https://github.com/IAMCHF/cloud-agents/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
![Node](https://img.shields.io/badge/node-%3E%3D22-brightgreen)
![Python](https://img.shields.io/badge/python-%3E%3D3.12-blue)

## 为什么做这个

- **云端执行、客户端零改造**：对客户端来说只是换一个 Codex 连接端点，任务协议一个字不变（原生 JSON-RPC over WSS）。
- **会话即隔离单位**：每个会话独立工作区卷与 `CODEX_HOME` 状态卷；空闲自动销毁容器，回来时新沙箱挂原卷 + `thread/resume` 冷恢复。
- **不换引擎、不自研 agent loop**：引擎是原版 codex app-server（版本 pin），控制面只做薄代理，不 fork、不发明新任务协议。
- **密钥不进沙箱**：模型密钥只在控制面，沙箱只持有受限会话 token；网关统一鉴权、计量与预算。

## 架构

```mermaid
flowchart LR
    subgraph Clients[客户端]
        Web["Web 工作台<br/>React 19 + Zustand"]
        CodexClient["Codex 客户端<br/>原生 JSON-RPC"]
    end
    subgraph ControlPlane[控制面 FastAPI]
        Auth["认证 / 租户 / 准入"]
        Bridge["WSS 桥接端点"]
        Ledger["会话台账 + 审计<br/>PostgreSQL"]
        Gateway["LLM 网关<br/>多供应商路由"]
        Aux["管理面 API<br/>终端 / 文件 / 预览 / 附件"]
    end
    subgraph Sandbox[临时沙箱 OpenSandbox]
        Runner["stdio↔WSS 桥接进程"]
        Codex["codex app-server<br/>版本固定"]
    end
    Web -->|"WSS JSON-RPC"| Bridge
    CodexClient -->|"WSS JSON-RPC"| Bridge
    Web -->|"REST / WS"| Aux
    Bridge <--> Runner
    Runner <--> Codex
    Codex -->|"Responses API"| Gateway
    Gateway -->|"HTTPS"| Model[模型供应商]
```

| 组件 | 职责 |
|---|---|
| 控制面（FastAPI） | 鉴权、租户配额与准入、会话生命周期、WSS 桥接端点、LLM 网关、审计、管理面 API |
| 沙箱（OpenSandbox） | 每会话临时容器；桥接进程把 stdio 上的 codex 帧转成 WSS；cgroup 限额 + egress 默认拒绝 |
| 桥接 | 帧透传、背压、断线缓冲、未决审批缓存与重放 |
| Web 工作台 | 对话流、审批、计划/diff、终端、文件树、应用预览、设置（模型供应商） |
| 台账（PostgreSQL） | 会话、租户、用量、审计；HA 下多副本靠台账与入口粘性路由 |

## 功能

**会话与执行**
- 原生 Codex JSON-RPC（`initialize` / `thread/*` / `turn/*`），WSS 桥接，stdio 透传
- 会话创建 / 销毁 / 休眠 / 恢复；空闲自动休眠（无客户端且无进行中 turn）、审批超时自动拒绝
- 冷恢复：状态卷持久化 + `thread/resume`，token 恢复时轮换
- 卷归档与恢复（默认 dry-run，不自动删源卷）
- 多客户端同时在线：帧广播、审批补发、首个响应生效、连接与响应审计带 actor

**工作台**
- 对话流（Markdown/GFM/代码高亮）、审批卡片、计划与行级 diff
- 审批策略切换（`on-request` / `never`）、模型选择与自定义模型 ID
- 附件上传（图片走 `localImage`，其他文件走 `mention`）
- 终端（execd PTY）、文件树与文本预览、应用预览（子域反代 + 短期票据）
- 设置页：多 LLM 供应商维护（密钥只写不读，仅回显 `has_api_key`）

**平台**
- 双鉴权模式：开发用固定 token，生产用 OIDC（issuer/JWKS/签名/aud/过期）
- 准入三层校验：全局 / 租户 / 同属主（Postgres advisory lock；SQLite 退化为进程内锁）
- LLM 网关计量与月度预算（429 兜底），多供应商按 `model` 精确匹配、未命中回落全局上游
- 可观测：Prometheus 指标（活跃会话、准入拒绝、创建耗时、SSE 转发、用量）
- 运行时双后端：Docker（host 卷）与 Kubernetes（PVC），生命周期 API 保持可替换边界

## 快速开始

前置：Node ≥ 22、pnpm 10.33、Python ≥ 3.12、[uv](https://docs.astral.sh/uv/)；真实链路另需 Docker。

```bash
pnpm install
uv sync --all-groups --directory control-plane
```

**方式一：无 Docker、无密钥（mock 金路径）** —— Web ↔ 控制面 ↔ fake codex，跑通"派任务 → 流式回显 → 审批 → 完成"：

```bash
pnpm -C web run e2e
```

**方式二：本机真链路**（Docker + OpenSandbox + 真实 codex + Responses 兼容模型）：
按 [本地测试指南](docs/tests/本地测试指南.md) 操作（含 egress、cgroup、模型与清理步骤）。

**方式三：部署**：
- 单机 compose：[deploy/README.md](deploy/README.md)
- Kubernetes：[deploy/k8s/README.md](deploy/k8s/README.md)

**开发命令**（仓库根聚合入口）：

```bash
pnpm run check        # ruff/format/mypy/pytest + biome/tsc/vitest + jscpd + codex schema 漂移
pnpm -C web run test:cov   # Web 覆盖率（CI 执行；本地 check 只跑 test）
pnpm -C web run e2e   # Playwright mock 金路径
pnpm codex:schema     # 重新生成 codex 协议绑定（pin 版本）
pnpm run hooks:install  # 启用 pre-commit（.githooks/pre-commit → pnpm run check）
```

## 仓库结构

```text
control-plane/        Python + FastAPI：认证/租户/调度/LLM 网关/WSS 桥接/台账
  app/bridge/         stdio↔WSS 桥接（沙箱侧进程 + 控制面端点）
  app/sandbox/        OpenSandbox 生命周期客户端（docker / kubernetes 双后端）
  app/llm_gateway/    最小 SSE 转发、计量与多供应商路由
  app/ledger/         会话台账 + 审计批量写（SQLAlchemy 2.0 + Alembic）
  app/api/            管理面 REST（会话、上传、供应商、终端/文件/预览代理）
web/                  React 19 + TypeScript + Vite + Zustand 工作台
  src/rpc/            WSS JSON-RPC 客户端
  src/state/          Zustand store（线程/轮次/对话项/审批归约）
  src/features/       对话流、审批、diff、终端、文件树、预览、设置
  src/codex/          协议绑定（codex schema → TS，CI 校验漂移）
sandbox/              沙箱镜像、OpenSandbox 配置、egress 策略模板
deploy/               单机 compose 与 K8s 清单（部署由使用方执行）
bench/                负载与容量基准脚本
docs/                 方案与实施计划；docs/tests/ 测试指南与验收记录
```

## 质量与测试

- CI（GitHub Actions，[ci.yml](.github/workflows/ci.yml)）四个 job：`control-plane`（ruff/format/mypy/pytest）、`web`（biome/tsc/vitest --coverage/build）、`protocol-and-dup`（codex schema 漂移 + jscpd 克隆检测）、`e2e`（Playwright mock 金路径，无需 Docker 与凭据）。
- 覆盖率门槛：控制面 80%（当前约 83%）；Web lines/functions/statements 80、branches 70（当前约 75%，目标统一到 80）。
- 桥接集成测试走真实链路 + fake codex（不 mock 掉被测代码）；生命周期冒烟在无 Docker 环境自动跳过。
- 协议契约产物（codex schema 与生成的 TS 绑定）入库，CI 校验与 pin 版本一致。

## 安全基线

- 每沙箱 **egress 默认拒绝**，白名单仅控制面、LLM 网关、内部 git 与包镜像；执行机须配 `[egress] mode="dns+nft"`（`dns` 模式只拦 DNS，直连 IP 可绕过）
- 沙箱 cgroup 限额（默认 2 CPU / 2GiB / pids 4096）、非 root、drop capabilities、no-new-privileges；控制面非 root + 只读 rootfs + seccomp
- 容器即唯一隔离边界：容器内 codex 以 `danger-full-access` 运行（无 user namespace，bwrap 不可用），因此每沙箱一容器 + 默认拒绝出口
- 供应商密钥 AES-256-GCM 加密落库，主密钥只从环境变量读取；浏览器只看到 `has_api_key`
- 审计批量异步写 PostgreSQL，密钥与真实地址一律走环境变量，不入库

## 文档

- [服务方案](docs/云端Agent服务方案.md)：目标、硬约束、架构、安全基线
- [实施计划](docs/实施计划.md)：阶段划分、任务拆解、遗留项与决策留痕
- [本地测试指南](docs/tests/本地测试指南.md)：本机 Docker 全链路验证步骤
- [测试与验收记录](docs/tests/README.md)：各阶段可复核的验证记录
- [部署说明](deploy/README.md) / [K8s 部署](deploy/k8s/README.md)

## 状态与路线

- 已完成：P1 单机 PoC 金路径、P1.5 K8s 运行时与存储抽象、P2 身份/租户/配额/HA、P3 密度与工作台（冷恢复、空闲销毁、归档、diff、终端、文件树、预览）、P4 安全加固、P5 工作台体验与多供应商
- 下一步：覆盖率补齐到 80% 分支、客户端 drop-in shim（零改动接入）、文档与部署脚本持续打磨、更多真实负载基准

## English Overview

Cloud Agents is a multi-tenant, session-isolated execution backend for coding agents. It runs the stock Codex app-server (pinned version) inside disposable OpenSandbox containers and exposes the native Codex JSON-RPC protocol over WebSocket, so existing clients keep their protocol unchanged.

Highlights:

- **Session-scoped isolation** — dedicated workspace and `CODEX_HOME` volumes per session; idle containers are destroyed and sessions are cold-resumed with `thread/resume`.
- **Native protocol, thin control plane** — no forked agent loop, no custom task protocol; a stdio↔WSS bridge relays frames, buffers backpressure and replays pending approvals.
- **Secrets stay in the control plane** — sandboxes only receive scoped session tokens; the LLM gateway authenticates, meters usage and routes across providers.
- **Web workbench** — streaming chat, approvals, plan/diff, terminal, file tree, app previews and admin-managed LLM providers.
- **Security baseline** — default-deny egress per sandbox, cgroup limits, non-root read-only control plane, encrypted provider keys.

Quick start (no Docker, no credentials):

```bash
pnpm install
uv sync --all-groups --directory control-plane
pnpm -C web run e2e   # mock golden path: Web ↔ control plane ↔ fake codex
```

## License

[MIT](LICENSE)
