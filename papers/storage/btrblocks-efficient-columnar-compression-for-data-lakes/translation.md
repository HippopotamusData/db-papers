---
paper_id: btrblocks-efficient-columnar-compression-for-data-lakes
title: "BtrBlocks: Efficient Columnar Compression for Data Lakes"
language: zh-CN
source: source.pdf
---

# BtrBlocks: Efficient Columnar Compression for Data Lakes（中文译文）

## 译者说明

本文依据同目录的 `source.pdf` 翻译。章节、图表、公式、算法、代码与参考文献按原文结构保留。

---

**作者与机构**

- **Maximilian Kuschewski**（`maximilian.kuschewski@tum.de`），慕尼黑工业大学（Technische Universität München）
- **David Sauerwein**（`david.sauerwein@fau.de`），埃尔朗根-纽伦堡弗里德里希-亚历山大大学（Friedrich-Alexander-Universität Erlangen-Nürnberg）
- **Adnan Alhomssi**（`adnan.alhomssi@fau.de`），埃尔朗根-纽伦堡弗里德里希-亚历山大大学（Friedrich-Alexander-Universität Erlangen-Nürnberg）
- **Viktor Leis**（`leis@in.tum.de`），慕尼黑工业大学（Technische Universität München）

**CCS 分类（CCS CONCEPTS）**

- 信息系统 → 数据压缩（Information systems → Data compression.）

**关键词（KEYWORDS）**

数据湖（data lake）、查询处理（query processing）、压缩（compression）、列式存储（columnar storage）

**ACM 引用格式（ACM Reference Format）**

Maximilian Kuschewski, David Sauerwein, Adnan Alhomssi, and Viktor Leis. 2023. BtrBlocks: Efficient Columnar Compression for Data Lakes. *Proc. ACM Manag. Data* 1, 2, Article 118 (June 2023), 14 pages. https://doi.org/10.1145/3589263（SIGMOD ’23，2023 年 6 月 18–23 日，美国西雅图）

---

## 摘要

数据分析正在向云端迁移，而数据正在向数据湖（data lake）迁移。数据湖驻留在 S3 等对象存储（blob storage）服务上，能够实现无缝的数据共享与系统互操作性。为支持这一目标，许多系统构建在 Apache Parquet 等开放存储格式之上。然而，这些格式并未针对远程访问的数据湖以及当今的高吞吐网络进行优化。低效的解压过程会使扫描受限于 CPU（CPU-bound），进而增加查询时间与成本。本文提出 BtrBlocks，一种专为数据湖设计的开放列式存储格式。BtrBlocks 采用一组轻量级编码方案，实现了快速、高效的解压以及高压缩比。

## 1 引言

**数据仓库正在向云端迁移。** 许多组织都在收集并分析日益庞大的数据集，而且这些数据越来越多地存储在 Amazon AWS、Microsoft Azure 和 Google Cloud 等公有云中。为分析这些数据集，客户使用云原生数据仓库系统，例如 Snowflake [29]、Databricks [25]、Amazon Redshift [34]、Microsoft Azure Synapse Analytics [23] 或 Google BigQuery [47, 48]。云数据仓库的另一大趋势是存算分离（disaggregation of storage and compute）：数据存储在 S3 等分布式云对象存储上，而计算能力可以按需弹性拉起。这一架构由 BigQuery 和 Snowflake 开创，甚至最初采用水平分区、无共享（shared-nothing）设计的系统（如 Redshift）也在向分离式存储演进 [24]。

**数据仓库可能成为专有数据陷阱。** 云原生数据仓库系统通过向量化执行（vectorized processing）[27] 或查询编译（compilation）[50] 针对分析型查询进行了优化，且所有系统都依赖压缩列式存储（compressed columnar storage）[21]，这已成为一项久经考验的成熟技术。默认情况下，大多数系统使用专有存储格式。专有格式的一大缺点在于，它们实际上将数据锁死在单一系统（或单一厂商的生态）中。用于机器学习或商业智能的非 SQL 分析系统往往必须先将数据从数据仓库中导出，这对大规模数据集而言不仅繁琐，而且低效且昂贵。这经常导致同一对象存储中留存多份不必要的数据副本——使存储成本成倍增加，也让数据变更变得困难。

**数据湖与开放存储格式。** 数据湖支持不同分析应用之间的互操作性，包括基于 SQL 的数据仓库以及复杂分析 [60]。其实现方式是将数据存储在 S3 等云对象存储上，并依托 Parquet 或 ORC 等可被任意分析系统访问的开放存储格式。既然数据湖的理念并不新颖，人们或许会疑惑为什么专有方案依然比开放数据湖更为普遍。我们认为这主要源于两个原因。第一，过去网络较慢，使得从对象存储访问数据湖相对缓慢。第二，与专有格式的“近亲”相比，Parquet 和 ORC 在扫描性能上既不够高效，在存储空间上也不够紧凑，因此它们往往需要与 Snappy [11] 或 Zstd [12] 等通用压缩方案结合使用。随着廉价的 100 Gbit 网络实例（例如 AWS 中的 c5n 或 c6gn）的到来，网络瓶颈已经得到解决；本文将着手攻克第二个问题。

**BtrBlocks。** 本文提出 BtrBlocks `[ˈbɛtɘɹblɒks]`，一种面向数据湖的开源列式存储格式。BtrBlocks 旨在通过低存储成本与*快速*解压来最小化整体工作负载成本。为了在真实世界数据上取得良好的压缩效果，我们结合了七种现有编码方案与一种全新编码方案；这些方案均具备快速的解压性能，且支持级联使用（例如先执行 RLE，再执行位打包 Bit-packing）。BtrBlocks 还包含一种用于决定对特定数据块采用何种编码的算法。图 1 将其扫描速度与成本和最常见的开放数据湖格式 Parquet 进行了对比。在来自 Public BI Benchmark 的 5 个最大真实世界数据集上，凭借卓越的解压性能，使用 BtrBlocks 的扫描速度比 Parquet 快 2.2×，成本低 1.8×。这使得 BtrBlocks 作为数据湖的原位（in situ）数据格式极具吸引力。

![图 1：在 Public BI Benchmark 的 5 个最大数据集上（c5n.18xlarge 实例）的 S3 扫描成本与吞吐量对比](assets/fig1-s3-scan-cost-throughput.png)

**图 1：在 5 个最大 Public BI Benchmark 数据集上（c5n.18xlarge）的 S3 扫描成本与吞吐量。** 横轴为 S3 扫描吞吐量（S3 Scan Throughput [gbps]），纵轴为每美元可完成的 S3 扫描次数（S3 Scans per Dollar），右侧竖线标注 c5n.18xlarge 实例的 S3 扫描上限（S3 scan limit on c5n.18xlarge）。

**相关工作与本文贡献。** 现有的压缩研究大多聚焦于针对整数的特定编码 [30, 31, 42, 61]，而针对字符串压缩 [26, 39] 和浮点数压缩 [46] 的研究则较为稀缺。此外，端到端设计——即一组互补的编码方案以及在其中进行决策的算法——也出人意料地匮乏。本文包含以下四项贡献：（1）基于一组经由实证筛选的压缩方案构建的面向关系数据的完整压缩设计，将在第 2 节介绍；（2）一种基于采样的算法，用于为任意数据片段选择最优压缩方案，将在第 3 节讨论；（3）一种名为*伪十进制编码（Pseudodecimal Encoding）*的新型浮点数编码方案，将在第 4 节阐述；（4）在第 6 节中基于 Public BI Benchmark（一组真实世界、异构且复杂的商业智能数据集）对 BtrBlocks 进行的全面评估。BtrBlocks 已开源，可访问 `https://github.com/maxi-k/btrblocks`。

## 2 背景

**概述。** 本节先介绍现有的开放数据湖格式，再阐述 BtrBlocks 中所使用的编码方案。

### 2.1 现有开放文件格式

**Parquet 与 ORC。** Apache Parquet 和 Apache ORC 是得到现代分析系统广泛支持的开源列式格式。与 BtrBlocks 及大多数列存数据库类似，它们采用基于块的列式压缩（block-based columnar compression）。两者相当相似，但由于 Parquet 应用更为广泛，本文以 Parquet 为主要讨论对象。

**Parquet 中的列编码。** Parquet 使用一组固定的编码方案对列进行编码，支持的编码包括游程编码（Run-length Encoding，RLE）、字典编码（Dictionary）、位打包（Bit-packing）以及差分编码（Delta Encoding）的若干变体 [13]。具体使用哪种编码，要么由用户指定，要么依据硬编码、与具体实现相关的规则来决定。在对多列的数据分块（chunk）完成编码后，Parquet 将结果打包为行组（rowgroup）。多个行组组合为一个 Parquet 文件，每个行组的元数据存储在文件尾（footer）中。

**元数据与统计信息。** 每个 Parquet 文件都包含元数据、统计信息和轻量级索引。尽管这些信息对查询处理非常重要，但我们认为将它们放在数据文件内部并不合适：人们希望在通过高延迟网络访问文件*之前*，就利用统计信息和索引对数据进行裁剪（prune）。因此，我们采取了不同的做法，将压缩与文件格式的其余部分解耦：BtrBlocks 仅生成大小可配置的压缩数据块。元数据、统计信息和索引完全正交，可以叠加在其上层或单独跟踪管理。

**额外的通用压缩。** Parquet 中可用的编码方案集合较小，其为各列选择编码方案的规则也较为简单粗暴。例如，默认的 C++ 实现只是尝试字典压缩，如果字典增长过大，就让数据保持未压缩状态 [3, 54]。因此，实践中获得的压缩比往往较低。为了弥补这一点，经过编码的 Parquet 列通常还会再套一层通用的重量级压缩方案。该方案是可配置的 [20]，可选项包括 Snappy、Brotli、Gzip、Zstd、LZ4、LZO 和 BZip2。本文展示了 Zstd 和 Snappy 的结果，二者代表了压缩效果与解压速度之间的两种不同权衡。在我们的实验中，LZ4 [14] 的表现与 Snappy 非常相似。

**更好的压缩方式。** 我们发现，在简单编码之上再叠加通用压缩方案会导致解压相当低效，因此我们避免使用它们。取而代之的是，BtrBlocks 扩展了 Parquet 所提供的轻量级编码集合；此外，它大幅改进了方案选择算法，并支持递归应用多种编码方案。

### 2.2 BtrBlocks 中使用的压缩方案

**组合快速编码。** BtrBlocks 的核心思想是将多种面向特定类型的高效编码方案组合起来，以覆盖不同的数据分布，从而在保持快速解压的同时实现高压缩比。表 1 列出了我们在 BtrBlocks 中使用的编码方案。BtrBlocks 压缩具有明确类型的列数据（整数、双精度浮点数以及变长字符串）。与许多现有格式 [8, 15, 26, 36, 38, 39, 53] 类似，它将每一列划分为固定大小的块（block），默认大小为 64,000 个条目。按块独立压缩使 BtrBlocks 能够根据每个块内的数据自适应调整压缩方案，从而应对变化的数据分布。分块也有利于并行化压缩与解压。BtrBlocks 建立在若干现有编码方案之上，下面简要介绍这些方案。

**表 1：BtrBlocks 中使用的编码方案**

| 方案（Scheme） | 参考文献（Reference） | 代码实现（Code） | 适用类型（Type） |
| --- | --- | --- | --- |
| RLE | — | our | all |
| One Value | — | our | all |
| Dictionary | — | our | all |
| Frequency | — | our | all |
| SIMD-FastPFOR | [42] | [1] | int |
| SIMD-FastBP128 | [42] | [1] | int |
| FSST | [26] | [2] | string |
| Roaring | [43] | [7] | bitmap |
| *Pseudodecimal* | *第 4 节（Section 4）* | *our* | *float* |

