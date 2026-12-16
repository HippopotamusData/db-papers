---
paper_id: tidb-a-raft-based-htap-database
title: 'TiDB: A Raft-based HTAP Database'
language: zh-CN
source: source.pdf
---

# TiDB: A Raft-based HTAP Database（中文译文）

## 译者说明

本文依据同目录的 `source.pdf` 翻译。章节、图表、公式、算法、代码与参考文献按原文结构保留。

- **作者**：Dongxu Huang, Qi Liu, Qiu Cui, Zhuhe Fang\*, Xiaoyu Ma, Fei Xu, Li Shen, Liu Tang, Yuxing Zhou, Menglong Huang, Wan Wei, Cong Liu, Jian Zhang, Jianjun Li, Xuelian Wu, Lingyu Song, Ruoxi Sun, Shuaipeng Yu, Lei Zhao, Nicholas Cameron, Liquan Pei, Xin Tang
- **机构**：PingCAP
- **电子邮箱**：`{huang, liuqi, cuiqiu, fangzhuhe, maxiaoyu, xufei, shenli, tl, z, menglong, weiwan, liucong, zhangjian, jay, wuxuelian, songlingyu, sunruoxi, yusp, zhaolei, nick, liquanpei, tangxin}@pingcap.com`

\* Zhuhe Fang 为通讯作者。

- **PVLDB 引用格式**：Dongxu Huang, Qi Liu, Qiu Cui, Zhuhe Fang, Xiaoyu Ma, Fei Xu, Li Shen, Liu Tang, Yuxing Zhou, Menglong Huang, Wan Wei, Cong Liu, Jian Zhang, Jianjun Li, Xuelian Wu, Lingyu Song, Ruoxi Sun, Shuaipeng Yu, Lei Zhao, Nicholas Cameron, Liquan Pei, Xin Tang. TiDB: A Raft-based HTAP Database. *PVLDB*, 13(12): 3072-3084, 2020.
- **DOI**：https://doi.org/10.14778/3415478.3415535
- **刊物信息**：*Proceedings of the VLDB Endowment*, Vol. 13, No. 12, ISSN 2150-8097.

## 摘要

混合事务与分析处理（Hybrid Transactional and Analytical Processing，HTAP）数据库要求在相互隔离的环境中处理事务型查询和分析型查询，以消除两者之间的相互干扰。为此，有必要维护分别针对这两类查询特化的不同数据副本。然而，在一个存储系统内为分布式副本提供一致性视图极具挑战性——在该系统中，分析请求需要能够在大规模和高可用的前提下，高效地从事务负载中读取一致且新鲜的数据。

为应对这一挑战，我们提出扩展基于复制状态机（replicated state machine）的共识算法，以面向 HTAP 负载提供一致的数据副本。基于这一新颖思路，我们提出了一个基于 Raft 的 HTAP 数据库：TiDB。在该数据库中，我们设计了一个多 Raft（multi-Raft）存储系统，它由一个行存和一个列存组成。行存基于 Raft 算法构建，能够以高可用方式可扩展地物化来自事务请求的更新。特别地，它会异步地将 Raft 日志复制到学习者（learner）节点，由学习者将元组的行式格式转换为列式格式，从而构成一个可实时更新的列存。该列存使分析查询能够高效读取新鲜且一致的数据，并与行存上的事务保持强隔离。在该存储系统之上，我们构建了一个 SQL 引擎来处理大规模分布式事务以及开销高昂的分析查询；该 SQL 引擎能够最优地访问行式和列式数据副本。我们还包含了一个强大的分析引擎 TiSpark，以帮助 TiDB 接入 Hadoop 生态系统。全面实验表明，在专注于 HTAP 负载的基准测试 CH-benCHmark 下，TiDB 实现了高隔离性的高性能表现。

## 1. 引言

关系数据库管理系统（RDBMS）凭借其关系模型、强事务保证和 SQL 接口广受欢迎，并在企业业务系统等传统应用中被广泛采用。然而，老式 RDBMS 无法提供可扩展性和高可用性。因此，在 21 世纪初 [11]，互联网应用更倾向于采用 Google Bigtable [12] 和 DynamoDB [36] 等 NoSQL 系统。NoSQL 系统放宽了一致性要求，提供了高可扩展性以及键值对、图和文档等替代数据模型。然而，许多应用同样需要强事务、数据一致性和 SQL 接口，于是 NewSQL 系统应运而生。CockroachDB [38] 和 Google Spanner [14] 等 NewSQL 系统为联机事务处理（OLTP）读写负载提供了类似 NoSQL 的高可扩展性，同时仍保持事务的 ACID 保证 [32]。此外，基于 SQL 的联机分析处理（OLAP）系统也得到了快速发展，例如诸多 SQL-on-Hadoop 系统 [16]。

这些系统遵循“没有放之四海而皆准的单一方案（one size does not fit all）”范式 [37]，针对 OLAP 和 OLTP 的不同目标采用不同的数据模型与技术。然而，同时开发、部署和维护多套系统的成本非常高昂。此外，实时分析最新版本的数据具有极强的吸引力。这促使工业界和学术界兴起了混合 OLTP 与 OLAP（HTAP）系统 [30]。HTAP 系统应当像 NewSQL 系统一样实现可扩展性、高可用性和事务一致性。除此之外，HTAP 系统还需要高效读取最新数据，以在两项额外要求——**数据新鲜度（freshness）**和**隔离性（isolation）**——之下保障 OLTP 和 OLAP 请求的吞吐量与延迟。

数据新鲜度指分析查询所处理数据的最新程度 [34]。实时分析最新数据具有巨大的商业价值，但在某些 HTAP 方案中并不能得到保证，例如基于抽取-转换-加载（ETL）处理的方案。通过 ETL 流程，OLTP 系统周期性地将一批最新数据刷新到 OLAP 系统中。ETL 过程耗时数小时乃至数天，因此无法提供实时分析。虽然可以用流式同步最新更新到 OLAP 系统的方式替代 ETL 阶段以缩短同步时间，但由于这两种方法都缺乏全局数据治理模型，考虑一致性语义会变得更加复杂，而且跨多套系统对接还会引入额外开销。

隔离性指为相互独立的 OLTP 和 OLAP 查询保障各自隔离的性能。一些内存数据库（例如 HyPer [18]）允许分析查询在同一台服务器上读取来自事务处理的最新版本数据。尽管这种方法提供了新鲜数据，但无法同时为 OLTP 和 OLAP 实现高性能，原因在于数据同步代价和负载干扰。文献 [34] 通过在 HyPer 和 SAP HANA 上运行 HTAP 基准测试 CH-benCHmark [13] 研究了这一效应。研究表明，当系统同时运行分析查询时，其可达到的最大 OLTP 吞吐量会显著下降：SAP HANA [22] 的吞吐量至少下降了 3 倍，而 HyPer 至少下降了 5 倍。在 MemSQL [24] 中也证实了类似的结果。此外，内存数据库如果仅部署在单台服务器上，也无法提供高可用性和可扩展性。

为了保障隔离的性能，必须将 OLTP 和 OLAP 请求运行在不同的硬件资源上。核心难点在于如何在单一系统内从 OLTP 负载中为 OLAP 请求维护最新副本；此外，系统还需要在更多副本之间维护数据一致性。需要注意的是，维护一致的副本同样是实现高可用性所必需的 [29]。高可用性可以通过众所周知的共识算法实现，例如 Paxos [20] 和 Raft [29]。它们基于复制状态机来同步副本。扩展这些共识算法以面向 HTAP 负载提供一致副本是可行的。据我们所知，这一思路此前尚未得到研究。

沿着这一思路，我们提出了一个基于 Raft 的 HTAP 数据库：TiDB。它在 Raft 共识算法中引入了专用节点（称为**学习者（learner）**）。学习者从领导者（leader）节点异步复制事务日志，以构建用于 OLAP 查询的新副本。特别地，学习者会将日志中的行式元组转换为列式格式，使副本更适合分析查询。这种日志复制对运行在领导者节点上的事务查询几乎不产生开销。而且，这种复制的延迟非常短，足以保证 OLAP 的数据新鲜度。我们使用不同的数据副本分别处理 OLAP 和 OLTP 请求，以避免两者相互干扰；我们还可以基于行式和列式两种数据副本共同优化 HTAP 请求。基于 Raft 协议，TiDB 提供了高可用性、可扩展性和数据一致性。

TiDB 提出了一种创新方案，帮助基于共识算法的 NewSQL 系统演进为 HTAP 系统。像 Google Spanner 和 CockroachDB 这样的 NewSQL 系统通过复制数据库来为 OLTP 请求确保高可用性、可扩展性和数据持久性，它们通常借助来自共识算法的复制机制在数据副本之间同步数据。基于这种日志复制机制，NewSQL 系统可以提供一个专用于 OLAP 请求的列式副本，从而像 TiDB 一样以隔离方式支持 HTAP 请求。

我们将本文的贡献总结如下：

- 我们提出基于共识算法构建 HTAP 系统，并实现了一个基于 Raft 的 HTAP 数据库 TiDB。它是一个开源项目 [7]，能够为 HTAP 负载提供高可用性、一致性、可扩展性、数据新鲜度和隔离性。
- 我们在 Raft 算法中引入了学习者角色，以生成面向实时 OLAP 查询的列式存储。
- 我们实现了一个多 Raft 存储系统，并优化了其读写流程，使系统在扩展到更多节点时保持高性能。
- 我们为大规模 HTAP 查询定制了一个 SQL 引擎，该引擎可以最优地选择使用行式存储和列式存储。
- 我们使用 HTAP 基准测试 CH-benCHmark 开展了全面实验，从 OLTP、OLAP 和 HTAP 三个方面评估了 TiDB 的性能。

本文其余部分组织如下：我们在第 2 节阐述核心思想——基于 Raft 的 HTAP；在第 3 节介绍 TiDB 的总体架构；第 4 节和第 5 节分别详细阐述 TiDB 的多 Raft 存储和 HTAP 引擎；第 6 节给出实验评估；第 7 节总结相关工作；最后在第 8 节总结全文。

## 2. 基于 Raft 的 HTAP

Raft 和 Paxos 等共识算法是构建一致、可扩展且高可用分布式系统的基石。它们的优势在于能够借助复制状态机在服务器之间实时、可靠地复制数据。我们改造这一功能，将数据复制到不同的服务器以服务不同的 HTAP 负载。通过这种方式，我们既保证了 OLTP 与 OLAP 负载相互隔离，又确保 OLAP 请求拥有新鲜且一致的数据视图。据我们所知，此前尚无工作利用这些共识算法来构建 HTAP 数据库。

![图 1：向 Raft 组添加列式学习者](assets/fig-1.png)

**图 1：向 Raft 组添加列式学习者（Figure 1: Adding columnar learners to a Raft group）。** 图中虚线箭头表示异步复制（Asynchronous replication），点划线箭头表示多数派复制（Quorum replication）；Raft 组包含领导者（Leader）和跟随者（Follower），客户端（Client）向领导者发起读写请求、向学习者（Learner）发起读请求，学习者通过异步日志复制将行式状态机数据转换为列式状态机。

