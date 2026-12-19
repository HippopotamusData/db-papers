---
paper_id: data-blocks-hybrid-oltp-olap-compressed-storage-vectorization-compilation
title: 'Data Blocks: Hybrid OLTP and OLAP on Compressed Storage using both Vectorization and Compilation'
language: zh-CN
source: source.pdf
---

# Data Blocks: Hybrid OLTP and OLAP on Compressed Storage using both Vectorization and Compilation（中文译文）

## 译者说明

本文依据同目录的 `source.pdf` 翻译。章节、图表、公式、算法、代码与参考文献按原文结构保留。

## 作者与出处

Harald Lang¹，Tobias Mühlbauer¹，Florian Funke²,*，Peter Boncz³,*，Thomas Neumann¹，Alfons Kemper¹

¹ 慕尼黑工业大学；² Snowflake Computing；³ 荷兰国家数学与计算机科学研究中心（Centrum Wiskunde & Informatica）

`{harald.lang,muehlbau,neumann,kemper}@in.tum.de`；`florian.funke@snowflake.net`；`boncz@cwi.nl`

\* 该工作完成于慕尼黑工业大学任职期间。

**版本：** PREPRINT。

## 摘要

本文目标是在高性能混合 OLTP 和 OLAP 数据库中降低主内存占用，同时保持较高的查询性能与事务吞吐。为此，我们提出一种面向冷数据的创新压缩列式存储格式，称为 Data Blocks。Data Blocks 还包含一种新的轻量索引结构 Positional SMA，它可以在整个块无法被排除时进一步缩小块内扫描范围。

为了保持最高 OLTP 性能，Data Blocks 使用非常轻量的压缩方案，使 OLTP 事务仍可快速访问单个元组。这一点不同于许多专用分析数据库的存储方案，后者通常需要先做 bit-unpacking。此前高性能分析系统通常选择向量化查询执行或 JIT 查询编译。Data Blocks 的细粒度自适应性要求把二者的优点结合起来：由解释型向量化扫描子系统向 JIT 编译的查询管线供给数据。我们在完整的混合 OLTP/OLAP 主内存数据库 HyPer 上评估后表明，Data Blocks 能在多种查询负载上提升性能，同时保持高事务吞吐。

## 1. 引言

近年出现了一类专门面向 OLAP 工作负载的新数据库架构。这些系统以压缩列式格式存储数据，并通过提升 CPU 执行效率，相比传统行存数据库获得超过一个数量级的查询性能提升。这种效率提升通常来自向量化执行：不再逐元组解释查询表达式，而是对一批值执行操作。块级操作的虚函数一次处理数千个元组，降低了解释开销；函数内部针对块的循环也能受益于循环优化和自动 SIMD 指令生成。IBM BLU [30]、SQL Server Column Store Index [18]、SAP HANA [12] 和 Vectorwise [39] 都属于这一类。

另一种近期用于加速查询求值的方法是把 SQL 查询 JIT 编译为可执行代码。它完全避免查询解释及其开销。Drill、HyPer [16, 25] 和 Impala [34] 都使用了 JIT。

本文描述 HyPer 的演进：HyPer 原本是一个使用 JIT 编译查询引擎的完整主内存数据库，现在为了引入新的压缩列式存储格式 Data Blocks，需要在执行引擎中加入向量化。HyPer 的不同之处在于，它希望在同一个数据库状态和同一套存储后端上同时支持高性能 OLTP 与 OLAP。本文的主要目标是通过压缩降低 HyPer 的主内存占用，同时保持原系统的 OLTP 与 OLAP 性能。

![图 1：Data Block 格式位于 HyPer 的热/冷数据架构中，冷数据使用压缩 Data Blocks，热数据保持未压缩以支持快速 OLTP 点查。](assets/figure-01-data-block-architecture.png)

**图 1：本文提出的新型 Data Block 格式既允许在压缩数据上高效扫描和点查，也通过向量化解决了在编译式逐元组查询引擎中集成多种存储布局组合的难题。**

本文贡献包括：

- 提出面向混合数据库系统的新型压缩列式存储格式 Data Blocks。
- 在压缩数据上使用轻量索引以提升扫描性能。
- 给出 SIMD 优化的谓词求值算法。
- 展示如何用向量化把多种存储布局组合接入一个 JIT 编译、逐元组执行的查询引擎。

混合数据库系统难以设计，因为 OLTP 和 OLAP 对物理优化的要求常常相互矛盾。压缩可以降低内存占用，并因减少带宽消耗而改善分析查询性能；但高性能事务系统通常避免压缩，以便快速访问单个元组。混合系统与专用分析系统的根本区别在于，它必须在一个数据库实例中同时有效管理热数据与冷数据。

一种做法是把关系划分为读优化分区和写优化分区 [17]。更新只发生在写优化分区中，然后周期性地合并到读优化的压缩分区。但合并过程复杂度为 $O(n)$，其中 $n$ 是关系基数，并且需要重新压缩整个关系，因此非常昂贵。本文提出另一种策略：在 HyPer 中，关系被划分为固定大小的 chunk；当某个 chunk 被识别为冷数据后，就按该 chunk 的最优压缩方案独立压缩为只读不可变 Data Block。一个 chunk 被打包为 Data Block 后，内部数据被冻结。更新仍然可行，但会把冷记录置为无效，并把新版本插入热区；内部等价于删除后插入。

为了通过元组位置高效访问单条记录，Data Blocks 只采用轻量压缩方案。许多 OLAP 系统使用 bit-packing 提高压缩率，但本文有意避免。实验表明，即使使用近年的 SIMD bit-packed 算法 [27]，扫描也只有在早期过滤极端选择性、或整个块全部命中时才很快；若早期过滤得到稀疏位置集合，bit-unpacking 扫描列的代价会掩盖早期过滤收益。Data Blocks 的设计目标是让 OLTP 的压缩数据位置访问保持低成本，同时让扫描型 OLAP 负载受益于早期过滤。

为加速 Data Block 扫描，我们提出 Small Materialized Aggregates [23] 的一种新型“位置式”变体 Positional SMA。PSMA 是一种轻量索引，即使块无法依据最小值/最大值完全跳过，也可以缩小块内扫描范围。

![图 2(a)：各块各列的最优压缩技术选择示意](assets/figure-02a-compression-techniques.png)

**子图 (a)：为每个块中的每一列选择最优压缩技术。**

![图 2(b)：压缩 Data Block 与 Positional SMA（PSMA）示意](assets/figure-02b-positional-sma-overview.png)

**子图 (b)：Data Blocks 不仅存储属性的最小值和最大值以跳过整个块，还存储称为 Positional SMA（PSMA）的轻量索引，按属性缩小扫描范围。**

**图 2：压缩 Data Blocks 概览。**

逐元组 JIT 编译的强项是为 OLTP 和 OLAP 查询生成每个元组所需指令数很少的高效代码。向量化通过内存把数据在算子间传递，而逐元组 JIT 可以通过 CPU 寄存器传递数据，避免性能关键的 load/store 指令。向量化对 OLTP 没有直接 CPU 效率收益，因为其效率依赖同时处理大量元组，而 OLTP 查询通常触及极少元组并避免扫描。

但按 chunk 选择不同压缩方案会给 JIT 编译的逐元组引擎带来挑战：每个压缩块可能有不同内存布局，扫描所需编译代码路径数量会指数级增长，导致临时查询和事务的编译时间不可接受。此时向量化扫描的优势出现了：扫描可以保持解释式并预编译；向量化扫描还易于利用 SIMD，并可表达自适应算法。我们最终展示了如何将 JIT 编译与向量化融合：解释型向量化扫描子系统把结果送入 JIT 编译的逐元组查询管线。对于向量化谓词求值，我们还给出了新的 SSE/AVX2 SIMD 算法。总体而言，我们表明，这种新型查询引擎与 Data Blocks 格式结合后，可以在大幅节省主内存的同时，仍支持最高性能的 OLTP 与 OLAP。

## 2. 相关工作

与 Data Blocks 最接近的是 IBM DB2 BLU [4, 30] 的存储格式。BLU 也把一段元组的所有列以压缩列式形式放在块中，这与 PAX [3] 概念类似，并且能在扫描中早期求值范围过滤。主要差异在于：HyPer 避免 bit-packing 以保持位置访问快速，并引入 PSMA 进一步提升早期选择求值。

近年关于高级 bit-packing [22, 13] 及其 SIMD 实现 [27] 的研究强调早期过滤收益，但往往忽略 bit-unpacking 的高逐元组成本，或把这类格式定位为辅助存储结构。本文选择字节对齐存储，主要是为了避免这一惩罚，使早期过滤能在更广泛的查询负载中受益。