**RLE 与单值编码（One Value）。** 游程编码（Run-length Encoding，RLE）是一种无处不在的技术，用于压缩连续相等值的游程（run）。例如，不再存储游程 `{42, 42, 42}`，而是存储 `(42, 3)`。单值编码（One Value）则是针对每个块内仅含单一唯一值的列所做的特化。

**字典编码（Dictionary）。** 另一种简单但有效的方案是字典编码（Dictionary Encoding），它将输入中的不同值替换为（更短的）编码值（code），并通过查找结构（即字典）将每个编码值映射回原始的不同值。实现字典所用的数据结构取决于被编码的数据类型，例如定长值使用数组，变长值使用带偏移量（offset）的字符串池。在一些轻量级格式 [36] 中，字典往往是压缩字符串的唯一手段。

**频次编码（Frequency）。** 偏斜分布（skewed distribution）——即某些值比其余值常见得多——在真实世界数据集中并不少见。DB2 BLU [53] 提出了一种频次编码（Frequency Encoding），根据数据出现频率采用多种编码长度。例如，1 位编码可表示出现最频繁的 2 个值，3 位编码表示次频繁的 8 个值，依此类推 [53]。在 BtrBlocks 中，我们基于对真实世界数据的分析 [17] 对频次编码进行了适配：通常，一列中仅有一个占主导地位的高频值，而次高频值的出现频次呈指数级下降。我们针对这一情况进行优化，仅存储：（1）最高频值（top value），（2）标记哪些位置是该最高频值的位图（bitmap），以及（3）非最高频值的例外值（exception value）。

**FOR 与位打包（Bit-packing）。** 对于整数，参考帧编码（Frame of Reference，FOR）将每个值编码为相对于选定基准值的差值（delta）。例如，不再存储 `{105, 101, 113}`，我们可以选定基准值 `100` 并改存 `{5, 1, 13}`。这在与*位打包（Bit-packing）*结合时非常有用，位打包会截断多余的前导位。对上述示例序列应用 FOR 后，我们可以用每个值 4 位而非 8 位来对 `{5, 1, 13}` 进行位打包。然而，基础 FOR 方案在遇到离群值（outlier）时效果不佳：往示例序列中加入 `118` 会迫使我们对每个值至少使用 5 位。因此，补丁参考帧编码（Patched FOR，PFOR）将这些离群值作为例外单独存储，而对剩余数值维持较小的位宽 [61]。*SIMD-FastPFOR* 和 *SIMD-FastBP128* 建立在这一思想之上，并针对 SIMD 对算法和数据布局进行了专门优化 [42]。我们在 BtrBlocks 中直接使用了这些现有的高性能实现。

**FSST。** 真实世界中有很大一部分数据以字符串形式存储 [33, 49]。快速静态符号表（Fast Static Symbol Table，FSST）是一种轻量级字符串压缩方案 [26]。它用 1 字节编码替换频繁出现的、最长 8 字节的子串。这些编码记录在一个固定大小、包含 255 个条目的字典——即符号表（symbol table）——中。符号表不可变，供整个字符串块共享。解压过程非常简单，因而速度极快：FSST 将压缩输入中的编码作为符号表的索引，并将对应子串复制到输出中。压缩过程则更为复杂，因为 FSST 需要先找到一张好的符号表。BtrBlocks 既可以直接使用 FSST 压缩输入字符串，也可以在有利可图时将其应用于字典。

**使用 Roaring 位图存储 NULL。** BtrBlocks 使用 *Roaring 位图（Roaring Bitmap）*[43] 为每一列存储 NULL 值。Roaring 的思想是根据位（bit）的局部密度选用不同的数据结构，这使其在多种数据分布下都极为高效 [57]。BtrBlocks 通过一个针对现代硬件优化的开源 C++ 库来使用 Roaring 位图 [7, 44]。除了跟踪 NULL 值之外，我们还使用 Roaring 位图来跟踪频次编码等内部编码方案中的例外值。

**级联压缩（Cascading Compression）。** 在介绍 FOR + 位打包时，我们提到过将一种编码的输出再用另一种编码进行压缩以进一步缩减空间的思想。这一概念被称为*级联压缩（Cascading Compression）*[30]。Damme 等人 [31] 将多种编码方案划分为*逻辑（logical）*压缩方案与*物理（physical）*压缩方案，并研究了它们的组合效果。他们为整数压缩开发了一套灰盒代价模型，以解决为给定数据集选择合适方案的问题。然而，他们将范围局限于整数列以及至多两种算法的组合（单层级联）。我们提出了一种更通用的方法，既能处理多层级联，也涵盖了双精度浮点数与字符串。此外，我们的方案选择算法摒弃了代价模型，转而采用易于扩展的基于采样的方法。

![图 2：从列块中选取随机样本的示意图](assets/fig2-random-sample-block.png)

**图 2：从列块中选取随机样本。** 将列块划分为若干不重叠的部分（Part 0 至 Part 3），在每个部分内于随机位置（`rand()`）抽取长度为 64 的连续小游程，拼接后送入压缩器（`compress`）以估计压缩比。

## 3 方案选择与压缩

**方案选择算法。** 在第 2.2 节中，我们介绍了面向不同数据类型的编码方案。这些编码的效果强烈依赖于数据分布。因此，给定一组编码方案，我们需要一种算法来决定哪种编码对特定数据块最为有效。像 Parquet 那样采用简单的静态启发式规则——例如始终用字典编码字符串、始终对整数进行位打包——无法充分挖掘特定数据集的压缩潜力。另一种思路是依赖数据统计信息。对于 Data Blocks [36] 这类格式，仅需最小值、最大值和唯一值数量等少量统计信息，就足以在一小组简单编码（FOR、字典、单值）之间作出选择。但对于更复杂的编码，简单统计信息并不足够；而通用解法需要对每种编码都穷举压缩整块数据。即便编码方案数量适中，这种做法也会慢到不可接受——更不用说将级联纳入考虑后，搜索空间可能会呈指数级膨胀。

**挑战。** 选择编码的更好方法是使用采样（sampling）。要让采样行之有效，样本必须能捕获与压缩相关的数据集特征。例如，随机采样可能难以准确判断 RLE 是否有效；另一方面，简单地取前 $k$ 个元组又会导致严重有偏的样本。方案选择算法面临的另一项挑战是如何把级联考虑进去，即必须决定是否对已编码的数据再次进行编码。

**方案概览。** 在 BtrBlocks 中，我们在样本上测试每种编码方案，并选择表现最优的方案。正如第 3.1 节所述，我们的采样算法试图在保留相邻元组的局部性与准确代表整个数据范围之间寻找折中。第 3.2 节则阐述 BtrBlocks 如何将级联与基于采样的方案选择以递归方式整合在一起。给定一个待压缩的数据块，每一层递归都会执行以下步骤：

1. 收集关于该块的简单统计信息。
2. 基于这些统计信息，过滤掉不可行的编码方案。
3. 对每个可行的方案，使用从数据中抽取的样本估计其压缩比。
4. 选取观测压缩比最高的方案，并用其压缩整个数据块。
5. 如果压缩后的输出仍处于可压缩格式，则从第 1 步开始重复执行。

![图 3：BtrBlocks 递归应用的编码方案决策树](assets/fig3-encoding-decision-trees.png)

**图 3：我们递归应用的编码方案决策树。** 图中分别展示字符串（String）、双精度浮点数（Double）与整数（Integer）三类数据的编码决策树；绿色方框表示递归点（即可能进入下一层压缩步骤的类型输出），蓝色方框表示编码方案，浅灰方框表示不再递归的固定编码输出（如 FSST、Uncompressed、Roaring Bitmap）。

### 3.1 基于采样的压缩比估计

**选取样本。** 要为每个块选出最佳方案，样本必须具有数据代表性。核心权衡在于：既要保留数据中的空间局部性，又要捕获整个输入中唯一值的分布；与此同时，样本必须保持足够小，以压低方案选择的开销。如图 2 所示，我们提出在数据的若干不重叠*部分（parts）*内的随机位置选取多个小游程（runs）。对于大小为 64,000 个值的分块（chunk），我们选取 10 个游程、每个游程 64 个值，对应样本规模为数据量的 1%。我们发现该方法在压缩速度与估计质量之间取得了良好折中，并在第 6.3 节中对其进行了详细评估。

**估计压缩比。** BtrBlocks 首先在单次扫描中收集 $\mathit{min}$ 、 $\mathit{max}$ 、唯一值数量（unique count）以及平均游程长度（average run length）等统计信息。随后，它基于这些统计信息应用启发式规则排除不可行方案：例如，若平均游程长度小于 2 则排除 RLE，若至少 50% 的值是唯一的则排除频次编码。之后，BtrBlocks 使用每一种可行的编码方案压缩样本，以估计各方案的压缩比。

**性能。** 我们在真实世界数据上评估了这套采样与压缩比估计方法的性能。我们的选择算法仅占总压缩时间的 1.2%，同时能够准确估计哪种压缩方案最优。

### 3.2 级联压缩

**方案的递归应用。** 选定某个压缩算法后，其输出（或其部分输出）可以使用另一种方案继续压缩。图 3 展示了这一过程，其中的*递归点（recursion points）*标识了可能执行额外压缩步骤的位置。该额外步骤所用的*方案（scheme）*同样由我们的压缩比估计算法来选择。最大递归次数是压缩算法的一个参数，默认值为 3。一旦达到该递归深度，BtrBlocks 将数据保留为未压缩状态。

**级联压缩示例。** 以双精度浮点数输入 `[3.5, 3.5, 18, 18, 3.5, 3.5]` 为例，采样算法可能会判定 *RLE* 是一个很好的选择。这会产生两份输出：一个双精度值数组 `[3.5, 18, 3.5]` 和一个游程长度数组 `[2, 2, 2]`。BtrBlocks 会根据统计信息决定使用 *One Value* 压缩游程长度数组。值数组同样会经历级联压缩步骤；假设估计算法选择了*字典编码*，则会生成一个编码数组 `[0, 1, 0]` 和一个字典 `[3.5, 18]`。由于尚未达到最大递归深度，BtrBlocks 在最后一步可能会决定对编码数组应用 *FastBP128*。解压过程与之对称：每种方案都会记录它所级联到的下游方案，并按相反顺序应用对应的解压算法。

**代码示例。** 清单 1 展示了面向整数的完整级联压缩算法的一个切面，并以 RLE 作为示例。RLE 的*压缩比估计（ratio estimation）*方法会在方案不可行时提前终止，否则调用采样算法。所示的 RLE `compress` 方法片段体现了向方案选择算法发起的递归调用。在此例中有两次递归调用：一次针对值列表，一次针对游程长度列表。只要尚未达到最大递归深度，*方案选择（scheme picking）*算法就会简单地测试所有方案。

**清单 1：方案选择算法以及作为已实现方案示例的 RLE 的伪代码（Listing 1: Pseudocode of the scheme picking algorithm and RLE as an example for an implemented scheme）**

