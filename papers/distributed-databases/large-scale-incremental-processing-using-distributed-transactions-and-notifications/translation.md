---
paper_id: large-scale-incremental-processing-using-distributed-transactions-and-notifications
title: Large-scale Incremental Processing Using Distributed Transactions and Notifications
language: zh-CN
source: source.pdf
---

# Large-scale Incremental Processing Using Distributed Transactions and Notifications（中文译文）

## 译者说明

本文依据同目录的 `source.pdf` 翻译。章节、图表、公式、算法、代码与参考文献按原文结构保留。

- **作者**：Daniel Peng, Frank Dabek
- **邮箱**：`dpeng@google.com`, `fdabek@google.com`
- **机构**：Google, Inc.

## 摘要

随着文档不断被抓取，更新网页索引需要在新文档到达时持续转换一个庞大的既有文档存储库。这项任务代表了一类通过细粒度、独立变更来转换大型数据存储库的数据处理任务。这类任务恰好落在现有基础设施能力的空白地带。数据库无法满足这些任务的存储或吞吐量要求：Google 的索引系统在数千台机器上存储着数十 PB 的数据，每天处理数十亿次更新。MapReduce 及其他批处理系统无法单独处理小规模更新，因为它们依赖构造大批次来获得高效率。

我们构建了 Percolator——一个用于对大型数据集增量处理更新的系统，并将其部署用于构建 Google 网页搜索索引。通过用基于 Percolator 的增量处理索引系统取代基于批处理的索引系统，我们在每天处理相同数量文档的同时，将 Google 搜索结果中文档的平均年龄降低了 50%。

## 1 引言

考虑构建一个可用于回答搜索查询的网页索引的任务。索引系统首先抓取万维网上的每个页面，并在维护索引上一组不变量的同时对它们进行处理。例如，如果相同的内容通过多个 URL 被抓取，则只有具有最高 PageRank [28] 的 URL 会出现在索引中。每个链接也会被倒排（link inversion），从而将每条出链的锚文本附着到该链接所指向的页面上。链接倒排必须能够跨重复页面工作：指向某个页面副本的链接在必要时应转发到具有最高 PageRank 的副本。

这是一项批处理任务，可以表示为一系列 MapReduce [13] 操作：一个用于聚类重复文档，一个用于链接倒排，等等。在这种模式下维护不变量很容易，因为 MapReduce 限制了计算的并行性；所有文档都会先完成一个处理步骤，再开始下一个步骤。例如，当索引系统正在向当前具有最高 PageRank 的 URL 写入倒排链接时，我们无需担心它的 PageRank 会被并发修改；前一个 MapReduce 步骤已经确定了它的 PageRank。

现在，考虑在重新抓取万维网的一小部分页面后如何更新该索引。仅在新页面上运行这些 MapReduce 是不够的，因为举例来说，新页面与万维网其余部分之间存在链接。这些 MapReduce 必须在整个存储库——也就是同时涵盖新页面和旧页面——上重新运行。只要有足够的计算资源，MapReduce 的可扩展性使这种方法是可行的；事实上，在本文所述工作之前，Google 的网页搜索索引正是以这种方式生成的。然而，重新处理整个万维网会丢弃先前运行所完成的工作，并且使延迟与存储库的规模成正比，而非与更新的规模成正比。

索引系统本可以将存储库保存在 DBMS 中，并在更新单个文档的同时使用事务来维护不变量。然而，现有的 DBMS 无法承受如此庞大的数据量：Google 的索引系统在数千台机器上存储着数十 PB 的数据 [30]。像 Bigtable [9] 这样的分布式存储系统可以扩展到我们存储库的规模，但没有提供帮助程序员在并发更新面前维护数据不变量的工具。

用于维护网页搜索索引任务的理想数据处理系统应当针对**增量处理**（incremental processing）进行优化；也就是说，它应当允许我们维护一个非常庞大的文档存储库，并在每抓到一篇新文档时高效地对其进行更新。鉴于系统将会并发处理大量小更新，理想系统还应提供相应机制，以在并发更新的情况下维护不变量，并跟踪哪些更新已经得到处理。

本文其余部分描述了一个具体的增量处理系统：Percolator。Percolator 为用户提供对多 PB 级存储库的随机访问。随机访问使我们能够逐篇处理文档，避免了 MapReduce 所要求的对存储库的全局扫描。为了实现高吞吐量，许多机器上的大量线程需要并发转换存储库，因此 Percolator 提供符合 ACID 的事务，使程序员更容易对存储库的状态进行推理；我们目前实现了快照隔离（snapshot isolation）语义 [5]。

![Percolator 及其依赖组件架构图](assets/fig-1.png)

**图 1**：Percolator 及其依赖组件。

除了对并发进行推理之外，增量系统的程序员还需要跟踪增量计算的状态。为协助程序员完成这项任务，Percolator 提供了观察者（observer）：即每当用户指定的列发生变化时由系统调用的代码片段。Percolator 应用程序由一系列观察者组织而成；每个观察者完成一项任务，并通过向表中写入数据为“下游”观察者创建更多工作。一个外部进程通过向表写入初始数据来触发链条中的第一个观察者。

Percolator 专为增量处理而构建，并不打算在大多数数据处理任务中取代现有方案。那些结果无法拆解为小更新的计算（例如对文件排序）更适合交由 MapReduce 处理。此外，计算任务应当具有强一致性需求；否则使用 Bigtable 就足够了。最后，计算任务应当在某个维度上非常庞大（总数据规模、转换所需的 CPU 等）；不适合 MapReduce 或 Bigtable 的较小规模计算可以由传统 DBMS 处理。

在 Google 内部，Percolator 的主要应用是预处理网页，以便将其纳入线上网页搜索索引。通过将索引系统转换为增量系统，我们能够在文档被抓取时逐篇加以处理。这使文档的平均处理延迟降低为原来的 1/100，并且搜索结果中出现的文档的平均年龄下降了近 50%（搜索结果的年龄还包含索引之外的其他延迟，例如文档发生变化到被抓取之间的时间）。该系统也被用于将网页渲染成图像；Percolator 会跟踪网页与其所依赖资源之间的关系，从而在任何被依赖资源发生变化时能够重新处理相关页面。

## 2 设计

Percolator 提供了两个主要抽象，用于在大规模下执行增量处理：构建在随机访问存储库之上的 ACID 事务，以及用于组织增量计算的观察者（observer）。

一个 Percolator 系统由运行在集群中每台机器上的三个二进制程序组成：一个 Percolator 工作进程（worker）、一个 Bigtable [9] tablet 服务器，以及一个 GFS [20] chunkserver。所有观察者都链接到 Percolator 工作进程中；该工作进程扫描 Bigtable 以查找发生变化的列（“通知”），并在工作进程内以函数调用的方式触发相应的观察者。观察者通过向 Bigtable tablet 服务器发送读/写 RPC 来执行事务，而 tablet 服务器继而向 GFS chunkserver 发送读/写 RPC。系统还依赖两个小型服务：时间戳授时服务（timestamp oracle）和轻量级锁服务（lightweight lock service）。时间戳授时服务提供严格递增的时间戳，这是快照隔离协议正确运行所必需的性质。工作进程则使用轻量级锁服务，使查找脏通知（dirty notification）的过程更加高效。

从程序员的视角看，一个 Percolator 存储库由少量表组成。每张表是由行和列索引的“单元格”（cell）的集合。每个单元格保存一个值，即一个未经解释的字节数组。（在内部，为了支持快照隔离，我们将每个单元格表示为按时间戳索引的一系列值。）

Percolator 的设计受到两个因素的共同影响：必须在超大规模下运行，同时并不要求极低延迟。宽松的延迟要求使我们能够采取某些折中，例如采用惰性方式来清理因机器故障而遗留的事务锁。这种易于实现的惰性方法可能会使事务提交延迟数十秒。在运行 OLTP 任务的 DBMS 中，这种延迟是不可接受的，但在构建网页索引的增量处理系统中则是可以容忍的。Percolator 没有集中的事务管理中心；特别是，它缺少全局死锁检测器。这会增加冲突事务的延迟，但使系统能够扩展到数千台机器。

### 2.1 Bigtable 概述

Percolator 构建在 Bigtable 分布式存储系统之上。Bigtable 向用户呈现一个多维有序映射：键是 `(row, column, timestamp)` 三元组。Bigtable 在每一行上提供查找和更新操作，并且 Bigtable 行事务支持对单行执行原子的读-改-写（read-modify-write）操作。Bigtable 能够处理 PB 级数据，并在大量（不可靠的）机器上可靠运行。

一个运行中的 Bigtable 由一组 tablet 服务器组成，每台服务器负责提供若干个 tablet（键空间中的连续区域）的服务。一个主控节点（master）协调各 tablet 服务器的运行，例如指示它们加载或卸载 tablet。一个 tablet 以 Google SSTable 格式的一组只读文件存储。SSTable 存储在 GFS 中；Bigtable 依靠 GFS 在磁盘损坏时保全数据。Bigtable 允许用户通过将一组列归入同一个局部性组（locality group）来控制表的性能特征。每个局部性组中的列存储在各自独立的一组 SSTable 中，这使得扫描这些列的开销更低，因为无需扫描其他列中的数据。