Vectorwise [39] 提出把数据 chunk 解压到 CPU cache 中并在缓存中处理。Vectorwise 不在扫描中做早期过滤，而是完全解压所有扫描列范围，因为它认为位置式解压过于低效。HyPer 的高效位置访问则允许在中等选择性场景下也受益于扫描内部 SARGable 谓词的早期求值。取决于选择性，HyPer 的早期过滤可比 Vectorwise 快数倍；另一方面，字节对齐压缩平均仅使空间占用增至不超过 1.25 倍（即额外增加不超过 25%）。

Abadi 等人 [1] 系统评估了列式数据库中的压缩方案，结论是轻量压缩优于重量压缩，因为可以直接在压缩数据上操作。本文只考虑压缩数据上的过滤操作和点查，不把压缩数据传递给连接等更复杂算子。Oracle Database [28] 使用块级压缩，但压缩方案较少，也不是为现代 CPU 上的高效处理设计。SAP HANA [12] 面向混合负载优化，但如前所述采用另一条路线：整体关系针对内存占用与扫描性能优化，更新则在单独分区中执行并周期性合并 [17]；因此，热数据与冷数据的区分只是隐式的，并取决于写优化分区的大小。Microsoft Hekaton [10] 的 Siberia 框架 [11] 用于管理冷数据，但主要通过把冷数据驱逐到磁盘来降低 RAM 使用，与 Data Blocks 不同。

关于 JIT 与向量化结合，Vectorwise 曾尝试 JIT 编译投影和 hash join [31]，但收益有限，随后也一直仅作为实验特性存在。Impala [34] 的 JIT 方式也不同于 HyPer 的逐元组 JIT。Impala 为每个物理算子提供 C++ 模板类，预先编译为 LLVM [19] 中间代码；查询编译时只编译处理元组和表达式的方法并链接到模板类中。不同算子没有融合，算子之间仍通过 tuple buffer 通信，因此某种意义上仍是向量化算子。这样做丢失了 JIT 的主要优势：减少指令数、通过寄存器传递数据、避免 load/store；其唯一真正的收益是模板化执行引擎更易理解和测试。向量化则方便使用 SIMD，在数据库中已用于选择扫描 [37, 35, 26]、bit unpacking [35, 27]、批量加载 [24]、排序 [6] 和图上的广度优先遍历 [32] 等。

## 3. Data Blocks

Data Blocks 是自包含容器，用字节可寻址压缩格式存储一个或多个属性 chunk。目标是在保持高 OLTP 与 OLAP 性能的同时节省内存。Data Block 维护无指针的扁平结构，也适合驱逐到二级存储。一个 Data Block 包含重建属性值所需的全部数据，以及 PSMA 轻量索引结构，但不包含 schema 等元数据，因为每个块重复保存会浪费空间。

Data Blocks 还面向未来的 NVRAM 和字节可寻址 flash 设计 [8, 33]。存放在这类设备上的 Data Block 可以直接寻址和读取，无需把整个块读入 RAM。

在 HyPer 中，Data Blocks 用作冷数据的压缩内存存储格式，也用于持久化。识别冷 chunk 是正交问题，已有工作对此进行了研究 [15, 9]。一旦记录被打包到 Data Block 中，内部数据不可变；只允许删除操作，即用标志标记冷记录。更新会转换为删除冷记录并向关系的热未压缩 chunk 插入新记录。

Data Blocks 具有如下性质：

- 每个 chunk 中每个属性根据实际值分布选择最优压缩方法，因此能获得较高压缩率。
- 只使用字节可寻址压缩格式，拒绝 BitWeaving [22] 等 sub-byte 编码，以支持 OLTP 和 OLAP 所需的高效点查。
- SARGable 扫描限制，如 `=`, `is`, `<`, `<=`, `>`, `>=`, `between`，可在压缩表示上通过 SIMD 方法求匹配。Data Block 中多数压缩数据为 1、2 或 4 字节整数，因此 SIMD 加速甚至可能高于未压缩数据。
- Data Blocks 包含每个属性的 Small Materialized Aggregates [23]（SMA），即最小值和最大值，可用于扫描时跳过整个 Data Block。
- Data Blocks 还包含 PSMA，它把值映射到块内可能出现该值的位置范围，即使值域较大且整个块不能跳过，也能进一步缩小扫描范围。

SMA 和 PSMA 并不局限于 Data Blocks，也可用于未压缩 chunk。但在 HyPer 中，我们不对热未压缩数据使用它们，因为维护 min/max 信息和更新 PSMA 会显著影响事务处理性能，而数据库热区通常较小，额外开销不值得。

### 3.1 存储布局

Data Block 的第一个值是记录数。通常一个 Data Block 最多存储 $2^{16}$ 条记录。记录数之后是每个属性的信息：所用压缩方法，以及到该属性 SMA [23]、字典、压缩数据向量和字符串数据的偏移。属性信息后面是实际数据，从第一个属性的 SMA 和 PSMA 开始。由于 Data Blocks 用列式布局存储数据，但同一个块中可以包含一个元组的所有属性，因此它类似于 PAX [3] 存储格式。

![图 3：包含 n 个属性的 Data Block 布局，头部保存 tuple count、压缩方式和各区域偏移，随后存放 SMA/PSMA、字典、压缩数据和字符串数据。](assets/figure-03-data-block-layout.png)

**图 3：包含 $n$ 个属性的 Data Block 布局。**

### 3.2 Positional SMAs

Data Blocks 为每个属性保存 SMA。基础 SMA 是该属性在块中的最小值和最大值。类似 ORC 文件格式 [14]，HyPer 使用这些域知识在 SARGable 谓词不落入块的 min/max 范围时排除整个 Data Block。min/max SMA 对有序属性效果尤其好，例如日期或递增 key。若 TPC-H 的 `lineitem` 按 `l_shipdate` 排序，Q6 对 `l_shipdate` 的高选择性谓词就只需访问少量 Data Blocks。

如果值在关系中均匀分布，SMA 通常没有帮助；一个离群值即可扩大 min/max 范围，使块无法被排除。TPC-H 的 `dbgen` 生成数据就属于这种情况。我们在 TPC-H 评估中保留了生成 CSV 文件的插入顺序，这些文件仅按主键排序；因此相关属性值在各块上均匀分布，查询处理时没有任何块被跳过。不过在一个 Data Block 内，通常仍只有部分记录符合条件。

为进一步缩小扫描范围，我们扩展每个属性的基础 min/max 信息，加入 PSMA。PSMA 内部是一个紧凑查找表，在冷 chunk 冻结为 Data Block 时计算。每个表项包含一个扫描范围 $[b,e)$，指向 Data Block 压缩数据中可能匹配的元组。对固定大小类型，查找表为数据类型每个字节提供 $2^8$ 个表项。例如 4 字节整数属性的查找表包含 $4 \times 2^8=1024$ 项。

![图 4：Positional SMA 查找表示例。查询值先转成相对最小值的 delta，再映射到查找表项和扫描范围。](assets/figure-04-psma-lookup.png)

**图 4：探测 Positional SMA 索引（PSMA）查找表的示例。**

多个值可能映射到同一个查找表项。若 $n$ 个值映射到索引 $i$，且对应范围为 $[b _ 0,e _ 0),\ldots,[b _ {n-1},e _ {n-1})$，则表项 $i$ 存储合并后的范围：

$$
\left[\min _ {0\le j\lt n} b _ j,\ \max _ {0\le j\lt n} e _ j\right)
$$

由于设计上小值的表项更精确，HyPer 不直接使用属性值 $v$，而使用它相对于 SMA 最小值的距离：

$$
\Delta(v)=v-\min
$$

$\Delta$ 越大，与其共享表项的 $\Delta$ 值越多。单字节 $\Delta$ 值独占表项；2 字节 $\Delta$ 有 $2^8$ 个值共享表项；3 字节和 4 字节分别有 $2^{16}$ 和 $2^{24}$ 个值共享。

等值查找过程如下：先计算探测值 $v$ 与 SMA 最小值之间的差值 $\Delta=v-\min$；然后以 $\bar{\Delta}$ 表示 $\Delta$ 的最高非零字节，以 $r$ 表示剩余字节数，计算查找表索引：

$$
i=\bar{\Delta}+r\times256
$$

等值谓词只需一次查表。对于 `between a and b` 这样的非等值谓词，HyPer 分别求边界 $a$、 $b$ 的查找表索引 $i _ a$、 $i _ b$，并合并其间非空表项的范围：

$$
\mathrm{range}=\left[\min _ {i _ a\le i\le i _ b} b _ i,\ \max _ {i _ a\le i\le i _ b} e _ i\right)
$$

（译注：原文 PDF 该式下界印作 $b _ b$，按上下文及同页区间定义应为 $b _ i$。）

构建查找表是 $O(n)$ 操作。先初始化空范围，然后扫描列 $C=(v _ 0,\ldots,v _ {n-1})$，对每个值 $v _ i$ 找到对应表项；如果表项为空，则设置为 $[i,i+1)$，否则把范围结束位置更新为 $i+1$。每个属性单独保存查找表。若多个属性上存在 SARGable 谓词，分别查询其查找表并求返回范围交集，可进一步缩小扫描范围。

