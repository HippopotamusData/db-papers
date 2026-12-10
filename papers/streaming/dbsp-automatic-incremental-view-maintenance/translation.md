---
paper_id: dbsp-automatic-incremental-view-maintenance
title: 'DBSP: Automatic Incremental View Maintenance for Rich Query Languages'
language: zh-CN
source: source.pdf
---

# DBSP: Automatic Incremental View Maintenance for Rich Query Languages（中文译文）

## 译者说明

本文依据同目录的 `source.pdf` 翻译。章节、图表、公式、算法、代码与参考文献按原文结构保留。

- Mihai Budiu，VMware Research，mbudiu@vmware.com
- Tej Chajed，VMware Research，tchajed@vmware.com
- Frank McSherry，Materialize Inc.，mcsherry@materialize.com
- Leonid Ryzhyk，VMware Research，lryzhyk@vmware.com
- Val Tannen，宾夕法尼亚大学，val@seas.upenn.edu

## 摘要

增量视图维护（incremental view maintenance，IVM）长期以来一直是数据库理论的核心问题。针对关系代数、Datalog 等受限的数据库语言，已有许多解决方案，但这些技术无法自然推广到表达能力更强的语言。我们分三步给出这个问题的一种通用、无需启发式规则的解法：（1）描述一门简单而富有表达力的语言 DBSP，用来描述数据流上的计算；（2）给出 IVM 的新数学定义，并给出一种适用于任意 DBSP 程序的通用 IVM 算法；（3）展示如何用 DBSP 为许多表达能力丰富的数据库查询语言建模，包括完整的关系代数、集合和多重集上的查询、任意嵌套的关系、聚合、flatmap（解嵌套）、单调和非单调递归、流式聚合，以及这些构造的任意组合。SQL 和 Datalog 都可以用 DBSP 实现。由此，我们得到了用上述任一语言编写的查询的高效增量视图维护算法。

**PVLDB 参考文献格式**