```cpp
struct RLEData {u8 val_scheme, cnt_scheme, data[]}
double RLE::estimateRatio (Stats& s)
    if(s.average_run_length < 2) return 0
    return estimateFromSamples(stats);
u32 RLE::compress (u32* src, u32 cnt,
                   u8* dst, u8 recur)
    RLEData& res = *((RLEStructure*)dst)
    vector<u32> values, counts
    ... // <- RLE algorithm, writing to vectors
    // cascading compression for values:
    Scheme val_casc = pickScheme(values.data(),
                                 cnt, res.data, recur-1)
    res.values_scheme = val_casc.scheme_code()
    u8* cnt_dst = res.data+val_casc.compress()
    // cascading compression for counts:
    Scheme cnt_casc = pickScheme(counts.data(),
                                 cnt, cnt_dst, recur-1)
    res.counts_scheme = cnt_casc.scheme_code()
    return cnt_dest+cnt_casc.compress()-dst
Scheme pickScheme (u32* src, u32 cnt,
                   u8* dst, u8 recur)
    if (!recur) return UNCOMPRESSED
    auto stats = genStats(src, cnt)
    auto scheme = UNCOMPRESSED; double min_cf = -1
    for (auto& sc : pool)
        double est = sc.estimateRatio(stats)
        if (est != 0 && est > min_cf)
            min_cf = est; scheme = sc
    return scheme
```

**编码方案池。** 由此得到的是一个通用、可扩展的级联压缩框架，可从任意编码方案池中选取方案。方案池强烈影响 BtrBlocks 的整体行为：方案越多，因为需要评估更多样本，压缩会变慢，但压缩比会提高；加入更重量级的方案也可能提高压缩比，但会拖慢解压。我们基于对 Public BI 数据集中多样化列的分析，选定了 BtrBlocks 中的方案集合。为了构建 BtrBlocks 所用的编码方案池，我们以迭代方式：（1）找出其压缩比劣于 Bzip2 等重量级方案的列，（2）分析这些数据中的模式，（3）加入契合这些模式的方案，以及（4）裁剪掉对压缩提升不够明显或拖慢解压速度的方案。最终得到的就是图 3 中展示的*方案（schemes）*列表。

## 4 伪十进制编码（Pseudodecimal Encoding）

**关系数据中的浮点数。** 先前关于关系数据库中浮点数压缩的研究非常稀缺。人们对浮点数压缩方案缺乏兴趣有其历史原因：关系系统通常将实数表示为 `Decimal` 或 `Numeric`，而它们在物理上可以作为整数存储。然而，随着向数据湖的迁移以及随后与非关系系统的集成，这一局面正在改变：例如，Tableau 的内部分析型 DBMS 将所有实数都编码为浮点数 [56]，而机器学习系统几乎完全依赖浮点数。

**伪十进制编码。** 尽管图 3 中展示的部分编码方案适用于所有数据类型，但两种位打包技术和 FSST 对浮点数并不有效。因此，我们引入*伪十进制编码（Pseudodecimal Encoding）*，一种专为二进制浮点数设计的压缩方案。本节将阐述其基本思想、编码逻辑以及在 BtrBlocks 中的集成方式，随后在第 5 节描述高效解压实现，并在第 6.5 节对该方案进行独立评估以及作为 BtrBlocks 整体一部分的评估。

### 4.1 压缩浮点数

**挑战。** 伪十进制编码源于我们对 Public BI Benchmark 的分析。我们发现，双精度浮点数经常被用在定点数本已足够（甚至更为合适）的场景中。一个常见例子是将 `$3.25` 或 `$0.99` 这类货币价格存储为浮点数。虽然此类数值看似高度可压缩，但存在两个问题：第一，它们的物理 IEEE 754 表示（1 位符号位、11 位指数位和 52 位尾数位）导致 FOR + 位打包等标准技术不再有效，因为即便数值上相当接近的两个数（如 `3.25` 和 `0.99`），其存储指数的高位比特也会截然不同。第二，某些十进制数（例如 `0.99`）无法在二进制中精确表示；实际存储的值为 `0.98999...`，这会产生周期性、难以压缩的尾数，例如 `0xfae147ae147ae`。在 BtrBlocks 这样的无损压缩方案中，解压必须产生按位完全一致（bitwise-identical）的输出，以免改变语义。

**以整数元组表示浮点数。** 顾名思义，伪十进制编码采用*十进制（decimal）*表示来编码双精度浮点数。它使用两个整数来实现这一点：*带符号的有效数字（significant digits with sign）*与*指数（exponent）*。例如，`3.25` 变为 `(+325, 2)`，即 $325 \times 10^{-2}$。但对于 `0.9899...` 这样的双精度数——也就是以双精度存储的 `0.99`——会发生什么？直觉上，人们似乎必须存储两个整数 `(98999..., 17)` 才能在之后还原出精确的双精度值。令人惊讶的是，仅存储 `(99, 2)` 就已足够；这实际上将浮点值 `0x3fefae147ae147ae` 压缩成了一对整数 `(0x63, 0x2)`。由此可见，伪十进制编码的压缩价值具有双重意义：第一，它将 IEEE 754 浮点值拆解为更易压缩的整数；第二，它为难以压缩的双精度数生成紧凑的十进制表示，而这往往正是用户最初想要存储的数值。为此，算法需要找到紧凑的十进制表示，下文详述其方法。

**清单 2：伪十进制压缩算法（Listing 2: Pseudodecimal Compression algorithm）**

```cpp
const unsigned max_exp = 22, exp_exception = 23;
const double frac10[] = {1.0, 0.1, 0.01, ...};
struct Decimal {int digits, exp; double patch};
Decimal encode_single(const double input)
    int exp; int digits; bool neg = input < 0
    double dbl = neg ? -input : input
    if (input == -0.0 && std::signbit(input))
        goto patch // -0.0 is exception
    // Attempt conversion
    for (exp = 0; exp <= max_exp; exp++)
        double cd = dbl / frac10[exp]
        digits = round(cd)
        double orig = ((double)digits) * frac10[exp]
        if (orig == dbl) goto success
    patch: // return exception in exponent, patch
        return {0, exp_exception, input}
    success: // return decimal; patch is ignored
        return {(int)digits, exp, 0}
```

**编码算法。** 伪十进制编码算法通过测试 10 的所有幂次，并检查其中是否有某个幂次能将该双精度数正确地缩放为整数，从而确定紧凑的十进制表示。清单 2 展示了该算法适配为编码单个双精度数（而非像 BtrBlocks 中那样编码整块数据）时的形式。我们将 10 的负幂次（倒数）存储在一个静态表中，以避免对每个数重复计算[^1]。具有双义性的双精度数 $\pm 0.0$ 会带来一个问题，因为我们将符号与数值一同编码为整数。因此，该算法将负零以及 $\pm\mathit{Inf}$ 和 $\pm\mathit{NaN}$ 等其他特殊浮点数作为例外处理，并将这些例外与无法编码为整数的双精度数（例如 $5.5 \times 10^{-42}$）一起，作为补丁（patch）单独存储。我们将有效数字和指数所使用的位数分别限制为 32 位和 5 位。这些性质确保了该编码能够产生按位完全一致的结果。

[^1]: 从概念上讲，除以 10 的幂次或许更直观，但在解压过程中乘法比除法略快。

### 4.2 BtrBlocks 中的伪十进制编码

**级联到整数编码方案。** 伪十进制编码将一列浮点数转换为两列整数以及一小列例外值。BtrBlocks 可以利用级联压缩对这些列继续进行编码：

![伪十进制编码将双精度浮点输入列拆分为有效数字、指数与补丁列并分别级联压缩的示例](assets/sec4-2-pseudodecimal-cascade.png)

**伪十进制编码级联压缩示例（原文第 4.2 节行内图）：** 将 `Double` 输入列（`0.989...`、`3.25`、`-6.425`、`5.5e-42`）转换为有效数字（`Significant Digits`，`Integer` 类型：`99,325,-6425`）、指数（`Exponents`，`Integer` 类型：`2,2,3,23=ERR`）以及补丁（`Patches`，`Double` 类型：`5.5e-42`），并分别级联采用 `SIMD-FastPFOR`、`RLE -> ...` 以及 `Uncompressed`。

图中所描绘的级联压缩选择仅为示例而非固定配置；BtrBlocks 会如前所述使用其采样算法来选择方案。

**何时选择伪十进制编码。** 有些数据并不适合伪十进制编码，例如包含大量例外值的列：伪十进制编码只会略微提高压缩比，但由于存在大量例外值，解压速度会变慢。因此，对于无法编码的例外值超过 50% 的列，我们禁用该方案。类似地，唯一值很少的列使用字典编码通常也能获得几乎同样好的压缩效果，且字典编码的解压速度要快得多。因此，在 BtrBlocks 的上下文中，我们选择对唯一值比例低于 10% 的列排除伪十进制编码。

## 5 快速解压

**解压速度至关重要。** 租用计算节点是云数据分析成本的主要来源之一 [41]。因此，节省成本的最佳方式就是缩短这些节点的租用时间。就压缩技术而言，我们可以通过两条途径做到这一点：（1）以良好的压缩比缩短网络加载时间，（2）以快速的解压缩短计算时间。在通过级联压缩算法取得良好的压缩比之后，我们接下来将注意力转向解压吞吐量。

**提升解压速度。** 如表 1 所示，BtrBlocks 使用了 SIMD-FastPFOR、SIMD-FastBP128、FSST 和 Roaring 现有的高度优化（SIMD）实现。本节将介绍其余编码方案的快速实现。下文给出的所有性能数据均对应第 6.1 节讨论的 Public BI Benchmark 数据集。我们采用“端到端”的方式衡量性能提升，即对于作为级联 $A - B - C$ 一部分的改进编码方案 $B$，我们测量整个级联 $A - B - C$ 在解压时获得的最终加速效果。

**清单 3：向量化 RLE 与字典解压（Listing 3: Vectorized RLE and Dictionary decompression）**

```cpp
// 上（top）：向量化 RLE 解压
void decodeRLEAVX (int *dst, int *runlen,
                   int *values, int runcnt)
    // dst must have >= 32 additional bytes
    for (int run = 0; run < runcnt; run++)
        int *target = dst + runlen[run]
        __m256i vals = _mm256_set1_epi32(values[run])
        for (; dst < target; dst += 8)
            _mm256_storeu_si256(dst, vals)
        dst = target // SIMD may have overflowed

// 下（bottom）：向量化字典解压
void decodeDictAVX (int *dst, const int *codes,
                    const int *values, int cnt)
    int idx = 0 // not shown: 4x loop unroll
    if (cnt >= 8)
        while (idx < cnt-7)
            __m256i codes = _mm256_loadu_si256(codes)
            __m256i values = _mm256_i32gather_epi32(
                                values, codes, 4)
            _mm256_storeu_si256(dst, values)
            dst += 8; codes += 8; idx += 8
    for (;idx < cnt; idx++) *dst++ = values[*codes++]
```

**游程编码（RLE）。** 标准的 RLE 解压算法会将长度为 $N$ 的游程的值向输出复制 $N$ 次。为了使用 AVX2 向量化 RLE，我们对整数（双精度浮点数）游程每次同时执行 8（4）次复制。然而，游程长度通常不能被 8（4）整除，按常规做法需要引入代价高昂的分支来处理。我们改为在这种情况下允许向输出缓冲区末尾之后越界写入，随后再修正缓冲区长度，如清单 3（上）最后一行所示。对于在级联的某一处使用 RLE 的数据块，这平均带来了 76% 的端到端解压性能提升。整数列的平均解压速度甚至加快了 128%，因为方案选择算法经常选用 RLE。字符串字典通常使用 RLE 压缩其编码序列，因此平均也获得了 78% 的性能提升。双精度列平均提升 14%。

**定长数据的字典。** 标准的字典解压算法只需扫描编码序列，并将每个编码替换为字典中对应的值。我们可以利用 $8 \times 32 = 256$ 位 AVX2 向量指令同时复制 8 个整数字典条目，如清单 3（下）所示。双精度解码同理，每次处理 4 个条目。对这两种数据类型，我们还手动将循环展开了 4 次。对于在级联中使用字典编码的所有数据块，我们观测到整数解压端到端加速 18%，双精度解压端到端加速 8%。