构建在 Bigtable 之上的决策决定了 Percolator 的整体形态。Percolator 保留了 Bigtable 接口的核心脉络：数据按 Bigtable 的行和列组织，而 Percolator 的元数据则以特殊列的形式存放于旁侧（见图 5）。Percolator 的 API 与 Bigtable 的 API 非常相似：Percolator 库主要由包裹在 Percolator 特定计算逻辑中的 Bigtable 操作构成。因此，实现 Percolator 的挑战在于提供 Bigtable 所不具备的特性：多行事务与观察者框架。

### 2.2 事务

Percolator 提供具有 ACID 快照隔离语义的跨行、跨表事务。Percolator 用户使用命令式语言（目前为 C++）编写事务代码，并将对 Percolator API 的调用混写在其代码中。图 2 展示了一个简化示例，用于按文档内容的哈希值对文档进行聚类。在此示例中，如果 `Commit()` 返回 `false`，说明事务发生了冲突（在本例中，是因为同时处理了两个具有相同内容哈希的 URL），应当在退避（backoff）之后重试。对 `Get()` 和 `Commit()` 的调用都是阻塞的；并行性是通过在线程池中同时运行大量事务来实现的。

```cpp
bool UpdateDocument(Document doc) {
  Transaction t(&cluster);
  t.Set(doc.url(), "contents", "document", doc.contents());
  int hash = Hash(doc.contents());

  // dups table maps hash → canonical URL
  string canonical;
  if (!t.Get(hash, "canonical-url", "dups", &canonical)) {
    // No canonical yet; write myself in
    t.Set(hash, "canonical-url", "dups", doc.url());
  } // else this document already exists, ignore new copy
  return t.Commit();
}
```

**图 2**：使用 Percolator API 执行基本校验和聚类并消除相同内容文档的示例。

尽管在没有强事务的情况下也可以增量处理数据，但事务使得用户更容易对系统状态进行推理，并避免向长期存续的存储库中引入错误。例如，在事务性的网页索引系统中，程序员可以作出如下假设：文档内容的哈希值始终与索引重复文档的表保持一致。如果没有事务，一次时机不佳的崩溃就可能导致永久性错误：文档表中存在一条在重复表中找不到对应 URL 的记录。事务也使得构建始终最新且一致的索引表变得容易。注意，这两个例子都需要跨行事务，而非 Bigtable 已经提供的单行事务。

Percolator 利用 Bigtable 的时间戳维度来存储每个数据项的多个版本。多版本是提供快照隔离 [5] 所必需的；快照隔离向每个事务呈现一种从某个时间戳的稳定快照进行读取的表象。写入则出现在另一个更晚的时间戳上。快照隔离能够防范写-写冲突：如果并发运行的事务 A 和事务 B 写入同一个单元格，则至多只有一个能够提交。快照隔离并不提供可串行化（serializability）；具体而言，在快照隔离下运行的事务容易出现写偏斜（write skew）[5]。与可串行化协议相比，快照隔离的主要优势在于更高效的读取。由于任意时间戳都代表一个一致的快照，读取一个单元格只需在给定时间戳上执行一次 Bigtable 查找；无需获取锁。图 3 说明了快照隔离下事务之间的关系。

![快照隔离下事务起始时间戳与提交时间戳关系示意图](assets/fig-3.png)

**图 3**：快照隔离下的事务在起始时间戳（此处用空心方框表示）执行读取，并在提交时间戳（实心圆点）执行写入。在此示例中，事务 2 看不到事务 1 的写入，因为事务 2 的起始时间戳早于事务 1 的提交时间戳。而事务 3 将能同时看到事务 1 和事务 2 的写入。事务 1 和事务 2 并发运行：如果它们都写入同一个单元格，则至少有一个会中止。

由于 Percolator 是作为访问 Bigtable 的客户端库构建的，而不是自行控制对存储的访问，它在实现分布式事务时面临着与传统并行数据库管理系统（PDBMS）不同的挑战。其他并行数据库将锁机制集成到管理磁盘访问的系统组件中：既然每个节点原本就负责中介对磁盘数据的访问，它就可以在收到请求时授予锁，并拒绝违反加锁要求的访问。

相比之下，Percolator 中的任意节点都可以（并且确实会）直接发出请求修改 Bigtable 中的状态：不存在一个便利的位置来拦截流量并分配锁。因此，Percolator 必须显式地维护锁。锁必须在机器故障后依然持久存在；如果锁可能在提交的两个阶段之间消失，系统就可能错误地提交两个本应冲突的事务。锁服务必须提供高吞吐量，因为数千台机器会同时请求锁。锁服务还应具有低延迟，因为每次 `Get()` 操作除了读取数据外还需要读取锁，我们希望尽可能降低这一延迟。鉴于这些需求，锁服务器需要具备复制能力（以在故障中存活）、分布式且负载均衡（以承载负载），并将数据写入持久化存储。Bigtable 本身就满足我们的全部需求，因此 Percolator 将其锁存储在保存数据的同一个 Bigtable 的特殊内存列（in-memory column）中，并在访问某一行数据时，在一次 Bigtable 行事务中读取或修改这些锁。

下面我们更详细地考察事务协议。图 6 给出了 Percolator 事务的伪代码，图 4 展示了事务执行过程中 Percolator 数据与元数据的布局。系统使用的各类元数据列在图 5 中进行了说明。事务的构造函数向时间戳授时服务请求一个起始时间戳（第 6 行），该时间戳决定了 `Get()` 所看到的一致快照。对 `Set()` 的调用会被缓冲起来（第 7 行），直到提交时才写入。提交缓冲写入的基本方法是两阶段提交（two-phase commit），由客户端协调执行。不同机器上的事务通过 Bigtable tablet 服务器上的行事务进行交互。

| `key` | `bal:data` | `bal:lock` | `bal:write` |
| --- | --- | --- | --- |
| Bob | 6:<br>5: \$10 | 6:<br>5: | 6: data @ 5<br>5: |
| Joe | 6:<br>5: \$2 | 6:<br>5: | 6: data @ 5<br>5: |

1\. 初始状态：Joe 的账户中有 2 美元，Bob 的账户中有 10 美元。

| `key` | `bal:data` | `bal:lock` | `bal:write` |
| --- | --- | --- | --- |
| Bob | **7:\$3**<br>6:<br>5: \$10 | **7: I am primary**<br>6:<br>5: | 7:<br>6: data @ 5<br>5: |
| Joe | 6:<br>5: \$2 | 6:<br>5: | 6: data @ 5<br>5: |

2\. 转账事务首先通过写入锁列来锁定 Bob 的账户余额。该锁作为本事务的主锁（primary）。事务同时在其起始时间戳 7 上写入数据。

| `key` | `bal:data` | `bal:lock` | `bal:write` |
| --- | --- | --- | --- |
| Bob | 7: \$3<br>6:<br>5: \$10 | 7: I am primary<br>6:<br>5: | 7:<br>6: data @ 5<br>5: |
| Joe | **7: \$9**<br>6:<br>5: \$2 | **7: primary @ Bob.bal**<br>6:<br>5: | 7:<br>6: data @ 5<br>5: |

3\. 事务随后锁定 Joe 的账户并写入 Joe 的新余额（同样在起始时间戳上）。该锁是本事务的从锁（secondary），包含指向主锁（存储在行“Bob”、列“bal”中）的引用；如果该锁因崩溃而滞留，希望清理该锁的事务需要知道主锁的位置以同步清理操作。

| `key` | `bal:data` | `bal:lock` | `bal:write` |
| --- | --- | --- | --- |
| Bob | 8:<br>7: \$3<br>6:<br>5: \$10 | 8:<br>**7:**<br>6:<br>5: | **8: data @ 7**<br>7:<br>6: data @ 5<br>5: |
| Joe | 7: \$9<br>6:<br>5: \$2 | 7: primary @ Bob.bal<br>6:<br>5: | 7:<br>6:data @ 5<br>5: |

4\. 事务现已到达提交点（commit point）：它擦除主锁，并在一个新的时间戳（称为提交时间戳）8 上用一条写记录将其替换。该写记录包含一个指向数据所存储时间戳的指针。此后读取行“Bob”中列“bal”的读者将看到值 \$3。

| `key` | `bal:data` | `bal:lock` | `bal:write` |
| --- | --- | --- | --- |
| Bob | 8:<br>7: \$3<br>6:<br>5: \$10 | 8:<br>7:<br>6:<br>5: | 8: data @ 7<br>7:<br>6: data @ 5<br>5: |
| Joe | 8:<br>7: \$9<br>6:<br>5: \$2 | 8:<br>**7:**<br>6:<br>5: | **8: data @ 7**<br>7:<br>6: data @ 5<br>5: |