PSMA 空间占用很小。每个表项是两个 4 字节无符号整数。当索引 $n$ 字节值时，查找表共有 $n\times2^8$ 项，因此 1、2、4 字节整数的典型占用分别为 2 KB、4 KB、8 KB。它远小于针对一个 $2^{16}$ 值 Data Block 的树形索引。由于 PSMA 只是限制扫描范围，访问路径仍与全扫描相同，因此相比传统索引查找更稳健；即使潜在命中范围很大，也不会带来明显惩罚。

PSMA 的范围裁剪能力取决于值域与物理顺序。当相似值在物理上聚簇时，映射到同一表项的值也具有相似范围，裁剪更有效。Data Blocks 可以在冻结时根据排序准则重排数据；若系统有工作负载知识，或在未压缩 chunk 上处理查询时收集了信息，就可以按该准则冻结 Data Block 以提升类似查询的 PSMA 精度。

### 3.3 属性压缩

Data Blocks 的压缩方案首要要求是压缩数据仍保持字节可寻址，以支持高效点查。sub-byte 编码（例如 BitWeaving [22]）可获得更高压缩率，但会让低选择性扫描和点查成本提升数个数量级。我们认为以下方案在压缩率、扫描性能和点查性能之间较适合 Data Blocks：

- 单值压缩（single value compression）。
- 有序字典压缩（ordered dictionary compression）。
- 截断（truncation）。

每个属性选择使内存占用最小的压缩方案；只有极少数情况下不压缩更优，才以未压缩形式存储。压缩方案选择高度依赖该属性在具体块中的值域，因此同一关系同一属性的不同块可能采用多种压缩方案。

单值压缩是 run-length encoding 的特例，用于块内某属性所有值都相同的情况，也包括全 NULL。

由于 Data Blocks 不可变，有序字典压缩无需支持新值插入或更新。这使 HyPer 可以使用保持顺序的字典压缩：若未压缩值 $k \lt k'$，则对应字典编码也满足 $d _ k \lt d _ {k'}$。不可变性也免除了引用计数和空闲空间管理。字典 key 的字节宽度根据不同 key 数量选择：最多 256 个 key 使用 8 位整数，最多 $2^{16}$ 个使用 16 位，最多 $2^{32}$ 个使用 32 位。保持顺序和使用字节截断 key 的一大优点是可以直接用 SIMD 优化算法在压缩数据上找匹配；事实上，在压缩数据上查找匹配甚至可能比在未压缩数据上更快，因为只需比较截断后的值，从而一个 SIMD 寄存器中能容纳更多值。

截断压缩通过计算每个值与属性最小值之间的 $\Delta$ 来降低内存占用。给定未压缩数据 $A=(a_0,\ldots,a_m)$，其压缩数据为：

$$
\Delta(A)=\left(a_0-\min(A),\ldots,a_m-\min(A)\right)
$$

再把这些 Delta 截断为 8、16 或 32 位整数。字符串和 double 不使用截断；例外是 `char(1)` 总表示为 32 位整数，以存储任意 UTF-8 字符。该截断方案是 Frame of Reference 编码的特例，其中最小值是 reference，每个 Data Block 正好包含一个 frame。

虽然这些压缩方案很轻量，我们在 HyPer 中仍观察到相比未压缩存储最高 5 倍的压缩率。与 Vectorwise 压缩存储相比，Data Blocks 约多消耗 25% 空间。

块级压缩也有缺点。例如字典压缩字符串时，相同字符串若出现在多个 chunk 中，需要存入多个字典，带来冗余。但块级压缩可为每个块的每列选择最适合的方案，从而摊薄这类开销；取决于值分布，它甚至可能比整体压缩关系获得更好的压缩率。系统还可根据 OLTP 访问频率在压缩和未压缩表示间迁移 chunk。

### 3.4 查找与解包匹配项

Data Block 中查找与解包匹配项的流程如下：

1. 使用块的 SMA 和 PSMA 根据扫描限制缩小扫描范围。
2. 若范围非空，在真正扫描前执行额外检查。例如字典压缩加等值谓词时，可在字典上二分查找，若无对应项则排除整块。
3. 若块不能排除，则在压缩列上求值所有限制。
4. 扫描产生一个向量，包含匹配元组的位置或偏移。
5. 按位置解包这些匹配项，再推送给消费算子。

该 vector-at-a-time 流程会重复，直到 Data Block 中没有更多匹配项。

不同于未压缩 chunk 扫描，Data Block 在压缩数据上求值限制。由于 Data Blocks 拒绝 sub-byte 压缩，多数情况下查找匹配项退化为对小整数做简单比较。字符串类型也总被压缩为整数。压缩数据上的谓词求值只在每块引入少量开销，因为需要把限制常量转换为压缩表示。

对 Data Block 中元组的点查不需要上述扫描步骤；系统直接从单个位置解压所需属性。

## 4. 编译查询引擎中的向量化扫描

Data Blocks 为每个块、每列独立选择最合适的压缩方案。多样的物理表示提高压缩率，但给 JIT 编译的逐元组引擎带来问题：不同存储布局组合和提取例程，要么需要生成多条代码路径，要么在每个元组上承担运行时分支开销。

HyPer 使用以数据为中心的编译（data-centric compilation），把关系代数树通过 LLVM 编译成高效本地机器码。常见查询从 LLVM IR 到优化后机器码的编译时间通常为毫秒级。与传统执行模型不同，HyPer 为整个查询管线生成代码。一个管线从物化状态加载元组，执行无需中间物化的所有算子逻辑，最后把输出物化到下一个 pipeline breaker。扫描是向初始查询管线供给数据的叶算子。与传统解释执行相比，元组不是从输入算子逐级拉取，而是被推送给消费算子。

为便于阅读，下面以 C++ 而非 LLVM IR 展示：当关系采用未压缩列式格式时，抽取两个属性的扫描代码如下。

```cpp
for (const Chunk& c:relation.chunks) {
  for (unsigned row=0;row!=c.rows;++row) {
    auto a0=c.column[0].data[row];
    auto a3=c.column[3].data[row];
    // Check scan restrictions and push a0,a3
    // into consuming operator
    ...
} }
```

为简化示例，这里省略了多版本并发控制检查。若要对不同压缩技术形成的存储布局组合执行同一扫描，第一种办法是在每个被抽取的属性上设置跳转表，跳到相应的解压方法：

```cpp
const Column& c0=c.column[0];
// Expensive jump table per attribute
switch (c0.compression) {
  case Uncompressed: ...
  case Dictionary: a0=c0.dict[key(c0.data[row])];
  ...
}
```

虽然跳转表分支的结果在一个 chunk 内保持不变，CPU 通常能够正确预测，分支未命中不会很多；但新增指令仍会增加扫描最热内层循环的延迟，实践中使扫描代码比无这些分支时几乎慢 3 倍。

另一种办法是不在内层循环添加分支，而是“展开”所有存储布局组合，为每种组合生成代码，并对每个 chunk 用 computed goto 选择相应的扫描代码：

```cpp
for (const Chunk& c:relation.chunks) {
  // Computed goto to specialized "unrolled"
  // code for the chunk's storage layout
  goto *scans[c.storageLayout];
  ...
  a0dicta3uncompressed:
  for (unsigned row=0;row!=c.rows;++row) {
    a0=c.column[0].dict[key(c0.data[row])];
    a3=c.column[3].data[row];
    ...
} }
```

然而，展开组合要求查询引擎为每种实际使用的存储布局生成代码路径。若 $n$ 个属性各有 $p$ 种表示，路径数便是 $p^n$；例如仅两个属性、六种表示就会生成 36 条代码路径。即使并非所有组合都会实际出现，少量组合也会显著增加代码体积和编译时间。本文提出的压缩 Data Blocks 在 TPC-H SF100 的 `lineitem` 关系上就使用了 50 多种不同布局。图 5 展示了一个扫描 8 个属性的简单 `select *` 查询，在基础关系存储布局组合数量变化时的编译时间。

![图 5：扫描 8 个属性时，基础关系存储布局组合数量增加会使 JIT 生成代码的编译时间快速上升；解释型向量化扫描避免了这类代码路径爆炸。](assets/figure-05-compile-times.png)

**图 5：在 HyPer 中，扫描 8 个属性的查询计划随基础关系存储布局组合数量变化的编译时间。**

鉴于编译时间会爆炸，我们转而调用预编译的解释型向量化扫描代码，每次处理例如 8K 个元组；返回的元组再由生成代码逐个消费并推入后续算子：

```cpp
while (!state.done()) {
  // Call to pre-compiled interpreted vectorized scan
  scan(result,state,requiredAttributes,restrictions);
  for (auto& tuple:result) {
    auto a0=tuple.attributes[0];
    auto a3=tuple.attributes[1];
    // Check non-SARGable restrictions and push a0,a3
    // into consuming operator
    ...
} }
```

