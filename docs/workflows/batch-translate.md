# 工作流：批量全文翻译与历史译文修复

## 授权与启动

按 [AGENTS.md](../../AGENTS.md#autonomy) 确定范围与交付权限。默认在当前干净工作树
开任务分支，或复用本任务的分支和环境。主工作树可用，分支名不限。只有独立任务
需要同时切换版本、分别提交或隔离无关改动时才另开工作树，按[环境准备](maintain.md#环境准备)初始化。
不为腾空工作区挪动别人的修改。PR 路径在任务分支上提交，合并前不改 `main`。

在入库或修复前固定基线。设置批次名 `BATCH_ID`、模式 `MODE`（`draft-only` 或
`review-and-repair`）和空格分隔的 `PAPER_IDS`。

```bash
BASE=$(git rev-parse HEAD)
BATCH_MANIFEST=tmp/batches/"$BATCH_ID".yaml
# 新论文先按入库流程完成原文与元数据并提交，保留上面的 BASE
make batch-start BATCH_MANIFEST="$BATCH_MANIFEST" BASE="$BASE" \
  MODE="$MODE" PAPER_IDS="$PAPER_IDS"
```

启动时每个 ID 已有唯一记录，基线为当前提交或其祖先。批次内不切分支、合并或变基。

## 分派与交接

根代理独占 Git 写操作、清单和共享文件。直接子代理共享同一工作树，每次只处理一篇，
不再转派。不同论文可并行，译者或修复者只写本篇元数据、译文和必要资源。
同篇交接前确认写入停止、范围无误。其他论文可继续，无需同步进度。

1. 按[交审前自检](translate.md#交审前自检)和[格式与公式门禁](translate.md#格式与公式门禁)交稿。仅交草稿时记为 `draft-ready`。
2. 完整处理或历史修复按[审阅流程](review.md)独立核源、修复、复核。通过状态变更后的单篇检查再记为 `reviewed`。新增论文和获明确授权的历史论文继续[评分](rating.md)，评分直接读取元数据。
3. 初始状态为 `pending`，正常流程只需根代理记录一次交付结果。受阻记为 `blocked` 并说明缺口。返工时恢复 `pending`，按实际复核结果更新。

```bash
make batch-state BATCH_MANIFEST="$BATCH_MANIFEST" PAPER_ID="$PAPER_ID" STATE="$STATE"
```

共享文件更新、仓库级检查和提交等待所有写入停止。需要中间检查点时运行
`make catalog`、`make check`、`make diff-check` 后提交。最后一轮直接关闭。

## 关闭与集成

1. 等待子代理停止，核对范围和审阅结论，运行 `make catalog`，提交最终候选，保持工作树干净。
2. 运行 `make batch-close-check BATCH_MANIFEST="$BATCH_MANIFEST"`。草稿须为 `draft-ready` 且实际状态为 `draft`。完整处理须为 `reviewed` 且实际状态为 `translated`，基线中没有的 ID 还须有有效评分。
   命令按 `base_sha..HEAD` 选择仓库检查，再执行 `make diff-check`。仅同一干净提交上全部通过才输出
   `BATCH_CLOSE_RESULT status=passed head=<sha> ...`。候选变化后重跑。
3. 通过后按授权交付。仅本地集成时切回干净的 `main` 执行 `git merge --ff-only <batch-branch>`，不能快进则停止。仅获推送授权时只推任务分支。PR 按[最小发布流程](maintain.md#最小发布流程)发布。
4. 集成后按[合并后自动收尾](maintain.md#合并后自动收尾)清理本任务临时资源。

## 恢复与交付

中断后运行 `make batch-check BATCH_MANIFEST="$BATCH_MANIFEST"` 核对分支、基线、范围和各篇实际状态。
对照 Git 差异和本次审阅证据接续，不能从旧译文的状态推断本次复核已通过。逐项核对本次授权的历史评分。
按 [AGENTS.md](../../AGENTS.md#completion-report) 报告结果，未完成时附清单路径、基线和阻塞项。
