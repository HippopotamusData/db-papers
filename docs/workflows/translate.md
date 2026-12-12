# 工作流：中文全文翻译

## 开工与交付

1. 按[原文验证闭环](ingest.md#原文验证闭环)确认来源和 `make source-check PAPER_ID=<paper-id>` 结果。同一任务中 PDF 和身份信息未变时复用已安装原文的检查结果。缺失、不可读、身份不符或超页限时停止并报告，由维护者处理策略例外。
2. 开始写译文时按[状态与文件](metadata.md#状态与文件)转为 `draft`。使用 [模板](../../templates/translation.md)，frontmatter 的 `paper_id` 和 `title` 对应目录名和原题，`language` 为 `zh-CN`，`source` 为 `source.pdf`。
3. 仅要求草稿时交付自检后的 `draft`。完整处理新论文时，根代理继续安排[独立审阅](review.md#独立核对)，通过后按[评分流程](rating.md)完成评分和交付。

## 交审前自检

翻译时按[翻译规范](../translation-policy.md)对照原文检查覆盖、语义和实际呈现，处理字形疑点和告警。
交接时说明论文 ID、改动和检查结果，附告警处置、未决问题及对应原文位置。
可共享页码、裁图和提取结果，审阅者独立核源，无需译者另写一份审阅报告。
无法可靠核实的内容保留为草稿并明确缺口。

## 格式与公式门禁

新译和修复都在最后一次修改译文后运行一次：

```bash
make paper-preflight PAPER_ID=<paper-id>
```

该命令检查本篇的标题与文件结尾、PDF 与译文、全文空白和公式。
状态变更后的单篇检查见[修复交付与门禁](review.md#修复交付与门禁)。
[GitHub 公式审计](../portable-math-maintainers.md#命令与审计)在 PR 路径由 CI 执行。