使用这种预编译的解释型向量化扫描后，无论扫描多少种存储布局组合，编译时间都能保持较低。SARGable 谓词还可以下推到扫描算子中，对元组向量求值。

### 4.1 在 HyPer 中的集成

本文的 JIT 编译查询引擎集成在完整的主内存数据库系统 HyPer 中；HyPer 支持 SQL-92+ 查询处理和 ACID 事务。HyPer 的向量化扫描在热未压缩 chunk 和压缩 Data Blocks 上共享同一接口；JIT 编译查询管线不感知底层存储布局。执行过程如下：

![图 6：Data Blocks 在 HyPer 查询引擎中的集成。压缩块和未压缩 chunk 共享向量化扫描接口，再把匹配元组逐个推入 JIT 编译管线。](assets/figure-06-query-engine-integration.png)

**图 6：Data Blocks 在查询引擎中的集成。左侧对 Data Blocks 和未压缩 chunk 的向量化扫描共享同一接口，并用 SSE/AVX2 SIMD 指令对记录向量求值 SARGable 谓词；匹配项逐元组推入查询管线。右侧原有 JIT 编译扫描则在查询管线中求值谓词。**

1. 对关系的每个 chunk 判断是否冻结，即是否压缩。
2. 若压缩，则启动 Data Block 扫描；否则启动未压缩数据的向量化扫描。
3. JIT 编译的 scan glue code 调用函数，生成包含接下来 $n$ 个命中记录位置的 match vector。其中 $n$ 是向量大小，决定每次推入消费管线前抓取多少记录。
4. 对冷压缩 Data Block，glue code 调用函数把匹配项解包到临时存储；对未压缩 chunk，则把匹配所需属性复制到临时存储。
5. 临时存储中的元组再逐个推给消费算子。

拆分为多次扫描调用的原因是 cache 效率。找匹配、必要时解包匹配项、再传给消费者，这些步骤会多次访问相同数据；以 cache-friendly 的块处理能降低 cache miss。HyPer 中向量大小设为 8192 条记录。

虽然向量化扫描会复制更多数据，但评估显示大部分情况下复制成本可忽略，向量化谓词求值可超过逐元组求值。TPC-H Q1 和 Q6 代表两个极端。Q1 中大多数元组满足扫描限制，向量化扫描几乎复制所有扫描数据，因此性能恶化、运行时间增加近 50%。需要说明的是，在没有谓词时，若一个向量中的所有元组都命中，HyPer 的向量化扫描会用一种避免复制数据的优化，性能不会下降；但受限属性的值均匀分布，谓词下推为 SARG 时该优化无法奏效。Q6 中则只有小比例元组命中，未压缩数据上的向量化谓词求值最多可比 JIT 扫描快 2.3 倍。使用压缩 Data Blocks 后，Q6 运行时间提升 6.7 倍，22 个 TPC-H 查询的几何平均运行时间提升 1.27 倍。

### 4.2 使用 SIMD 指令查找匹配项

向量化处理允许用 SIMD 指令求值 SARGable 谓词。求值阶段会把命中元素的位置或偏移存入向量，本文称为 match positions；这一概念也称 selection vector [5]。若对属性向量 $A^T=(0,1,5,2,3,1)$ 应用谓词 $P(a):3\le a\le5$，得到的匹配位置为 $M^T=(2,4)$。

若存在额外的合取限制，只需对 match vector 指向的元组应用这些限制。因此底层区分两类操作：

- finding initial matches：填充 match vector。
- reduce matches：收缩已有 match vector。

标量代码一次只处理一个属性值，结果是单个布尔值。SIMD 比较一次并行处理多个值，产生一个 bit-mask，标识哪些 SIMD lane 命中。挑战在于根据 bit-mask 计算命中记录位置。直接遍历 bit-mask 或树形归约的复杂度分别为 $O(n)$ 或 $O(\log n)$，仍过于昂贵。

我们使用预计算表把 bit-mask 映射到位置，`movemask` 指令提供表偏移。每个表项对应一种 $n$ 路 SIMD 比较结果。例如 8 路比较中从左向右计数的第 0、3、4、6 个 lane 命中，相应 lane 的全部位为 1，其余为 0；`movemask` 抽取每个 lane 的最高位，得到 $10011010 _ 2=154 _ {10}$。以该值作为查表偏移可取得本地匹配位置 $(0,3,4,6)$，再加上全局扫描位置后写入 match vector。

每个 SIMD lane 都可能命中或不命中，因此 $n$ 路比较需要覆盖 $2^n$ 种结果，表可能极大。例如用 256 位 AVX2 寄存器并行比较 32 个 8 位整数时，完整表会有 $2^{32}$ 项，约 512 GB。我们把表限制为 $2^8$ 项，必要时执行多次查表。每个表项最多保存 8 个匹配位置，每个位置为 32 位无符号整数，整个表大小为 $2^8\times8\times4 \mathrm{B}=8 \mathrm{KB}$，足以放入现代 Intel CPU 的 32 KB L1 cache。每个表项还保存匹配元素数（图中未画出）；该数值存放在低位，以减小内存占用并避免 cache pollution。因此，抽取实际位置时需要对预计算位置向量额外右移，而匹配数则用于递增全局 match vector 的写偏移。实现细节见附录 C。

额外限制的应用与初始匹配不同：访问元素不再连续，因为只读取已满足第一个谓词的元素；且已有 match vector 需要收缩。我们仍使用类似方法，但从相应内存位置直接 gather 到 SIMD 寄存器，查找表项则用作 shuffle 控制掩码。图 7b 中，谓词作用于位置 $(17,18,20,21,25,26,29,31)$ 的属性，SIMD lane $(0,2,4,5)$ 命中；匹配位置按表项重排，最终把 $(17,20,25,26,-,-,-,-)$ 写回 match vector，并按 4 个匹配元素递增写偏移。破折号表示无关值，将在下一次迭代中被覆盖。

![图 7(a)：首个限制条件的 SIMD 初始匹配求值流程](assets/figure-07a-initial-simd-restriction.png)

**子图 (a)：首个应用的限制生成初始匹配记录位置向量；掩码对应的位置存储在查找表中，以避免昂贵计算。**

![图 7(b)：追加限制条件的 SIMD 匹配向量收缩流程](assets/figure-07b-additional-simd-restriction.png)

**子图 (b)：追加限制收缩初始匹配向量；查找表项用作 shuffle 控制掩码。**

**图 7：使用 SSE/AVX2 SIMD 指令在压缩与未压缩数据上求值谓词。**

遗憾的是，`gather` 指令只支持 32 位和 64 位类型。对 8 位和 16 位值，我们也使用 32 位 gather，从而使并行度分别降低 2 倍或 4 倍（译注：原文此处顺序如此，按 32 位 gather 换算，8 位与 16 位值并行度实际分别降低 4 倍与 2 倍）。因此，在我们的微基准测试中观察到的性能提升大多与底层数据类型无关。

在 Haswell 桌面 CPU 的微基准测试中，我们观察到 SSE 加速接近 4 倍，AVX2 超过 5 倍。图 8 展示了 20% 元组命中时 between 谓词求值的加速比。并行度以及相应的性能收益高度依赖底层数据类型的位宽；对于 64 位整数属性，AVX2 带来 1.5 倍加速，而 SSE 的并行度过小，不足以观察到明显收益。

初始匹配实现由于预计算位置表，对选择率变化不敏感；性能主要只随写入 position vector 的匹配位置数变化。本实验一次处理的元组数固定为 16K，因此写入数量没有显著性能影响。收缩 match vector 的实现也对追加谓词本身的选择率不敏感，但因非连续访问模式而高度依赖前置谓词的选择率（命中比例）；实验中的匹配元组均匀分布。对最多 32 位整数，随着前置谓词选择率（命中比例）提高，AVX2 相比无分支标量代码可获得 1.0 到 1.25 倍收益；对 64 位整数，收缩操作无法从 SIMD 指令获益，在较高选择率（命中比例较高）下，SIMD 实现甚至比标量代码更慢。由于 8 位和 16 位值缺乏原生 `gather` 指令，其他数据类型的性能收益几乎相同。需要指出，真正关键的是命中元组的分布：即使对于高过滤性（命中比例很低）的谓词，例如数据具有（自然）顺序时，也可能获得 1.25 倍加速。

![图 8：选择性为 20% 时，SIMD 谓词求值在不同整数位宽上的加速比。](assets/figure-08-simd-speedup.png)

**图 8：选择性为 20% 时， $l \le A \le r$ 型 SIMD 谓词求值的加速比。**

![图 9：第二个谓词选择性固定为 40% 时，前置谓词选择性对追加限制求值成本的影响。](assets/figure-09-additional-restriction-selectivity.png)

**图 9：第二个谓词选择性固定为 40% 时，追加限制在不同首个谓词选择性下的表现。**