由于 Raft 算法本身的设计目标就是易于理解与实现，我们将 Raft 扩展的重点放在实现一个生产就绪（production-ready）的 HTAP 数据库上。如图 1 所示，从高层来看，我们的思路如下：数据以行式格式存储在多个 Raft 组中，用于服务事务查询；每个组由一个领导者和若干跟随者组成。我们为每个组添加一个学习者角色，以从领导者*异步*复制数据。这种方法开销低且能维护数据一致性。复制到学习者的数据会被转换为列式格式。查询优化器则被扩展为能够探索同时访问行式副本和列式副本的物理执行计划。

在标准 Raft 组中，每个跟随者都可能成为领导者来服务读写请求。因此，简单地增加更多跟随者并不能实现资源隔离。此外，增加更多跟随者会影响 Raft 组的性能，因为领导者必须在响应客户端之前等待更大规模多数派（quorum）节点的回复。为此，我们在 Raft 共识算法中引入了学习者角色。学习者既不参与领导者选举，也不计入日志复制的多数派。从领导者到学习者的日志复制是异步的；领导者在响应客户端之前无需等待学习者复制成功。领导者与学习者之间的强一致性在读取时强制保证。从设计上看，领导者与学习者之间的日志复制滞后很低，这将在实验评估章节中得到证明。

事务查询需要高效的数据更新，而连接（join）或聚合（aggregation）等分析查询通常只需要读取部分列，但需要扫描这些列上的大量行。行式格式可以利用索引高效地服务事务查询；列式格式则能高效地利用数据压缩和向量化处理。因此，在将数据复制到 Raft 学习者时，数据会从行式格式转换为列式格式。此外，学习者可以部署在独立的物理资源上。由此，事务查询和分析查询能够在相互隔离的资源上处理。

我们的设计还带来了新的优化机会。由于行式格式和列式格式之间的数据保持一致，我们的查询优化器可以生成访问其中任一存储或同时访问两者存储的物理计划。

以上我们介绍了扩展 Raft 以满足 HTAP 数据库新鲜度与隔离性要求的思路。要使 HTAP 数据库达到生产就绪水平，我们克服了诸多工程挑战，主要包括：

1. **如何构建可扩展的 Raft 存储系统以支持高并发读写？** 如果数据量超出了由 Raft 算法管理的单个节点的可用空间，我们需要一种分区策略将数据分布到多台服务器上。此外，在基本 Raft 流程中，请求是顺序处理的，且任何请求都必须在响应客户端之前获得 Raft 节点多数派的批准。这一过程涉及网络和磁盘操作，因此十分耗时。这种开销会使领导者成为请求处理的瓶颈，尤其是在大数据集上。
2. **如何以低延迟将日志同步到学习者以保持数据新鲜？** 正在执行的事务可能会产生非常庞大的日志。这些日志需要在学习者中快速重放并物化，以便新鲜数据可供读取。将日志数据转换为列式格式时，可能会因模式（schema）不匹配而遇到错误，这可能会拖慢日志同步。
3. **如何高效地处理事务查询和分析查询并保证性能？** 大型事务查询需要读写分布在多台服务器上的海量数据。分析查询同样会消耗密集资源，并且不应影响在线事务。为了降低执行开销，它们还需要同时基于行式存储和列式存储选择最优执行计划。

在接下来的章节中，我们将详细阐述 TiDB 为应对这些挑战所做的设计与实现。

## 3. 系统架构

本节介绍 TiDB 的高层结构，如图 2 所示。TiDB 支持 MySQL 协议，可由兼容 MySQL 的客户端访问。它包含三个核心组件：分布式存储层、调度驱动器（Placement Driver，PD）和计算引擎层。

![图 2：TiDB 架构](assets/fig-2.png)

**图 2：TiDB 架构（Figure 2: TiDB architecture）。** 客户端（Client）通过计算引擎层（Engine，包含 SQL 引擎与 TiSpark）访问存储层（Storage，包含行存 TiKV 的 Leaders 与列存 TiFlash 的 Learners，二者间通过日志复制同步），右侧由 PD 提供统一调度与授时。

分布式存储层由行存（TiKV）和列存（TiFlash）组成。从逻辑上看，存储在 TiKV 中的数据是一个有序的键值映射（ordered key-value map）。每个元组被映射为一个键值对：键由其表 ID（table ID）和行 ID（row ID）组成，值则是实际的行数据，其中表 ID 和行 ID 是唯一整数，行 ID 可来自主键列。例如，一个包含四列的元组编码如下：

```text
Key:{table{tableID}_record{rowID}}
Value: {col0, col1, col2, col3}
```

为了水平扩展，我们采用范围分区（range partition）策略，将庞大的键值映射切分为许多连续区间，每个区间称为一个 **Region**。每个 Region 具有多个副本以保证高可用性。系统使用 Raft 共识算法为每个 Region 维护副本间的一致性，从而形成一个 Raft 组。不同 Raft 组的领导者将数据从 TiKV 异步复制到 TiFlash。TiKV 和 TiFlash 可以部署在独立的物理资源上，从而在处理事务查询和分析查询时提供隔离性。

**调度驱动器（Placement Driver，PD）** 负责管理 Region，包括提供每个键所属的 Region 及其物理位置，以及自动迁移 Region 以均衡负载。PD 同时也是我们的时间戳授时服务（timestamp oracle），提供严格递增且全局唯一的时间戳，这些时间戳也用作我们的事务 ID。为了稳健性与性能，PD 可以包含多个 PD 成员。PD 本身不保存持久化状态，在启动时，PD 成员会从其他成员和 TiKV 节点收集所有必要数据。

计算引擎层是无状态且可扩展的。我们定制的 SQL 引擎包含基于代价的查询优化器和分布式查询执行器。TiDB 实现了基于 Percolator [33] 的两阶段提交（2PC）协议来支持事务处理。查询优化器可以根据查询情况最优地选择从 TiKV 和 TiFlash 读取数据。

TiDB 的架构满足了 HTAP 数据库的要求。TiDB 的每个组件都以高可用性和可扩展性为设计目标。存储层使用 Raft 算法实现数据副本之间的一致性。TiKV 与 TiFlash 之间的低延迟复制使新鲜数据可供分析查询读取。查询优化器结合 TiKV 与 TiFlash 之间的强一致数据，提供了快速的分析查询处理能力，同时对事务处理几乎没有影响。

除上述组件外，TiDB 还与 Spark 集成，有助于打通存储在 TiDB 和 Hadoop 分布式文件系统（HDFS）中的数据。TiDB 拥有丰富的生态工具集，用于向 TiDB 导入数据、从 TiDB 导出数据，以及将数据从其他数据库迁移至 TiDB。

在后续章节中，我们将深入探讨分布式存储层、SQL 引擎和 TiSpark，以展示生产就绪的 HTAP 数据库 TiDB 的能力。

## 4. 多 Raft 存储

图 3 展示了 TiDB 中分布式存储层的架构，其中相同形状的对象扮演相同角色。存储层由行式存储 *TiKV* 和列式存储 *TiFlash* 组成。该存储将一张大表映射为一个大型键值映射，并将其切分为许多存储在 TiKV 中的 Region。每个 Region 使用 Raft 共识算法维护副本间的一致性以实现高可用性。当数据复制到 TiFlash 时，多个 Region 可以合并为一个分区（partition），以便于表扫描。TiKV 与 TiFlash 之间的数据通过异步日志复制保持一致。由于分布式存储层由多个 Raft 组管理数据，我们将其称为多 Raft（multi-Raft）存储。在接下来的小节中，我们将详细介绍 TiKV 和 TiFlash，重点阐述使 TiDB 成为生产就绪 HTAP 数据库的各项优化。

![图 3：多 Raft 存储架构](assets/fig-3.png)

**图 3：多 Raft 存储架构（Figure 3: The architecture of multi-Raft storage）。** 表（键值映射）按范围切分为 Region 1、Region 2、Region 3 等，每个 Region 在 TiKV 中以三副本构成一个 Raft 组（矩形表示 Follower，八边形表示 Leader），各组 Leader 通过日志复制将数据同步至 TiFlash 中的学习者（Learner）分区（Partition），多个连续 Region 可合并至同一分区。

### 4.1 行式存储（TiKV）

一个 TiKV 部署由多台 TiKV 服务器组成。Region 通过 Raft 在 TiKV 服务器之间进行复制。每台 TiKV 服务器对于不同的 Region 既可以是 Raft 领导者，也可以是跟随者。在每台 TiKV 服务器上，数据和元数据持久化到嵌入式持久化键值存储 RocksDB [5] 中。每个 Region 都有一个可配置的最大尺寸，默认为 96 MB。担任 Raft 领导者的 TiKV 服务器负责处理对应 Region 的读写请求。

当 Raft 算法响应读写请求时，领导者与其跟随者之间执行如下基本 Raft 流程：

1. Region 领导者从 SQL 引擎层接收一个请求。
2. 领导者将该请求追加到其日志中。
3. 领导者将新的日志条目发送给其跟随者，跟随者随后将这些条目追加到各自的日志中。
4. 领导者等待跟随者响应。如果多数派节点成功响应，则领导者提交该请求并在本地应用（apply）它。
5. 领导者将结果返回给客户端，并继续处理后续到来的请求。

这一流程确保了数据一致性和高可用性。然而，由于各步骤按顺序执行，且可能引入较大的 I/O 开销（包括磁盘和网络），它并不能提供高效的性能。以下小节介绍我们如何优化该流程以实现高读写吞吐量，即解决第 2 节中描述的第一个挑战。

#### 4.1.1 领导者与跟随者之间的优化

在上述流程中，第 2 步和第 3 步之间不存在依赖关系，因此可以并行执行。于是，领导者在本地追加日志的同时将日志发送给跟随者。即便领导者本地追加日志失败，但只要多数派跟随者成功追加了日志，这些日志仍然可以被提交。在第 3 步中，向跟随者发送日志时，领导者会缓冲日志条目并成批发送给跟随者。发送日志之后，领导者不必等待跟随者回复，而是可以假定发送成功并按预测的日志索引继续发送后续日志；如果发生错误，领导者再调整日志索引并重新发送复制请求。在第 4 步中，领导者应用已提交日志条目的工作可以交给另一线程异步处理，因为在该阶段不存在一致性风险。基于上述优化，Raft 流程更新如下：

1. 领导者从 SQL 引擎层接收请求。
2. 领导者并行地将对应日志发送给跟随者并在本地追加日志。
3. 领导者继续接收来自客户端的请求并重复步骤 (2)。
4. 领导者提交日志并将其交由另一个线程进行应用。
5. 日志应用完成后，领导者将结果返回给客户端。

