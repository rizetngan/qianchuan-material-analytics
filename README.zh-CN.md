# 千川素材数据分析工具

**自动采集电商素材数据、提取视频脚本，并生成可追溯的经营分析报表。**

QianChuan Material Analytics 是一套本地运行的 TypeScript 工作流，面向拥有合法访问权限的巨量千川账户。它将浏览器素材导出、脚本提取、商品识别、断点续跑和 Excel / HTML 报表串联起来。

[English](README.md) · [![License: MPL-2.0](https://img.shields.io/badge/License-MPL--2.0-blue.svg)](LICENSE) · [v1.1.0 正式发布](https://github.com/rizetngan/qianchuan-material-analytics/releases/tag/v1.1.0) · [安装说明](docs/installation.md) · [系统架构](docs/architecture.md) · [Playwright 工作流](docs/playwright-workflow.md)

![千川素材数据分析架构图](docs/analytics-architecture.svg)

> 本项目为独立社区项目，与巨量千川、巨量引擎或字节跳动不存在隶属、授权或官方合作关系。


## 交互演示

虚构素材数据，浏览器内真实筛选、加权 ROI 与 CSV 导出；不登录平台或实时采集。

[**在线体验**](https://rizetngan.github.io/qianchuan-material-analytics/) · [查看 Demo 源码](demo/index.html) · [Pages 部署状态](https://github.com/rizetngan/qianchuan-material-analytics/actions/workflows/demo-pages.yml)

本地体验：下载仓库后直接用现代浏览器打开 `demo/index.html`。在线版本由 GitHub Actions 自动部署至 GitHub Pages。


## 核心能力

- **素材数据采集**：通过持久化 Playwright 浏览器会话访问已授权的素材分析页面，导出原始素材记录。
- **脚本与内容公式提取**：按素材 ID 进入详情页，从页面 DOM 读取可用的视频脚本和内容公式。
- **商品识别**：使用本地可配置商品词库匹配脚本与素材信息；无法确定的结果明确标记为待复核。
- **断点续跑**：JSONL 保存素材级处理记录，SQLite 保存任务状态，支持缓存复用、失败重试和中断恢复。
- **分析报表**：输出增强工作簿、跨账户汇总、脚本表现表和 HTML 可视化报告。
- **可选本地 OCR**：仅在平台没有提供脚本且视频可以播放时，使用本地视频 OCR 作为补充。

## 工作流程

1. 在持久化浏览器配置中登录已授权账户。
2. 导出素材列表，并按素材 ID 建立处理队列。
3. 进入素材详情，提取可读取的脚本、内容公式和证据。
4. 使用本地商品词库进行识别，将不确定结果标记为待复核。
5. 将处理进度和任务状态保存在本地。
6. 生成 Excel 与 HTML 报表，供后续分析。

浏览器操作及数据来源映射见 [docs/playwright-workflow.md](docs/playwright-workflow.md)。

## 快速开始

### 环境要求

- 推荐 Windows 10/11。
- Node.js 20 或更高版本。
- Git。
- 通过 Playwright 安装 Chromium。
- 仅启用可选本地 OCR 时需要 Python 3.9+。

### 安装

```powershell
git clone https://github.com/rizetngan/qianchuan-material-analytics.git
cd qianchuan-material-analytics

npm ci
npx playwright install chromium

Copy-Item .env.example .env
Copy-Item config/accounts.example.json config/accounts.json
Copy-Item config/account-urls.example.json config/account-urls.json
Copy-Item config/products.example.json config/products.json

npm run check
npm run dev -- preflight
```

完整安装步骤见 [docs/installation.md](docs/installation.md)。

## 配置

在 `.env` 中配置入口地址和本地数据目录：

```dotenv
QIANCHUAN_BASE_URL=https://your-authorized-engine-entry
QIANCHUAN_HEADLESS=false
QIANCHUAN_DATA_DIR=./data
```

在 `config/account-urls.json` 中配置有权访问的账户。每个账户包含：

- `alias`：本地显示名称。
- `accountId`：目标账户 ID。
- `url`：素材分析页面直达地址，其中 `aavid` 参数必须与 `accountId` 一致。
- `collectFilters`：采集范围，可选择“推商品”“推直播”或两者。

在 `config/products.json` 中维护自己的商品名称、系列和别名。真实账户信息和私有商品词库只保存在本地。

## 登录与凭据

默认流程复用持久化 Playwright 浏览器配置。出现平台登录、验证码或二维码验证时，在可见浏览器中由用户自行完成。

如需使用 Windows 凭据管理器：

1. 打开 **凭据管理器 → Windows 凭据 → 添加普通凭据**。
2. 目标名称使用 `config/accounts.json` 中配置的精确 Key，例如 `qianchuan/example/username`。
3. 用户名和密码分别保存为独立凭据。
4. 除非已经审阅并明确同意平台协议流程，否则保持 `acceptTerms: false`。

密码在运行时读取，不写入项目配置文件。

## 运行

检查环境与配置：

```powershell
npm run dev -- preflight
```

检查页面并确认浏览器选择器：

```powershell
npm run discover -- --url $env:QIANCHUAN_BASE_URL --account discovery
```

对已经确认的日期范围执行分析：

```powershell
npm run run-analysis -- --start YYYY-MM-DD --end YYYY-MM-DD
```

## 使用 Agent 初始化

克隆仓库后，用具备本地终端和文件操作能力的 Agent 打开项目目录，并交给它以下任务：

```text
请在当前本地仓库初始化千川素材数据分析工具。

1. 先阅读 README.md、docs/installation.md、docs/architecture.md 和 docs/playwright-workflow.md。
2. 检查 Node.js 20+、Git 和当前仓库状态，保留已有配置与数据。
3. 使用 npm ci 安装依赖，安装 Playwright Chromium，执行 npm run check 和 npm run dev -- preflight。
4. 仅在文件不存在时创建 .env 和本地配置；从示例文件复制，绝不覆盖已有账户、URL 或商品配置。
5. 向我索取有权访问的账户入口地址和账户标识。不得猜测账户 ID，不得绕过登录、验证码或二维码验证，也不得自动接受平台协议。
6. 使用持久化浏览器配置，并让我在可见浏览器中自行完成登录。不要将密码写入 .env 或 JSON 配置。
7. 只有在我确认目标账户和页面后才执行 discovery；未经明确指令，不要启动全量采集或 OCR 任务。
8. 确保 .env、真实账户配置、data/、截图和 OCR 证据不会进入 Git。最后汇报环境检查结果和仍缺少的信息。
```

## 输出目录

运行数据默认保存在本地 `data/`：

| 路径 | 内容 |
|---|---|
| `data/raw/` | 平台原始导出数据 |
| `data/enhanced/` | 补充脚本与识别字段后的工作簿 |
| `data/state/` | SQLite 任务状态与 JSONL 检查点 |
| `data/evidence/` | 供复核的截图和 OCR 证据 |
| `data/outputs/summary/` | 跨账户 Excel 汇总与 HTML 报告 |

这些目录默认已从 Git 版本管理中排除。

## 可选本地视频 OCR

OCR 是可选补充能力，正常流程优先读取平台 DOM 中已有的脚本数据。

Windows CPU OCR 环境可执行：

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\setup-ocr.ps1
```

首次 OCR 运行可能下载模型权重。如需 GPU OCR，请按本机系统和驱动情况，遵循 PaddleOCR 与 PaddlePaddle 官方兼容安装说明。

## 开发与测试

```powershell
npm run build
npm test
npm run check
npm run workflow:generate
```

## 范围与限制

- 当前浏览器适配器面向巨量千川素材分析流程，不是通用多平台采集器。
- 平台页面改版可能要求更新选择器；重大页面变化后应重新执行 discovery 和测试。
- 验证码、二维码和账户安全验证由用户控制。
- OCR 是可选本地兜底，不替代平台已提供的脚本数据。
- 商品识别词库由使用者自行配置，仓库不包含任何商家的私有商品目录。

## 开源协议

本项目原创软件源代码采用 [MPL-2.0](LICENSE)，原创文档文字与示意图采用 [CC BY 4.0](CONTENT-LICENSE)。平台界面截图、标识及第三方材料不在内容授权范围内。运行时依赖许可证见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。v1.0.0 Release 及此前 Tag 仍按原 MIT 条款授权。

## ?????

CLI ?????????????????? stderr?????? JSON??????`npm run update:check`?????????????????? `npm run update -- vX.Y.Z`??????????????????????? `npm ci` ? `npm run build`??????????????????????????????????????????????????SQLite ??????