这些 SIMD 算法只适用于整数数据。其他数据类型和非 SARGable 谓词回退到标量实现。不过 Data Blocks 会把数据压缩为字节可寻址整数，包括字符串属性，因此当 OLAP 负载访问大量 Data Blocks 时能显著受益。

## 5. 评估

我们在 HyPer 查询引擎中评估了解释型向量化扫描、SIMD 优化谓词求值和压缩 Data Blocks。该查询引擎属于完整的主内存数据库系统 HyPer，后者支持 SQL-92 查询和 ACID 事务。实验还比较了字节可寻址压缩与 SIMD 优化水平 bit-packing，以解释为何拒绝 sub-byte 编码。

除特别说明外，实验运行在一台 4 路 Intel Xeon X7560 NUMA 机器上：主频 2.27 GHz（最高睿频 2.67 GHz），每颗 CPU 有 8 核、16 个硬件上下文和 24 MB 共享 L3 cache，机器配备 1 TB DDR3 主内存（每颗 CPU 256 GB），运行 Linux 3.19。针对 AVX2 ISA 的实验使用 Intel Haswell i5-4670T：主频 2.3 GHz（最高睿频 3.3 GHz），16 GB DDR3 内存和 6 MB 共享 L3 cache。

### 5.1 压缩率

我们使用 TPC-H scale factor 100、IMDB 最大关系 `cast_info`，以及 1987 年 10 月至 2008 年 4 月美国所有商业航班的到达/起飞明细数据集评估压缩率（数据来源：`http://stat-computing.org/dataexpo/2009/`）。Vectorwise 是 MonetDB/X100 [5] 的商业版本，其轻量压缩方案通过称为 patching 的技术处理不可压缩值（离群值）；PFOR（Frame of Reference）、PFOR-DELTA（基于 PFOR 的 delta 编码）和 PDICT（字典编码）中的 “P” 即指 patching [40, 38]，适用处还使用 run-length encoding。相比 HyPer，Vectorwise 平均节省约 25% 更多空间，但查询性能较差。Vectorwise 的压缩方案主要面向数据库不能放入内存时加速磁盘加载；内存驻留压缩数据的处理速度虽可接受，却可能慢于未压缩数据 [2]。在 SF10 上，Vectorwise 压缩存储执行 TPC-H Q1 和 Q6 分别比未压缩存储慢 18% 和 38%。Vectorwise 的点访问总是以扫描完成，只是扫描范围会由索引缩小。

**表 1：TPC-H、IMDB `cast_info` 与航班明细数据库在 HyPer 和 Vectorwise 中的空间占用。**

| 存储状态 | 系统/来源 | TPC-H SF100 | IMDB cast_info | Flights |
| --- | --- | ---: | ---: | ---: |
| 未压缩 | CSV | 107 GB | 1.4 GB | 12 GB |
| 未压缩 | HyPer | 126 GB | 1.8 GB | 21 GB |
| 未压缩 | Vectorwise | 105 GB | 0.72 GB | 11 GB |
| 压缩 | HyPer | 66 GB | 0.50 GB | 4.2 GB |
| 压缩 | Vectorwise | 54 GB | 0.24 GB | 3.2 GB |

Data Blocks 则假设大部分数据在主内存中，性能目标是压缩后查询和事务处理至少不慢于未压缩内存存储。图 10 考察从 $2^{11}$ 条记录到默认 $2^{16}$ 条记录的不同块大小。实验显示，Data Block 太小时，块元数据开销会恶化压缩率；默认每块 $2^{16}$ 条记录在压缩率和查询处理速度之间取得良好平衡，因为多数值仍能压缩为小整数类型。

![图 10：Data Block 大小变化时，TPC-H、IMDB cast_info 和航班数据集的压缩率。](assets/figure-10-compression-ratio.png)

**图 10：TPC-H（scale factor 100）、IMDB `cast_info` 和航班到达/起飞明细数据集在不同 Data Block 大小下的压缩率（相对于未压缩存储）。**

### 5.2 查询性能

TPC-H scale factor 100 实验比较了 HyPer 中未压缩存储上的 JIT 扫描、未压缩存储上的向量化扫描，以及压缩 Data Block 上的向量化扫描。64 个硬件线程参与，运行时间取多次测量中位数。

结果表明，用向量化扫描替代 JIT 扫描不会显著改变查询性能；把 SARGable 谓词下推到向量化扫描也类似。但向量化扫描的编译时间几乎只有 JIT 扫描代码的一半。仅使用 Data Blocks 的压缩方面时，查询性能也基本不变。若把 SARGable 谓词和 SMA 下推到 Data Block 扫描中，TPC-H 几何平均运行时间提升约 26%。本文的 SARGing 实现按设计依赖 SMA 的块跳过，因此无法单独测量没有 SMA 块跳过时 SARG 谓词的影响；不过 TPC-H 中的值均匀分布，实验实际没有跳过任何块，收益完全来自对压缩数据向量执行高效的 SIMD 谓词求值。加入 PSMA 后，在默认 TPC-H 上没有显著额外收益。另与 Vectorwise 的未压缩和压缩存储比较：数据驻留内存时，Vectorwise 的未压缩格式比压缩格式约快 8%，表明即使用轻量压缩也很难仅凭压缩获得加速。

为了展示 PSMA 在更现实场景中的影响，我们又把 `lineitem` 的每个 Data Block 按 `l_shipdate` 块内排序。虽然每块仍覆盖数据集的所有年份，但块内日期有序。对 TPC-H Q6，PSMA 带来显著额外加速。航班数据集上的一个查询收益更高：查询 1998 到 2008 年飞往 SFO 的 carrier 及平均到达延迟。关系天然按日期排序，大多数块被 SMA 跳过，剩余块再由 PSMA 根据目的机场限制缩小扫描范围；相比未压缩格式上的 JIT 扫描，运行时间提升超过 20 倍。

![图 11：在块内按 `l_shipdate` 排序后，TPC-H Q6 从 PSMA 获得额外加速。](assets/figure-11-q6-speedup.png)

**图 11：TPC-H Q6（scale factor 100）在块内排序数据（+SORT）上的加速比。**

**表 2：TPC-H（scale factor 100）在 HyPer 与 Vectorwise 的未压缩、压缩数据库上采用不同扫描类型时的运行时间（“相对基线”列中，HyPer 各项相对其 JIT 未压缩扫描，Vectorwise 压缩存储相对其未压缩存储）。**

| 扫描类型 | 几何平均 | 总时间 | 相对基线 |
| --- | ---: | ---: | ---: |
| HyPer JIT 未压缩扫描 | 0.586s | 21.7s | — |
| HyPer 向量化未压缩扫描 | 0.583s | 21.6s | 1.01x |
| + SARG | 0.577s | 21.8s | 1.02x |
| Data Blocks 压缩扫描 | 0.555s | 21.5s | 1.06x |
| + SARG/SMA | 0.466s | 20.3s | 1.26x |
| + PSMA | 0.463s | 20.2s | 1.27x |
| Vectorwise 未压缩存储 | 2.336s | 74.4s | — |
| Vectorwise 压缩存储 | 2.527s | 78.5s | 0.92x |

### 5.3 OLTP 性能

为了衡量访问 Data Block 中单条记录相对未压缩 chunk 的开销，我们在压缩的 TPC-H SF100 `customer` 关系（1500 万条记录）上做随机点查实验。若存在主键索引，访问 Data Block 中记录约有 60% 开销。若没有主键索引，所有查找都以扫描完成；此时 Data Block 扫描可能快于未压缩 chunk，因为 SMA 和 PSMA 可以缩小扫描范围。若 `customer` 按 `c_custkey` 保持 `dbgen` 生成顺序，SMA/PSMA 有帮助；若打乱顺序，则不能缩小扫描范围。因此，SMA/PSMA 并不是 OLTP 负载中传统索引结构的通用替代。Vectorwise 没有传统索引结构，其随机点查吞吐仅为每秒 17 次。

**表 3：TPC-H SF100 上随机点查 `select * from customer where c_custkey = randomCustKey()` 的吞吐（lookups/s）；比较有无 `c_custkey` 主键索引、JIT/向量化未压缩扫描，以及有无 PSMA 的 Data Block 扫描。**

| 存储/扫描方式 | 索引 | Ordered⋆ | Shuffled◦ |
| --- | --- | ---: | ---: |
| 未压缩 JIT | PK index | 551,268 | 545,554 |
| 未压缩 JIT | no index | 36 | 36 |
| 未压缩 Vectorized | PK index | 550,661 | 566,893 |
| 未压缩 Vectorized | no index | 26 | 26 |
| Data Blocks | PK index | 301,750 | 274,198 |
| Data Blocks | no index | 17,508 | 41 |
| Data Blocks + PSMA | PK index | 276,014 | 294,291 |
| Data Blocks + PSMA | no index | 71,587 | 40 |

