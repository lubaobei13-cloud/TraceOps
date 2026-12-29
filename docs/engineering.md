# 工程说明与复现实验

## 从代码跟一次请求

1. [React 工作台](../web/src/main.tsx)将问题、样例编号或脱敏日志提交给 [FastAPI](../traceops/api.py) 的 `POST /api/runs`。后端分配唯一的 run ID，并把它作为 LangGraph 的 thread_id。
2. [状态图](../traceops/agent.py)区分问答和现场排查。后者计算阈值越线次数、告警行数、连接池用量和分区情况。错误码按频次取前四个，触发第二轮检索，将首轮独有的候选追加去重。
3. [检索层](../traceops/library.py)用同一 SQLite 读事务获取词项排名和向量快照。向量存为 float32 BLOB。以完整错误码命中，或词项重合加相似度下限，或较高的单独相似度为准过滤。0.43 和 0.69 是当前模型上的启发式门槛，迁移语料后需重新验证。
4. 审批通过 `POST /api/runs/{id}/review` 提交布尔值 approve。只有审批节点可以转入建单节点。工单号与 run 一一对应，重复确认返回同一结果。已取消的审批不能改为同意。
5. 工单处理状态与报告生成时的状态分别存储。通过 `PATCH /api/tickets/{number}` 在 open 和 resolved 间切换。React 可以将报告和证据快照导出为 Markdown。

## 本地回归

按 README 完成初始化。Python 测试用隔离目录，不访问用户库。浏览器测试会写入专用演示库，启动测试服务时指定独立的数据目录。

```powershell
uv run --frozen pytest -q
uv run --frozen python -m evaluation.run
$env:TRACEOPS_DATA="data/e2e"
uv run --frozen uvicorn traceops.api:app --port 8079
```

在另一个终端运行浏览器测试。安装了 Chrome 可将第一条命令换成 `$env:CHROME_CHANNEL="chrome"`。

```powershell
cd web
npx playwright install chromium
npm run e2e
```

评测会在临时库重建内置索引并刷新 results.json。BM25 和向量模式仍计算另一路诊断信息，耗时不适合用于比较单路算法性能。量化指令集与浮点运算可能影响非常接近的排名。CI 在 Linux 上运行测试，Windows 启动器与可选本地模型需独立验证。

## 从失败样例看取舍

- 「队列里来不及处理的消息越来越多」未在混合前三名中定位到 Kafka 手册。标题中的「消费积压」和口语表达差异较大。可以添加同义词召回，再用单独保留的数据衡量增益。
- 「事后分析报告应该写什么」也未命中预期复盘模板。当前双字切分会让通用词获得匹配，向量近邻也可能与运维语境偏离。
- 同一问题可能有多个合理答案，本题集只指定一个目标章节。生产评测应允许多标签，并分别评估候选召回、答案事实性和人工采纳率。

## 工程边界

小型语料使用精确向量扫描，减少了额外服务，但 CPU 和内存成本随片段数线性增加。更大规模可改用带元数据过滤的近似近邻索引，并验证召回损失。多个服务副本还需要共享检查点、数据库事务内的审批竞争控制、身份验证与操作审计。模型只负责整理材料，工具路由和写入授权由代码控制。