5\. 事务通过在从单元格添加写记录并删除锁来完成提交。在本例中，只有一个从单元格：Joe。

**图 4**：本图展示了一个修改两行的 Percolator 事务所执行的 Bigtable 写入。该事务从 Bob 向 Joe 转账 7 美元。每个 Percolator 列被存储为 3 个 Bigtable 列：数据、写元数据和锁元数据。Bigtable 的时间戳维度展示在每个单元格内部；`12: "data"` 表示在 Bigtable 时间戳 12 处写入了 `"data"`。新写入的数据以粗体显示。

| 列名（Column） | 用途（Use） |
| --- | --- |
| **c:lock** | 存在未提交事务正在写入该单元格；包含主锁的位置 |
| **c:write** | 存在已提交数据；存储该数据的 Bigtable 时间戳 |
| **c:data** | 存储数据本身 |
| **c:notify** | 提示：观察者可能需要运行 |
| **c:ack_O** | 观察者“O”已经运行；存储上次成功运行的起始时间戳 |

**图 5**：名为“c”的 Percolator 列在 Bigtable 表示中的各个列。

在提交的第一阶段（“预写”，prewrite），我们尝试锁定所有待写入的单元格。（为了处理客户端故障，我们任意指定其中一个锁作为主锁；下面将讨论这一机制。）事务读取元数据以检查每个待写入单元格中的冲突。存在两种冲突元数据：如果事务看到在其起始时间戳之后有另一条写记录，则中止（第 32 行）；这就是快照隔离所防范的写-写冲突。如果事务在任意时间戳上看到另一个锁，同样中止（第 34 行）。另一种可能是对方事务已经在一个低于我们起始时间戳的时刻提交，只是释放锁的速度较慢，但我们认为这种情况不太可能发生，因此选择中止。如果没有冲突，我们就在起始时间戳处向每个单元格写入锁和数据（第 36–38 行）。

```cpp
 1 class Transaction {
 2   struct Write { Row row; Column col; string value; };
 3   vector<Write> writes_;
 4   int start_ts_;
 5
 6   Transaction() : start_ts_(oracle.GetTimestamp()) {}
 7   void Set(Write w) { writes_.push_back(w); }
 8   bool Get(Row row, Column c, string* value) {
 9     while (true) {
10       bigtable::Txn T = bigtable::StartRowTransaction(row);
11       // Check for locks that signal concurrent writes.
12       if (T.Read(row, c+"lock", [0, start_ts_])) {
13         // There is a pending lock; try to clean it and wait
14         BackoffAndMaybeCleanupLock(row, c);
15         continue;
16       }
17
18       // Find the latest write below our start_timestamp.
19       latest_write = T.Read(row, c+"write", [0, start_ts_]);
20       if (!latest_write.found()) return false; // no data
21       int data_ts = latest_write.start_timestamp();
22       *value = T.Read(row, c+"data", [data_ts, data_ts]);
23       return true;
24     }
25   }
26 // Prewrite tries to lock cell w, returning false in case of conflict.
27   bool Prewrite(Write w, Write primary) {
28     Column c = w.col;
29     bigtable::Txn T = bigtable::StartRowTransaction(w.row);
30
31     // Abort on writes after our start timestamp ...
32     if (T.Read(w.row, c+"write", [start_ts_, ∞])) return false;
33     // ... or locks at any timestamp.
34     if (T.Read(w.row, c+"lock", [0, ∞])) return false;
35
36     T.Write(w.row, c+"data", start_ts_, w.value);
37     T.Write(w.row, c+"lock", start_ts_,
38             {primary.row, primary.col});    // The primary's location.
39     return T.Commit();
40   }
41   bool Commit() {
42     Write primary = writes_[0];
43     vector<Write> secondaries(writes_.begin()+1, writes_.end());
44     if (!Prewrite(primary, primary)) return false;
45     for (Write w : secondaries)
46       if (!Prewrite(w, primary)) return false;
47
48     int commit_ts = oracle_.GetTimestamp();
49
50     // Commit primary first.
51     Write p = primary;
52     bigtable::Txn T = bigtable::StartRowTransaction(p.row);
53     if (!T.Read(p.row, p.col+"lock", [start_ts_, start_ts_]))
54       return false;    // aborted while working
55     T.Write(p.row, p.col+"write", commit_ts,
56             start_ts_); // Pointer to data written at start_ts_.
57     T.Erase(p.row, p.col+"lock", commit_ts);
58     if (!T.Commit()) return false;    // commit point
59
60     // Second phase: write out write records for secondary cells.
61     for (Write w : secondaries) {
62       bigtable::Write(w.row, w.col+"write", commit_ts, start_ts_);
63       bigtable::Erase(w.row, w.col+"lock", commit_ts);
64     }
65     return true;
66   }
67 } // class Transaction
```

**图 6**：Percolator 事务协议伪代码。

如果没有任何单元格发生冲突，事务就可以提交并进入第二阶段。在第二阶段开始时，客户端从时间戳授时服务获取提交时间戳（第 48 行）。然后，客户端在每个单元格上（从主单元格开始）释放其锁，并通过将锁替换为一条写记录使其写入对读者可见。写记录向读者表明该单元格中存在已提交的数据；它包含一个指向起始时间戳的指针，读者可以在该起始时间戳处找到实际数据。一旦主单元格的写入变得可见（第 58 行），事务就必须提交，因为它已经使一条写入对读者可见。

`Get()` 操作首先检查时间戳范围 `[0, start_timestamp]` 内是否存在锁，这是该事务快照中可见的时间戳范围（第 12 行）。如果存在锁，说明另一个事务正在并发写入该单元格，因此读事务必须等待直到该锁被释放。如果没有发现冲突锁，`Get()` 便读取该时间戳范围内的最新写记录（第 19 行），并返回与该写记录对应的数据项（第 22 行）。

客户端可能发生故障，这使得事务处理变得复杂（tablet 服务器故障不会影响系统，因为 Bigtable 保证已写入的锁在 tablet 服务器故障后依然持久存在）。如果客户端在提交事务的过程中发生故障，就会遗留下锁。Percolator 必须清理这些锁，否则它们会导致后续事务无限期挂起。Percolator 采用惰性方法进行清理：当事务 A 遇到由事务 B 遗留的冲突锁时，A 可以判定 B 已经失效并擦除其锁。

A 很难对“B 已经失效”这一判断拥有绝对把握；因此我们必须避免 A 清理 B 的事务与实际上并未失效的 B 提交同一事务之间发生竞态条件。Percolator 通过在每个事务中指定一个单元格作为所有提交或清理操作的同步点来解决这一问题。该单元格上的锁称为主锁（primary lock）。A 和 B 对哪个锁是主锁达成一致（主锁的位置写入在所有其他单元格的锁中）。无论是执行清理还是提交操作，都需要修改主锁；由于这一修改是在 Bigtable 行事务中执行的，清理和提交操作中只有一个会成功。具体而言：在 B 提交之前，它必须检查自己仍然持有主锁，并将其替换为一条写记录。在 A 擦除 B 的锁之前，A 必须检查主锁以确认 B 尚未提交；如果主锁仍然存在，那么 A 就可以安全地擦除该锁。

当客户端在提交的第二阶段崩溃时，事务已经越过提交点（它至少写入了一条写记录），但仍有未清理的锁。我们必须对这类事务执行前滚（roll-forward）。遇到锁的事务可以通过检查主锁来区分这两种情况：如果主锁已经被一条写记录替代，那么写入该锁的事务一定已经提交，该锁必须被前滚；否则它应当被回滚（因为我们总是先提交主锁，所以如果主锁尚未提交，就可以确信回滚是安全的）。为了执行前滚，执行清理的事务会像原事务原本应做的那样，将滞留的锁替换为一条写记录。

由于清理操作是在主锁上同步的，即使清理存活客户端所持有的锁也是安全的；不过，这会带来性能惩罚，因为回滚会迫使该事务中止。因此，除非事务怀疑某个锁属于已经死亡或卡住的工作进程，否则不会清理该锁。Percolator 使用简单的机制来判断另一个事务的存活性。运行中的工作进程会在 Chubby 锁服务 [8] 中写入一个令牌，表明自己属于该系统；其他工作进程可以将该令牌的存在视为该工作进程存活的标志（进程退出时该令牌会自动删除）。为了处理虽然存活但已停止工作的工作进程，我们还会将挂钟时间（wall time）写入锁中；包含过旧挂钟时间的锁即使对应工作进程的存活令牌仍然有效，也会被清理。为了应对耗时较长的提交操作，工作进程在提交期间会定期更新这一挂钟时间。

### 2.3 时间戳