- ⋆ `customer` 关系按 `dbgen` 生成的 `c_custkey` 顺序排列。
- ◦ 打乱后的 `customer` 关系（不再按 `c_custkey` 排序）：SMA/PSMA 无法再缩小扫描范围。

我们还运行了 5 warehouse 的 TPC-C。第一组实验只压缩旧的 `neworder` 记录，这符合冷数据使用场景：未压缩存储吞吐 89,229 tps，冷 `neworder` 记录存 Data Blocks 时为 88,699 tps。开销来自每次访问时判断 chunk 是否压缩。第二组实验只执行只读 TPC-C 事务 `order status` 和 `stock level`，并比较完整未压缩 TPC-C 数据库与完全存入 Data Blocks 的数据库：未压缩为 119,889 tps，Data Blocks 为 109,649 tps，差异 9%。这说明即使单记录查找吞吐下降 60%，在真实事务负载中，访问冷压缩数据时这也只表现为较低百分比的开销。由于 Data Blocks 主要面向 OLAP 工作负载，我们省略了混合负载 CH-benCHmark [7]；我们对 TPC-H 与 TPC-C 的全面评估覆盖了 CH-benCHmark 的两个极端，我们预计混合负载的结果位于二者之间。

### 5.4 字节可寻址性的优势

sub-byte 编码（例如 BitWeaving [22]）可获得更高压缩率，但会伤害点查和低选择性扫描。我们构造三列 $A$、 $B$、 $C$，各含 $2^{16}$ 个整数值，其中 $A$、 $B$ 的值域为 $[0,2^{16}]$， $\mathrm{dom}(C)=[0,2^8]$。这使水平 bit-packing 可分别压成 17 位或 9 位；这些值域有意比 2 字节和 1 字节截断范围多一位，对 Data Blocks 是最差情况，因为它被迫使用 4 字节和 2 字节代码。此时 bit-packing 压缩率几乎高一倍。

工作负载是对 $A$ 求值 $l\le A\le r$，并把匹配元组解包到输出缓冲区。我们使用 Haswell i5-4670T 和 AVX2，水平 bit-packing 代码来自高度 SIMD 优化的实现 [27]；唯一扩展是增加一个按给定位置解包单条元组的函数。

首先比较不解包时的谓词求值成本。bit-packing 返回 bitmap，Data Blocks API 返回 32 位整数位置向量。为公平起见，bit-packing 的 bitmap 被转换为位置向量。结果显示 Data Blocks 对选择性变化很稳健；水平 bit-packing 则受分支预测失败影响。使用预计算位置表后 bit-packing 也更稳健，但 Data Blocks 的谓词求值仍快 1.8 倍。

![子图 (a)：水平 bit-packing 与 Data Blocks 的 SARGable 谓词求值成本对比。](assets/figure-12a-bit-packing-sargable-predicate.png)

**子图 (a)：在不同选择性下求值 $l \le A \le r$ 型 SARGable 谓词的成本。**

然后比较解包性能。bit-packing 有两种替代：

- 位置访问：按匹配位置用标量代码逐个解包。
- 全部解包再过滤：先用 SIMD 解包所有元组，再按位置向量过滤。

Data Blocks 在几乎所有情况下都优于 bit-packing，只有 100% 元组都命中时 bit-packing 约快 9%。当命中率低于 20% 时，bit-packing 的位置访问表现较好；超过 20% 时，全解包再过滤因 SIMD 更好。中等选择性下，bit-packing 的解包成本显著更高，因为大量非命中元组也被解包；与 SARGing 相比，解包在所有情况下都占主导。例如 10% 元组命中时，Data Blocks 和 bit-packing 分别只把 10% 和 5% 的周期花在谓词求值，而分别有 90% 和 95% 的时间用于解包。选择 10% 均匀分布元组时，Data Block 提取所选元组超过 3 倍更快，选择本身也快 1.8 倍。

![图 12(b)：不同选择性下解包匹配元组成本对比](assets/figure-12b-bit-packing-unpacking.png)

**子图 (b)：解包匹配元组（3 个属性）的成本。**

**图 12：水平 bit-packing 与采用字节可寻址压缩方案的 Data Blocks 对比。**

当 SARGable 谓词选出稀疏元组集合时，只有单个元组能够快速按位置访问和解压，早期选择才会带来收益；反之，命中集合越大、越稠密，早期谓词求值就越没有意义。

由于 HyPer 必须支持快速访问单条压缩记录，并在中等选择性扫描上保持稳健性能，我们决定不在 Data Blocks 中使用 bit-packing。本文有意不展示 vertical bit-packing 的结果，因为它以更高的解压成本换取更快的 SARGing，更不适合该高性能 OLTP/OLAP 系统。不过 Li 等人 [21] 的近期工作显著改善了 vertical bit-packed 数据上的 SARGing，可能为其带来新的用途，例如作为辅助索引。

## 6. 结论

本文目标是在高性能混合 OLTP/OLAP 数据库中降低主内存占用，同时不牺牲查询和事务性能。为此，我们提出 Data Blocks：一种面向混合数据库系统的新型压缩列式存储格式。该格式进一步使用 PSMA 进行轻量块内索引以提升扫描性能，并使用 SIMD 优化谓词求值。

Data Blocks 的细粒度自适应性要求把 JIT 编译查询执行与向量化扫描结合，才能同时获得较低编译时间和较高查询执行性能。本文展示了将这些技术整合到完整混合 OLTP/OLAP 系统中的蓝图，并在附录中讨论了进一步优化机会。

## 附录

### A. 向量大小对查询性能的影响

TPC-H 100 实验显示，向量过小时查询运行时间略升，原因是函数调用等解释开销更高；向量大到超过 cache 后，记录在被推入 JIT 编译查询管线前会被驱逐到较慢主内存，查询性能也会下降。

![图 13：TPC-H 100 查询运行时间几何平均值随向量大小变化。](assets/figure-13-vector-size.png)

**图 13：TPC-H 100 查询运行时间的几何平均值随向量大小的变化。**

### B. PSMA 实现

PSMA 构建和探测前，值先转换为相对当前 Data Block 最小值的 Delta。构建过程扫描数据块一次，记录某个值对应槽位中的首次和最后一次出现范围。查询等值谓词时，直接用查询常量计算表项，得到潜在扫描范围。

**代码清单：PSMA 的构建与探测。**

```cpp
// Compute the PSMA slot for a given value
uint32_t getPSMASlot(T value, T min) {
  // d = delta
  uint64_t d = value - min;
  // r = remaining bytes (note: clz is undefined for 0)
  uint32_t r = d ? (7 - (__builtin_clzll(d) >> 3)) : 0;
  // m = most significant non-zero byte
  uint64_t m = (d >> (r << 3));
  // return the slot in PSMA array
  return m + (r << 8);
}

// Initialize all slots to empty ranges
for (auto& entry : psma)
  entry = {0, 0};
// Update ranges for all attribute values
for (uint32_t tid = 0; tid != values.size(); ++tid) {
  auto& entry = psma[getPSMASlot(values[tid],min)];
  if (entry.empty())
    entry = {tid, tid + 1};
  else
    entry.end = tid + 1;
}

// value = query constant of an equality predicate
auto scanRange = psma[getPSMASlot(value, min)];
```

### C. 查找初始匹配项的 SIMD 实现

下面的代码清单给出 `find-matches` 实现的细节：它使用预计算表把 bit mask 映射为匹配位置。`matchTable` 只有 256 个表项，每项可保存 8 个匹配位置；通常一次并行比较的元素更多，因此需要多次查表。这里每轮对 32 个 8 位整数求值，所以共执行 4 次查表。

**代码清单：查找初始匹配项所用的声明（Declarations）。**

```cpp
// Vector of 8 32-bit integers.
typedef union {
  int32_t cell[8];
  __m256i reg256;
  __m128i reg128[2];
} vector8_int32;

using matchTableEntry = vector8_int32;
const matchTableEntry matchTable[256]{
  {{-256,-256,-256,-256,-256,-256,-256,-256}},
  {{1,-255,-255,-255,-255,-255,-255,-255}},
  {{257,-255,-255,-255,-255,-255,-255,-255}},
  // ...
  {{263,519,775,1031,1287,1543,1799,-249}},
  {{8,264,520,776,1032,1288,1544,1800}}
};
```

**代码清单：查找匹配函数（Find matches function）。**