**字符串字典。** 我们在解压期间避免复制字符串。取而代之的是，BtrBlocks 将每个编码替换为未压缩字符串的长度与偏移量（≈ 指针）。偏移量和长度组成一个固定大小的 64 位元组，因此我们可以直接复用双精度字典解压所用的向量化算法。仅凭避免字符串复制这一点，我们在一些低基数列上就观测到了超过 10× 的加速。我们进一步对字典解压进行了向量化，又额外带来了 13% 的端到端加速。

**融合 RLE 与字典解压。** 方案选择算法经常使用 RLE 来压缩字典的（整数）编码序列，因此值得针对这一情况做专门优化。级联算法生成的标准实现会先将字典编码的游程解码到一个中间数组中，再拿这些编码去查字典。我们可以将这两个操作融合并消除中间数组：改为先查字典，然后直接写入 `(offset, size)` 对的游程。BtrBlocks 以上述向量化方式执行该操作，但仅在平均游程长度大于 3 时才启用该技术，因为我们发现否则会产生负面影响。这使采用 RLE 的字符串列的端到端解压性能又额外提升了 7%。

**FSST。** FSST 暴露了一个用于解压单个字符串的 API，以编码后的字符串偏移量和长度作为参数 [19]。我们可以通过在循环中对输入数据里的每个字符串逐一调用该 API 来压缩（注：原文作 `compress`，按上下文应指解压 `decompress`）整个数据块。然而，这会把 CPU 时间从 FSST 高度优化的解压循环中移出，耗费在边界情况检测上。通过改为向解压 API 传入第一个编码字符串的偏移量以及所有字符串长度之和，我们可以避免这一开销。在微基准测试中，无论字符串长度如何，这都为每个字符串减少了 50 条指令。此外，我们不再需要存储压缩字符串的偏移量和长度，仅存储未压缩字符串的长度即可。

**伪十进制编码。** 我们使用向量指令实现了新型双精度编码方案的解压算法。要重建一个双精度浮点数，解压只需将每个值的有效数字乘以对应的指数（幂次）。这非常容易向量化（`_mm256_cvtepi32_pd`、`_mm256_mul_pd`），一次可生成 $4 \times 64$ 位双精度数的块。然而，压缩时无法编码的例外值使情况变得复杂：正如第 4 节所述，伪十进制编码会将这些例外作为补丁单独存储。因此，解压算法首先使用 Roaring 位图检查每个向量化块中是否存在例外。若不存在，则直接执行向量化解压；否则，针对当前块回退到标量实现，并将相应的补丁值插入输出中。

## 6 实验评估

**测试环境。** 我们在 AWS EC2 `c5n.18xlarge` 实例上执行所有实验。先前研究表明，`c5n` 是非常适合云数据分析的实例，主要原因在于其 100 Gbps 的网络带宽 [41]。该实例配备 Intel Xeon Platinum 8000 系列（原文拼作 Intel Xen Platinum 8000 series，Skylake-SP）CPU，拥有 36×3.5 GHz 核心（72 线程），支持 AVX2 和 AVX512 指令集，并配备 192 GiB 内存。代码在 Amazon Linux 2（内核版本 5.10）上使用 GCC 10.3.1 编译。我们使用 TBB 库 [16] 进行并行化，并禁用超线程（hyperthreading）。我们的基准测试会预先分配并触碰（touch）所有内存以避免缺页异常（page fault）。所有测量均重复多次并取平均值，以最小化缓存效应与 CPU 频率爬升的影响。

**Parquet 测试配置。** 为生成 Parquet 文件，我们测试了 Apache Arrow（`pyarrow 9.0.0`）和 Apache Spark（`pyspark 3.3.0`）两个库。我们所做的唯一参数调整是将 Apache Arrow 中的行组大小（rowgroup size）设为 $2^{17}$，因为我们发现该设置最快。消费所生成 Parquet 文件的实际基准测试基于 Arrow C++ 库实现。该库提供了一套基于 Arrow 数据结构的高层 API 和一套直接使用 Parquet 的底层 API。在我们的测试中高层接口明显更慢，因此所有测试均选用底层 API。我们同时在行组与列两个维度上并行化解压。

### 6.1 真实世界数据集

**合成数据。** TPC-H 和 TPC-DS 等分析基准测试在评估传统及云原生查询引擎方面已被证明颇有价值 [55]。然而，众所周知它们的数据生成算法未必能产生真实的数据分布 [33, 40, 56]。诸如完全规范化、均匀且独立的分布、或大部分数据为整数等假设，并不能反映典型的真实世界数据——尤其是在数据湖中。因此，我们主张应当使用真实世界数据集而非合成数据集来评估压缩算法。

**Public BI Benchmark。** 我们选择聚焦的大型真实世界数据集集合是 *Public BI Benchmark* [33]。它包含的数据集源自该基准创建时 46 个最大的 Tableau Public 工作簿 [56]。因此，我们预期其中的内容更能代表当今大型数据湖中常见的数据特征：数据偏斜、反规范化表、数据类型误用（例如字符串泛滥），以及由异构数据源多样性导致的非统一 NULL 表示。此外，Tableau 将十进制小数存储为浮点数——我们发现这种数据类型在压缩文献中常被忽视 [56]，而随着机器学习的普及正变得愈发重要。为了更好地理解 Public BI Benchmark 及其对压缩性能的影响，我们先对其数据集做一番细致考察。

**Public BI 对比 TPC-H。** 表 2 通过将 Public BI 数据集与 TPC-H 数据进行对比，勾勒了真实世界数据集与生成数据集之间的差异。我们按数据类型分别进行此项对比。由于 TPC-H 可以在不同规模因子（scale factor）下生成，我们使用各数据类型的相对数据量占比作为指标，而非绝对大小。除了*未压缩（uncompressed）*格式（使用我们的内存列式二进制表示）之外，我们还将每个数据集转换为采用多种压缩方案的 Parquet 以及 BtrBlocks。随后，我们重新统计压缩格式中各数据类型的数据量，从而得出每种数据类型与数据集对应的压缩比。下文更详细地描述我们对 Public BI Benchmark 与 TPC-H 之间差异的观察。

**表 2：Public BI Benchmark（PBI）与 TPC-H：按数据量占比（share）与压缩比（compr.）比较各数据类型**

| 格式 | String PBI 占比 [%] | String PBI 压缩比 [×] | String TPC-H 占比 [%] | String TPC-H 压缩比 [×] | Double PBI 占比 [%] | Double PBI 压缩比 [×] | Double TPC-H 占比 [%] | Double TPC-H 压缩比 [×] | Integer PBI 占比 [%] | Integer PBI 压缩比 [×] | Integer TPC-H 占比 [%] | Integer TPC-H 压缩比 [×] | Combined PBI 压缩比 [×] | Combined TPC-H 压缩比 [×] |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Uncompressed | 71.5 | — | 61.7 | — | 14.4 | — | 19.5 | — | 14.1 | — | 18.7 | — | — | — |
| Parquet | 51.0 | 7.10 | 64.1 | 1.63 | 36.6 | 1.99 | 14.0 | 2.35 | 12.5 | 5.73 | 21.9 | 1.45 | 3.37 | 1.69 |
| Parquet+LZ4 | 39.8 | 12.05 | 46.8 | 3.65 | 44.6 | 2.16 | 18.4 | 2.94 | 15.6 | 6.07 | 34.8 | 1.49 | 4.72 | 2.77 |
| Parquet+Snappy | 39.3 | 12.23 | 45.0 | 3.92 | 44.9 | 2.15 | 19.2 | 2.91 | 15.7 | 6.05 | 35.8 | 1.49 | 4.79 | 2.85 |
| Parquet+Zstd | 33.6 | **17.13** | 40.0 | **5.27** | 50.1 | 2.30 | 23.3 | 2.87 | 16.3 | **6.97** | 36.7 | 1.74 | **6.05** | 3.41 |
| BtrBlocks | 43.6 | 11.32 | 54.9 | 4.26 | 41.9 | **2.36** | 16.2 | **4.58** | 14.5 | 6.70 | 28.9 | **2.46** | 5.28 | **3.79** |
| **Average** | | 10.14 | | 3.29 | | 1.99 | | 2.78 | | 5.42 | | 1.60 | 4.20 | 2.90 |

**Public BI 对比 TPC-H：字符串。** 如表 2 所示，Public BI Benchmark 中字符串占 71.5%，而 TPC-H 中为 61.7%。此外，Public BI Benchmark 中的许多字符串具有结构化特征，例如带有公共前缀的 URL 和产品标识符。相比之下，TPC-H 中最长的字符串——注释列（comment column）——是从测试数据池中随机抽取的样本。这对压缩性能有很大影响：在所有测量的格式中，Public BI Benchmark 上字符串的平均压缩比达到 10.2×（注：表 2 汇总行给出的精确均值为 10.14×），而在 TPC-H 中仅为 3.3×（表 2 为 3.29×）。

**Public BI 对比 TPC-H：双精度浮点数。** 双精度数占 TPC-H 数据量的 19.5%，但在 Public BI Benchmark 中仅占 14.3%（注：原文正文作 14.3%，表 2 对应未压缩占比为 14.4%）。在所有测试的压缩方案中，双精度数在 Public BI Benchmark 上的平均压缩比为 1.99，在 TPC-H 上为 2.78。最可能的原因在于数值范围：TPC-H 中的双精度列通常包含处于同一数量级范围内的价格数据，因此更适合压缩，尤其适合第 4 节引入的伪十进制编码。

**Public BI 对比 TPC-H：整数。** 按数据量计，TPC-H 由 18.7% 的整数组成，而 Public BI Benchmark 为 14.1%。此外，在所有测量的格式中，Public BI Benchmark 中的整数平均压缩因子为 5.4，而在 TPC-H 中仅为 1.6。这一效应主要源于 TPC-H 包含的数据被不切实际地高度规范化：大多数整数是唯一主键或外键，很少有列包含游程或重复模式。相比之下，Public BI Benchmark 包含反规范化表，表连接产生了大量游程与重复模式。这一点在两个最大 Public BI 数据集的样本中清晰可见 [9, 10]。像表 4 中展示的全零整数列 “`RealEstate1/New Build?`” 这类极端情况在 TPC-H 中也并不存在。

**面向评估的数据集适配。** 我们选取了 Public BI Benchmark 中的一个子集并针对自身场景进行了适配。从每个数据集中我们只使用最大的一张表：例如，从 `TrainsUK1` 数据集中仅使用 `TrainsUK1_Table4`。这样做是因为同一数据集内的各表通常彼此衍生、非常相似；每个数据集只取一张表可以避免较大数据集的数据构成被过度代表。由于体量微不足道，我们还排除了 `IUBLibrary`、`IGlocations` 和 `Hatred1` 三个数据集，以及日期和时间戳列（它们可用整数表示）。经过适配的 Public BI Benchmark 子集在加载到内存后共计 119.5 GB 二进制数据，包含 43 张表，每张表有 6 到 519 列不等，平均 57 列，总计 2451 列，具有丰富多样的数据形态与分布。尽管这使得 Public BI Benchmark 更适合用于设计和评估压缩方案，我们仍同时在 TPC-H 上开展了实验，以便更方便地将 BtrBlocks 与相关工作进行比较。

### 6.2 压缩方案池

**衡量单项技术的影响。** BtrBlocks 在每个级联步骤中所测试的编码技术列表，构成了压缩比与解压速度之间的一种权衡。我们通过依次向方案池中加入各项技术，并测量由此产生的压缩比和解压速度，对此进行了评估。图 4 展示了每种数据类型的一种技术累加顺序。在该实验中，我们使用单线程进行解压，以避免引入并发带来的测量噪声。

