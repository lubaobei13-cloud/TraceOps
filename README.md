# TraceOps 中文故障排查助手

[![TraceOps checks](https://github.com/lubaobei13-cloud/TraceOps/actions/workflows/check.yml/badge.svg)](https://github.com/lubaobei13-cloud/TraceOps/actions/workflows/check.yml)

支付接口突然返回 504。是网关异常、连接池耗尽，还是刚启动的批处理拖慢了数据库？TraceOps 把**现场观察、手册建议和历史案例**分开展示。值班人员可以点击引用核查依据，决定是否创建工单。

个人作品，面向本地演示和小型知识库。内置数据均为模拟案例。默认在本机提取原文，可用本地 Qwen 或兼容 Chat Completions 的服务生成回答。

![排查工作台，含三种演示现场、指标和日志](docs/workspace.png)

## 三分钟体验

需安装 [uv](https://docs.astral.sh/uv/)、Node.js 22.12+ 或 24、Git。首次安装需要联网。Windows x64 可在 PowerShell 中运行以下命令。

```powershell
git clone https://github.com/lubaobei13-cloud/TraceOps.git
cd TraceOps
.\start.ps1
```

打开 [工作台](http://127.0.0.1:8078) 或 [交互式 API 文档](http://127.0.0.1:8078/docs)。启动脚本自动创建虚拟环境、校验 BGE 文件并构建前端。修改依赖或前端后使用 `.\start.ps1 -Rebuild`。端口冲突可加 `-Port 8090`。

1. 选「支付接口超时」并开始排查。观察 24 个采样点、98/100 的连接池占用及三次 `POOL_TIMEOUT`。展开执行轨迹，核对手册和历史案例。
2. 在「历史记录」打开待确认报告。确认建单后前往「工单中心」标记解决，也可以选择取消。工单只写本地数据库。
3. 在「知识库」上传 UTF-8 Markdown、TXT 或文本 PDF，分别用 BM25、向量、混合检索比较同一问题。点击文档旁的「提问」限定检索范围。
4. 在全新知识问答中问「明天北京天气如何」，检查证据不足时的拒答。也可以试着追问一个与上一题有关的问题。

![引用、观察、人工审批及执行轨迹](docs/report.png)

### 启用本地大模型

先结束前一个工作台进程，执行 `.\start.ps1 -LocalLLM`。脚本会校验并启动 Windows x64 CPU 版 llama.cpp 和 Qwen2.5-1.5B-Instruct Q4_K_M，首次额外下载约 1.15 GB。本地模型监听 127.0.0.1:18081。默认模式只下载约 24 MB 的中文编码器，已缓存后可离线运行。Hugging Face 访问不畅时，可在同一终端设置 `$env:HF_ENDPOINT="https://hf-mirror.com"` 后重试，下载仍验证固定 SHA-256。

已有模型服务时，复制 `.env.example` 为 `.env`，设置 `LLM_BASE_URL`（到 /v1 为止）、`LLM_MODEL` 和可选的 `LLM_API_KEY`，然后启动默认脚本。**仅连接可信服务**，开启生成时会发送问题、上轮问题、提取的观察和引用片段。原始日志不直接传给生成器，错误码可能出现在观察中。请先脱敏。

### Linux、macOS 与开发环境

```bash
uv sync --frozen --python 3.13
uv run --frozen python scripts/fetch_encoder.py
npm --prefix web ci
npm --prefix web run build
uv run --frozen uvicorn traceops.api:app --host 127.0.0.1 --port 8078
```

开发前端时另开终端执行 `npm --prefix web run dev`，Vite 代理 API 到端口 8078。项目锁文件使用清华 PyPI 镜像，海外环境可按 CI 的方式将锁文件导出为带哈希的依赖清单，再用 `uv pip sync --no-config --require-hashes requirements.txt` 安装。

### Docker Compose

```bash
docker compose up --build -d
docker compose ps
docker compose down
```

Web 与 API 共用 8078，工作数据保留在命名卷中。可设置 `IMAGE_REGISTRY=mirror.gcr.io` 切换基础镜像源。构建优先校验本地已缓存的 BGE 文件。容器模式如要连接宿主机模型，请配置容器能访问到的地址，容器内的 localhost 指向容器自身。

## 如何工作

```mermaid
flowchart LR
  A[文档解析与分块] --> B[(SQLite FTS5 与向量)]
  C[问题或现场] --> D{LangGraph 路由}
  D -->|现场| E[指标统计与错误码提取]
  D -->|问答| F[BM25 与 BGE 检索]
  E --> F
  B --> F
  F --> G{存在日志错误码}
  G -->|有| H[补充错误码复查并去重]
  G -->|无| I[检验相关性]
  H --> I
  I -->|不足| J[拒答]
  I -->|有依据| K[引用原文或生成回答]
  K -->|问答| L[保存报告]
  K -->|现场| M[暂停并保存检查点]
  M -->|确认| N[幂等建单]
  M -->|取消| L
  N --> L
```

- **检索**　按标题、页码分块，正文每片最多 360 字符，长段重叠 48 字符。中文双字切分配合英文和数字词项，FTS5 的 BM25 对标题加权。ONNX Runtime 计算归一化 BGE 向量，NumPy 做精确余弦检索。各取前 30，通过 `Σ 1/(20 + rank)` 融合名次。同一文件内容按 SHA-256 去重。
- **智能体**　LangGraph 通过受限工具和条件边显式路由。样例使用模拟时间序列，自定义现场解析用户粘贴的日志。检索后优先保留精确错误码，最多三段进入回答。未命中时拒答，模型超时、截断、缺少引用或序号越界时回退至原文。编号检查不能证明每句话都正确。
- **持久化**　SQLite 检查点跨重启保留审批状态。单进程审批锁和工单表的唯一约束处理重复提交。前端用 React、TypeScript 和 SVG 展示指标，可导出 Markdown。FastAPI 自动生成 OpenAPI 文档。

## 离线评测

8 份自编手册，24 个片段，36 道单一目标片段问题和 8 道域外问题。每种模式使用同一索引和同一问题集，统计原始排名。Hit@K 是目标片段进入前 K 的题数占比，MRR@3 取前三名内的倒数名次均值，未命中按 0 计。

| 检索方法 | Hit@1 | Hit@3 | MRR@3 |
| --- | ---: | ---: | ---: |
| BM25 | 29/36 | **35/36** | 0.8843 |
| BGE 向量 | 24/36 | 30/36 | 0.7407 |
| RRF 混合 | **30/36** | 34/36 | **0.8889** |

混合检索的 Hit@3 为 94.4%，比 BM25 少命中一题。8 道域外问题的混合检索前三项均未通过证据门槛。这些结果仅反映小型自建数据集上的检索和过滤表现，不能代表真实告警处置效果或大模型回答准确率。可查看[题集](evaluation/questions.tsv)、[逐项偏差](evaluation/results.json)和[复现说明](docs/engineering.md)。

```bash
uv run --frozen pytest -q
uv run --frozen python -m evaluation.run
```

## 使用边界

适合单机、单用户、单进程。服务没有账号隔离和生产监控连接器，请保持回环地址监听。文档上限 5 MB、100 页、350 片，扫描件需 OCR。工作区与检查点以明文存于 `data/`。删除自有文档会清理当前知识索引，已生成的报告和检查点仍保留当时快照。请勿导入敏感内容。工单系统不接触真实集群，也不执行命令。

## 设计资料

[中文 BGE 模型卡](https://huggingface.co/BAAI/bge-small-zh-v1.5)及 [ONNX 量化文件](https://huggingface.co/Xenova/bge-small-zh-v1.5)用于本地编码。[Elastic RRF 文档](https://www.elastic.co/docs/reference/elasticsearch/rest-apis/reciprocal-rank-fusion)介绍按排名融合的思路。[LangGraph 中断机制](https://docs.langchain.com/oss/python/langgraph/interrupts)和[持久化](https://docs.langchain.com/oss/python/langgraph/persistence)用于审批恢复。可选生成器依赖 [Qwen2.5 GGUF](https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF) 和 [llama.cpp](https://github.com/ggml-org/llama.cpp)。模型与运行时按各自许可使用，仓库不包含权重或可执行程序。