```cpp
if (reinterpret_cast<uintptr_t>(&column[from])%32) {
  // Process non-32-byte aligned elements sequentially
  ...
  // Recurse
} else {
  // Process 32-byte aligned elements (using SIMD/AVX2)
  const uint32_t simdWidth=32;
  const uint32_t numSimdIterations=(to-from)/simdWidth;
  const __m256i comparisonValueVec=set(comparisonValue);
  const __m256i vec16=_mm256_set1_epi32(16);
  uint32_t* writer=matches;
  for (uint32_t i=0; i!=numSimdIterations; i++) {
    uint32_t scanPos=from+(i*simdWidth);
    // Load and compare 32 values
    __m256i attributeVec=_mm256_load_si256(
      reinterpret_cast<__m256i*>(&column[scanPos]));
    __m256i selMask=cmp(attributeVec,comparisonValueVec);
    int bitMask=_mm256_movemask_epi8(selMask);
    // Lookup match positions and update positions vector
    auto& matchEntry0=matchTable[bitMask&0xFF];
    __m256i scanPosVec0=_mm256_set1_epi32(scanPos);
    _mm256_storeu_si256(reinterpret_cast<__m256i*>(writer),
      _mm256_add_epi32(scanPosVec0,
        _mm256_srai_epi32(matchEntry0.reg256,8)));
    writer+=static_cast<uint8_t>(matchEntry0.cell[0]);
    auto& matchEntry1=matchTable[(bitMask>>8)&0xFF];
    __m256i scanPosVec1=_mm256_set1_epi32(scanPos+8);
    _mm256_storeu_si256(reinterpret_cast<__m256i*>(writer),
      _mm256_add_epi32(scanPosVec1,
        _mm256_srai_epi32(matchEntry1.reg256,8)));
    writer+=static_cast<uint8_t>(matchEntry1.cell[0]);
    auto& matchEntry2=matchTable[(bitMask>>16)&0xFF];
    __m256i scanPosVec2=
      _mm256_add_epi32(scanPosVec0,vec16);
    _mm256_storeu_si256(reinterpret_cast<__m256i*>(writer),
      _mm256_add_epi32(scanPosVec2,
        _mm256_srai_epi32(matchEntry2.reg256,8)));
    writer+=static_cast<uint8_t>(matchEntry2.cell[0]);
    auto& matchEntry3=matchTable[(bitMask>>24)&0xFF];
    __m256i scanPosVec3=
      _mm256_add_epi32(scanPosVec1,vec16);
    _mm256_storeu_si256(reinterpret_cast<__m256i*>(writer),
      _mm256_add_epi32(scanPosVec3,
        _mm256_srai_epi32(matchEntry3.reg256,8)));
    writer+=static_cast<uint8_t>(matchEntry3.cell[0]);
  }
  // [...] Process remaining elements sequentially
  return writer-matches; // Number of matches
}
```

### D. 航班数据查询

我们在航班数据集上使用的查询如下：

```sql
select
  uniquecarrier as carrier,
  avg(arrdelay) as avgdelay
from
  flights
where
  year between 1998 and 2008
  and dest = 'SFO'
group by
  uniquecarrier
order by
  avgdelay desc
```

### E. 进一步优化

向量化扫描向 JIT 编译管线供给数据后，打开了更多优化空间。一个研究方向是在向量化扫描中加入除 SARGable 谓词求值外的更多 SIMD 处理；逐元组 JIT 引擎生成的编译循环通常无法进行 SIMD 处理，而向量化扫描提供了这种可能。

一种思路是为向量化扫描加入 eager aggregation [36]：只在一个 chunk 内计算算术表达式并求聚合，所得预聚合数据再由真正的聚合算子重新聚合；对于非整体聚合，其变换方式与分布式、并行及 eager aggregation 通常采用的方式相同。该优化主要针对只依赖扫描、预计分组很少的聚合，例如 TPC-H Q1、Q6。在未来工作中，我们计划为未压缩 chunk 和压缩 Data Blocks 上的向量化扫描实现这种早期聚合。

另一机会是提前探测 JIT 编译查询管线上游的 hash join。向量化扫描的 probe 端开始运行时，JIT 管线中 hash join 的 build 端已经物化。数据仓库负载中这类 join 常常选择性很高，例如事实表探测受限制的维表；若在向量化扫描内部提前探测 probe 端，就能避免访问那些随后会被 join 消除的事实表记录，也不必扫描和解压其余属性。Vectorwise 使用 bloom filter 实现这种探测 [29]。

探测 bloom filter 比完整 hash 查找便宜有两个原因。第一，bloom filter 比完整 hash table 小得多，通常能装入较低层级的 CPU cache。第二，JIT 编译的 hash 查找本身虽只需很少指令，但所在循环还包含同一查询管线后续所有算子的代码；代码路径很长，CPU 即使能在停顿时深度推测执行，也不大可能跨越整条复杂路径一直推测到下一次循环迭代，即下一条输入元组。因此，JIT 编译 bloom filter 通常一次只查一个元组；若 filter 大于 cache，同时只能有一个未完成内存加载，无法利用现代硬件并发处理多个 cache miss 的能力，也就无法用满内存带宽。相比之下，向量化扫描中的 bloom filter 探测可实现为没有元组间依赖的简单布尔查找循环，容易产生足够多的并行内存加载以饱和带宽。

HyPer 在 hash table pointer 中内建了一种与 bloom filter 类似的早期探测形式，即 tagged hash table pointer [20]，并已用于 JIT 编译管线的逐元组早期探测。把 key 向量的这种探测直接放到向量化扫描中、紧接 SARGable 谓词求值之后（见图 14），初步实验在 TPC-H Q3–Q5、Q7–Q8、Q10–Q14、Q21–Q22 上获得显著收益，查询运行时间几何平均提升 1.2 倍；但对扫描中的所有 join 都执行早期测试也使相当一部分其他查询变慢。

这引出了第三个机会：让查询处理自适应。Vectorwise 的 Micro Adaptivity [29] 会在运行时尝试特定向量化函数的不同实现（“flavors”）并监控性能。由于一个查询内同一向量化函数可能调用数百万次，自适应表达式求值器可以实验不同 flavor，并在大多数时间坚持使用当前表现最好的版本，从而使查询性能更稳健。在逐元组 JIT 编译管线中，每个二元决策点都会使可能的代码路径数翻倍，重新导致较长编译时间，因此无法采用这种自适应算法；向量化扫描则可以。实验以 micro-adaptivity 决定是否在扫描中启用早期 join 测试，从而避免了性能惩罚。

![图 14：对 Data Blocks 返回的匹配 key 向量执行早期探测；hash table 中的 pointer tags 用于过滤不在任一 bucket 中的 key。](assets/figure-14-early-probing.png)

**图 14：对 Data Blocks 返回的匹配 key 向量执行早期探测；hash table 中的 pointer tags 用于过滤不属于任何 bucket 的 key（参见 [20] 的 tagged hash table pointers）。**

### F. TPC-H 结果

**表 4：TPC-H SF100 各查询的运行时间与编译时间（括号内）。依次比较：(i) 未压缩数据上的 JIT 编译逐元组扫描；(ii) 未压缩数据上的向量化扫描；(iii) 加 SARGable 谓词求值的未压缩向量化扫描；(iv) 压缩 Data Block 向量化扫描；(v) 加 SARGable 谓词求值和 SMA；(vi) 再加 Positional SMA 索引。**

| 查询 | JIT scan | Vectorized scan | +SARG | Data Block scan | +SARG/SMA | +PSMA | over JIT |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Q1 | 0.388s (45ms) | 0.373s (29ms) | 0.539s | 0.431s | 0.477s | 0.478s | 0.81x |
| Q2 | 0.085s (177ms) | 0.097s (89ms) | 0.086s | 0.092s | 0.086s | 0.086s | 1.00x |
| Q3 | 0.731s (64ms) | 0.723s (34ms) | 0.812s | 0.711s | 0.634s | 0.627s | 1.17x |
| Q4 | 0.491s (50ms) | 0.508s (27ms) | 0.497s | 0.502s | 0.457s | 0.454s | 1.08x |
| Q5 | 0.655s (120ms) | 0.662s (57ms) | 0.645s | 0.691s | 0.658s | 0.655s | 1.00x |
| Q6 | 0.267s (20ms) | 0.180s (11ms) | 0.114s | 0.188s | 0.040s | 0.040s | 6.70x |
| Q7 | 0.600s (124ms) | 0.614s (62ms) | 0.659s | 0.632s | 0.557s | 0.548s | 1.09x |
| Q8 | 0.409s (171ms) | 0.420s (78ms) | 0.401s | 0.505s | 0.458s | 0.460s | 0.89x |
| Q9 | 2.429s (121ms) | 2.380s (59ms) | 2.357s | 2.423s | 2.439s | 2.453s | 0.99x |
| Q10 | 0.638s (96ms) | 0.633s (50ms) | 0.691s | 0.614s | 0.521s | 0.512s | 1.25x |
| Q11 | 0.094s (114ms) | 0.092s (56ms) | 0.092s | 0.087s | 0.082s | 0.081s | 1.16x |
| Q12 | 0.413s (58ms) | 0.447s (32ms) | 0.430s | 0.381s | 0.305s | 0.305s | 1.35x |
| Q13 | 6.695s (45ms) | 6.766s (27ms) | 6.786s | 7.260s | 7.132s | 7.098s | 0.94x |
| Q14 | 0.466s (41ms) | 0.410s (22ms) | 0.438s | 0.213s | 0.145s | 0.140s | 3.33x |
| Q15 | 0.441s (48ms) | 0.440s (37ms) | 0.434s | 0.359s | 0.278s | 0.275s | 1.60x |
| Q16 | 0.831s (99ms) | 0.836s (55ms) | 0.842s | 0.662s | 0.669s | 0.664s | 1.25x |
| Q17 | 0.427s (74ms) | 0.439s (41ms) | 0.436s | 0.504s | 0.490s | 0.487s | 0.88x |
| Q18 | 2.496s (91ms) | 2.418s (49ms) | 2.401s | 2.379s | 2.366s | 2.394s | 1.04x |
| Q19 | 1.061s (70ms) | 1.119s (34ms) | 1.125s | 0.682s | 0.528s | 0.521s | 2.04x |
| Q20 | 0.602s (108ms) | 0.596s (54ms) | 0.610s | 0.577s | 0.529s | 0.530s | 1.14x |
| Q21 | 1.223s (129ms) | 1.176s (65ms) | 1.166s | 1.212s | 1.142s | 1.136s | 1.08x |
| Q22 | 0.265s (81ms) | 0.321s (48ms) | 0.261s | 0.391s | 0.278s | 0.277s | 0.96x |
| Sum | 21.708s (1945ms) | 21.649s (1016ms) | 21.822s | 21.497s | 20.271s | 20.179s |  |
| Geometric mean | 0.586s (78ms) | 0.583s (42ms) | 0.577s | 0.555s | 0.466s | 0.463s | 1.27x |