在这一优化流程中，来自客户端的任意请求仍然会走完所有 Raft 步骤，但来自多个客户端的请求可以并行执行，从而提升了整体吞吐量。

#### 4.1.2 加速客户端读请求

从 TiKV 领导者读取数据提供线性一致语义（linearizable semantics）。这意味着当在时刻 $t$ 从某个 Region 领导者读取了一个值之后，对于时刻 $t$ 之后的读请求，领导者不得返回该值的旧版本。这可以通过如前所述的方式利用 Raft 实现：为每个读请求发出一条日志条目，并在该条目提交后再返回。然而，这一过程开销高昂，因为日志必须在 Raft 组的多数派节点间复制，从而引入网络 I/O 开销。为了提升性能，我们可以避开日志同步阶段。

Raft 保证，一旦领导者成功写入数据，它就可以响应任何读请求而无需跨服务器同步日志。然而，在发生领导者选举之后，领导者角色可能会在 Raft 组内的服务器之间转移。为了实现从领导者直接读取，TiKV 实现了文献 [29] 中描述的以下读优化：

第一种方法称为**读索引（read index）**。当领导者响应一个读请求时，它记录当前的提交索引（commit index）作为本地读索引，随后向跟随者发送心跳消息以确认自身的领导者角色。如果它确实仍是领导者，一旦其已应用索引（applied index）大于或等于该读索引，就可以返回值。这种方法提升了读性能，尽管会带来少量的网络开销。

另一种方法是**租约读（lease read）**，它降低了读索引所引起的心跳网络开销。领导者和跟随者约定一个租约期（lease period），在此期间跟随者不会发起选举请求，从而确保领导者不会变更。在租约期内，领导者无需联系跟随者即可响应任意读请求。当各节点上的 CPU 时钟差异不大时，这种方法运行良好。

除领导者外，跟随者也可以响应客户端的读请求，这称为**跟随者读（follower read）**。跟随者收到读请求后，会向领导者询问最新的读索引。如果本地已应用索引等于或大于该读索引，跟随者就可以直接向客户端返回值；否则，它必须等待日志应用完成。跟随者读能够缓解热点 Region 领导者的压力，从而提升读性能；此后还可以通过增加更多跟随者进一步提升读性能。

#### 4.1.3 管理海量 Region

海量 Region 分布在服务器集群上。服务器规模与数据量都在动态变化，且 Region 可能会聚集在部分服务器上，尤其是领导者副本。这会导致一些服务器的磁盘过度使用，而另一些服务器则处于空闲状态。此外，服务器还可能加入集群或从集群移出。

为了在服务器间均衡 Region，调度驱动器（PD）在副本数量和位置约束下对 Region 进行调度。一项关键约束是将同一个 Region 的至少三个副本放置在不同的 TiKV 实例上，以确保高可用性。PD 通过心跳收集各服务器的具体信息来完成初始化，同时监控每台服务器的负载，并在不影响应用的情况下将热点 Region 迁移至不同服务器。

另一方面，维护海量 Region 需要发送心跳和管理元数据，这会造成大量网络和存储开销。然而，如果一个 Raft 组没有任何负载，发送心跳就是不必要的。根据各 Region 负载的繁忙程度，我们可以动态调整发送心跳的频率，从而降低出现网络延迟或节点过载等问题的可能性。

#### 4.1.4 动态 Region 分裂与合并

一个过大的 Region 可能会变得过于热点，无法在合理时间内完成读写。热点或过大的 Region 应当分裂（split）为更小的 Region，以更好地分散负载。另一方面，系统中也可能存在许多体积小且很少被访问的 Region，但系统仍需维护它们的心跳和元数据；在某些情况下，维护这些小 Region 会带来显著的网络和 CPU 开销，因此有必要合并（merge）较小的 Region。注意，为了保持 Region 之间的有序性，我们只合并键空间中相邻的 Region。基于观测到的负载，PD 会动态向 TiKV 发送分裂和合并命令。

分裂操作会将一个 Region 划分为若干新的、更小的 Region，每个新 Region 覆盖原 Region 中一段连续的键范围。覆盖最右侧范围的 Region 复用原 Region 的 Raft 组，其他 Region 则使用新的 Raft 组。分裂流程类似于 Raft 中的常规更新请求：

1. PD 向某个 Region 的领导者下发分裂命令。
2. 收到分裂命令后，领导者将该命令转换为一条日志并复制给所有跟随者节点。该日志仅包含一条分裂命令，而不修改实际数据。
3. 一旦多数派复制了该日志，领导者提交分裂命令，并将该命令应用到 Raft 组中的所有节点。应用过程包括更新原 Region 的范围和纪元（epoch）元数据，以及创建新的 Region 来覆盖其余范围。注意，该命令以原子方式应用并同步落盘。
4. 为分裂出的每个 Region 副本创建一个 Raft 状态机并启动运行，形成新的 Raft 组。原 Region 的领导者向 PD 上报分裂结果，分裂流程完成。

注意，与提交其他 Raft 日志类似，只要多数派节点提交了分裂日志，分裂流程即告成功，而无需等待所有节点完成 Region 分裂。分裂之后，如果发生网络分区，拥有最新纪元（epoch）的那一组节点胜出。由于只需要变更元数据，Region 分裂的开销很低。分裂命令完成后，新分裂出的 Region 可能会随着 PD 的常规负载均衡在服务器之间迁移。

合并两个相邻 Region 是分裂的逆过程。PD 会迁移这两个 Region 的副本，使它们分别共置（colocate）在同一组服务器上。随后，通过一个两阶段操作在每台服务器上本地合并这两个 Region 的共置副本，即停止其中一个 Region 的服务并将其合并到另一个 Region 中。这种方法与分裂 Region 不同，因为它无法在两个 Raft 组之间使用日志复制流程来就合并达成共识。

### 4.2 列式存储（TiFlash）

尽管我们如上所述优化了从 TiKV 读取数据的流程，但 TiKV 中的行式数据并不适合快速分析。因此，我们在 TiDB 中引入了一个列式存储（TiFlash）。TiFlash 由学习者节点组成，这些节点仅从 Raft 组接收 Raft 日志，并将行式元组转换为列式数据。它们不参与 Raft 的日志提交或领导者选举协议，因此对 TiKV 造成的开销很小。

用户可以使用一条 SQL 语句为表设置列式副本：

```sql
ALTER TABLE x SET TiFLASH REPLICA n;
```

其中 `x` 是表名，`n` 是副本数，默认值为 1。添加列式副本类似于为表添加一个异步列式索引。TiFlash 中的每张表被划分为许多分区，每个分区覆盖一段连续的元组范围，对应 TiKV 中的若干连续 Region。更大的分区有利于范围扫描。

初始化 TiFlash 实例时，相关 Region 的 Raft 领导者开始向新的学习者复制数据。如果数据量过大而无法快速同步，领导者会发送其数据快照（snapshot）。初始化完成后，TiFlash 实例便开始监听来自各 Raft 组的更新。学习者节点收到一批日志包后，会将日志应用到本地状态机，包括重放日志、转换数据格式，以及更新本地存储中的对应值。

在以下小节中，我们将说明 TiFlash 如何高效应用日志并与 TiKV 保持一致视图，这解决了我们在第 2 节中描述的第二个挑战。

#### 4.2.1 日志重放器

根据 Raft 算法，学习者节点收到的日志是线性一致的。为了保持已提交数据的线性一致语义，日志按先进先出（FIFO）策略重放。日志重放包含三个步骤：

1. **压缩日志（Compacting logs）**：根据后文第 5.1 节描述的事务模型，事务日志分为三种状态：预写（prewritten）、已提交（committed）或已回滚（rollbacked）。已回滚日志中的数据无需写入磁盘，因此压缩过程会根据已回滚日志删除无效的预写日志，并将有效日志放入缓冲区。
2. **解码元组（Decoding tuples）**：缓冲区中的日志被解码为行式元组，去除关于事务的冗余信息。随后，解码后的元组被放入行缓冲区（row buffer）。
3. **转换数据格式（Transforming data format）**：如果行缓冲区中的数据量超过大小上限，或其停留时长超过时间间隔上限，这些行式元组将被转换为列式数据并写入本地分区数据池。格式转换依赖本地缓存的模式信息，该模式会如后文所述定期与 TiKV 同步。

为了说明日志重放过程的细节，考虑如下示例。我们将每条 Raft 日志项抽象为 `transaction ID-operation type[transaction status][@start_ts][#commit_ts]operation data`。按照典型 DML 操作，操作类型包括插入、更新和删除元组；事务状态可以是预写（prewritten）、已提交（committed）或已回滚（rollbacked）；操作数据可以是具体插入或更新的元组，也可以是被删除的键。

在表 1 所示的示例中，原始日志包含 8 条记录，试图插入 2 个元组、更新 1 个元组并删除 1 个元组。但由于插入 `k1` 的操作被回滚，8 条原始日志中只保留了 6 条，并从中解码出 3 个元组。最终，这 3 个解码后的元组被转换为 5 列：操作类型、提交时间戳、键，以及两列数据。这些列会被追加到 DeltaTree 中。

**表 1：日志重放与解码（Table 1: Log replaying and decoding）**