时间戳授时服务（timestamp oracle）是一个按严格递增顺序发放时间戳的服务器。由于每个事务都需要联系时间戳授时服务两次，该服务必须具备良好的可扩展性。授时服务会通过将已分配的最高时间戳写入稳定存储来定期分配一段时间戳范围；在获得一段已分配的时间戳范围后，授时服务可以完全从内存中满足后续请求。如果授时服务重启，时间戳会向前跳跃到已分配的最大时间戳（但绝不会倒退）。为了节省 RPC 开销（以增加事务延迟为代价），每个 Percolator 工作进程通过只维护一个发往授时服务的在途（pending）RPC，将跨事务的时间戳请求批量合并。随着授时服务负载升高，批量大小会自然增大以作补偿。批处理提高了授时服务的可扩展性，且不影响时间戳保证。我们的授时服务仅靠单台机器就能提供每秒约 200 万个时间戳。

事务协议利用严格递增的时间戳来保证 `Get()` 返回在该事务起始时间戳之前的所有已提交写入。为了说明它如何提供这一保证，考虑一个在时间戳 $T_R$ 处读取的事务 R，以及一个在时间戳 $T_W \lt T_R$ 处提交的事务 W；我们将证明 R 能看到 W 的写入。由于 $T_W \lt T_R$，我们知道时间戳授时服务在发放 $T_R$ 之前或与 $T_R$ 在同一批次中发放了 $T_W$；因此，W 在 R 收到 $T_R$ 之前就已请求了 $T_W$。我们知道 R 在收到其起始时间戳 $T_R$ 之前无法执行读取，而 W 在请求其提交时间戳 $T_W$ 之前已经写下了所有锁。因此，上述性质保证了 W 至少在 R 执行任何读取之前已经写下了它的全部锁；R 的 `Get()` 要么会看到已完全提交的写记录，要么会看到该锁，在这种情况下 W 会阻塞直到锁被释放（译注：原文此处写作“in which case W will block until the lock is released”，结合上下文及第 2.2 节 `Get()` 协议，实际阻塞等待锁释放的应为读事务 R）。无论哪种情况，W 的写入都对 R 的 `Get()` 可见。

### 2.4 通知

事务使用户能够在维护不变量的同时修改表，但用户还需要一种触发并运行这些事务的方式。在 Percolator 中，用户编写由表的变更触发的代码（“观察者”，observer），而我们将所有观察者链接到一个与每台 tablet 服务器并肩运行的二进制程序中。每个观察者向 Percolator 注册一个函数和一组列，当数据写入任意行中的这些列之一后，Percolator 便会调用该函数。

Percolator 应用程序由一系列观察者组织而成；每个观察者完成一项任务，并通过向表中写入数据为“下游”观察者创建更多工作。在我们的索引系统中，一个 MapReduce 通过运行加载器（loader）事务将抓取到的文档加载到 Percolator 中，这些事务会触发文档处理器事务来索引文档（解析、提取链接等）。文档处理器事务继而触发进一步的事务，例如聚类。聚类事务随后又触发事务，将发生变化的文档簇导出到线上服务系统。

通知（notification）类似于主动数据库（active database）[29] 中的数据库触发器或事件，但与数据库触发器不同，通知不能用于维护数据库不变量。具体而言，被触发的观察者与触发它的写入运行在各自独立的事务中，因此触发写入与被触发观察者的写入并不是原子的。通知的设计目的在于帮助组织增量计算，而非帮助维护数据完整性。

语义和意图上的这种差异使得观察者的行为比相互重叠的触发器的复杂语义更容易理解。Percolator 应用程序只包含极少数观察者——Google 索引系统大约有 10 个观察者。每个观察者都是在工作进程二进制文件的 `main()` 函数中显式构造的，因此哪些观察者处于活跃状态一目了然。虽然允许多个观察者观察同一列，但我们避免使用这一特性，以便清楚地知道写入某一特定列时会运行哪个观察者。用户确实需要警惕通知的无限循环，但 Percolator 不做任何措施来防止这种情况；用户通常会构建一系列串联的观察者以避免无限循环。

我们确实提供了一项保证：对于被观察列的每一次变更，至多只有一个观察者的事务会提交。然而反过来并不成立：对被观察列的多次写入可能只会触发相应观察者被调用一次。我们将这一特性称为消息合并（message collapsing），因为它通过分摊响应大量通知的开销来帮助避免不必要的计算。例如，对于 `http://google.com`，只需定期重新处理即可，而不必每发现一条指向它的新链接就重新处理一次。

为了为通知提供这种语义，每个被观察的列都会为每个观察者配有一个伴随的“确认”（acknowledgment）列，其中保存该观察者最近一次运行的起始时间戳。当被观察列被写入时，Percolator 会启动一个事务来处理该通知。该事务读取被观察列及其对应的确认列。如果被观察列的写入时间晚于其上次确认时间，那么我们就运行观察者，并将确认列设置为当前事务的起始时间戳。否则，说明观察者已经运行过，我们不再重复运行。注意，如果 Percolator 意外地为同一条通知并发启动了两个事务，它们都会看到脏通知并运行观察者，但由于它们会在确认列上发生冲突，其中一个将会中止。我们承诺，对于每条通知，至多只有一个观察者会**提交**。

为了实现通知，Percolator 需要高效地找到存在待运行观察者的脏单元格。这项查找因通知的稀疏性而变得复杂：我们的表中有数万亿个单元格，但如果系统能跟上施加的负载，则只会存在数百万条通知。此外，观察者代码运行在分布在多台机器上的大量客户端进程中，这意味着对脏单元格的查找必须是分布式的。

为了标识脏单元格，Percolator 维护一个特殊的“notify” Bigtable 列，其中为每个脏单元格保存一条记录。当事务写入一个被观察的单元格时，它也会设置对应的 notify 单元格。工作进程在 notify 列上执行分布式扫描以查找脏单元格。在观察者被触发且事务提交之后，我们移除该 notify 单元格。由于 notify 列只是一个 Bigtable 列，而非 Percolator 列，它不具备事务属性，仅作为向扫描器发出的提示，指示其检查确认列以确定是否应当运行观察者。

为了使这种扫描高效，Percolator 将 notify 列存储在单独的 Bigtable 局部性组中，这样扫描该列只需读取数百万个脏单元格，而不必读取全部数万亿个数据单元格。每个 Percolator 工作进程会专门分配若干线程用于扫描。对于每个线程，工作进程先随机挑选一个 Bigtable tablet，再在该 tablet 中随机挑选一个键，最后从该位置开始扫描表，从而选择表中的一部分进行扫描。由于每个工作进程都在扫描表中的随机区域，我们担心两个工作进程会并发地在同一行上运行观察者。虽然由于通知的事务特性，这种行为不会导致正确性问题，但效率很低。为了避免这种情况，每个工作进程在扫描该行之前都会从轻量级锁服务获取一把锁。由于该锁服务器是建议性的（advisory），不需要持久化状态，因此具有极高的可扩展性。

随机扫描方法还需要一项额外调整：在最初部署时，我们注意到扫描线程往往会聚集在表的少数几个区域中，从而实质上降低了扫描的并行度。这种现象在公共交通系统中十分常见，被称为“车队效应”（platooning）或“公交扎堆”（bus clumping），发生在某辆公交车减速时（例如因交通拥堵或上下客缓慢）。由于每个站点的乘客数量随时间增长，上下客延迟会越来越严重，从而进一步拖慢该公交车。与此同时，跟在慢车后面的公交车因在每个站点需要搭载的乘客更少而加速。结果是一簇公交车同时到达站点 [19]。我们的扫描线程表现出类似的行为：正在运行观察者的线程速度变慢，而“后面”的线程迅速跳过已经变干净的行，与领头线程扎堆在一起，并且由于扎堆的线程使 tablet 服务器过载而无法超过领头线程。为解决这一问题，我们以公共交通系统无法做到的方式修改了系统：当一个扫描线程发现自己正在扫描与另一个线程相同的行时，它会选择表中的一个新的随机位置继续扫描。顺着交通类比说下去，我们城市里的公交车（扫描线程）只要离前面的公交车太近，就会将自己瞬移到一个随机站点（表中的随机位置），从而避免扎堆。

最后，使用通知的实践经验促使我们引入了一种更轻量但语义更弱的通知机制。我们发现，当同一页面的许多副本被并发处理时，每个事务在尝试触发同一重复文档簇的重新处理时都会发生冲突。这促使我们设计出一种不会引发事务冲突就能通知单元格的方法。我们通过**仅**写入 Bigtable 的“notify”列来实现这种弱通知。为了保持 Percolator 其余部分的事务语义，我们将这些弱通知限制在一种特殊类型的列上，该列只能被通知而不能被写入。较弱的语义还意味着，单次弱通知可能会导致多个观察者运行并提交（尽管系统会尽量减少这种情况的发生）。这已成为管理冲突的一项重要特性：如果某个观察者频繁在热点上发生冲突，将其拆分为两个由热点上的非事务性通知相连的观察者往往大有帮助。

### 2.5 讨论

与基于 MapReduce 的系统相比，Percolator 的低效之处之一在于每个工作单元发送的 RPC 数量。MapReduce 只需对 GFS 执行一次大读取即可获取数十或数百个网页的全部数据，而 Percolator 处理单个文档就需要执行大约 50 次独立的 Bigtable 操作。

