---
paper_id: generic-database-cost-models-hierarchical-memory-systems
title: Generic Database Cost Models for Hierarchical Memory Systems
language: zh-CN
source: source.pdf
---

# Generic Database Cost Models for Hierarchical Memory Systems（中文译文）

## 译者说明

本文依据同目录的 `source.pdf` 翻译。章节、图表、公式、算法、代码与参考文献按原文结构保留。

- **作者**：Stefan Manegold、Peter Boncz、Martin L. Kersten
- **单位**：CWI, Kruislaan 413, 1098 SJ Amsterdam, The Netherlands
- **邮箱**：`{S.Manegold,P.Boncz,M.L.Kersten}@cwi.nl`
- **发表信息**：Proceedings of the 28th VLDB Conference, Hong Kong, China, 2002

## 摘要

准确预测算子执行时间是数据库查询优化的前提。尽管面向传统磁盘数据库管理系统（DBMS）的代价建模已得到广泛研究，但主存 DBMS 中的代价建模仍是一个悬而未决的问题。近期的数据库研究表明，内存访问正日益成为数据库操作中一项显著的——甚至可能是主要的——代价组成部分。如果使用得当，位于 CPU 与主存之间、通常以级联层次组织的快速小容量缓存（cache）有助于降低内存访问代价；然而，它们也使代价估算问题变得更加复杂。

本文提出一种为数据库操作构建精确代价函数的通用技术。我们识别出少数几种基本内存访问模式，并给出代价函数以估算它们在存储层次每一级上的访问代价。这些代价函数经过参数化处理，能够恰当地适配各种硬件特性。通过组合这些基本模式，我们可以描述数据库操作的内存访问模式；而数据库操作的代价函数则可以据此由基本模式的代价函数自动组合推导得出。

为验证我们的方法，我们在自研 DBMS 原型 Monet 上开展了实验。本文呈现的结果证实了我们的代价模型对不同操作的准确性。

除用于查询优化之外，我们的模型不仅能为主存 DBMS 中的算法调优提供洞见，也同样适用于配备大型主存缓冲缓存（buffer cache）的磁盘 DBMS。

## 1 引言

数据库代价模型为查询优化器推导高效执行计划奠定了基础。这类模型由两部分构成：逻辑组件（logical component）和物理组件（physical component）。前者面向所涉及数据量的估算，通常利用数据库中存储数据的统计信息来预测每个算子需要处理的数据量。其隐含假设是：需要处理数据量更少的查询计划也会消耗更少资源，并且/或者求值耗时更短。逻辑代价组件仅取决于数据库中存储的数据、查询中的算子以及这些算子的求值顺序（由查询执行计划指定）。因此，逻辑代价组件独立于每个算子所采用的算法和/或实现。

（中间）结果集大小估算问题在文献中已得到深入研究 [11, 5, 12]。本文聚焦于物理代价组件，因此假设存在一个能够完美预测数据量的神谕（oracle）。

在给定数据量的前提下，物理代价组件用于区分每个算子不同算法及实现的代价。查询优化器利用这一信息为每个算子选择最合适的算法和/或实现。

鉴于磁盘访问曾是占主导地位的代价因素，早期的物理代价函数仅统计各算法需执行的 I/O 操作次数 [4]。任何将一页从磁盘加载到内存缓冲池，或将一页从缓冲池写回磁盘的操作，均计为一次 I/O 操作。然而，磁盘系统单次 I/O 操作的（时间）代价随访问模式的不同而存在显著差异：顺序读写连续页面时每页的代价低于以随机顺序访问分散页面。因此，更精确的代价模型区分随机 I/O 与顺序 I/O。顺序 I/O 的代价计算为数据量[^1]除以 I/O 带宽，而随机 I/O 的代价还需额外考虑每次操作的寻道延迟（seek latency）。

随着内存芯片价格下降而容量增长，主存容量也随之扩大。因此，越来越多的查询处理工作都在主存中完成，力求尽可能减少磁盘访问以避免 I/O 瓶颈。由此，纯 CPU 时间对整体查询求值时间的贡献变得更为重要。代价模型随之扩展以对 CPU 代价建模，通常以 CPU 周期数表示（再除以 CPU 时钟频率以获得实际耗时）。

CPU 代价曾用于涵盖内存访问代价 [6, 17]。这隐含地假设主存访问代价是均匀的，即与所访问的内存地址以及不同数据项的访问顺序无关。然而，近期数据库研究表明，这一假设已经（不再）成立 [2, 7]。在采用分层存储系统的情况下，访问延迟会显著变化，具体取决于所请求的数据能否在（任一级）缓存中找到，还是必须从主存中获取。而各级缓存的状态（即其中存放的内容）又取决于应用的访问模式，即所需数据项被访问的顺序。此外，在 CPU 速度持续呈指数级增长的同时，过去十年间内存延迟却几乎没有改善[^2]。因此，内存访问已成为一项不可忽视的代价因素——不仅针对主存数据库如此——代价模型必须对此加以反映。

在查询执行方面，针对内存访问问题已设计出新的缓存感知（cache-conscious）数据结构 [13, 14, 1] 与算法 [15, 8]。然而，在代价建模方面，目前尚未见能够恰当考虑内存访问的已发表工作。

本文研究如何对数据库算子的内存访问代价进行建模。由于为各种操作手工推导出恰当的内存访问代价函数相当复杂，我们开发了一种能够自动推导此类代价函数的新技术。其基本思想是将算法的数据访问行为描述为若干基本访问模式（例如“顺序”或“随机”）的组合，而实际的代价函数则通过相应地组合这些基本模式的代价函数（由本文推导得出）来获得。借助一种统一涵盖主存访问与磁盘访问代价相关特性的硬件模型，将我们的方法扩展到同时考虑 I/O 是十分直接的。将 I/O 与内存代价模型汇聚到同一个公共框架中，是一种简化精确代价函数生成任务的新方法。

在第 2 节中，我们将讨论分层存储系统并介绍我们的统一硬件模型。第 3 节给出数据结构的简化抽象表示，并识别若干基本访问模式；利用这些工具，我们将通过组合基本模式来刻画数据库算法的数据访问模式。第 4 节推导各基本访问模式的代价函数，第 5 节给出获取复合访问模式代价函数的规则。第 6 节展示用于验证所得代价函数的实验结果，第 7 节给出结论。

[^1]: 即顺序 I/O 操作次数乘以页面大小。
[^2]: 更宽的总线与更高的时钟频率（例如 DDR-SDRAM 或 RAMBUS）有助于让内存带宽几乎以与 CPU 速度相当的步伐增长，但这些技术并不能改善内存访问延迟。

## 2 分层存储系统

### 2.1 缓存存储器

所有缓存架构的基本原理都是“引用局部性”（reference locality）。其假设是：在任意时刻，CPU（相应地即程序）反复访问的只是能够装入缓存的有限数据量。只有第一次访问是“慢”的，因为数据必须从主存加载。我们称之为强制性缓存缺失（compulsory cache miss）。随后（对相同数据或内存地址）的访问则是“快”的，因为数据此时已在缓存中可用。我们称之为缓存命中（cache hit）。

缓存通常在主存与 CPU 之间以多级级联方式组织。我们将各级缓存分别称为一级（L1）缓存、二级（L2）缓存，依此类推。在当今的计算机中，通常存在两级或三级缓存。L1 与 L2 往往集成在 CPU 芯片上，而 L3（若存在）则位于系统主板上。缓存越靠近 CPU，速度越快，容量也越小。

缓存由三个主要参数表征：容量（ $C$）、缓存行大小（ $B$）和相联度（ $A$）：

- **容量（ $C$）**。缓存容量定义其以字节为单位的总大小。典型缓存容量范围为 16 KB 至 8 MB。
- **缓存行大小（ $B$）**。缓存以缓存行（cache line）为单位组织，它是相邻缓存级别之间传输的最小单位。每当发生缓存缺失时，都会从下一级缓存或主存加载一整条缓存行（即多个连续的字），并通过宽总线并行传输该缓存行中的所有比特。这利用了空间局部性，提高了后续访问与引发缓存缺失的引用“相邻”数据时的缓存命中概率。典型缓存行大小范围为 16 字节至 128 字节。

    将缓存容量除以缓存行大小，即可得到缓存中可用缓存行的数量： $\verb0#0 = C / B$。缓存行也常被称为缓存块（cache block）。
- **相联度（ $A$）**。内存数据被加载到哪一条缓存行取决于内存地址以及缓存的相联度。 $A$ 路组相联（ $A$-way set associative）缓存允许将一条缓存行加载到 $A$ 个不同位置中。若 $A \gt 1$，则由某种缓存替换策略从这 $A$ 个候选中选择一个。最近最少使用（LRU）是最常见的替换算法。当 $A = 1$ 时，我们称该缓存为直接映射（direct-mapped）缓存。这种组织方式在确定候选缓存行时开销最小（几乎为零），但灵活性也最低，可能引发大量冲突缺失（conflict miss）：即使尚未达到缓存容量上限，对齐方式相同的地址也会彼此从缓存中驱逐对方。另一个极端是全相联（fully associative）缓存，其中任意内存地址均可加载到缓存中的任意一行（ $A = \verb0#0$）。这避免了冲突缺失，仅在超出缓存容量时才发生容量缺失（capacity miss）。然而，该策略下确定候选缓存行的开销相对较高，且随缓存容量增大而上升。因此，全相联仅适用于较小容量的缓存。当前的 PC 与工作站通常采用 2 路至 8 路组相联缓存。