![图 4：按数据类型依次启用各项编码技术时，压缩比与解压吞吐量的变化](assets/fig4-scheme-pool-ablation.png)

**图 4：按数据类型依次启用各项编码技术时，压缩比与解压吞吐量的变化。** 左图为压缩比（Compression Ratio），右图为单线程解压速度（Decomp. Speed [GB/s]），均按 `double`、`integer`、`string` 三类数据分别展示逐步向方案池加入各编码技术后的变化。

**对压缩比的影响。** 对于双精度浮点数，字典编码和伪十进制编码的影响最大，分别带来 95% 和 20% 的提升。尽管如此，不出所料，双精度数本质上仍比整数和字符串更难压缩。我们在字符串上取得了最高的平均压缩比，其中字典编码带来的提升最大（7×）。使用 FSST 压缩现有字典还能将压缩比再提高 51%。直接对原始数据应用 FSST 会略微提升压缩比和解压速度。One Value 几乎不提高平均压缩比，但在某些列上对压缩比和速度都有巨大影响（参见表 4）。

**对解压速度的影响。** One Value 对双精度数和整数而言也是解压最快的，平均吞吐量分别达到 8.9 GB/s 和 11.8 GB/s。对于字符串解压，字典编码将吞吐量从 9.4 GB/s 提升至 19.6 GB/s。这是因为在 BtrBlocks 中，字典编码仅将编码序列解压为指向字典内容的指针，从而省去了复制字符串的开销。

### 6.3 采样算法

![图 5：各采样策略下正确选择编码方案的比例（N = 640）](assets/fig5-sampling-strategies.png)

**图 5：各采样策略的正确方案选择率（ $N = 640$ ）。** 横轴为采样策略（Sampling Strategy），纵轴为正确选择比例（Correct Choices [%]）；左侧标注极端策略“随机单个元组”（Individual Tuples， $640 \times 1$ ），右侧标注“单一连续范围”（Single Range， $1 \times 640$ ），中间绿色标注最优策略（Best， $10 \times 64$ ）。

![图 6：不同样本规模下 Public BI 的压缩后数据大小](assets/fig6-sample-sizes.png)

**图 6：不同样本规模下的 Public BI 压缩大小。** 横轴为采样元组占比（Sampled Tuples [%]，对数坐标），纵轴为相对于最优级联的数据大小增幅（Data Size，从 `optimum` 到 `+ 8%`），绿色点标注 BtrBlocks 默认采用的 $10 \times 64$ 。

**关于采样的研究问题。** 要准确估计不同方案的压缩比，需要选择一个良好的采样算法。我们通过回答以下两个研究问题来达成这一目标：

1. 在给定固定样本规模的前提下，最佳采样策略是什么？
2. 样本规模与方案选择准确率之间存在怎样的关系？

我们依据正确选择方案的百分比来评价采样策略，计算方式如下：我们使用每一种方案（包括各种级联）压缩 Public BI Benchmark 中每一列的第一个块（64k 个元组），并确定压缩比最高的方案，即*最优方案（optimal scheme）*。随后对每种采样策略重复相同过程，但仅压缩样本而非整个块。如果某种采样策略选出了最优方案，或选出的方案至多比最优方案差 2%，我们就认为该方案选择是正确的[^2]。

[^2]: 允许近似最优的方案能够过滤掉两种方案级联对同一份数据压缩效果几乎持平的情况，例如 Dict→RLE 与 RLE→Dict。

**固定样本规模下的最优策略。** 图 5 展示了在始终采样 640 个元组（≙ 64k 块的 1%）时，不同采样策略正确选择方案的百分比。其中包含两个极端情况：采样*随机单个元组（random individual tuples）*或选取*单一元组范围（a single tuple range）*，二者的表现均最差。核心结论是：相比其他策略，在整个块内采样多个小分块（chunk）能提升准确率，不过选取不少于 16 个元组的分块的各策略之间差异很小。这印证了我们的直觉：样本需要同时捕获数据局部性以及整个块上的数据分布。

**样本规模的影响。** 接下来我们评估整体样本规模对压缩比的影响。图 6 展示了不同样本规模下相对于最优可能级联的压缩比损失。更大的样本能带来更好的压缩比，但代价是呈指数级增长的 CPU 开销。

**BtrBlocks 中的采样配置。** 因此，在 BtrBlocks 中，我们默认选择采样 $10 \times 64$ 个元组（≙ 每个块的 1%）。这在压缩期间仅占用 1.2% 的 CPU 时间，并带来 77% 的方案选择正确率。凭借这些选择，BtrBlocks 的平均压缩效果仅比理论最优差 3.3%。

### 6.4 压缩

![图 7：专有列存系统（A-D）、Parquet 与 BtrBlocks 在 Public BI 上的压缩比对比](assets/fig7-compression-ratios.png)

**图 7：专有列存系统（A–D）、Parquet 与 BtrBlocks 在 Public BI 上的压缩比。** 纵轴为压缩比（Compression Ratio），横轴从左到右依次对比 Uncompressed、System A、System B、System C、Parquet、System D、Parquet+LZ4、Parquet+Snappy、btrblocks 与 Parquet+Zstd。

**压缩比。** 我们在设计 BtrBlocks 时以关系数据为核心（例如存储对齐的列以组成元组）。因此，我们在 Public BI 数据集上将其压缩比与四个关系型列存系统进行了比较。这些系统的压缩基于各自的内部专有格式。为了呈现尽可能完整的图景，我们还将最流行的开源格式 Apache Parquet 纳入对比。Parquet 提供了多种内置的高层压缩选项。图 7 展示了汇总结果，表明 BtrBlocks 击败了除 Parquet 叠加重量级 Zstd 压缩之外的所有格式。

**压缩速度。** 从 CSV 文件出发，Parquet 和 BtrBlocks 的压缩过程均包含两步：（1）将 CSV 文件转换为内存格式，（2）将内存格式转换为最终压缩形态。无论从 CSV 还是从内存格式开始，我们的单线程压缩速度结果均与 Parquet 相当（注：如下表所示，从二进制格式出发时 BtrBlocks 达到 75.3 MB/s，明显高于 Parquet+Snappy 的 41.9 MB/s 与 Parquet+Zstd 的 41.0 MB/s）：

| 格式 | From CSV | From binary | Compr. Factor |
| --- | --- | --- | --- |
| BtrBlocks | **38.2 MB/s** | **75.3 MB/s** | 7.06 × |
| Parquet+Snappy | 38.0 MB/s | 41.9 MB/s | 6.88 × |
| Parquet+Zstd | 37.3 MB/s | 41.0 MB/s | **8.24 ×** |

### 6.5 伪十进制编码

**表 3：伪十进制编码（PD）与其他双精度压缩方案的压缩比对比（Public BI，大型双精度列）**

| Column | FPC | Gorilla | Chimp | $\text{Chimp} _ {128}$ | PDE |
| --- | --- | --- | --- | --- | --- |
| CommonGov./10 | 1.2 | 1.1 | 1.5 | **1.9** | 1.8 |
| CommonGov./26 | 15.1 | 48.0 | 28.0 | 6.9 | **75.0** |
| CommonGov./30 | 6.4 | 7.0 | 7.6 | 5.0 | **7.8** |
| CommonGov./31 | 9.3 | 14.3 | 13.3 | 5.6 | **23.4** |
| CommonGov./40 | 14.3 | 38.0 | 25.0 | 6.7 | **54.6** |
| Arade/4 | .95 | 1.1 | 1.2 | 1.6 | **1.9** |
| NYC/29 | 1.5 | 2.1 | **2.5** | 1.7 | 1.0 |
| CMSProvider/1 | 1.5 | 1.7 | 1.8 | **2.4** | 1.6 |
| CMSProvider/9 | 2.7 | 2.3 | 3.4 | 2.4 | **6.6** |
| CMSProvider/25 | .98 | .98 | 1.1 | **1.2** | 1.0 |
| Medicare/1 | 1.2 | 1.4 | 1.5 | **2.0** | 1.5 |
| Medicare/9 | 2.6 | 2.3 | 3.4 | 2.3 | **6.3** |

**在 BtrBlocks 之外的评估。** 伪十进制编码是我们基于对 Public BI Benchmark 中数据的观察而设计的一种新型双精度压缩方案。为评估其有效性，我们希望在 BtrBlocks 之外单独测量其压缩因子。然而，与 FOR 类似，伪十进制编码本身通常并不缩减数据大小，而是为数据做好准备，以便交由位打包或 RLE 等另一种方案继续压缩。这使伪十进制编码非常契合 BtrBlocks 所采用的级联压缩，但也使独立评估变得复杂，因为压缩级联会把所有用到方案的测量结果混杂在一起。为消除这一影响，下文对伪十进制编码的评估采用固定的两层级联：我们先用伪十进制编码压缩数据，随后*始终*使用 FastBP128 压缩其输出。

**与现有双精度方案的比较。** 我们首先将伪十进制编码与广为人知的现有双精度压缩方案 FPC [28] 和 Gorilla [51]，以及近期提出的 Chimp 和 $\text{Chimp} _ {128}$ [46] 进行比较。表 3 展示了这些方案在 Public BI 中最大的非平凡（例如不止一个唯一值）双精度列上的压缩比。伪十进制编码（PDE）对包含高精度值的列压缩效果不佳，例如 `NYC/29` 中的经度坐标值。但在精度较低的列（例如大量存在的价格数据列）上，它往往优于其他方案。

**在 BtrBlocks 内部的有效性。** 为了在 BtrBlocks 的方案池中提供增量价值，伪十进制编码还必须优于字典编码和 RLE 等通用方案。我们再次采用固定的两层级联对这些方案进行比较：每种方案的输出都始终再用 FastBP128 压缩。我们还纳入了不级联的 FastBP128，以检验我们的推论——位打包（BP）在 IEEE 754 浮点值上理应极少有效：

| Column | BP | Dict. | RLE | PDE |
| --- | --- | --- | --- | --- |
| Gov./10 | .99 | 1.6 | 1.0 | **1.8** |
| Gov./26 | 60.9 | 4.4 | **187** | 75.0 |
| Gov./30 | 4.7 | 2.9 | 6.9 | **7.8** |
| Gov./31 | 12.2 | 4.5 | 15 | **23.4** |
| Gov./40 | 38.1 | 4.4 | **91.5** | 54.6 |
| Arade/4 | .99 | 1.3 | .96 | **1.9** |
| NYC/29 | 1.1 | **2.5** | 1.6 | 1.0 |
| CMS./1 | .99 | **1.6** | 1.5 | **1.6** |
| CMS./9 | 1.0 | 5.6 | .99 | **6.6** |
| CMS./25 | .99 | .88 | .97 | **1.0** |
| Medi./1 | .99 | **1.6** | 1.2 | 1.5 |
| Medi./9 | 1.0 | 5.4 | .99 | **6.3** |

伪十进制编码（PDE）在具有长游程或唯一值很少的列上落败，在这些列上 RLE 和字典编码表现最佳。但确实存在不少列，伪十进制编码能带来显著优于其他方案的收益。因此，我们认为它是 BtrBlocks 编码方案池的一项有价值的补充。

### 6.6 解压

![图 8：c5n.18xlarge 实例上 Parquet、ORC 与 BtrBlocks 在 Public BI Benchmark（上）与 TPC-H（下）的压缩比对比内存解压带宽](assets/fig8-decompression-bandwidth.png)

**图 8：c5n.18xlarge 实例上，Parquet、ORC 和 BtrBlocks 在 Public BI Benchmark（上）与 TPC-H（下）上的压缩比与内存解压带宽对比。** 横轴为压缩比（Compression Ratio），纵轴为内存解压带宽（Decompression Bandwidth [GB/s]），右上角箭头标注 `better`（越往右上越优）。