| 阶段 | 内容 |
| --- | --- |
| 原始日志（Raw logs） | {1}{insert}{prewritten@1}{k1→ (a1, b1)}<br>{2}{insert}{prewritten@2}{k2→ (a2, b2)}<br>{3}{update}{prewritten@3}{k3→ (a3, b3)}<br>{1}{insert}{rollbacked@1}<br>{2}{insert}{committed#4}<br>{3}{update}{committed#5}<br>{4}{delete}{prewritten@6}{k4}<br>{4}{delete}{committed#7} |
| 压缩后日志（Compacted logs） | {2}{insert}{prewritten@2}{k2→ (a2, b2)}<br>{3}{update}{prewritten@3}{k3→ (a3, b3)}<br>{2}{insert}{committed#4}<br>{3}{update}{committed#5}<br>{4}{delete}{prewritten@6}{k4}<br>{4}{delete}{committed#7} |
| 解码后元组（Decoded tuples） | {insert}{#4}{k2→ (a2, b2)}<br>{update}{#5}{k3→ (a3, b3)}<br>{delete}{#7}{k4} |
| 列式数据（Columnar data） | {insert,update,delete,}<br>{#4,#5,#7,}<br>{k2,k3,k4,}<br>{a2,a3,,}<br>{b2,b3,,} |

#### 4.2.2 模式同步

为了实时将元组转换为列式格式，学习者节点必须知晓最新的表模式（schema）。这种有模式（schemaful）的处理方式与 TiKV 上将元组编码为字节数组的无模式（schemaless）操作不同。最新的模式信息存储在 TiKV 中。为了减少 TiFlash 向 TiKV 请求最新模式的次数，每个学习者节点都维护一个模式缓存。

![图 4：列式 DeltaTree](assets/fig-4.png)

**图 4：列式 DeltaTree（Figure 4: The columnar delta tree）。** 顶部为建于增量空间之上的 B+ 树索引；左侧新到达的更新先追加至内存（Memory）与磁盘（Disk）中的增量空间（Delta space，包含 Delta 0、Delta 1 等），随后经周期性合并（Merge）写入稳定空间（Stable space，包含 Chunk 0、Chunk 1 等）。

该缓存通过模式同步器（schema syncer）与 TiKV 的模式保持同步。如果缓存的模式已经过期，正在解码的数据就会与本地模式不匹配，数据必须重新转换。在模式同步频率与模式不匹配次数之间存在权衡。我们采用两阶段策略：

- **常规同步（Regular synchronization）**：模式同步器周期性地从 TiKV 拉取最新模式，并将变更应用到本地缓存。在大多数情况下，这种常规同步降低了同步模式的频率。
- **强制同步（Compulsive synchronization）**：如果模式同步器检测到模式不匹配，它会主动向 TiKV 拉取最新模式。当元组与模式中的列数不一致或某列数值溢出时，可能会触发这一同步。

#### 4.2.3 列式 DeltaTree

为了以高吞吐量高效地读写列式数据，我们设计了一种新的列式存储引擎 **DeltaTree**，它立即追加增量更新（delta updates），之后再将其与每个分区此前的稳定版本合并。在 DeltaTree 中，增量更新和稳定数据分开存储，如图 4 所示。在稳定空间（stable space）中，分区数据以数据块（chunk）形式存储，每个块覆盖该分区中更小一段范围的元组；而且这些行式元组按列逐列存储。相比之下，增量更新则按照 TiKV 生成它们的顺序直接追加到增量空间（delta space）中。TiFlash 中列式数据的存储格式与 Parquet [4] 类似，同样将行组（row group）存储为列式数据块。不同之处在于，TiFlash 将一个行组的列数据及其元数据存放在不同文件中以便并发更新文件，而不像 Parquet 那样只存放在单个文件中。TiFlash 仅使用常见的 LZ4 [2] 压缩算法压缩数据文件，以节省磁盘空间。

新到达的增量是一批原子性的插入数据或一个删除范围。这些增量先缓存在内存中并物化到磁盘上。由于按顺序存储，它们起到了预写日志（WAL）的作用。这些增量通常存放在许多小文件中，因此在读取时会造成较大的 I/O 开销。为了降低代价，我们周期性地将这些小增量压缩（compact）成一个更大的增量，再将其刷盘并替换此前物化的小增量。新到达增量的内存副本有助于读取最新数据；当旧增量达到限定大小时，它们会被移除。

当读取某些特定元组的最新数据时，由于预先不知道相关增量分布在何处，必须将所有增量文件与其稳定元组进行合并（即读放大，read amplification）。由于需要读取大量文件，这一过程开销高昂。此外，许多增量文件可能包含无用数据（即空间放大，space amplification），既浪费存储空间，又会拖慢它们与稳定元组的合并速度。因此，我们周期性地将增量合并到稳定空间中：将每个增量文件及其相关数据块读入内存并合并——增量中插入的元组加入稳定数据，修改的元组替换原元组，删除的元组被移除。合并后的数据块原子地替换磁盘上的原数据块。

由于增量空间中相关的键是无序的，合并增量开销很大；这种无序性也会拖慢响应读请求时将增量与稳定数据块整合以返回最新数据的过程。为此，我们在增量空间之上构建了一棵 B+ 树索引。每条增量更新项按键和时间戳有序地插入该 B+ 树中。这种排序优先级有助于在响应读请求时高效地定位增量空间中某一段键范围的更新或查找单个键；同时，B+ 树中的有序数据也更容易与稳定数据块合并。

**表 2：DeltaTree 与 LSM 树的读性能（Table 2: Read performance of DeltaTree and LSM tree）**

| 元组数量 | 存储引擎 | 150 TPS | 1300 TPS | 8000 TPS | 14000 TPS |
| --- | --- | --- | --- | --- | --- |
| 100 M | Delta tree | 0.49 | 0.48 | 0.5 | 0.45 |
| 100 M | LSM tree | 1.01 | 0.97 | 0.94 | 0.95 |
| 200 M | Delta tree | 0.71 | 0.74 | 0.72 | 0.75 |
| 200 M | LSM tree | 1.59 | 1.63 | 1.67 | 1.64 |

> 注：表中 150、1300、8000、14000 四列对应原文跨列表头“Transactions per second（每秒事务数）”；原文表 2 未标注单元格数值的具体单位，结合正文“比 LSM 树快约两倍”的表述，数值越小表示读取越快。

我们开展了一项微基准实验，在 TiFlash 中将 DeltaTree 的性能与日志结构合并（LSM）树 [28] 进行对比，实验中数据在根据 Raft 日志更新的同时被读取。我们配置了 3 个 TiKV 节点和 1 个 TiFlash 节点，硬件配置列于实验章节。我们在 TiKV 上运行 Sysbench [6] 的纯写负载，同时在 TiFlash 上运行如下查询：

```sql
select count(id), count(k) from sbtest1
```

为了避免数据压缩带来过大的写放大，我们使用通用压缩（universal compaction）而非分层压缩（level style compaction）来实现 LSM 存储引擎；列式 OLAP 数据库 ClickHouse [1] 也采用了这一实现方式。

如表 2 所示，无论数据规模是 1 亿（100 M）还是 2 亿（200 M）元组，也不论事务负载高低，从 DeltaTree 读取都比从 LSM 树快约两倍。这是因为在 DeltaTree 中，每次读取最多访问一层由 B+ 树索引的增量文件，而在 LSM 树中则需要访问更多存在重叠的文件。在不同写负载下，性能几乎保持稳定，因为增量文件的比例基本相同。尽管 DeltaTree 的写放大（16.11）高于 LSM 树（4.74），但仍在可接受范围内。

#### 4.2.4 读取流程

与跟随者读类似，学习者节点提供快照隔离，从而允许我们在指定时间戳从 TiFlash 读取数据。收到读请求后，学习者向其对应的领导者发送读索引（read index）请求，以获取覆盖所请求时间戳的最新数据。作为响应，领导者将相关日志发送给学习者，学习者重放并存储这些日志。一旦日志写入 DeltaTree，系统便从 DeltaTree 读取指定数据以响应读请求。

## 5. HTAP 引擎

为了解决第 2 节提到的第三个挑战——即处理大规模事务与分析查询，我们提供了一个 SQL 引擎来执行事务查询和分析查询。该 SQL 引擎改造了 Percolator 模型，在分布式集群中实现了乐观锁和悲观锁；并通过基于规则与基于代价的优化器、索引以及向存储层下推计算来加速分析查询。我们还实现了 TiSpark，用于连接 Hadoop 生态系统并增强 OLAP 能力。HTAP 请求可以在相互隔离的存储和引擎服务器上分开处理。特别地，SQL 引擎和 TiSpark 能够同时利用行存和列存来获得最优结果。

### 5.1 事务处理

TiDB 提供具有快照隔离（SI）或可重复读（RR）语义的 ACID 事务。SI 让事务内的每个请求都读取数据的一致版本。RR 意味着同一事务中的不同语句可能为同一个键读到不同的值，但重复一次读取（即具有相同时间戳的两次读取）总会读到相同的值。我们的实现基于多版本并发控制（MVCC），避免了读写加锁，同时防止写-写冲突。

![图 5：乐观事务与悲观事务的执行流程](assets/fig-5.png)

**图 5：乐观事务与悲观事务的执行流程（Figure 5: The process of optimistic and pessimistic transaction）。** (a) 乐观事务（Optimistic transaction）；(b) 悲观事务（Pessimistic transaction）。图中展示了客户端（Client）、计算引擎（Engine）、PD 与 TiKV 之间从 Begin、获取 `start_ts`、执行 DML、加锁、2PC 预写（Prewrite）与提交（Commit）到返回成功的交互步骤。

在 TiDB 中，事务由 SQL 引擎、TiKV 和 PD 协同完成。事务期间各组件的职责如下：

- **SQL 引擎**：协调事务。它接收来自客户端的读写请求，将数据转换为键值格式，并使用两阶段提交（2PC）将事务写入 TiKV。
- **PD**：管理逻辑 Region 及其物理位置；提供全局、严格递增的时间戳。
- **TiKV**：提供分布式事务接口、实现 MVCC，并将数据持久化到磁盘。

TiDB 同时实现了乐观锁和悲观锁。它们改编自 Percolator 模型：选择一个键作为主键（primary key）来代表事务的状态，并基于 2PC 执行事务。乐观事务的流程如图 5 左侧所示。（为简明起见，图中忽略了异常处理。）

1. 收到客户端发来的“begin”命令后，SQL 引擎向 PD 请求一个时间戳作为该事务的开始时间戳（`start_ts`）。
2. SQL 引擎执行 SQL DML 语句，从 TiKV 读取数据并将写入缓存在本地内存中。TiKV 提供提交时间戳（`commit_ts`）在事务 `start_ts` 之前的最新版本数据。
3. 当 SQL 引擎收到客户端发来的提交（commit）命令时，启动 2PC 协议。它随机选择一个主键，并行锁定所有键，并向 TiKV 节点发送预写（prewrite）请求。
4. 如果所有预写均成功，SQL 引擎向 PD 请求一个时间戳作为事务的 `commit_ts`，并向 TiKV 发送提交命令。TiKV 提交主键并向 SQL 引擎返回成功响应。
5. SQL 引擎向客户端返回成功。
6. SQL 引擎通过向 TiKV 发送后续提交命令，异步且并行地提交其余键（secondary keys）并清除锁。

乐观事务与悲观事务的主要区别在于何时获取锁。在乐观事务中，锁是在预写阶段（上述步骤 3）逐步获取的；在悲观事务中，锁是在预写之前执行 DML 时（步骤 2 的一部分）获取的。这意味着一旦开始预写，事务就不会因为与其他事务冲突而失败。（它仍可能因网络分区或其他问题而失败。）

在悲观事务中对键加锁时，SQL 引擎会获取一个新的时间戳，称为 `for_update_ts`。如果 SQL 引擎无法获取某个锁，它可以从该锁处重试事务，而无需回滚并重试整个事务。读取数据时，TiKV 使用 `for_update_ts` 而非 `start_ts` 来决定可以读取键的哪些版本。通过这种方式，即使存在事务的部分重试，悲观事务仍能维持 RR 隔离级别。

在使用悲观事务时，用户还可以选择仅要求读已提交（RC）隔离级别。这会减少事务间的冲突从而获得更高性能，代价是事务隔离性有所降低。两者在实现上的区别在于：对于 RR，如果读操作试图访问已被另一事务锁定的键，TiKV 必须报告冲突；对于 RC，读操作可以忽略锁。

TiDB 在没有中心化锁管理器的情况下实现了分布式事务。锁存储在 TiKV 中，从而具备高可扩展性和高可用性。此外，SQL 引擎和 PD 服务器也可扩展以处理 OLTP 请求。在多台服务器上同时运行大量事务能够实现很高的并行度。

时间戳向 PD 请求。每个时间戳包含物理时间和逻辑时间：物理时间指毫秒精度的当前时间，逻辑时间占用 18 位。因此，理论上 PD 每毫秒可以分配 $2^{18}$ 个时间戳。实际上，由于分配时间戳仅消耗几个时钟周期，它每秒大约可以生成 100 万个时间戳。客户端按批次请求时间戳，以分摊开销，尤其是网络延迟。目前，在我们的实验以及许多生产环境中，获取时间戳都不是性能瓶颈。

### 5.2 分析处理

本节描述我们针对 OLAP 查询所做的优化，包括定制 SQL 引擎和 TiSpark 中的优化器、索引以及计算下推。

#### 5.2.1 SQL 引擎中的查询优化

TiDB 实现了一个两阶段查询优化器：先进行基于规则的优化（RBO）以生成逻辑计划，再进行基于代价的优化（CBO）将逻辑计划转换为物理计划。我们的 RBO 拥有丰富的变换规则集，包括裁剪无用列、消除投影、谓词下推、谓词推导、常量折叠、消除 `group by` 或外连接，以及子查询去关联（unnesting subqueries）。CBO 则根据执行代价从候选计划中选择开销最小的计划。注意，TiDB 提供 TiKV 和 TiFlash 两种数据存储，因此表扫描通常有三种选择：在 TiKV 中扫描行式表、在 TiKV 中利用索引扫描表，以及在 TiFlash 中扫描列。

索引对于提升数据库查询性能至关重要，通常用于点查（point-get）或范围查询，并为哈希连接和归并连接提供代价更低的数据扫描路径。TiDB 实现了面向分布式环境的可扩展索引。由于维护索引会消耗大量资源并可能影响在线事务和分析，我们在后台异步创建或删除索引。索引以与数据相同的方式按 Region 切分，并以键值对形式存储在 TiKV 中。唯一键索引上的一个索引项编码如下：

```text
Key: {table{tableID}_index{indexID}_indexedColValue}
Value: {rowID}
```

非唯一索引上的一个索引项编码（原文作“decoded”，应为“encoded”）如下：

```text
Key: {table{tableID}_index{indexID}_indexedColValue_rowID}
Value: {null}
```

使用索引需要通过二分查找来定位包含相关索引部分的 Region。为了提高索引选择的稳定性并降低物理优化开销，我们采用天际线剪枝（skyline pruning）算法来淘汰无用的候选索引。如果有多个候选索引匹配不同的查询条件，我们会合并部分结果（即一组满足条件的行 ID）以获得精确结果集。

![图 6：TiSpark 与 TiDB 的交互](assets/fig-6.png)

**图 6：TiSpark 与 TiDB 的交互（Figure 6: The interaction of TiSpark and TiDB）。** TiSpark 由 Spark Driver 与多个 Worker 组成，与 PD 交互，并直接读写底层多 Raft 存储（TiKV 与 TiFlash）。

物理计划（CBO 的结果）由 SQL 引擎层采用拉取迭代器模型（pulling iterator model）[17] 执行。通过将部分计算下推到存储层，可以进一步优化执行过程。在存储层中，执行这部分计算的组件称为**协处理器（coprocessor）**。协处理器在不同服务器上并行执行执行计划的子树，从而减少了必须从存储层发送到引擎层的元组数量。例如，通过在协处理器中计算过滤条件，不满足条件的元组在存储层即被过滤掉，只需将通过过滤的元组发送到引擎层。协处理器可以计算逻辑运算、算术运算及其他常见函数；在某些情况下，它还可以执行聚合和 TopN。协处理器还可以通过向量化操作进一步提升性能：不再逐行迭代整行数据，而是将行分批并按列组织数据，从而实现效率高得多的迭代。

#### 5.2.2 TiSpark

为了帮助 TiDB 接入 Hadoop 生态系统，TiDB 在多 Raft 存储之上添加了 TiSpark。除 SQL 外，TiSpark 还支持机器学习库等强大计算能力，并能够处理来自 TiDB 外部的数据。

图 6 展示了 TiSpark 如何与 TiDB 集成。在 TiSpark 中，Spark 驱动器（Spark driver）从 TiKV 读取元数据以构建 Spark 目录（catalog），包括表模式和索引信息。Spark 驱动器向 PD 请求时间戳，以从 TiKV 读取 MVCC 数据，从而确保获得数据库的一致性快照。与 SQL 引擎类似，Spark 驱动器可以将计算下推到存储层的协处理器并使用可用索引，这是通过修改 Spark 优化器生成的执行计划实现的。我们还定制了部分读操作，以从 TiKV 和 TiFlash 读取数据，并将其组装成行供 Spark 工作节点（worker）使用。例如，TiSpark 可以同时从多个 TiDB Region 读取数据，并能并行地从存储层获取索引数据。为了降低对特定 Spark 版本的依赖，这些功能大多以附加包的形式实现。

TiSpark 在两个方面不同于常见连接器。一方面，它不仅能同时读取多个数据 Region，还能并行地从存储层获取索引数据；读取索引可以帮助 Spark 中的优化器选择最优计划以降低执行代价。另一方面，TiSpark 修改 Spark 原始优化器生成的计划，将部分执行下推到存储层的协处理器，进一步降低了执行开销。除从存储层读取数据外，TiSpark 还支持以事务方式向存储层加载大规模数据；为此，TiSpark 采用两阶段提交并对表加锁。

### 5.3 隔离与协同

资源隔离是保障事务查询性能的有效途径。分析查询通常会消耗大量 CPU、内存和 I/O 带宽等资源；如果它们与事务查询一起运行，后者可能会遭到严重延迟。这一普遍规律已在先前工作 [24, 34] 中得到验证。为了在 TiDB 中避免这一问题，我们将分析查询和事务查询调度到不同的引擎服务器上，并将 TiKV 和 TiFlash 部署在独立的服务器上。事务查询主要访问 TiKV，而分析查询主要访问 TiFlash。通过 Raft 在 TiKV 和 TiFlash 之间维护数据一致性的开销很低，因此使用 TiFlash 运行分析查询对事务处理性能几乎没有影响。

由于 TiKV 和 TiFlash 之间的数据保持一致，查询既可以通过读取 TiKV 也可以通过读取 TiFlash 来服务。因此，我们的查询优化器可以在更大的物理计划空间中进行选择，最优计划有可能同时读取 TiKV 和 TiFlash。当 TiKV 访问一张表时，它提供行扫描（row scan）和索引扫描（index scan），而 TiFlash 支持列扫描（column scan）。

这三种访问路径在执行代价和数据排序属性上各不相同。行扫描和列扫描提供按主键排序的顺序；索引扫描则根据键的编码提供多种排序。不同路径的代价取决于平均元组/列/索引大小（即 $S _ {\mathrm{tuple/col/index}}$）以及估算的元组数/Region 数（即 $N _ {\mathrm{tuple/reg}}$）。我们用 $f _ {\mathrm{scan}}$ 表示数据扫描的 I/O 开销，用 $f _ {\mathrm{seek}}$ 表示文件寻道代价。查询优化器按照公式 (1) 选择最优访问路径。如公式 (2) 所示，行扫描的代价来自扫描连续的行数据以及寻道 Region 文件。列扫描的代价（公式 (3)）是扫描 $m$ 列的代价之和。如果索引列不能满足表扫描所需的全部列，索引扫描（公式 (4)）还必须考虑扫描索引文件的代价以及扫描数据文件的代价（即双重读取，double read，亦即回表读）。注意，双重读取通常会随机扫描元组，因而在公式 (5) 中涉及更多的文件寻道。

$$
C _ {\mathrm{opt}\verb0_0\mathrm{scan}} = \min(C _ {\mathrm{col}\verb0_0\mathrm{scan}}, C _ {\mathrm{row}\verb0_0\mathrm{scan}}, C _ {\mathrm{index}\verb0_0\mathrm{scan}}) \qquad \text{(1)}
$$

$$
C _ {\mathrm{row}\verb0_0\mathrm{scan}} = S _ {\mathrm{tuple}} \cdot N _ {\mathrm{tuple}} \cdot f _ {\mathrm{scan}} + N _ {\mathrm{reg}} \cdot f _ {\mathrm{seek}} \qquad \text{(2)}
$$

$$
C _ {\mathrm{col}\verb0_0\mathrm{scan}} = \sum _ {j=1}^{m} (S _ {\mathrm{col}\verb0_0 j} \cdot N _ {\mathrm{tuple}} \cdot f _ {\mathrm{scan}} + N _ {\mathrm{reg}\verb0_0 j} \cdot f _ {\mathrm{seek}}) \qquad \text{(3)}
$$

$$
C _ {\mathrm{index}\verb0_0\mathrm{scan}} = S _ {\mathrm{index}} \cdot N _ {\mathrm{tuple}} \cdot f _ {\mathrm{scan}} + N _ {\mathrm{reg}} \cdot f _ {\mathrm{seek}} + C _ {\mathrm{double}\verb0_0\mathrm{read}} \qquad \text{(4)}
$$

$$
C _ {\mathrm{double}\verb0_0\mathrm{read}} =
\begin{cases}
0 & \text{(if without double read)} \\
S _ {\mathrm{tuple}} \cdot N _ {\mathrm{tuple}} \cdot f _ {\mathrm{scan}} + N _ {\mathrm{tuple}} \cdot f _ {\mathrm{seek}} &
\end{cases} \qquad \text{(5)}
$$

为了举例说明查询优化器何时会针对同一查询中的不同表同时选择行式和列式存储，考虑如下查询：

```sql
select T.*, S.a from T join S on T.b=S.b where T.a between 1 and 100
```

这是一个典型的连接查询，其中 `T` 和 `S` 在行存中均建有 `a` 列上的索引，同时也都拥有列式副本。最优方案是通过索引从行存访问 `T`，并从列存访问 `S`。原因在于，该查询需要获取 `T` 中一定范围内的完整元组，通过索引按元组访问比列存更便宜；另一方面，获取 `S` 的两整列数据使用列存则更便宜。

TiKV 与 TiFlash 的协同仍然能够保障隔离的性能。对于分析查询，只有小范围扫描或点查才会通过跟随者读访问 TiKV，这对领导者几乎没有影响。我们还将分析查询在 TiKV 上默认允许访问的表大小限制为最多 500 MB。事务查询则可能访问来自 TiFlash 的列式数据来检查某些约束（例如唯一性）。我们为特定表设置不止一个列式副本，其中一份表副本专用于事务查询；在独立服务器上处理事务查询可避免影响分析查询。

## 6. 实验评估

本节首先分别评估 TiDB 的 OLTP 和 OLAP 能力。对于 OLAP，我们考察 SQL 引擎选择 TiKV 和 TiFlash 的能力，并将 TiSpark 与其他 OLAP 系统进行对比。随后，我们测试 TiDB 的 HTAP 性能，包括 TiKV 与 TiFlash 之间的日志复制延迟。最后，我们从隔离性的角度将 TiDB 与 MemSQL 进行比较。

### 6.1 实验设置

**集群。** 我们在一个由 6 台服务器组成的集群上开展全面实验；每台服务器配备 188 GB 内存和两颗 Intel® Xeon® CPU E5-2630 v4 处理器，即两个 NUMA 节点。每颗处理器有 10 个物理核心（20 个线程）和 25 MB 共享 L3 缓存。服务器运行 Centos 7.6.1810 版本，并通过 10 Gbps 以太网互联。

**工作负载。** 我们的实验采用 CH-benCHmark 的混合 OLTP 与 OLAP 工作负载，源代码已在线公布 [7]。该基准由标准的 OLTP 和 OLAP 基准 TPC-C 与 TPC-H 组成：OLTP 部分直接基于未修改的 TPC-C 基准构建；OLAP 部分包含 22 条受 TPC-H 启发的分析查询，其模式从 TPC-H 适配到 CH-benCHmark 模式，并补充了 3 张缺失的 TPC-H 关系表。运行时，两类工作负载由多个客户端同时发起，实验中会变化客户端数量。吞吐量分别以每秒查询数（QPS）或每秒事务数（TPS）衡量。CH-benCHmark 中的数据量单位与 TPC-C 相同，称为仓库（warehouse）。100 个仓库大约占用 70 GB 内存。

### 6.2 OLTP 性能

我们在 CH-benCHmark 的 OLTP 部分（即 TPC-C 基准）下，评估 TiDB 使用乐观锁或悲观锁时的独立 OLTP 性能，并将其与另一个分布式 NewSQL 数据库 CockroachDB（CRDB）进行对比。CRDB 部署在 6 台同构服务器上。对于 TiDB，SQL 引擎和 TiKV 部署在 6 台服务器上，并且它们的实例在每台服务器上分别绑定到两个 NUMA 节点；PD 部署在 6 台服务器中的 3 台上。为了均衡请求，TiDB 和 CRDB 均通过 HAProxy 负载均衡器访问。我们在 50、100 和 200 个仓库规模下，使用不同数量的客户端测量吞吐量和平均延迟。

![图 7：OLTP 性能](assets/fig-7.png)

**图 7：OLTP 性能（Figure 7: OLTP performance）。** (a) 50 仓库（50 W）吞吐量；(b) 100 仓库（100 W）吞吐量；(c) 200 仓库（200 W）吞吐量；(d) 200 仓库（200 W）平均延迟（图中纵轴标注为 `Avg. latency (us)`）。图例对比了 CRDB、TiDB（乐观锁）与 TiDB（悲观锁）。

图 7(b) 和图 7(c) 中的吞吐量曲线不同于图 7(a)。在图 7(a) 中，当客户端数少于 256 时，无论采用乐观锁还是悲观锁，TiDB 的吞吐量都随客户端数增加而上升；超过 256 个客户端后，乐观锁的吞吐量保持稳定随后开始下降，而悲观锁的吞吐量在 512 个客户端时达到最大值随后下降。图 7(b) 和图 7(c) 中 TiDB 的吞吐量则持续增长。这一结果符合预期，因为在高并发且数据规模较小时资源竞争最为激烈。

总体而言，乐观锁的性能优于悲观锁，但在数据规模较小且高并发的情况下（50 或 100 个仓库上的 1024 个客户端）除外——此时资源竞争激烈，导致大量乐观事务发生重试。由于 200 个仓库下的资源竞争较轻，乐观锁仍然能产生更好的性能。

> 译注：此处原文正文表述与图 7(b)、(c)、(d) 的图例着色存在出入——按图 7(a) 的图例，绿色三角代表 TiDB（悲观锁）、橙色圆点代表 TiDB（乐观锁），而在原图 7(b)、(c)、(d) 中绿色曲线/柱条在 100 W（64–512 客户端）与 200 W（全部客户端数）上均表现出更高的吞吐量与更低的延迟。本文按原文保留正文文字与原图，不做擅自改写。

在大多数情况下，TiDB 的吞吐量高于 CRDB，尤其是在大仓库规模上使用乐观锁时。即便为了公平对比而采用悲观锁（CRDB 始终使用悲观锁），TiDB 的性能仍然更高。我们认为 TiDB 的性能优势（原文误拼作 `TiBD`）源于对事务处理和 Raft 算法的优化。

图 7(d) 表明，更多客户端会带来更高延迟，尤其是在达到最大吞吐量之后，因为更多请求必须等待更长时间。这也解释了为什么仓库数越少延迟越高。对于相同数量的客户端，吞吐量越高意味着 TiDB 和 CRDB 的延迟越低。50 和 100 个仓库上也存在类似结果。

**表 3：时间戳获取性能（Table 3: Performance of timestamp retrieval）**

| 服务器数（Servers） | 单机统计：计数（Count） | 单机统计：最大延迟（Max, ms） | 单机统计：≥ 1 ms 次数 | 单机统计：≥ 2 ms 次数 |
| --- | --- | --- | --- | --- |
| 6 | 602594 | 1 | 248 | 0 |
| 12 | 319585 | 2 | 254 | 100 |
| 24 | 135278 | 2 | 322 | 15 |

由于向 PD 请求时间戳可能是潜在瓶颈，我们对此进行了性能评估。我们使用 1200 个客户端持续请求时间戳，这些客户端分布在集群中的不同服务器上。模拟 TiDB 的行为，每个客户端按批次向 PD 发送时间戳请求。如表 3 所示，6 台服务器中的每一台每秒可以获取 602594 个时间戳，这超过了运行 TPC-C 基准所需速率的 100 倍——运行 TPC-C 时，TiDB 每台服务器每秒最多请求 6000 个时间戳。当增加服务器数量时，每台服务器收到的时间戳数量下降，但总时间戳数几乎不变。这一速率远超任何现实需求。就延迟而言，只有极小比例的请求耗时 1 ms 或 2 ms。我们得出结论：目前从 PD 获取时间戳并不是 TiDB 的性能瓶颈。

### 6.3 OLAP 性能

我们从两个视角评估 TiDB 的 OLAP 性能。首先，我们在 100 个仓库规模的 CH-benCHmark OLAP 部分下，评估 SQL 引擎最优选择行存或列存的能力。我们设置了三种存储配置：仅 TiKV（TiKV only）、仅 TiFlash（TiFlash only）以及同时使用 TiKV 和 TiFlash（TiKV & TiFlash）。每条查询运行 5 次并计算平均执行时间。如图 8 所示，仅从单一类型存储获取数据时，两种存储并不存在绝对优劣；而同时请求 TiKV 和 TiFlash 始终表现更好。

![图 8：分析查询对 TiKV 或 TiFlash 的选择](assets/fig-8.png)

**图 8：分析查询对 TiKV 或 TiFlash 的选择（Figure 8: Choice of TiKV or TiFlash for analytical queries）。** 展示 11 条 CH-benCHmark 分析查询（Q1、Q4、Q6、Q8、Q9、Q11、Q12、Q13、Q14、Q19、Q22）在“仅 TiKV”“仅 TiFlash”与“TiKV 与 TiFlash 协同”三种存储配置下的平均执行时间（单位：秒）。

Q8、Q12 和 Q22 产生了有趣的结果：在 Q8 和 Q12 中，“仅 TiKV”耗时少于“仅 TiFlash”，但在 Q22 中耗时更多；而在三条查询中，“TiKV 与 TiFlash”的表现都优于“仅 TiKV”和“仅 TiFlash”。

Q12 主要包含两表连接，但在不同存储配置下采取了不同的物理实现。在“仅 TiKV”配置下，它采用索引连接（index join），从 `ORDER_LINE` 表扫描少量满足条件的元组，并通过索引查找 `OORDER` 表。索引读取器（index reader）的代价低得多，因此优于“仅 TiFlash”配置下扫描两张表所需列的哈希连接（hash join）。当同时使用 TiKV 和 TiFlash 时，代价进一步降低，因为它采用了更便宜的索引连接：从 TiFlash 扫描 `ORDER_LINE`，并在 TiKV 中利用索引查找 `OORDER`。在“TiKV 与 TiFlash”配置下，读取列存使“仅 TiKV”情况的执行时间减半。

在 Q22 中，其 `exists()` 子查询被转换为反半连接（anti-semi join）。它在“仅 TiKV”配置下采用索引连接，在“仅 TiFlash”配置下采用哈希连接。但与 Q12 的执行不同，这里的索引连接比哈希连接代价更高。当从 TiFlash 获取内表、并从 TiKV 利用索引查找外表时，索引连接的代价得以降低。因此，“TiKV 与 TiFlash”配置再次耗时最少。

Q8 更为复杂，包含 9 张表的连接。在“仅 TiKV”配置下，它采用 2 个索引归并连接（index merge join）和 6 个哈希连接，并通过索引查找两张表（`CUSTOMER` 和 `OORDER`）。该计划耗时 1.13 秒，优于“仅 TiFlash”配置下执行 8 个哈希连接的方案（耗时 1.64 秒）。在“TiKV 与 TiFlash”配置下，其开销进一步降低：物理计划几乎不变，仅在 6 个哈希连接中改为从 TiFlash 扫描数据。这一改进将执行时间降至 0.55 秒。在这三条查询中，单独使用 TiKV 或 TiFlash 的性能表现不一，而将二者结合则取得了最佳结果。

对于 Q1、Q4、Q6、Q11、Q13、Q14 和 Q19，“仅 TiFlash”表现优于“仅 TiKV”，且“TiKV 与 TiFlash”获得与“仅 TiFlash”相同的性能。这 7 条查询的原因各不相同：Q1 和 Q6 主要由单表聚合组成，因此在 TiFlash 的列存上运行耗时更短，是最优选择；这些结果印证了先前工作所描述的列存优势。Q4 和 Q11 在各种配置下各自采用相同的物理计划，但由于从 TiFlash 扫描数据比从 TiKV 扫描更便宜，“仅 TiFlash”的执行时间更短，同样是最优选择。Q13、Q14 和 Q19 各自包含一个两表连接，实现为哈希连接；尽管“仅 TiKV”在探测哈希表时采用了索引读取器，但仍比从 TiFlash 扫描数据代价更高。

Q9 是一条多表连接查询。在“仅 TiKV”配置下，它利用索引在部分表上采用索引归并连接，这比在 TiFlash 上执行哈希连接更便宜，因此成为最优选择。Q7、Q20 和 Q21 产生了类似的结果，但由于篇幅有限而予以省略。22 条 TPC-H 风格查询中其余 8 条在三种存储配置下性能相当。

![图 9：CH-benCHmark 分析查询的性能对比](assets/fig-9.png)

**图 9：CH-benCHmark 分析查询的性能对比（Figure 9: Performance comparison of CH-benCHmark analytical queries）。** 在 500 仓库规模下，对比 Greenplum、PrestoDB、SparkSQL 和 TiSpark 执行 22 条 CH-benCHmark 分析查询的时间（单位：秒）。

此外，我们在 500 个仓库规模下，使用 CH-benCHmark 的全部 22 条分析查询，将 TiSpark 与 SparkSQL、PrestoDB 和 Greenplum 进行对比。每个数据库均安装在 6 台服务器上。对于 SparkSQL 和 PrestoDB，数据以列式 Parquet 文件形式存储在 Hive 中。图 9 对比了这些系统的性能。TiSpark 的性能与 SparkSQL 相当，因为它们使用相同的引擎。两者的性能差距很小，主要源于访问不同的存储系统：扫描压缩的 Parquet 文件开销更低，因此 SparkSQL 通常优于 TiSpark。不过，在某些情况下，当 TiSpark 能将更多计算下推到存储层时，这一优势会被抵消。将 TiSpark 与 PrestoDB 和 Greenplum 对比，本质上是 SparkSQL（TiSpark 的底层引擎）与另外两个引擎的对比，这超出了本文的范围，因此我们不作详细讨论。

### 6.4 HTAP 性能

除了考察独立的事务处理（TP）和分析处理（AP）性能外，我们还基于完整的 CH-benCHmark 混合负载评估 TiDB，并使用相互独立的事务客户端（TC）和分析客户端（AC）。这些实验在 100 个仓库规模下进行。数据加载到 TiKV 中，并同步复制到 TiFlash。TiKV 部署在 3 台服务器上，由一个 TiDB SQL 引擎实例访问；TiFlash 部署在另外 3 台服务器上，并与一个 TiSpark 实例共置。该配置将分析查询和事务查询分开服务。每次测试运行 10 分钟，包含 3 分钟预热期。我们测量了 TP 和 AP 负载的吞吐量与平均延迟。

图 10(a) 和图 10(b) 分别展示了在不同 TP 客户端和 AP 客户端数量下事务的吞吐量和平均延迟。吞吐量随 TP 客户端数增加而上升，但在略少于 512 个客户端时达到最大值。在 TP 客户端数相同的情况下，相比没有 AP 客户端时，增加更多分析处理客户端对 TP 吞吐量的影响最多不超过 10%。这证实了 TiKV 与 TiFlash 之间的日志复制实现了高度隔离，尤其是与第 6.6 节中 MemSQL 的表现形成鲜明对比；这一结果与文献 [24] 中的结果类似。

![图 10：TiDB 的 HTAP 性能](assets/fig-10.png)

**图 10：TiDB 的 HTAP 性能（Figure 10: HTAP performance of TiDB）。** 在 100 仓库规模下，(a) 不同 TP 客户端数与 AC 数量下的 OLTP 吞吐量（TPS）；(b) OLTP 平均延迟（原图纵轴标注为 `Avg. latency (us)`）；(c) 不同 AP 客户端数与 TC 数量下的 OLAP 吞吐量（QPS）；(d) OLAP 平均延迟（ms）。

事务的平均延迟没有上限地持续增长。这是因为尽管更多客户端发起了更多请求，但它们无法立即完成而必须等待；等待时间导致了延迟的上升。

图 10(c) 和图 10(d) 展示了类似的吞吐量和延迟结果，用以体现 TP 对 AP 请求的影响。AP 吞吐量在 16 个 AP 客户端下很快达到最大值，因为 AP 查询开销高昂且相互竞争资源；随着 AP 客户端进一步增多，这种竞争导致吞吐量下降。在 AP 客户端数相同的情况下，吞吐量几乎保持不变，降幅最多仅为 5%。这表明 TP 并不会显著影响 AP 的执行。分析查询平均延迟的上升源于客户端增多带来的更长等待时间。

### 6.5 日志复制延迟

为了实现实时分析处理，事务更新应当能够立即对 TiFlash 可见。这种数据新鲜度取决于 TiKV 与 TiFlash 之间的日志复制延迟。我们在运行 CH-benCHmark 时，针对不同数量的事务客户端和分析客户端测量了日志复制时间。我们记录了运行 CH-benCHmark 10 分钟期间每一次复制的延迟，并每 10 秒计算一次平均延迟；同时还统计了这 10 分钟内日志复制延迟的分布情况，如表 4 所示。

![图 11：日志复制的可见性延迟](assets/fig-11.png)

**图 11：日志复制的可见性延迟（Figure 11: Visibility delay of log replication）。** 在 600 秒运行期间内，每 10 秒统计的平均日志复制延迟（ms），对比四种客户端组合（`AC=2,TC=64`、`AC=2,TC=1024`、`AC=32,TC=64`、`AC=32,TC=1024`）：(a) 10 仓库规模；(b) 100 仓库规模。

**表 4：可见性延迟的数量分布（Table 4: The count distribution of visibility delay）**

| W（仓库数） | 时间（ms） | AC=2, TC=64 | AC=2, TC=1024 | AC=32, TC=64 | AC=32, TC=1024 |
| --- | --- | --- | --- | --- | --- |
| 10 | < 100 | 95.98% | 96.22% | 84.13% | 90.96% |
| 10 | < 500 | 99.43% | 99.36% | 98.98% | 98.45% |
| 10 | < 1000 | 99.62% | 99.90% | 99.74% | 99.49% |
| 100 | < 100 | 82.98% | 86.31% | 48.51% | 48.77% |
| 100 | < 500 | 95.50% | 97.69% | 71.24% | 72.06% |
| 100 | < 1000 | 98.64% | 99.58% | 84.82% | 87.17% |

如图 11(a) 所示，在 10 个仓库规模下，日志复制延迟始终低于 300 ms，且绝大多数延迟低于 100 ms。图 11(b) 表明，在 100 个仓库规模下延迟有所增加，但绝大多数仍低于 1000 ms。表 4 给出了更精确的细节：在 10 个仓库下，无论客户端配置如何，几乎 99% 的查询耗时低于 500 ms；在 100 个仓库下，当分析客户端为 2 个和 32 个时，分别约有 99% 和 85% 的查询耗时低于 1000 ms。这些指标凸显了 TiDB 在 HTAP 负载下能够保证约 1 秒级别的数据新鲜度。

对比图 11(a) 和图 11(b)，我们观察到延迟时间与数据规模有关。仓库数量越多，延迟越大，因为更多的数据引入了更多需要同步的日志。此外，延迟还取决于分析请求的数量，而受事务客户端数量的影响较小。这一点在图 11(b) 中清晰可见：32 个 AC 带来的延迟高于 2 个 AC；而在分析客户端数量相同时，延迟差别不大。表 4 展示了更精确的结果：在 100 个仓库下，使用 2 个 AC 时超过 80% 的查询耗时低于 100 ms，而使用 32 个 AC 时不到 50% 耗时低于 100 ms。这是因为更多的分析查询会以更高的频率触发日志复制。

### 6.6 与 MemSQL 的对比

我们使用 CH-benCHmark（原文误排为 `CH-benC -Hmark`）将 TiDB 与 MemSQL 7.0 进行对比。本实验旨在凸显当前主流 HTAP 系统的隔离性问题，而非比较 OLTP 和 OLAP 的绝对性能。MemSQL 是一个分布式关系数据库，能够大规模处理事务和实时分析。MemSQL 部署在 6 台服务器上：1 个主节点（master）、1 个聚合节点（aggregator）和 4 个叶节点（leaves）。我们向 MemSQL 加载了 100 个仓库的数据，并在不同数量的 AP 和 TP 客户端下运行基准测试。测试运行 10 分钟，包含 5 分钟预热期。

![图 12：MemSQL 的 HTAP 性能](assets/fig-12.png)

**图 12：MemSQL 的 HTAP 性能（Figure 12: HTAP performance of MemSQL）。** 在 100 仓库规模下，(a) 不同 TP 客户端数与 AP 客户端数（0、2、4、8、16）下的 OLTP 吞吐量（kTPS）；(b) 不同 AP 客户端数与 TP 客户端数（64、128、256、512）下的 OLAP 吞吐量（QPS）。

与图 10 形成对比，图 12 展示了负载干扰对 MemSQL 性能的显著影响。特别地，随着 AP 客户端数量增加，事务吞吐量大幅减慢，下降超过 5 倍。AP 吞吐量也会随 TP 客户端增多而下降，但这种影响没有那么明显，因为事务查询并不需要像分析查询那样消耗海量资源。

## 7. 相关工作

构建 HTAP 系统的常见方法包括：从现有数据库演进、扩展开源分析系统，以及从零开始构建。TiDB 是从零开始构建的，在架构、数据组织方式（原文作 `data origination`）、计算引擎和一致性保证方面均与其他系统有所不同。

**从现有数据库演进。** 成熟数据库可以基于既有产品提供 HTAP 解决方案，并且尤其侧重于加速分析查询。它们采用定制方法分别实现数据一致性和高可用性。相比之下，TiDB 天然受益于 Raft 中的日志复制机制，同时实现了数据一致性和高可用性。

Oracle [19] 在 2014 年推出了 Database In-Memory 选件，作为业界首个双格式内存 RDBMS。该选件旨在打破分析查询负载的性能壁垒，同时不损害（甚至提升）常规事务负载的性能。其列式存储是一个在某一时间点一致的只读快照，并通过全在线重填充（fully-online repopulation）机制进行更新。Oracle 的后续工作 [27] 介绍了其分布式架构的高可用性设计，并提供了容错的分析查询执行能力。

SQL Server [21] 在核心中集成了两种专用存储引擎：用于分析负载的 Apollo 列式存储引擎，以及用于事务负载的 Hekaton 内存引擎。数据迁移任务会周期性地将 Hekaton 表尾部的数据复制到压缩列存中。SQL Server 使用列存索引和批处理来高效处理分析查询，并利用 SIMD [15] 进行数据扫描。

SAP HANA 支持高效评估分离的 OLAP 和 OLTP 查询，并为两者使用不同的数据组织方式。为了扩展 OLAP 性能，它异步地将行存数据复制到分布在服务器集群上的列存中 [22]。该方法能够提供具有亚秒级可见性的 MVCC 数据，但在错误处理和维护数据一致性方面需要耗费大量精力。更重要的是，其事务引擎仅部署在单节点上，缺乏高可用性。

**改造开源系统。** Apache Spark 是一个开源数据分析框架，需要引入事务模块才能实现 HTAP。下文列出的多个系统都遵循这一思路。而 TiDB 并不深度依赖 Spark，TiSpark 只是扩展组件；即便没有 TiSpark，TiDB 也是一个独立的 HTAP 数据库。

Wildfire [10, 9] 基于 Spark 构建了一个 HTAP 引擎。它在同一种列式数据组织（即 Parquet）上处理分析请求和事务请求，对并发更新采用最后写入胜出（last-write-wins）语义，对读操作提供快照隔离。为了实现高可用性，分片日志会在不借助共识算法的情况下复制到多个节点。分析查询和事务查询可以在独立节点上处理，但处理最新更新时存在明显延迟。Wildfire 还针对大规模 HTAP 负载采用了一种统一的多版本、多区域索引（multi-zone indexing）方法 [23]。

SnappyData [25] 提出了一个面向 OLTP、OLAP 和流式分析的统一平台。它将用于高吞吐分析的计算引擎（Spark）与横向扩展的内存事务存储（GemFire）集成在一起。近期更新以行式格式存储，随后随时间推移转为列式格式以供分析查询使用。事务遵循 2PC 协议，并利用 GemFire 的 Paxos 实现来确保整个集群的共识与一致性视图。

**从零开始构建。** 许多新型 HTAP 系统从不同侧面探索了混合负载处理，包括利用内存计算提升性能、优化数据存储以及增强可用性。与 TiDB 不同，它们无法同时提供高可用性、数据一致性、可扩展性、数据新鲜度和隔离性。

MemSQL [3] 拥有同时支持可扩展内存 OLTP 和快速分析查询的引擎。MemSQL 可以按行式或列式格式存储数据库表；它可以将部分数据保留为行式格式，并在写入磁盘时转换为列式格式以实现快速分析。它会将重复查询编译为底层机器码以加速分析查询，并使用大量无锁数据结构辅助事务处理。然而，在运行 HTAP 负载时，它无法为 OLAP 和 OLTP 提供隔离的性能。

HyPer [18] 利用操作系统的 `fork` 系统调用为分析负载提供快照隔离。其更新版本采用了 MVCC 实现，以提供可串行化、快速事务处理和快速扫描。ScyPer [26] 对 HyPer 进行了扩展，通过逻辑或物理重做日志传播更新，从而在远程副本上大规模执行分析查询。

BatchDB [24] 是一款专为 HTAP 负载设计的内存数据库引擎。它依赖带专用副本的主从复制，每个副本分别针对特定工作负载类型（OLTP 或 OLAP）进行优化。它最大限度地减少了事务引擎与分析引擎之间的负载交互，从而在严格的 SLA 下实现对新鲜数据的实时分析。需要注意的是，它在行式副本上执行分析查询，且不承诺高可用性。

基于血统的数据存储（Lineage-based data store，L-Store）[35] 通过引入更新友好的血统式存储架构，在单一统一引擎中融合了实时分析与事务查询处理。该存储在原生多版本列式存储模型之上实现了无竞争更新机制，以便延迟且独立地将稳定数据从写优化列式格式转存为读优化列式布局。

Peloton [31] 是一个自动驾驶（self-driving）SQL 数据库管理系统。它尝试在运行时针对 HTAP 负载自适应调整数据组织方式（原文作 `data origination`）[8]，并采用无锁多版本并发控制来支持实时分析。然而，从设计上看它是一个单节点内存数据库。

CockroachDB [38] 是一个分布式 SQL 数据库，提供高可用性、数据一致性、可扩展性和隔离性。与 TiDB 一样，它构建在 Raft 算法之上并支持分布式事务。它提供比快照隔离更强的隔离属性：可串行化（serializability）。然而，它不支持专用的 OLAP 或 HTAP 功能。

## 8. 结论

本文提出了一个生产就绪的 HTAP 数据库：TiDB。TiDB 构建在基于 Raft 算法的分布式行式存储 TiKV 之上。我们引入了面向实时分析的列式学习者节点，它们从 TiKV 异步复制日志，并将行式数据转换为列式格式。TiKV 与 TiFlash 之间的这种日志复制以极低开销提供了实时数据一致性。TiKV 和 TiFlash 可以部署在独立的物理资源上，以高效处理事务查询和分析查询；TiDB 在为事务查询和分析查询扫描表时能够最优地选择访问它们。实验结果表明，TiDB 在 HTAP 基准测试 CH-benCHmark 下表现优异。TiDB 为将 NewSQL 系统演进为 HTAP 系统提供了一种通用方案。

## 9. 参考文献

1. Clickhouse. https://clickhouse.tech.
2. LZ4. https://github.com/lz4/lz4.
3. MemSQL. https://www.memsql.com.
4. Parquet. https://parquet.apache.org.
5. RocksDB. https://rocksdb.org.
6. Sysbench. https://github.com/akopytov/sysbench.
7. TiDB. https://github.com/pingcap/tidb.
8. J. Arulraj, A. Pavlo, and P. Menon. Bridging the Archipelago between Row-Stores and Column-Stores for Hybrid Workloads. In *SIGMOD*, pages 583–598. ACM, 2016.
9. R. Barber, C. Garcia-Arellano, R. Grosman, R. Müller, et al. Evolving Databases for New-Gen Big Data Applications. In *CIDR*. www.cidrdb.org, 2017.
10. R. Barber, M. Huras, G. M. Lohman, C. Mohan, et al. Wildfire: Concurrent Blazing Data Ingest and Analytics. In *SIGMOD*, pages 2077–2080. ACM, 2016.
11. R. Cattell. Scalable SQL and NoSQL data stores. *SIGMOD Rec.*, 39(4):12–27, 2010.
12. F. Chang, J. Dean, S. Ghemawat, W. C. Hsieh, D. A. Wallach, M. Burrows, T. Chandra, A. Fikes, and R. Gruber. Bigtable: A Distributed Storage System for Structured Data. In *OSDI*, pages 205–218. USENIX Association, 2006.
13. R. L. Cole, F. Funke, L. Giakoumakis, W. Guy, et al. The mixed workload CH-benCHmark. In *DBTest 2011*, page 8. ACM, 2011.
14. J. C. Corbett, J. Dean, M. Epstein, A. Fikes, et al. Spanner: Google’s Globally Distributed Database. *ACM Trans. Comput. Syst.*, 31(3):8:1–8:22, 2013.
15. Z. Fang, B. Zheng, and C. Weng. Interleaved Multi-Vectorizing. *PVLDB*, 13(3):226–238, 2019.
16. A. Floratou, U. F. Minhas, and F. Özcan. SQL-on-Hadoop: Full Circle Back to Shared-Nothing Database Architectures. *PVLDB*, 7(12):1295–1306, 2014.
17. G. Graefe. Volcano - An Extensible and Parallel Query Evaluation System. *IEEE Trans. Knowl. Data Eng.*, 6(1):120–135, 1994.
18. A. Kemper and T. Neumann. HyPer: A hybrid OLTP&OLAP main memory database system based on virtual memory snapshots. In *ICDE*, pages 195–206. IEEE Computer Society, 2011.
19. T. Lahiri, S. Chavan, M. Colgan, D. Das, A. Ganesh, et al. Oracle Database In-Memory: A dual format in-memory database. In *ICDE*, pages 1253–1258. IEEE Computer Society, 2015.
20. L. Lamport. The Part-Time Parliament. *ACM Trans. Comput. Syst.*, 16(2):133–169, 1998.
21. P. Larson, A. Birka, E. N. Hanson, W. Huang, M. Nowakiewicz, and V. Papadimos. Real-Time Analytical Processing with SQL Server. *PVLDB*, 8(12):1740–1751, 2015.
22. J. Lee, S. Moon, K. H. Kim, D. H. Kim, S. K. Cha, W. Han, C. G. Park, H. J. Na, and J. Lee. Parallel Replication across Formats in SAP HANA for Scaling Out Mixed OLTP/OLAP Workloads. *PVLDB*, 10(12):1598–1609, 2017.
23. C. Luo, P. Tözün, Y. Tian, R. Barber, et al. Umzi: Unified Multi-Zone Indexing for Large-Scale HTAP. In *EDBT*, pages 1–12. OpenProceedings.org, 2019.
24. D. Makreshanski, J. Giceva, C. Barthels, and G. Alonso. BatchDB: Efficient Isolated Execution of Hybrid OLTP+OLAP Workloads for Interactive Applications. In *SIGMOD*, pages 37–50. ACM, 2017.
25. B. Mozafari, J. Ramnarayan, S. Menon, Y. Mahajan, S. Chakraborty, H. Bhanawat, and K. Bachhav. SnappyData: A Unified Cluster for Streaming, Transactions and Interactive Analytics. In *CIDR*. www.cidrdb.org, 2017.
26. T. Mühlbauer, W. Rödiger, A. Reiser, A. Kemper, and T. Neumann. ScyPer: A Hybrid OLTP&OLAP Distributed Main Memory Database System for Scalable Real-Time Analytics. In *DBIS*, volume P-214 of *LNI*, pages 499–502. GI, 2013.
27. N. Mukherjee, S. Chavan, M. Colgan, M. Gleeson, X. He, et al. Fault-tolerant real-time analytics with distributed Oracle Database In-memory. In *ICDE*, pages 1298–1309. IEEE Computer Society, 2016.
28. P. E. O’Neil, E. Cheng, D. Gawlick, and E. J. O’Neil. The Log-Structured Merge-Tree (LSM-Tree). *Acta Inf.*, 33(4):351–385, 1996.
29. D. Ongaro and J. K. Ousterhout. In Search of an Understandable Consensus Algorithm. In *USENIX ATC*, pages 305–319. USENIX Association, 2014.
30. F. Özcan, Y. Tian, and P. Tözün. Hybrid Transactional/Analytical Processing: A Survey. In *SIGMOD*, pages 1771–1775. ACM, 2017.
31. A. Pavlo, G. Angulo, J. Arulraj, H. Lin, J. Lin, et al. Self-Driving Database Management Systems. In *CIDR*. www.cidrdb.org, 2017.
32. A. Pavlo and M. Aslett. What’s Really New with NewSQL? *SIGMOD*, 45(2):45–55, 2016.
33. D. Peng and F. Dabek. Large-scale Incremental Processing Using Distributed Transactions and Notifications. In *OSDI*, pages 251–264. USENIX Association, 2010.
34. I. Psaroudakis, F. Wolf, N. May, T. Neumann, A. Böhm, A. Ailamaki, and K. Sattler. Scaling Up Mixed Workloads: A Battle of Data Freshness, Flexibility, and Scheduling. In *TPCTC*, volume 8904, pages 97–112. Springer, 2014.
35. M. Sadoghi, S. Bhattacherjee, B. Bhattacharjee, and M. Canim. L-Store: A Real-time OLTP and OLAP System. In *EDBT*, pages 540–551. OpenProceedings.org, 2018.
36. S. Sivasubramanian. Amazon dynamoDB: a seamlessly scalable non-relational database service. In *SIGMOD*, pages 729–730. ACM, 2012.
37. M. Stonebraker and U. Çetintemel. “One Size Fits All”: An Idea Whose Time Has Come and Gone (Abstract). In *ICDE*, pages 2–11. IEEE Computer Society, 2005.
38. R. Taft, I. Sharif, A. Matei, N. VanBenschoten, J. Lewis, et al. CockroachDB: The Resilient Geo-Distributed SQL Database. In *SIGMOD*, pages 1493–1509. ACM, 2020.