### 2.2 内存访问代价

我们识别出决定内存访问代价的以下三个方面。为便于阐述，本节假设存在 2 级缓存；推广到任意级数的缓存是直接的。

**延迟（Latency）** 是从发出数据访问请求到所请求数据在 CPU 中可用所经历的时间跨度。在分层存储系统中，延迟随与 CPU 距离的增加而增大。如前所述，当前所有硬件在此期间实际传输的都是多个连续的字，即一整条缓存行。

当 CPU 从某个内存地址请求数据时，现代 DRAM 芯片不仅提供所请求的数据，还会提供后续地址上的数据，使这些数据无须额外的地址请求即可就绪。这一特性称为扩展数据输出（Extended Data Output, EDO）。通过预期顺序内存访问，EDO 降低了有效延迟。因此，我们实际上需要为内存访问区分两类延迟：顺序访问延迟（ $l^{\mathrm{s}}$）出现在顺序内存访问中，利用了 EDO 特性；而在随机内存访问中，EDO 无法加速内存访问，因此随机访问延迟 $l^{\mathrm{r}}$ 通常高于顺序延迟。

**带宽（Bandwidth）** 是衡量每秒可在 CPU 与主存之间传输的数据量（以兆字节计）的指标。带宽通常随与 CPU 距离的增加而下降，即 L1 与 L2 之间单位时间可传输的数据量多于 L2 与主存之间。在传统硬件中，内存带宽过去仅等于缓存行大小除以内存延迟。现代多处理器系统通常提供超额带宽（excess bandwidth）能力。为利用这一能力，缓存必须是非阻塞的（non-blocking），即允许同时存在多于一条未完成的内存加载请求，并且 CPU 必须能够在等待前一条（或多条）加载完成的同时发出后续加载请求。此外，访问模式还必须是顺序的，以便利用上文所述的 EDO 特性。

为表明其对顺序访问的依赖，我们将这种超额带宽称为顺序访问带宽（ $b^{\mathrm{s}}$），并相应定义顺序访问延迟为 $l^{\mathrm{s}} = B / b^{\mathrm{s}}$。对于上文所述的随机访问延迟，我们相应定义随机访问带宽为 $b^{\mathrm{r}} = B / l^{\mathrm{r}}$。为提高可读性，每当我们泛指顺序和随机两类访问而无须显式区分时，直接书写不带上标 $\mathrm{s}$ 或 $\mathrm{r}$ 的普通 $l$ 与 $b$。

**地址转换（Address translation）**。进行数据访问时，应用代码使用的逻辑虚拟内存地址必须转换为计算机主存中的物理页地址。在现代 CPU 中，转译后备缓冲器（Translation Lookaside Buffer, TLB）用作物理页地址缓存，保存最近使用过的页面（通常为 64 个）的映射关系。如果逻辑地址在 TLB 中找到，则地址转换没有额外代价；否则就会发生 TLB 缺失。应用程序使用的页面越多，发生 TLB 缺失的概率就越高。

| 描述 | 单位 | 符号 |
| --- | --- | --- |
| 缓存名称（级别） | - | $\mathrm{L}i$ |
| 缓存容量 | [bytes] | $C _ i$ |
| 缓存块大小 | [bytes] | $B _ i$ |
| 缓存行数量 | - | $\verb0#0 _ i = C _ i / B _ i$ |
| 缓存相联度 | - | $A _ i$ |
| **顺序访问（sequential access）** | | |
| 访问带宽 | [bytes/ns] | $b _ {i+1}^{\mathrm{s}}$ |
| 访问延迟 | [ns] | $l _ {i+1}^{\mathrm{s}} = B _ i / b _ {i+1}^{\mathrm{s}}$ |
| **随机访问（random access）** | | |
| 访问延迟 | [ns] | $l _ {i+1}^{\mathrm{r}}$ |
| 访问带宽 | [bytes/ns] | $b _ {i+1}^{\mathrm{r}} = B _ i / l _ {i+1}^{\mathrm{r}}$ |

表 1：缓存参数（ $i \in \lbrace 1, \ldots, N \rbrace$）[^3]。

我们将把 TLB 完全视同内存缓存来处理：以内存页大小作为其缓存行大小，并将其（虚拟）容量计算为 $\mathit{number\verb0_0of\verb0_0entries} \times \mathit{page\verb0_0size}$。TLB 通常是全相联的；与缓存类似，TLB 也可组织为多级级联层次。

### 2.3 统一硬件模型

总结前文讨论，我们将一台计算机的存储硬件描述为包含 $N$ 级缓存（含 TLB）的级联层次结构。每一级缓存由表 1 给出的参数表征[^3]。在文献 [8] 中，我们提出了一个独立于系统的 C 程序 Calibrator[^4]，可在任意计算机硬件上测量这些参数。我们指出，这些参数同样涵盖了磁盘访问中与代价相关的特性。因此，只要将主存（例如数据库系统的缓冲池）视为 I/O 操作的缓存，就可以直接将磁盘访问纳入这一硬件模型之中。

[^3]: 我们假设 L1 缓存访问的代价已计入 CPU 代价中，即不使用且未定义 l₁ 与 b₁。
[^4]: 可从 http://monetdb.cwi.nl 免费下载。

## 3 核心思想

我们近期关于主存数据库算法的研究表明，内存访问代价可以通过估算缓存缺失次数 $\mathbf{M}$ 并以其延迟 $l$ 加权计分来建模 [10]。这种方法类似于精细 I/O 代价模型所采用的思路。前文的硬件讨论表明，对于主存访问而言，同样必须区分顺序访问模式与随机访问模式。然而，与磁盘访问不同，如今面对的是特性各异的多级缓存。因此，核心挑战在于预测所有缓存级别上的缓存缺失次数与类型。我们的假设是：可以对所有缓存级别各自独立但统一地处理，并将总代价计算为各级代价之和：

$$
T _ {\mathrm{Mem}} = \sum _ {i=1}^{N} \left( \mathbf{M} _ i^{\mathrm{s}} \cdot l _ {i+1}^{\mathrm{s}} + \mathbf{M} _ i^{\mathrm{r}} \cdot l _ {i+1}^{\mathrm{r}} \right). \qquad \text{(1)}
$$

在按前一节对硬件进行建模并借助我们的校准工具 [8] 测得硬件参数之后，剩下的挑战便是估算各类数据库算法在每一级缓存上的缓存缺失次数与类型。这一任务类似于传统代价模型中估算 I/O 操作次数与类型的工作。然而，我们的目标是提供一种通用技术来预测多种数据库算法的缓存缺失率，同时尽可能少地因这种通用化而牺牲准确性。

为实现这一通用化，我们引入两项抽象。第一项抽象是对数据结构的统一描述，我们称之为数据区域（data region）；第二项抽象是数据访问模式（data access pattern）。这两项抽象都以“使模型尽可能简单，同时保留必要细节”为目标。因此，我们尽量忽略对当前目标（预测缓存缺失率）并不显著的细节，仅聚焦于相关参数。下文将详细介绍这两项抽象。

### 3.1 数据区域

我们将数据结构建模为数据区域。用 $\mathbb{D}$ 表示数据区域的集合。一个数据区域 $R \in \mathbb{D}$ 由 $R.n$ 个大小为 $R.w$（字节）的数据项组成。我们称 $R.n$ 为区域 $R$ 的长度（length）， $R.w$ 为其宽度（width）， $\lVert R \rVert = R.n \cdot R.w$ 为其大小（size）。进一步地，我们将 $R$ 所覆盖的缓存行数量定义为 $\lvert R \rvert _ B = \lceil \lVert R \rVert / B \rceil$，将能够装入缓存的数据项数量定义为 $\lvert C \rvert _ {R.w} = \lceil C / R.w \rceil$。

因此，一张（关系）数据库表可表示为一个区域 $R$，其中 $R.n$ 为表的基数， $R.w$ 为元组大小（或宽度）。类似地，树等更复杂的结构也可建模为区域，其中 $R.n$ 表示节点数， $R.w$ 表示单个节点的大小（宽度）。

### 3.2 基本访问模式

不同的数据访问模式具有不同的引用局部性，因而具有不同的缓存行为。因此，不仅缓存缺失的代价（延迟）取决于访问模式，实际发生的缓存缺失次数也取决于访问模式。每种数据库算法都对应一种不同的数据访问模式，这意味着每种算法都需要各自独立的代价函数来预测其缓存缺失。手工逐一推导每个代价函数不仅繁琐耗时，而且容易出错。我们的假设是：我们只需为少数几种基本访问模式给出代价函数；有了这些基本模式及其代价函数，便可以将数据库操作的访问模式描述为基本访问模式的组合，并自动推导出最终的代价函数。

为了识别相关的基本访问模式，我们首先需要分析数据库算子的数据访问特征。我们按操作数个数对数据库操作进行分类。

**一元算子（Unary operators）**——例如表扫描、选择、投影、排序、哈希、聚合或去重——从一个输入区域读取数据，并将数据写入一个输出区域。因此，数据访问可用两个游标建模：一个用于输入，一个用于输出。输入游标顺序遍历输入区域。对于表扫描、选择和投影而言，输出游标同样随每个输出项顺序推进。构建哈希表时，输出游标则以非顺序方式“来回跳跃”。在实践中，实际访问模式并非完全随机，而是取决于输入数据的物理顺序、属性值分布以及哈希函数。在我们的场景下——即仅知晓算法而不知晓实际数据——无法对输出游标所形成的模式做出更精确（且可用）的假设。因此，我们假设输出区域以完全随机的方式被访问。这一假设应当不会偏差太大，因为一个“好的”哈希函数通常会破坏原有的任何排序次序，并试图抹平倾斜的数据分布。