**开源格式。** 在第 6.4 节中，我们将压缩比与专有系统进行了对比。然而，这些系统不允许我们独立于系统其他部分来剖析压缩与解压时间。因此，下文我们聚焦于广泛使用的开源格式 Parquet 和 ORC。Parquet 的配置已在第 6 节开头说明。

**ORC 测试配置。** 我们使用 Apache Arrow 库（`pyarrow 9.0.0`）生成 Apache ORC 文件。在默认设置下，ORC 文件往往变得很大，从而阻碍并行性。因此，我们将 `dictionary_key_size_threshold` 参数从默认值（0）修改为 Apache Hive 的默认值（0.8），并出于同样原因将 LZ4 压缩策略从默认值（`SPEED`）改为 `COMPRESSION`。调整条带大小（stripe size，相当于 Parquet 的行组大小）并未改变多线程测试中的性能，因此我们保留了默认值。实际基准测试使用 ORC C++ 库，但该库无法直接从内存读取文件。为了公平对比，我们实现了一个自定义的 `orc::InputStream` 变体，直接从内存缓冲区读取数据。与 Parquet 一样，我们同时按条带和列进行并行化。

**表 4：Public BI Benchmark 随机列样本上的压缩比与解压吞吐量**

| Dataset/Column | Type ↓ | Size [MB] | Decomp. Speed Btr [GB/s] | Decomp. Speed Zstd [GB/s] | Compr. Ratio Btr [×] | Compr. Ratio Zstd [×] | Scheme (Root) | Value Example |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| SalariesFrance/LIBDOM1 | string | 34.0 | **70.2** | 10.4 | 1,862.6 | **3,068.1** | Dictionary | null,null |
| MulheresMil/pcd | string | 59.9 | **20.3** | 3.7 | 240.5 | **418.7** | Dictionary | “”,””,”” |
| Redfin2/property_type | string | 24.7 | **33.6** | 3.5 | 1,262 | **1,598.5** | Dictionary | All Residential |
| Motos/Medio | string | 94.2 | **30.8** | 2.4 | **5,048.8** | 2,504.1 | OneValue | CABLE,CABLE,... |
| NYC/Community Board | string | 89.9 | **15.0** | 1.6 | 8.0 | **13.6** | Dict+FSST | 01 BRONX,04 BRONX |
| PanCreactomy1/N[...]STREET1 | string | 149.2 | **17.1** | 1.4 | 5.2 | **7.9** | Dict+FSST | 5777 E MAYO BLVD |
| Provider/nppes_provider_city | string | 77.9 | **12.4** | 1.3 | 5.2 | **6.6** | Dict+FSST | null,BETHESDA,ATHENS |
| PanCreactomy1/N[...]CITY | string | 77.9 | **11.8** | 1.2 | 5.1 | **7.7** | Dict+FSST | null,PHOENIX,RALEIGH |
| Uberlandia/municipio_da_ue | string | 22.7 | **2.7** | 0.9 | 10.4 | **28.5** | Dictionary | Maceió,Curitiba,Curitiba |
| RealEstate1/New Build? | integer | 74.5 | **26.6** | 3.1 | **13,055.7** | 1,653.5 | OneValue | 0,0,0,... |
| Medicare1/TOTAL_DAY_SUPPLY | integer | 33.0 | **7.1** | 1.0 | **2.4** | 2.2 | FastPFOR | 26994,18930,7691 |
| Uberlandia/cod_ibge_da_ue | integer | 28.8 | **3.5** | 0.8 | 3.0 | **3.5** | FastPFOR | 2704302,3547304,1200203 |
| Eixo/cod_ibge_da_ue | integer | 28.8 | **4.0** | 0.8 | 3.0 | **3.5** | FastPFOR | 2704302,3547304,1200203 |
| Telco/CHARGD_SMS_P3 | double | 22.2 | **5.8** | 2.0 | 11.5 | **14.0** | Dictionary | 0,0,0 |
| Telco/TOTA_OUTGOING_REV_P3 | double | 22.2 | **6.6** | 1.8 | 10.5 | **13.8** | Dictionary | 0,0,0 |
| Telco/RECHRG[...]USED_P1 | double | 22.2 | **2.3** | 1.7 | 4.4 | **5.9** | Frequency | 83.2833,3.05,9.5999 |
| Motos/InversionQ | double | 107.6 | **11.0** | 1.3 | 4.6 | **6.8** | Dictionary | 0,0,0 |
| Telco/TOTAL_MINS_P1 | double | 22.2 | **3.1** | 0.7 | **2.7** | 2.4 | Pseudodec. | 0,0,0 |
| Redfin4/median_sale_price_mom | double | 24.9 | **4.3** | 0.7 | 1.3 | **1.7** | Dictionary | null,null,null |

**Public BI 内存解压吞吐量。** 图 8（上）展示了我们在第 6.1 节所选 Public BI Benchmark 数据集上的结果。图中绘制了 Parquet、ORC 和 BtrBlocks 的压缩比与解压吞吐量（即 `未压缩大小 / 解压时间`）之间的关系。虽然在压缩比方面，Parquet 和 ORC 配合 Zstd 压缩表现更好，但在解压速度方面，BtrBlocks 遥遥领先：其平均解压速度分别比 Parquet、Parquet+Snappy 和 Parquet+Zstd 快 2.6×、3.6× 和 3.8×。

**Parquet 与 ORC 的解压对比。** 有趣的是，在解压速度上，每一种 Parquet 变体都优于其对应的 ORC 变体：在 Public BI Benchmark 上测得，未压缩 ORC 的解码速度比未压缩 Parquet 慢 4.1×；对于 Snappy 和 Zstd，相应的倍数分别为 4.2× 和 2.4×。两种格式在压缩变体上的压缩比差异至多为 8%，尽管不带压缩的 ORC 体积比未压缩 Parquet 大 28%。

**逐列性能。** 表 4 提供了更细粒度的洞察，展示了 BtrBlocks 与 Parquet+Zstd 在压缩比和解压速度上的对比。该表列出了 Public BI 中一组随机抽样列的指标，并标明了 BtrBlocks 在第一个块的第一层级联步骤中所使用的编码方案。BtrBlocks 在压缩速度（注：原文作 `compression speed`，结合表 4 列名 `Decomp. Speed` 应指解压速度）方面全面胜过 Parquet+Zstd，而在压缩因子方面也与之接近。表中还给出了每列前 20 个条目的样本 [17]，这些样本未必能代表整列的数据分布——这也说明了精心设计的采样算法对于编码方案决策的必要性。

**TPC-H 内存解压吞吐量。** 我们还使用 TPC-H 数据开展了另一项解压实验，结果如图 8（下）所示。由于 TPC-H 的压缩效果较差，所有方案在 TPC-H 上的平均解压吞吐量均有所降低。即便如此，BtrBlocks 的解压速度仍然分别比 Parquet、Parquet+Snappy 和 Parquet+Zstd 快 2.6×、3.9× 和 4.2×。

### 6.7 端到端云成本评估

**Parquet 的解压是否已经足够快？** 网络扫描中的慢速解压会转化为更长的查询执行时间，从而导致更高的查询成本。然而，观察图 8 会发现，每一种 Parquet 变体的内存解压吞吐量都超过了 50 GB/s。鉴于 `c5n.18xlarge` 的网络带宽为 100 Gbit（≙ 12.5 GB/s），乍看之下似乎网络带宽才是瓶颈，扫描无法从更快的解压中受益。然而，这是一个源于解压吞吐量定义本身的错误结论。

**解压吞吐量与网络带宽。** 解压吞吐量通常基于未压缩数据大小来衡量，即 $T_u = \frac{\text{uncompressed size}}{\text{decompression time}}$。这正是图 8 所展示的指标，也是数据消费者关心的指标。但在通过网络加载数据时，解压吞吐量必须以*压缩后数据大小*来衡量并高于网络吞吐量；否则，网络带宽尚未被充分压满，解压过程实际上受限于 CPU。因此，我们引入另一个解压吞吐量指标 $T_c = \frac{\text{compressed data size}}{\text{decompression time}}$，本质上就是将 $T_u$ 除以压缩因子。接下来，我们将在端到端云成本评估中看到这一指标如何影响扫描成本。

**衡量端到端成本。** 由于云端分析处理最终最看重的是成本，我们显式评估了 BtrBlocks 带来的成本节省。对于从 S3 发起的扫描，该成本由两部分构成：

- 我们需要一台 EC2 计算实例来加载数据，对于我们的测试实例 `c5n.18xlarge`，其按小时计费价格为 \$3.89 [4, 18]。
- 每向 S3 发送 1,000 次 GET 请求的费用为 \$0.0004；每次请求返回的数据量与请求费用无关。

因此，要计算一次扫描的成本，只需统计请求次数并测量扫描耗时即可。S3 性能指南建议每次请求拉取 8 MB 或 16 MB 的数据块以获得最大吞吐量 [5]；我们在本实验中选用 16 MB 的块。相应地，一个 S3 块由多个 BtrBlocks 块组成，总计 16 MB 或略小于 16 MB。Parquet 数据由 Apache Spark 生成，默认会被拆分为多个文件。我们无法控制这些文件的大小，但它们通常介于 5.5 MB 到 24 MB 之间。Public BI Benchmark 中的部分数据集过小，无法获得有意义的吞吐量测量结果，因此我们排除了 CSV 文件大小不足 6 GB 的表。

**表 5：5 个最大 Public BI 工作簿上的 S3 扫描成本**

| Format | S3 $T_u$ [GB/s] | S3 $T_c$ [Gbit/s] | Scan cost [\$] | Normalized Cost [×] |
| --- | --- | --- | --- | --- |
| **BtrBlocks** | **174.6** | **86.2** | **0.97** | **1.00** |
| Parquet | 56.1 | 52.6 | 2.47 | 2.61 |
| +Snappy | 77.6 | 33.2 | 1.74 | 1.84 |
| +Zstd | 78.6 | 24.8 | 1.70 | 1.77 |

**端到端成本测试配置。** 我们的基准测试使用 S3 C++ SDK [6] 从 S3 加载各种格式的压缩块，随后像查询处理引擎那样在内存中对其进行解压。我们在 S3 SDK 提供的抽象之上自行实现了内存池，以便在不引入 SDK 默认低效流式实现的情况下测量原始解压速度。我们将线程与 S3 返回的块一对一映射，因为实践证明这是最高效的做法。请求本身以异步方式发出，随后加入全局工作队列以实现最大吞吐量。

**加载单个列。** OLAP 查询很少读取整张表，而是跨一张或多张表选取个别列。因此，我们的第一项实验从 S3 加载单个列并解压。我们依据 5 个最大 Public BI 数据集中的随机查询来选取列，即基准测试仅拉取给定查询实际扫描的列。我们发现，BtrBlocks 的扫描成本平均比带压缩的 Parquet 变体低 9×，比未压缩 Parquet 低 20×。我们还测量了加载全部 22 条 TPC-H 查询所需列的成本。在 TPC-H 中，Parquet、Parquet+Snappy 和 Parquet+Zstd 的平均成本分别比 BtrBlocks 贵 5.5×、3.6× 和 2.8×。

**成本可比性。** 然而，我们认为这项实验并不能很好地体现 BtrBlocks 本身的贡献，因为所测得的巨大性能差距是由另一个因素造成的。Parquet 将多列打包到同一个文件中，并将各列偏移量存储在文件末尾的元数据页脚里。因此，要在 Parquet 中加载单个列，客户端必须向 S3 发起三次独立但彼此依赖的请求：获取元数据长度、获取元数据、获取包含该列的部分文件 [54]。另一种做法是加载整个文件再在本地解压所需列，而我们常常发现这样做反而更快。相比之下，BtrBlocks 的 S3 元数据实现采用每列一个文件，并将整张表的元数据打包到一个单独的文件中。但元数据管理并非 BtrBlocks 试图解决的问题；事实上，我们在第 2 节就主张元数据是正交的，应当单独处理。因此，我们开展了另一项实验来与 Parquet 对比扫描成本。

