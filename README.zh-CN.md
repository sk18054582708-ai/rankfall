# Rankfall

**新检索器的平均分涨了，哪些问题反而搜不到答案了？**

Rankfall 可以对比两套 RAG 或搜索系统的排名，找出丢失的相关文档，按查询分组检查退步，并把失败样本导出给下一轮实验。浏览器版是一个离线 HTML 文件，命令行和 GitHub Action 共用同一套评分逻辑。

**[在线体验](https://sk18054582708-ai.github.io/rankfall/)** · [English](README.md) · [离线应用](docs/index.html) · [SciFact 实验](docs/scifact.md) · [算法与限制](docs/methods.md)

![Rankfall 的排名图展示了一篇密钥轮换指南如何从第 1 名掉到第 6 名](docs/preview-zh.png)

## 一分钟试用

打开 [在线演示](https://sk18054582708-ai.github.io/rankfall/)，点击右上角 **中文** 即可试用。也可以下载仓库并解压，双击 `docs/index.html` 离线使用。

1. 点击 **丢失命中**。示例 Q-001 的相关指南从第 1 名掉到了第 6 名，在前 5 名中消失了。
2. 打开 **分析**，输入额外文档总数 **60**，点击 **计算最佳 K**。示例会选 K=6，挽回两条中的一条。点击 **排查剩余 1 条**，可以直接看到仍未挽回的 Q-002。
3. 打开 **门禁**，配置最多允许丢失几条命中，以及整体和各分组可接受的分数变化。
4. 点击 **导入**，读取自己的数据。可以把单条失败案例、筛选结果、完整配对数据、评分 JSON 或当前交互报告导出。

内置 60 条查询为模拟数据，预设两项检查未通过，用于演示排查过程。`/` 可聚焦搜索，`J` 和 `K` 可浏览相邻查询。列表筛选只影响排查范围，顶部指标和门禁始终评估全量查询。

## 真实实验

使用 BEIR 的 SciFact 测试集，在 5,183 篇文档上运行两次 BM25 检索。候选版本把标题重复四次再建立索引，其余参数保持一致。

| K = 5 | 基线 | 候选 | 变化 |
|---|---:|---:|---:|
| nDCG | 0.6385 | 0.6406 | +0.0022 |
| Recall | 0.7243 | 0.7159 | −0.0083 |
| MRR | 0.6188 | 0.6236 | +0.0047 |
| 命中率 | 0.7467 | 0.7400 | −0.0067 |

300 条查询里，有 5 条失去了前五名中的所有已标注相关文档，另有 3 条新增命中。固定基线 K=5，额外取回 300 篇文档可挽回 4 条查询，仍有查询 830 没有命中。预算增至 600 篇时，候选 K=7 能找回全部 5 条。这里的预算只计提供的文档位置，实际延迟和上下文成本仍需线上测量。

在 JavaScript 中使用 `recoveryCurve(run).withinBudget(300)` 即可找到预算内挽回命中最多的最小候选深度。`report.json` 中的 `recovery.milestones` 和 Markdown 摘要也给出了不同深度的成本，试算不会改变原始门禁。

nDCG 变化的配对自助法 95% 区间为 [−0.0112, +0.0154]，包含零，无法据此断言检索质量稳定提升。两套结果在五个深度上的四项逐查询指标，共 12,000 个数值，与 `pytrec-eval-terrier` 的对照结果一致。[复现实验和核对方法](docs/scifact.md)

## 在自己的项目里运行

命令行需要 Node.js 20 或更新版本。在项目根目录运行，无需安装运行时依赖。

```sh
node bin/rankfall.js demo --lang zh
node bin/rankfall.js compare examples/demo.jsonl --lang zh --k 5 --max-lost 2 --min-delta 0
```

第一条命令在 `dist/` 生成示例。第二条命令在 `reports/` 写入 `index.html`、`report.json`、`summary.md` 和 `regressions.jsonl`。再次运行会替换这些同名文件，需要保留旧结果时请指定新的 `--out` 目录。`--stdout` 只输出 JSON。

要分享失败案例，可在命令行加入 `--mask`，或勾选导出窗口中的 **去除原文**。导出文件会删去查询原文和标题，替换查询 ID、文档 ID、分组名和检索版本名。排名、分组关系与标注分数仍然可见，分享前还需检查。

### 配对 JSONL

每行一个对象，文档 ID 使用字符串，排名数组按相关性从高到低排列。

```json
{"id":"q1","query":"如何更改套餐？","slice":"计费","relevant":{"guide":3,"faq":1},"baseline":["guide","faq","home"],"candidate":["home","faq","guide"],"titles":{"guide":"套餐变更指南"}}
```

- `query`、`slice`、`titles` 可省略。每条查询至少有一个正相关标注。相关度是非负整数，未标注文档按零分计算。
- `[]` 表示确实没有返回结果。缺少 `baseline` 或 `candidate` 字段表示日志中缺失该查询，两种情况均计零分，后者默认导致门禁失败。
- 同一篇文档必须使用稳定 ID。如果分块策略改变了 ID，先把新旧文档映射到一致的评测单位，再做对比。

### TREC 和 BEIR

支持四列 TREC qrels、三列 BEIR TSV、六列 TREC run，以及形如 `{"query_id":{"doc_id":0.95}}` 的 JSON 评分字典。下面的例子使用中文查询。

```sh
node bin/rankfall.js compare --qrels examples/trec/qrels.txt --baseline examples/trec/baseline.run --candidate examples/trec/candidate.run --queries examples/trec/queries.jsonl --k 1 --lang zh
```

### Python 用法

在仓库根目录的 Python 3.9+ 环境中运行。标准库封装会调用本地 Node 命令，返回评分结果，并写出 HTML。

```python
from examples.notebook import compare

report = compare(
    qrels={"q": {"guide": 2}},
    baseline={"q": {"guide": 1.0}},
    candidate={"q": {"home": 1.0, "guide": 0.8}},
    k=1, max_lost=0
)
print(report["passed"], report["recovery"]["target"])  # False 2
```

### 接入持续集成

`compare` 退出码为 0 表示已配置的检查通过，1 表示门禁未通过，2 表示输入或运行错误。默认仅检查排名记录是否缺失，需要主动设置质量阈值。

| 参数 | 效果 |
|---|---|
| `--metric ndcg --k 5` | 默认评估 nDCG@5，主指标也可以选 `recall`、`mrr` 或 `hit` |
| `--max-missing 0` | 不允许缺失任一侧的查询记录，默认开启 |
| `--max-lost 0` | 不允许前 K 名中从有相关文档变为没有 |
| `--min-delta -0.01` | 主指标均值最多允许下降 0.01 |
| `--min-slice-delta -0.03 --min-slice-size 20` | 检查至少 20 条查询的每个分组，若无符合条件的分组则失败 |
| `--samples 1000 --seed 42` | 配对自助法采样参数，设 `--samples 0` 关闭区间估计 |

[GitHub Action](action.yml) 会把汇总结果写入作业摘要，并提供 `passed`、`lost`、`delta` 三个输出。参考[仓库自身的调用示例](.github/workflows/ci.yml)。所有阈值比较都基于原始数值，界面只对显示值四舍五入。

## 验证和边界

- `npm test` 运行 Node 测试，`npm run build` 重新生成离线应用，`npm run bench` 测量一万条模拟查询的本地耗时。
- 工具需要相关性标注。未标注并不代表文档真的无关。检索结果也不能直接证明生成答案的正确性。
- 数据在内存中计算。HTML、配对 JSONL 等导出文件可能包含查询原文、文档标题和 ID，分享前请检查敏感内容。
- [MIT 许可证](LICENSE) 适用于项目代码。外部评测数据遵循各自的授权条件。