排序算法通常执行更为复杂的数据访问模式。在第 6.2 节中，我们将以快速排序为例，展示如何将此类模式表示为基本模式的组合。聚合与去重通常基于排序或哈希实现，因此它们执行相应的访问模式。

尽管数据分区（data partitioning）也是一元操作，但它扮演着特殊角色。输入区域同样被顺序遍历；但将输出游标的访问模式建模为纯粹随机过于简单。事实上，我们可以做得更好。假设我们要将输入区域划分为 $m$ 个输出区域，那么我们知道每个输出区域内部的访问是顺序的。因此，我们将输出访问建模为一种嵌套模式：每个区域对应一个独立的局部游标（local cursor），执行顺序模式；而单个全局游标（global cursor）在各区域之间来回跳跃。与前述哈希场景类似，不同区域游标被访问的顺序——即全局模式——取决于分区准则（例如基于哈希或基于范围）以及输入数据的物理顺序与属性值分布。同样，若不掌握待处理实际数据的详细信息，便无法以通用方式对这些依赖关系建模；仅凭算法本身，我们只能推导出随机顺序。

**二元操作（Binary operations）**方面，我们的讨论聚焦于连接（join）；并、交和差操作的相应处理可以类推得出。二元算子具有两个输入和一个输出。在大多数情况下，其中一个输入——称为左输入或外输入——被顺序遍历；对另一个输入——右输入或内输入——的访问取决于具体算法及左输入的数据。嵌套循环连接（nested loop join）针对每个外输入数据项对整个内输入执行一次完整的顺序遍历。归并连接（merge join）——假设两个输入均已排序——在遍历外输入的同时对内输入执行一次顺序遍历。哈希连接（hash join）——假设内输入上已建好哈希表——对内输入的哈希表执行一种“无序”访问模式；如前所述，我们假设其为均匀随机访问。

基于上述讨论，我们识别出以下在绝大多数关系代数实现中居于核心地位的基本访问模式：

![单次顺序遍历示意图](assets/fig-1.png)

图 1：单次顺序遍历： $\mathrm{s\verb0_0tra}(R, u)$。

![单次随机遍历示意图](assets/fig-2.png)

图 2：单次随机遍历： $\mathrm{r\verb0_0tra}(R, u)$。

![交错多游标访问示意图](assets/fig-3.png)

图 3：交错多游标访问： $\mathrm{nest}(R, m, \mathrm{s\verb0_0tra}(R, u), \mathrm{seq}, \mathrm{bi})$。

- **单次顺序遍历（single sequential traversal）**： $\mathrm{s\verb0_0tra}(R[, u])$

    顺序遍历依次扫过 $R$，对 $R$ 中的每个数据项恰好访问一次。可选参数 $u$ 给出每个数据项中实际使用的字节数。若未指定，则默认使用全部字节，即 $u = R.w$；若指定，则要求 $0 \lt u \le R.w$。参数 $u$ 用于刻画如下事实：某些算子（如聚合或投影，无论是作为独立算子还是内联到其他算子中）仅访问输入属性的一个子集。为简化表述，我们假设每次访问的总是 $u$ 个连续字节。尽管这并不完全精确，但在我们的场景下是一种合理的抽象[^5]。图 1 展示了一次顺序遍历示例。

- **重复顺序遍历（repetitive sequential traversal）**： $\mathrm{rs\verb0_0tra}(r, d, R[, u])$

    重复顺序遍历在 $R$ 上依次执行 $r$ 次顺序遍历。 $d$ 指定所有遍历是以相同方向扫过 $R$（ $d = \mathrm{uni}$：单向），还是相邻两次遍历以交替方向行进（ $d = \mathrm{bi}$：双向）。

- **单次随机遍历（single random traversal）**： $\mathrm{r\verb0_0tra}(R[, u])$

    与顺序遍历类似，随机遍历对 $R$ 中的每个数据项恰好访问一次，读取或写入 $u$ 字节。但数据项并非按存储顺序访问，而是以随机顺序访问。图 2 描绘了一次随机遍历示例。

- **重复随机遍历（repetitive random traversal）**： $\mathrm{rr\verb0_0tra}(r, R[, u])$

    重复随机遍历在 $R$ 上依次执行 $r$ 次随机遍历。我们假设相邻两次遍历的排列顺序相互独立。因此，此处区分单向与双向访问并无意义，故省略参数 $d$。

- **随机访问（random access）**： $\mathrm{r\verb0_0acc}(r, R[, u])$

    随机访问依次命中 $R$ 中随机选取的 $r$ 个数据项。我们假设每个数据项都可能被命中不止一次，且各次选择相互独立。即便 $r \ge R.n$，我们也不要求每个数据项至少被访问一次。

- **交错多游标访问（interleaved multi-cursor access）**： $\mathrm{nest}(R, m, \mathcal{P}, O[, D])$

    嵌套多游标访问刻画这样一种模式： $R$ 被划分为 $m$ 个（等大小的）子区域，每个子区域各自拥有一个局部游标，所有局部游标均执行由 $\mathcal{P}$ 给出的同一种基本模式。 $O$ 指定全局游标是随机挑选局部游标（ $O = \mathrm{ran}$）还是顺序挑选局部游标（ $O = \mathrm{seq}$）。在后一种情况下， $D$ 进一步指定全局游标跨局部游标的所有遍历均沿同一方向（ $D = \mathrm{uni}$），还是相邻遍历沿交替方向（ $D = \mathrm{bi}$）。图 3 展示了一次交错多游标访问示例。

[^5]: 如果这 u 字节以某种方式分散在整个数据项宽度 R.w 中（例如分为 k 段、每段 u′ 字节，满足 k · u′ = u），则可将 s_tra(R, u) 替换为 s_tra(R′, u′)，其中 R′.w = R.w / k 且 R′.n = R.n · k。

### 3.3 复合访问模式

数据库操作会访问不止一个数据区域，通常至少包括其输入（们）和输出。这意味着它们执行的数据访问模式比上一节引入的基本模式更为复杂。为了对这些复杂模式建模，我们现在引入复合数据访问模式（compound data access patterns）。除非需要显式区分基本与复合数据访问模式，否则我们将两者统称为数据访问模式，或简称模式。我们用 $\mathbb{P} _ {\mathrm{b}}$、 $\mathbb{P} _ {\mathrm{c}}$ 和 $\mathbb{P} = \mathbb{P} _ {\mathrm{b}} \cup \mathbb{P} _ {\mathrm{c}}$ 分别表示基本访问模式集合、复合访问模式集合以及全体访问模式集合，并要求 $\mathbb{P} _ {\mathrm{b}} \cap \mathbb{P} _ {\mathrm{c}} = \emptyset$。

设 $\mathcal{P} _ 1, \ldots, \mathcal{P} _ p \in \mathbb{P}$（ $p \gt 1$）为数据访问模式。组合两个或更多模式有两种基本方式：要么各模式依次执行，要么并发执行。我们将第一种组合称为顺序执行（sequential execution），用算子 $⊕ : \mathbb{P} \rightarrow \mathbb{P}$ 表示；第二种组合表示并发执行（concurrent execution），用算子 $\odot : \mathbb{P} \rightarrow \mathbb{P}$ 表示。任一组合的结果仍是一个（复合）数据访问模式。因此，我们可以反复应用 $⊕$ 与 $\odot$ 来描述复杂模式。根据定义， $\odot$ 满足交换律，而 $⊕$ 不满足。当描述复杂模式时同时使用 $\odot$ 和 $⊕$， $\odot$ 的优先级高于 $⊕$，即：

$$
\mathcal{P} _ 1 \odot \mathcal{P} _ 2 ⊕ \mathcal{P} _ 3 \odot \mathcal{P} _ 4 ⊕ \mathcal{P} _ 5 \equiv ((\mathcal{P} _ 1 \odot \mathcal{P} _ 2) ⊕ (\mathcal{P} _ 3 \odot \mathcal{P} _ 4) ⊕ \mathcal{P} _ 5).
$$

我们使用括号来覆盖上述默认约定或避免歧义。此外，我们使用以下记号来简化复杂表达式。设 $⊚ \in \lbrace ⊕, \odot \rbrace$：

$$
\mathcal{P} _ 1 ⊚ \ldots ⊚ \mathcal{P} _ p \equiv ⊚(\mathcal{P} _ 1, \ldots, \mathcal{P} _ p) \equiv ⊚ \rvert _ {q=1}^{p} (\mathcal{P} _ q).
$$