**加载整个数据集。** 我们不再加载单个列，而是从 S3 加载整个数据集，并测量计算实例费用与请求费用之和。在该实验中，我们可以省去加载元数据，直接读取完整文件。由此测得的成本差异可以完全归因于 BtrBlocks 引入的新型压缩方案。与前一项实验相同，我们使用了 Public BI Benchmark 中最大的 5 个数据集。我们将每个数据集加载 10,000 次，并对测得的成本和吞吐量取平均值，以消除网络波动的影响。

**加载完整数据集的成本。** 表 5 表明，BtrBlocks 加载这些数据集的成本平均比未压缩 Parquet 低 2.6×，比 Parquet 搭配 Zstd/Snappy 低 1.8×。没有任何基于 Parquet 的格式能够打满网络带宽；而 BtrBlocks 以 $T_c = 86\text{ Gbps}$ 几乎做到了这一点，已非常接近我们的 S3 客户端在未压缩数据上测得的 91 Gbps 吞吐量。这再次印证了在通过网络加载数据时， $T_c$ 作为解压吞吐量度量的重要性；图 1 进一步展示了这一点。考虑到该基准测试尚未包含任何用于查询处理的 CPU 时间，我们可以预期在实际 OLAP 系统中这一成本差距还会更大。

### 6.8 结果讨论

**BtrBlocks 快仅仅是因为 SIMD 吗？** 第 5 节描述了 BtrBlocks 包含的底层解压优化，其中大多数使用了 SIMD，且往往显著提升了性能。人们可能会推断，BtrBlocks 的解压速度之所以远超现有格式，仅仅是因为这些底层优化，而非其高层设计。如果真是如此，我们只需改进 Parquet 的实现，而不必设计新格式。我们通过为 BtrBlocks 中的每一种解压算法实现标量版本来检验这一猜想。重新运行第 6.6 节的实验后，内存解压速度下降了 17%，但依然比最快的 Parquet 变体快 2.3×。我们得出结论：要大幅改进 Parquet，仅靠 SIMD 这类底层优化是不够的。

**升级现有标准，还是创建新格式？** 诚然，改进 Parquet 这类已被广泛采用的标准格式比创建一种新数据格式更令人向往：对用户而言，只需更新库版本即可获得快速解压，既无昂贵的数据迁移，也没有破坏性变更。遗憾的是，我们的实验表明底层改进并不足够，而将 BtrBlocks 的大部分核心特性——例如新编码方案和级联压缩——集成进 Parquet 将造成版本不兼容。这样一个“Parquet v3”除了名字之外与原版几乎没有共同之处，对现有 Parquet 用户也并无实际益处。因此，我们将 BtrBlocks 开源，既希望其中兼容的改进能够被 Parquet 采纳，同时也基于 BtrBlocks 构建一种独立于 Parquet 的新格式。

## 7 相关工作

**列式压缩。** 数据库领域的列式压缩已有大量研究工作 [21, 22, 61]。下文讨论与 BtrBlocks 最为密切相关的一组工作。

**SQL Server。** 随着列存索引（column store index）的引入，SQL Server 提供了一种可选的列式存储布局 [38]。它将数据划分为对齐的行组（row group），每个行组包含各列的段（segment）。伴随列存索引，SQL Server 也引入了列式压缩。该系统按三步独立压缩每个列段：（1）将所有数据编码为整数，（2）在每个行组内对行重新排序，以及（3）压缩每一列。在编码步骤中，SQL Server 使用字典编码将字符串转换为整数。在较近的工作中，它进一步优化了所得字典：对短字符串直接保留，而不再将其转换为 32 位整数 [37]。数值类型通过找出每个段内的最小公共指数并与其相乘来编码为整数。对于整数类型，SQL Server 去除每个段中的公共前导零，再应用 FOR 编码以缩小数值范围。编码完成后，系统在每个行组内重排行顺序，以优化 *RLE* 编码效果。最后，它选用 *RLE* 或 *Bit-packing* 进行压缩。SQL Server 具体如何选择方案并未公开。根据基于微软内部数据集的评估，该压缩技术实现了 5.1× 的加权平均压缩因子。

**DB2 BLU。** 与 SQL Server 通过列存索引所做的演进类似，IBM 通过 DB2 BLU 为 DB2 增加了列式存储布局 [53]。与 SQL Server 不同，BLU 将多个列段共同存储在单个固定大小的页（page）中。列段采用前文提到的频次编码进行编码。此外，每一页还可以基于局部数据分布使用局部字典和偏移编码（offset-coding）再次压缩。与 SQL Server 所用的压缩方案类似，DB2 BLU 旨在支持在压缩数据上直接执行查询处理，例如范围查询的提前过滤。但由于使用了按位编码方案，点访问（point access）较为复杂，需要先对元组解包。与 BtrBlocks 类似，DB2 BLU 使用位图来标识 NULL 值。

**SIMD 解压与选择性扫描。** 大量研究探讨了利用 SIMD 及面向 SIMD 优化的数据布局来加速解压和列扫描。Polychroniou 等人 [52] 实现了常见数据结构操作的 SIMD 优化版本，并与标量版本进行了对比。SAP 与 Intel 的联合研究聚焦于使用 SSE 和 AVX2 在列存数据库中实现快速谓词评估与解压 [58, 59]。Vertical BitWeaving [45] 与 ByteSlice [32] 提出按类似基数（radix-like）的方式拆分多个值的比特位，使这些值的第 $k$ 位在内存中相邻存放，从而支持短路（short-circuited）谓词评估。受谓词往往同时作用于多列这一观察的启发，Johnson 等人 [35] 提出将多列共同存储在一个存储体（bank）中，使压缩后的部分元组能够装入单个机器字（word）内；在这些打包字上使用专门设计的代数运算，可实现带宽与缓存友好的计算。

**BtrBlocks 中的压缩数据处理。** 上述大多数论文以及 SQL Server 和 DB2 BLU，都支持在压缩数据上直接进行某种形式的部分查询处理。这在查询处理与存储紧密集成的专有系统中是合理的。我们认为，相比之下，开放格式应当首先针对原始解压速度进行优化：如此一来，各个系统无需围绕单一格式重构其查询处理引擎，即可获得速度提升。需要注意，只要所用编码方案支持，BtrBlocks 在原则上同样可以支持压缩数据处理。

**HyPer Data Blocks。** 内存 HTAP 系统 HyPer 引入了 *Data Blocks* 来降低冷数据的内存占用。由于 HyPer 同时面向 OLTP 和 OLAP，Data Blocks 必须保持快速点访问 [36]。因此，它只采用保持数据按字节寻址（byte-addressable）的轻量级编码方案：*One Value*、*有序字典编码（Ordered Dictionary Encoding）*与*截断（Truncation）*。在将数据切分为块后，HyPer 根据该块收集的统计信息决定哪种方案最优。截断是 FOR 编码的特化版本，以每个块的 $\mathit{min}$ 值作为参考帧。有序字典编码之所以可行，是因为块是不可变的且不需要快速更新。HyPer 根据唯一值数量选择字典编码位宽，而对字典排序使其能够在压缩数据上直接评估范围谓词。为了进一步提升压缩数据上的处理速度，每个块还包含一个 SMA（small materialized aggregate，小型物化聚合）和一个用于提升点访问性能的轻量级索引。HyPer 作者报告了最高达 5× 的压缩因子。

**SAP BRPFC。** 凭借*基于块的 Re-Pair 前端编码（Block-Based Re-Pair Front-Coding，BRPFC）*，SAP 为字符串字典引入了一种新的压缩方案 [39]。该工作的动机源于一项内部分析：字典编码所需的字符串池占到了 SAP HANA 总内存占用的 28%。该系统原本就使用基于块的*前端编码（Front-Coding）*来压缩字典：给定排序后的输入字符串，该编码用公共前缀的长度替换后续字符串中的公共前缀。例如，`[SIGMM, SIGMOBILE, SIGMOD]` 会被压缩为 `[SIGMM, (4)OBILE, (5)D]`。HANA 通过引入 Re-Pair 压缩进一步改进了该技术，利用为每个块动态生成的文法将子串替换为更短的编码。他们将所得算法应用于能够放入缓存的数据块，以提高压缩速度。此外，BRPFC 作者还设计了基于 SIMD 的解压算法以改善访问延迟。然而，其解压速度对我们的场景而言仍然太慢：根据所报告的访问延迟，可以推算出其顺序解压吞吐量 $\le 100\text{ MB/s}$ [26]。这一解压性能不足以满足我们的需求，因此我们未在 BtrBlocks 中纳入类似压缩技术。

**数据湖上的延迟。** BRPFC 针对单字符串访问延迟进行优化，因为这在 HANA 这类内存数据库中是一项关键指标。而作为面向数据湖的数据格式，BtrBlocks 无法从中获益：在通过高延迟网络拉取大块数据时，单条记录的访问延迟无关紧要。因此，我们选择优先优化吞吐量与解压速度。

## 8 结论

本文提出了 BtrBlocks，一种面向数据湖的开放列式压缩格式。通过对一组真实世界数据集的分析，我们为该场景精选了一个快速编码方案池。此外，我们还引入了*伪十进制编码（Pseudodecimal Encoding）*，一种针对浮点数的新型压缩方案。借助基于采样的压缩方案选择算法和通用的级联压缩框架，我们证明：与现有数据湖格式相比，BtrBlocks 实现了高压缩因子、富有竞争力的压缩速度以及卓越的解压性能。BtrBlocks 已开源，可访问 `https://github.com/maxi-k/btrblocks`。

## 致谢

本研究由欧盟（ERC，CODAC，101041375）资助/联合资助。文中所表达的观点和意见仅代表本文作者本人，并不必然反映欧盟或欧洲研究理事会（European Research Council）的立场。欧盟及资助机构均不对其承担责任。

## 参考文献