## 参考文献

- [1] D. Abadi, S. Madden, and M. Ferreira. Integrating Compression and Execution in Column-oriented Database Systems. In SIGMOD, 2006.
- [2] Actian Corporation. Actian Analytics Database - Vector Edition 3.5, 2014.
- [3] A. Ailamaki, D. J. DeWitt, M. D. Hill, and M. Skounakis. Weaving Relations for Cache Performance. In VLDB, 2001.
- [4] R. Barber, G. Lohman, V. Raman, R. Sidle, S. Lightstone, and B. Schiefer. In-memory BLU acceleration in IBM's DB2 and dashDB: Optimized for modern workloads and hardware architectures. In ICDE, 2015.
- [5] P. A. Boncz, M. Zukowski, and N. Nes. MonetDB/X100: Hyper-Pipelining Query Execution. In CIDR, 2005.
- [6] J. Chhugani, A. D. Nguyen, V. W. Lee, W. Macy, M. Hagog, Y.-K. Chen, et al. Efficient Implementation of Sorting on Multi-core SIMD CPU Architecture. PVLDB, 1(2), 2008.
- [7] R. L. Cole, F. Funke, L. Giakoumakis, W. Guy, A. Kemper, S. Krompass, H. A. Kuno, R. O. Nambiar, T. Neumann, M. Poess, K. Sattler, M. Seibold, E. Simon, and F. Waas. The mixed workload CH-benCHmark. In Proceedings of the Fourth International Workshop on Testing Database Systems, DBTest 2011, Athens, Greece, June 13, 2011, page 8, 2011.
- [8] J. DeBrabant, J. Arulraj, A. Pavlo, M. Stonebraker, S. Zdonik, et al. A Prolegomenon on OLTP Database Systems for Non-Volatile Memory. PVLDB, 7(14), 2014.
- [9] J. DeBrabant, A. Pavlo, S. Tu, M. Stonebraker, and S. B. Zdonik. Anti-Caching: A New Approach to Database Management System Architecture. PVLDB, 6(14), 2013.
- [10] C. Diaconu, C. Freedman, E. Ismert, P. Larson, P. Mittal, R. Stonecipher, et al. Hekaton: SQL Server's Memory-Optimized OLTP Engine. In SIGMOD, 2013.
- [11] A. Eldawy, J. J. Levandoski, and P. Larson. Trekking Through Siberia: Managing Cold Data in a Memory-Optimized Database. PVLDB, 7(11), 2014.
- [12] F. Färber, S. K. Cha, J. Primsch, C. Bornhövd, S. Sigg, and W. Lehner. SAP HANA Database: Data Management for Modern Business Applications. SIGMOD Record, 40(4), 2011.
- [13] Z. Feng, E. Lo, B. Kao, and W. Xu. ByteSlice: Pushing the Envelope of Main Memory Data Processing with a New Storage Layout. In SIGMOD, 2015.
- [14] A. Floratou, U. F. Minhas, and F. Özcan. SQL-on-Hadoop: Full Circle Back to Shared-nothing Database Architectures. PVLDB, 7(12), 2014.
- [15] F. Funke, A. Kemper, and T. Neumann. Compacting Transactional Data in Hybrid OLTP&OLAP Databases. PVLDB, 5(11), 2012.
- [16] A. Kemper and T. Neumann. HyPer: A Hybrid OLTP&OLAP Main Memory Database System based on Virtual Memory Snapshots. In ICDE, 2011.
- [17] J. Krüger, C. Kim, M. Grund, N. Satish, D. Schwalb, J. Chhugani, et al. Fast Updates on Read-Optimized Databases Using Multi-Core CPUs. PVLDB, 5(1), 2011.
- [18] P. Larson, C. Clinciu, E. N. Hanson, A. Oks, S. L. Price, S. Rangarajan, et al. SQL Server Column Store Indexes. In SIGMOD, 2011.
- [19] C. Lattner and V. Adve. LLVM: A Compilation Framework for Lifelong Program Analysis & Transformation. In CGO, 2004.
- [20] V. Leis, P. A. Boncz, A. Kemper, and T. Neumann. Morsel-driven Parallelism: A NUMA-aware Query Evaluation Framework for the Many-Core Age. In SIGMOD, 2014.
- [21] Y. Li, C. Chasseur, and J. M. Patel. A Padded Encoding Scheme to Accelerate Scans by Leveraging Skew. In SIGMOD, 2015.
- [22] Y. Li and J. M. Patel. BitWeaving: Fast Scans for Main Memory Data Processing. In SIGMOD, 2013.
- [23] G. Moerkotte. Small Materialized Aggregates: A Light Weight Index Structure for Data Warehousing. In VLDB, 1998.
- [24] T. Mühlbauer, W. Rödiger, R. Seilbeck, A. Reiser, A. Kemper, and T. Neumann. Instant Loading for Main Memory Databases. PVLDB, 6(14), 2013.
- [25] T. Neumann. Efficiently Compiling Efficient Query Plans for Modern Hardware. PVLDB, 4(9), 2011.
- [26] O. Polychroniou, A. Raghavan, and K. A. Ross. Rethinking SIMD Vectorization for In-Memory Databases. In SIGMOD, 2015.
- [27] O. Polychroniou and K. A. Ross. Efficient Lightweight Compression Alongside Fast Scans. In DaMoN, 2015.
- [28] M. Pöss and D. Potapov. Data Compression in Oracle. In VLDB, 2003.
- [29] B. Raducanu, P. A. Boncz, and M. Zukowski. Micro Adaptivity in Vectorwise. In SIGMOD, 2013.
- [30] V. Raman, G. Attaluri, R. Barber, N. Chainani, D. Kalmuk, V. KulandaiSamy, et al. DB2 with BLU Acceleration: So Much More Than Just a Column Store. PVLDB, 6(11), 2013.
- [31] J. Sompolski, M. Zukowski, and P. A. Boncz. Vectorization vs. Compilation in Query Execution. In DaMoN, 2011.
- [32] M. Then, M. Kaufmann, F. Chirigati, T.-A. Hoang-Vu, K. Pham, et al. The More the Merrier: Efficient Multi-source Graph Traversal. PVLDB, 8(4), 2014.
- [33] S. D. Viglas. Data Management in Non-Volatile Memory. In SIGMOD, 2015.
- [34] S. Wanderman-Milne and N. Li. Runtime Code Generation in Cloudera Impala. DEBU, 37(1), 2014.
- [35] T. Willhalm, N. Popovici, Y. Boshmaf, H. Plattner, A. Zeier, et al. SIMD-scan: Ultra Fast In-memory Table Scan Using On-chip Vector Processing Units. PVLDB, 2(1), 2009.
- [36] W. Yan and P.-A. Larson. Eager aggregation and lazy aggregation. In VLDB, 1995.
- [37] J. Zhou and K. A. Ross. Implementing Database Operations Using SIMD Instructions. In SIGMOD, 2002.
- [38] M. Zukowski and P. A. Boncz. Vectorwise: Beyond Column Stores. DEBU, 35(1), 2012.
- [39] M. Zukowski, S. Héman, N. Nes, and P. A. Boncz. Super-Scalar RAM-CPU Cache Compression. In ICDE, 2006.
- [40] M. Zukowski, M. van de Wiel, and P. A. Boncz. Vectorwise: A Vectorized Analytical DBMS. In ICDE, 2012.