| 算法 | 模式描述 | 名称 |
| --- | --- | --- |
| $W \leftarrow \mathit{selec{}t}(U)$ | $\mathrm{s\verb0_0tra}(U) \odot \mathrm{s\verb0_0tra}(W)$ | |
| $W \leftarrow \mathit{nested\verb0_0loop\verb0_0join}(U, V)$ | $\mathrm{s\verb0_0tra}(U) \odot \mathrm{rs\verb0_0tra}(U.n, \mathrm{uni}, V) \odot \mathrm{s\verb0_0tra}(W)$ | $=: \mathrm{nl\verb0_0join}(U, V, W)$ |
| $W \leftarrow \mathit{zick\verb0_0zack\verb0_0join}(U, V)$ | $\mathrm{s\verb0_0tra}(U) \odot \mathrm{rs\verb0_0tra}(U.n, \mathrm{bi}, V) \odot \mathrm{s\verb0_0tra}(W)$ | |
| $H \leftarrow \mathit{hash\verb0_0build}(V)$ | $\mathrm{s\verb0_0tra}(V) \odot \mathrm{r\verb0_0tra}(H)$ | $=: \mathrm{build\verb0_0hash}(V, H)$ |
| $W \leftarrow \mathit{hash\verb0_0probe}(U, H)$ | $\mathrm{s\verb0_0tra}(U) \odot \mathrm{r\verb0_0acc}(U.n, H) \odot \mathrm{s\verb0_0tra}(W)$ | $=: \mathrm{probe\verb0_0hash}(U, H, W)$ |
| $W \leftarrow \mathit{hash\verb0_0join}(U, V)$ | $\mathrm{build\verb0_0hash}(V, H) ⊕ \mathrm{probe\verb0_0hash}(U, H, W)$ | $=: \mathrm{h\verb0_0join}(U, V, W)$ |
| $\lbrace U _ j \rbrace \rvert _ {j=1}^{m} \leftarrow \mathit{cluster}(U, m)$ | $\mathrm{s\verb0_0tra}(U) \odot \mathrm{nest}(\lbrace U _ j \rbrace \rvert _ {j=1}^{m}, m, \mathrm{s\verb0_0tra}(U _ j), \mathrm{ran})$ | $=: \mathrm{part}(U, m, \lbrace U _ j \rbrace \rvert _ {j=1}^{m})$ |
| $W \leftarrow \mathit{part\verb0_0nl\verb0_0join}(U, V, m)$ | $\mathrm{part}(U, m, \lbrace U _ j \rbrace \rvert _ {j=1}^{m}) ⊕ \mathrm{part}(V, m, \lbrace V _ j \rbrace \rvert _ {j=1}^{m}) ⊕ \mathrm{nl\verb0_0join}(U _ 1, V _ 1, W _ 1) ⊕ \ldots ⊕ \mathrm{nl\verb0_0join}(U _ m, V _ m, W _ m)$ | |
| $W \leftarrow \mathit{part\verb0_0h\verb0_0join}(U, V, m)$ | $\mathrm{part}(U, m, \lbrace U _ j \rbrace \rvert _ {j=1}^{m}) ⊕ \mathrm{part}(V, m, \lbrace V _ j \rbrace \rvert _ {j=1}^{m}) ⊕ \mathrm{h\verb0_0join}(U _ 1, V _ 1, W _ 1) ⊕ \ldots ⊕ \mathrm{h\verb0_0join}(U _ m, V _ m, W _ m)$ | |

表 2：示例数据访问模式。

表 2 给出了一些如何将典型数据库算法的访问模式描述为复合模式的示例。为方便起见，对某些反复出现的复合访问模式赋予了新名称。

我们的假设是：我们只需为每个待建模操作提供如表 2 所示的访问模式描述；只要已知各基本模式的代价函数及其组合规则，实际的代价函数即可自动生成。为验证这一假设，下文将先估算基本访问模式的缓存缺失率，再推导出计算复合访问模式缓存缺失率的规则。

## 4 推导代价函数

在以下各节中， $N$ 表示缓存级数， $i$ 遍历所有级别： $i \in \lbrace 1, \ldots, N \rbrace$。为提高可读性，只要并非特指某一具体缓存级别，而是泛指所有或任意级别，我们将省略下标 $i$。

### 4.1 预备知识

对于每一种基本模式，我们都需要针对每一级缓存同时估算顺序缓存缺失与随机缓存缺失。给定一个访问模式 $\mathcal{P} \in \mathbb{P}$，我们将每一级缓存的缺失次数描述为一个有序对

$$
\vec{\mathbf{M}} _ i(\mathcal{P}) = \langle \mathbf{M} _ i^{\mathrm{s}}(\mathcal{P}), \mathbf{M} _ i^{\mathrm{r}}(\mathcal{P}) \rangle \in \mathbb{N} \times \mathbb{N} \qquad \text{(2)}
$$

其中包含顺序缓存缺失次数与随机缓存缺失次数。显然，随机模式不会引发顺序缺失。因此，我们恒有

$$
\mathbf{M} _ i^{\mathrm{s}}(\mathrm{T}()) = 0 \qquad \text{对 } \mathrm{T} \in \lbrace \mathrm{r\verb0_0tra}, \mathrm{rr\verb0_0tra}, \mathrm{r\verb0_0acc} \rbrace.
$$

顺序遍历只有在满足第 2.2 节列出的全部条件时，才能达到顺序延迟（即充分利用全部超额带宽）。顺序访问本身已由定义保证；硬件条件（非阻塞缓存与支持推测执行的超标量 CPU）已由我们的校准工具结果涵盖。如果硬件不具备这些特性，顺序延迟将与随机延迟相同。然而，仅仅具备这些硬件特性并不足以实现顺序延迟，具体实现还必须能够利用这些特性。代码中的数据依赖可能会阻止 CPU 并发发出多个内存请求。仅凭算法本身而不了解实际实现，无法推断出这一信息。此外，即便不存在数据依赖，多个并发内存请求也可能命中同一条缓存行。如果对单条缓存行的并发命中次数低于 CPU 允许的最大未完成内存引用数，则每次只能加载一条缓存行[^6]。尽管我们可以判断有多少次连续引用会命中同一条缓存行（见下文），但我们并不知道 CPU 在不停顿的情况下能够处理多少个未完成的内存引用[^7]。因此，不可能自动猜测一次顺序遍历能否达到顺序延迟。为此，我们为 $\mathrm{s\verb0_0tra}$ 和 $\mathrm{rs\verb0_0tra}$ 各自提供两个变体： $\mathrm{s\verb0_0tra}^{\mathrm{s}}$ 与 $\mathrm{rs\verb0_0tra}^{\mathrm{s}}$ 假设处于能够达到顺序延迟的场景，而 $\mathrm{s\verb0_0tra}^{\mathrm{r}}$ 与 $\mathrm{rs\verb0_0tra}^{\mathrm{r}}$ 则不然。两种情形下的实际缺失次数相等，但前者不产生随机缺失，后者不产生顺序缺失：

$$
\mathbf{M} _ i^{\mathrm{r}}(\mathrm{T}^{\mathrm{s}}()) = \mathbf{M} _ i^{\mathrm{s}}(\mathrm{T}^{\mathrm{r}}()) = 0 \qquad \text{对 } \mathrm{T} \in \lbrace \mathrm{s\verb0_0tra}, \mathrm{rs\verb0_0tra} \rbrace.
$$

除非需要显式区分这两种变体，否则我们使用上标 $x \in \lbrace \mathrm{s}, \mathrm{r} \rbrace$ 同时指代两者。

[^6]: 更详细的讨论请参阅 [10]。
[^7]: 我们的校准结果只能指示 CPU 能否不停顿地处理未完成的内存引用，但不能指示其最多能并发处理多少条。

### 4.2 单次顺序遍历

设 $R$ 为一个数据区域， $\mathcal{P} = \mathrm{s\verb0_0tra}^x(R, u)$（ $x \in \lbrace \mathrm{s}, \mathrm{r} \rbrace$）为在 $R$ 上的一次顺序遍历。我们区分两种情形。

**情形 $R.w - u \lt B$**。在此情形下，相邻两次访问之间完全未被触及的间隙小于单条缓存行。因此，包含该间隙的缓存行必然会为相邻两次访问中的至少一次而被加载。于是，在满足 $R.w - u \lt B$ 时扫过 $R$ 的过程中， $R$ 所覆盖的所有缓存行都必须被加载，即：

$$
\mathbf{M} _ i^x(\mathrm{s\verb0_0tra}^x(R, u)) = \lvert R \rvert _ {B _ i}. \qquad \text{(3)}
$$

**情形 $R.w - u \ge B$**。在此情形下，相邻两次访问之间完全未被触及的间隙至少跨越一整条缓存行。因此，在满足 $R.w - u \ge B$ 时扫过 $R$ 的过程中，并非 $R$ 所覆盖的所有缓存行都需要加载。此外，任何一次访问都无法受益于先前对另一位置访问所加载的缓存行。于是，对 $R$ 中一个数据项的每次访问至少需要加载 $\lceil \frac{u}{B} \rceil$ 条缓存行： $\mathbf{M}^x(\mathcal{P}) \ge \lceil \frac{u}{B} \rceil$。然而，当 $u \gt 1$ 时，根据 $u$ 在缓存行内的对齐位置，可能会出现每次访问需额外加载一条缓存行的情况。计入这些额外缺失后，我们得到[^8]

$$
\mathbf{M} _ i^x(\mathrm{s\verb0_0tra}^x(R, u)) = R.n \cdot \left( \left\lceil \frac{u}{B _ i} \right\rceil + \frac{(u - 1) \bmod B _ i}{B _ i} \right). \qquad \text{(4)}
$$

[^8]: 详细讨论见 [9]（可从 http://www.cwi.nl/~manegold/ 下载）。

### 4.3 单次随机遍历