1. October 11, 2022. https://github.com/lemire/FastPFor.
2. October 11, 2022. https://github.com/cwida/fsst.
3. October 14, 2022. https://github.com/apache/arrow/blob/883580883aab748fe94336cbed844f09e015178f/cpp/src/parquet/column_writer.cc#L1376.
4. October 14, 2022. https://aws.amazon.com/ec2/pricing/on-demand/.
5. October 14, 2022. https://docs.aws.amazon.com/AmazonS3/latest/userguide/optimizing-performance-guidelines.html.
6. October 14, 2022. https://aws.amazon.com/sdk-for-cpp/.
7. October 4, 2022. https://github.com/RoaringBitmap/CRoaring.
8. October 4, 2022. https://orc.apache.org/specification/ORCv1.
9. October 6, 2022. https://github.com/cwida/public_bi_benchmark/blob/master/benchmark/CommonGovernment/samples/CommonGovernment_1.sample.csv.
10. October 6, 2022. https://github.com/cwida/public_bi_benchmark/blob/master/benchmark/Generico/samples/Generico_1.sample.csv.
11. September 20, 2022. https://github.com/google/snappy.
12. September 20, 2022. https://github.com/facebook/zstd.
13. September 20, 2022. https://parquet.apache.org/docs/file-format/data-pages/encodings/.
14. September 20, 2022. https://github.com/lz4/lz4.
15. September 20, 2022. https://parquet.apache.org/.
16. September 21, 2022. https://oneapi-src.github.io/oneTBB/.
17. September 24, 2022. https://github.com/cwida/public_bi_benchmark.
18. September 24, 2022. https://aws.amazon.com/ec2/instance-types/c5/.
19. September 27, 2022. https://github.com/cwida/fsst/blob/master/fsst.h#L144.
20. September 29, 2022. https://arrow.apache.org/docs/cpp/api/utilities.html?highlight=lz4#compression.
21. Daniel Abadi, Peter A. Boncz, Stavros Harizopoulos, Stratos Idreos, and Samuel Madden. 2013. The Design and Implementation of Modern Column-Oriented Database Systems. *Found. Trends Databases* 5, 3 (2013), 197–280.
22. Daniel J. Abadi, Samuel Madden, and Miguel Ferreira. 2006. Integrating compression and execution in column-oriented database systems. In *SIGMOD Conference*. ACM, 671–682.
23. Josep Aguilar-Saborit and Raghu Ramakrishnan. 2020. POLARIS: The Distributed SQL Engine in Azure Synapse. *Proc. VLDB Endow.* 13, 12 (2020), 3204–3216.
24. Nikos Armenatzoglou, Sanuj Basu, Naga Bhanoori, Mengchu Cai, Naresh Chainani, Kiran Chinta, Venkatraman Govindaraju, Todd J. Green, Monish Gupta, Sebastian Hillig, Eric Hotinger, Yan Leshinksy, Jintian Liang, Michael McCreedy, Fabian Nagel, Ippokratis Pandis, Panos Parchas, Rahul Pathak, Orestis Polychroniou, Foyzur Rahman, Gaurav Saxena, Gokul Soundararajan, Sriram Subramanian, and Doug Terry. 2022. Amazon Redshift Re-invented. In *SIGMOD*. 2205–2217.
25. Alexander Behm, Shoumik Palkar, Utkarsh Agarwal, Timothy Armstrong, David Cashman, Ankur Dave, Todd Greenstein, Shant Hovsepian, Ryan Johnson, Arvind Sai Krishnan, Paul Leventis, Ala Luszczak, Prashanth Menon, Mostafa Mokhtar, Gene Pang, Sameer Paranjpye, Greg Rahn, Bart Samwel, Tom van Bussel, Herman Van Hovell, Maryann Xue, Reynold Xin, and Matei Zaharia. 2022. Photon: A Fast Query Engine for Lakehouse Systems. In *SIGMOD*. 2326–2339.
26. Peter A. Boncz, Thomas Neumann, and Viktor Leis. 2020. FSST: Fast Random Access String Compression. *PVLDB* 13, 11 (2020), 2649–2661.
27. Peter A. Boncz, Marcin Zukowski, and Niels Nes. 2005. MonetDB/X100: Hyper-Pipelining Query Execution. In *CIDR*. 225–237.
28. Martin Burtscher and Paruj Ratanaworabhan. 2007. High Throughput Compression of Double-Precision Floating-Point Data. In *DCC*. IEEE Computer Society, 293–302.
29. Benoît Dageville, Thierry Cruanes, Marcin Zukowski, Vadim Antonov, Artin Avanes, Jon Bock, Jonathan Claybaugh, Daniel Engovatov, Martin Hentschel, Jiansheng Huang, Allison W. Lee, Ashish Motivala, Abdul Q. Munir, Steven Pelley, Peter Povinec, Greg Rahn, Spyridon Triantafyllis, and Philipp Unterbrunner. 2016. The Snowflake Elastic Data Warehouse. In *SIGMOD*. 215–226.
30. Patrick Damme, Dirk Habich, Juliana Hildebrandt, and Wolfgang Lehner. 2017. Lightweight Data Compression Algorithms: An Experimental Survey. In *EDBT*. 72–83.
31. Patrick Damme, Annett Ungethüm, Juliana Hildebrandt, Dirk Habich, and Wolfgang Lehner. 2019. From a Comprehensive Experimental Survey to a Cost-based Selection Strategy for Lightweight Integer Compression Algorithms. *ACM Trans. Database Syst.* 44, 3 (2019), 9:1–9:46.
32. Ziqiang Feng, Eric Lo, Ben Kao, and Wenjian Xu. 2015. ByteSlice: Pushing the Envelop of Main Memory Data Processing with a New Storage Layout. In *SIGMOD Conference*. ACM, 31–46.
33. Bogdan Ghita, Diego G. Tomé, and Peter A. Boncz. 2020. White-box Compression: Learning and Exploiting Compact Table Representations. In *CIDR*.
34. Anurag Gupta, Deepak Agarwal, Derek Tan, Jakub Kulesza, Rahul Pathak, Stefano Stefani, and Vidhya Srinivasan. 2015. Amazon Redshift and the Case for Simpler Data Warehouses. In *SIGMOD Conference*. ACM, 1917–1923.
35. Ryan Johnson, Vijayshankar Raman, Richard Sidle, and Garret Swart. 2008. Row-wise parallel predicate evaluation. *Proc. VLDB Endow.* 1, 1 (2008), 622–634.
36. Harald Lang, Tobias Mühlbauer, Florian Funke, Peter A. Boncz, Thomas Neumann, and Alfons Kemper. 2016. Data Blocks: Hybrid OLTP and OLAP on Compressed Storage using both Vectorization and Compilation. In *SIGMOD*. 311–326.
37. Per-Åke Larson, Cipri Clinciu, Campbell Fraser, Eric N. Hanson, Mostafa Mokhtar, Michal Nowakiewicz, Vassilis Papadimos, Susan L. Price, Srikumar Rangarajan, Remus Rusanu, and Mayukh Saubhasik. 2013. Enhancements to SQL server column stores. In *SIGMOD*. 1159–1168.
38. Per-Åke Larson, Cipri Clinciu, Eric N. Hanson, Artem Oks, Susan L. Price, Srikumar Rangarajan, Aleksandras Surna, and Qingqing Zhou. 2011. SQL server column store indexes. In *SIGMOD*. 1177–1184.
39. Robert Lasch, Ismail Oukid, Roman Dementiev, Norman May, Süleyman Sirri Demirsoy, and Kai-Uwe Sattler. 2019. Fast & Strong: The Case of Compressed String Dictionaries on Modern CPUs. In *DaMoN*. 4:1–4:10.
40. Viktor Leis, Andrey Gubichev, Atanas Mirchev, Peter A. Boncz, Alfons Kemper, and Thomas Neumann. 2015. How Good Are Query Optimizers, Really? *PVLDB* 9, 3 (2015), 204–215.
41. Viktor Leis and Maximilian Kuschewski. 2021. Towards Cost-Optimal Query Processing in the Cloud. *PVLDB* 14, 9 (2021), 1606–1612.
42. Daniel Lemire and Leonid Boytsov. 2012. Decoding billions of integers per second through vectorization. *CoRR* abs/1209.2137 (2012). arXiv:1209.2137 http://arxiv.org/abs/1209.2137
43. Daniel Lemire, Gregory Ssi Yan Kai, and Owen Kaser. 2016. Consistently faster and smaller compressed bitmaps with Roaring. *CoRR* abs/1603.06549 (2016).
44. Daniel Lemire, Owen Kaser, Nathan Kurz, Luca Deri, Chris O’Hara, François Saint-Jacques, and Gregory Ssi Yan Kai. 2017. Roaring Bitmaps: Implementation of an Optimized Software Library. *CoRR* abs/1709.07821 (2017).
45. Yinan Li and Jignesh M. Patel. 2013. BitWeaving: fast scans for main memory data processing. In *SIGMOD Conference*. ACM, 289–300.
46. Panagiotis Liakos, Katia Papakonstantinopoulou, and Yannis Kotidis. 2022. Chimp: Efficient Lossless Floating Point Compression for Time Series Databases. *PVLDB* 15, 11 (2022), 3058–3070.
47. Sergey Melnik, Andrey Gubarev, Jing Jing Long, Geoffrey Romer, Shiva Shivakumar, Matt Tolton, and Theo Vassilakis. 2010. Dremel: Interactive Analysis of Web-Scale Datasets. *PVLDB* 3, 1 (2010), 330–339.
48. Sergey Melnik, Andrey Gubarev, Jing Jing Long, Geoffrey Romer, Shiva Shivakumar, Matt Tolton, Theo Vassilakis, Hossein Ahmadi, Dan Delorey, Slava Min, Mosha Pasumansky, and Jeff Shute. 2020. Dremel: A Decade of Interactive SQL Analysis at Web Scale. *PVLDB* 13, 12 (2020), 3461–3472.
49. Ingo Müller, Cornelius Ratsch, and Franz Färber. 2014. Adaptive String Dictionary Compression in In-Memory Column-Store Database Systems. In *EDBT*. 283–294.
50. Thomas Neumann. 2011. Efficiently Compiling Efficient Query Plans for Modern Hardware. *PVLDB* 4, 9 (2011), 539–550.
51. Tuomas Pelkonen, Scott Franklin, Paul Cavallaro, Qi Huang, Justin Meza, Justin Teller, and Kaushik Veeraraghavan. 2015. Gorilla: A Fast, Scalable, In-Memory Time Series Database. *Proc. VLDB Endow.* 8, 12 (2015), 1816–1827.
52. Orestis Polychroniou and Kenneth A. Ross. 2015. Efficient Lightweight Compression Alongside Fast Scans. In *DaMoN*. ACM, 9:1–9:6.
53. Vijayshankar Raman, Gopi K. Attaluri, Ronald Barber, Naresh Chainani, David Kalmuk, Vincent KulandaiSamy, Jens Leenstra, Sam Lightstone, Shaorong Liu, Guy M. Lohman, Tim Malkemus, René Müller, Ippokratis Pandis, Berni Schiefer, David Sharpe, Richard Sidle, Adam J. Storm, and Liping Zhang. 2013. DB2 with BLU Acceleration: So Much More than Just a Column Store. *PVLDB* 6, 11 (2013), 1080–1091.
54. Alice Rey, Michael Freitag, and Thomas Neumann. 2023. Seamless Integration of Parquet Files into Data Processing. In *BTW* (*LNI, Vol. P-331*). Gesellschaft für Informatik e.V., 235–258.
55. Alexander van Renen and Viktor Leis. 2023. Cloud Analytics Benchmark. *PVLDB* 16, 6 (2023), 1413–1425.
56. Adrian Vogelsgesang, Michael Haubenschild, Jan Finis, Alfons Kemper, Viktor Leis, Tobias Mühlbauer, Thomas Neumann, and Manuel Then. 2018. Get Real: How Benchmarks Fail to Represent the Real World. In *DBTest*. 1:1–1:6.
57. Jianguo Wang, Chunbin Lin, Yannis Papakonstantinou, and Steven Swanson. 2017. An Experimental Study of Bitmap Compression vs. Inverted List Compression. In *SIGMOD*. 993–1008.
58. Thomas Willhalm, Ismail Oukid, Ingo Müller, and Franz Faerber. 2013. Vectorizing Database Column Scans with Complex Predicates. In *ADMS@VLDB*. 1–12.
59. Thomas Willhalm, Nicolae Popovici, Yazan Boshmaf, Hasso Plattner, Alexander Zeier, and Jan Schaffner. 2009. SIMD-Scan: Ultra Fast in-Memory Table Scan using on-Chip Vector Processing Units. *Proc. VLDB Endow.* 2, 1 (2009), 385–394.
60. Matei Zaharia, Ali Ghodsi, Reynold Xin, and Michael Armbrust. 2021. Lakehouse: A New Generation of Open Platforms that Unify Data Warehousing and Advanced Analytics. In *CIDR*.
61. Marcin Zukowski, Sándor Héman, Niels Nes, and Peter A. Boncz. 2006. Super-Scalar RAM-CPU Cache Compression. In *ICDE*. 59.