额外 RPC 的一个来源出现在提交阶段。在写入锁时，我们必须执行一次读-改-写操作，这需要两次 Bigtable RPC：一次用于读取以检查冲突的锁或写入，另一次用于写入新锁。为了降低这一开销，我们修改了 Bigtable API，增加了条件变更（conditional mutations），从而在单次 RPC 中实现读-改-写步骤。发往同一台 tablet 服务器的许多条件变更还可以批量合并到单次 RPC 中，以进一步减少发送的 RPC 总数。我们通过将加锁操作延迟数秒来收集并构造批次。由于锁是并行获取的，这仅会为每个事务增加几秒钟的延迟；我们通过更高的并行度来弥补增加的延迟。批处理也会扩大冲突可能发生的时间窗口，但在我们低竞争的环境中，这并未成为问题。

我们在从表读取数据时也采用同样的批处理机制：每次读操作都会被延迟，以便有机会与发往同一台 tablet 服务器的其他读操作组成一个批次。这会延迟每一次读取，从而可能大幅增加事务延迟。然而，最后一项优化缓解了这一影响：预取（prefetching）。预取利用了这样一个事实：在同一行中读取两个或更多值的开销与读取一个值的开销基本相同。在这两种情况下，Bigtable 都必须从文件系统读取整个 SSTable 块并解压缩。Percolator 在每次读取某一列时，都会尝试预测该事务稍后还会读取同一行中的哪些其他列。该预测基于过往行为作出。预取再结合已读数据项的缓存，将系统原本需要执行的 Bigtable 读取次数减少为原来的 1/10。

在实现 Percolator 的早期，我们决定让所有 API 调用均为阻塞式，并依靠每台机器运行数千个线程来提供足够的并行度，以维持良好的 CPU 利用率。我们选择这种“每请求一线程”（thread-per-request）模型，主要是为了与事件驱动模型相比让应用代码更易于编写。如果强迫用户在每次（为数众多的）从表获取数据项时都将自己的状态打包保存，应用开发将会困难得多。总体而言，我们在每请求一线程模型上的体验是积极的：应用代码简洁，我们在多核机器上获得了良好的利用率，而且有意义且完整的堆栈跟踪简化了崩溃调试。我们在应用代码中遇到的竞态条件比担心的要少。该方法的最大缺点是高线程数引发的 Linux 内核和 Google 基础设施中的可扩展性问题。我们内部的内核开发团队得以部署补丁以解决这些内核问题。

## 3 评估

Percolator 位于 MapReduce 与 DBMS 之间的性能空间之中。例如，因为 Percolator 是一个分布式系统，它在处理固定数量的数据时消耗的资源远多于传统 DBMS；这是其可扩展性的代价。与 MapReduce 相比，Percolator 能以低得多的延迟处理数据，但同样要付出支持随机查找所需的额外资源代价。这些都是难以量化的工程权衡：为了能够仅靠购买更多机器就无限扩展容量，付出多大的效率损失才算过高？或者说，如何权衡分层系统所带来的开发时间缩减与其相应的效率下降？

在本节中，我们尝试回答其中一部分问题：首先通过我们将基于 MapReduce 的索引流水线转换为使用 Percolator 的实践经验，将 Percolator 与批处理系统进行比较。我们还将使用微基准测试以及基于著名 TPC-E 基准 [1] 的合成工作负载来评估 Percolator；该测试将使我们有机会评估 Percolator 相对于 Bigtable 和 DBMS 的可扩展性与效率。

本节中的所有实验均在 Google 数据中心中的一部分服务器上运行。这些服务器在 x86 处理器上运行 Linux 操作系统；每台机器连接有若干块商用 SATA 硬盘。

### 3.1 从 MapReduce 迁移

我们构建 Percolator 是为了生成 Google 庞大的“基础”（base）索引，这项任务此前由 MapReduce 执行。在先前的系统中，我们每天抓取数十亿篇文档，并将它们连同既有文档存储库一起送入一系列 100 个 MapReduce 中。其结果是一个用于回答用户查询的索引。虽然并非全部 100 个 MapReduce 都位于每篇文档的关键路径上，但将系统组织为一系列 MapReduce 意味着每篇文档在作为搜索结果返回之前都需要耗费 2–3 天进行索引。

基于 Percolator 的索引系统（被称为 Caffeine [25]）抓取相同数量的文档，但我们在每篇文档被抓取时就将其送入 Percolator。Caffeine 最直接的优势——也是其主要设计目标——是降低延迟：中位文档流经 Caffeine 的速度比先前系统快 100 倍以上。随着系统变得更加复杂，这种延迟优势还会进一步扩大：向基于 Percolator 的系统中增加一个新的聚类阶段只需对每篇文档多做一次查找，而不是对整个存储库多做一次扫描。新增的聚类阶段还可以在同一个事务中实现，而无需再建一个 MapReduce；这种简化也是 Caffeine 中观察者的数量（10 个）远少于先前系统中 MapReduce 数量（100 个）的原因之一。这种组织方式还使得仅对存储库的一个子集执行额外处理成为可能，而无需重新扫描整个存储库。

在增量系统中增加额外的聚类阶段并非没有代价：需要更多资源来确保系统跟得上输入速率，但这仍然优于批处理系统——在批处理系统中，增加一趟全库扫描时，再多的资源也无法消除掉队任务（straggler）引入的延迟。Caffeine 基本不受掉队任务的影响——而掉队任务曾是我们基于批处理的索引系统中的一个严重问题——因为大部分处理工作不会被少数极慢的操作拖住。新系统大幅降低的延迟还使我们得以消除更新缓慢的大型索引与更新更快的较小索引之间的僵化区分。由于 Percolator 使我们不必在每次索引文档时都重新处理整个存储库，我们还可以把存储库做得更大：Caffeine 的文档集合目前是先前系统的 3 倍大，且仅受可用磁盘空间限制。

与它所取代的系统相比，Caffeine 处理相同抓取速率大约消耗两倍的资源。然而，Caffeine 很好地利用了这些额外资源。如果我们用两倍的资源来运行旧的索引系统，我们只能将索引规模最多扩大为原来的两倍，或者将延迟最多降低为原来的一半（而不能两者兼得）。另一方面，如果以一半的资源运行 Caffeine，它每天能处理的文档数量将不及旧系统（但它所产出的文档延迟会低得多）。

新系统也更易于运维。Caffeine 的活动部件要少得多：我们只需运行 tablet 服务器、Percolator 工作进程和 chunkserver。而在旧系统中，一百个不同的 MapReduce 各自都需要单独配置，并且可能独立发生故障。此外，与 Percolator 平稳得多的资源使用曲线相比，MapReduce 工作负载的“尖峰”特性使得很难充分利用数据中心的资源。

编写顺序直行代码（straight-line code）的简洁性，以及对存储库进行随机查找的能力，使得为 Percolator 开发新功能十分容易。在 MapReduce 下，随机查找既笨拙又昂贵。另一方面，Caffeine 开发者必须对并发进行推理，而这在 MapReduce 范式中并不存在。事务有助于处理这种并发，但无法完全消除由此增加的复杂性。

![Percolator 与 MapReduce 在不同抓取速率下的文档聚类中位延迟对比图](assets/fig-7.png)

**图 7**：Percolator（虚线）和 MapReduce（实线）的中位文档聚类延迟。对于 MapReduce，所有文档同时完成处理，误差棒表示聚类 MapReduce 三次运行的最小值、中位数和最大值。对于 Percolator，我们能够测量单篇文档的延迟，因此误差棒表示文档粒度的第 5 百分位和第 95 百分位延迟。

为了量化从 MapReduce 迁移到 Percolator 的收益，我们构建了一个合成基准测试，将新抓取的文档与一个包含十亿篇文档的存储库进行聚类去重，其方式与 Google 索引流水线的运作十分相似。文档按三个聚类键进行聚类。在真实系统中，聚类键会是文档的属性，例如重定向目标或内容哈希，但在本实验中我们从 7.5 亿（750M）个可能的键集合中均匀随机选取。我们合成存储库中的平均簇包含 3.3 篇文档，93% 的文档位于非单元素簇（non-singleton cluster）中。这种键分布能够充分演练聚类逻辑，但不会使其暴露在我们在实践中见到过的少数极大簇之下。这些极大簇只会影响延迟长尾，而不会影响我们在此展示的结果。在 Percolator 聚类实现中，每篇抓取到的文档都会立即写入存储库，由一个观察者进行聚类。该观察者为每个聚类键维护一张索引表，并将文档与每张索引表比对以判定其是否为重复文档（这是图 2 的扩展版本）。MapReduce 则通过重复运行由三个聚类 MapReduce 组成的序列（每个聚类键对应一个）来对持续到达的文档进行聚类。这组包含三个 MapReduce 的序列会处理整个存储库以及在前一组三个 MapReduce 运行期间累积的所有新抓取文档。