Mihai Budiu, Tej Chajed, Frank McSherry, Leonid Ryzhyk, and Val Tannen. DBSP: Automatic Incremental View Maintenance for Rich Query Languages. PVLDB, 16(7): 1601–1614, 2023. ISSN 2150-8097. DOI [10.14778/3587136.3587137](https://doi.org/10.14778/3587136.3587137)。

**PVLDB 制品可用性**

首页徽章标有 Artifacts Available、acm 和 V1.1。

源代码、数据和／或其他制品见 [项目仓库](https://github.com/vmware/database-stream-processor)。

本文采用 [Creative Commons BY-NC-ND 4.0 国际许可协议](https://creativecommons.org/licenses/by-nc-nd/4.0/)。超出许可范围的使用须通过 info@vldb.org 取得许可。版权归所有者或作者，出版发行权授予 VLDB Endowment。

## 1. 引言

增量视图维护（IVM）是数据库中一个重要且经过广泛研究的问题 [25]。IVM 问题可表述如下：给定数据库 $DB$ 和由查询 $Q$ 描述的视图 $V$，其中 $Q$ 是数据库的函数，即 $V=Q(DB)$，我们要在数据库变化时维护 $V$ 的内容，理想情况下应比从头重新求值 $Q(DB)$ 更高效。我们希望有一种算法，能根据施加到数据库上的变更 $\Delta DB$ 求值 $Q$，因为变更往往很小， $\lvert\Delta DB\rvert\ll\lvert DB\rvert$。

本文提出一种基于流式计算模型的 IVM 新定义，由此提供一个新的视角。这个模型的灵感来自数字信号处理（DSP）[44]，将其思想用于数据库，因此称为 DBSP。此前的 IVM 解法以定义 $Q$ 关于输入的（偏）导数为基础，我们的定义只需要把流视为时间的函数并求导。只要参与计算的数据有满足若干简单数学性质的差分概念，具体而言，只要数据构成交换群，流导数就总有良好定义。所幸，关系数据库可以用这种方式建模 [23, 33]。

DBSP 有以下几个特点：

1. **表达力强。**（a）它可以精确定义多种概念：传统查询、流式计算和增量计算。（b）我们已经能够用 DBSP 表达完整的关系代数、集合与包上的计算、嵌套关系、聚合、flatmap（解嵌套）、单调与非单调递归、分层否定、关系 while 程序、窗口查询、流式查询、流式聚合，以及上述所有计算的增量版本。事实上，我们已经构建了完整 SQL 语言的 DBSP 实现（第 8 节）。
2. **简单。** DBSP 只有 4 种算子，完全建立在函数、代数群等基本概念之上。
3. **数学上精确。** 本文的所有结果均已用 Lean 证明助手形式化并检查 [18]。
4. **模块化。** 这体现在两个方面。（a）复杂查询的增量版本可递归归约为各个子查询的增量化。由此得到一种简单、按语法结构执行且无需启发式规则的算法（算法 4.6），可将任意 DBSP 查询计划转为增量形式。（b）DBSP 易于扩展以支持新的原语算子，这些算子随即可以利用增量化理论的其他部分。模块化的一个重要结果是，这套理论可以高效实现，我们在第 8 节简要讨论这一点。

DBSP 的核心概念是流，用来为随时间发生的变化建模。我们用 $\mathcal{S} _ A$ 表示取值类型为 $A$ 的无限流的类型。如果 $s\in\mathcal{S} _ A$ 是一个流，那么 $s[t]\in A$（ $t\in\mathbb{N}$）是 $s$ 的第 $t$ 个元素，也称为该流在时间 $t$ 的值。流算子是消耗一个或多个流并产生另一个流的函数。我们用图表示流式计算，也称这些图为“电路”，其中方框表示计算，箭头表示流。下图中的流算子 $T:\mathcal{S} _ A\times\mathcal{S} _ B\to\mathcal{S} _ C$ 消耗两个输入流 $s _ 0$ 和 $s _ 1$，产生一个输出流 $s$。

![双输入流算子](assets/stream-operator.png)

我们通常把流看作由“小”值组成的序列，例如对数据库的插入或删除。不过，我们也把整个数据库视为数据库快照的流。我们将数据库建模为流 $DB\in\mathcal{S} _ {SCH}$，其中 $SCH$ 是数据库模式。时间按施加到数据库上的事务计数，采用逻辑时间。由于事务可线性化，它们具有全序。 $DB[t]$ 是应用 $t$ 个事务后数据库内容的快照。

数据库事务也构成一个流 $\Delta DB$，它承载施加到数据库上的变更，也称增量。其值由 $(\Delta DB)[t]=DB[t]-DB[t-1]$ 定义，其中“ $-$”表示两个数据库之差，我们随后会给出精确定义。流微分算子 $\mathcal{D}$ 从流 $DB$ 产生 $\Delta DB$。它输出输入流的变更流，因此 $\mathcal{D}(DB)=\Delta DB$。

反过来，时间 $t$ 的数据库快照是应用截至 $t$ 的全部事务所得到的累积结果： $DB[t]=\sum _ {i\le t}\Delta DB[i]$。将全部变更相加的操作 $\mathcal{I}$ 是另一个基本流算子，即流积分，也是微分的逆运算。下图给出流 $\Delta DB$ 和 $DB$ 的关系。

![数据库快照与变更流](assets/database-changes.png)

假设给定定义视图 $V$ 的查询 $Q:SCH\to SCH$。在流模型中，视图是什么？它也是一个流！数据库流的每个快照都有一个对应的视图快照： $V[t]=Q(DB[t])$。一般地，给定任意函数 $f:A\to B$，我们定义 $f$ 的流式版本，记作 $↑ f$（读作“提升后的 $f$”），它独立地对输入流的每个元素应用 $f$。于是可写成 $V=(↑ Q)(DB)$。

有了这些基本定义，我们就能精确定义 IVM。怎样才算增量地维护视图？高效的维护算法需要根据数据库的变更计算视图的变更。给定查询 $Q$，本文的一项关键贡献是使用流积分和微分定义其增量版本 $Q^\Delta$： $Q^\Delta\triangleq D\circ↑ Q\circ I$。查询的增量版本维护视图的变更， $\Delta V\triangleq \mathcal{D}(V)=\mathcal{D}(↑ Q(\mathcal{I}(\Delta DB)))$，如图所示。

![查询的增量版本](assets/incremental-view.png)

查询的增量版本是一个有状态的流算子，直接对变更做计算并产生变更。因此，查询的增量版本总有良好定义。上面的定义给出了一种增量计算查询的方法，但直接套用会生成低效的执行计划，因为每一步都要重建数据库。第 3 节展示如何利用 $\cdot^\Delta$ 变换的代数性质优化 $Q^\Delta$ 的实现。第一个关键性质是，子查询复合的增量版本等于各增量子查询的复合： $(Q _ 1\circ Q _ 2)^\Delta=Q _ 1^\Delta\circ Q _ 2^\Delta$。第二个关键性质是，几乎所有原语数据库操作都有高效的增量版本。更确切地说，它们比非增量版本快 $O(\lvert DB\rvert/\lvert\Delta DB\rvert)$ 倍。

基于这套通用的增量计算理论，第 4 节展示如何在 DBSP 中为关系查询建模。我们由此立即得到一种计算任意关系查询增量版本的通用算法。这些结果此前已知，DBSP 为它们提供了简洁的模型。第 5.1 节展示如何在 DBSP 中实现分层单调的递归 Datalog 程序，第 6 节给出递归程序的增量流式计算。例如，给定按自然递归方式实现的传递闭包，我们的算法就能生成一个程序，在图增删边时高效维护该图的传递闭包。

本文省略证明，详尽的配套技术报告 [12] 提供了这些证明。我们已经在 Lean 证明助手中形式化这套理论 [14]，其中包括本文所有定理的机器检查证明。

本文的贡献如下：

1. DBSP，一门简单而富有表达力的流式计算语言。DBSP 为统一处理流式计算与增量计算提供了简洁的形式化基础。
2. 一种对 DBSP 表达的任意流式计算进行增量化的算法。
3. 展示 DBSP 如何为不同类型的查询建模，例如关系代数、嵌套关系、聚合和分层单调 Datalog。
4. 首个经过机器检查的通用 IVM 理论。
5. 一个以 Rust 实现的高性能开源 DBSP 通用流式查询引擎。

## 2. 流计算

我们的 IVM 理论以**流**为核心概念。本节正式引入流，将其表示为值的无限序列，并定义流上的计算。流算子（第 2.1 节）是流计算的基本构件。算子可以按照简单的规则（第 2.2 节）复合成复杂的计算电路。第 2.3 节引入两个重要的流操作：积分和微分。

### 2.1 流与流算子

$\mathbb{N}$ 是从 0 开始的自然数集合， $\mathbb{B}$ 是布尔值集合， $\mathbb{Z}$ 是整数集合， $\mathbb{R}$ 是实数集合。

**定义 2.1（流）。** 给定集合 $A$，由 $A$ 中的值组成的流，或称 $A$-流，是一个函数 $\mathbb{N}\to A$。我们将所有 $A$-流的集合记为 $\mathcal{S} _ A\triangleq \lbrace s\mid s:\mathbb{N}\to A\rbrace$。

当 $s\in\mathcal{S} _ A$ 且 $t\in\mathbb{N}$ 时，我们记流 $s$ 的第 $t$ 个元素为 $s[t]$，不用通常的记法 $s(t)$。我们把下标 $t\in\mathbb{N}$ 看作（离散）时间，把 $s[t]\in A$ 看作流 $s$ 在“时间” $t$ 的值。例如，由 $\mathrm{id}[t]=t$ 给出的自然数流 $\mathrm{id}\in\mathcal{S} _ {\mathbb{N}}$ 是值序列 $[\thinspace{}0\quad 1\quad 2\quad 3\quad 4\quad \cdots\thinspace{}]$。

**定义 2.2（流算子）。** 具有 $n$ 个输入的流算子是函数 $T:\mathcal{S} _ {A _ 0}\times\cdots\times\mathcal{S} _ {A _ {n-1}}\to\mathcal{S} _ B$。

一般而言，我们用“算子”指流上的函数，用“函数”指“标量”值上的计算。

DBSP 是简单类型 lambda 演算的一种扩展，我们会逐步介绍它的各个元素。不过在许多情况下，用电路图来描绘 DBSP 程序更易读。（电路确实隐藏了算子的输入顺序，对于不可交换的算子，必须区分各个输入。）在电路中，矩形代表一次算子应用，标以算子名称，例如 $T$，箭头则代表流。

流算子的复合（函数复合）用串接的电路表示。二元算子 $T:\mathcal{S} _ A\times\mathcal{S} _ B\to\mathcal{S} _ A$ 与一元算子 $S:\mathcal{S} _ A\to\mathcal{S} _ B$ 复合成计算 $\lambda s.T(T(s,S(s)),S(s)):\mathcal{S} _ A\to\mathcal{S} _ A$，如下图所示。

![一元和二元流算子的复合](assets/operator-composition.png)

**定义 2.3（提升）。** 给定（标量）函数 $f:A\to B$，将 $f$ 沿时间逐点提升，定义流算子 $↑ f:\mathcal{S} _ A\to\mathcal{S} _ B$：

$$
(↑ f)(s)\triangleq f\circ s.
$$

等价地， $((↑ f)(s))[t]\triangleq f(s[t])$。这一定义可扩展到多元函数。

例如， $(↑(\lambda x.(2x)))(\mathrm{id})=[\thinspace{}0\quad 2\quad 4\quad 6\quad 8\quad \cdots\thinspace{}]$。

**命题 2.4（分配性）。** 提升对函数复合满足分配律： $↑(f\circ g)=(↑ f)\circ(↑ g)$。

若两个 DBSP 程序在流上计算相同的输入—输出函数，我们称它们**等价**。我们用符号 $≅$ 表示两个电路等价。例如，命题 2.4 给出以下电路等价关系。

![提升与复合的等价电路](assets/lifting-composition.png)

### 2.2 阿贝尔群上的流

在接下来的理论推导中，我们要求流 $\mathcal{S} _ A$ 的值集合 $A$ 构成交换群 $(A,+,0 _ A,-)$。加法定义了怎样添加新数据，减法让我们能够计算差值（增量），群结构则允许我们调整插入和删除的顺序。后文将说明，这一限制并不妨碍 DBSP 处理关系数据。现在我们引入一些有用的算子，并研究它们的性质。

#### 2.2.1 延迟与时不变性

**定义 2.5（延迟）。** 延迟算子[^1]将输入延后一拍来产生输出流。设 $z _ A^{-1}:\mathcal{S} _ A\to\mathcal{S} _ A$，则

$$
z _ A^{-1}(s)[t]\triangleq
\begin{cases}
0 _ A & t=0,\\
s[t-1] & t\ge 1.
\end{cases}
$$

我们经常省略类型参数 $A$，只写 $z^{-1}$。例如， $z^{-1}(\mathrm{id})=[\thinspace{}0\quad 0\quad 1\quad 2\quad 3\quad \cdots\thinspace{}]$。

[^1]: 记号 z⁻¹ 源自 DSP 文献，与 Z 变换有关 [44]。

**定义 2.6（时不变性）。** 如果对所有 $s\in\mathcal{S} _ A$ 都有 $S(z _ A^{-1}(s))=z _ B^{-1}(S(s))$，则流算子 $S:\mathcal{S} _ A\to\mathcal{S} _ B$ 是**时不变的**（time-invariant，TI）。也就是说，下列两个电路等价。

![时不变性的等价电路](assets/time-invariance.png)

这一定义可以自然地扩展到具有多个输入的算子。任意输入数目的 TI 算子复合后仍是 TI 的。延迟算子 $z^{-1}$ 是 TI 的。DBSP 只使用 TI 算子。

#### 2.2.2 因果算子与严格算子

**定义 2.7（因果性）。** 如果对所有 $s,s'\in\mathcal{S} _ A$ 和所有时刻 $t$ 都有

$$
(\forall i\le t.\quad s[i]=s'[i])\Rightarrow S(s)[t]=S(s')[t],
$$

则流算子 $S:\mathcal{S} _ A\to\mathcal{S} _ B$ 是**因果的**。

换言之，时刻 $t$ 的输出值只能依赖时刻 $t'\le t$ 的输入值。通过提升得到的算子是因果的， $z^{-1}$ 也是因果的。DBSP 的所有算子都是因果的。任意输入数目的因果算子复合后仍是因果的。

**定义 2.8（严格性）。** 如果对所有 $s,s'\in\mathcal{S} _ A$ 和 $t\in\mathbb{N}$ 都有

$$
(\forall i\lt t.\quad s[i]=s'[i])\Rightarrow F(s)[t]=F(s')[t],
$$

则流算子 $F:\mathcal{S} _ A\to\mathcal{S} _ B$ 是**严格的**。

换言之， $F(s)$ 的第 $t$ 个输出只能依赖输入 $s$ 在 0 到 $t-1$ 之间的“过去”值。特别地，对所有 $s\in\mathcal{S} _ A$， $F(s)[0]=0 _ B$ 都相同。严格算子是因果的。提升得到的算子一般并不严格。 $z^{-1}$ 是严格的。

**命题 2.9。** 对严格算子 $F:\mathcal{S} _ A\to\mathcal{S} _ A$，方程 $\alpha=F(\alpha)$ 有唯一解 $\alpha\in\mathcal{S} _ A$，记作 $\mathrm{fix}\thinspace{} \alpha.F(\alpha)$。

因此，从一个集合到其自身的每个严格算子都有唯一的不动点。证明可以直接用强归纳法，说明解 $\alpha[t]$ 只依赖 $\alpha$ 在 $t$ 之前的值。

考虑具有一条严格反馈边的电路。

![带严格反馈边的电路](assets/strict-feedback.png)

该电路是流上有良好定义的函数。

**引理 2.10。** 如果 $F:\mathcal{S} _ B\to\mathcal{S} _ B$ 是严格的，并且 $T:\mathcal{S} _ A\times\mathcal{S} _ B\to\mathcal{S} _ B$ 是因果的，则算子 $Q(s)=\mathrm{fix}\thinspace{} \alpha.T(s,F(\alpha))$ 有良好定义且是因果的。如果 $F$ 和 $T$ 还都是 TI 的，那么 $Q$ 也是 TI 的。

所有 DBSP 计算只用提升后的函数及延迟构建。第 6 节还会加入两种算子。

译注：原文此处指向第 6 节，两个新增算子的定义实际出现在第 5 节。

### 2.3 积分与微分

回顾一下，我们要求流的元素来自阿贝尔群 $A$。流本身也构成阿贝尔群。

**命题 2.11。** 对 $A$ 的加法 $+$ 和一元取负 $-$ 操作做提升，得到的结构 $(\mathcal{S} _ A,+,0,-)$ 是阿贝尔群。 $0$ 是各个值均为 $0 _ A$ 的流。

流加法和取负都是因果且 TI 的算子。

**定义 2.12。** 给定阿贝尔群 $A$ 和 $B$，若流算子 $S:\mathcal{S} _ A\to\mathcal{S} _ B$ 是群同态，我们称之为**线性的**，即 $S(a+b)=S(a)+S(b)$，因而 $S(0)=0$ 且 $S(-a)=-S(a)$。

给定线性函数 $f:A\to B$，流算子 $↑ f$ 是线性的且 TI（合称 LTI）。 $z^{-1}$ 也是 LTI 的。

**定义 2.13（双线性）。** 设 $A,B,C$ 都是群，二元函数 $f:A\times B\to C$ 若对每个参数分别线性（即对加法满足分配律），就是**双线性的**。即对所有 $a,b,c,d$，

$$
f(a+b,c)=f(a,c)+f(b,c),\qquad f(a,c+d)=f(a,c)+f(c,d).
$$

译注：PDF 第二个等式的末项写作 $f(c,d)$，按同句“对每个参数分别线性”的表述，此处应固定第一参数 $a$。

这一定义可扩展到流算子。双线性函数 $f$ 经过提升即为双线性流算子 $↑ f$。一个例子是提升后的乘法： $f:\mathcal{S} _ {\mathbb{N}}\times\mathcal{S} _ {\mathbb{N}}\to\mathcal{S} _ {\mathbb{N}}$， $f(a,b)[t]=a[t]\cdot b[t]$。

线性算子的“反馈回路”也是线性的。

**命题 2.14。** 设 $S$ 为一元、因果且 LTI 的算子。算子 $Q(s)=\mathrm{fix}\thinspace{} \alpha.S(s+z^{-1}(\alpha))$ 有良好定义且是 LTI 的。

![线性反馈回路](assets/linear-feedback.png)

**定义 2.15（微分）。** 微分算子 $\mathcal{D} _ {\mathcal{S} _ A}:\mathcal{S} _ A\to\mathcal{S} _ A$ 定义为 $\mathcal{D}(s)\triangleq s-z^{-1}(s)$。

![微分电路](assets/differentiation.png)

一般省略类型，只写 $\mathcal{D}$。当 $t\gt 0$ 时， $\mathcal{D}(s)[t]=s[t]-s[t-1]$。例如， $\mathcal{D}(\mathrm{id})=[\thinspace{}0\quad 1\quad 1\quad 1\quad 1\quad \cdots\thinspace{}]$。

如果 $s$ 是一个流，那么 $\mathcal{D}(s)$ 是 $s$ 的**变更流**。

**命题 2.16。** $\mathcal{D}$ 是因果且 LTI 的。

积分算子从变更“恢复”流。

**定义 2.17（积分）。** 积分算子 $\mathcal{I} _ {\mathcal{S} _ A}:\mathcal{S} _ A\to\mathcal{S} _ A$ 定义为 $\mathcal{I}(s)\triangleq \lambda s.\mathrm{fix}\thinspace{} \alpha.(s+z^{-1}(\alpha))$。

译注：PDF 左侧写作 $\mathcal{I}(s)$，右侧带有 $\lambda s$。下图及命题 2.18 给出了输出流的求值含义。

![积分电路](assets/integration.png)

我们通常也省略类型，只写 $\mathcal{I}$。这是命题 2.14 中令 $S$ 为恒等函数得到的构造。

**命题 2.18。** $\mathcal{I}(s)$ 是作用于流 $s$ 的离散（不定）积分： $\mathcal{I}(s)[t]=\sum _ {i\le t}s[i]$。

例如， $\mathcal{I}(\mathrm{id})=[\thinspace{}0\quad 1\quad 3\quad 6\quad 10\quad \cdots\thinspace{}]$。

**命题 2.19。** $\mathcal{I}$ 是因果且 LTI 的。

**定理 2.20（互逆）。** 积分和微分互为逆运算： $\forall s.\quad \mathcal{I}(\mathcal{D}(s))=\mathcal{D}(\mathcal{I}(s))=s$。

![积分与微分互消](assets/inversion.png)

## 3. 增量视图维护

这里定义 IVM，并分析其性质。

**定义 3.1。** 给定一元流算子 $Q:\mathcal{S} _ A\to\mathcal{S} _ B$，将 $Q$ 的**增量版本**定义为

$$
Q^\Delta\triangleq \mathcal{D}\circ Q\circ\mathcal{I}.\qquad\text{(3.1)}
$$

$Q^\Delta$ 与 $Q$ 具有相同的“类型”： $Q^\Delta:\mathcal{S} _ A\to\mathcal{S} _ B$。对具有多个输入的算子，我们将 $\mathcal{I}$ 分别作用于每个输入，以定义其增量版本。例如，若 $T:\mathcal{S} _ A\times\mathcal{S} _ B\to\mathcal{S} _ C$，则 $T^\Delta(a,b)\triangleq \mathcal{D}(T(\mathcal{I}(a),\mathcal{I}(b)))$。

![增量算子的定义](assets/incremental-operator.png)

若 $Q(s)=o$ 是一个计算，则 $Q^\Delta$ 执行和 $Q$ “相同”的计算，输入和输出是变更流 $\Delta s$ 和 $\Delta o$。

注意，我们给出的增量计算定义只对流式计算有意义，而 [25] 等经典定义只考虑一次变更。将定义推广到流增强了它的能力，尤其是在处理递归查询时。

以下命题是我们的核心结果之一。

**命题 3.2（增量版本的性质）。**

- **可逆性。** $Q\mapsto Q^\Delta$ 是双射，其逆为 $Q\mapsto\mathcal{I}\circ Q\circ\mathcal{D}$。
- **不变性。** $+^\Delta=+$， $(z^{-1})^\Delta=z^{-1}$， $-^\Delta=-$， $\mathcal{I}^\Delta=\mathcal{I}$， $\mathcal{D}^\Delta=\mathcal{D}$。
- **推入／拉出。** $Q\circ\mathcal{I}=\mathcal{I}\circ Q^\Delta$， $\mathcal{D}\circ Q=Q^\Delta\circ\mathcal{D}$。
- **链式规则。** $(Q _ 1\circ Q _ 2)^\Delta=Q _ 1^\Delta\circ Q _ 2^\Delta$。（可推广到多个输入。）
- **加法规则。** $(Q _ 1+Q _ 2)^\Delta=Q _ 1^\Delta+Q _ 2^\Delta$。
- **回路规则。** $(\lambda s.\mathrm{fix}\thinspace{} \alpha.T(s,z^{-1}(\alpha)))^\Delta=\lambda s.\mathrm{fix}\thinspace{} \alpha.T^\Delta(s,z^{-1}(\alpha))$。

链式规则说明，下列两个电路等价。

![链式规则的等价电路](assets/chain-rule.png)

换言之，**要将复合查询增量化，可以独立地增量化每个子查询**。这为计算任意复杂查询的增量版本提供了一套简单、由语法引导且确定的做法。

回路规则说明，下列电路等价。

![回路规则的等价电路](assets/cycle-rule.png)

换言之，环绕某个查询的反馈回路的增量版本，就是以增量查询为主体的反馈回路。实现递归查询时，这一结果的重要性就会显现。

为了高效执行增量查询，我们希望直接在变更流上计算，省去对它们的积分。上面的不变性说明，流算子 $+$、 $-$ 和 $z^{-1}$ 与其增量版本相同。以下定理将结论推广到线性和双线性算子。

**定理 3.3（线性）。** 对 LTI 算子 $Q$，有 $Q^\Delta=Q$。

**定理 3.4（双线性）。** 对双线性 TI 算子 $\times$，有

$$
\begin{aligned}
(a\times b)^\Delta
&=a\times b+z^{-1}(\mathcal{I}(a))\times b+a\times z^{-1}(\mathcal{I}(b))\\
&=\mathcal{I}(a)\times b+a\times z^{-1}(\mathcal{I}(b)).
\end{aligned}
$$

![双线性算子增量化的三个等价电路](assets/bilinear-incremental.png)

改用 $\Delta a$ 表示 $a$ 的变更流，重写定理 3.4 可得熟悉的增量等值连接公式： $\Delta(a\times b)=\Delta a\times\Delta b+a\times(\Delta b)+(\Delta a)\times b$。等值连接确实是双线性的。

## 4. 关系代数的增量视图维护

第 2 节和第 3 节的结果适用于任意群取值的流。本节将这些结果用于关系数据库的 IVM。正如引言所述，我们的目标是高效地计算定义某个数据库视图的任意关系查询 $Q$ 的增量版本。

不过，这里有一个技术问题： $\mathcal{I}$ 和 $\mathcal{D}$ 算子定义在阿贝尔群上，而关系数据库是在集合上操作的，一般不构成阿贝尔群。所幸，数据库文献中有一个熟知的工具，可用 $\mathbb{Z}$-集合（Z-set，也称 z-relation [22]）来表示集合，从而把集合运算转为群运算。

我们首先定义 Z-集合群，然后回顾如何将关系查询转为在 Z-集合上工作的 DBSP 电路。这个转换得到的电路可以高效地增量化，因为许多基本关系查询都可以用 LTI 的 Z-集合算子来表达（第 4.2 节）。

### 4.1 Z-集合作为阿贝尔群

Z-集合推广了数据库表：可以把 Z-集合看作一张表，每一行都关联一个可能为负的权重。

给定集合 $A$，我们把 $A$ 上的 Z-集合定义为从 $A$ 到 $\mathbb{Z}$、具有有限支撑的函数。对这类函数 $f:A\to\mathbb{Z}$，满足 $f(x)\ne0$ 的 $x\in A$ 只有有限多个。我们也记 $\mathbb{Z}[A]$ 为元素来自 $A$ 的 Z-集合的类型。 $\mathbb{Z}[A]$ 中的值可以看作键取自 $A$、值取自 $\mathbb{Z}$ 的键值映射，这就有了采用数组下标记法的依据。因此，若 $m\in\mathbb{Z}[A]$，我们用下标记法 $m[a]$ 表示 $m(a)$。

可以通过枚举权重非零的元素及其权重来表示一个具体的 Z-集合 $m\in\mathbb{Z}[A]$： $m=\lbrace x _ 1\mapsto w _ 1,\ldots,x _ n\mapsto w _ n\rbrace$。我们称 $w _ i\in\mathbb{Z}$ 为 $x _ i\in A$ 的**权重**。权重可以为负。记 $x\in m$ 当且仅当 $m[x]\ne0$。我们也用 $w\cdot x$ 表示 $\lbrace x\mapsto w\rbrace$。

考虑一个具体例子 $R\in\mathbb{Z}[\mathrm{string}]$，定义为 $R=\lbrace \mathrm{joe}\mapsto1,\mathrm{anne}\mapsto-1\rbrace$。 $R$ 中有两个元素：权重为 1 的 joe（故 $R[\mathrm{joe}]=1$），以及权重为 $-1$ 的 anne。我们记 $\mathrm{joe}\in R$ 且 $\mathrm{anne}\in R$。

由于 $\mathbb{Z}$ 是交换环， $\mathbb{Z}[A]$ 也是交换环（因而也是群）。这个群 $(\mathbb{Z}[A],+ _ {\mathbb{Z}[A]},0 _ {\mathbb{Z}[A]},- _ {\mathbb{Z}A})$ 的加法和减法逐点定义： $(f+ _ {\mathbb{Z}[A]}g)(x)=f(x)+g(x).\quad \forall x\in A$。 $\mathbb{Z}[A]$ 的零元是函数 $0 _ {\mathbb{Z}[A]}$，定义为 $0 _ {\mathbb{Z}[A]}(x)=0.\quad \forall x\in A$。例如， $R+R=\lbrace \mathrm{joe}\mapsto2,\mathrm{anne}\mapsto-2\rbrace$。由于 Z-集合构成群，第 2 节的所有结果都适用于 Z-集合上的流。

Z-集合推广了集合和包。元素来自 $A$ 的集合可用 Z-集合表示，方法是给每个元素赋予权重 1。包是所有权重均为正数的 Z-集合。关键之处在于，Z-集合也可以表示集合和包的任意变更。变更中的负权重表示正在被“移除”的元素。

**定义 4.1。** 若 Z-集合的每个元素的权重均为 1，就说这个 Z-集合表示一个**集合**。我们定义函数 $\mathrm{isset}:\mathbb{Z}[A]\to\mathbb{B}$ 来检查这个性质：

$$
\mathrm{isset}(m)\triangleq
\begin{cases}
\mathrm{true} & \text{若 } m[x]=1,\quad \forall x\in m,\\
\mathrm{false} & \text{其他情况}.
\end{cases}
$$

在例子中， $\mathrm{isset}(R)=\mathrm{false}$，因为 $R[\mathrm{anne}]=-1$。

**定义 4.2。** 若 Z-集合的每个元素的权重都为正，就说这个 Z-集合是**正的**（或称为一个**包**）。我们定义函数 $\mathrm{ispositive}:\mathbb{Z}[A]\to\mathbb{B}$ 来检查这个性质：

$$
\mathrm{ispositive}(m)\triangleq
\begin{cases}
\mathrm{true} & \text{若 } m[x]\ge0,\quad \forall x\in A,\\
\mathrm{false} & \text{其他情况}.
\end{cases}
$$

有 $\forall m\in\mathbb{Z}[A].\quad \mathrm{isset}(m)\Rightarrow\mathrm{ispositive}(m)$。 $\mathrm{ispositive}(R)=\mathrm{false}$，因为 $R[\mathrm{anne}]=-1$。

当 $m$ 为正时，写作 $m\ge0$。对于正的 $m,n\in\mathbb{Z}[A]$，当且仅当 $m-n\ge0$ 时写作 $m\ge n$。 $\ge$ 是一个偏序。

如果函数 $f:\mathbb{Z}[A]\to\mathbb{Z}[B]$ 将正值映射为正值，我们称它**为正**： $\forall x\in\mathbb{Z}[A],\quad x\ge0 _ {\mathbb{Z}[A]}\Rightarrow f(x)\ge0 _ {\mathbb{Z}[B]}$。对函数也沿用相同的记法： $\mathrm{ispositive}(f)$。

**定义 4.3（distinct）。** 函数 $\mathit{distinct}:\mathbb{Z}[A]\to\mathbb{Z}[A]$ 将 Z-集合“转换”为集合：

$$
\mathit{distinct}(m)[x]\triangleq
\begin{cases}
1 & \text{若 } m[x]\gt 0,\\
0 & \text{其他情况}.
\end{cases}
$$

注意， $\mathit{distinct}$ 会“去掉”多重集中的重复项，也会消除负权重的元素。 $\mathit{distinct}(R)=\lbrace \mathrm{joe}\mapsto1\rbrace$。尽管这一形式十分简单，但 $\mathit{distinct}$ 的定义经过慎重选择，使我们可以用 Z-集合算子实现关系（集合）算子。

**推广电路图。** 从这里开始，电路既用于标量（这里指 Z-集合）上的计算，也用于 Z-集合流上的计算。流函数和标量函数使用同样的图形表示，即带有输入和输出箭头的方框。对于标量函数，箭头所承载的“值”是标量，而非流，方框仍然表示函数应用。我们因此也用电路描绘关系查询计划。

### 4.2 实现关系算子

此前已有研究（如 [23]）证明可以通过 Z-集合上的计算实现关系代数。表 1 给出将关系算子转换为 DBSP 的方法。第一行展示了如何递归地转换复合查询。由此可以将任意关系查询计划转换成 DBSP 电路。

这种转换相当直接，但许多算子需要应用 $\mathit{distinct}$ 才能生成集合。例如， $a\cup b=\mathit{distinct}(a+b)$， $a\setminus b=\mathit{distinct}(a-b)$， $(a\times b)((x,y))=a[x]\times b[y]$。注意，借助 $\mathit{distinct}$ 算子，DBSP 可以为**完整的关系代数**建模，其中包括集合差，也就是超出正片段的运算。

已有工作（如 [22] 中的命题 6.13）表明，一些 $\mathit{distinct}$ 调用可以从查询计划中消除而保持查询语义。后文将看到， $\mathit{distinct}$ 算子的增量版本有较大的空间开销。

**命题 4.4。** 设 $Q$ 为下列 Z-集合算子之一：过滤 $\sigma$、连接 $\bowtie$ 或笛卡尔积 $\times$。则有 $\forall i\in\mathbb{Z}[I],\quad \mathrm{ispositive}(i)\Rightarrow Q(\mathit{distinct}(i))=\mathit{distinct}(Q(i))$。

**命题 4.5。** 设 $Q$ 为下列 Z-集合算子之一：过滤 $\sigma$、投影 $\pi$、 $\mathrm{map}(f)$ [^2]、加法 $+$、连接 $\bowtie$ 或笛卡尔积 $\times$。则有 $\mathrm{ispositive}(i)\Rightarrow\mathit{distinct}(Q(\mathit{distinct}(i)))=\mathit{distinct}(Q(i))$。

[^2]: 严格而言，map（对每一行应用用户自定义函数）并非关系操作。

利用这些性质，我们可以将多个 $\mathit{distinct}$ 算子“合并”，在一串计算的末尾只执行一次 $\mathit{distinct}$。

### 4.3 增量视图维护

考虑定义了视图 $V$ 的关系查询 $Q$。为了构造增量维护 $V$ 的电路，我们执行如下各个机械化的步骤。

**算法 4.6：增量视图维护**

```text
(1) 使用表 1 中的规则将 Q 转换为电路。
(2) 应用 distinct 消除规则（4.4、4.5），直到收敛。
(3) 应用命题 2.4 提升整个电路，将它转成在流上工作的电路。
(4) 用积分和微分算子将整个电路“包起来”，使其增量化。
(5) 对查询结构递归应用命题 3.2 的链式规则，得到增量实现。
```

关于步骤（2）中规则应用顺序的说明见脚注。[^3]

[^3]: 规则应用的顺序无关紧要，因为算法具有合流性，总会产生相同的最终结果。

该算法是确定的，其运行时间与查询中的算子数量成正比。步骤（2）生成一个等价电路，其中的 $\mathit{distinct}$ 算子可能较少。步骤（3）得到的电路消耗完整数据库快照的流，输出完整视图快照的流。

**表 1：在 DBSP 中实现 SQL 关系集合算子。** 每个查询均假设输入 `I`、`I1`、`I2` 为集合，并输出集合。

| 运算 | SQL 示例 | DBSP 电路 | 细节 |
| --- | --- | --- | --- |
| 复合 | <code>SELECT DISTINCT ... FROM<br>(SELECT ... FROM ...)</code> | ![内外查询电路串接](assets/rel-composition.png) | $C _ I$ 是内层查询的电路， $C _ O$ 是外层查询的电路。 |
| 并集 | <code>(SELECT &#42; FROM I1)<br>UNION<br>(SELECT &#42; FROM I2)</code> | ![并集电路](assets/rel-union.png) | $\mathit{distinct}$ 消除重复项。实现 `UNION ALL` 时无需 $\mathit{distinct}$。 |
| 投影 | <code>SELECT DISTINCT I.c<br>FROM I</code> | ![投影电路](assets/rel-projection.png) | $\pi(i)[y]\triangleq \sum _ {x\in i,\quad x\rvert _ c=y}i[x]$。 $x\rvert _ c$ 是元组 $x$ 在列 $c$ 上的投影。 $\pi$ 是线性的，且 $\mathrm{ispositive}(\pi)$。 |
| 过滤 | <code>SELECT &#42; FROM I<br>WHERE p(I.c)</code> | ![过滤电路](assets/rel-filter.png) | 若 $P(x)$ 成立，则 $\sigma _ P(m)[x]=m[x]$，否则 $\sigma _ P(m)[x]=0$。 $P:A\to\mathbb{B}$ 是谓词。 $\sigma _ P$ 是线性的，且 $\mathrm{ispositive}(\sigma _ P)$。 |
| 笛卡尔积 | <code>SELECT I1.&#42;, I2.&#42;<br>FROM I1, I2</code> | ![笛卡尔积电路](assets/rel-product.png) | $(a\times b)((x,y))\triangleq a[x]\times b[y]$。 $\times$ 是双线性的，且 $\mathrm{ispositive}(\times)$。 |
| 等值连接 | <code>SELECT I1.&#42;, I2.&#42;<br>FROM I1 JOIN I2<br>ON I1.c1 = I2.c2</code> | ![等值连接电路](assets/rel-equi-join.png) | 当 $x\rvert _ {c _ 1}=y\rvert _ {c _ 2}$ 时， $(a\bowtie b)((x,y))\triangleq a[x]\times b[y]$。 $\bowtie$ 是双线性的，且 $\mathrm{ispositive}(\bowtie)$。 |
| 交集 | <code>(SELECT &#42; FROM I1)<br>INTERSECT<br>(SELECT &#42; FROM I2)</code> | ![交集电路](assets/rel-intersection.png) | 两个关系具有相同模式时，等值连接的特例。 |
| 差集 | <code>SELECT &#42; FROM I1<br>EXCEPT<br>SELECT &#42; FROM I2</code> | ![差集电路](assets/rel-difference.png) | $\mathit{distinct}$ 从结果中移除权重为负的元素。 |

步骤（4）得到一个消耗数据库变更流、输出视图变更流的电路。不过，电路内部仍以非增量方式运行，因为它会使用积分算子重建完整的数据库。步骤（5）把每个原语算子替换为其增量版本，以此将电路增量化。

表 1 电路中出现的大多数算子都是线性的，因此它们具有非常高效的增量版本（复杂度见第 4.4 节）。一个值得注意的例外是 $\mathit{distinct}$。下面的命题说明， $\mathit{distinct}$ 的增量版本也很高效，所需工作量与输入变更的大小成正比。

**命题 4.7。** 下列电路实现 $(↑\mathit{distinct})^\Delta$。

![增量 distinct 电路](assets/incremental-distinct.png)

其中 $H:\mathbb{Z}[A]\times\mathbb{Z}[A]\to\mathbb{Z}[A]$ 定义为

$$
H(i,d)[x]\triangleq
\begin{cases}
-1 & \text{若 } i[x]\gt 0\text{ 且 }(i+d)[x]\le0,\\
1 & \text{若 } i[x]\le0\text{ 且 }(i+d)[x]\gt 0,\\
0 & \text{其他情况}.
\end{cases}
$$

$\mathit{distinct}$ 可以高效增量化的直观原因是，只有输入中发生变化的元素才可能出现在 $(↑\mathit{distinct})^\Delta$ 的输出中。因此，输出变更的大小不会超过输入变更的大小。在上图中， $i$ 是所有变更的积分的前一版本，即要对其求 $\mathit{distinct}$ 的完整 Z-集合。加上新的增量 $d$ 时，函数 $H$ 检测 $i$ 中元素的权重是否变号（由正变负或由负变正）。

译注： $H$ 的分段定义也包括权重从正数变为零、从零变为正数的情形。

### 4.4 增量电路的复杂度

增量电路是高效的。我们衡量处理第 $t$ 次输入变更时的电路成本。即使 $Q$ 是纯函数， $Q^\Delta$ 实际上也是具有内部状态的流式系统。状态全部存储在延迟算子 $z^{-1}$ 中，其中有些延迟算子出现在 $\mathcal{I}$ 和 $\mathcal{D}$ 算子中。 $Q^\Delta$ 处理第 $t$ 次输入时产生的结果通常既依赖新的第 $t$ 次输入，也依赖它此前接收的所有输入。

我们论证，增量电路中的各算子在工作量和占用空间方面都是高效的。我们采用 IVM 的标准假设，即**每个算子**的输入变更都很小：

$$
\lvert\Delta DB[t]\rvert\ll\lvert DB[t]\rvert=\lvert(\mathcal{I}(\Delta DB))[t]\rvert.
$$

未优化的增量算子 $Q^\Delta=\mathcal{D}\circ Q\circ\mathcal{I}$ 在整个数据库 $DB$ 上求值查询 $Q$，而 $DB$ 就是输入流的积分： $DB=\mathcal{I}(\Delta DB)$。因此，它的时间复杂度和非增量地求值 $Q$ 一样。此外， $\mathcal{I}$ 和 $\mathcal{D}$ 两个算子各使用 $O(\lvert DB[t]\rvert)$ 内存。

增量化算法的步骤（5）应用第 3 节所述的优化，将各算子的时间复杂度降低到 $O(\lvert\Delta DB[t]\rvert)$ 的函数。例如，定理 3.3 允许在线性算子 $S$ 的情况下，用 $O(\lvert\Delta DB[t]\rvert)$ 时间求值 $S^\Delta$。 $\mathcal{I}$ 算子也可在 $O(\lvert\Delta DB[t]\rvert)$ 时间内求值，因为出现在输出 $\mathcal{I}(\Delta DB)[t]$ 中的所有值，必定都出现在当前输入变更 $\Delta DB[t]$ 中。同样，尽管 $\mathit{distinct}$ 算子并非线性，由命题 4.7 可知， $(↑\mathit{distinct})^\Delta$ 也可在 $O(\lvert\Delta DB[t]\rvert)$ 时间内求值。包括连接在内的双线性算子可在 $O(\lvert DB[t]\rvert\times\lvert\Delta DB[t]\rvert)$ 时间内求值，比完整重算快 $\lvert DB[t]/\Delta DB[t]\rvert$ 倍。

译注：上述积分输出的原文表述把快照中的所有值都归入当前变更；按命题 2.18，积分输出累积此前各时刻的值。这里的时间界可以理解为维护累积结果时，只需更新本次变更涉及的值。

线性算子的空间复杂度为 0（零），因为它们不持久存储任何数据。诸如 $(↑\mathit{distinct})^\Delta$、 $(↑\bowtie)^\Delta$、 $\mathcal{I}$ 和 $\mathcal{D}$ 的算子的空间复杂度是 $O(\lvert DB[t]\rvert)$。它们需要完整存储其输入或输出关系。

译注：第 2.3 节的命题 2.16 和 2.19 也将微分、积分归为线性算子，而本段将两者列为需要存储状态的算子。本段关于零空间的表述需结合具体算子理解。

#### 4.4.1 IVM 查询计划与最优性

再来看一下用算法 4.6 实现了什么。同一个关系代数查询可由多种计划实现，各种计划的成本随数据而异。[^4] 算法 4.6 的输入是查询规划器生成的（关系）非增量查询计划，输出一个与输入计划“相似”的增量计划。

[^4]: 最优计划既取决于查询，也取决于数据。

标准的查询规划器使用基于成本的启发式方法和数据统计信息来优化计划。通用 IVM 规划器没有这样的便利条件，因为计划必须在任何数据送入数据库之前生成。尽管如此，仍可使用所有标准查询优化技术（也可以基于历史统计信息）生成提供给算法 4.6 的查询计划。在 IVM 计划的语境下，最优性比临时查询的优化困难得多，因为选定的 IVM 计划将在**未来的所有数据库更新**中执行。

此外，由于增量计算维护内部状态，增量计划也就不能像临时查询那样，根据当前数据统计信息直接在运行中变更。部署新计划一般需要构建其内部状态，而这一状态由此前的完整更新历史生成。所幸，有一个简单但成本偏高的办法可以安装新的增量计划：把数据库的整个当前状态作为一次大的变更送入新计划。

### 4.5 关系查询示例

将 IVM 算法 4.6 应用于一条具体的关系 SQL 查询：

```sql
CREATE VIEW v AS
SELECT DISTINCT a.x, b.y FROM (
    SELECT t1.x, t1.id FROM t1 WHERE t1.a > 2
) a JOIN (
    SELECT t2.id, t2.y FROM t2 WHERE t2.s > 5
) b ON a.id = b.id
```

**步骤 1。** 按表 1 的转换规则构建表示该查询的 DBSP 电路。这本质上是查询的一种数据流实现。（注意，查询要求 `SELECT DISTINCT`，所以 $\sigma$ 之后有 $\mathit{distinct}$ 算子。）

![关系查询初始电路](assets/example-initial.png)

译注：SQL 文本只在外层写出 `SELECT DISTINCT`。图中内层的去重出现在初始电路中，随后由步骤 2 消除。

**步骤 2。** 应用规则消除 $\mathit{distinct}$ 算子。先用命题 4.5。

![第一次消除 distinct](assets/example-first-elimination.png)

再应用命题 4.4 的规则（从这里开始省略下标以节省空间）。

![将去重移到连接后](assets/example-push-distinct.png)

再次应用命题 4.5。

![合并去重](assets/example-consolidate.png)

此时无法再应用任何 $\mathit{distinct}$ 消除规则。

**步骤 3。** 利用提升对复合的分配性（命题 2.4）提升电路。得到的电路在流上计算，也就是说，对于每一对新输入关系 `t1` 和 `t2`，它都会输出一个视图 `V`。

![提升为流电路](assets/example-lift.png)

**步骤 4。** 将电路增量化，得到在变更上计算的电路。该电路接收关系 `t1` 和 `t2` 的变更，并为每次变更产生输出视图 `V` 的对应变更。

![以积分和微分包围电路](assets/example-bracket.png)

**步骤 5。** 应用链式规则，将该电路重写为各增量算子的复合。

![链式规则重写后的电路](assets/example-chain.png)

利用 $\sigma$ 和 $\pi$ 的线性化简电路。注意，所有线性算子都不再带有 $\cdot^\Delta$。

![利用线性性质化简](assets/example-linear.png)

最后，用双线性算子的公式（定理 3.4）替换增量连接，并按命题 4.7 替换增量 $\mathit{distinct}$，得到下列电路。

![关系查询最终增量电路](assets/example-final.png)

注意，所得电路含有三个积分操作：两个来自连接，一个来自 $\mathit{distinct}$。其中也有两个连接算子。不过，每次接收新输入时，各算子所做的工作都与变更大小成正比。

## 5. 递归查询

递归查询在许多应用中都很有用。例如，图可达性、传递闭包等图算法可以自然地表达为递归查询。

我们引入两个简单的 DBSP 流算子，用于表达递归查询的求值。借助这些算子，可以构造实现循环的电路，迭代计算直到达到不动点。

**定义 5.1。** 如果流 $s\in\mathcal{S} _ A$ 只有有限多个非零值，我们称它**几乎处处为零**。也就是说，存在时刻 $t _ 0\in\mathbb{N}$，使得 $\forall t\ge t _ 0.\quad s[t]=0$。把几乎处处为零的流的集合记为 $\bar{\mathcal{S} _ A}\subset\mathcal{S} _ A$。

**引入流。** Delta 函数 $\delta _ 0:A\to\mathcal{S} _ A$（得名于狄拉克 delta 函数）由一个标量值产生一个流：

$$
\delta _ 0(v)[t]\triangleq
\begin{cases}
v & \text{若 } t=0,\\
0 _ A & \text{其他情况}.
\end{cases}
$$

例如， $\delta _ 0(5)$ 是流 $[\thinspace{}5\quad 0\quad 0\quad 0\quad 0\quad \cdots\thinspace{}]$。

**消去流。** 我们在几乎处处为零的流上定义函数 $∫:\bar{\mathcal{S} _ A}\to A$，令 $∫(s)\triangleq \sum _ {t\ge0}s[t]$。 $∫$ 与 $\mathcal{I}$ 密切相关。若将 $\mathcal{I}$ 视为（离散）不定积分， $∫$ 就是区间 $0$ 到 $\infty$ 上的（离散）定积分。例如， $∫([\thinspace{}1\quad 2\quad 3\quad 0\quad 0\quad \cdots\thinspace{}])=6$。

对于许多类型的查询（包括下面给出的关系查询和 Datalog 查询），可以用积分到首次遇到零值时为止的方式“近似”算子 $∫$，且不损失精度。

**命题 5.2。** $\delta _ 0$ 和 $∫$ 都是 LTI 的。

**嵌套时间域。** 到目前为止，我们有一个隐含假设：一个程序里的所有流都使用同一套“时间”。例如，将两个流相加时，我们假设它们的时间维度使用同一个“时钟”。不过， $\delta _ 0$ 算子会创建一个具有“全新”的独立时间维度的流。我们要求形式良好的电路把这种嵌套时间域包在 $\delta _ 0$ 和 $∫$ 算子之间，以此“隔离”它们。

![嵌套时间域](assets/nested-domain.png)

在此电路中，双箭头表示流值，单箭头表示标量值。[^5] $Q$ 是流算子，但整个电路是标量函数。

[^5]: 只有本图采用这一约定。一般情况下，箭头的类型可以由其来源节点的类型推断。

下面将递归查询转换为 DBSP 电路的算法 5.3 总会产生形式良好的电路。

### 5.1 实现递归查询

我们描述在 DBSP 中实现分层 Datalog 递归查询的方法。一般地，递归 Datalog 程序用方程定义一组相互递归的关系 $O _ 1,\ldots,O _ n$：

$$
(O _ 1,\ldots,O _ n)=R(I _ 1,\ldots,I _ m,O _ 1,\ldots,O _ n),
$$

其中 $I _ 1,\ldots,I _ m$ 是输入关系， $R$ 是一个（非递归的）关系查询。

我们用更简单的单输入、单输出查询来描述算法。[^6] 算法的输入是形如 $O=R(I,O)$ 的 Datalog 查询，其中 $R$ 是一个非递归的关系查询，结果为一个集合，输出 $O$ 同时也是一个输入。算法的输出是对该递归查询求值的 DBSP 电路，在给定输入 $I$ 时产生输出 $O$。这里构造一个对 Datalog 查询求值的非增量电路，第 6 节将推导其增量版本。

[^6]: 配套技术报告 [12] 中的一般情形仅稍复杂一些。

**算法 5.3：递归查询**

1. 按第 4 节和表 1 所述实现非递归的关系查询 $R$。由此产生无环电路，其输入和输出均为 Z-集合。<br>![标量上的非递归查询](assets/recursion-scalar.png)

2. 提升该电路，使其在流上运算。<br>![提升后的非递归查询](assets/recursion-lift.png)

    按命题 2.4 分别提升电路中的每个算子，构造提升后的 $↑R$。

3. 构建回路，通过延迟将输出连到对应的递归输入。<br>![用延迟闭合回路](assets/recursion-delay.png)

4. 先用积分和微分节点把电路“包起来”，再用 $\delta _ 0$ 和 $∫$ 算子包起来。<br>![递归查询电路](assets/recursion-bracket.png)

这个电路内部的回路迭代地计算 $R$ 的不动点。 $\mathcal{D}$ 算子产生回路每次迭代算出的新 Datalog 事实（变更）的集合。当新事实的集合为空时，就达到了不动点。

**定理 5.4（递归的正确性）。** 若 $\mathrm{isset}(I)$ 成立，则上述电路的输出是由给定程序 $R$ 的 Datalog 语义定义的关系 $O$，它是输入关系 $I$ 的函数。

注意，若查询 $R$ 在无界数据域上计算（例如在整数上做算术），这种构造无法保证运行时达到不动点。但如果程序确实收敛，上述构造就会找到最小不动点。

事实上，该电路实现了标准的**朴素求值**算法（例如 [21] 的算法 1）。注意，电路的内层位于 $\mathcal{I}$ 和 $\mathcal{D}$ 算子之间，因此是另一个电路的增量形式。应用命题 3.2 的回路规则，可以把该电路重写如下。

![半朴素求值电路](assets/semi-naive.png) (5.1)

该电路实现了**半朴素求值**（[21] 的算法 2）。可见，半朴素求值的正确性是回路规则的直接推论。

## 6. 增量递归程序

第 2 至第 4 节展示了如何将关系查询增量化：先将查询编译为电路，再提升电路使其能在流上计算，然后应用 $\cdot^\Delta$ 算子。第 5 节展示了如何将递归查询编译为一个在内部采用增量计算（半朴素求值）来计算不动点的电路。这里我们结合这两个结果，构造可对**递归查询进行增量求值**的电路。该电路接收输入关系的更新流，每次更新都重新计算不动点。为了增量完成这一过程，它保留迭代求不动点时产生的递归关系变更流，并随输入变化调整这一流。这样，借助嵌套流，输入流的每个元素都会产生一个调整不动点计算的流。

由于流构成阿贝尔群，嵌套流（流的流） $\mathcal{S} _ {\mathcal{S} _ A}=\mathbb{N}\to(\mathbb{N}\to A)$ 也有良好定义。等价地，嵌套流是 $\mathbb{N}\times\mathbb{N}\to A$ 型的一个值，即一个具有无限多行的矩阵，由二维时间 $(t _ 0,t _ 1)$ 索引，其中每一行是一个流。配套报告 [12] 给出了嵌套流上的计算示例。

提升流算子 $S:\mathcal{S} _ A\to\mathcal{S} _ B$，得到嵌套流上的算子 $↑ S:\mathcal{S} _ {\mathcal{S} _ A}\to\mathcal{S} _ {\mathcal{S} _ B}$，使得 $(↑ S)(s)=S\circ s$，或者逐点写成

$$
(↑ S(s))[t _ 0][t _ 1]=S(s[t _ 0])[t _ 1],\qquad \forall t _ 0,t _ 1\in\mathbb{N}.
$$

特别地，标量函数 $f:A\to B$ 可以经过两次提升，产生流的流之间的算子 $↑↑ f:\mathcal{S} _ {\mathcal{S} _ A}\to\mathcal{S} _ {\mathcal{S} _ B}$。

为了定义递归的嵌套查询，需要使用一个略有不同的严格性定义。若将嵌套流算子 $F:\mathcal{S} _ {\mathcal{S} _ A}\to\mathcal{S} _ {\mathcal{S} _ B}$ 看作时间戳 $(i,j)$ 的函数，那么先前的严格性定义对应于第一维 $i$ 的严格性。这里将其扩展，使 $F$ 可以在第二维 $j$ 上严格：对任意 $s,s'\in\mathcal{S} _ {\mathcal{S} _ A}$ 和所有时刻 $t\in\mathbb{N}$， $\forall i,j\lt t.\quad s[i][j]=s'[i][j]$ 蕴含 $F(s)[i][t]=F(s')[i][t]$。命题 2.9 对这一扩展后的严格性概念仍然成立，即对严格算子 $F$，不动点算子 $\mathrm{fix}\thinspace{} \alpha.F(\alpha)$ 有良好定义。

译注：PDF 的前件把 $i$ 和 $j$ 同写在 $\forall i,j\lt t$ 下，后件仍用 $i$ 作为第一维下标。这里保留原式的量词写法。

**命题 6.1。** 算子 $↑ z^{-1}:\mathcal{S} _ {\mathcal{S} _ A}\to\mathcal{S} _ {\mathcal{S} _ A}$ 在第二维上是严格的。

嵌套流上的算子 $z^{-1}$ 延迟矩阵的“行”， $↑ z^{-1}$ 则延迟“列”。 $\mathcal{S} _ {\mathcal{S} _ A}$ 上的 $\mathcal{I}$ 算子对矩阵的行运算，将每一行视为单个值。提升在 $\mathcal{S} _ A$ 上计算的流算子，例如 $\mathcal{I}:\mathcal{S} _ A\to\mathcal{S} _ A$，也会产生嵌套流上的算子，不过此时在矩阵的列上计算： $↑\mathcal{I}:\mathcal{S} _ {\mathcal{S} _ A}\to\mathcal{S} _ {\mathcal{S} _ A}$。

**命题 6.2（提升回路）。** 对一个二元因果算子 $T$，有

$$
↑(\lambda s.\mathrm{fix}\thinspace{} \alpha.T(s,z^{-1}(\alpha)))=
\lambda s.\mathrm{fix}\thinspace{} \alpha.(↑ T)(s,(↑ z^{-1})(\alpha)).
$$

也就是说，可以通过分别提升所有算子来提升一个含有“回路”的电路，其中包括 $z^{-1}$ 反馈边。

这意味着，对 DBSP 流算子的提升可以用 DBSP 本身来表达。例如，有下列等价关系。

![提升积分算子的等价电路](assets/lift-integration.png)

利用这一命题可以提升整个电路，包括对流计算并且具有反馈边的电路。由命题 6.1 可知，这些电路有良好定义。借助这一机制，现在可以对任意电路应用算法 4.6，包括为递归定义的关系构造的电路。

**步骤 1。** 从“半朴素”电路（5.1）开始。

![增量递归推导的初始电路](assets/nested-semi-naive.png)

**步骤 2。** （对于 $\mathit{distinct}$）无需处理。

**步骤 3 和 4。** 应用命题 6.2 提升电路，然后将其增量化。

![提升并增量化半朴素电路](assets/nested-lift.png)

**步骤 5。** 应用链式规则，利用 $↑\delta _ 0$ 和 $↑∫$ 的线性。

![递归查询的增量电路](assets/nested-incremental.png) (6.1)

这就是任意递归查询的增量版本。报告 [12] 中有一个传递闭包查询的例子。

### 6.1 增量递归查询的成本

**时间复杂度。** 增量递归查询的时间复杂度可估算为不动点迭代次数与每次迭代复杂度的乘积。增量化电路（6.1）的迭代次数不会超过非增量电路（5.1）。非增量电路一旦达到不动点，输出就是常数，增量化电路中相应值的导数就变为 0。

此外，增量电路中每个算子所做的工作在渐近意义上比非增量电路少。配套报告 [12] 提供了详细分析。

**空间复杂度。** 对流 $\Delta s\in\mathcal{S} _ {\mathcal{S} _ A}$ 做积分（ $\mathcal{I}$）和微分（ $\mathcal{D}$）所用的内存与 $\sum _ {t _ 2}\sum _ {t _ 1}\lvert s[t _ 1][t _ 2]\rvert$ 成正比，即将变更量大小沿矩阵各列汇总的总量。未优化的电路分别对递归程序片段的输入积分和输出微分。当我们利用链式规则将 $\mathcal{I}$ 和 $\mathcal{D}$ 移入电路内部时，还会存储中间流的变更。实际上，我们缓存了较早时间戳下的不动点迭代结果，以便新输入变更到来时能够高效更新这些结果。注意，空间用量与计算不动点的**内层循环的迭代次数**成正比。所幸，许多递归算法用相对较少的步骤就能收敛，例如，传递闭包需要的步数为 $\log(\text{图的直径})$。

## 7. DBSP 与更丰富的查询语言

DBSP 语言能表达比目前所讨论的更丰富的流式计算，包括增量和非增量计算。本节列出若干重要的查询类型，它们都可以用 DBSP 实现，因而也可以用算法 4.6 增量化。

### 7.1 多重集与包

第 4 节已经展示了如何在集合上实现关系代数。不过，一些 SQL 查询会产生多重集，例如 `UNION ALL`。由于 Z-集合推广了多重集和包，实现多重集上的查询算子很简单，只需省略 $\mathit{distinct}$ 算子调用。例如，SQL 的 `UNION` 是 Z-集合加法再接 $\mathit{distinct}$，而 `UNION ALL` 只需 Z-集合加法。事实上，第 8 节提到的 SQL 到 DBSP 编译器支持完整的标准 SQL，包括所有多重集查询。

### 7.2 聚合

SQL 聚合将函数 $a$ 作用于一组类型为 $A$ 的值，产生某种类型 $B$ 的“标量”结果，即 $a:2^A\to B$。在 DBSP 中，聚合函数的签名为 $a:\mathbb{Z}[A]\to B$。

在 Z-集合上，SQL 的 `COUNT` 聚合由 $a _ {\mathtt{COUNT}}:\mathbb{Z}[A]\to\mathbb{Z}$ 实现，它对所有元素的权重**求和**：

$$
a _ {\mathtt{COUNT}}(s)=\sum _ {x\in s}s[x].
$$

SQL 的 `SUM` 聚合由 $a _ {\mathtt{SUM}}:\mathbb{Z}[\mathbb{R}]\to\mathbb{R}$ 实现，它对所有（实数）值做**加权求和**：

$$
a _ {\mathtt{SUM}}(s)=\sum _ {x\in s}x\times s[x].
$$

这两种实现都能正确地用于集合及多重集。

按此定义，聚合函数 $a _ {\mathtt{COUNT}}$ 和 $a _ {\mathtt{SUM}}$ 实际上是群 $\mathbb{Z}[A]$ 与结果群（分别为 $\mathbb{Z}$ 和 $\mathbb{R}$）之间的线性变换。

如果允许 DBSP 电路输出这种“标量”值，那么使用线性函数聚合就只是函数应用，因此也是线性的。但通常为了复合多个查询，聚合结果需要是只含一个值的单元素 Z-集合，而非标量值。此时，DBSP 将聚合函数实现为实际聚合与函数 $\mathrm{makeset}:A\to\mathbb{Z}[A]$ 的复合。后者将类型 $A$ 的标量值转换为单元素 Z-集合，定义如下： $\mathrm{makeset}(x)\triangleq \lbrace x\mapsto1\rbrace$。

综上，下列 SQL 查询由下面的电路实现。[^7]

```sql
SELECT SUM(c) FROM I
```

![SUM 聚合电路](assets/sum-aggregate.png)

[^7]: 实际的 SQL SUM 聚合更复杂，因为它需要跳过 NULL，并在输入集合为空时返回 NULL。这些行为均可在 DBSP 中实现。

这个电路经提升后的增量版本很有意思。由于 $\pi$ 和 $a _ {\mathtt{SUM}}$ 是线性的，它们各自都等价于自己的增量版本。尽管 $(↑\mathrm{makeset})^\Delta=\mathcal{D}\circ↑\mathrm{makeset}\circ\mathcal{I}$ 无法化简，它仍然很高效，因为其输入和输出均为单元素值，每次调用只需 $O(1)$ 的工作。

最后，一些聚合函数（如 `MIN`）并非线性的。为了处理删除，它们需要跟踪完整集合。在 DBSP 中实现这类聚合函数的提升增量版本，一种办法是直接用公式 $(↑ a _ {\mathtt{MIN}})^\Delta=\mathcal{D}\circ↑ a _ {\mathtt{MIN}}\circ\mathcal{I}$ 做“蛮力”计算。这样的实现每次调用都要做 $O(\lvert DB\rvert)$ 的工作。不过，Reactive Aggregator [47] 等方案可以实现为自定义 DBSP 算子，从而把每次更新的摊还成本降至 $O(\log\lvert DB\rvert)$。这与 $\mathit{distinct}$ 算子的定制实现类似，也是 DBSP 模块化的另一个体现，允许搭配使用经优化的算子实现。

### 7.3 分组与带索引的关系

令 $K$ 为“键值”的集合。考虑从 $K$ 到 Z-集合的有限映射所构成的数学结构 $K\to\mathbb{Z}[A]=\mathbb{Z}[A][K]$。我们把该结构的值 $i$ 称为**带索引的 Z-集合**。对每个键 $k\in K$， $i[k]$ 都是一个 Z-集合。由于陪域 $\mathbb{Z}[A]$ 是阿贝尔群，这个结构本身也是阿贝尔群。

我们用这一结构在 DBSP 中实现 SQL 的 `GROUP BY` 算子。考虑**划分函数** $p:A\to K$，它给 $A$ 中的任意一个值分配一个键。定义分组函数 $G _ p:\mathbb{Z}[A]\to\mathbb{Z}[A][K]$：

$$
G _ p(a)[k]\triangleq \sum _ {x\in a.\quad p(x)=k}a[x]\cdot x.
$$

这样就把输入 $a$ 中的每个元素映射到与其键对应的 Z-集合分组。应用于 Z-集合 $a$ 时，此函数返回一个带索引的 Z-集合，其每个元素都是一个**分组**。[^8] 对每个键 $k$，分组是一个 Z-集合，包含 $a$ 中映射到 $k$ 的全部元素（与 SQL 一样，分组是多重集）。考虑第 4 节的示例 Z-集合 $R$，以及返回字符串 $s$ 首字母的键函数 $p(s)$。那么

$$
G _ p(R)=\lbrace \mathrm{j}\mapsto\lbrace \mathrm{joe}\mapsto1\rbrace ,\quad
\mathrm{a}\mapsto\lbrace \mathrm{anne}\mapsto-1\rbrace \rbrace .
$$

也就是说，使用这个键函数分组会得到一个带索引的 Z-集合，其中有两个分组，每个分组包含一个仅含一个元素的 Z-集合。

[^8]: 我们用“群”（group）指代数结构，用“分组”（grouping）指 GROUP BY 的结果。

对任意键函数 $p$，分组函数 $G _ p$ 都是线性的！因此，DBSP 中的分组实现自动具备增量性。给定输入关系的一些变更，可以对输入发生变化的每一行分别应用划分函数，计算每个分组的变化。

注意，与 SQL 不同，DBSP 可以自然地表达对带索引的 Z-集合的计算，它们只是群结构的一个实例。在 DBSP 中，分组后可以不接聚合，并且 DBSP 可以表示任意深度的嵌套分组。我们的增量计算定义只涉及最外层结构的增量性。内层关系上的增量计算应如何定义，则留待未来探索。

### 7.4 GROUP BY 后聚合与 flatmap

在 SQL 中，分组之后几乎总是接聚合。考虑聚合函数 $a:(K\times\mathbb{Z}[A])\to B$，它产生某个群 $B$ 中的值。再考虑第 7.3 节所定义的 $\mathbb{Z}[A][K]$ 类型的带索引关系。嵌套关系聚合算子 $\mathit{Agg} _ a:\mathbb{Z}[A][K]\to B$ 分别对各分组内容应用 $a$，然后将结果相加：

$$
\mathit{Agg} _ a(g)\triangleq \sum _ {k\in K}a(k,g[k]).
$$

在前面的例子上，考虑计算相当于 `GROUP BY` 后接 `COUNT` 的结果。我们使用第 7.2 节的 Z-集合计数函数 $a _ {\mathtt{COUNT}}$，定义下列聚合函数 $\mathit{count}:K\times\mathbb{Z}[A]$：

$$
\mathit{count}(k,s)=\mathrm{makeset}((k,a _ {\mathtt{COUNT}}(s))).
$$

记号 $(a,b)$ 表示一对值 $a$ 和 $b$。那么

$$
\mathit{Agg} _ {\mathit{count}}(G _ p(R))=\lbrace (\mathrm{j},1)\mapsto1,\quad (\mathrm{a},-1)\mapsto1\rbrace .
$$

译注：原文给出 $\mathit{count}$ 的输入类型，未写箭头和返回类型。右侧调用 $\mathrm{makeset}$，故结果是由键与计数组成的单元素 Z-集合。

嵌套关系上一个非常有用的操作是 **flatmap**（SQL 中的 `UNNEST`）。它实质上是分组的逆操作，将带索引的 Z-集合转换成 Z-集合： $\mathrm{flatmap}:\mathbb{Z}[A][K]\to\mathbb{Z}[A\times K]$。实际上，flatmap 是聚合的一个特例，使用聚合函数 $a:K\times\mathbb{Z}[A]\to\mathbb{Z}[A\times K]$，定义为

$$
a(k,s)=\sum _ {x\in s[k]}s[k][x]\cdot(k,x).
$$

对于前面的例子，有

$$
\mathrm{flatmap}(G _ p(R))=\lbrace (\mathrm{j},\mathrm{joe})\mapsto1,\quad (\mathrm{a},\mathrm{anne})\mapsto-1\rbrace .
$$

译注：原文的两个返回类型都将元素类型写在键类型之前，但公式与例子都按 $(k,x)$ 的次序构造元组。公式中的 $s[k]$ 也照原文保留。

### 7.5 流式连接

考虑二元查询 $T(s,t)=\mathcal{I}(s)↑\bowtie t$。这是 Kafka 的 ksqlDB [31] 等流数据库支持的**关系到流连接**算子。流 $s$ 承载一个关系的变更，而 $t$ 承载任意数据，例如日志或遥测数据点。 $T$ 把 $t$ 中的值与关系 $\mathcal{I}(s)$ 的累积内容匹配，之后丢弃 $t$ 中的这些值。

**流式窗口查询。** 流数据库常把流中的内容组织成窗口，窗口存储时间戳位于预定范围的数据点子集。在实践中，划分窗口通常依据附在流值上的物理时间戳，前一电路则使用逻辑（事务）时间。例如，下列 CQL [9] 查询返回最近一小时内收到的所有事件。

```sql
SELECT * FROM events [RANGE 1 hour]
```

相应的电路在下图左侧，接收输入流 $s\in\mathcal{S} _ {\mathbb{Z}[A]}$ 与额外的输入 $\theta\in\mathcal{S} _ {\mathbb{R}}$，后者承载当前时间的值。

![窗口查询的两种等价电路](assets/window.png)

其中，窗口算子 $W$ 对输入 Z-集合裁剪，仅保留时间戳落后于 $\theta[t]$ 不到一小时的值。假设 $ts:A\to\mathbb{R}$ 返回值的物理时间戳，则 $W$ 定义为

$$
W(v,\theta)[t]\triangleq \lbrace x\in v[t].\quad ts(x)\ge\theta[t]-1\mathrm{hr}\rbrace .
$$

译注：原文叙述写作“不到一小时”，公式中的 $\ge$ 也包含恰好落后一小时的边界。

若 $\theta$ 单调递增，就可以把 $W$ 移入积分，得到右侧的电路。该电路使用有界内存计算无界流上的一个窗口。它是一大类窗口查询的构件，包括窗口连接和窗口聚合（例如 SQL 的 `OVER` 查询）。

### 7.6 关系 while 查询

DBSP 所能表达的程序超出 Datalog 的能力范围，参见 Datalog 上标单否定与双否定（ $\mathrm{Datalog}^{\neg}$ 和 $\mathrm{Datalog}^{\neg\neg}$）的非单调语义 [5]。我们实现下列 while 程序，其中 $Q$ 是任意查询。

```text
x := i;
while (x changes)
    x := Q(x);
```

这个程序的 DBSP 实现如下。

![关系 while 电路](assets/while.png)

可以提升这一电路，将其转成计算一系列 $i$ 值的流式电路。可用算法 4.6 将其增量化，使其在 $i$ 的变更上计算。

![增量关系 while 电路](assets/while-incremental.png)

运行时无法保证该电路会终止。不过，如果电路终止，就会产生正确的输出，即包含 $i$ 的 $Q$ 的最小不动点。

## 8. 实现

本文的范围是 DBSP 的 IVM 理论，因此这里只对实现简要说明。系统的完整描述和评估留待未来的论文。

**DBSP Rust 库。** 我们已在一个采用 MIT 许可证的开源项目中构建了 DBSP 实现，见 [项目仓库](https://github.com/vmware/database-stream-processor)。实现由 Rust 库和运行时组成。库提供基本代数数据类型的 API，例如群、有限映射、Z-集合和带索引的 Z-集合。另有一套电路构建 API，用户可以放置算子节点（对应图中的方框），再用流（对应图中的箭头）将其连接起来，从而构建 DBSP 电路。库内置了积分、微分、延迟、嵌套积分和微分的通用算子，也提供了丰富的 Z-集合基本增量算子，对应加法、取负、分组、连接、聚合、distinct、flatmap、窗口聚合等操作。

对于迭代计算，该库提供 $\delta _ 0$ 算子，以及一个通过在用户指定的条件下终止回路迭代来近似 $∫$ 的算子（通常要求某个指定流中出现零）。低层库允许用户把各原语算子的增量版本拼接起来，手动构建增量电路。该库采用一种自然的分片策略，支持数据并行的多核电路求值，并提供对多种外部数据源的适配器，例如 Kafka、CSV 文件等。库也可以把算子的内部状态溢写到持久存储。代码仓库中提供了很有前景的基准测试结果，未来工作将讨论这些结果。

**SQL 编译器。** 我们还构建了从 SQL 到 DBSP 的编译器，可将标准 SQL 查询转换成 DBSP 电路。该编译器实现了算法 4.6，因而能生成任意 SQL 查询的流式版本。编译器采用 MIT 许可证开源，见 [编译器仓库](https://github.com/vmware/sql-to-dbsp-compiler)。编译器前端的解析器和优化器建立在 Apache Calcite [10] 基础设施上。项目已成熟到可以通过全部 700 万个 SQL Logic Tests [2]。编译器处理 SQL 的各个方面，包括 NULL、三值逻辑、分组、聚合、多重集查询等。目前，关联子查询和外连接实质上会通过多个连接转换为等价的关系计划。

**形式化验证。** 我们用 Lean 定理证明器形式化并验证了本文的所有定义、引理、命题、定理和例子，并在 [14] 提供这些证明。这套形式化工作基于 mathlib [37]，它支持群和具有有限支撑的函数（用于为 Z-集合建模）。我们认为，正是 DBSP 的简单性，让我们只用相对少量的 Lean 代码（约 5 千行）完成了这些证明，并使 [12] 中的论文证明与 Lean 代码保持了紧密对应。

## 9. 相关工作

增量视图维护 [15, 16, 24–26] 是数据库中被广泛研究的问题。有关 Datalog 查询的研究结果见综述 [40]。标准方法如下：给定查询 $Q$，找出一个“增量查询”，也就是满足下式的“差分”版本 $\Delta Q$：

$$
Q(d+\Delta d)=Q(d)+\Delta Q(d,\Delta d).
$$

这样就可以复用前一次输出，计算新输入引起的变更。DBToaster 引入了递归 IVM [6, 33]，即对增量查询反复执行增量化。

已有许多面向不同查询类型的定制算法，例如 [34] 处理正的嵌套关系演算。DYN [28] 和 IDYN [29, 30] 聚焦于无环合取查询。这些方法构造支持高效查询输出视图的数据结构，以此替代持续物化该视图。PAI 映射 [4] 专门针对含有关联聚合的查询。AJU [48] 聚焦于外键连接。自定义 DBSP 算子能否达到这些面向狭窄查询类型的专用系统的效率，有待未来评估。

DBSP 是一个自底向上的系统，总是立即产生输出视图的变更。DBSP 提议将变更量作为计算结果输出（类似 kSQL [31] 的 `EMIT CHANGES` 查询），从而省去对整个输出视图的维护。IVM 系统的输入和输出都是变更流，这一点看似平常，却是我们这套解法获得对称性的关键。它既体现在 IVM 定义（3.1）里，也是链式规则成立的根本原因，而链式规则使我们的结构归纳 IVM 算法成为可能。

若干适用于类似 Datalog 的语言的 IVM 算法采用计数方法 [19, 41]，维护每条输出事实的推导次数，其中包括 DRed [26] 及其变体 [8, 13, 35, 36, 46, 49]，以及后向／前向算法及其变体 [27, 40, 41]。DBSP 的适用范围更广。我们的增量化算法可以处理任意递归查询，在允许任意更新时为递归查询生成更高效的计划，特别是删除时，其他方法可能过度删除。有意思的是，DBSP 中的 Z-集合权重与计算推导次数的方法有关，但我们对 $\mathit{distinct}$ 算子的使用说明，精确计数并非必需。

Picallo 等人 [7] 为丰富语言的 IVM 提供了一种通用解法。DBSP 要求所操作的值构成群，这一假设有两大实际好处：它大幅简化了数学表达（例如，Picallo 等人用幺半群作用为变更建模），并给出一种对任意程序进行增量化的通用简单算法（4.6）。DBSP 的缺点是，必须找到合适的群结构（例如用 Z-集合表示集合）来“嵌入”计算。Picallo 等人的“导数”概念没有唯一的定义，他们需要创造性地选择合适的导数定义，而我们需要创造性地找到合适的群结构。

事实表明，关系很容易找到合适的群结构（[33] 和 [22] 都使用 Z-集合对数据及插入、删除统一建模）。但对于其他数据类型，该怎么做并不显然，例如已排序的集合，或具有树结构的集合（如 XML 或 JSON 文档）[20]。一个有意思的问题是：“除了 Z-集合，还能把这种方法用于哪些有趣的群结构？”[43] 等论文探讨了其他可能性，例如矩阵代数、线性机器学习模型或合取查询。

DBSP 对三角形查询 [32] 没有做特殊处理。对于这个情形，有没有更好的算法？

第 7 节简要提到，DBSP 很容易为窗口查询和流数据库查询建模 [1, 9]。有个值得研究的问题：有没有 DBSP 无法表达的 CQL 查询？我们猜测没有。

Bonifati 等人 [11] 针对一种称为 Regular Datalog 的图查询实现了经过验证的 IVM 算法，该实现用 Coq 证明助手做了机器检查。他们关注的是一种特定算法，其方法并未考虑其他 SQL 算子、一般递归或自定义算子（不过它在一种意义上是模块化的，即能够递归地增量化任意查询）。此外，对所有查询，输入变更流中的删除操作都要求运行非增量查询才能恢复。我们形式化验证了本文覆盖范围更广的定理，实现本身未做形式化验证。

DBSP 也与 Differential Dataflow（DD）[39, 42] 及其理论基础 [3] 有关，近期工作见 [17, 38]。DD 的计算模型比 DBSP 更强，因为它允许时间值属于任意格。事实上，据我们所知，DD 是唯一另一个可以像 DBSP 一样高效地增量化递归查询的框架。相比之下，我们的模型使用“线性”时间，或通过模块化的提升变换 $↑$ 使用嵌套的时间维度。DBSP 可以表达增量计算和非增量计算。更重要的是，DBSP 自带算法 4.6，这是按语法结构执行的转换，可以将任何能表达的查询转换为增量版本。DD 的用户需要用增量算子手动组装增量查询。（materialize.com 提供了一种基于 DD 自动增量化 SQL 查询的产品。Differential Datalog [45] 针对 Datalog 的一种方言实现了同样的功能。）与 DD 不同，DBSP 是一套便于加入新算子的模块化理论。只要能把新算子表示成 DBSP 电路，我们就可以（1）定义它的增量版本，（2）应用增量化算法得到高效的增量实现，（3）确保它能够与任何其他算子复合。

## 10. 结论

我们介绍了 DBSP，一个基于阿贝尔群上的无限流的计算模型。在这一模型里，流有三种用途：（1）为数据库的一系列连续快照建模；（2）为数据库所经历的一系列连续变更（增量或事务），以及所维护视图的相应变更建模；（3）为递归计算中随循环传递的变量的一系列连续值建模。

我们在流上定义了抽象的增量计算概念，并定义增量化算子 $\cdot^\Delta$，它将任意流计算 $Q$ 转换为其增量版本 $Q^\Delta$。增量化算子有一些良好的代数性质，由此得到一个可为多类复杂查询进行增量化的通用算法，其中包括任意递归查询。

我们相信，DBSP 可以为流式增量计算的理论和实践奠定坚实的基础。

## 参考文献

[1] [n.d.]. The Aurora Project. <http://cs.brown.edu/research/aurora/>. 最后访问于 2022 年 11 月。

[2] [n.d.]. sqllogictest. <https://www.sqlite.org/sqllogictest/doc/trunk/about.wiki>. 最后访问于 2023 年 3 月。

[3] Martín Abadi, Frank McSherry, and Gordon Plotkin. 2015. Foundations of Differential Dataflow. In Foundations of Software Science and Computation Structures (FoSSaCS). London, UK. <http://homepages.inf.ed.ac.uk/gdp/publications/differentialweb.pdf>

[4] Supun Abeysinghe, Qiyang He, and Tiark Rompf. 2022. Efficient Incrementialization of Correlated Nested Aggregate Queries Using Relative Partial Aggregate Indexes (RPAI). In ACM SIGMOD International conference on Management of data (SIGMOD) (Philadelphia, PA, USA). 136–149. <https://doi.org/10.1145/3514221.3517889>

[5] Serge Abiteboul, Richard Hull, and Victor Vianu. 1995. Foundations of Databases. Addison-Wesley. <http://webdam.inria.fr/Alice/>

[6] Yanif Ahmad and Christoph Koch. 2009. DBToaster: A SQL Compiler for High-Performance Delta Processing in Main-Memory Databases. Proc. VLDB Endow. 2, 2 (Aug. 2009), 1566–1569. <https://doi.org/10.14778/1687553.1687592>

[7] Mario Alvarez-Picallo, Alex Eyers-Taylor, Michael Peyton Jones, and C.-H. Luke Ong. 2019. Fixing Incremental Computation. In European Symposium on Programming Languages and Systems (ESOP). Prague, Czech Republic, 525–552. <https://link.springer.com/chapter/10.1007/978-3-030-17184-1_19>

[8] Krzysztof R. Apt and Jean-Marc Pugin. 1987. Maintenance of Stratified Databases Viewed as a Belief Revision System. In ACM SIGMOD International conference on Management of data (SIGMOD). San Diego, California, 136–145. <https://doi.org/10.1145/28659.28674>

[9] Arvind Arasu, Shivnath Babu, and Jennifer Widom. 2002. An Abstract Semantics and Concrete Language for Continuous Queries over Streams and Relations. Technical Report 2002-57. Stanford InfoLab. <http://ilpubs.stanford.edu:8090/563/>

[10] Edmon Begoli, Jesús Camacho-Rodríguez, Julian Hyde, Michael J. Mior, and Daniel Lemire. 2018. Apache Calcite: A Foundational Framework for Optimized Query Processing Over Heterogeneous Data Sources. In International Conference on Management of Data (IDMD) (Houston, TX, USA). 221–230. <https://doi.org/10.1145/3183713.3190662>

[11] Angela Bonifati, Stefania Dumbrava, and Emilio Jesús Gallego Arias. 2018. Certified Graph View Maintenance with Regular Datalog. Theory and Practice of Logic Programming 18, 3-4 (2018), 372–389. <https://doi.org/10.1017/S1471068418000224>

[12] Mihai Budiu, Frank McSherry, Leonid Ryzhyk, and Val Tannen. 2022. DBSP: A Language for Expressing Incremental View Maintenance for Rich Query Languages. <https://github.com/vmware/database-stream-processor/blob/main/doc/spec.pdf>.

[13] Stefano Ceri and Jennifer Widom. 1991. Deriving Production Rules for Incremental View Maintenance. In International Conference of Very Large Data Bases (VLDB). Barcelona, Spain, 577–589. <http://www.vldb.org/conf/1991/P577.PDF>

[14] Tej Chajed. 2022. DBSP formalization. <https://github.com/tchajed/dbsp-theory>

[15] Surajit Chaudhuri, Ravi Krishnamurthy, Spyros Potamianos, and Kyuseok Shim. 1995. Optimizing Queries with Materialized Views. In International Conference on Data Engineering (ICDE). 190–200.

[16] Rada Chirkova and Jun Yang. 2012. Materialized Views. Now Publishers Inc., Hanover, MA, USA.

[17] Zaheer Chothia, John Liagouris, Frank McSherry, and Timothy Roscoe. 2016. Explaining Outputs in Modern Data Analytics. Proc. VLDB Endow. 9, 12 (Aug. 2016), 1137–1148. <https://doi.org/10.14778/2994509.2994530>

[18] Leonardo de Moura, Soonho Kong, Jeremy Avigad, Floris van Doorn, and Jakob von Raumer. 2015. The Lean Theorem Prover. In International Conference on Automated Deduction (CADE-25). Berlin, Germany.

[19] Hasanat M. Dewan, David Ohsie, Salvatore J. Stolfo, Ouri Wolfson, and Sushil Da Silva. 1992. Incremental Database Rule Processing In PARADISER. J. Intell. Inf. Syst. 1, 2 (1992), 177–209. <https://doi.org/10.1007/BF00962282>

[20] J. Nathan Foster, Ravi Konuru, Jerome Simeon, and Lionel Villard. 2008. An Algebraic Approach to XQuery View Maintenance. In ACM SIGPLAN Workshop on Programming Languages Technologies for XML. San Francisco, CA.

[21] Sergio Greco and Cristian Molinaro. 2015. Datalog and Logic Databases. Synthesis Lectures on Data Management 7, 2 (2015), 1–169. <https://doi.org/10.2200/S00648ED1V01Y201505DTM041>

[22] Todd J Green, Zachary G Ives, and Val Tannen. 2011. Reconcilable differences. Theory of Computing Systems 49, 2 (2011), 460–488. <https://web.cs.ucdavis.edu/~green/papers/tocs11_differences.pdf>

[23] Todd J. Green, Grigoris Karvounarakis, and Val Tannen. 2007. Provenance Semirings. In Symposium on Principles of Database Systems (PODS). Beijing, China, 31–40. <https://doi.org/10.1145/1265530.1265535>

[24] Timothy Griffin and Leonid Libkin. 1995. Incremental Maintenance of Views with Duplicates. In ACM SIGMOD International conference on Management of data (SIGMOD) (San Jose, California, USA). 328–339. <https://doi.org/10.1145/223784.223849>

[25] Ashish Gupta, Inderpal Singh Mumick, et al. 1995. Maintenance of materialized views: Problems, techniques, and applications. IEEE Data Eng. Bull. 18, 2 (1995), 3–18.

[26] Ashish Gupta, Inderpal Singh Mumick, and V. S. Subrahmanian. 1993. Maintaining Views Incrementally. In ACM SIGMOD International Conference on Management of Data. Washington, D.C., USA, 157–166. <https://doi.org/10.1145/170035.170066>

[27] John V. Harrison and Suzanne W. Dietrich. 1992. Maintenance of Materialized Views in a Deductive Database: An Update Propagation Approach. In Workshop on Deductive Databases (Technical Report). Washington, D.C., 56–65.

[28] Muhammad Idris, Martin Ugarte, and Stijn Vansummeren. 2017. The Dynamic Yannakakis Algorithm: Compact and Efficient Query Processing Under Updates. In ACM SIGMOD International conference on Management of data (SIGMOD) (Chicago, Illinois, USA). 1259–1274. <https://doi.org/10.1145/3035918.3064027>

[29] Muhammad Idris, Martín Ugarte, Stijn Vansummeren, Hannes Voigt, and Wolfgang Lehner. 2018. Conjunctive Queries with Inequalities under Updates. Proc. VLDB Endow. 11, 7 (mar 2018), 733–745. <https://doi.org/10.14778/3192965.3192966>

[30] Muhammad Idris, Martín Ugarte, Stijn Vansummeren, Hannes Voigt, and Wolfgang Lehner. 2019. Efficient Query Processing for Dynamically Changing Datasets. SIGMOD Rec. 48, 1 (November 2019), 33–40. <https://doi.org/10.1145/3371316.3371325>

[31] Hojjat Jafarpour, Rohan Desai, and Damian Guy. 2019. KSQL: Streaming SQL Engine for Apache Kafka. In International Conference on Extending Database Technology (EDBT). Lisbon, Portugal, 524–533. <http://openproceedings.org/2019/conf/edbt/EDBT19_paper_329.pdf>

[32] Ahmet Kara, Hung Q. Ngo, Milos Nikolic, Dan Olteanu, and Haozhe Zhang. 2020. Maintaining Triangle Queries under Updates. ACM Trans. Database Syst. 45, 3, Article 11 (aug 2020), 46 pages. <https://doi.org/10.1145/3396375>

[33] Christoph Koch. 2010. Incremental Query Evaluation in a Ring of Databases. In Symposium on Principles of Database Systems (PODS). Indianapolis, Indiana, USA, 87–98. <https://doi.org/10.1145/1807085.1807100>

[34] Christoph Koch, Daniel Lupei, and Val Tannen. 2016. Incremental View Maintenance For Collection Programming. In Symposium on Principles of Database Systems (PODS). San Francisco, California, USA, 75–90. <https://doi.org/10.1145/2902251.2902286>

[35] Jakub Kotowski, François Bry, and Simon Brodt. 2011. Reasoning as Axioms Change - Incremental View Maintenance Reconsidered. In Web Reasoning and Rule Systems RR (Lecture Notes in Computer Science, Vol. 6902). Springer, Galway, Ireland, 139–154. <https://doi.org/10.1007/978-3-642-23580-1_11>

[36] James J. Lu, Guido Moerkotte, Joachim Schü, and V. S. Subrahmanian. 1995. Efficient Maintenance of Materialized Mediated Views. In ACM SIGMOD International conference on Management of data (SIGMOD). San Jose, California, 340–351. <https://doi.org/10.1145/223784.223850>

[37] The mathlib Community. 2020. The Lean Mathematical Library. In Proceedings of the 9th ACM SIGPLAN International Conference on Certified Programs and Proofs (New Orleans, LA, USA) (CPP 2020). Association for Computing Machinery, New York, NY, USA, 367–381. <https://doi.org/10.1145/3372885.3373824>

[38] Frank McSherry, Andrea Lattuada, Malte Schwarzkopf, and Timothy Roscoe. 2020. Shared Arrangements: Practical Inter-Query Sharing for Streaming Dataflows. Proc. VLDB Endow. 13, 10 (June 2020), 1793–1806. <https://doi.org/10.14778/3401960.3401974>

[39] Frank McSherry, Derek Gordon Murray, Rebecca Isaacs, and Michael Isard. 2013. Differential Dataflow. In Conference on Innovative Data Systems Research (CIDR). Asilomar, CA, 12 pages. <https://www.cidrdb.org/cidr2013/Papers/CIDR13_Paper111.pdf>

[40] Boris Motik, Yavor Nenov, Robert Piro, and Ian Horrocks. 2019. Maintenance of Datalog materialisations revisited. Artif. Intell. 269 (2019), 76–136. <https://doi.org/10.1016/j.artint.2018.12.004>

[41] Boris Motik, Yavor Nenov, Robert Edgar Felix Piro, and Ian Horrocks. 2015. Incremental Update of Datalog Materialisation: the Backward/Forward Algorithm. In Conference on Artificial Intelligence (AAAI). Austin, Texas, 1560–1568. <http://www.aaai.org/ocs/index.php/AAAI/AAAI15/paper/view/9660>

[42] Derek G. Murray, Frank McSherry, Rebecca Isaacs, Michael Isard, Paul Barham, and Martín Abadi. 2013. Naiad: A Timely Dataflow System. In ACM Symposium on Operating Systems Principles (SOSP). Farminton, Pennsylvania, 439–455. <https://doi.org/10.1145/2517349.2522738>

[43] Milos Nikolic and Dan Olteanu. 2018. Incremental View Maintenance with Triple Lock Factorization Benefits. In International Conference on Management of Data (ICMD) (Houston, TX, USA). 365–380. <https://doi.org/10.1145/3183713.3183758>

[44] L. R. Rabiner and B. Gold (Eds.). 1975. Theory and Application of Digital Signal Processing. Prentice-Hall.

[45] Leonid Ryzhyk and Mihai Budiu. 2019. Differential Datalog. In Datalog 2.0. Philadelphia, PA, 12 pages. <http://budiu.info/work/ddlog.pdf>

[46] Martin Staudt and Matthias Jarke. 1996. Incremental Maintenance of Externally Materialized Views. In International Conference of Very Large Data Bases (VLDB). Mumbai (Bombay), India, 75–86. <http://www.vldb.org/conf/1996/P075.PDF>

[47] Kanat Tangwongsan, Martin Hirzel, Scott Schneider, and Kun-Lung Wu. 2015. General Incremental Sliding-Window Aggregation. Proc. VLDB Endow. 8, 7 (February 2015), 702–713. <https://doi.org/10.14778/2752939.2752940>

[48] Qichen Wang and Ke Yi. 2020. Maintaining Acyclic Foreign-Key Joins under Updates. In ACM SIGMOD International conference on Management of data (SIGMOD). Portland, OR, USA, 1225–1239. <https://doi.org/10.1145/3318464.3380586>

[49] Ouri Wolfson, Hasanat M. Dewan, Salvatore J. Stolfo, and Yechiam Yemini. 1991. Incremental Evaluation of Rules and its Relationship to Parallelism. In ACM SIGMOD International conference on Management of data (SIGMOD). ACM Press, Denver, Colorado, 78–87. <https://doi.org/10.1145/115790.115799>
