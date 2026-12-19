---
paper_id: cert-finding-performance-issues-cardinality-estimation
title: 'CERT: Finding Performance Issues in Database Systems Through the Lens of Cardinality Estimation'
language: zh-CN
source: source.pdf
---

# CERT: Finding Performance Issues in Database Systems Through the Lens of Cardinality Estimation（中文译文）

## 译者说明

本文依据同目录的 `source.pdf` 翻译。章节、图表、公式、算法、代码与参考文献按原文结构保留。

---

**作者：**

- Jinsheng Ba（National University of Singapore，Singapore，bajinsheng@u.nus.edu）
- Manuel Rigger（National University of Singapore，Singapore，rigger@nus.edu.sg）

**发表与预印本信息：** ICSE ’24，2024 年 4 月 14–20 日，葡萄牙里斯本（Lisbon, Portugal）；ACM ISBN 979-8-4007-0217-4/24/04；DOI：`https://doi.org/10.1145/3597503.3639076`；预印本：`arXiv:2306.00355v3 [cs.SE] 10 Jan 2024`。

## 摘要

数据库管理系统（Database Management Systems，DBMS）通过为给定查询创建查询计划并随后执行该计划来计算查询结果。推导出高效的查询计划极具挑战性，学术界和工业界已为此投入了数十年时间研究查询优化。尽管如此，DBMS 仍容易出现性能问题，即 DBMS 生成了出乎意料的低效查询计划，并可能导致查询执行缓慢。发现此类问题是一个长期存在的难题，且本质上非常困难，因为并不存在关于预期执行时间的基准真值（ground truth）信息。在本工作中，我们提出**基数估计限制测试**（*Cardinality Estimation Restriction Testing*，*CERT*），这是一种从基数估计视角发现性能问题的新技术。给定数据库上的一个查询，*CERT* 推导出一个限制性更强的查询（例如将 `LEFT JOIN` 替换为 `INNER JOIN`），其估计行数不应超过原始查询的估计行数。*CERT* 专门测试基数估计，因为已有研究表明它是查询优化中最重要的组成部分；因此，我们预期发现并修复基数估计问题可能会带来最高的性能收益。此外，我们发现其他类型的查询优化问题也可能通过出乎意料的估计基数暴露出来，从而同样可以被 *CERT* 发现。*CERT* 是一种黑盒技术，不需要访问源代码；DBMS 会通过 `EXPLAIN` 语句暴露查询计划。*CERT* 避免了执行查询，而执行查询不仅开销高昂，还容易受到性能波动的影响。我们在三个广泛使用且成熟的 DBMS（MySQL、TiDB 和 CockroachDB）上评估了 *CERT*。*CERT* 发现了 13 个独立问题，其中 2 个问题已获修复，9 个问题已获开发者确认。我们期望这种发现性能缺陷的新视角能够帮助 DBMS 开发者提升 DBMS 的性能。

**CCS 概念：** Software and its engineering → Software testing and debugging; Software performance.（软件及其工程 → 软件测试与调试；软件性能。）

**关键词：** Database, Performance Issue, Cardinality Estimation（数据库、性能问题、基数估计）

## 1 引言

数据库管理系统（DBMS）是允许用户检索、更新和管理数据的基础软件系统 [25, 48, 56]。大多数 DBMS 支持结构化查询语言（Structured Query Language，SQL），它允许用户以声明式的方式指定查询。随后，DBMS 将查询翻译为具体的执行计划。为了在运行时花费较少时间进行优化与寻找高效执行计划之间取得平衡，研究人员和实践者已在查询优化领域投入了数十年努力，涵盖了连接顺序搜索空间探索 [12, 13, 35]、索引数据结构 [16]、执行时间预测 [1, 57]，以及在多核 CPU [15] 和 GPU [37] 上的并行执行等方向。

在 DBMS 中发现性能问题——也称为优化机会或性能缺陷——充满挑战。给定查询 $Q$ 和数据库 $D$，我们希望确定在 $D$ 上执行 $Q$ 是否会导致出乎意料的次优性能。通常情况下，并不存在能够指明 $Q$ 是否在合理时间内执行的基准真值。雪上加霜的是，DBMS 在优化过程中会使用各种启发式规则和代价模型，或者在优化某类特定查询与优化其他查询之间做出权衡。其次，如果 $D$ 的规模较大， $Q$ 的执行时间可能会很长，从而使得测量 $Q$ 的实际性能非常耗时。鉴于执行时间取决于执行环境的多种因素 [32]（例如缓存状态），甚至可能需要多次执行 $Q$ 才能获得对其执行时间相对可靠的度量。云环境尤其容易受到噪声干扰 [24]；近期一份关于测试 SAP HANA 的报告 [2] 强调，对于 DBMS 的云服务产品（例如运行在 Kubernetes pod 中的 SAP HANA Cloud），由于环境本身固有的噪声特性，性能测试是测试 DBMS 面临的主要挑战之一。

TPC-DS [51] 或 TPC-H [33] 等基准测试套件在实践中广泛用于通过预先确定的性能基线（可以加以指定 [41, 61, 62]）跨版本监控 DBMS 的性能。然而，推导合适的基线非常困难，且可能导致误报。已有研究提出无需构建基准测试套件即可发现性能问题的自动化测试技术。*APOLLO* [21] 自动生成数据库和查询，并验证在不同版本的 DBMS 上执行该查询是否会导致显著不同的执行时间。然而，*APOLLO* 只能发现性能回归缺陷。*AMOEBA* [31] 通过检查一对语义等价查询的执行时间差异来发现性能问题。然而，语义等价的查询并不一定表现出相似的性能，因为 *AMOEBA* 发现的问题具有很高的误报率——在 39 个问题中，只有 6 个得到了开发者确认，其中 5 个得到修复 [31]。对于上述方法而言，都需要在足够大的数据库上执行查询，才能检测到显著的性能差异。