本实验模拟对以均匀速率抓取的文档进行聚类。在此指标下 MapReduce 与 Percolator 孰优孰劣，取决于文档被抓取的频率（抓取速率，crawl rate）以及存储库规模。我们通过固定存储库规模并改变新文档到达速率来探索这一空间，到达速率表示为每小时抓取的文档占存储库的百分比。在实际系统中，每小时只会抓取存储库中极小比例的文档：万维网上有超过 1 万亿个网页（理想情况下都会位于索引系统的存储库中），数量太过庞大，不可能在一天内抓取其中相当可观的比例。当新输入仅占存储库的一小部分（低抓取速率）时，我们预期 Percolator 的表现优于 MapReduce，因为 MapReduce 必须扫描整个（庞大的）存储库来聚类（小批量的）新文档，而 Percolator 所做的工作仅与小批量新到达的文档成正比（每篇文档最多在三张索引表中执行一次查找）。在非常高的抓取速率下，当新抓取的文档数量接近存储库规模时，MapReduce 的表现会优于 Percolator。出现这种交叉的原因在于，按每字节计算，从磁盘流式读取数据远比执行随机查找便宜。在交叉点上，Percolator 下聚类新文档所需查找的总开销等于通过 MapReduce 流式处理这些文档与整个存储库的开销。当抓取速率高于该交叉点时，使用 MapReduce 会更合适。

我们在 240 台机器上运行了该基准测试，并测量了文档从被抓取到完成聚类之间的中位延迟。图 7 绘制了两种实现的文档处理中位延迟随抓取速率变化的曲线。当抓取速率较低时，Percolator 聚类文档的速度如预期般快于 MapReduce；最左侧一对数据点即对应每小时抓取 1% 文档的情形。MapReduce 需要大约 20 分钟来聚类这些文档，因为仅通过三个 MapReduce 处理整个存储库就需要 20 分钟（少量新抓取文档对运行时间的影响可以忽略不计）。这导致文档从被抓取到完成聚类的平均延迟约为 30 分钟：一篇随机文档在被抓取后平均需等待 10 分钟，等前一组 MapReduce 序列完成，随后再花 20 分钟由三个 MapReduce 进行处理。相反，Percolator 找到一篇新加载的文档并完成处理平均仅需 2 秒，比 MapReduce 快约 1000 倍。这 2 秒包括查找脏通知以及运行执行聚类的事务的时间。注意，通过增大存储库规模，这一 1000 倍的延迟优势还可以被任意放大。

随着抓取速率提高，MapReduce 的处理时间相应增长。理想情况下，处理时间应与存储库和输入的总规模成正比，而输入规模随抓取速率增长。在实践中，像这样规模较小的 MapReduce 的运行时间受限于掉队任务，因此在低抓取速率下处理时间（进而聚类延迟）的增长与抓取速率仅呈弱相关。例如，6% 的抓取速率仅给 1 TB 的数据集增加了 150 GB；处理这 150 GB 的额外时间淹没在噪声之中。Percolator 的延迟随着抓取速率增加相对保持不变，直到在每小时 40% 的抓取速率处突然飙升至实质上的无穷大。在此点上，Percolator 耗尽了测试集群的资源，不再能够跟上抓取速率，开始堆积一个无界的未处理文档队列。40% 处的点状渐近线是对 Percolator 超过此崩溃点后性能的外推。MapReduce 也会受到同样的效应影响：最终被抓取的文档累积速度会超过 MapReduce 聚类它们的速度，后续运行的批次大小将会无界增长。不过，在这种特定配置下，MapReduce 能够承受超过 100% 的抓取速率（点线同样是对性能的外推）。

这些结果表明，在我们预期真实系统所处的运行区间（个位数百分比抓取速率）内，Percolator 能够以比 MapReduce 低数个数量级的延迟处理文档。

### 3.2 微基准测试

| | Bigtable | Percolator | 相对比值（Relative） |
| --- | ---: | ---: | ---: |
| Read/s | 15513 | 14590 | 0.94 |
| Write/s | 31003 | 7232 | 0.23 |

**图 8**：Percolator 操作相对于 Bigtable 的开销。写入开销源于 Percolator 为检查冲突所需的额外操作。

在本节中，我们测定 Percolator 所提供事务语义的开销。在这些实验中，我们将 Percolator 与“原生”（raw）Bigtable 进行比较。我们只关心 Bigtable 与 Percolator 之间的相对性能，因为 Bigtable 性能的任何提升都会直接转化为 Percolator 性能的提升。图 8 展示了针对单台 tablet 服务器运行时 Percolator 与原生 Bigtable 的性能。实验期间所有数据均位于 tablet 服务器的缓存中，并且禁用了 Percolator 的批处理优化。

不出所料，Percolator 相对于 Bigtable 引入了开销。我们首先测量两个系统能够执行的随机写入次数。在 Percolator 的情况下，我们执行写入单个单元格然后立即提交的事务；这代表了 Percolator 开销的最坏情况。在执行写入时，Percolator 在该基准测试上大约引入了 4 倍的开销。这是 Percolator 提交时在 Bigtable 单次写入之外所需额外操作的结果：一次用于检查锁的读取、一次用于添加锁的写入，以及第二次用于移除锁记录的写入。其中，读取操作尤其比写入更昂贵，构成了大部分开销。在该测试中，限制因素是 tablet 服务器的性能，因此获取时间戳的额外开销未被测出。我们还测试了随机读取：Percolator 每次读取执行一次 Bigtable 操作，但该读取操作比原生 Bigtable 操作略微复杂（Percolator 读取除了数据列之外还要查看元数据列）。

### 3.3 合成工作负载

为了在更贴近现实的工作负载上评估 Percolator，我们实现了一个基于 TPC-E [1] 的合成基准测试。这并不是 Percolator 的理想基准，因为 TPC-E 是为 OLTP 系统设计的，而 Percolator 的多项权衡会影响 OLTP 系统所期望的性质（例如冲突事务的延迟）。不过，TPC-E 是一个广受认可且为业界熟知的基准，它使我们能够了解我们的系统相对于更传统数据库的成本。

TPC-E 模拟一家证券经纪公司，客户在其中执行交易、市场查询和账户查询。经纪公司将交易订单提交至证券交易所，交易所执行交易并更新经纪人与客户状态。该基准测试衡量所执行的交易数量。平均而言，每位客户每 500 秒执行一次交易，因此该基准测试通过增加客户数量及相关数据来进行扩展。

TPC-E 传统上包含三个组件——客户模拟器、市场模拟器和运行 SQL 存储过程的 DBMS。由于 Percolator 是运行在 Bigtable 之上的客户端库，我们的实现是一个组合式的客户/市场模拟器，通过调用 Percolator 库来对 Bigtable 执行操作。Percolator 提供的是底层的 Get/Set/迭代器 API 而非高级 SQL 接口，因此我们手工创建了索引并手工完成了全部“查询规划”。

由于 Percolator 是一个增量处理系统而非 OLTP 系统，我们并不试图满足 TPC-E 的延迟目标。我们的平均事务延迟为 2 到 5 秒，但长尾离群值可能耗时数分钟。离群值是由例如冲突时的指数退避以及 Bigtable tablet 不可用所引起的。最后，我们对 TPC-E 事务做了一项小改动。在 TPC-E 中，每条交易结果都会增加经纪人的佣金并递增其交易计数。每位经纪人服务一百名客户，因此平均每位经纪人每 5 秒就必须更新一次，这在 Percolator 中会造成反复的写冲突。在 Percolator 中，我们原本会通过将增量写入一张旁表（side table）并定期聚合每位经纪人的增量来实现这一特性；在本次基准测试中，我们选择直接省略这一写入。

![类 TPC-E 基准测试中事务速率随所用 CPU 核心数变化的扩展曲线](assets/fig-9.png)

**图 9**：类 TPC-E 基准测试上的事务速率随所用核心数的变化关系。点线表示线性扩展。

图 9 展示了 Percolator 的资源使用量如何随需求增长而扩展。我们将以 CPU 核心数衡量资源使用量，因为这是我们实验环境中的受限资源。我们只能筹措到少量机器用于测试，但我们的测试 Bigtable 单元（cell）共享了一个大得多的生产集群的磁盘资源。因此，磁盘带宽并不是影响系统性能的因素。在此实验中，我们用逐步增加的客户数量配置基准测试，并测量所达到的性能以及系统各部分所使用的核心数，包括用于后台维护（如 Bigtable 压缩）的核心。从 11 个核心到 15,000 个核心，跨越数个数量级，性能与资源使用量之间的关系基本呈线性。