设 $R$ 为一个数据区域， $\mathcal{P} = \mathrm{r\verb0_0tra}(R, u)$ 为在 $R$ 上的一次随机遍历。与前文相同，我们区分两种情形。

**情形 $R.w - u \lt B$**。由于未被触及的间隙小于缓存行大小， $R$ 所覆盖的所有缓存行仍须全部被访问，故 $\mathbf{M}^{\mathrm{r}}(\mathcal{P}) \ge \lvert R \rvert _ B$。但由于采用随机访问模式，两个空间上相邻的访问在时间上并不相邻。因此，若 $\lVert R \rVert$ 超出缓存容量，一条同时服务于两个或更多（空间上相邻）访问的缓存行，可能会在需要它的所有访问实际完成之前就被另一条缓存行替换掉；这继而又会在再次访问原缓存行时引发一次额外的缓存缺失。当然，这类额外缓存缺失只会在超出缓存容量之后——即已访问 $\min\lbrace \verb0#0 _ i, \lvert C _ i \rvert _ {R.w} \rbrace$ 个位置之后——才会发生。一条缓存行在将来还会被另一次访问使用时却被逐出缓存的概率，随 $R$ 的增大而增大；在最坏情况下，每次访问都会引发一次额外的缓存缺失。由此，我们得到

$$
\mathbf{M} _ i^{\mathrm{r}}(\mathrm{r\verb0_0tra}(R, u)) = \lvert R \rvert _ {B _ i} + \left( R.n - \min\lbrace \verb0#0 _ i, \lvert C _ i \rvert _ {R.w} \rbrace \right) \cdot \left( 1 - \min\left\lbrace 1, \frac{C _ i}{\lVert R \rVert} \right\rbrace \right). \qquad \text{(5)}
$$

**情形 $R.w - u \ge B$**。每个位置恰好被触及一次，且相邻访问无法受益于先前加载的缓存行，因此我们得到与式 (4) 相同的公式：

$$
\mathbf{M} _ i^{\mathrm{r}}(\mathrm{r\verb0_0tra}(R, u)) = \mathbf{M} _ i^{\mathrm{r}}(\mathrm{s\verb0_0tra}^{\mathrm{r}}(R, u)) \qquad \text{(6)}
$$

### 4.4 重复遍历

在重复遍历中，缓存复用开始发挥作用。我们假设缓存初始为空[^9]。因此，第一次遍历引起的缓存缺失次数与前文估算的相同，但后续遍历可能受益于第一次访问后已驻留在缓存中的数据。下面我们将针对顺序遍历和随机遍历分别详细分析这一现象。

[^9]: 第 5 节将讨论如何考虑已预加载的缓存。

#### 4.4.1 重复顺序遍历

设 $R$ 为一个数据区域， $\mathcal{P} = \mathrm{rs\verb0_0tra}^x(r, d, R, u)$ 为在 $R$ 上的一次重复顺序遍历，而 $\mathcal{P}' = \mathrm{s\verb0_0tra}^x(R, u)$ 为在 $R$ 上的一次单次顺序遍历。决定 $\mathcal{P}$ 缓存行为的两个参数是：第一次遍历所触及的缓存行数量 $\mathbf{M}^x(\mathcal{P}')$，以及后续遍历扫过 $R$ 的方向 $d$。