在本工作中，我们提出**基数估计限制测试**（*Cardinality Estimation Restriction Testing*，*CERT*），这是一种通过测试 DBMS 的基数估计来发现性能问题的通用技术。*基数估计*（*cardinality estimation*）是指*基数估计器*（*cardinality estimator*）计算*估计基数*（*estimated cardinalities*，即预计将返回的行数）的过程。由于估计基数是近似值，检查某个特定数值并不可行。相反，我们方法的核心思想是：让给定查询的限制性更强，应当促使基数估计器估计出该限制性更强的查询所获取的行数至多与原始查询一样多。更形式化地说，给定查询 $Q$ 和数据库 $D$， $\mathit{Card}(Q, D)$ 表示实际基数，即 $Q$ 在 $D$ 上获取的精确记录数。如果我们从 $Q$ 推导出一个限制性更强的查询 $Q'$，则 $\mathit{Card}(Q', D) \le \mathit{Card}(Q, D)$ 恒成立。 $\mathit{EstCard}(Q, D)$ 表示 $Q$ 的估计基数，我们期望对于任何 DBMS， $\mathit{EstCard}(Q', D) \le \mathit{EstCard}(Q, D)$ 也同样成立。我们将这一性质称为**基数限制单调性**（*cardinality restriction monotonicity*）。任何对该性质的违反都表明存在潜在的性能问题。

*CERT* 应对了上述挑战。已有研究表明，基数估计精度是推导出高效执行计划的唯一最重要组件 [26]。因此，我们认为定位基数估计中的问题将有助于开发者聚焦于最相关的问题，而解决这些问题可能会带来显著的性能提升。此外，这一思想也适用于发现更广泛类型的性能问题。例如，我们发现其他类型的查询优化问题也能通过出乎意料的估计基数暴露出来，如清单 3 所示。估计基数无需执行 $Q$ 即可由 DBMS 方便地提供；DBMS 通常提供 SQL `EXPLAIN` 语句，将这一信息作为查询计划的一部分输出，从而使我们的技术能够实现高吞吐量。此外，由于我们的方法不测量运行时性能，它可以在噪声环境中使用，并且可以自动获得展示性能问题的最小测试用例 [65]。最后，*CERT* 是一种黑盒技术，因为应用它无需访问源代码或二进制文件。

清单 1 给出了演示 *CERT* 的一个贯穿示例。我们随机生成第 1–4 行所示的 SQL 语句以创建数据库状态，并在第 5–6 行确保每张表的数据统计信息是最新的。然后，我们随机生成一个带有 `LEFT JOIN` 的查询，并通过将 `LEFT JOIN` 替换为 `INNER JOIN` 来推导出一个限制性更强的查询，如第 8–9 行所示。第二个查询比第一个查询限制性更强，因为 `INNER JOIN` 获取的行数应当始终不超过 `LEFT JOIN`。我们通过 `EXPLAIN` 语句获取并检查了它们查询计划中的估计基数。尽管使查询变得更具限制性，基数估计器却估计第一个查询获取 20 行，而第二个查询获取 60 行，这是出乎意料的。其根本原因在于估计 `INNER JOIN` 的 `ON` 条件中 `OR` 表达式的选择率时出现了错误的重复计数。第一个使用 `LEFT JOIN` 的查询的估计基数应当不低于 60；开发者修复该问题后，其估计基数变更为 60。这一修复使查询 `SELECT * FROM t0 LEFT OUTER JOIN t1 ON t0.c0<1 OR t0.c0>1 FULL JOIN t2 ON t0.c0=t2.c0` 的性能提升了 20%，如清单 7 所示。该性能提升得益于更准确的估计基数，使优化器能够选择更好的连接顺序。请注意，我们避免了执行查询；*CERT* 只检查查询计划。

**清单 1：该贯穿示例展示了 *CERT* 在 CockroachDB 中发现的一个性能问题。其原因在于估计连接 `ON` 条件中 `OR` 表达式的选择率时出现了错误的重复计数。**

```sql
CREATE TABLE t0 (c0 INT);
CREATE TABLE t1 (c0 INT);
INSERT INTO t0 VALUES (1), (2), (3), (4), (5), (6), (7),
    (8), (9), (10), (11), (12), (13);
INSERT INTO t1 VALUES (21),(22),(23),(24),(25);
ANALYZE t0;
ANALYZE t1;

EXPLAIN SELECT * FROM t0 LEFT JOIN t1 ON t0.c0<1 OR
    t0.c0>1; -- estimated rows: 20 [bug]
EXPLAIN SELECT * FROM t0 INNER JOIN t1 ON t0.c0<1 OR
    t0.c0>1; -- estimated rows: 60 [ok]
-----------------------------------------------------------------------
• cross join(left outer)     • cross join
|  estimated row:20          |  estimated row:60
|  pred:(c0<1)OR(c0>1)       |-• filter
|-• scan                     | |  estimated row:12
|    estimated row:13        | |  filter:(c0<1)OR(c0>1)
|    table: t0@t0_pkey       | |-• scan
|-• scan                     |      estimated row:13
     estimated row:5         |      table: t0@t0_pkey
     table: t1@t1_pkey       |-• scan
                                    estimated row:5
                                    table: t1@t1_pkey
```

*注：原文清单 1 第 8 行 `20` 后附有缺陷图标，第 9 行 `60` 后附有对勾图标，此处分别以 `[bug]` 与 `[ok]` 标示；第 10 行为分隔线。*

我们在流行的 DBMS 测试工具 *SQLancer* 中实现了 *CERT*，并在三个广泛使用且成熟的 DBMS（MySQL、TiDB 和 CockroachDB）上对其进行了评估。MySQL 是最流行的开源 DBMS 之一，而 TiDB 和 CockroachDB 则由公司开发。我们向开发者报告了 14 个性能问题，开发者确认其中 13 个是独立问题，12 个是此前未知的问题。在这些独立问题中，有 2 个问题已获修复，9 个其他问题已获确认，还有 2 个问题需要进一步调查。与现有工作类似，*CERT* 也可能报告误报，因为实际实现可能并不严格遵守*基数限制单调性*。然而，在实践中，我们报告的问题中没有任何一个被视为误报。我们的评估展示了因避免执行查询而获得的高吞吐量：在相同时间段内，我们的实现能够验证的查询数量是 *AMOEBA* 的 386 倍。我们相信，由于其高效性和有效性，这些结果表明 *CERT* 有望成为 DBMS 开发者工具箱中的标准技术，并希望它能启发未来关于发现 DBMS 性能问题的研究。

总体而言，我们做出如下贡献：

- 我们开展了一项动机研究，以调查既往性能问题的成因。
- 我们提出了一种新技术 *CERT*，无需测量执行时间即可通过测试基数估计来发现查询优化中的性能问题。我们通过提出 12 条查询限制规则展示了该技术的具体实现。
- 我们在 *SQLancer* 中实现了 *CERT*，并从多个方面对其进行了评估。*CERT* 在广泛使用的 DBMS 中发现了 13 个独立的基数估计问题，其中 11 个问题已获确认或修复。*CERT* 的源代码已公开，并已集成到 *SQLancer* 中[^1]。

## 2 背景

**清单 2：查询的 EBNF 表示。**

```ebnf
SELECT [DISTINCT]
  select_expression (, select_expression)*
  FROM table_reference (INNER | LEFT | RIGHT | FULL |
    CROSS JOIN table_reference)*
  (WHERE predicate)+
  (GROUP BY predicate
  (HAVING predicate)+)+
  (LIMIT row_count)+ ;
```

*结构化查询语言（Structured Query Language）。* 结构化查询语言（SQL）[5] 是一种声明式编程语言，它仅表达计算逻辑而不指定具体执行方式。SQL 得到 DBMS 的广泛支持；例如，根据一份流行的排名[^2]，排名前 10 的 DBMS 均支持它。清单 2 展示了本工作所考虑的 SQL 查询特性的 EBNF（扩展巴科斯-诺尔范式）表示 [36]——一种用于表达上下文无关文法的元语法记法。查询以 `SELECT` 关键字开头，后面可选跟一个 `DISTINCT` 子句，用于指定只应返回唯一记录。`JOIN` 子句用于连接两张表或视图；不同类型的连接在连接谓词求值为假时是否以及应连接哪些行方面有所不同。一个查询可以包含单个 `WHERE` 子句；只有使其谓词求值为真的行才会包含在结果集中。与 `DISTINCT` 类似，`GROUP BY` 子句将具有相同值的行分组为单行。其后可跟一个 `HAVING` 子句，用于在分组后排除记录。`LIMIT` 子句用于限制获取的记录数量。此外还可以使用窗口函数、公用表表达式（CTE）和子查询等更高级的特性。虽然我们在本工作中未考虑这些特性，但我们相信所提出的方法可以扩展以支持它们。

*查询优化（Query optimization）。* DBMS 包含查询优化器，在解析 SQL 查询后负责确定一个高效的*查询计划*（*query plan*），该计划指定了 SQL 查询的具体执行方式。确定高效的查询计划极具挑战性，因为许多因素都可能影响计划的性能。最常用的模型是基于代价的模型 [6]——选择预计性能代价最低的查询计划。已有研究表明，基数估计是影响查询优化质量的最重要因素 [26]。基数估计器通常通过采样 [18]、直方图 [46] 或机器学习算法 [10, 23, 59] 获取待查询表的数据统计信息。然后，它们枚举所有子计划查询（即仅处理查询中部分表子集的查询），并估计这些子计划查询获取的行数。例如，对于查询 $A \bowtie B \bowtie C$（ $\bowtie$ 表示连接），基数估计器可以分别估计 $A$、 $B$、 $C$ 的基数，然后估计 $A \bowtie B$、 $B \bowtie C$、 $A \bowtie C$ 以及 $A \bowtie B \bowtie C$ 的基数。最后，这些子计划查询的估计基数有助于决定连接顺序——即应当先执行 $A \bowtie B$ 还是 $B \bowtie C$。

*查询计划（Query plan）。* 查询计划是一棵描述特定 DBMS 如何执行 SQL 语句的操作树。可以通过在查询前加上前缀 `EXPLAIN` 来获取查询计划。查询计划通常包含那些会影响后续行数的操作的估计基数。清单 1 第 11–21 行展示了贯穿示例中两个查询对应的两个查询计划。第一个查询使用 `LEFT JOIN`，其查询计划包含三个操作：`cross join`、`scan` 和 `scan`。第二个查询使用 `INNER JOIN`，其查询计划包含四个操作：`cross join`、`filter`、`scan` 和 `scan`。两个查询计划之间的结构差异在于 `filter` 操作的位置：两个查询 `ON` 子句中的谓词 `(c0<1)OR(c0>1)` 在第一个查询计划中是 `cross join` 的一部分，而在第二个查询计划中则是一个独立的 `filter` 操作。对于第一个查询计划，根节点 `cross join (left outer)` 的估计基数 20 是根据该谓词以及表 `t0` 和 `t1` 的记录数估计值（分别为 13 和 5）确定的。对于第二个查询计划，`cross join` 的估计基数是 60；在这里，该估计部分基于 `filter` 操作，后者预计返回 12 行。在本工作中，当我们提及一个查询的估计基数时，指的是该查询计划根节点的估计基数。

## 3 性能问题研究

作为一项动机研究，为了调查实践中性能问题是否由不正确的基数估计引起，我们检查了既往与查询优化相关的性能问题。

*研究对象。* 我们研究了针对 MySQL、TiDB 和 CockroachDB 报告的问题。根据 2021 年的一项调查[^3]，MySQL 是最流行的关系型 DBMS。TiDB 和 CockroachDB 是流行的企业级 DBMS，它们在 GitHub 上的开源版本广受欢迎，分别获得了超过 33k 和 26k 颗星标。它们应用广泛，因此也在其他 DBMS 测试工作中得到研究 [30, 43, 44]。

*研究方法。* 我们在上述 DBMS 中使用关键词 `"slow"` 或 `"suboptimal"` 搜索性能问题，旨在获取与执行缓慢或查询计划次优相关的问题。对于 MySQL，我们在其缺陷跟踪系统[^4]中选择了状态为 *closed*、严重程度为 *(S5) performance* 且类型为 *MySQL Server: Optimizer* 的问题。考虑到 MySQL 最初发布于 1995 年，一些问题过于久远而无法复现，我们调查了 5.5 及之后版本中的问题。对于 TiDB，我们在其代码仓库[^5]中使用筛选条件 `is:issue is:closed linked:pr label:type/bug slow in:title` 进行搜索。对于 CockroachDB，我们在其代码仓库[^6]中使用筛选条件 `is:issue is:closed linked:pr label:C-bug slow in:title` 进行搜索。然后，我们手工分析并复现了每一个问题，以确定它是否是与查询优化相关且由基数估计引起的性能问题。具体而言，如果问题报告中查询的估计基数因修复而发生了变化，我们就认定该性能问题是由不正确的基数估计引起的。

**表 1：既往性能问题。**

| DBMS | #ID | 是否由基数估计引起（Caused by Cardinality Estimation） |
| --- | ---: | :---: |
| MySQL | 61631 | ✓ |
| MySQL | 56714 | ✓ |
| MySQL | 25130 | X |
| CockroachDB | 93410 | X |
| CockroachDB | 71790 | X |
| TiDB | 9067 | ✓ |
| **合计（Sum）** | **6** | **3** |

**清单 3：MySQL 中的性能问题 #56714。**

```sql
CREATE TABLE test (a INT PRIMARY KEY AUTO_INCREMENT, b
    INT NOT NULL, INDEX (b)) engine=INNODB;
CREATE TABLE integers(i INT UNSIGNED NOT NULL);
INSERT INTO integers(i) VALUES (0), (1), (2), (3), (4),
    (5), (6), (7), (8), (9);
INSERT INTO test (b)
SELECT units.i MOD 2
FROM integers AS units
    CROSS JOIN integers AS tens
    CROSS JOIN integers AS hundreds
    CROSS JOIN integers AS thousands
    CROSS JOIN integers AS tenthousands
    CROSS JOIN integers AS hundredthousands;

EXPLAIN SELECT MAX(a) FROM test WHERE b=0; -- estimated
    rows: {500360} [bug], {1} [ok]
```

*注：原文清单 3 第 13 行 `{500360}` 后附有缺陷图标，`{1}` 后附有对勾图标，此处分别以 `[bug]` 与 `[ok]` 标示。*

*分析。* 表 1 展示了所研究的性能问题。总体而言，我们在三个 DBMS 中识别出 6 个问题，其中 3 个是由不正确的基数估计引起的。我们将性能问题数量较少归因于查询优化中性能问题的识别和解决均十分困难。对于问题 #61631 和 #56714，它们生成了比最优查询计划具有更高估计基数的低效查询计划。尽管这两个问题并非直接由基数估计器本身的故障导致，但它们仍然可以通过估计基数观察到，因此我们认定这两个问题均由基数估计引起。问题 #9067 是由基数估计引起的，原因在于计算相关列的基数时存在缺陷。另外三个并非由基数估计引起的问题源于低效的操作实现。例如，问题 #71790 源于 `MERGE JOIN` 的低效实现——它没有将较小的表作为右子节点，并且在修复该操作的实现后估计基数保持不变。

*案例研究。* 清单 3 以 MySQL 中的问题 #56714 作为由基数估计引起的性能问题的示例。根据问题报告，该性能问题导致执行时间从 0.01 秒变慢至 3.02 秒。表 `test` 中的列 `b` 使用了索引，但第 13 行的查询未能正确使用该索引，从而触发了低效的 `FULL TABLE SCAN`（全表扫描）。尽管该性能问题的根本原因在于索引选择而非基数估计器，但次优的索引选择影响了估计基数，因为 `FULL TABLE SCAN` 预计扫描的行数多于 `INDEX SCAN`（索引扫描）。

> 性能问题可能源于低效的操作、存在缺陷的基数估计器以及低效的查询计划。后两种原因可以通过出乎意料的估计基数来发现。

## 4 方法

我们提出 *CERT*，一种用于测试基数估计的新技术。其核心思想是：给定查询的估计基数不应低于从该查询推导出的限制性更强的查询的估计基数。我们将这一性质命名为**基数限制单调性**（*cardinality restriction monotonicity*），并期望 DBMS 在实践中遵守它。*CERT* 是一种简单的黑盒技术，这使得它在实践中具有广泛的适用性。

*方法概览。* 图 1 基于清单 1 中的贯穿示例展示了 *CERT* 的概览。给定在步骤 ① 中随机生成的查询，我们在步骤 ② 中推导出另一个限制性更强的查询，并获取两个查询的查询计划。接着，如果在步骤 ③ 中两个查询计划在结构上相似，我们就在步骤 ④ 中验证*基数限制单调性*性质：我们期望步骤 ① 中限制性较弱的查询返回的估计基数至少与步骤 ② 中限制性更强的查询一样高。任何不符情况都被视为一个性能问题。我们在步骤 ③ 中执行结构相似性检查，是基于这样一项观察：限制性更强的查询可能会产生结构显著不同的查询计划，而这些查询计划的估计基数并不具有可比性。下文将对每一步进行详细说明。

![图 1：CERT 方法概览](assets/fig-1.png)

**图 1：*CERT* 概览。**

### 4.1 数据库与查询生成

测试需要一个数据库状态和一个查询。数据库状态和查询既可以手工提供，也可以自动生成。常见的基于生成的方法包括基于变异的方法 [30, 67] 和基于规则的生成方法 [42–44, 53]。如何生成数据库状态和查询并非本文的贡献，我们的方法可以与任何数据库状态和查询生成方法结合使用。例如，在清单 1 中，我们可以随机生成第 1–4 行的数据库状态和第 8 行的查询。

在生成的数据库状态上执行查询之前，我们对每张表执行 `ANALYZE` 语句，以确保数据统计信息是最新的。在清单 1 中，这些语句在第 5–6 行执行。

### 4.2 查询限制

给定一个查询，我们基于两点洞察来推导出限制性更强的查询。第一，对于我们所考虑的子句而言，除 `JOIN` 子句外，向查询中添加子句都会使查询的限制性更强。第二，给定一个已存在的子句，我们可以修改该子句或其谓词以获得限制性更强的查询。我们考虑了清单 2 中展示的 SQL 特性，并为每种特性提出了至少一条规则，最终得到表 2 中所示的 12 条规则。由于指定待连接的两张表或视图的 `JOIN` 子句是影响查询运行时间的主要因素 [26]，这 12 条规则中有 5 条与它相关。我们的规则并非详尽无遗；我们相信实践者可以根据自己的测试重点提出更多规则。

*规则概览。* 在表 2 中，*CERT* 通过对所示的*子句（Clause）*施加限制，从*源语句（Source）*推导出*目标语句（Target）*，并通过*示例（Example）*加以说明。`<Predicate>` 指布尔表达式，`<Natural number>` 指自然数。这些示例基于包含两张表 `t0` 和 `t1` 的数据库状态，两张表均只有一列 `c0`。对于待生成的每个测试，我们随机选择一个 SQL 子句，并从中随机应用一条或多条规则来限制查询。在图 1 中，我们选择了 `JOIN` 子句并仅应用了规则 1，该规则将查询 `JOIN` 子句中的 `LEFT JOIN` 替换为 `INNER JOIN`。

**表 2：用于限制查询的规则。**（注：示例中删除线表示原表中的红色删除线即被移除的内容，粗体表示原表中的绿色高亮即新增的内容。）

| 规则 | 子句（Clause） | 源（Source） | 目标（Target） | 示例（Example） |
| :--- | :--- | :--- | :--- | :--- |
| 1 | JOIN | LEFT JOIN | INNER JOIN | `SELECT * FROM t0` ~~`LEFT`~~ **`INNER`** `JOIN t1 ON ...;` |
| 2 | JOIN | RIGHT JOIN | INNER JOIN | `SELECT * FROM t0` ~~`RIGHT`~~ **`INNER`** `JOIN t1 ON ...;` |
| 3 | JOIN | FULL JOIN | LEFT JOIN | `SELECT * FROM t0` ~~`FULL`~~ **`LEFT`** `JOIN t1 ON ...;` |
| 4 | JOIN | FULL JOIN | RIGHT JOIN | `SELECT * FROM t0` ~~`FULL`~~ **`RIGHT`** `JOIN t1 ON ...;` |
| 5† | JOIN | CROSS JOIN | FULL JOIN | `SELECT * FROM t0` ~~`CROSS`~~ **`FULL`** `JOIN t1;` |
| 6 | SELECT | ALL | DISTINCT | `SELECT` ~~`ALL`~~ **`DISTINCT`** `* FROM t0;` |
| 7 | GROUP BY | `<Empty>` | `<Predicate>` | `SELECT * FROM t0` **`GROUP BY c0`** `;` |
| 8 | HAVING | `<Empty>` | `<Predicate>` | `SELECT * FROM t0 GROUP BY c0` **`HAVING c0>0`** `;` |
| 9 | WHERE | `<Empty>` | `<Predicate>` | `SELECT * FROM t0` **`WHERE c0>0`** `;` |
| 10 | WHERE | `<Predicate>` | `<Predicate> AND <Predicate>` | `SELECT * FROM t0 WHERE c0>0` **`AND c0!=8`** `;` |
| 11 | WHERE | `<Predicate> OR <Predicate>` | `<Predicate>` | `SELECT * FROM t0 WHERE c0>0` ~~`OR c0!=8`~~ `;` |
| 12 | LIMIT | `<Natural number>` | `<Natural number> - <Natural number>` | `SELECT * FROM t0 LIMIT` ~~`10`~~ **`5`** `;` |

† 规则 5 在两张表均非空时成立。

*JOIN 子句。* 我们测试 `JOIN` 子句的关键洞察在于不同类型连接在基数上的偏序不等关系。对于固定的连接谓词，不同连接的基数满足如下不等式：`INNER JOIN` $\le$ `LEFT JOIN`/`RIGHT JOIN` $\le$ `FULL JOIN` $\le$ `CROSS JOIN`。图 2 使用一张 `JOIN` 图解 [11] 对两张各有三行的表展示了这一关系，相同颜色表示在 `JOIN` 谓词中可以匹配的行。按照 SQL 标准的规定，`INNER JOIN` 获取在两张表中具有匹配值的行；`LEFT JOIN`/`RIGHT JOIN` 获取左表/右表中的所有行以及另一张表中的匹配行；`FULL JOIN` 获取两张表中的所有行；`CROSS JOIN` 在没有 `ON` 子句的情况下获取两张表所有行的全部可能组合。关于 `CROSS JOIN` 的规则 5 存在一个边界情况：如果其中任意一张表为空，该连接获取的行数可能会少于 `FULL JOIN`，此时 `CROSS JOIN` 获取零行。为避免潜在的误报，我们确保每张表至少包含一行。

![图 2：JOIN 子句估计基数不等关系](assets/fig-2.png)

**图 2：`JOIN` 子句中估计基数的不等关系及两表连接示例。**

*WHERE 子句。* 对于 `WHERE` 子句，我们的洞察是可以对用于过滤行的谓词施加限制。如果查询不包含 `WHERE` 子句，我们通过添加一个带有随机谓词的 `WHERE` 子句来限制该查询。如果 `WHERE` 子句的谓词包含 `OR` 运算符，我们通过移除 `OR` 的任一操作数来对其进行限制。否则，我们添加一个 `AND` 运算符及随机生成的谓词。限制谓词同样适用于测试 `JOIN` 子句；在本工作中，我们的目标是介绍 *CERT* 背后的通用思想，并通过一小组有前景的规则加以说明。我们相信采用该方法的实践者会提出许多额外的规则。

*其他 SQL 子句。* 查询可以通过 `DISTINCT` 子句加以限制，其获取的行数不应多于没有该子句或将其 `ALL` 子句替换前的相同查询。类似地，不含 `GROUP BY` 或 `HAVING` 的查询可以通过添加这些子句及任意谓词加以限制。可以添加 `LIMIT` 子句，或者将较小的限制值替换为较大的限制值（译注：原文此处表述为 *“a lower limit can be replaced with a higher limit”*，与表 2 规则 12 中将 `LIMIT 10` 替换为 `LIMIT 5` 即 `<Natural number> - <Natural number>` 以收紧查询限制的规则相反，疑为原文笔误）。

### 4.3 结构相似性检查

即使对于相似的查询，DBMS 也可能创建出显著不同的查询计划。在这种情况下，估计基数可能以不同的方式计算，从而导致误报。清单 4 展示了此类问题的一个示例。第 8–9 行中两个查询的唯一区别在于第一个查询使用 `FULL JOIN`，而第二个查询使用 `RIGHT JOIN`。它们的估计基数分别为 2 和 3。仅依据规则 4，这一差异将被判定为一个性能问题；然而，请考察清单 4 中的查询计划。在第 11–18 行中，左侧是第一个查询的查询计划，右侧是第二个查询的查询计划。对于使用 `FULL JOIN` 的第一个查询，操作序列是 `filter`、`cross join`、`scan`、`scan`，其中 `filter` 操作应用在 `cross join` 操作*之后*。对于使用 `RIGHT JOIN` 的第二个查询，操作序列是 `cross join`、`scan`、`filter`、`scan`，其中 `filter` 操作应用在 `cross join` 操作*之前*。造成这一差异的原因是一种名为*谓词下推*（*predicate pushdown*）[28] 的 SQL 优化机制，它将过滤操作移动到两表连接之前执行，并被应用在了第二个查询中。谓词下推不影响最终结果，但可以减少进入 `RIGHT JOIN` 操作进行连接的估计基数，因而更加高效。然而，由于谓词被下推，查询计划的结构发生了改变。因此，估计基数的计算方式与第一个查询不同，开发者认为这两个查询计划的估计基数不可比较[^7]。在清单 4 中，`FULL JOIN` 和 `RIGHT JOIN` 两个操作的估计基数都按上一步估计基数之和计算，而 `filter` 操作则按上一步估计基数的三分之一计算。第一个查询计划的估计基数计算为 $(2 + 4)/3 = 2$，而第二个查询计划的估计基数计算为 $4/3 + 2 = 3$。

**清单 4：结构不相似的查询计划示例，这也是我们将其排除出测试的原因。**

```sql
CREATE TABLE t0 (c0 INT);
CREATE TABLE t1 (c0 INT, c1 INT);
INSERT INTO t1 VALUES(1,2), (3,4), (5,6), (NULL, NULL);
INSERT INTO t0 VALUES(1), (2);
ANALYZE t0;
ANALYZE t1;

EXPLAIN SELECT * FROM t0 FULL JOIN t1 ON t1.c1 IN (t1.c1)
    WHERE CASE WHEN t1.rowid > 2 THEN false ELSE
    t1.c1=1 END; -- estimated rows: 2
EXPLAIN SELECT * FROM t0 RIGHT JOIN t1 ON t1.c1 IN (t1.c1)
    WHERE CASE WHEN t1.rowid > 2 THEN false ELSE
    t1.c1=1 END; -- estimated rows: 3
-----------------------------------------------------------------------
• filter                    • cross join(right)
|  estimated row:2          |  estimated row:3
|-• cross join(full)        |-• scan (t0)
   |  estimated row:6       |    estimated row:2
   |-• scan (t1)            |-• filter
   |    estimated row:4        |  estimated row:1
   |-• scan (t0)               |-• scan (t1)
        estimated row:2             estimated row:4
```

我们通过检查*结构相似性*（*structural similarity*）来识别具有可比性的估计基数。在查询计划 $P$ 中，节点 $N$ 的操作记为 $O_N$。假设 $N$ 有 $k$ 个子节点，记为 $C_1, C_2, \ldots, C_k$。该节点的扁平化操作序列是一个由拼接扁平化后的子节点所得到的数组： $\mathrm{flatten}(N) = [O_N, \mathrm{flatten}(C_1), \mathrm{flatten}(C_2) \ldots \mathrm{flatten}(C_k)]$。根节点的扁平化结果也记为 $\mathrm{flatten}(P)$。对于一对查询计划 $P_a$ 和 $P_b$，我们定义两者*结构相似*仅当 $\mathit{ED}(\mathrm{flatten}(P_a), \mathrm{flatten}(P_b)) \le 1$，其中 $\mathit{ED}$ 表示两个操作序列的编辑距离（edit distance）[34]——一种量化两个字符串不相似程度的常用方法。例如，在图 1 的查询计划中，操作序列分别为 `[cross join, scan, scan]` 和 `[cross join, filter, scan, scan]`。第一个序列只需插入一个 `filter` 即可编辑为第二个序列，反之亦然。这两个查询计划是结构相似的，因此我们验证*基数限制单调性*性质。如果它们在结构上不相似，我们则使用新的查询继续测试。该计算基于序列而非树，因为计算树的编辑距离已被证明是 NP-hard 问题 [50]。

### 4.4 验证基数估计

最后，我们对从查询计划中提取出的估计基数验证*基数限制单调性*性质。如果原始查询的估计基数低于限制性更强的查询的估计基数，我们就将该查询对报告为一个问题。在图 1 中，原始查询的估计基数为 20，低于另一个受限查询的估计基数 60。这表明出现了出乎意料的结果，我们将两个查询一并报告给开发者。需要重申的是，我们将查询计划根操作的估计基数视为查询的估计基数，并忽略其他操作的估计基数。

## 5 评估

为了评估 *CERT* 通过估计基数发现性能问题的有效性和效率，我们在自动化 DBMS 测试工具 *SQLancer*[^8] 中实现了 *CERT*，并基于我们的原型 *SQLancer+CERT* 试图回答以下问题：

- **Q.1 有效性（Effectiveness）。** *CERT* 能否识别出此前未知的问题？
- **Q.2 历史缺陷（Historic Bugs）。** *CERT* 能否识别出历史性能问题？
- **Q.3 效率（Efficiency）。** 与现有最先进的方法相比，*CERT* 在准确率和效率方面表现如何？
- **Q.4 敏感性（Sensitivity）。** 表 2 中提出的哪些规则对发现问题做出了贡献？DBMS 在实践中是否遵守*基数限制单调性*性质？

*实现。* 我们复用了 *SQLancer* 及其基于规则的随机生成方法实现，用于生成查询和数据库状态。对于每张表，我们生成 100 条 `INSERT` 语句，并确保每张表至少包含一行。然后，将生成的查询和数据库状态传递给 *CERT*，以验证*基数限制单调性*性质。*CERT* 的核心逻辑针对每个 DBMS 仅用约 200 行 Java 代码实现，这表明其较低的实现开销可能使该方法得以广泛应用。我们使用模式匹配来提取操作和估计基数，并实现了动态规划（Dynamic Programming，DP）算法 [54] 来计算结构相似性。

*被测 DBMS。* 我们测试了与第 3 节所研究相同的三个 DBMS：MySQL、TiDB 和 CockroachDB。对于 Q1、Q3 和 Q4，我们使用了当时最新的可用开发版本（MySQL：8.0.31，TiDB：6.4.0，CockroachDB：22.2.0）。对于 Q3，为了尽量与 *AMOEBA* 进行更公平的对比，我们选择了历史版本 CockroachDB 20.2.19，即 *AMOEBA* [31] 所测试的版本。

*基线方法。* 据我们所知，目前尚无现有工作可直接应用于专门测试基数估计。最接近的相关工作是 *AMOEBA*，它用于发现查询优化器中的性能问题。我们没有考虑 *APOLLO* [21]，因为它只发现性能回归。确保与 *AMOEBA* 进行公平比较具有挑战性，因为两种方法无法直接对比。*AMOEBA* 验证语义等价查询是否表现出相似的性能特征，而 *CERT* 验证*基数限制单调性*性质。此外，两个工具支持的 DBMS 集合不同：*AMOEBA* 支持 CockroachDB 和 PostgreSQL，而 *CERT* 支持 CockroachDB、TiDB 和 MySQL。因此，我们在 Q3 中仅使用两个工具共同支持的 CockroachDB 进行对比。

*实验基础设施。* 所有实验均在一台配备 Intel(R) Core(TM) i7-9700 处理器（8 个物理核心，主频 3.00GHz）的台式计算机上进行。测试机运行 Ubuntu 20.04，配备 8 GB 内存，最高使用 8 个核心。我们为所有实验运行 10 次以获得统计显著性。

### Q.1 有效性

*方法。* 我们运行 *SQLancer+CERT* 以发现性能问题。每个自动生成的问题报告通常包含许多 SQL 语句，这使得开发者难以分析问题的根本原因。为了缓解这一问题并更好地展示这些问题的潜在原因，我们在向开发者报告之前采用增量调试（delta debugging）[65] 对测试用例进行最小化。最小化测试用例的步骤为：1）逐步移除测试用例中的部分 SQL 语句；2）确保*基数限制单调性*性质仍然被违反。在向开发者提交带有最小化测试用例的问题报告后，为避免重复问题，我们仅在认为后续问题具有唯一性时（例如由与先前问题不同的规则所识别）才继续提交。MySQL 拥有自己的问题跟踪系统，开发者会为已确认的问题添加 `Verified` 标签。TiDB 和 CockroachDB 使用 GitHub 的问题跟踪器。TiDB 的开发者会分配影响版本和模块等标签；一旦分配了此类标签，我们就认为该问题为 `Confirmed`。CockroachDB 的开发者通常会直接回复是否计划修复该问题（我们将其归类为 `Fixed`），或该问题是否被视为误报。在某些情况下，他们会添加 `Backlogged` 标签，表示将来会调查此问题。根据历史报告，我们观察到在所有 DBMS 中，开发者通常会直接拒绝重复的问题报告。

*结果。* 表 3 展示了 *CERT* 在三个被测 DBMS 中发现的独立问题。*Bug ID* 列显示相应缺陷跟踪器中的缺陷编号。*Version* 列显示我们发现对应问题时的 DBMS 版本或 git commit。*Rules* 列显示识别出该问题的规则。总体而言，我们报告了 13 个关于出乎意料的估计基数的独立问题。其中 9 个问题在三天内获得了开发者确认，2 个问题在一周内获得修复，2 个问题被列入待办（backlogged）。没有产生任何误报。我们推测许多已确认的缺陷仍未修复，原因在于：1）修复性能问题需要全面权衡，通常耗费大量时间；2）性能问题的优先级可能低于其他问题（例如会导致查询计算出错误结果的正确性缺陷）。在全部 13 个独立问题中，我们在 CockroachDB 中发现的唯一已知问题自首次被发现以来已被积压了约 10 个月，而我们的测试用例清晰地展示了该问题的根本原因，使开发者得以迅速修复它。除已报告的问题外，*CERT* 持续每分钟生成超过 10 份问题报告。为避免给开发者增加负担（因为判断这些报告的唯一性具有挑战性），我们没有将额外的触发缺陷的测试用例报告给开发者。因此，我们相信 *CERT* 未来能够帮助识别更多性能问题。总体而言，所有问题都暴露在不同的 SQL 子句和谓词中，这可能意味着被测 DBMS 之间不存在共性问题。下面我们给出两个最小化测试用例示例，以解释我们发现的问题。

**表 3：*CERT* 发现的问题。红色删除线文本表示被移除的内容，绿色文本表示新增的内容。**（注：此处分别以删除线和粗体对应原文中的红色删除线和绿色高亮。）

| DBMS | Bug ID | Version | Rules | 对查询的修改（Modifications to the query） | 状态（Status） |
| :--- | :--- | :--- | :--- | :--- | :--- |
| MySQL | 108833 | 8.0.31 | 9 | `...` **`WHERE t0.c0 > t0.c1`** `...` | Verified |
| MySQL | 108851 | 8.0.31 | 9 | `...` **`WHERE t1.c1 BETWEEN (SELECT 1 WHERE FALSE) AND (t1.c0)`** `...` | Verified |
| MySQL | 108852 | 8.0.31 | 6 | `...` **`DISTINCT`** `...` | Verified |
| TiDB | 38319 | 51a6684f | 11 | `...WHERE (TRUE)` ~~`OR(TO_BASE64(t0.c0))`~~ `...` | Confirmed |
| TiDB | 38747 | 3ef8352a | 7 | `...` **`GROUP BY t0.c0`** `...` | Confirmed |
| TiDB | 38479 | 3ef8352a | 3 & 5 | `...` ~~`CROSS`~~ **`LEFT`** `JOIN...` | Confirmed |
| TiDB | 38482 | 3ef8352a | 8 | `...` **`HAVING (t1.c0)REGEXP(NULL)`** `...` | Confirmed |
| TiDB | 38665 | 6c55faf0 | 2 | `...` ~~`RIGHT`~~ **`INNER`** `JOIN...` | Confirmed |
| TiDB | 38721 | 6c55faf0 | 9 | `...` **`WHERE v0.c2`** `...` | Confirmed |
| CockroachDB | 88455 | 7cde315d | 1 | `...` ~~`LEFT`~~ **`INNER`** `JOIN...` | Fixed |
| CockroachDB | 89161 | f188d21d | 11 | `...WHERE (t0.c0 IS NOT NULL)` ~~`OR (1 < ALL (t0.c0 & t0.c0))`~~ `...` | Fixed (Known) |
| CockroachDB | 89462 | 81586f62 | 8 | `...` **`HAVING (t1.c0 ::CHAR) = 'a'`** `...` | Backlogged |
| CockroachDB | 90113 | fbfb71b9 | 2 | `...` ~~`RIGHT`~~ **`INNER`** `JOIN...` | Backlogged |

*由规则 6 识别出的问题 #108852。* 清单 5 展示了一个在 MySQL 中暴露问题 #108852 的测试用例。表 2 中将 `ALL` 替换为 `DISTINCT` 的规则 6 暴露了该问题。在清单 5 中，第 5 行的第一个查询获取包含重复行在内的所有行，而第 6 行的第二个查询排除了重复行，因此第二个查询的基数不应大于第一个查询的基数。然而，第二个查询的估计基数却大于第一个查询，这是出乎意料的。假设带有 `ALL` 的查询 $q$ 是另一个带有 `DISTINCT` 的查询 $Q$ 的子查询，这一问题会影响是否应将 `DISTINCT` 下推到 $q$ 的执行中，从而影响旨在从 $q$ 获取最少行数的查询计划的高效性。我们在报告该问题仅三小时后，MySQL 开发者就确认了这一问题。

**清单 5：规则 6 将 `ALL` 替换为 `DISTINCT`，从而在 MySQL 中识别出 #108852。**

```sql
CREATE TABLE t0(c0 INT, c1 INT UNIQUE);
INSERT INTO t0 VALUES(-1, NULL),(1, 2),(NULL, NULL),(3,
    4);
ANALYZE TABLE t0 UPDATE HISTOGRAM ON c0, c1;

EXPLAIN SELECT ALL t0.c0 FROM t0 WHERE t0.c1; --
    estimated rows: 3
EXPLAIN SELECT DISTINCT t0.c0 FROM t0 WHERE t0.c1; --
    estimated rows: 4
```

*由规则 11 识别出的问题 #89161。* 清单 6 展示了一个通过规则 11（移除 `OR` 表达式的任一操作数）在 CockroachDB 中暴露问题 #89161 的测试用例。第二个查询 `WHERE` 子句中的谓词 `(t0.c0 IS NOT NULL)` 获取的行数不应多于第一个查询中的谓词 `(t0.c0 IS NOT NULL)OR (1 < ALL (t0.c0, t0.c0))`。然而，第二个查询的估计基数却大于第一个查询的估计基数，这是出乎意料的。该问题由处理 `OR` 子句的错误逻辑引起。在 CockroachDB 中，给定谓词 `A` 和 `B`，谓词 `A OR B` 的估计基数按如下公式计算： $P(A\ \mathit{OR}\ B) = P(A) + P(B) - P(A\ \mathit{AND}\ B)$。然而，当 `A` 和 `B` 依赖于同一张表或同一列时，估计基数就会出现异常。我们通过表 2 中的规则 11 发现了这一问题。尽管该问题是已知问题，但自首次被发现以来已被积压了约 10 个月。在我们报告测试用例三天后，开发者便在其 git 仓库中提交了一个 pull request 来修复它。

**清单 6：规则 11 移除 `OR` 表达式的任一操作数，从而在 CockroachDB 中识别出 #89161。**

```sql
CREATE TABLE t0 (c0 INT);
INSERT INTO t0 VALUES (1), (2), (3), (4), (5), (6), (7),
    (8), (9), (10);
ANALYZE t0;

EXPLAIN SELECT t0.c0 FROM t0 WHERE
    (t0.c0 IS NOT NULL) OR (1 < ALL (t0.c0, t0.c0)); --
    estimated rows: 3
EXPLAIN SELECT t0.c0 FROM t0 WHERE (t0.c0 IS NOT NULL); --
    estimated rows: 10
```

**清单 7：修复我们发现的问题 #88455 和 #89161 所带来的性能提升。**

```sql
CREATE TABLE t0 (c0 INT);
CREATE TABLE t1 (c0 INT);
CREATE TABLE t2 (c0 INT);
INSERT INTO t0 SELECT * FROM generate_series(1,1000);
INSERT INTO t1 SELECT * FROM generate_series(1001,2000);
INSERT INTO t2 SELECT * FROM generate_series(1,333100);
ANALYZE t0;
ANALYZE t1;
ANALYZE t2;

SELECT COUNT(*) FROM t0 LEFT OUTER JOIN t1 ON t0.c0<1 OR
    t0.c0>1 FULL JOIN t2 ON t0.c0=t2.c0; -- 399ms →
    321ms
SELECT COUNT(*) FROM t0 LEFT JOIN t1 ON t0.c0>0 WHERE
    (t0.c0 IS NOT NULL) OR (1 < ALL(t0.c0, t0.c0)); --
    131ms → 109ms
```

*性能分析。* 为了调查我们发现的问题在多大程度上影响性能，我们在清单 7 所示的涉及多表连接的测试用例上，评估了已修复问题 #88455 和 #89161 的查询性能。我们无法考虑尚未修复的问题，因为目前尚不清楚如何确定其潜在加速比。我们分别在 #88455 和 #89161 修复前后执行了第 12 行和第 13 行（译注：清单 7 共 12 行，这两条查询实际位于第 11 行和第 12 行）中的两个查询。将每条查询各执行十次后，我们发现这两项修复分别使性能平均提升了 20% 和 17%。这一提升归功于更准确的估计基数，从而使优化器能够选择更优的连接顺序。

> 使用 *CERT*，我们在 MySQL、TiDB 和 CockroachDB 中发现了 13 个独立问题。已完成的修复使查询性能平均提升了 19%。

### Q.2 历史缺陷

*方法。* 为了评估*基数限制单调性*是否具有足够的通用性，能够识别出我们在表 1 中发现的既往性能问题，我们尝试使用 *CERT* 来识别所有三个修复后估计基数发生变化的既往性能问题，即问题 #61631、#56714 和 #9067。具体而言，基于问题报告中的查询，我们遵循图 1 中的步骤 ② 随机构造了 10,000 对查询。然后，我们检查是否存在任意查询对在修复前违反*基数限制单调性*，而在修复后遵守*基数限制单调性*。如果存在且两个查询计划在结构上相似，我们就得出结论：*基数限制单调性*本可以识别出该性能问题。

*结果。* 所有三个由基数估计引起的既往性能问题都可以被 *CERT* 发现。例如，考虑清单 3 中的性能问题 #56714，清单 8 展示了 *CERT* 为识别该性能问题而生成的一对查询。与第一个查询相比，第二个查询增加了一个 `WHERE` 子句，因此第二个查询的估计基数不应大于第一个查询。然而，由于未能正确使用列 `b` 上的索引，第二个查询扫描了所有行并具有更高的估计基数。修复后，第二个查询的估计基数降为 1。

**清单 8：问题 #56714 违反了基数限制单调性。**

```sql
...
EXPLAIN SELECT MAX(a) FROM test; -- estimated rows: 1
EXPLAIN SELECT MAX(a) FROM test WHERE b=0; -- estimated
    rows: 500190
```

> *基数限制单调性*能够识别出由基数估计引起的历史性能问题。

### Q.3 效率

*准确率。* 我们评估了 *CERT* 在已确认问题方面的准确率是否高于 *AMOEBA*。我们之所以评估这一方面，是基于如下观察：*AMOEBA* 报告的缺陷中大约有六分之五是误报。高误报率会显著限制自动化测试技术的实用性。需要重申的是，由于 *CERT* 和 *AMOEBA* 发现的是影响性能的不同类型问题，进行公平对比颇具挑战性。

**表 4：全部（All）以及已确认或已修复（C/F）独立性能问题的数量。**

| DBMS | *CERT* All | *CERT* C/F | *CERT* % | *AMOEBA* All | *AMOEBA* C/F | *AMOEBA* % |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| MySQL | 3 | 3 | 100% | - | - | - |
| TiDB | 6 | 6 | 100% | - | - | - |
| CockroachDB | 4 | 2 | 50% | 25 | 6 | 24% |
| **合计（Sum:）** | **13** | **11** | **85%** | **25** | **6** | **24%** |

*结果。* 表 4 展示了 *CERT* 和 *AMOEBA* 所发现的全部以及已确认/已修复独立性能问题的数量。*AMOEBA* 的作者在 CockroachDB 中报告了 25 个问题，但只有 6 个问题（准确率 24%）获得了开发者的确认或修复。相比之下，对于 *CERT*，CockroachDB 中有 50% 的问题、MySQL 和 TiDB 中有 100% 的问题获得了确认或修复。在 CockroachDB 上，*CERT* 发现的性能问题数量少于 *AMOEBA*，这是因为我们为避免重复报告并未上报所有发现的问题。总体而言，这些结果表明 *CERT* 具有很高的准确率，是一种发现相关性能问题的实用技术。尽管取得了这些令人鼓舞的结果，但从概念层面上讲，与 *AMOEBA* 类似，我们无法确保所有发现的问题都会被开发者视为性能问题。

*吞吐量。* 我们评估了 *CERT* 是否比 *AMOEBA* 具有更高的测试吞吐量。最先进的基准测试和方法（例如 TPC-H [33]、*AMOEBA* [31] 和 *APOLLO* [21]）需要执行查询，这导致吞吐量相对较低。因此，我们预期 *CERT* 每秒能够验证更多的查询。为了评估这一点，我们测定了 *SQLancer+CERT* 和 *AMOEBA* 在一小时内平均每秒处理的测试用例数。

*结果。* 在 CockroachDB 中，在 10 次运行、每次一小时的平均值下，*CERT* 每秒验证 714.54 个测试用例，而 *AMOEBA* 每秒仅测试 1.85 个测试用例。这意味着相比 *AMOEBA* 有 386 倍的性能提升。需要重申的是，吞吐量结果不能直接比较，因为不同方法发现的问题类型不同。此外，*CERT* 不受性能波动的影响，因为估计基数不受执行时间影响。因此，*CERT* 在不同的硬件和网络环境中都能产生相同的结果。

> 在一小时和 10 次运行的平均值下，*SQLancer+CERT* 验证的测试用例数量是 *AMOEBA* 的 386 倍，且准确率是 *AMOEBA* 的两倍以上。

### Q.4 敏感性

*规则的敏感性。* 我们评估了表 2 中提出的哪些规则对发现表 3 中的问题做出了贡献。具体而言，我们记录了应用于我们所报告的触发缺陷测试用例的规则。我们考察的是已报告的触发缺陷测试用例，而非所有测试用例——回想 *SQLancer+CERT* 在运行时仍会持续报告违反情况——因为基于开发者的判定，我们预期已报告的问题是唯一的。表 3 显示了应用于相应触发缺陷测试用例的规则。总体而言，12 条规则中有 9 条至少发现了一个问题。向 `WHERE` 子句添加谓词的规则 9 发现的问题最多，共有 3 个。我们认为这是因为 `WHERE` 子句中的谓词变化幅度很大、形式多样，从而更有可能暴露问题。规则 4、10 和 12 未发现任何问题。规则 4 应用于 `JOIN` 子句，而在该子句中其他规则已经发现了若干问题。类似地，我们认为通过 `AND` 运算符限制 `WHERE` 子句的规则 10，在应用于 `WHERE` 子句的其他规则所发现的问题修复后，将能够发现问题。规则 12 应用于 `LIMIT` 子句，该子句只是简单地返回至多由其参数指定的行数。我们认为 `LIMIT` 的简单性解释了为何我们在其处理中未发现任何问题。

**表 5：在 10 次运行和一小时内，所有查询的平均数量（Queries）、违反*基数限制单调性*的查询数量（Violations），以及违反该性质的查询百分比（%）的几何平均值。**

| DBMS | Queries (#) | Violations (#) | Violations (%) |
| :--- | ---: | ---: | ---: |
| MySQL | 6,371,222 | 30,841 | 0.28% |
| TiDB | 2,895,203 | 8,108 | 0.27% |
| CockroachDB | 1,306,807 | 661 | 0.05% |
| **平均（Average:）** | | | **0.2%** |

*基数限制单调性的敏感性。* 我们预期任何对*基数限制单调性*性质的违反都表明存在潜在问题。为了更彻底地评估我们的假设，我们检查了在所有被测查询中有多少查询违反了*基数限制单调性*性质。如果只有一小部分查询违反它，说明 DBMS 在很大程度上遵守*基数限制单调性*性质，且任何违反都值得进一步调查。否则，该性质对开发者而言可能没有意义。表 5 展示了在 10 次运行、每次一小时的实验中，所有查询的平均数量、违反*基数限制单调性*性质的查询数量，以及违反该性质的查询百分比的几何平均值。总体而言，所有生成查询中仅有 0.2% 违反了*基数限制单调性*性质。MySQL、TiDB 和 CockroachDB 这三个 DBMS 表现出相似的*基数限制单调性*违反率。这些结果表明 DBMS 通常遵守*基数限制单调性*性质，因为超过 99.5% 的生成查询并未违反它。

## 6 讨论

我们讨论关于 *CERT* 设计、特性以及评估结果的一些关键考量。

*评估性能收益。* 在实践中测量修复 *CERT* 所报告问题能够带来的整体性能收益具有挑战性。一个问题在于，测量整体性能影响可能具有误导性，因为查询优化器中的许多其他组件同样会影响性能。例如，关于 Join Order Benchmark [26] 的研究表明，由于其他组件存在问题，一个更差的基数估计器反而可能带来更好的性能。此外，有 9 个问题虽已获确认但尚未修复。由于缺乏解决底层问题的领域知识，我们无法确定修复这些问题会带来多大的性能收益。

*通用性。* 尽管我们在本工作中聚焦于重要的 SQL 子句，但表 2 中展示的 12 条规则并不全面。它们可以扩展以覆盖窗口函数等其他多种特性。此外，*基数限制单调性*性质也可能适用于传统关系数据模型之外的其他类型数据模型。例如，图数据库管理系统 Neo4J 也使用类似于查询计划的概念——称为执行计划（execution plans）——以及基数估计[^9]（执行计划中的 `EstimatedRows` 字段）。它的查询优化同样依赖基数估计，我们预期其也遵守*基数限制单调性*性质。未来仍需开展更多工作，以探索其他 DBMS 中的*基数限制单调性*。

*有效性威胁。* 我们的评估结果面临潜在的有效性威胁。第一项担忧是内部有效性（internal validity），即结果将系统误差降至最低的程度。*CERT* 验证的是由 *SQLancer* 随机生成的测试用例，这一随机过程可能限制结果的可复现性。为缓解该风险，我们将所有实验重复了 10 次以获得统计显著性。另一项担忧是外部有效性（external validity），即结果能够推广至其他 DBMS 的程度。我们选择了涵盖不同目标定位（社区开发：MySQL；公司支持：TiDB 和 CockroachDB）和实现语言（C/C++：MySQL；Go：TiDB 和 CockroachDB）的多种类型 DBMS。这些 DBMS 在既往研究中也得到了广泛使用 [30, 43, 44]。鉴于各 DBMS 提供了相似的功能和特性，我们有信心我们的结果能够推广到许多 DBMS。最后一项担忧是构念有效性（construct validity），即评估准确衡量预期目标的程度。*CERT* 发现了 13 个独立性能问题，但只有 2 个问题已获修复，这带来了一种威胁：开发者未来可能不会修复其余问题，或认为它们不够重要。为应对这一威胁，我们与 TiDB 开发者进行了沟通，他们告知我们计划修复这些问题，并表示有兴趣使用 *SQLancer+CERT*。

## 7 相关工作

*自动化性能问题测试。* 最相关的研究方向是自动发现 DBMS 中的性能问题。Jung 等人提出了 *APOLLO* [21]，它比较同一查询在数据库系统两个版本上的执行时间以发现性能回归缺陷。Liu 等人提出了 *AMOEBA* [31]，它比较一对语义等价查询的执行时间以识别出乎意料的速度下降。相比之下，*CERT* 专门测试对查询优化最为关键的基数估计 [26]。因此，我们相信 *CERT* 发现的问题可能与 DBMS 性能最为相关。与这些工作不同，*CERT* 仅检查查询计划而避免执行查询，从而实现了更高的吞吐量，并使方法对难以预料的性能波动具有鲁棒性。

*性能基准测试。* 对 DBMS 进行基准测试是识别性能回归以及在一组基准上持续提升 DBMS 性能的常见做法。*TPC-H* [33] 和 *TPC-DS* [51] 是最流行的基准测试，被视为行业标准。Boncz 等人研究并识别出了 TPC-H 基准的 28 个“瓶颈点”（chokepoints，即优化挑战）[4]。Poess 等人修改并分析了 TPC-DS 基准 [38]，用于衡量基于 SQL 的大数据系统。Karimov 等人提出了面向流数据处理系统的基准测试 [22]。Boncz 等人提出了改进版 TPC-H 基准 *JCC-H* [3]，它引入了跨连接相关性（Join-Crossing-Correlations，JCC），用于评估一张表中的数据影响涉及其他表数据的操作行为的场景。Leis 等人提出了 *Join Order Benchmark (JOB)* [26]，它采用更复杂的连接顺序。Raasveldt 等人描述了 DBMS 基准测试中的常见陷阱，并展示了它们如何影响 DBMS 的性能 [40]。*CERT* 与基准测试互为补充：基准测试关注被认为与用户相关的工作负载，而 *CERT* 即使在先前未见过的工作负载上也能从基数估计的视角发现性能问题。

*DBMS 测试。* 除了测试 DBMS 的性能外，已有研究提出了自动化测试方法来发现其他类型的缺陷。许多模糊测试工作致力于发现安全相关缺陷，例如内存错误。SQLSmith [53]、Griffin [14]、DynSQL [20] 和 ADUSA [31] 使用基于文法的方法生成测试用例以检测内存错误。受 AFL [52] 等灰盒模糊测试器启发，Squirrel [67] 使用代码覆盖率作为引导来发现内存错误。已有多种方法被提出用于发现 DBMS 中的逻辑缺陷。PQS [44]、NoREC [42] 和 TLP [43] 测试预言（oracles）用于检测 `SELECT` 语句实现中的逻辑缺陷。DQE [47] 用于检测 `UPDATE` 和 `INSERT` 语句中的逻辑缺陷。事务属性也同样得到了测试。Cobra [49] 使用形式化方法验证键值存储中执行的可串行化。Troc [9] 定义了一个用于检测事务过程中隔离性缺陷的测试预言。与发现逻辑缺陷和测试属性的测试方法类似，我们的核心贡献是一个新的测试预言，只不过它用于发现违反*基数限制单调性*性质的性能问题。

*基数估计。* 已有多种基数估计技术被提出。Han 等人 [17] 对各种基数估计方法进行了全面评估，下文我们介绍其中重要的方法。PostgreSQL [55] 和 MultiHist [39] 应用一维和多维直方图来估计基数。类似地，UniSample [27, 66] 和 WJSample [29] 使用基于采样的方法来估计基数。除了这些传统方法，基于机器学习的方法近来也备受关注。MSCN [23, 64]、LW-XGB [10] 和 UAE-Q [59] 分别使用深度神经网络、经典轻量级回归模型和深度自回归模型，学习将每条查询直接映射到其估计基数。此外，NeuroCard [63]、BayesCard [58]、DeepDB [19] 和 FSPN [60, 68] 利用深度自回归模型以及三种概率图模型 BN、SPN 和 FSPN 预测数据分布以进行基数估计。*CERT* 是一种黑盒技术，原则上可应用于任何基数估计器。然而，我们认为在基于学习的估计器中发现可修复的相关问题可能会颇具挑战性。

*蜕变测试（Metamorphic testing）。* 在概念层面上，*CERT* 可以归类为一种蜕变测试方法 [7, 8]，这是一种同时生成测试用例并验证结果的方法。蜕变测试利用系统的一个输入 $I$ 及其输出 $O$ 来推导新输入 $I'$（及输出 $O'$），并可为此提供一个测试预言，用于检查 $O$ 与 $O'$ 之间是否满足所谓的*蜕变关系*（*Metamorphic Relation*）。对于 *CERT* 而言， $I$ 对应于原始查询， $O$ 是估计基数， $I'$ 是受限查询， $O'$ 是其估计基数。我们所验证的蜕变关系正是*基数限制单调性*性质。蜕变测试已在多个领域得到成功应用 [8, 45]。如前所述，TLP [43] 和 NoREC [42] 也是提出用于测试 DBMS 的其他蜕变测试方法。

## 8 结论

我们提出了 *CERT*，一种在 DBMS 中从基数估计视角发现性能问题的新技术。我们的核心思想是：给定一个查询，推导出一个限制性更强的查询，并验证该限制是否反映在 DBMS 的估计基数中；我们将这一性质称为*基数限制单调性*。具体而言，我们验证原始查询的基数至少与限制性更强的查询一样高。我们的评估证明了该技术的有效性。在我们报告的 13 个独立问题中，2 个问题已获修复，9 个问题已获确认，2 个问题需要进一步调查。这些修复使查询性能平均提升了 19%。与其他性能问题测试方法不同，*CERT* 避免了执行查询，相比现有最先进的方法实现了 386 倍的加速。最后，它易于应用。DBMS 会将估计基数作为查询计划的一部分向用户公开；因此，*CERT* 是一种黑盒技术，即使测试者无法访问 DBMS 源代码，也无需任何修改即可应用。此外，由于不执行任何查询，*CERT* 对性能波动具有抗干扰能力。总体而言，我们相信 *CERT* 是面向 DBMS 开发者和测试者的一项实用技术，并希望该技术在实践中得到广泛采用。

## 9 数据可用性

我们的实现与实验数据已公开于 `https://zenodo.org/records/10476847`。

## 致谢

本研究得到新加坡国家研究基金会（National Research Foundation, Singapore）与新加坡网络安全局（Cyber Security Agency of Singapore）在国家网络安全研发计划（National Cybersecurity R&D Programme，Fuzz Testing `<NRF-NCR25-Fuzz-0001>`）下的资助。本材料中表达的任何观点、发现和结论或建议均为本文作者的观点，不代表新加坡国家研究基金会及新加坡网络安全局的立场。

[^1]: https://github.com/sqlancer/sqlancer/issues/822
[^2]: https://db-engines.com/en/ranking（截至 2023 年 3 月）。
[^3]: https://insights.stackoverflow.com/survey/2021#most-popular-technologies-database
[^4]: https://bugs.mysql.com/
[^5]: https://github.com/pingcap/tidb/issues
[^6]: https://github.com/cockroachdb/cockroach/issues
[^7]: https://github.com/cockroachdb/cockroach/issues/89060
[^8]: https://github.com/sqlancer/sqlancer/releases/tag/v2.0.0
[^9]: https://neo4j.com/docs/cypher-manual/current/execution-plans/#execution-plan-introduction

## 参考文献

- [1] Mert Akdere, Ugur Çetintemel, Matteo Riondato, Eli Upfal, and Stanley B. Zdonik. 2012. Learning-based Query Performance Modeling and Prediction. In *IEEE 28th International Conference on Data Engineering (ICDE 2012)*, Washington, DC, USA (Arlington, Virginia), 1-5 April, 2012, Anastasios Kementsietsidis and Marcos Antonio Vaz Salles (Eds.). IEEE Computer Society, 390–401. https://doi.org/10.1109/ICDE.2012.64
- [2] Thomas Bach, Artur Andrzejak, Changyun Seo, Christian Bierstedt, Christian Lemke, Daniel Ritter, Dongwon Hwang, Erda Sheshi, Felix Schabernack, Frank Renkes, Gordon Gaumnitz, Jakob Martens, Lars Hömke, Michael Felderer, Michael Rudolf, Neetha Jambigi, Norman May, Robin Joy, Ruben Scheja, Sascha Schwedes, Sebastian Seibel, Sebastian Seifert, Stefan Haas, Stephan Kraft, Thomas Kroll, Tobias Scheuer, and Wolfgang Lehner. 2022. Testing Very Large Database Management Systems: The Case of SAP HANA. *Datenbank-Spektrum* 22, 3 (2022), 195–215. https://doi.org/10.1007/s13222-022-00426-x
- [3] Peter A. Boncz, Angelos-Christos G. Anadiotis, and Steffen Kläbe. 2017. JCC-H: Adding Join Crossing Correlations with Skew to TPC-H. In *Performance Evaluation and Benchmarking for the Analytics Era - 9th TPC Technology Conference, TPCTC 2017, Munich, Germany, August 28, 2017, Revised Selected Papers* (*Lecture Notes in Computer Science*, Vol. 10661), Raghunath Nambiar and Meikel Poess (Eds.). Springer, 103–119. https://doi.org/10.1007/978-3-319-72401-0_8
- [4] Peter A. Boncz, Thomas Neumann, and Orri Erling. 2013. TPC-H Analyzed: Hidden Messages and Lessons Learned from an Influential Benchmark. In *Performance Characterization and Benchmarking - 5th TPC Technology Conference, TPCTC 2013, Trento, Italy, August 26, 2013, Revised Selected Papers* (*Lecture Notes in Computer Science*, Vol. 8391), Raghunath Nambiar and Meikel Poess (Eds.). Springer, 61–76. https://doi.org/10.1007/978-3-319-04936-6_5
- [5] Donald D. Chamberlin and Raymond F. Boyce. 1974. SEQUEL: A Structured English Query Language. In *Proceedings of 1974 ACM-SIGMOD Workshop on Data Description, Access and Control*, Ann Arbor, Michigan, USA, May 1-3, 1974, 2 Volumes, Gene Altshuler, Randall Rustin, and Bernard D. Plagman (Eds.). ACM, 249–264. https://doi.org/10.1145/800296.811515
- [6] Surajit Chaudhuri. 1998. An Overview of Query Optimization in Relational Systems. In *Proceedings of the Seventeenth ACM SIGACT-SIGMOD-SIGART Symposium on Principles of Database Systems*, June 1-3, 1998, Seattle, Washington, USA, Alberto O. Mendelzon and Jan Paredaens (Eds.). ACM Press, 34–43. https://doi.org/10.1145/275487.275492
- [7] Tsong Yueh Chen, S. C. Cheung, and Siu-Ming Yiu. 2020. Metamorphic Testing: A New Approach for Generating Next Test Cases. *CoRR* abs/2002.12543 (2020). arXiv:2002.12543 https://arxiv.org/abs/2002.12543
- [8] Tsong Yueh Chen, Fei-Ching Kuo, Huai Liu, Pak-Lok Poon, Dave Towey, T. H. Tse, and Zhi Quan Zhou. 2018. Metamorphic Testing: A Review of Challenges and Opportunities. *ACM Comput. Surv.* 51, 1 (2018), 4:1–4:27. https://doi.org/10.1145/3143561
- [9] Wensheng Dou, Ziyu Cui, Qianwang Dai, Jiansen Song, Dong Wang, Yu Gao, Wei Wang, Jun Wei, Lei Chen, Hanmo Wang, et al. 2023. Detecting isolation bugs via transaction oracle construction. In *Proceedings of International Conference on Software Engineering (ICSE)*.
- [10] Anshuman Dutt, Chi Wang, Azade Nazi, Srikanth Kandula, Vivek R. Narasayya, and Surajit Chaudhuri. 2019. Selectivity Estimation for Range Predicates using Lightweight Models. *Proc. VLDB Endow.* 12, 9 (2019), 1044–1057. https://doi.org/10.14778/3329772.3329780
- [11] Lukas Eder. 2022. Say NO to Venn Diagrams When Explaining JOINs. https://blog.jooq.org/say-no-to-venn-diagrams-when-explaining-joins/. Accessed: 2022-11-15.
- [12] Pit Fender and Guido Moerkotte. 2013. Counter Strike: Generic Top-Down Join Enumeration for Hypergraphs. *Proc. VLDB Endow.* 6, 14 (2013), 1822–1833. https://doi.org/10.14778/2556549.2556565
- [13] Pit Fender, Guido Moerkotte, Thomas Neumann, and Viktor Leis. 2012. Effective and Robust Pruning for Top-Down Join Enumeration Algorithms. In *IEEE 28th International Conference on Data Engineering (ICDE 2012)*, Washington, DC, USA (Arlington, Virginia), 1-5 April, 2012, Anastasios Kementsietsidis and Marcos Antonio Vaz Salles (Eds.). IEEE Computer Society, 414–425. https://doi.org/10.1109/ICDE.2012.27
- [14] Jingzhou Fu, Jie Liang, Zhiyong Wu, Mingzhe Wang, and Yu Jiang. 2022. Griffin : Grammar-Free DBMS Fuzzing. In *37th IEEE/ACM International Conference on Automated Software Engineering, ASE 2022*, Rochester, MI, USA, October 10-14, 2022. ACM, 49:1–49:12. https://doi.org/10.1145/3551349.3560431
- [15] Jana Giceva, Gustavo Alonso, Timothy Roscoe, and Tim Harris. 2014. Deployment of Query Plans on Multicores. *Proc. VLDB Endow.* 8, 3 (2014), 233–244. https://doi.org/10.14778/2735508.2735513
- [16] Goetz Graefe and Harumi A. Kuno. 2011. Modern B-tree techniques. In *Proceedings of the 27th International Conference on Data Engineering, ICDE 2011*, April 11-16, 2011, Hannover, Germany, Serge Abiteboul, Klemens Böhm, Christoph Koch, and Kian-Lee Tan (Eds.). IEEE Computer Society, 1370–1373. https://doi.org/10.1109/ICDE.2011.5767956
- [17] Yuxing Han, Ziniu Wu, Peizhi Wu, Rong Zhu, Jingyi Yang, Liang Wei Tan, Kai Zeng, Gao Cong, Yanzhao Qin, Andreas Pfadler, Zhengping Qian, Jingren Zhou, Jiangneng Li, and Bin Cui. 2021. Cardinality Estimation in DBMS: A Comprehensive Benchmark Evaluation. *Proc. VLDB Endow.* 15, 4 (2021), 752–765. https://doi.org/10.14778/3503585.3503586
- [18] Max Heimel, Martin Kiefer, and Volker Markl. 2015. Self-Tuning, GPU-Accelerated Kernel Density Models for Multidimensional Selectivity Estimation. In *Proceedings of the 2015 ACM SIGMOD International Conference on Management of Data*, Melbourne, Victoria, Australia, May 31 - June 4, 2015, Timos K. Sellis, Susan B. Davidson, and Zachary G. Ives (Eds.). ACM, 1477–1492. https://doi.org/10.1145/2723372.2749438
- [19] Benjamin Hilprecht, Andreas Schmidt, Moritz Kulessa, Alejandro Molina, Kristian Kersting, and Carsten Binnig. 2020. DeepDB: Learn from Data, not from Queries! *Proc. VLDB Endow.* 13, 7 (2020), 992–1005. https://doi.org/10.14778/3384345.3384349
- [20] Zu-Ming Jiang, Jia-Ju Bai, and Zhendong Su. 2023. DynSQL: Stateful Fuzzing for Database Management Systems with Complex and Valid SQL Query Generation. In *32st USENIX Security Symposium (USENIX Security 23)*.
- [21] Jinho Jung, Hong Hu, Joy Arulraj, Taesoo Kim, and Woon-Hak Kang. 2019. APOLLO: Automatic Detection and Diagnosis of Performance Regressions in Database Systems. *Proc. VLDB Endow.* 13, 1 (2019), 57–70. https://doi.org/10.14778/3357377.3357382
- [22] Jeyhun Karimov, Tilmann Rabl, Asterios Katsifodimos, Roman Samarev, Henri Heiskanen, and Volker Markl. 2018. Benchmarking Distributed Stream Data Processing Systems. In *34th IEEE International Conference on Data Engineering, ICDE 2018*, Paris, France, April 16-19, 2018. IEEE Computer Society, 1507–1518. https://doi.org/10.1109/ICDE.2018.00169
- [23] Andreas Kipf, Thomas Kipf, Bernhard Radke, Viktor Leis, Peter A. Boncz, and Alfons Kemper. 2019. Learned Cardinalities: Estimating Correlated Joins with Deep Learning. In *9th Biennial Conference on Innovative Data Systems Research, CIDR 2019*, Asilomar, CA, USA, January 13-16, 2019, Online Proceedings. www.cidrdb.org. http://cidrdb.org/cidr2019/papers/p101-kipf-cidr19.pdf
- [24] Christoph Laaber, Joel Scheuner, and Philipp Leitner. 2019. Software microbenchmarking in the cloud. How bad is it really? *Empir. Softw. Eng.* 24, 4 (2019), 2469–2508. https://doi.org/10.1007/s10664-019-09681-1
- [25] Doug Laney et al. 2001. 3D data management: Controlling data volume, velocity and variety. *META group research note* 6, 70 (2001), 1.
- [26] Viktor Leis, Andrey Gubichev, Atanas Mirchev, Peter A. Boncz, Alfons Kemper, and Thomas Neumann. 2015. How Good Are Query Optimizers, Really? *Proc. VLDB Endow.* 9, 3 (2015), 204–215. https://doi.org/10.14778/2850583.2850594
- [27] Viktor Leis, Bernhard Radke, Andrey Gubichev, Alfons Kemper, and Thomas Neumann. 2017. Cardinality Estimation Done Right: Index-Based Join Sampling. In *8th Biennial Conference on Innovative Data Systems Research, CIDR 2017*, Chaminade, CA, USA, January 8-11, 2017, Online Proceedings. www.cidrdb.org. http://cidrdb.org/cidr2017/papers/p9-leis-cidr17.pdf
- [28] Alon Y. Levy, Inderpal Singh Mumick, and Yehoshua Sagiv. 1994. Query Optimization by Predicate Move-Around. In *VLDB’94, Proceedings of 20th International Conference on Very Large Data Bases*, September 12-15, 1994, Santiago de Chile, Chile, Jorge B. Bocca, Matthias Jarke, and Carlo Zaniolo (Eds.). Morgan Kaufmann, 96–107. http://www.vldb.org/conf/1994/P096.PDF
- [29] Feifei Li, Bin Wu, Ke Yi, and Zhuoyue Zhao. 2016. Wander Join: Online Aggregation via Random Walks. In *Proceedings of the 2016 International Conference on Management of Data, SIGMOD Conference 2016*, San Francisco, CA, USA, June 26 - July 01, 2016, Fatma Özcan, Georgia Koutrika, and Sam Madden (Eds.). ACM, 615–629. https://doi.org/10.1145/2882903.2915235
- [30] Yu Liang, Song Liu, and Hong Hu. 2022. Detecting Logical Bugs of DBMS with Coverage-based Guidance. In *31st USENIX Security Symposium, USENIX Security 2022*, Boston, MA, USA, August 10-12, 2022, Kevin R. B. Butler and Kurt Thomas (Eds.). USENIX Association, 4309–4326. https://www.usenix.org/conference/usenixsecurity22/presentation/liang
- [31] Xinyu Liu, Qi Zhou, Joy Arulraj, and Alessandro Orso. 2022. Automatic Detection of Performance Bugs in Database Systems using Equivalent Queries. In *44th IEEE/ACM 44th International Conference on Software Engineering, ICSE 2022*, Pittsburgh, PA, USA, May 25-27, 2022. ACM, 225–236. https://doi.org/10.1145/3510003.3510093
- [32] Todd Mytkowicz, Amer Diwan, Matthias Hauswirth, and Peter F. Sweeney. 2009. Producing wrong data without doing anything obviously wrong!. In *Proceedings of the 14th International Conference on Architectural Support for Programming Languages and Operating Systems, ASPLOS 2009*, Washington, DC, USA, March 7-11, 2009, Mary Lou Soffa and Mary Jane Irwin (Eds.). ACM, 265–276. https://doi.org/10.1145/1508244.1508275
- [33] Raghunath Othayoth Nambiar, Meikel Poess, Andrew Masland, H. Reza Taheri, Matthew Emmerton, Forrest Carman, and Michael Majdalany. 2012. TPC Benchmark Roadmap 2012. In *Selected Topics in Performance Evaluation and Benchmarking - 4th TPC Technology Conference, TPCTC 2012, Istanbul, Turkey, August 27, 2012, Revised Selected Papers* (*Lecture Notes in Computer Science*, Vol. 7755), Raghunath Othayoth Nambiar and Meikel Poess (Eds.). Springer, 1–20. https://doi.org/10.1007/978-3-642-36727-4_1
- [34] Gonzalo Navarro. 2001. A guided tour to approximate string matching. *ACM computing surveys (CSUR)* 33, 1 (2001), 31–88.
- [35] Thomas Neumann. 2009. Query simplification: graceful degradation for join-order optimization. In *Proceedings of the ACM SIGMOD International Conference on Management of Data, SIGMOD 2009*, Providence, Rhode Island, USA, June 29 - July 2, 2009, Ugur Çetintemel, Stanley B. Zdonik, Donald Kossmann, and Nesime Tatbul (Eds.). ACM, 403–414. https://doi.org/10.1145/1559845.1559889
- [36] Richard E. Pattis. 1994. Teaching EBNF first in CS 1. In *Proceedings of the 25th SIGCSE Technical Symposium on Computer Science Education, SIGCSE 1994*, Phoenix, Arizona, USA, March 10-12, 1994, Robert Beck and Don Goelman (Eds.). ACM, 300–303. https://doi.org/10.1145/191029.191155
- [37] Johns Paul, Jiong He, and Bingsheng He. 2016. GPL: A GPU-based Pipelined Query Processing Engine. In *Proceedings of the 2016 International Conference on Management of Data, SIGMOD Conference 2016*, San Francisco, CA, USA, June 26 - July 01, 2016, Fatma Özcan, Georgia Koutrika, and Sam Madden (Eds.). ACM, 1935–1950. https://doi.org/10.1145/2882903.2915224
- [38] Meikel Poess, Tilmann Rabl, and Hans-Arno Jacobsen. 2017. Analysis of TPC-DS: the first standard benchmark for SQL-based big data systems. In *Proceedings of the 2017 Symposium on Cloud Computing, SoCC 2017*, Santa Clara, CA, USA, September 24-27, 2017. ACM, 573–585. https://doi.org/10.1145/3127479.3128603
- [39] Viswanath Poosala and Yannis E. Ioannidis. 1997. Selectivity Estimation Without the Attribute Value Independence Assumption. In *VLDB’97, Proceedings of 23rd International Conference on Very Large Data Bases*, August 25-29, 1997, Athens, Greece, Matthias Jarke, Michael J. Carey, Klaus R. Dittrich, Frederick H. Lochovsky, Pericles Loucopoulos, and Manfred A. Jeusfeld (Eds.). Morgan Kaufmann, 486–495. http://www.vldb.org/conf/1997/P486.PDF
- [40] Mark Raasveldt, Pedro Holanda, Tim Gubner, and Hannes Mühleisen. 2018. Fair Benchmarking Considered Difficult: Common Pitfalls In Database Performance Testing. In *Proceedings of the 7th International Workshop on Testing Database Systems, DBTest@SIGMOD 2018*, Houston, TX, USA, June 15, 2018, Alexander Böhm and Tilmann Rabl (Eds.). ACM, 2:1–2:6. https://doi.org/10.1145/3209950.3209955
- [41] Kim-Thomas Rehmann, Changyun Seo, Dongwon Hwang, Binh Than Truong, Alexander Boehm, and Dong Hun Lee. 2016. Performance Monitoring in SAP HANA’s Continuous Integration Process. *SIGMETRICS Perform. Evaluation Rev.* 43, 4 (2016), 43–52. https://doi.org/10.1145/2897356.2897362
- [42] Manuel Rigger and Zhendong Su. 2020. Detecting optimization bugs in database engines via non-optimizing reference engine construction. In *ESEC/FSE ’20: 28th ACM Joint European Software Engineering Conference and Symposium on the Foundations of Software Engineering*, Virtual Event, USA, November 8-13, 2020, Prem Devanbu, Myra B. Cohen, and Thomas Zimmermann (Eds.). ACM, 1140–1152. https://doi.org/10.1145/3368089.3409710
- [43] Manuel Rigger and Zhendong Su. 2020. Finding bugs in database systems via query partitioning. *Proc. ACM Program. Lang.* 4, OOPSLA (2020), 211:1–211:30. https://doi.org/10.1145/3428279
- [44] Manuel Rigger and Zhendong Su. 2020. Testing Database Engines via Pivoted Query Synthesis. In *14th USENIX Symposium on Operating Systems Design and Implementation, OSDI 2020*, Virtual Event, November 4-6, 2020. USENIX Association, 667–682. https://www.usenix.org/conference/osdi20/presentation/rigger
- [45] Sergio Segura and Zhi Quan Zhou. 2018. Metamorphic testing 20 years later: a hands-on introduction. In *Proceedings of the 40th International Conference on Software Engineering: Companion Proceeedings, ICSE 2018*, Gothenburg, Sweden, May 27 - June 03, 2018, Michel Chaudron, Ivica Crnkovic, Marsha Chechik, and Mark Harman (Eds.). ACM, 538–539. https://doi.org/10.1145/3183440.3183468
- [46] Patricia G. Selinger, Morton M. Astrahan, Donald D. Chamberlin, Raymond A. Lorie, and Thomas G. Price. 1979. Access Path Selection in a Relational Database Management System. In *Proceedings of the 1979 ACM SIGMOD International Conference on Management of Data*, Boston, Massachusetts, USA, May 30 - June 1, Philip A. Bernstein (Ed.). ACM, 23–34. https://doi.org/10.1145/582095.582099
- [47] Jiansen Song, Wensheng Dou, Ziyu Cui, Qianwang Dai, Wei Wang, Jun Wei, Hua Zhong, and Tao Huang. 2023. Testing database systems via differential query execution. In *Proceedings of IEEE/ACM International Conference on Software Engineering (ICSE)*.
- [48] Michael Stonebraker, Sam Madden, and Pradeep Dubey. 2013. Intel "big data" science and technology center vision and execution plan. *SIGMOD Rec.* 42, 1 (2013), 44–49. https://doi.org/10.1145/2481528.2481537
- [49] Cheng Tan, Changgeng Zhao, Shuai Mu, and Michael Walfish. 2020. Cobra: Making Transactional Key-Value Stores Verifiably Serializable. In *14th USENIX Symposium on Operating Systems Design and Implementation, OSDI 2020*, Virtual Event, November 4-6, 2020. USENIX Association, 63–80. https://www.usenix.org/conference/osdi20/presentation/tan
- [50] Hélène Touzet. 2003. Tree edit distance with gaps. *Inf. Process. Lett.* 85, 3 (2003), 123–129. https://doi.org/10.1016/S0020-0190(02)00369-1
- [51] Website. 1988. TPC-DS Benchmark. https://www.tpc.org/tpcds/. Accessed: 2022-11-15.
- [52] Website. 2013. American Fuzzy Lop (AFL) Fuzzer. http://lcamtuf.coredump.cx/afl/technical_details.txt. Accessed: 2022-11-15.
- [53] Website. 2015. SQLsmith. https://github.com/anse1/sqlsmith. Accessed: 2022-11-15.
- [54] Website. 2020. Dynamic programming and edit distance. https://www.cs.jhu.edu/~langmea/resources/lecture_notes/dp_and_edit_dist.pdf. Accessed: 2022-11-15.
- [55] Website. 2022. PostgreSQL. https://www.postgresql.org/docs/current/row-estimation-examples.html. Accessed: 2022-11-15.
- [56] Website. 2022. What is Database. https://www.oracle.com/database/what-is-database. Accessed: 2022-11-15.
- [57] Wentao Wu, Yun Chi, Shenghuo Zhu, Jun’ichi Tatemura, Hakan Hacigümüs, and Jeffrey F. Naughton. 2013. Predicting query execution time: Are optimizer cost models really unusable?. In *29th IEEE International Conference on Data Engineering, ICDE 2013*, Brisbane, Australia, April 8-12, 2013, Christian S. Jensen, Christopher M. Jermaine, and Xiaofang Zhou (Eds.). IEEE Computer Society, 1081–1092. https://doi.org/10.1109/ICDE.2013.6544899
- [58] Ziniu Wu, Amir Shaikhha, Rong Zhu, Kai Zeng, Yuxing Han, and Jingren Zhou. 2020. BayesCard: Revitilizing Bayesian Frameworks for Cardinality Estimation. *arXiv preprint arXiv:2012.14743* (2020).
- [59] Ziniu Wu, Pei Yu, Peilun Yang, Rong Zhu, Yuxing Han, Yaliang Li, Defu Lian, Kai Zeng, and Jingren Zhou. 2022. A Unified Transferable Model for ML-Enhanced DBMS. In *12th Conference on Innovative Data Systems Research, CIDR 2022*, Chaminade, CA, USA, January 9-12, 2022. www.cidrdb.org. https://www.cidrdb.org/cidr2022/papers/p6-wu.pdf
- [60] Ziniu Wu, Rong Zhu, Andreas Pfadler, Yuxing Han, Jiangneng Li, Zhengping Qian, Kai Zeng, and Jingren Zhou. 2020. FSPN: A New Class of Probabilistic Graphical Model. *CoRR* abs/2011.09020 (2020). arXiv:2011.09020 https://arxiv.org/abs/2011.09020
- [61] Khaled Yagoub, Peter Belknap, Benoît Dageville, Karl Dias, Shantanu Joshi, and Hailing Yu. 2008. Oracle’s SQL Performance Analyzer. *IEEE Data Eng. Bull.* 31, 1 (2008), 51–58. http://sites.computer.org/debull/A08mar/yagoub.pdf
- [62] Jiaqi Yan, Qiuye Jin, Shrainik Jain, Stratis D. Viglas, and Allison W. Lee. 2018. Snowtrail: Testing with Production Queries on a Cloud Database. In *Proceedings of the 7th International Workshop on Testing Database Systems, DBTest@SIGMOD 2018*, Houston, TX, USA, June 15, 2018, Alexander Böhm and Tilmann Rabl (Eds.). ACM, 4:1–4:6. https://doi.org/10.1145/3209950.3209958
- [63] Zongheng Yang, Amog Kamsetty, Sifei Luan, Eric Liang, Yan Duan, Xi Chen, and Ion Stoica. 2020. NeuroCard: One Cardinality Estimator for All Tables. *Proc. VLDB Endow.* 14, 1 (2020), 61–73. https://doi.org/10.14778/3421424.3421432
- [64] Zongheng Yang, Eric Liang, Amog Kamsetty, Chenggang Wu, Yan Duan, Xi Chen, Pieter Abbeel, Joseph M. Hellerstein, Sanjay Krishnan, and Ion Stoica. 2019. Deep Unsupervised Cardinality Estimation. *Proc. VLDB Endow.* 13, 3 (2019), 279–292. https://doi.org/10.14778/3368289.3368294
- [65] Andreas Zeller. 2006. *Why programs fail - a guide to systematic debugging*. Elsevier.
- [66] Zhuoyue Zhao, Robert Christensen, Feifei Li, Xiao Hu, and Ke Yi. 2018. Random Sampling over Joins Revisited. In *Proceedings of the 2018 International Conference on Management of Data, SIGMOD Conference 2018*, Houston, TX, USA, June 10-15, 2018, Gautam Das, Christopher M. Jermaine, and Philip A. Bernstein (Eds.). ACM, 1525–1539. https://doi.org/10.1145/3183713.3183739
- [67] Rui Zhong, Yongheng Chen, Hong Hu, Hangfan Zhang, Wenke Lee, and Dinghao Wu. 2020. SQUIRREL: Testing Database Management Systems with Language Validity and Coverage Feedback. In *CCS ’20: 2020 ACM SIGSAC Conference on Computer and Communications Security*, Virtual Event, USA, November 9-13, 2020, Jay Ligatti, Xinming Ou, Jonathan Katz, and Giovanni Vigna (Eds.). ACM, 955–970. https://doi.org/10.1145/3372297.3417260
- [68] Rong Zhu, Ziniu Wu, Yuxing Han, Kai Zeng, Andreas Pfadler, Zhengping Qian, Jingren Zhou, and Bin Cui. 2021. FLAT: Fast, Lightweight and Accurate Method for Cardinality Estimation. *Proc. VLDB Endow.* 14, 9 (2021), 1489–1502. https://doi.org/10.14778/3461535.3461539