该实验还提供了一个测量 Percolator 相对于 DBMS 开销的机会。当今最快的商用 TPC-E 系统在单台大型共享内存机器（配备 64 个 Intel Nehalem 核心，每核心 2 个超线程）上可达到 3,183 tpsE [33]。我们基于 TPC-E 的合成基准使用 15,000 个核心达到了 11,200 tps。这一比较非常粗略：对比机器中的 Nehalem 核心显著快于我们测试单元中的核心（在 Nehalem 处理器上的小规模测试表明，与测试集群中的核心相比，其单线程速度快 20–30%）。尽管如此，我们估计 Percolator 每笔事务消耗的 CPU 大约是基准系统的 30 倍。按每笔事务的成本计算，差距很可能远小于 30 倍，因为与参考机器中的企业级硬件相比，我们的测试集群使用的是更廉价的商用硬件。

实现数据库的传统经验是“贴近硬件”（get close to the iron）并尽可能直接使用硬件，因为即便是磁盘缓存和调度器这样的操作系统结构也会使实现高效数据库变得困难 [32]。在 Percolator 中，我们不仅在数据库与硬件之间插入了操作系统，还插入了多层软件和网络链路。传统经验是对的：这种架构是有代价的。准备请求以便发往网络、发送请求以及在远程机器上处理请求，都会带来可观的开销。为了说明 Percolator 中的这些开销，考虑修改数据库这一动作。在 DBMS 中，这只需一次将数据存入内存的函数调用，以及一次将日志强制刷入硬件控制 RAID 阵列的系统调用。而在 Percolator 中，执行事务提交的客户端要向 Bigtable 发送多次 RPC，Bigtable 通过将变更记入日志并发送到 3 台 chunkserver 来提交变更，这些 chunkserver 再发出系统调用将数据实际刷入磁盘。稍后，同样的数据还会被压缩进 minor 和 major SSTable，而每个 SSTable 又会被再次复制到多台 chunkserver。

![33% tablet 服务器失效后 TPS 恢复曲线](assets/fig-10.png)

**图 10**：33% 的 tablet 服务器失效后 tps 的恢复过程。

这种 CPU 膨胀系数正是我们分层设计的代价。作为回报，我们获得了可扩展性（我们最快的结果虽然不能与 TPC-E 直接对比，但已是当前官方纪录 [33] 的 3 倍以上），并且继承了底层系统的诸多实用特性，例如故障弹性。为了展示后者，我们用 15 台 tablet 服务器运行该基准测试，并待性能趋于稳定。图 10 展示了系统性能随时间的变化。17:09 处的性能骤降对应一次故障事件：我们杀死了三分之一的 tablet 服务器。故障事件发生后性能立即下降，但随着这些 tablet 被其他 tablet 服务器重新加载，性能得以恢复。我们允许被杀死的 tablet 服务器重启，因此性能最终恢复到了原有水平。

## 4 相关工作

像 MapReduce [13, 22, 24] 这样的批处理系统非常适合高效地转换或分析整个语料库：这些系统可以同时动用大量机器快速处理海量数据。尽管具有这种可扩展性，但针对每一小批更新都重新运行一条 MapReduce 流水线会导致不可接受的延迟和大量浪费的工作。将相邻阶段重叠或流水线化可以降低延迟 [10]，但掉队分片（straggler shard）仍然决定了完成整条流水线的最短时间。Percolator 本质上是通过为用于聚类文档的键建立索引来避免反复扫描的开销；Stonebraker 和 DeWitt 在其最初对 MapReduce 的批评 [16] 中提出的一条批评意见，正是 MapReduce 不支持此类索引。

若干对 MapReduce 提出的改进方案 [18, 26, 35] 通过允许工作进程在仅对新到达工作执行 map 的同时随机读取基础存储库，降低了处理存储库变更的成本。要在这些系统中实现聚类，我们可能需要为每个聚类阶段维护一个存储库。避免重新 map 整个存储库将使我们能够缩小批次规模，从而降低延迟。DryadInc [31] 从另一角度切入同一问题：它复用先前运行中相同的计算部分，并允许用户指定一个合并函数，将新输入与先前迭代的输出结合起来。这些系统代表了用 MapReduce 对整个存储库执行 map 与用 Percolator 每次处理单篇文档之间的中间路线。

数据库满足增量系统的许多需求：关系型数据库管理系统（RDBMS）能够对大型语料库执行许多独立且并发的变更，并提供一种灵活的语言（SQL）来表达计算。事实上，Percolator 向用户呈现了一个类数据库的接口：它支持事务、迭代器和二级索引。虽然 Percolator 提供分布式事务，但它绝非一个功能完备的 DBMS：例如，它缺少查询语言，也缺少诸如连接（join）之类的完整关系操作。此外，Percolator 设计用于在比现有并行数据库大得多的规模上运行，并且更能妥善应对机器故障。与 Percolator 不同，数据库系统往往重延迟轻吞吐，因为通常有人类用户在等待数据库查询的结果。

Percolator 的数据组织方式类似于无共享（shared-nothing）并行数据库 [7, 15, 4]。数据以无共享方式分布在若干商用机器上：机器之间仅通过显式 RPC 通信，不使用共享内存或共享磁盘。Percolator 存储的数据由 Bigtable 划分为由连续行组成的 tablet 并分布到各台机器上；这与并行数据库执行的去聚簇（declustering）相呼应。

Percolator 的事务管理建立在数据库系统分布式事务长期研究工作的基础之上。Percolator 通过使用两阶段提交将多版本时间戳排序（multi-version timestamp ordering）[6] 扩展到分布式系统，从而实现了快照隔离 [5]。

可以将 Percolator 中观察者逐步把系统推进至“干净”状态的角色，类比于传统数据库中物化视图（materialized views）的增量维护（该领域综述见 Gupta 与 Mumick [21]）。在实践中，尽管像按内容聚类文档这样的部分索引任务可以表示为适合增量视图维护的形式，但将原始文档转换为已索引文档的整个过程恐怕很难用这种形式表达。

并行数据库——以及延伸而言像 Percolator 这样的系统——的实用价值在历史上曾多次受到质疑 [17]。硬件发展趋势在过去一直不利于并行数据库。CPU 相对磁盘变得如此之快，以至于一台共享内存机器中的少数几个 CPU 就足以驱动足够多的磁盘磁头来承载所需负载，而无需承受分布式事务的复杂性：当今最高的 TPC-E 基准成绩正是在连接 SAN 的大型共享内存机器上取得的。然而，这一趋势正开始逆转，因为 Percolator 所面向处理的这类超大规模数据集已经变得远远超出单台共享内存机器的处理能力。这些数据集需要能够扩展到数千台机器的分布式解决方案，而现有的并行数据库只能利用数百台机器 [30]。Percolator 通过牺牲并行数据库的一部分（但并非全部）灵活性和低延迟，提供了一个可扩展到互联网规模数据集的系统。

像 Bigtable 这样的分布式存储系统兼具 MapReduce 的可扩展性与容错性，同时为保存存储库提供了更自然的抽象。使用分布式存储系统可以实现低延迟更新，因为系统可以通过修改存储库而非重写存储库来改变状态。然而，Percolator 是一个数据转换系统，而不仅仅是数据存储系统：它提供了一种组织计算以转换这些数据的方法。相比之下，像 Dynamo [14]、Bigtable 和 PNUTS [11] 这样的系统提供高可用的数据存储，但不具备配套的转换机制。这些系统也可以与 NoSQL 数据库（仅举一例，如 MongoDB [27]）归为一类：两者都比传统数据库提供更高的性能和更好的可扩展性，但提供较弱的语义。

Percolator 用多行分布式事务扩展了 Bigtable，并提供了观察者接口以允许应用程序围绕数据变更通知来组织。我们曾考虑直接在 Bigtable 上构建新的索引系统，但在缺乏强一致性辅助的情况下对并发状态修改进行推理的复杂度令人望而却步。Percolator 并未继承 Bigtable 的全部特性：例如，它对跨数据中心表复制的支持有限。由于 Bigtable 的跨数据中心复制策略仅在单个 tablet 粒度上保持一致，复制很可能会破坏分布式事务中各写入之间的不变量。与直接向用户返回响应的 Dynamo 和 PNUTS 不同，Percolator 愿意接受单数据中心较低的可用性，以换取更严格的一致性。

若干研究系统与 Percolator 一样，扩展了分布式存储系统以包含强一致性。Sinfonia [3] 为分布式存储库提供了事务接口。Sinfonia 早期发表的版本 [2] 也提供了一种类似于 Percolator 观察者模型的通知机制。Sinfonia 与 Percolator 在预期用途上有所不同：Sinfonia 旨在构建分布式基础设施，而 Percolator 旨在由应用程序直接使用（这或许解释了为何 Sinfonia 的作者放弃了其通知机制）。此外，与 RDBMS 或 Percolator 提供的事务相比，Sinfonia 的微事务（mini-transaction）语义受限：用户必须在发出事务之前预先指定待比较、读取和写入的数据项列表。微事务足以构建种类繁多的基础设施，但对应用开发者而言可能存在局限。