如果 $\mathbf{M}^x(\mathcal{P}')$ 小于可用缓存行数量，则只有第一次遍历会引发缓存缺失，将所有所需数据加载进缓存；随后的全部 $r - 1$ 次遍历只需访问缓存，不再产生额外的缓存缺失。

如果 $\mathbf{M}^x(\mathcal{P}')$ 超过可用缓存行数量，则遍历的末尾会把遍历起始处读入的数据挤出缓存。若下一次遍历再次从 $R$ 的开头开始（ $d = \mathrm{uni}$），它就无法受益于缓存中的任何数据，因此每一趟扫描都会引发全额的缓存缺失。如果后续扫描从前一趟结束之处开始——即沿与前一趟相反的方向遍历 $R$（ $d = \mathrm{bi}$）——它便能受益于缓存中保留的数据。因此，只有第一趟扫描产生全额缓存缺失，其余 $r - 1$ 趟扫描仅对无法装入缓存的那部分 $R$ 产生缓存缺失。综上所述，我们得到

$$
\mathbf{M} _ i^x(\mathrm{rs\verb0_0tra}^x(r, d, R, u)) = \begin{cases}
\mathbf{M} _ i^x(\mathcal{P}'), & \text{if } \mathbf{M} _ i^x(\mathcal{P}') \le \verb0#0 _ i \\
r \cdot \mathbf{M} _ i^x(\mathcal{P}'), & \text{if } \mathbf{M} _ i^x(\mathcal{P}') \gt \verb0#0 _ i \land d = \mathrm{uni} \\
\mathbf{M} _ i^x(\mathcal{P}') + (r - 1) \cdot (\mathbf{M} _ i^x(\mathcal{P}') - \verb0#0 _ i), & \text{if } \mathbf{M} _ i^x(\mathcal{P}') \gt \verb0#0 _ i \land d = \mathrm{bi}.
\end{cases} \qquad \text{(7)}
$$

#### 4.4.2 重复随机遍历

设 $R$ 为一个数据区域， $\mathcal{P} = \mathrm{rr\verb0_0tra}(r, R, u)$ 为在 $R$ 上的一次重复随机遍历， $\mathcal{P}' = \mathrm{r\verb0_0tra}(R, u)$ 为在 $R$ 上的一次单次随机遍历。在随机内存访问中未定义方向 $d$，因此只需考虑 $\mathbf{M}^{\mathrm{r}}(\mathcal{P}')$ 即可确定重复访问在多大程度上能受益于已缓存的数据。

当 $\mathbf{M}^{\mathrm{r}}(\mathcal{P}')$ 小于可用缓存行数量时，效果与前文相同：只有第一趟扫描引发缓存缺失并加载全部所需数据，随后的全部 $r - 1$ 趟遍历只需访问缓存，不再产生额外缓存缺失。

当 $\mathbf{M}^{\mathrm{r}}(\mathcal{P}')$ 超过可用缓存行数量时，一趟扫描结束时最近访问的数据仍留在缓存中。因此，下一趟扫描最初的若干次访问有一定概率复用（其中部分）这 $\verb0#0$ 条缓存行。该概率随 $\mathbf{M}^{\mathrm{r}}(\mathcal{P}')$ 的增大而减小，我们用 $\verb0#0 / \mathbf{M}^{\mathrm{r}}(\mathcal{P}')$ 估算这一概率。综上所述，我们得到

$$
\mathbf{M} _ i^{\mathrm{r}}(\mathrm{rr\verb0_0tra}(r, R, u)) = \begin{cases}
\mathbf{M} _ i^{\mathrm{r}}(\mathcal{P}'), & \text{if } \mathbf{M} _ i^{\mathrm{r}}(\mathcal{P}') \le \verb0#0 _ i \\
\mathbf{M} _ i^{\mathrm{r}}(\mathcal{P}') + (r - 1) \cdot \left( \mathbf{M} _ i^{\mathrm{r}}(\mathcal{P}') - \frac{\verb0#0 _ i}{\mathbf{M} _ i^{\mathrm{r}}(\mathcal{P}')} \cdot \verb0#0 _ i \right), & \text{if } \mathbf{M} _ i^{\mathrm{r}}(\mathcal{P}') \gt \verb0#0 _ i.
\end{cases} \qquad \text{(8)}
$$

### 4.5 随机访问

设 $R$ 为一个数据区域， $\mathcal{P} = \mathrm{r\verb0_0acc}(r, R, u)$ 为在 $R$ 上的一次随机访问模式。与单次随机遍历（其中 $R$ 的每个数据项恰好被触及一次）不同，在随机访问中我们并不确切知道究竟有多少个不同的数据项被实际触及。不过，已知对 $R$ 中的 $R.n$ 个数据项进行了 $r$ 次独立随机访问，我们可以估算出实际被触及的不同数据项的平均/期望数量 $\mathbf{I}$。设 $E$ 为从 $R.n$ 个数据项中有放回地（允许对每个数据项多次访问）抽取 $r$ 次的所有不同结果的总数；再设 $E _ j$ 为恰好包含 $1 \le j \le \min\lbrace r, R.n \rbrace$ 个不同数据项的结果数量。若考虑顺序，所有结果等可能出现：

$$
\mathbf{I}(\mathrm{r\verb0_0acc}(r, R, u)) = \frac{\sum _ {j=1}^{\min\lbrace r, R.n \rbrace} E _ j(r, R.n) \cdot j}{E(r, R.n)}.
$$

我们可以计算 $E(r, R.n) = R.n^r$，以及

$$
E _ j(r, R.n) = \left( \begin{aligned}
R.n \\
j
\end{aligned} \right) \cdot \left\lbrace \begin{aligned}
r \\
j
\end{aligned} \right\rbrace \cdot j!
$$

其中，记号

$$
\left( \begin{aligned}
x \\
y
\end{aligned} \right) \quad \text{与} \quad \left\lbrace \begin{aligned}
x \\
y
\end{aligned} \right\rbrace
$$

分别表示二项式系数与第二类 Stirling 数 [16]。首先，从可用的 $R.n$ 个数据项中选出 $j$ 个不同数据项共有

$$
\left( \begin{aligned}
R.n \\
j
\end{aligned} \right)
$$

种方式。其次，将 $r$ 次访问划分为 $j$ 个分组（每个不同数据项对应一组）共有

$$
\left\lbrace \begin{aligned}
r \\
j
\end{aligned} \right\rbrace
$$

种方式。最后，我们还必须考虑全部 $j!$ 种排列，才能得到等可能的结果。

知道了 $\mathrm{r\verb0_0acc}(r, R, u)$ 平均触及的不同数据项数量 $\mathbf{I}$ 之后，我们便可以计算被触及的不同缓存行数量 $\mathbf{C}$。受篇幅限制，关于 $\mathbf{C}$ 的详细讨论请感兴趣的读者参阅 [9]。原则上， $\mathbf{C}$ 由与第 4.2 节和第 4.3 节相类似的公式构成。

知道了被触及的不同缓存行数量 $\mathbf{C}$ 之后，我们最终便可以计算缓存缺失次数。 $r$ 次访问分布在 $\mathbf{I}$ 个不同数据项上，每个数据项平均被触及 $r / \mathbf{I}$ 次。类比式 (8)，我们得到（记 $\mathcal{P} = \mathrm{r\verb0_0acc}(r, R, u)$）：

$$
\mathbf{M} _ i^{\mathrm{r}}(\mathrm{r\verb0_0acc}(r, R, u)) = \begin{cases}
\mathbf{C} _ i(\mathcal{P}), & \text{if } \mathbf{C} _ i(\mathcal{P}) \le \verb0#0 _ i \\
\mathbf{C} _ i(\mathcal{P}) + \left( \frac{r}{\mathbf{I}(\mathcal{P})} - 1 \right) \cdot \left( \mathbf{C} _ i(\mathcal{P}) - \frac{\verb0#0 _ i}{\mathbf{C} _ i(\mathcal{P})} \cdot \verb0#0 _ i \right), & \text{if } \mathbf{C} _ i(\mathcal{P}) \gt \verb0#0 _ i.
\end{cases} \qquad \text{(9)}
$$

### 4.6 交错多游标访问

设 $R = \lbrace R _ j \rbrace \rvert _ {j=1}^{m}$ 为一个被划分为 $m \le R.n$ 个子区域 $R _ j$ 的数据区域，满足

$$
R _ j.w = R.w \qquad \text{且} \qquad k = R _ j.n = \frac{R.n}{m}.
$$

再设 $\mathcal{Q} = \mathrm{nest}(R, m, \mathrm{T}([r,] R _ j, u), O, D)$ 为一次交错多游标访问，其中 $\mathrm{T} \in \lbrace \mathrm{s\verb0_0tra}^x, \mathrm{r\verb0_0tra}, \mathrm{r\verb0_0acc} \rbrace$。

我们在文献 [9] 中的详细分析导出了如下公式：

$$
\vec{\mathbf{M}} _ i(\mathrm{nest}(R, m, \mathrm{T}([r,] R _ j, u), O, D)) = \begin{cases}
\vec{\mathbf{M}} _ i(\mathrm{T}'([m \cdot r,] R, u)) + \vec{\mathbf{X}} _ i, & \text{if } \mathrm{T} = \mathrm{s\verb0_0tra}^x \land R.w - u \lt B _ i \land m \cdot \left\lceil \frac{u}{B _ i} \right\rceil \gt \verb0#0 _ i \\
\vec{\mathbf{M}} _ i(\mathrm{T}'([m \cdot r,] R, u)), & \text{else}
\end{cases} \qquad \text{(10)}
$$

其中

$$
\mathrm{T}' = \begin{cases}
\mathrm{s\verb0_0tra}^x, & \text{if } \mathrm{T} \in \lbrace \mathrm{r\verb0_0acc}, \mathrm{r\verb0_0tra} \rbrace \land O = \mathrm{seq} \land k = 1 \\
\mathrm{r\verb0_0tra}, & \text{if } \mathrm{T} = \mathrm{s\verb0_0tra}^x \land O = \mathrm{ran} \land R.w - u \gt B _ i \\
\mathrm{s\verb0_0tra}^{\mathrm{r}}, & \text{if } \mathrm{T} = \mathrm{s\verb0_0tra}^{\mathrm{s}} \land O = \mathrm{ran} \land R.w - u \le B _ i \\
\mathrm{T}, & \text{else.}
\end{cases}
$$

$$
\vec{\mathbf{X}} _ i = \langle 0, (k - 1) \cdot (m - h _ i') \rangle, \qquad h _ i = \verb0#0 _ i / \left\lceil \frac{u}{B _ i} \right\rceil
$$

$$
h _ i' = \begin{cases}
0, & \text{if } O = \mathrm{seq} \land D = \mathrm{uni} \\
h _ i, & \text{if } O = \mathrm{seq} \land D = \mathrm{bi} \\
\frac{h _ i}{m} \cdot h _ i, & \text{if } O = \mathrm{ran}
\end{cases}
$$

换言之，交错多游标访问模式引发的缓存缺失次数至少与同一数据区域上某种简单遍历模式相同；然而，即使局部模式原本预期产生顺序缺失，它仍可能引发随机缺失。此外，若跨区域遍历所需的缓存行数超出可用数量，还将产生 $\mathbf{X}^{\mathrm{r}} = (k - 1) \cdot (m - h _ i')$ 次额外的随机缺失。

## 5 组合代价函数

在给出各基本模式的缓存缺失公式之后，我们现在讨论如何推导复合模式的最终缓存缺失。这里的主要问题是对基本模式之间发生的缓存干扰（cache interference）进行建模。

### 5.1 顺序执行

设 $\mathcal{P} _ 1, \ldots, \mathcal{P} _ p \in \mathbb{P}$（ $p \gt 1$）。 $⊕(\mathcal{P} _ 1, \ldots, \mathcal{P} _ p)$ 表示 $\mathcal{P} _ {q+1}$ 在 $\mathcal{P} _ q$ 完成后执行（参见第 3.3 节）。显然，在此情形下各模式之间不会相互干扰。因此，最终的总缓存缺失次数至多为全部 $p$ 个模式缓存缺失次数之和。然而，如果两个先后执行的模式操作于同一数据区域，后者便可能受益于前者留在缓存中的数据。具体能节省多少缓存缺失，取决于缓存容量、数据大小以及各个模式的特征。

为对此效应建模，我们需要考虑缓存的内容或状态。我们将缓存的状态描述为一个由有序对 $\langle R, \rho \rangle \in \mathbb{D} \times ]0, 1]$ 组成的集合 $\mathbf{S}$，指明每个数据区域 $R$ 在缓存中可用的比例 $\rho$。为方便起见，我们省略完全未缓存在其中的数据区域，即 $\rho = 0$ 的区域。为了在计算模式 $\mathcal{P} = \mathrm{T}([..,] R[, ..]) \in \mathbb{P}$ 的缓存缺失时恰当考虑缓存的初始状态，我们定义

$$
\vec{\mathbf{M}} _ i(\mathbf{S} _ i, \mathcal{P}) = \begin{cases}
\langle 0, 0 \rangle, & \text{if } \langle R, 1 \rangle \in \mathbf{S} _ i \\
\vec{\mathbf{M}} _ i(\mathcal{P}) - \left\langle 0, \frac{\rho \cdot \lvert R \rvert _ {B _ i}}{\vec{\mathbf{M}} _ i(\mathcal{P})} \cdot \rho \cdot \lvert R \rvert _ {B _ i} \right\rangle, & \text{if } \mathrm{T} \in \lbrace \mathrm{r\verb0_0tra}, \mathrm{rr\verb0_0tra}, \mathrm{r\verb0_0acc} \rbrace \land \exists \rho \in ]0, 1[ : \langle R, \rho \rangle \in \mathbf{S} _ i \\
\vec{\mathbf{M}} _ i(\mathcal{P}), & \text{else}
\end{cases} \qquad \text{(11)}
$$

其中 $\vec{\mathbf{M}} _ i(\mathcal{P})$ 由式 (3) 至式 (10) 定义。如果 $R$ 已全部位于缓存中，则执行 $\mathcal{P}$ 期间不会发生任何缓存缺失。如果只有一部分 $R$ 位于缓存中，则随机模式有一定概率可以（部分）受益于这部分缓存数据。然而，顺序模式只有在这部分数据恰好构成 $R$ 的“头部”时才能受益；由于我们并不知道这一点是否成立，因此假设顺序模式只有在 $R$ 全部位于缓存中时才能受益。为方便起见，我们记 $\vec{\mathbf{M}} _ i(\emptyset, \mathcal{P}) = \vec{\mathbf{M}} _ i(\mathcal{P}) \quad \forall \mathcal{P} \in \mathbb{P}$。

此外，我们按如下方式计算执行模式 $\mathcal{P}$ 之后缓存的最终状态 $\mathbf{S}(\mathcal{P})$：

$$
\begin{aligned}
\mathbf{S} _ i(\mathcal{P}) &= \left\lbrace \left\langle R, \min\left\lbrace \frac{C _ i}{\lVert R \rVert}, 1 \right\rbrace \right\rangle \right\rbrace \\
\mathbf{S} _ i(⊕(\mathcal{P} _ 1, \ldots, \mathcal{P} _ p)) &= \mathbf{S} _ i(\mathcal{P} _ p).
\end{aligned}
$$

借助这些工具，在给定初始状态 $\mathbf{S}$ 的条件下，我们可以计算出顺序执行的缓存缺失次数：

$$
\vec{\mathbf{M}} _ i(\mathbf{S} _ i, ⊕(\mathcal{P} _ 1, \ldots, \mathcal{P} _ p)) = \vec{\mathbf{M}} _ i(\mathbf{S} _ i, \mathcal{P} _ 1) + \sum _ {q=2}^{p} \vec{\mathbf{M}} _ i(\mathbf{S} _ i(\mathcal{P} _ {q-1}), \mathcal{P} _ q). \qquad \text{(12)}
$$

### 5.2 并发执行

并发执行两个或更多模式时，我们必须考虑它们在竞争同一个缓存这一事实。总缓存缺失次数将高于各单个模式缓存缺失率之和。其原因在于，各模式会因对齐冲突而彼此从缓存中驱逐缓存行。这类冲突缺失发生的程度不仅取决于各模式本身，还取决于数据布局和缓存对齐的细节；遗憾的是，这些参数在代价估算时并不知晓。

因此，我们通过将缓存分配给各个并发模式来对它们之间的缓存干扰影响建模：每个独立模式按其足迹大小（footprint size）获得缓存的一部分。我们将一个模式的足迹大小 $\mathbf{F}$ 定义为其可能会再次访问的缓存行数量。对于单次顺序遍历而言，一旦访问推进到下一条缓存行，之前的缓存行便不会再被访问；因此，简单顺序模式在任意时刻实质上只占用一条缓存行，换言之，其缓存缺失次数与可用缓存容量无关。对于满足 $R.w - u \ge B$ 的单次随机遍历也是如此。在所有其他情形下，基本访问模式都会（潜在地）再次访问其各自数据区域所覆盖的全部缓存行。我们按如下方式定义 $\mathbf{F}$。

设 $\mathcal{P} = \mathrm{T}([..,] R, u) \in \mathbb{P} _ {\mathrm{b}}$ 且 $\mathcal{P} _ 1, \ldots, \mathcal{P} _ p \in \mathbb{P}$（ $p \gt 1$）：

$$
\mathbf{F} _ i(\mathcal{P}) = \begin{cases}
1, & \text{if } \mathrm{T} = \mathrm{s\verb0_0tra}^x \lor (\mathrm{T} = \mathrm{r\verb0_0tra} \land R.w - u \ge B _ i) \\
\lvert R \rvert _ {B _ i}, & \text{else,}
\end{cases}
$$

$$
\mathbf{F} _ i(⊕(\mathcal{P} _ 1, \ldots, \mathcal{P} _ p)) = \max\lbrace \mathbf{F} _ i(\mathcal{P} _ 1), \ldots, \mathbf{F} _ i(\mathcal{P} _ p) \rbrace,
$$

$$
\mathbf{F} _ i(\odot(\mathcal{P} _ 1, \ldots, \mathcal{P} _ p)) = \sum _ {q=1}^{p} \mathbf{F} _ i(\mathcal{P} _ q).
$$

进一步地，我们用 $\vec{\mathbf{M}} _ {i/ν}$（其中 $ν \ge 1$）表示仅有总缓存容量的 $\frac{1}{ν}$ 可用时的缓存缺失次数。计算 $\vec{\mathbf{M}} _ {i/ν}$ 时，只需在第 4 节与第 5.1 节的公式中分别将 $C$ 与 $\verb0#0$ 替换为 $\frac{C}{ν}$ 与 $\frac{\verb0#0}{ν}$ 即可。我们记 $\vec{\mathbf{M}} _ i = \vec{\mathbf{M}} _ {i/1}$。类似地，我们定义 $\mathbf{S} _ {i/ν}(\mathcal{P})$。

借助这些工具以及初始缓存状态 $\mathbf{S}$，我们可以计算出并发执行的缓存缺失次数及最终缓存状态。设

$$
ν _ q = \frac{\mathbf{F}(\odot(\mathcal{P} _ 1, \ldots, \mathcal{P} _ p))}{\mathbf{F}(\mathcal{P} _ q)} \cdot ν \qquad (1 \le q \le p),
$$

则

$$
\vec{\mathbf{M}} _ {i/ν}(\mathbf{S} _ i, \odot(\mathcal{P} _ 1, \ldots, \mathcal{P} _ p)) = \sum _ {q=1}^{p} \vec{\mathbf{M}} _ {i/ν _ q}(\mathbf{S} _ i, \mathcal{P} _ q) \qquad \text{(13)}
$$

$$
\mathbf{S} _ i(\odot(\mathcal{P} _ 1, \ldots, \mathcal{P} _ p)) = \bigcup _ {q=1}^{p} \mathbf{S} _ {i/ν _ q}(\mathcal{P} _ q).
$$

执行 $\odot(\mathcal{P} _ 1, \ldots, \mathcal{P} _ p)$ 之后，缓存中包含所涉及的每个数据区域的一部分，其占比与其足迹大小成正比。

### 5.3 查询执行计划

凭借前几节讨论的技术，我们已经掌握了基本工具，同样可以估算完整查询计划的缓存缺失次数与类型，从而预测其内存访问代价。查询计划中各算子的组合方式与我们将基本模式组合为复合模式的方式相同。本质上，查询计划描述了哪些算子先后执行、哪些算子并发执行。此处，我们将流水线执行（pipelining）视为存在数据依赖的算子之间的并发执行。因此，我们可以按前文所述方式组合各算子的复合模式，从而推导出整个查询计划的复杂内存访问模式。计入前文引入的缓存状态能够恰当地识别数据依赖关系，这一点对流水线执行尤为重要。

## 6 实验验证

为验证我们的代价模型，我们将把估算代价与实验结果进行对比。受篇幅限制，此处我们仅聚焦于少数几种具有代表性的操作。每种操作的数据访问模式都是若干基本模式的组合；选取这些操作是为了使每种基本模式至少出现一次。不过，将其推广至更多操作及完整查询非常直接，因为只需应用相同的技术来组合访问模式并推导其代价函数即可。

### 6.1 实验设置

我们实现了这些代价函数，并以自研主存 DBMS 原型 Monet [3] 作为实验平台。我们在多种硬件平台上运行了实验，范围涵盖 Linux PC 至 SGI Origin2000。受篇幅限制，此处我们集中展示在后者这台机器上获得的结果[^10]。我们利用 CPU 的硬件计数器获取运行实验期间精确的缓存缺失次数与 TLB 缺失次数，从而验证估算的缓存缺失率。验证最终的总内存访问代价（即以延迟加权后的缺失率）更为复杂，因为无法直接测量花费在内存访问上的时间；我们只能测量总运行耗时，而其中也包含（纯）CPU 代价。因此，我们扩展了模型，将总执行时间 $T = T _ {\mathrm{Mem}} + T _ {\mathrm{CPU}}$ 估算为内存访问时间与纯 CPU 时间之和，其中 $T _ {\mathrm{Mem}}$ 由式 (1) 定义。我们在缓存内（in-cache）即不含内存代价的条件下，为每种算法校准了 $T _ {\mathrm{CPU}}$。

[^10]: 由我们的校准工具测得的该机器详细缓存特性列于 [9]，也可在线获取于 http://www.cwi.nl/~manegold/Calibrator/。

### 6.2 实验结果

图 4 汇总了我们的实验结果。每幅子图代表一种算法：执行期间实测的缓存缺失与时间以点绘制，相应的代价估算结果以曲线绘制。缓存缺失以绝对次数表示，时间以毫秒为单位表示。下面我们逐一详细讨论每种算法。

![实测与预测的缓存缺失及执行时间对比图](assets/fig-4.png)

图 4：实测（点）与预测（线）的缓存缺失次数及执行时间。子图分别为：a) 快速排序（Quick-Sort）；b) 归并连接（Merge-Join）；c) 哈希连接（Hash-Join）；d) 分区（Partitioning， $\lVert U \rVert = \lVert W \rVert = 512\ \mathrm{MB}$）；e) 分区哈希连接（Partitioned Hash-Join， $\lVert U \rVert = \lVert V \rVert = \lVert W \rVert = 512\ \mathrm{MB}$）。

**快速排序（Quick-Sort）**。我们使用快速排序对表进行原地排序。快速排序使用两个游标，一个从头部开始，一个从尾部开始；两个游标顺序相向移动并在必要时交换数据项，直至在中间相遇。我们将其建模为两次并发的顺序遍历，每次扫过表的一半： $\mathrm{s\verb0_0tra}^{\mathrm{s}}(U/2) \odot \mathrm{s\verb0_0tra}^{\mathrm{s}}(U/2)$。在相遇处，表被一分为二，快速排序在两个子部分上以深度优先方式递归推进。设 $n$ 为表的基数，则递归深度为 $\log _ 2 n$。总体上，我们将快速排序的数据访问模式建模为：

$$
\begin{aligned}
& U \leftarrow \mathit{quick\verb0_0sort}(U): \\
& ⊕ \rvert _ {i=1}^{\log _ 2 U.n} \left( ⊕ \rvert _ {j=i}^{\log _ 2 U.n} \left( \mathrm{s\verb0_0tra}^{\mathrm{s}}(U/2^j) \odot \mathrm{s\verb0_0tra}^{\mathrm{s}}(U/2^j) \right) \right).
\end{aligned}
$$

我们将表的大小从 128 KB 变化到 128 MB，表中包含随机分布的（数值型）数据。图 4a 表明，模型准确预测了实际行为。仅有约 100 次 TLB 缺失的启动开销未被涵盖，但这一开销微不足道。L2 缺失曲线中的阶跃反映了重复顺序访问中的缓存效应：能够装入缓存的表只需在快速排序最顶层迭代期间加载一次，后续迭代均在已缓存数据上操作，不会引起额外的缓存缺失。

**归并连接（Merge-Join）**。假设两个操作数均已排序，归并连接只需执行三个并发顺序模式——分别作用于两个输入和一个输出：

$$
W \leftarrow \mathit{merge\verb0_0join}(U, V): \qquad \mathrm{s\verb0_0tra}^{\mathrm{s}}(U) \odot \mathrm{s\verb0_0tra}^{\mathrm{s}}(V) \odot \mathrm{s\verb0_0tra}^{\mathrm{s}}(W).
$$

我们同样使用与前文相同的随机分布数据和表大小。在所有实验中，两个操作数大小相等，且连接为 1:1 匹配。图 4b 中的相应结果证明了我们代价函数的准确性。此外还可以看到，单次顺序访问不受缓存大小影响，其代价与数据大小成正比。

**哈希连接（Hash-Join）**。前两种操作仅执行顺序模式，现在我们转向哈希连接。哈希连接在构建哈希表以及拿另一输入探测该哈希表时，均对哈希表执行随机访问。我们将哈希连接的数据访问模式建模为：

$$
W \leftarrow \mathit{hash\verb0_0join}(U, V): \qquad \mathrm{s\verb0_0tra}^{\mathrm{s}}(V) \odot \mathrm{r\verb0_0tra}(H) ⊕ \mathrm{s\verb0_0tra}^{\mathrm{s}}(U) \odot \mathrm{r\verb0_0acc}(U.n, H) \odot \mathrm{s\verb0_0tra}^{\mathrm{s}}(W).
$$

图 4c 清楚地显示，一旦哈希表大小 $\lVert H \rVert$ 超出相应的缓存容量，L2 与 TLB 缺失便会显著上升[^11]。我们的代价模型正确预测了这些效应以及最终的执行时间。

**分区（Partitioning）**。避免哈希连接在大表上性能下降的一种方法，是先按连接属性对两个操作数进行分区，再对相匹配的分区执行哈希连接 [15, 7]。如果每个分区都能装入缓存，哈希连接期间便不会产生额外的缓存缺失。

分区算法通常为每个结果分区维护一个独立的输出缓冲区。输入被顺序读取，每个元组写入其对应的输出分区；每个输出分区内部的数据访问也是顺序的。我们对输入使用一次顺序遍历、对输出使用一次交错多游标访问来为分区建模：

$$
\lbrace U _ j \rbrace \rvert _ {j=1}^{m} \leftarrow \mathit{cluster}(U, m): \qquad \mathrm{s\verb0_0tra}^{\mathrm{s}}(U) \odot \mathrm{nest}(\lbrace U _ j \rbrace \rvert _ {j=1}^{m}, m, \mathrm{s\verb0_0tra}^{\mathrm{s}}(U _ j), \mathrm{ran}).
$$

图 4d 中的曲线印证了我们在第 4.6 节讨论的效应：一旦输出缓冲区数量 $m$ 超过缓存块数量 $\verb0#0$，缓存缺失次数便显著增加。尽管在分区数极高时模型往往会低估代价，但它准确预测了关键转折点。

**分区哈希连接（Partitioned Hash-Join）**。输入分区完成后，我们对每一对匹配的分区执行哈希连接即可完成连接。我们将分区哈希连接的访问模式建模为：

$$
\lbrace W _ j \rbrace \rvert _ {j=1}^{m} \leftarrow \mathit{part\verb0_0hash\verb0_0join}(\lbrace U _ j \rbrace \rvert _ {j=1}^{m}, \lbrace V _ j \rbrace \rvert _ {j=1}^{m}, m): \qquad ⊕ \rvert _ {j=1}^{m} (\mathrm{hash\verb0_0join}(V _ j, U _ j, W _ j)).
$$

图 4e 表明，一旦每个分区（相应地即其哈希表）能够装入缓存，缓存缺失率以及总代价便会大幅下降。

[^11]: 图中未在 L1 缺失上表现出此类效应，因为此处所有哈希表均大于 L1 缓存。

## 7 结论

我们提出了一种面向分层存储系统构建通用数据库代价模型的新方法。借助我们从主存数据库技术实验中提炼出的策略，我们扩展了用于查询优化的分析型代价模型知识体系。本文所采用的方法表明，通过将分层存储系统建模为多级缓存，我们可以实现硬件无关性；每一级仅由少数几个描述其容量与时序的参数加以刻画。这一抽象硬件模型并不局限于主存缓存。正如我们所指出的，主存访问的特性与磁盘访问十分相似。将主存（例如数据库系统的缓冲池）视为磁盘访问的缓存，显然我们的方法同样覆盖 I/O。因此，本文提出的模型也为磁盘驻留数据库的代价模型核心提供了有价值的补充。

将模型适配到特定硬件只需用该具体硬件的对应数值实例化上述参数即可。我们的软件工具 Calibrator 可在任意系统上测量这些数值，并可从我们的网站（http://monetdb.cwi.nl）下载。

采用我们的方法后，为数据库操作构建物理代价函数便归结为使用第 3.3 节介绍的一种“模式语言”来描述算法的数据访问。该任务仅需能够从算法本身导出的信息，尤其不需要任何硬件知识。随后，详细的代价函数便可根据这些模式描述自动推导得出。

## 参考文献

1. A. G. Ailamaki, D. J. DeWitt, M. D. Hill, and M. Skounakis. Weaving Relations for Cache Performance. In Proceedings of the International Conference on Very Large Data Bases (VLDB), pages 169–180, Rome, Italy, September 2001.
2. A. G. Ailamaki, D. J. DeWitt, M. D. Hill, and D. A. Wood. DBMSs on a Modern Processor: Where does time go? In Proceedings of the International Conference on Very Large Data Bases (VLDB), pages 266–277, Edinburgh, Scotland, UK, September 1999.
3. P. A. Boncz and M. L. Kersten. MIL Primitives for Querying a Fragmented World. The VLDB Journal, 8(2):101–119, October 1999.
4. G. Graefe. Query Evaluation Techniques for Large Databases. ACM Computing Surveys, 25(2):73–170, June 1993.
5. Y. E. Ioannidis and V. Poosala. Histogram-Based Approximation of Set-Valued Query-Answers. In Proceedings of the International Conference on Very Large Data Bases (VLDB), pages 174–185, Edinburgh, Scotland, UK, September 1999. Morgan Kaufmann.
6. S. Listgarten and M.-A. Neimat. Modelling Costs for a MM-DBMS. In Proceedings of the International Workshop on Real-Time Databases, Issues and Applications (RTDB), pages 72–78, Newport Beach, CA, USA, March 1996.
7. S. Manegold, P. A. Boncz, and M. L. Kersten. Optimizing Database Architecture for the New Bottleneck: Memory Access. The VLDB Journal, 9(3):231–246, December 2000.
8. S. Manegold, P. A. Boncz, and M. L. Kersten. What happens during a Join? — Dissecting CPU and Memory Optimization Effects. In Proceedings of the International Conference on Very Large Data Bases (VLDB), pages 339–350, Cairo, Egypt, September 2000.
9. S. Manegold, P. A. Boncz, and M. L. Kersten. Generic Database Cost Models for Hierarchical Memory Systems. Technical Report INS-R0203, CWI, Amsterdam, The Netherlands, March 2002.
10. S. Manegold, P. A. Boncz, and M. L. Kersten. Optimizing Main-Memory Join On Modern Hardware. IEEE Transactions on Knowledge and Data Engineering (TKDE), 14(4):709–730, July 2002.
11. V. Poosala, Y. E. Ioannidis, P. J. Haas, and E. J. Shekita. Improved Histograms for Selectivity Estimation of Range Predicates. In Proceedings of the ACM SIGMOD International Conference on Management of Data (SIGMOD), pages 294–305, Montreal, Quebec, Canada, June 1996. ACM Press.
12. J. Rao and K. A. Ross. Reusing Invariants: A New Strategy for Correlated Queries. In Proceedings of the ACM SIGMOD International Conference on Management of Data (SIGMOD), pages 37–48, Seattle, WA, USA, June 1998. ACM Press.
13. J. Rao and K. A. Ross. Cache Conscious Indexing for Decision-Support in Main Memory. In Proceedings of the International Conference on Very Large Data Bases (VLDB), pages 78–89, Seattle, WA, USA, September 1999. Morgan Kaufmann.
14. J. Rao and K. A. Ross. Making $\mathrm{B}^+$-Trees Cache Conscious in Main Memory. In Proceedings of the ACM SIGMOD International Conference on Management of Data (SIGMOD), pages 475–486, Dallas, TX, USA, May 2000. ACM Press.
15. A. Shatdal, C. Kant, and J. Naughton. Cache Conscious Algorithms for Relational Query Processing. In Proceedings of the International Conference on Very Large Data Bases (VLDB), pages 510–512, Santiago, Chile, September 1994.
16. J. Stirling. Methodus differentialis, sive tractatus de summation et interpolation serierum infinitarium. London, 1730.
17. K.-Y. Whang and R. Krishnamurthy. Query Optimization in a Memory-Resident Domain Relational Calculus Database System. ACM Transactions on Database Systems (TODS), 15(1):67–95, March 1990.