CloudTPS [34] 与 Percolator 类似，在分布式存储系统（HBase [23] 或 Bigtable）之上构建符合 ACID 的数据存储。然而，Percolator 与 CloudTPS 在设计上有所不同：CloudTPS 的事务管理层由称为本地事务管理器（local transaction manager）的中间服务器层负责，这些服务器在变更持久化到底层分布式存储系统之前先对其进行缓存。相比之下，Percolator 使用直接与 Bigtable 通信的客户端来协调事务管理。两者的关注点也不同：CloudTPS 旨在作为网站后端，因此比 Percolator 更加关注延迟和分区容错性。

ElasTraS [12] 是一个事务型数据存储，在架构上与 Percolator 相似；ElasTraS 中的归属事务管理器（Owning Transaction Manager）本质上就是 tablet 服务器。与 Percolator 不同，ElasTraS 在动态划分数据集时仅提供受限的事务语义（类似 Sinfonia 的微事务），并且不支持组织计算。

## 5 结论与未来工作

我们构建并部署了 Percolator，自 2010 年 4 月起它一直用于生成 Google 的网页搜索索引。该系统实现了我们设定的目标：与先前的索引系统相比，在资源使用量增幅可接受的前提下，大幅降低了索引单篇文档的延迟。

TPC-E 结果指明了一个颇具前景的未来研究方向。我们选择了一种在商用机器上可跨数个数量级线性扩展的架构，但我们也看到，与传统数据库架构相比，这带来了显著的 30 倍开销。我们非常希望探索这一权衡并刻画该开销的本质：其中有多少是分布式存储系统所固有的，又有多少可以通过优化消除？

## 致谢

如果没有许多个体和团队的协助，Percolator 不可能建成。我们尤其感谢索引团队的成员——我们的主要用户——以及众多基础设施组件的开发者，他们始终不断改进各自的服务，以满足我们日益增长的庞大需求。

## 参考文献

[1] TPC benchmark E standard specification version 1.9.0. Tech. rep., Transaction Processing Performance Council, September 2009.

[2] AGUILERA, M. K., KARAMANOLIS, C., MERCHANT, A., SHAH, M., AND VEITCH, A. Building distributed applications using Sinfonia. Tech. rep., Hewlett-Packard Labs, 2006.

[3] AGUILERA, M. K., MERCHANT, A., SHAH, M., VEITCH, A., AND KARAMANOLIS, C. Sinfonia: a new paradigm for building scalable distributed systems. In *SOSP ’07* (2007), ACM, pp. 159–174.

[4] BARU, C., FECTEAU, G., GOYAL, A., HSIAO, H.-I., JHINGRAN, A., PADMANABHAN, S., WILSON, W., AND I HSIAO, A. G. H. DB2 parallel edition, 1995.

[5] BERENSON, H., BERNSTEIN, P., GRAY, J., MELTON, J., O’NEIL, E., AND O’NEIL, P. A critique of ANSI SQL isolation levels. In *SIGMOD* (New York, NY, USA, 1995), ACM, pp. 1–10.

[6] BERNSTEIN, P. A., AND GOODMAN, N. Concurrency control in distributed database systems. *ACM Computer Surveys 13*, 2 (1981), 185–221.

[7] BORAL, H., ALEXANDER, W., CLAY, L., COPELAND, G., DANFORTH, S., FRANKLIN, M., HART, B., SMITH, M., AND VALDURIEZ, P. Prototyping Bubba, a highly parallel database system. *IEEE Transactions on Knowledge and Data Engineering 2*, 1 (1990), 4–24.

[8] BURROWS, M. The Chubby lock service for loosely-coupled distributed systems. In *7th OSDI* (Nov. 2006).

[9] CHANG, F., DEAN, J., GHEMAWAT, S., HSIEH, W. C., WALLACH, D. A., BURROWS, M., CHANDRA, T., FIKES, A., AND GRUBER, R. E. Bigtable: A distributed storage system for structured data. In *7th OSDI* (Nov. 2006), pp. 205–218.

[10] CONDIE, T., CONWAY, N., ALVARO, P., AND HELLERSTIEN, J. M. MapReduce online. In *7th NSDI* (2010).

[11] COOPER, B. F., RAMAKRISHNAN, R., SRIVASTAVA, U., SILBERSTEIN, A., BOHANNON, P., JACOBSEN, H.-A., PUZ, N., WEAVER, D., AND YERNENI, R. PNUTS: Yahoo!’s hosted data serving platform. In *Proceedings of VLDB* (2008).

[12] DAS, S., AGRAWAL, D., AND ABBADI, A. E. ElasTraS: An elastic transactional data store in the cloud. In *USENIX HotCloud* (June 2009).

[13] DEAN, J., AND GHEMAWAT, S. MapReduce: Simplified data processing on large clusters. In *6th OSDI* (Dec. 2004), pp. 137–150.

[14] DECANDIA, G., HASTORUN, D., JAMPANI, M., KAKULAPATI, G., LAKSHMAN, A., PILCHIN, A., SIVASUBRAMANIAN, S., VOSSHALL, P., AND VOGELS, W. Dynamo: Amazon’s highly available key-value store. In *SOSP ’07* (2007), pp. 205–220.

[15] DEWITT, D., GHANDEHARIZADEH, S., SCHNEIDER, D., BRICKER, A., HSIAO, H.-I., AND RASMUSSEN, R. The gamma database machine project. *IEEE Transactions on Knowledge and Data Engineering 2* (1990), 44–62.

[16] DEWITT, D., AND STONEBRAKER, M. MapReduce: A major step backwards. `http://databasecolumn.vertica.com/database-innovation/mapreduce-a-major-step-backwards/`.

[17] DEWITT, D. J., AND GRAY, J. Parallel database systems: the future of database processing or a passing fad? *SIGMOD Rec. 19*, 4 (1990), 104–112.

[18] EKANAYAKE, J., LI, H., ZHANG, B., GUNARATHNE, T., BAE, S.-H., QIU, J., AND FOX, G. Twister: A runtime for iterative MapReduce. In *The First International Workshop on MapReduce and its Applications* (2010).

[19] GERSHENSON, C., AND PINEDA, L. A. Why does public transport not arrive on time? The pervasiveness of equal headway instability. *PLoS ONE 4*, 10 (10 2009).

[20] GHEMAWAT, S., GOBIOFF, H., AND LEUNG, S.-T. The Google file system. vol. 37, pp. 29–43.

[21] GUPTA, A., AND MUMICK, I. S. Maintenance of materialized views: Problems, techniques, and applications, 1995.

[22] Hadoop. `http://hadoop.apache.org/`.

[23] HBase. `http://hbase.apache.org/`.

[24] ISARD, M., BUDIU, M., YU, Y., BIRRELL, A., AND FETTERLY, D. Dryad: Distributed data-parallel programs from sequential building blocks. In *EuroSys ’07* (New York, NY, USA, 2007), ACM, pp. 59–72.

[25] IYER, S., AND CUTTS, M. Help test some next-generation infrstructure. `http://googlewebmastercentral.blogspot.com/2009/08/help-test-some-next-generation.html`, August 2009.

[26] LOGOTHETIS, D., OLSTON, C., REED, B., WEBB, K. C., AND YOCUM, K. Stateful bulk processing for incremental analytics. In *SoCC ’10: Proceedings of the 1st ACM symposium on cloud computing* (2010), pp. 51–62.

[27] MongoDB. `http://mongodb.org/`.

[28] PAGE, L., BRIN, S., MOTWANI, R., AND WINOGRAD, T. The PageRank citation ranking: Bringing order to the web. Tech. rep., Stanford Digital Library Technologies Project, 1998.

[29] PATON, N. W., AND DÍAZ, O. Active database systems. *ACM Computing Surveys 31*, 1 (1999), 63–103.

[30] PAVLO, A., PAULSON, E., RASIN, A., ABADI, D. J., DEWITT, D. J., MADDEN, S., AND STONEBRAKER, M. A comparison of approaches to large-scale data analysis. In *SIGMOD ’09* (June 2009), ACM.

[31] POPA, L., BUDIU, M., YU, Y., AND ISARD, M. DryadInc: Reusing work in large-scale computations. In *USENIX workshop on Hot Topics in Cloud Computing* (2009).

[32] STONEBRAKER, M. Operating system support for database management. *Communications of the ACM 24*, 7 (1981), 412–418.

[33] NEC Express5800/A1080a-E TPC-E results. `http://www.tpc.org/tpce/results/tpce_result_detail.asp?id=110033001`, Mar. 2010.

[34] WEI, Z., PIERRE, G., AND CHI, C.-H. CloudTPS: Scalable transactions for Web applications in the cloud. Tech. Rep. IR-CS-053, Vrije Universiteit, Amsterdam, The Netherlands, Feb. 2010. `http://www.globule.org/publi/CSTWAC_ircs53.html`.

[35] ZAHARIA, M., CHOWDHURY, M., FRANKLIN, M., SHENKER, S., AND STOICA, I. Spark: Cluster computing with working sets. In *2nd USENIX workshop on Hot Topics in Cloud Computing* (2010).
