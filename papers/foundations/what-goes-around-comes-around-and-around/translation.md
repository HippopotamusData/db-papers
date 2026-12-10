---
paper_id: what-goes-around-comes-around-and-around
title: What Goes Around Comes Around... And Around...
language: zh-CN
source: source.pdf
---

# What Goes Around Comes Around... And Around...（中文译文）

## 译者说明

本文依据同目录的 `source.pdf` 翻译。章节、图表、公式、算法、代码与参考文献按原文结构保留。

## 作者与出版信息

- Michael Stonebraker，麻省理工学院，<stonebraker@csail.mit.edu>
- Andrew Pavlo，卡内基梅隆大学，<pavlo@cs.cmu.edu>
- SIGMOD Record，2024 年 6 月，第 53 卷第 2 期，第 21–37 页

## 摘要

二十年前，我们中的一位与人合写了一篇文章，评述此前四十年的数据建模研究与开发 [188]。那篇文章指出，尽管人们试图取代关系模型（RM）或 SQL，二者仍是数据库管理系统（DBMS）的主流选择。SQL 反而吸收了这些替代方案中最好的想法。

我们重新审视这个问题，认为同样的演进自 2005 年以来仍在继续。人们再次反复尝试取代 SQL 或关系模型，但关系模型依然是主导的数据模型，SQL 也通过扩展纳入了其他方案中的好想法。因此，我们预计未来仍会沿着同一条路走下去，SQL 和关系数据库管理系统（RDBMS）将继续演进。我们还讨论了 DBMS 的实现，认为重大的进展集中在关系模型系统中，主要由硬件特性的变化所驱动。

## 1. 引言

2005 年，本文作者之一参与撰写了《红皮书》（Red Book）中题为“What Goes Around Comes Around”的一章 [188]。那篇文章考察了自 20 世纪 60 年代以来的主要数据建模潮流：

- 层次模型（如 IMS）：60 年代末和 70 年代
- 网状模型（如 CODASYL）：70 年代
- 关系模型：70 年代和 80 年代初
- 实体-关系模型：70 年代
- 扩展关系模型：80 年代
- 语义模型：70 年代末和 80 年代
- 面向对象模型：80 年代末和 90 年代初
- 对象关系模型：80 年代末和 90 年代初
- 半结构化模型（如 XML）：90 年代末和 2000 年代

我们的结论是，具有可扩展类型系统的关系模型（即对象关系模型）压过了所有竞争者，其他模型都未能在市场上取得成功。尽管 2005 年讨论过的许多非关系 DBMS 今天仍然存在，供应商已将它们转入遗留系统维护状态，没有人再用它们开发新应用。它们能延续至今，更能说明数据有“黏性”，而非这些系统本身有持久的生命力。换句话说，今天依然有许多 IBM IMS 数据库在运行，因为将它们迁移到现代 DBMS 既昂贵又有风险。但没有哪家初创公司会主动选用 IMS 开发新应用。

自我们 2005 年的综述发表以来，数据库领域发生了许多变化。在此期间，DBMS 从最初的商业数据处理扩展到如今几乎所有类型的数据。这带来了 2010 年代初的“大数据”时代，以及当前将机器学习（ML）与 DBMS 技术相结合的趋势。

本文分析过去二十年数据库在数据模型和查询语言方面的发展。我们将评述分为以下领域：（1）MapReduce 系统，（2）键值存储，（3）文档数据库，（4）列族／宽列数据库，（5）文本搜索引擎，（6）数组数据库，（7）向量数据库，以及（8）图数据库。

我们认为，大多数偏离 SQL 或关系模型的系统并未主导 DBMS 市场，往往只服务于利基市场。许多起初高调拒绝关系模型的系统（想想 NoSQL）如今已为关系模型数据库提供类似 SQL 的接口。这些系统正走向与 RDBMS 的趋同。与此同时，SQL 吸收了最好的查询语言设计，扩大了对现代应用的支持，因而仍能满足当下需求。

虽然关系模型的基本原理变化不大，关系模型系统的实现却有了显著变化。本文第二部分讨论为适应现代应用和硬件而出现的 DBMS 架构进展：（1）列式系统，（2）云数据库，（3）数据湖／湖仓，（4）NewSQL 系统，（5）硬件加速器，以及（6）区块链数据库。其中有些给 DBMS 实现带来了深刻变化，另一些只是建立在错误前提上的潮流。

最后，我们讨论下一代 DBMS 需要考虑的一些重要问题，并谈谈对数据库研究和商业应用未来的期望。

## 2. 数据模型与查询语言

为便于讨论，我们将数据库在数据模型与查询语言方面的研发方向分为八类。

### 2.1 MapReduce 系统

2003 年，Google 构建了 MapReduce（MR）框架，作为处理其定期互联网抓取数据的“专用解决方案” [122]。当时 Google 在 DBMS 技术方面经验不多，于是构建 MR 来满足自身的抓取处理需求。用数据库术语来说，Map 是一个执行计算和／或筛选的用户定义函数（UDF），Reduce 则是一个 `GROUP BY` 操作。粗略地说，MR 运行的是一条查询：

```sql
SELECT map() FROM crawl_table GROUP BY reduce()
```

Google 的 MR 方案没有规定具体的数据模型或查询语言。数据文件内容的解析和解释都由过程式 MR 程序中编写的 Map 和 Reduce 函数负责。

2000 年代末，其他公司也对基于 MR 的系统产生了很大兴趣。Yahoo! 于 2005 年开发了 MR 的开源版本 Hadoop。它运行在分布式文件系统 HDFS 上，后者仿照 Google File System [134]。为在商业市场上支持 Hadoop，有几家初创公司相继成立。下文用 MR 指 Google 的实现，用 Hadoop 指开源版本。它们的功能相似。

Hadoop 与面向 OLAP 工作负载的 RDBMS 相比有何价值，曾引起争论。争论在 2009 年达到高潮，一项研究表明，数据仓库 DBMS 的性能优于 Hadoop [172]。随后，Google 和 DBMS 社区各自发文展开论战 [123, 190]。Google 认为，经过仔细的工程优化，MR 系统会胜过 DBMS，用户也不必先按某个模式加载数据才能查询。因此，MR 更适合文本处理和 ETL 操作等“一次性”任务。DBMS 社区则认为，MR 的设计导致了已有并行 DBMS 早已解决的性能问题。此外，事实证明，在分区表上使用更高层的语言（SQL）是一种良好的编程模型 [127]。

两篇文章的大量讨论集中在实现问题上，如索引、解析、推式与拉式查询处理之别以及故障恢复。读完两篇文章，一个合理的结论是，两类系统各有用武之地。不过，技术界的两项变化让这场争论失去了现实意义。

第一件事是，Hadoop 技术与服务市场在 2010 年代崩盘。许多企业在 Hadoop 集群上投入了大量资金，结果发现人们对这些功能兴趣不大。开发者发现，很难把应用硬塞进受限的 MR/Hadoop 范式。为在 Hadoop 之上提供 SQL 和关系模型接口，人们付出了相当多努力，其中最著名的是 Meta 的 Hive [30, 197]。

第二件事发生在 CACM 文章发表八个月后。Google 宣布把互联网抓取处理从 MR 迁移到 BigTable [164]。原因是 Google 需要实时、交互式地更新抓取数据库，而 MR 是批处理系统。Google 最终于 2014 年宣布 MR 在其技术栈中已无用武之地，并将其淘汰 [194]。

第一件事使三家领头的 Hadoop 供应商（Cloudera、Hortonworks、MapR）失去了商业上可行的产品可卖。Cloudera 重新定义了 Hadoop 品牌，让它指代整个技术栈（应用、Hadoop、HDFS）。Cloudera 还玩了一手障眼法，在 HDFS 之上构建了 RDBMS Impala [150]，其中没有使用 Hadoop。他们意识到 Hadoop 不适合作为 SQL DBMS 的内部接口，于是改用直接构建在 HDFS 上的软件，把 Hadoop 从技术栈中去掉。类似地，MapR 直接在 HDFS 上构建了 Drill [22]，Meta 则创建了 Presto [185] 来替代 Hive。

**讨论：** MR 的缺陷十分严重，尽管得到开发者社区的采用和热烈支持，仍无可挽回。Hadoop 大约十年前就已消亡，留下的是企业里的 HDFS 集群，以及一批致力于靠这些集群赚钱的公司。如今，企业意识到还有更好的分布式存储方案 [124]，HDFS 因此失去了光彩。与此同时，分布式 RDBMS 正蓬勃发展，云上尤其如此。

MR 系统实现中与可扩展性、弹性和容错有关的部分被沿用到分布式 RDBMS 中。MR 也促使采用解耦存储的共享磁盘架构重新兴起，随后催生了开源文件格式和数据湖（见第 3.3 节）。Hadoop 的局限给其他数据处理平台打开了大门，即 Spark [201] 和 Flink [109]。两套系统起初都是带过程式 API 的更优 MR 实现，后来都增加了 SQL 支持 [105]。

### 2.2 键值存储

键值（KV）数据模型是最简单的数据模型。它表示如下二元关系：

```text
(key,value)
```

KV DBMS 将一组数据表示为把键映射到值的关联数组。值通常是没有类型的字节数组（即 blob），DBMS 并不知道其中的内容。维护模式并将值解析成各个对应部分，是应用的职责。大多数 KV DBMS 只提供针对单个值的 get/set/delete 操作。

在 2000 年代，几家新兴互联网公司为缓存和会话数据存储等用途单一的应用构建了自己的无共享式分布式 KV 存储。在缓存方面，Memcached [131] 是这类方案中最著名的例子。Redis [67] 把自己定位为 Memcached 的替代品，提供功能更强的查询 API，并支持检查点。对于需要更长久保存的应用数据，Amazon 于 2007 年创建了 Dynamo KV 存储 [125]。与 RDBMS 相比，这类系统以功能较少为代价，提供更高且更可预测的性能。

第二类 KV DBMS 是嵌入式存储管理器，设计上与上层应用运行在同一地址空间。最早的一批独立嵌入式 KV DBMS 中，有 20 世纪 90 年代初的 BerkeleyDB [170]。较近的著名例子包括 Google 的 LevelDB [37]，Meta 后来从中派生出了 RocksDB [68]。

**讨论：** 与在 RDBMS 中费力建表相比，键值存储为开发者提供了一种“开箱即用”的快捷数据存储方式。当然，如果复杂应用所需的不只是简单的二元关系，那么使用 KV 存储是有风险的。如果应用需要在一条记录中保存多个字段，KV 存储可能就不是个好主意。应用既要自行解析记录中的字段，也没有二级索引可按值检索其他字段。同样，开发者还必须在应用中实现连接或批量读取操作。

为解决这些问题，有几套系统从 KV 存储起步，后来演变成功能更丰富的记录存储。这类系统用半结构化值（如 JSON 文档）代替不透明的值。Amazon 的 DynamoDB [129] 和 Aerospike [9] 就经历了这种转变。改造 KV 存储使其支持复杂数据模型并非易事，而 RDBMS 不经任何改动就能轻松模拟 KV 存储。如果应用需要嵌入式 DBMS，如今已有 SQLite [71] 和 DuckDB [180] 等功能完备的选择。因此，即便对于简单应用，RDBMS 也可能是更好的选择，因为应用变复杂后仍有路可走。

过去二十年出现的一个架构趋势，是采用嵌入式 KV 存储作为功能完备的 DBMS 的底层存储管理器。在此之前，构建新的 DBMS 要求工程师编写专用存储管理器，并将其原生集成到 DBMS 中。MySQL 是首个公开 API、允许开发者替换其默认 KV 存储管理器的 DBMS。借助这个 API，Meta 得以构建 RocksDB，在其数量庞大的 MySQL 数据库中取代 InnoDB。类似地，MongoDB 于 2014 年放弃了不成功的基于 MMAP 的存储管理器，转而采用 WiredTiger 的 KV 存储 [120, 138]。采用已有的 KV 存储可以让开发者更快写出一个新的 DBMS。

### 2.3 文档数据库

文档数据模型将数据库表示为一组记录对象。每份文档都包含一个由字段和值组成的层次结构，每个字段以名称标识，字段值可以是标量、值的数组或另一份文档。下面的 JSON 示例是一份客户文档，其中嵌套了采购订单记录的列表，以及订单对应的商品明细。

```text
{ “name”: “First Last”,
  “orders”: [ { “id”: 123, “items”: [...] },
              { “id”: 456, “items”: [...] }, ] }
```

文档数据模型一直是活跃的研究与开发领域，已有数十年历史，由此诞生了 SGML [117] 和 XML [118] 等数据格式。尽管 20 世纪 90 年代末 XML 数据库一度备受吹捧，我们在 2005 年正确预测了它们不会取代 RDBMS [188]。此后，JSON 超过了 XML，成为 Web 应用的数据交换标准。JavaScript 在开发者中的普及，以及随之无处不在的 JSON，促使几家公司在 2000 年代创建了原生存储 JSON 的面向文档系统。

2000 年代，面向 OLTP 的 RDBMS 无法扩展，由此出现了数十款以 NoSQL 为口号进行营销的文档 DBMS [110]。这类系统有两条营销主张引起了开发者共鸣。第一，SQL 和连接操作很慢，应该使用“更快”的、更底层的逐条记录接口。第二，现代应用不需要 ACID 事务，因此 DBMS 只需提供较弱的保证（即 BASE [179]）。

由于这两种主张，NoSQL 逐渐成了这样一类 DBMS 的代名词：它把记录或文档存为 JSON，提供更底层的 API，事务支持较弱或根本没有。这类系统有数十款，其中 MongoDB [41] 最流行。

**讨论：** 文档 DBMS 本质上与 20 世纪 80 年代的面向对象 DBMS 和 90 年代末的 XML DBMS 相同。文档 DBMS 的支持者所持的论点与面向对象和 XML 系统的前辈相同，即以文档形式存数据能消除应用的面向对象代码与数据交互的方式和关系数据库存储数据的方式之间的阻抗失配。他们还声称，把条目反规范化到嵌套结构中可以提高性能，因为检索与某个对象有关的数据时，无须再发出多条查询（即 ORM 中的“N+1 问题”）。反规范化／预连接的问题早在 20 世纪 70 年代就有人讨论 [116]：（1）如果连接关系不是一对多，数据就会有重复，（2）预连接不一定比连接更快，以及（3）没有数据独立性。

尽管曾大力声讨 SQL，到 2010 年代末，几乎每款 NoSQL DBMS 都增加了 SQL 接口。著名的例子有 DynamoDB 的 PartiQL [56]、Cassandra 的 CQL [15]、Aerospike 的 AQL [9] 和 Couchbase 的 SQL++ [72]。最后一个坚持不加的是 MongoDB，但它也在 2021 年为 Atlas 服务加入了 SQL [42]。NoSQL 供应商声称，其 DDL 和 DML 操作采用自有的专用查询语言，该语言源自 SQL 或受其启发，而非遵循 SQL 标准。对于大多数应用，这些区别并无实际意义。SQL 和 NoSQL 衍生语言之间的差别，大多来自 JSON 扩展和维护操作。

许多仍在使用的 NoSQL DBMS 还增加了强一致性（ACID）事务（见第 3.4 节）。因此，NoSQL 的口号从“别用 SQL，它太慢了！”变成了“不仅是 SQL”（即有些事用 SQL 就很好）。

给 NoSQL DBMS 加上 SQL 和 ACID，缩小了它们与 RDBMS 在理念上的距离。二者的主要区别似乎在于对 JSON 的支持，以及 NoSQL 供应商允许数据库“以后再定模式”。但 SQL 标准于 2016 年加入了 JSON 数据类型和操作 [165, 178]。随着 RDBMS 继续改善开发者的“最初五分钟”体验，我们相信这两类系统很快就会在实际使用中变得没有区别。

高级语言几乎总是比逐条记录的表达方式更受青睐，因为所需代码更少，数据独立性更高。我们承认早期的 SQL 优化器既慢又不奏效，但它们在过去五十年已有长足进步。不过，优化器仍是构建 DBMS 时最难的一部分。我们推测，这项工程负担是 NoSQL 系统最初选择不支持 SQL 的原因之一。

### 2.4 列族数据库

还有一类 NoSQL 系统采用称为列族（也叫宽列）的数据模型。尽管名字里有“列”，列族模型并非列式数据模型。它是文档数据模型的简化版，只支持一层嵌套，不能任意嵌套。它类似关系，但每条记录可有可选属性，单元格可以包含值的数组。以下示例把用户标识符键映射到 JSON 文档，每份文档包含相应用户各不相同的个人资料：

```text
User1000 → { “name”: “Alice”,
              “accounts”: [ 123, 456 ],
              “email”: "xxx@xxx.edu” }
User1001 → { “name”: “Bob”,
              “email”: [ “yyy@yyy.org”, “zzz@zzz.com” ] }
```

第一个采用列族模型的 DBMS 是 Google 2004 年的 BigTable [111]。Google 采用了这一模型和过程式客户端 API，没有采用 SQL 和当时正在兴起的列式存储。其他系统也采用了列族模型，试图复现 Google 的定制实现，其中最著名的是 Cassandra [14] 和 HBase [28]。它们也照搬了 BigTable 的局限，包括缺少连接和二级索引。

**讨论：** 我们在第 2.3 节对文档模型的所有评论也适用于这里。2010 年代初，Google 在 BigTable 之上构建了 RDBMS，其中包括 MegaStore [99] 和第一版 Spanner。此后，Google 重写了 Spanner，去掉了 BigTable 的残余部分 [98]，如今 Spanner 已成为其许多内部应用的主要数据库。几款 NoSQL DBMS 弃用了专用 API，改用 SQL，但仍保留非关系架构。Cassandra 用类似 SQL 的 CQL [15] 替代了 Thrift API，HBase 如今推荐使用 Phoenix SQL 前端 [57]。Google 仍以云服务的形式提供 BigTable，但列族模型是个孤例，也有 NoSQL DBMS 的那些缺点。

### 2.5 文本搜索引擎

文本搜索引擎由来已久，始于 20 世纪 60 年代开创性的 SMART 系统 [184]。SMART 开创了信息检索及向量空间模型的应用，这种模型如今几乎遍及现代搜索引擎。它将文档切分为由词元组成的“词袋”，随后在这些词元上建立全文索引（也叫倒排索引），以便查询文档内容。系统还考虑了噪声词（如“the”“a”）、同义词（如“The Big Apple”是“New York City”的同义表达）、显著的关键词，以及距离（如“drought”经常出现在“climate change”附近）。

如今领先的文本搜索系统包括 Elasticsearch [23] 和 Solr [70]，二者都使用 Lucene [38] 作为内部搜索库。它们很好地支持文本数据的存储和索引，但事务能力有限，甚至完全不支持事务。这项局限意味着数据损坏后，DBMS 必须从头重建文档索引才能恢复，导致长时间停机。

所有领先的 RDBMS 都支持全文搜索索引，包括 Oracle [52]、Microsoft SQL Server [52]、MySQL [43] 和 PostgreSQL [62]。（译注：原文此处两次引用同一条 Oracle Text 文献。）它们的搜索功能近来有所改进，通常已能与上述专用系统相媲美，还具备内建事务支持的优势。不过，它们在 SQL 中集成搜索操作的方式往往不太顺手，各 DBMS 的做法也不同。

**讨论：** 文本数据本质上是非结构化的，这意味着它没有数据模型。DBMS 转而尝试从文本中提取结构（即元数据和索引），以避免“大海捞针”式的顺序搜索。在应用中管理文本数据有三种办法。第一种是运行多个系统，例如用 Elasticsearch 处理文本，用 RDBMS 处理日常业务工作负载。这样可以选用各自领域最好的系统，但需要额外的 ETL 管道把数据从业务 DBMS 推送到文本 DBMS，还要改写应用，根据查询需求将其路由到合适的 DBMS。另一种办法是使用文本搜索集成能力较强的 RDBMS，但它们在 SQL 中的 API 各有不同。应用框架往往可以藏起这些复杂性（例如 Django Haystack [20]）。第三种选择是采用多存储系统（polystore）[187]，由提供统一接口的中间件屏蔽系统差异。

基于 SMART、以倒排索引为核心的搜索引擎用于精确匹配搜索。近些年来，使用机器学习生成的嵌入向量进行相似性搜索，已取代了这些方法（见第 2.7 节）。

### 2.6 数组数据库

在许多计算领域，数组是显而易见的数据表示方式。我们用“数组”一词统称其各种形式 [182]：向量（一维，见第 2.7 节）、矩阵（二维）和张量（三维或更多维）。例如，针对地理区域的科学调查通常用多维数组表示数据，按地理位置和时间坐标保存传感器测量值：

```text
(latitude, longitude, time, [vector-of-values])
```

其他一些数据集也具有这种形式，包括基因组测序和计算流体力学数据。数组也是大多数机器学习数据集的核心。

虽然基于数组的编程语言自 20 世纪 60 年代就已存在（APL [142]），数组 DBMS 的早期工作始于 80 年代。PICDMS 被认为是第一个采用数组数据模型的 DBMS 实现 [114]。至今仍在开发的数组 DBMS 中，历史最久的两个是 Rasdaman [66, 103] 和 kdb+ [34]。较新的数组 DBMS 有 SciDB [54, 191] 和 TileDB [76]。HDF5 [29] 和 NetCDF [46] 是科学数据常用的数组文件格式。

存储和查询真实世界的数组数据集，对系统提出了几项挑战。首要问题是数组数据不总能与规则整数网格对齐，例如地理空间数据常被划分成不规则形状。应用可以借助描述映射关系的元数据将这类网格映射到整数坐标 [166]。因此，大多数应用在同一个数据库里同时维护数组数据和非数组数据。

与基于行或列的 DBMS 相比，沿任意维度查询数组数据面临独有的挑战。难点在于，要在磁盘等线性物理存储介质上保存多维数组数据。为克服这些困难，数组 DBMS 必须采用索引和数据结构，支持沿数组各维度进行高效遍历。

**讨论：** 数组 DBMS 是利基市场，目前只能在特定行业看到应用（下一节讨论向量 DBMS）。例如，它们在基因组学领域得到了相当广泛的采用。HDF5 常用于卫星图像和其他网格化的科学数据。但商业应用很少使用专用数组 DBMS，而任何产品要想存活都离不开商业应用。没有主要云厂商提供托管的数组 DBMS 服务，这意味着它们看不到足够大的市场。

数组 DBMS 供应商一直面对的挑战是，SQL 已经支持将有序数组用作一等数据类型（尽管这与最初提出的关系模型相悖 [115]）。最早提议在基于无序集合的关系模型中增加有序栅格是在 1993 年 [155]。一个早期实例是 Illustra 的时序（一维）数据插件 [31]。SQL:1999 为一维、定长数组数据类型引入了有限支持。SQL:2003 进一步支持嵌套数组，且无须预先规定最大基数。后来者包括 Oracle Georaster [4] 和 Teradata [73]。数据立方体是用于特定目的的数组 [135]，但列式 RDBMS 凭借更高的灵活性和更低的工程成本，在 OLAP 工作负载中超越了数据立方体 [113]。

较新的 SQL:2023 标准纳入了对真正的多维数组（SQL/MDA）的支持，大量借鉴了 Rasdaman 的 RQL [166]。这项更新允许 SQL 使用整数坐标表示任意维数的数组。实际上，它使得数据立方体可以存在于 SQL 框架之中，但如今这个市场已由列式 DBMS 主导。

### 2.7 向量数据库

正如列族模型是文档模型的简化版，向量数据模型将数组数据模型简化为一维栅格。鉴于向量 DBMS 目前最受开发者和投资者关注（类似于当年的 NoSQL 热潮），有必要单独讨论它们。

这种关注源于开发者用向量 DBMS 存储 AI 工具生成的一维嵌入。这些工具用学习得到的变换，将记录的数据（如文本、图像）转换成表示其潜在语义的向量。例如，可以用 Google BERT 把每篇维基百科文章转换成一个嵌入，并连同文章的额外元数据一起存进向量数据库：

```text
(title, date, author, [embedding-vector])
```

这些嵌入向量的维度从简单 Transformer 的数百维到高端模型的数千维。随着更复杂的模型不断开发，维度显然还会随时间增长。

向量 DBMS 与数组 DBMS 的关键区别在于查询模式。向量 DBMS 面向相似性搜索而设计，在高维空间中找出其向量与给定输入向量距离最短的记录。输入向量是另一个嵌入，由填充数据库时所用的同一个 Transformer 生成。不同于数组 DBMS 的使用方式，应用不会用向量 DBMS 在向量的某个偏移位置搜索匹配，也不会跨多个向量提取切片。其主要用例就是这种相似性搜索。

为免在查找最相似的记录时做暴力扫描，向量 DBMS 构建索引来加速近似最近邻（ANN）搜索。应用发出的查询同时包含针对嵌入索引和非嵌入属性（即元数据）的谓词。DBMS 再决定是在向量搜索前（预过滤）还是搜索后（后过滤）对记录应用非嵌入谓词。

这一新兴类别中已有数十款新 DBMS，领先的系统包括 Pinecone [58]、Milvus [40] 和 Weaviate [84]。Elasticsearch [23]、Solr [70] 和 Vespa [79] 等文本搜索引擎扩展了 API 以支持向量搜索。还有些 DBMS 为赶上潮流，把自身重新包装成向量数据库，例如 Kdb+ [34]。

向量 DBMS 的一个有吸引力之处是，它们比 RDBMS 更好地集成了 AI 工具（如 ChatGPT [16]、LangChain [36]）。这些系统原生支持用这些工具在插入时把记录的数据变成嵌入，然后用同一个变换把查询的输入参数也转为嵌入，以执行 ANN 搜索。其他 DBMS 要求应用在数据库之外完成这些变换。

**讨论：** 数组 DBMS 需要定制的存储管理器和执行引擎才能高效操作多维数据，相比之下，向量 DBMS 本质上是配有专用 ANN 索引的面向文档 DBMS。这类索引只是一项功能，算不上新系统架构的基础。

2022 年末，随着 ChatGPT 让大语言模型（LLM）进入“主流”，不到一年就有几款 RDBMS 增加了自家的向量搜索扩展。2023 年，许多主要 RDBMS 都加入了向量索引，包括 Oracle [7]、SingleStore [137]、Rockset [8] 和 Clickhouse [157]。可以对照 RDBMS 支持 JSON 的经历。MongoDB 和 CouchDB 等 NoSQL 系统在 2000 年代末开始流行，几年后 RDBMS 才加入 JSON 支持。

向量索引的迅速普及可能有两种解释。第一，借助嵌入进行相似性搜索是个非常有吸引力的用例，以致每家 DBMS 供应商都赶紧推出了自己的版本并立即公布。第二，引入一种新索引数据结构所需的工程投入足够小，DBMS 供应商无须费太多工夫就能加入向量搜索。大多数供应商都没有从头编写向量索引，而是集成了开源库（如 pgVector [145]、DiskANN [19]、FAISS [24]）。

我们预计，向量 DBMS 会像文档 DBMS 一样演进，通过增加 SQL、事务和可扩展性等功能变得更像关系系统。与此同时，现有的关系系统会把向量索引加入本来就很长的功能清单，然后着手应对下一项新趋势。

### 2.8 图数据库

过去十年，学界和业界对图数据库产生了很大兴趣 [183]。许多应用使用知识图谱对半结构化信息进行建模。社交媒体应用天然包含图式关系（“点赞”“是……的朋友”）。关系数据库设计工具向用户提供数据库的实体-关系（ER）模型。ER 图本身就是图，所以这种范式有明确的用例。

表示图最常见的两种方式是（1）资源描述框架（RDF）和（2）属性图 [126]。采用属性图时，DBMS 维护一个有向多重图结构，支持为节点和边添加键值标签。RDF 数据库（也称三元组存储）只对边带标签的有向图建模。由于属性图更常见，并且是 RDF 的超集，我们只讨论属性图。我们考察图 DBMS 的两种用例，并讨论限制它们得到采用的问题。

第一类系统面向日常业务／OLTP 工作负载。例如，应用更新一条记录，在数据库中添加一条好友关系，大概会以事务方式进行。Neo4j [44] 是 OLTP 应用中最流行的图 DBMS。它用指针表示边（与 CODASYL 一样），但不会把节点和它的“父节点”或“后代节点”聚簇在一起。在遍历很长的边链时，这种架构有优势，因为它只需沿指针访问，而 RDBMS 必须通过连接完成。不过，这类系统能否在市场上成功，取决于是否有足够多的“长链”场景，值得人们放弃使用 RDBMS。

第二种用例是分析，即从图中提取信息。这类场景的一个例子是找出哪位用户拥有最多不到 30 岁的朋友。Tigergraph [74] 和 JanusGraph [32] 等知名系统专注于图 DBMS 上的查询语言和存储。Giraph [26] 和 Turi [78]（原名 Graphlab [27]）等其他系统则提供计算基础设施，支持并行执行面向图的程序，这些程序通常由用户编写。

关系分析查询的典型特征是连接链，而图分析查询包含求最短路径、确定割集或团等操作。算法选择和数据表示将决定 DBMS 的性能。这支持采用一种计算基础设施，让开发者能借助屏蔽底层系统拓扑的抽象来编写自己的算法。不过，既有研究表明，由于通信成本，分布式算法很少能胜过单节点实现 [160]。更好的策略是把图压缩成能够装进单个节点内存的紧凑数据结构，再在其上运行查询。除规模最大的图数据库之外，这大概是处理图数据库的最佳方式。

**讨论：** 无论图 DBMS 面向 OLTP 还是 OLAP 工作负载，这类系统必须克服的关键挑战在于，图可以用一组表来模拟：

```text
Node (node_id, node_data)
Edge (node_id_1, node_id_2, edge_data)
```

这意味着 RDBMS 始终是支持图的一种选择。不过，未经扩展的 SQL 的表达能力不足以应付图查询，因此遍历操作需要多次客户端与服务器之间的往返。

有些 RDBMS，包括 MSSQL [3] 和 Oracle [50]，提供内建的 SQL 扩展，让图数据更容易存储和查询。其他 DBMS 在关系之上使用转换层，以支持面向图的 API。Amazon Neptune [45] 是 Aurora MySQL 之上的一个面向图的接口层。Apache AGE 在 PostgreSQL 之上提供 OpenCypher 接口 [10]。

近来，SQL:2023 引入了属性图查询（SQL/PGQ），可在 RDBMS 中定义和遍历图 [196]。其语法基于现有语言（如 Neo4j 的 Cypher [49]、Oracle 的 PGQL [51] 和 TigerGraph 的 GSQL [75]），与正在形成的 GQL 标准 [126] 也有共通之处。因此，SQL/PGQ 进一步缩小了 RDBMS 与原生图 DBMS 的功能差距。

问题在于，图 DBMS 供应商能否让专用系统足够快，以弥补上述劣势。已有几项性能研究表明，在 RDBMS 上模拟图的性能优于图 DBMS [130, 143]。较近的工作显示，DuckDB 中的 SQL/PGQ 性能最高可达一款领先图 DBMS 的 10 倍 [196]。随着 RDBMS 用于图查询的最坏情况最优连接 [132, 168] 和因子化执行算法 [100] 进一步改善，这一趋势还将持续。

### 2.9 小结

从前面的讨论可以得出一个合理结论：不用 SQL 的非关系系统要么处于利基市场，要么正迅速变成采用 SQL 和关系模型的系统。具体而言：

- **MapReduce 系统：** 多年前便已消亡，如今充其量是一项遗留技术。
- **键值存储：** 许多系统要么已演变为成熟的关系模型系统，要么只用于解决特定问题。现代高性能 RDBMS 通常能达到或超过它们的性能。
- **文档数据库：** 这类 NoSQL 系统正与 RDBMS 迎面相遇。两类系统的差异随时间缩小，未来应该会变得几乎无从区分。
- **列族系统：** 仍处于利基市场。要是没有 Google，本文就不会讨论这一类系统。
- **文本搜索引擎：** 这类系统用于多存储架构中的文本字段。如果 RDBMS 能更好地支持搜索，文本搜索引擎便无须成为独立产品，这将很有价值。
- **数组数据库：** 科学应用将继续绕开 RDBMS，采用定制的数组系统。数组数据库可能变得更加重要，因为即便有 SQL/MDA 的新扩展，RDBMS 也无法高效地存储和分析数组。
- **向量数据库：** 此类 DBMS 用途单一，靠索引加速最近邻搜索。采用关系模型的 DBMS 应该很快就会通过可扩展类型系统原生支持这些数据结构和搜索方法，让这类专用数据库变得没有必要。
- **图数据库：** OLTP 图应用将主要由 RDBMS 支撑。此外，图分析应用有独特的需求，最好使用专用数据结构在主存中处理。RDBMS 会在 SQL 之上或通过扩展提供以图为中心的 API。我们预计专用图 DBMS 不会形成一个大市场。

除此之外，也有一些提案把既有数据模型重新包装成新事物。例如，图关系模型 [158] 与语义数据模型 [202] 相同，文档关系模型则是带外键的文档模型 [199]。还有一些方案在 RDBMS 上提供一层非 SQL 接口（如 PRQL [64]、Malloy [39]）。这些语言虽然针对 SQL 的一些缺点，但吸引力还不足以动摇 SQL 根深蒂固的用户基础和生态。

## 3. 系统架构

过去二十年，随着应用和硬件特性发生变化，DBMS 架构方面出现了若干重要的新想法。这些想法有的很出色，有的值得怀疑，下面逐一讨论。

### 3.1 列式系统

要理解列式 DBMS 的吸引力，需要先解释数据仓库（OLAP）市场是如何形成的。20 世纪 90 年代中期起，企业开始收集面向客户的数据（通常是销售数据）。实体零售商（如 Walmart）率先建立了历史销售数据库。这些公司普遍发现，建立销售数据仓库后，改进订货和库存周转决策所带来的收益，能在六个月内收回投入。此类面向客户的数据库如今在企业无处不在。

数据仓库应用具有一些不同于 OLTP 工作负载的共同特征：

1. 数据本质上是历史数据，即定期加载，加载后只读。
2. 只要负担得起存储成本，组织就会保留所有数据，规模从 TB 到 PB 不等。
3. 查询通常只访问表中一小部分属性，而且本质上是临时发起的。

Ralph Kimball 是数据仓库星型模式建模的早期倡导者 [148, 149]。其思路是构建保存明细级事务数据的事实表。经典例子是零售企业的事实表，每售出一件商品就有一条记录。然后在事实表周围布置维度表，保存为节约空间而从事实表中抽取出来的公共信息。同样以零售为例，这些维度表会包含客户、商品、门店和时间的信息。

DBMS 按列存储而非按行存储，有几项好处 [87]。首先，列式数据比行式数据更易压缩，因为一个数据块中只有一种值类型，往往存在许多重复字节。其次，Volcano 风格的引擎按行执行算子，每行执行一次。列式引擎的内层循环则用向量化指令处理一整列 [106, 147]。最后，行式存储的每条记录都有较大的记录头（如 20 字节），用于跟踪空值和版本元数据，而列式存储每条记录的存储开销很小。

**讨论：** 过去二十年，数据仓库市场上活跃的供应商都把产品从行式存储改为列式存储。这一转变使 DBMS 的设计发生了显著变化。此外，在这二十年间还有几家供应商带着列式产品进入市场，例如 Amazon 的 Redshift [94] 和 Google 的 BigQuery [162]，以及独立公司的产品（如 Snowflake [121]）。

总之，列式存储系统是采用专用优化器、执行器和存储格式的新型 DBMS 实现。凭借更优的性能，它们占据了数据仓库市场。

### 3.2 云数据库

2000 年代末云平台的兴起，也对 DBMS 的实现（以及销售模式）产生了巨大影响。早期云 DBMS 产品把本地系统重新打包到拥有直连存储的托管虚拟机中。但过去二十年，网络带宽的增长远快于磁盘带宽，使网络附加存储（NAS）成为直连存储颇具吸引力的替代方案。云上的 DBMS 架构因此经历了深刻的重新思考。

各大云厂商都通过对象存储（如 Amazon S3）提供 NAS，并提供一些 DBMS 功能（如复制和过滤）。对象存储除比直连存储更经济外，还具有几项能弥补新增网络链路成本的优势。首先，由于计算节点与存储节点解耦，系统可以提供逐查询的弹性，DBMS 无须重新分布数据就能动态添加计算节点。DBMS 还可以为存储节点和计算节点采用不同的硬件。其次，DBMS 利用率较低时，系统可以把计算节点重新分配给其他任务。另一方面，在无共享 DBMS 中，节点必须始终在线，以处理新到的查询请求。最后，有可能把计算下推至存储节点，而且通常这样做有利。这种执行策略被称为“把查询推向数据”，与“把数据拉向查询”相对，在 DBMS 领域已有充分认识。

一般把前两种做法称为“无服务器计算”，Snowflake 将其引入了云原生 DBMS [121]。其他供应商的云产品已经转向或正在转向无服务器环境。要有效利用这一模式，需要一个托管的多节点环境，采用多租户执行方案，把多个 DBMS 客户安排到同一节点或同一组节点上。

**讨论：** 云数据库的出现再次印证了“周而复始”。多节点共享磁盘 DBMS 是个老想法，过去往往行不通。然而，随着网络提速和系统迁往云端，它又流行起来。此外，20 世纪 70 年代，计算机体积大、价格高，分时服务很流行。云平台就是大规模的分时服务，所以几十年后，这一概念又回来了。企业正在把尽可能多的东西迁到云上，因此我们预计这种共享磁盘方式将主导 DBMS 架构。由此，我们预料无共享架构将来不会重新兴起。

云给 DBMS 带来了深远影响，促使它们彻底重构架构。计算从本地迁往云端，为企业提供了一个难得的机会，可以重构代码库，纠正历史上不当的技术决策。云环境还为供应商带来一些本地部署无法提供的好处。最重要的是，供应商可以跟踪所有客户的使用趋势，监测意外行为、性能下降和使用模式。此外，它们可以在不中断服务的情况下推送增量更新和代码补丁。

从商业角度看，开源 DBMS 面临的风险是，产品太受欢迎，反被大型云厂商拿去变现。Amazon 与 MongoDB [153] 和 Elasticsearch [101] 等独立软件供应商（ISV）之间的公开争执，就是知名的例子。

### 3.3 数据湖／湖仓

云平台促成的另一个趋势是，承载 OLAP 工作负载的架构从单体专用数据仓库转向以对象存储为后端的数据湖。在传统数据仓库中，组织将数据加载到 DBMS，由系统以专有格式存到受管存储中。供应商把自家的 DBMS 视为组织内一切数据相关事项的“把关人”。然而，过去十年里，许多组织（尤其是技术公司）并未采用这一模式。

在数据湖架构下，应用绕过传统上经由 DBMS 的路径，直接将文件上传到分布式对象存储 [167]。用户随后使用湖仓（lakehouse，由 data lake 和 data warehouse 合成）执行引擎，在积累的文件上执行查询和处理流水线 [93]。这些湖仓系统提供统一的基础设施，支持 SQL 和非 SQL 工作负载。非 SQL 支持很关键，过去十年已表明，数据科学家和机器学习从业者通常在基于 Python 的 notebook 中通过 Pandas 的 DataFrame API [159] 访问数据，而不是使用 SQL。已有多个项目借用 DBMS 方法来优化 DataFrame 处理，包括 Dask [181]、Polars [61]、Modin [177] 和 Bodo [198]。

应用将数据写入数据湖时采用开源的磁盘驻留文件格式 [203]，避免使用特定 DBMS 的专有文件格式，也不用低效的文本文件（如 CSV、JSON）。最流行的两种格式是 Twitter／Cloudera 的 Parquet [55] 和 Meta 的 ORC [53, 140]。两者都借鉴了早期列式存储研究中的技术，如 PAX [90]、压缩 [87]，以及将嵌套数据（JSON）拆解为列（shredding）[121, 161]。Apache Arrow [11] 是一种类似的二进制格式，用于在不同系统之间交换内存中的数据。用于读写这些格式的开源库让不同应用能创建其他系统可解析和使用的数据文件，从而促进跨服务和业务部门的数据共享。

**讨论：** 数据湖继承了 2010 年代初的“大数据”运动，那场运动在一定程度上由 MR 系统（第 2.1 节）和列式存储（第 3.1 节）的流行所推动。乍一看，数据湖对组织似乎是个糟糕的主意：允许任何应用把任意文件写入一个毫无治理的中央存储库，势必带来完整性、数据发现和版本管理问题 [167]。湖仓为这些环境提供了急需的控制能力，借助元数据、缓存和索引服务缓解许多问题 [93]。Delta Lake [92]、Iceberg [6] 和 Hudi [5] 等额外的中间件能跟踪新数据并支持事务性更新，让湖仓更像传统数据仓库。

数据湖给查询优化带来了新的挑战。DBMS 一直难以获得精确的数据统计信息，因此有时会选出不佳的查询计划 [154]。但在数据湖系统里，新摄取的数据文件可能完全没有统计信息。因此，在云端引入自适应查询处理策略势在必行，使 DBMS 能在执行期间根据观察到的数据特征动态修改查询计划 [97, 105, 163]。

主要云厂商如今都提供某种托管数据湖服务。由于对象存储支持的数据湖系统每 GB 成本远低于专有数据仓库，传统 OLAP 供应商（如 Teradata、Vertica）面对这种价格压力，扩展了各自的 DBMS，使其支持从对象存储读取数据。这个领域也有几款独立系统，包括 Databricks [105]、Dremio [21]、PrestoDB [63] 和 Trino [77]。

### 3.4 NewSQL 系统

2000 年代末，市场上已有多款分布式 NoSQL DBMS，旨在通过横向扩展来支持拥有大量并发用户的在线应用 [110]。但是，许多组织的应用无法放弃强事务要求，因此无法使用这些 NoSQL 系统。可当时的 RDBMS（尤其是开源系统）又无法原生扩展到多台机器。为应对这一问题，NewSQL 系统在 2010 年代初问世，试图在保持 SQL 支持的同时，为 OLTP 工作负载提供 NoSQL 系统的扩展能力 [95, 171]。换句话说，这些新系统力图达到 2000 年代 NoSQL DBMS 的扩展能力，同时保留 20 世纪 90 年代传统 DBMS 的关系模型和 ACID 事务。

NewSQL 系统主要有两类。第一类是内存 DBMS，包括 H-Store [144, 189]（商业化产品为 VoltDB [83]）、SingleStore [69]、Microsoft Hekaton [128] 和 HyPer [146]。其他初创公司的产品则包括面向磁盘的分布式 DBMS，例如 NuoDB [47] 和 Clustrix [17]。

**讨论：** NewSQL DBMS 的采用迄今尚未显著增长 [96]。反应平淡的原因是，当时已有的 DBMS 足够好用，组织不愿承担将已有应用迁往新技术的成本和风险。与更换 OLAP DBMS 相比，企业更不愿承担更换 OLTP DBMS 的风险。一旦 OLTP DBMS 故障，企业就无法执行创收所需的交易。相比之下，OLAP DBMS 故障可能只会给分析师或数据科学家带来暂时的不便。

NewSQL DBMS 还有其他限制，比如只支持标准 SQL 的一个子集，或多节点事务的性能不佳。有些 NewSQL 产品（如 Microsoft 的 Hekaton）只能作为传统 DBMS 的扩展使用，迫使较快的引擎使用较慢的 DBMS 的接口。

NewSQL 供应商还错误地预期，过去十年内存 DBMS 的采用规模会更大。闪存供应商在降低成本的同时，提高了存储密度和带宽，缩短了延迟。DRAM 成本较高，加上持久内存（如 Intel Optane）的溃败，意味着 SSD 仍将在 OLTP DBMS 中占主导地位。

NewSQL 之后涌现了一批新型的分布式事务型 SQL RDBMS，包括 TiDB [141]、CockroachDB [195]、PlanetScale [60]（基于分片中间件 Vitess [80]）和 YugabyteDB [86]。主要的 NoSQL 供应商尽管曾坚称事务没有必要，也在过去十年为其系统加上了事务。作出这一转变的知名 DBMS 包括 MongoDB、Cassandra 和 DynamoDB。这当然是因为客户提出了需求，表明事务确有必要。2012 年，Google 在 Spanner 中弃用最终一致性、改用真正的事务时，就把这点说得很明白 [119]。

### 3.5 硬件加速器

过去五十年，人们一直在寻找能以合理成本加速 DBMS 的硬件。它的潜力显而易见：为 DBMS 专门设计的硬件理应轻松胜过传统 CPU。

20 世纪 80 年代，供应商为加速 DBMS 制造了定制硬件，并以数据库机的名义销售 [107]。Britton-Lee 于 1981 年发布了第一款商业加速器产品（IDM/500）[192]。产品内有一个传统 CPU 和一个硬件加速器，后者分担一部分查询执行工作。这个加速器只覆盖了执行路径的一小部分，成本效益不佳。Teradata 推出了自己的数据库机，其中有用于给传输中的元组排序的网络硬件（Y-net [1]），但后来被纯软件方案取代 [85]。80 年代其他所有为加速 DBMS 定制硬件的尝试都失败了。

过去二十年，工作重点转为用通用硬件（FPGA、GPU）加速查询，摆脱为 DBMS 定制硬件的做法。这个想法颇具吸引力，供应商可以获得 DBMS 加速器的好处，又无须承担制造硬件的成本。

Netezza 是最早的一批基于 FPGA 的 DBMS 之一，20 世纪 90 年代末从 PostgreSQL 的分支起步。它用 FPGA 加速对磁盘驻留页的搜索，但最初无法搜索内存中的页。Netezza 在后续版本中解决了这一限制 [2]。Swarm64 曾尝试销售用于 PostgreSQL 的 FPGA 加速器，但在被收购之前就已转向无 FPGA 的纯软件架构 [91]。Vitesse 的 Deepgreen DB [81] 是现存唯一由独立软件供应商提供的、采用 FPGA 增强的 DBMS。

GPU 加速 DBMS 市场更活跃一些。著名的 GPU DBMS 包括 Kinetica [35]、Sqream [35]、Brytlyt [13] 和 HeavyDB [48]。如果数据装不进 GPU 内存，查询执行的瓶颈就在于将数据载入设备，使硬件的并行优势无从发挥。

**讨论：** 从以上分析可以得出几个结论。首先，这些系统都着眼于 OLAP 市场，且只面向 RDBMS，本节讨论基本不涉及数据模型。OLAP 工作负载还会继续大举迁往云端，但专用硬件不太可能得到采用，除非它由云厂商自行制造。

对大多数公司来说，专门为 DBMS 定制硬件并不划算。用通用硬件可以避开这个问题，但仍需解决如何将硬件集成到 DBMS 中。GPU DBMS 比 FPGA 系统多，是因为 GPU 已经有可用的支持库（例如 Nvidia CUDA [169]）。但由于规模经济，云上基于 CPU 的计算资源极为便宜。任何加速器的成功很可能局限在本地部署的数据库中，但这个市场的增长速度比不上云数据库。

即使有人能推出性能比现有技术高几个数量级的加速器，也只解决了产品获得采用、取得成功所需解决的一半问题。只做硬件的公司必须找到愿意让 DBMS 支持其加速器的人。如果加速器是 DBMS 的可选附件，采用率就会很低，因此 DBMS 供应商不愿投入工程时间来支持它。如果加速器是 DBMS 的关键组件，又没有供应商会把这么重要的部件交给外部公司开发。

只有在大型云厂商那里，定制硬件加速器才会成功。它们规模极大，足以使投入 5000 万至 1 亿美元研发定制硬件变得合理。它们还控制整个技术栈（硬件和软件），可以在关键位置集成硬件。Amazon 已经用 Redshift AQUA 加速器做到了这一点 [102]。Google BigQuery 也有用于内存内 shuffle 的定制组件 [89]。

尽管成功的机会不大，我们预计未来二十年这一领域仍会有很多尝试。

### 3.6 区块链数据库

截至撰写本文时，区块链作为一种数据库技术，热度正在消退。区块链是一种去中心化的日志结构数据库（即账本），用 Merkle 树的某种变体维护增量校验和。区块链借助这些增量校验和确保数据库的日志记录不可变，应用可以据此验证先前对数据库的更新没有被篡改。

区块链数据库的理想用例是无法信任任何人的点对点应用。更新数据库的顺序由谁决定，并无中心权威机构掌控。因此，区块链的实现使用拜占庭容错（BFT）提交协议，决定接下来将哪个事务应用到数据库。

目前，加密货币（Bitcoin）是区块链唯一的用例。此外，也有人尝试在区块链上构建可用的 DBMS，较知名的有 Fluree [25]、BigChainDB [12] 和 ResilientDB [136]。这些供应商（错误地）宣传说，区块链能提供早期 DBMS 无法实现的、更好的安全性和可审计性。

**讨论：** 在当今社会，我们不得不信任若干机构。卖房时，人们信任产权公司来经办交易。现实中无信任可言的应用只有暗网上的往来（如洗钱）。合法企业不愿为了使用区块链 DBMS 而支付约五个数量级的性能代价。如果组织之间相互信任，便可更高效地运行一个共享的分布式 DBMS，无须在区块链上浪费时间。据我们所知，所有主要加密货币交易所都使用传统 RDBMS 经营业务，而非依靠区块链系统。

区块链的支持者还提出了另一项毫无意义的主张，即通过点对点环境中的复制实现数据韧性。没有哪家明智的公司会依靠互联网上的随机参与者来备份关键业务数据库。

私有区块链 DBMS 或许存在一个（小型）市场。Amazon 在 2018 年发布的 Quantum Ledger Database（QLDB）[65] 提供与区块链相同的更新不可变、可验证保证，但它没有去中心化（即没有 BFT 提交协议）。Amazon 在找不到完全去中心化的区块链 DBMS 的有说服力的用例后，构建了 QLDB [108]。

### 3.7 小结

数据库系统几项主要技术发展所带来的要点如下：

- **列式系统：** 向列式存储的转变使 OLAP DBMS 的架构发生了根本变化。
- **云数据库：** 云颠覆了人们对如何构建可扩展 DBMS 的传统认识。除了嵌入式 DBMS，任何没有从云服务起步的产品都很可能失败。
- **数据湖／湖仓：** 基于云的对象存储配合开源格式，将成为未来十年 OLAP DBMS 的典型架构。
- **NewSQL 系统：** 这类系统利用了新想法，但尚未产生与列式 DBMS 和云 DBMS 同样的影响。它催生了支持更强 ACID 语义的新型分布式 DBMS，以抗衡 NoSQL 较弱的 BASE 保证。
- **硬件加速器：** 除主要云厂商外，我们看不到专用硬件的用例，不过初创公司还会继续尝试。
- **区块链数据库：** 一种在寻找应用的低效技术。历史表明，这不是开发系统的正确方式。

## 4. 临别的话

回顾过去二十年的数据库发展，我们有以下几点体会。遗憾的是，有些只是重申 2005 年那篇文章中的警示。

**永远别低估好营销对坏产品的价值。** 数据库市场竞争激烈，利润丰厚。竞争促使供应商宣称，其新技术能够解决各式各样的问题，让开发者的日子更好过。每个开发者都曾在数据库上吃过苦头，因此特别容易接受这类营销。即便当时已有更好的选择，较差的 DBMS 产品仍曾借助强势营销取得成功。Oracle 在 20 世纪 80 年代、MySQL 在 2000 年代、MongoDB 在 2010 年代都这么做过。这些系统早期赢得了足够多的用户，为它们偿还之前积累的工程债争取了时间。

**警惕大型非数据库供应商开发的 DBMS。** 过去十年数据库领域一个有趣的现象是，技术公司先在内部开发 DBMS，再将其作为开源项目发布。所有这些系统起初都是为一家技术公司量身打造的应用。随后，公司将 DBMS 作为开源项目发布（常交给 Apache 基金会管理），希望从外部用户那里获得“免费”的开发力量。

有时，这些系统来自有资源开发新系统的大公司。知名的例子包括 Meta（Hive [197]、Presto [63]、Cassandra [14]、RocksDB [68]）和 LinkedIn（Kafka [33]、Pinot [59]、Voldemort [82]）。另一些系统来自开发数据密集型产品的初创公司，这些公司觉得还得自己做一套 DBMS。最成功的例子是 10gen（MongoDB）和 PowerSet（HBase），但也有许多尝试失败了。

这种回避“不是自己发明的”软件的倾向，部分源于许多公司的晋升制度偏爱打造新内部系统的工程师，即使已有工具足以应付。这种激励的扭曲让许多缺乏 DBMS 工程经验的团队也着手构建新系统。一家公司刚把此类系统开源时，应当谨慎看待，因为它们几乎总是不成熟的技术。

**别忽视开箱体验。** 许多非关系 DBMS 的显著卖点之一，就是比 RDBMS 有更好的“开箱”体验。大多数 SQL 系统要求先创建数据库，然后定义表，才能加载数据。这就是数据科学家用 Python notebook 快速分析数据文件的原因。因此，每款 DBMS 都应让用户能够轻松地就地处理本地和云存储中的文件。DuckDB 日渐流行，部分原因就在于它很好地做到了这一点。

供应商还应考虑客户使用数据库时免不了遇到的其他挑战，包括物理设计、配置参数调优、模式设计和查询调优。我们中的一位把这种亟需的系统称为“自动驾驶”DBMS [173]。

**开发者需要直接查询数据库。** 过去二十年开发的大多数 OLTP 应用主要经由抽象层与数据库交互，例如端点 API（如 REST、GraphQL）或对象关系映射（ORM）库。这些层将应用的高层请求翻译成数据库查询。ORM 还会自动处理维护任务，例如模式迁移。有人可能会说，既然 OLTP 开发者从不在应用中直接写 SQL，而且这些层屏蔽了数据模型，那么 DBMS 用的是什么数据模型并不重要。

ORM 是快速制作原型的重要工具。但为了能与多种 DBMS 互操作，它们经常牺牲把逻辑下推到 DBMS 的能力。开发者最终还是要亲自编写数据库查询，替换自动生成的低质量查询。这就是为什么选用支持 SQL 的 RDBMS 更好。

**AI／ML 将对 DBMS 产生重大影响。** DBMS 应当如何与现代 AI／ML 工具交互，近来成了一个关键问题，大语言模型（如 ChatGPT）的出现尤为突出。尽管这个领域变化很快，我们还是谈几点初步看法。

大语言模型在把自然语言（NL）转换成查询代码（如 SQL）方面取得进展 [133]，因而用自然语言查询数据库再度兴起。甚至有人提出，这类由 AI 驱动的查询接口会淘汰 SQL。自然语言接口是早在 20 世纪 70 年代就有人研究的老课题 [139]，以往效果较差，因此很少得到广泛使用 [88]。我们承认 LLM 完成这项任务的效果令人印象深刻，但也提醒那些认为自然语言将取代 SQL 的人。没有人会用自然语言编写 OLTP 应用，因为大多数应用使用 ORM 生成查询。对 OLAP 数据库，自然语言可能有助于为探索性分析构建初始查询。不过，应将这些查询交给类似仪表盘的工具进一步调整，因为英语和其他自然语言充满歧义和不精确之处。

企业不太愿意依赖当前的 LLM 技术作内部决策，涉及财务数据时尤其如此。最大的问题是，人无法得到对 LLM 输出的解释。其次，LLM 系统需要的训练数据比“传统”机器学习系统（如随机森林、贝叶斯模型）更多。公司通常无法把为这些模型制作训练数据的工作外包给缺乏相应技能的人。出于这些原因，企业将谨慎而缓慢地在自己的数据上采用 LLM。

最后，近来有相当多的研究用 AI／ML 来优化 DBMS [174]，例如采用机器学习的查询优化器 [152, 156]、配置调优器 [200, 204] 和访问方法 [151, 193]。这些机器学习辅助的优化是提高 DBMS 性能的有力工具，但高质量的系统工程仍不可或缺。

## 5. 结论

我们预计，未来几十年数据库还会周而复始。又会有一批开发者宣称，SQL 和关系模型无法满足新兴应用领域的需求。于是人们会提出新的查询语言和数据模型来解决这些问题。探索 DBMS 的新想法和新概念极有价值（SQL 的新功能正是由此而来）。数据库研究界和市场也因此更有韧性。不过，我们预计这些新数据模型不会取代关系模型。

另一个值得关注的问题是，新项目反复实现一些没有新意、却是 DBMS 达到生产可用水平所必需的组件（如配置处理器、解析器和缓冲池），白费了许多工夫。为加快下一代 DBMS 的发展，社区应促进可复用开源组件和服务的开发 [112, 176]。已有一些工作朝这一目标努力，包括文件格式（见第 3.3 节）、查询优化（如 Calcite [104]、Orca [186]）和执行引擎（如 DataFusion [18]、Velox [175]）。我们认为，数据库社区应努力为 DBMS 内部组件建立类似 POSIX 的标准，以加快实现互操作。

我们提醒开发者从历史中学习。换句话说，要站在先行者的肩膀上，别踩在他们的脚趾上。再过二十年，我们中的一位很可能还活着，且已获保释，所以完全期待在 2044 年为本文写一篇续篇。

## 参考文献

- [1] TeraData Forums. <https://downloads.teradata.com/forum/database/what-is-the-difference-between-a-ynet-and-bynet>, September 2011.
- [2] Netezza TwinFin Architecture. <https://www.iexpertify.com/learn/netezza-twinfin-architecture/#.YYq5_S1h17Y>, April 2020.
- [3] Graph processing with sql server and azure sql database. <https://docs.microsoft.com/en-us/sql/relational-databases/graphs/sql-graph-overview>, 2021.
- [4] Georaster in oracle database. <https://www.oracle.com/a/tech/docs/georaster-2021.pdf>, mar 2021.
- [5] Apache Hudi. <https://hudi.apache.org/>, 2023.
- [6] Apache Iceberg. <https://iceberg.apache.org/>, 2023.
- [7] Oracle introduces integrated vector database to augment generative ai and dramatically increase developer productivity. <https://www.oracle.com/news/announcement/ocw-integrated-vector-database-augments-generative-ai-2023-09-19/>, sep 2023.
- [8] Introducing vector search on rockset. <https://rockset.com/blog/introducing-vector-search-on-rockset/>, apr 2023.
- [9] Aerospike AQL. <https://docs.aerospike.com/tools/aql>, 2024.
- [10] Apache AGE. <https://age.apache.org>, 2024.
- [11] Apache Arrow. <https://arrow.apache.org>, 2024.
- [12] BigchainDB. <https://www.bigchaindb.com/>, 2024.
- [13] Brytlyt. <https://brytlyt.io/>, 2024.
- [14] Apache Cassandra. <https://cassandra.apache.org>, 2024.
- [15] The Cassandra Query Language (CQL). <https://cassandra.apache.org/doc/latest/cassandra/cql/>, 2024.
- [16] ChatGPT Plugins. <https://openai.com/blog/chatgpt-plugins>, March 2024.
- [17] Clustrix. <https://clustrix.com>, 2024.
- [18] Apache Arrow DataFusion. <https://arrow.apache.org/datafusion/>, 2024.
- [19] Microsoft DiskANN. <https://github.com/microsoft/DiskANN>, 2024.
- [20] Django Haystack. <https://django-haystack.readthedocs.io>, 2024.
- [21] Dremio. <https://dremio.com/>, 2024.
- [22] Apache drill. <https://drill.apache.org>, 2024.
- [23] Elasticsearch. <https://www.elastic.co>, 2024.
- [24] FAISS – Facebook AI Similarity Search. <https://ai.facebook.com/tools/faiss/>, 2024.
- [25] Fluree. <https://flur.ee/>, 2024.
- [26] Apache Giraph. <https://giraph.apache.org>, 2024.
- [27] Graphlab. <https://en.wikipedia.org/wiki/GraphLab>, 2024.
- [28] Apache Hbase. <https://hbase.apache.org>, 2024.
- [29] The hdf5 library & file format. <https://www.hdfgroup.org/solutions/hdf5>, 2024.
- [30] Apache Hive. <https://hive.apache.org>, 2024.
- [31] Informix extensions and datablade modules. <https://www.ibm.com/docs/en/informix-servers/12.10?topic=informix-extensions-datablade-modules>, 2024.
- [32] Janusgraph. <https://janusgraph.org/>, 2024.
- [33] Apache Kafka. <https://kafka.apache.org/>, 2024.
- [34] kdb+. <https://kx.com/>, 2024.
- [35] Kinetica. <https://www.kinetica.com/>, 2024.
- [36] LangChain. <https://langchain.com>, 2024.
- [37] LevelDB. <https://github.com/google/leveldb>, 2024.
- [38] Apache Lucene. <https://lucene.apache.org>, 2024.
- [39] Malloy - Experimental Language. <https://github.com/looker-open-source/malloy>, 2024.
- [40] Milvus. <https://milvus.io/>, 2024.
- [41] MongoDB. <https://mongodb.com>, 2024.
- [42] Mongodb – querying with sql. <https://docs.mongodb.com/datalake/admin/query-with-sql/>, 2024.
- [43] MySQL – InnoDB Full-Text Indexes. <https://dev.mysql.com/doc/refman/8.0/en/innodb-fulltext-index.html>, 2024.
- [44] Neo4j. <https://neo4j.com/>, 2024.
- [45] Amazon Neptune. <https://aws.amazon.com/neptune/>, 2024.
- [46] Network Common Data Form (NetCDF). <https://www.unidata.ucar.edu/software/netcdf/>, 2024.
- [47] Nuodb. <https://nuodb.com>, 2024.
- [48] Heavydb. <https://www.heavy.ai>, 2024.
- [49] openCypher. <https://opencypher.org>, 2024.
- [50] Oracle graph database. <https://www.oracle.com/database/graph/>, 2024.
- [51] PGQL – Property Graph Query Language. <https://pgql-lang.org/>, 2024.
- [52] Oracle Text. <https://www.oracle.com/database/technologies/datawarehouse-bigdata/text.html>, 2024.
- [53] Apache ORC. <https://orc.apache.org/>, 2024.
- [54] Paradigm4 platform overview. <https://www.paradigm4.com/technology/scidb-platform-overview/>, 2024.
- [55] Apache Parquet. <https://parquet.apache.org/>, 2024.
- [56] Partiql – sql-compatible access to relational, semi-structured, and nested data. <https://partiql.org/>, 2024.
- [57] Apache Phoenix. <https://phoenix.apache.org>, 2024.
- [58] Pinecone. <https://www.pinecone.io/>, 2024.
- [59] Apache Pinot. <https://pinot.apache.org/>, 2024.
- [60] PlanetScale. <https://planetscale.com/>, 2024.
- [61] Polars. <https://www.pola.rs>, 2024.
- [62] PostgreSQL – Full Text Search. <https://www.postgresql.org/docs/current/textsearch.html>, 2024.
- [63] PrestoDB. <https://prestodb.io/>, 2024.
- [64] PRQL – A Proposal for a Better SQL. <https://prql-lang.org/>, 2024.
- [65] Amazon Quantum Ledger Database (QLDB). <https://aws.amazon.com/qldb/>, 2024.
- [66] The rasdaman raster array database. <http://www.rasdaman.org>, 2024.
- [67] Redis. <https://redis.io/>, 2024.
- [68] RocksDB. <https://rocksdb.org>, 2024.
- [69] Singestore. <https://www.singlestore.com/>, 2024.
- [70] Apache Solr. <https://solr.apache.org/>, 2024.
- [71] SQLite. <https://www.sqlite.org>, 2024.
- [72] Sql++ – the next-generation query language for managing json data. <https://www.couchbase.com/sqlplusplus>, 2024.
- [73] Teradata – creating an array data type. <https://docs.teradata.com/r/S0Fw2AVH8ff3MDA0wDOHlQ/un3kj~t3qMDO66LF4YXuiw>, 2024.
- [74] Tigergraph. <https://www.tigergraph.com/>, 2024.
- [75] Tigergraph – gsql. <https://www.tigergraph.com/gsql/>, 2024.
- [76] Tiledb. <https://tiledb.com>, 2024.
- [77] Trino. <https://trino.io/>, 2024.
- [78] Turi. <http://turi.com/>, 2024.
- [79] Vespa. <https://vespa.ai/>, 2024.
- [80] Vitess. <https://vitess.io>, 2024.
- [81] Vitesse Deepgreen DB. <https://www.vitessedata.com/products/deepgreen-db/>, 2024.
- [82] Project Voldemort. <https://www.project-voldemort.com>, 2024.
- [83] Voltdb. <https://www.voltactivedata.com/>, 2024.
- [84] Weaviate. <https://weaviate.io>, 2024.
- [85] Dbc 1012. <https://en.wikipedia.org/wiki/DBC_1012>, 2024.
- [86] YugabyteDB. <https://www.yugabyte.com/>, 2024.
- [87] D. J. Abadi. Query Execution in Column-Oriented Database Systems. PhD thesis, MIT, 2008.
- [88] K. Affolter, K. Stockinger, and A. Bernstein. A comparative survey of recent natural language interfaces for databases. VLDB J., 28(5):793–819, 2019. doi: 10.1007/s00778-019-00567-8.
- [89] H. Ahmadi. In-memory query execution in google bigquery. <https://cloud.google.com/blog/products/bigquery/in-memory-query-execution-in-google-bigquery>, Aug 2016.
- [90] A. Ailamaki, D. J. DeWitt, M. D. Hill, and M. Skounakis. Weaving relations for cache performance. In VLDB, volume 1, pages 169–180, 2001.
- [91] G. Anadiotis. Open source postgresql on steroids: Swarm64 database acceleration software for performance improvement and analytics. <https://www.zdnet.com/article/open-source-postgresql-on-steroids-swarm64-database-acceleration-software-for-performance-improvement-and-analytics/>, apr 2023.
- [92] M. Armbrust, T. Das, L. Sun, B. Yavuz, S. Zhu, M. Murthy, J. Torres, H. van Hovell, A. Ionescu, A. Łuszczak, et al. Delta lake: high-performance acid table storage over cloud object stores. Proceedings of the VLDB Endowment, 13(12):3411–3424, 2020.
- [93] M. Armbrust, A. Ghodsi, R. Xin, and M. Zaharia. Lakehouse: a new generation of open platforms that unify data warehousing and advanced analytics. In Proceedings of CIDR, page 8, 2021.
- [94] N. Armenatzoglou, S. Basu, N. Bhanoori, M. Cai, N. Chainani, K. Chinta, V. Govindaraju, T. J. Green, M. Gupta, S. Hillig, E. Hotinger, Y. Leshinksy, J. Liang, M. McCreedy, F. Nagel, I. Pandis, P. Parchas, R. Pathak, O. Polychroniou, F. Rahman, G. Saxena, G. Soundararajan, S. Subramanian, and D. Terry. Amazon redshift re-invented. In Proceedings of the 2022 International Conference on Management of Data, SIGMOD ’22, pages 2205–2217, 2022. doi: 10.1145/3514221.3526045.
- [95] M. Aslett. How will the database incumbents respond to NoSQL and NewSQL? The 451 Group, April 2011.
- [96] M. Aslett. Ten years of NewSQL: Back to the future of distributed relational databases. The 451 Group, June 2021.
- [97] S. Babu and P. Bizarro. Adaptive query processing in the looking glass. In CIDR, pages 238–249, January 2005.
- [98] D. F. Bacon, N. Bales, N. Bruno, B. F. Cooper, A. Dickinson, A. Fikes, C. Fraser, A. Gubarev, M. Joshi, E. Kogan, A. Lloyd, S. Melnik, R. Rao, D. Shue, C. Taylor, M. van der Holst, and D. Woodford. Spanner: Becoming a sql system. In Proceedings of the 2017 ACM International Conference on Management of Data, SIGMOD ’17, pages 331–343, 2017. doi: 10.1145/3035918.3056103.
- [99] J. Baker, C. Bond, J. C. Corbett, J. Furman, A. Khorlin, J. Larson, J.-M. Leon, Y. Li, A. Lloyd, and V. Yushprakh. Megastore: Providing scalable, highly available storage for interactive services. In Proceedings of the Conference on Innovative Data system Research (CIDR), pages 223–234, 2011.
- [100] N. Bakibayev, D. Olteanu, and J. Závodný. Fdb: A query engine for factorised relational databases. Proc. VLDB Endow., 5(11):1232–1243, jul 2012. doi: 10.14778/2350229.2350242.
- [101] S. Banon. Amazon: NOT OK - why we had to change Elastic licensing. <https://www.elastic.co/blog/why-license-change-aws>, jan 2021.
- [102] J. Barr. AQUA (Advanced Query Accelerator) – A Speed Boost for Your Amazon Redshift Queries. <https://aws.amazon.com/blogs/aws/new-aqua-advanced-query-accelerator-for-amazon-redshift/>, Apr 2021.
- [103] P. Baumann. A database array algebra for spatio-temporal data and beyond. In Next Generation Information Technologies and Systems, 4th International Workshop, NGITS’99, volume 1649 of Lecture Notes in Computer Science, pages 76–93, 1999. doi: 10.1007/3-540-48521-X_7.
- [104] E. Begoli, J. Camacho-Rodríguez, J. Hyde, M. J. Mior, and D. Lemire. Apache calcite: A foundational framework for optimized query processing over heterogeneous data sources. In Proceedings of the 2018 International Conference on Management of Data, SIGMOD ’18, pages 221–230, 2018. doi: 10.1145/3183713.3190662.
- [105] A. Behm, S. Palkar, U. Agarwal, T. Armstrong, D. Cashman, A. Dave, T. Greenstein, S. Hovsepian, R. Johnson, A. SaiKrishnan, P. Leventis, A. Luszczak, P. Menon, M. Mokhtar, G. Pang, S. Paranjpye, G. Rahn, B. Samwel, T. van Bussel, H. van Hovell, M. Xue, R. Xin, and M. Zaharia. Photon: A fast query engine for lakehouse systems. In Proceedings of the 2022 International Conference on Management of Data, SIGMOD ’22, pages 2326–2339, 2022. doi: 10.1145/3514221.3526054.
- [106] P. A. Boncz, M. Zukowski, and N. Nes. Monetdb/x100: Hyper-pipelining query execution. In CIDR, pages 225–237, 2005.
- [107] H. Boral and D. J. DeWitt. Database machines: An idea whose time passed? A critique of the future of database machines. pages 166–187, 1983. doi: 10.1007/978-3-642-69419-6_10.（译注：原刊印作 `10.1007/978-3-642-69419-6\_10`。）
- [108] T. Bray. AWS and Blockchain. <https://www.tbray.org/ongoing/When/202x/2022/11/19/AWS-Blockchain>, nov 2019.
- [109] P. Carbone, A. Katsifodimos, S. Ewen, V. Markl, S. Haridi, and K. Tzoumas. Apache flink: Stream and batch processing in a single engine. The Bulletin of the Technical Committee on Data Engineering, 38(4), 2015.
- [110] R. Cattell. Scalable sql and nosql data stores. SIGMOD Rec., 39:12–27, 2011.
- [111] F. Chang, J. Dean, S. Ghemawat, W. C. Hsieh, D. A. Wallach, M. Burrows, T. Chandra, A. Fikes, and R. E. Gruber. Bigtable: A distributed storage system for structured data. In Proceedings of the USENIX Symposium on Operating Systems Design and Implementation, OSDI ’06, pages 205–218, 2006.
- [112] S. Chaudhuri and G. Weikum. Rethinking database system architecture: Towards a self-tuning risc-style database system. In VLDB 2000, Proceedings of 26th International Conference on Very Large Data Bases, pages 1–10, 2000.
- [113] C. Chin. The rise and fall of the olap cube. <https://www.holistics.io/blog/the-rise-and-fall-of-the-olap-cube/>, January 2020.
- [114] M. Chock, A. F. Cardenas, and A. Klinger. Database structure and manipulation capabilities of a picture database management system (picdms). IEEE Transactions on Pattern Analysis and Machine Intelligence, PAMI-6(4):484–492, 1984. doi: 10.1109/TPAMI.1984.4767553.
- [115] E. F. Codd. A relational model of data for large shared data banks. Commun. ACM, 13(6):377–387, jun 1970. doi: 10.1145/362384.362685.
- [116] E. F. Codd. Further normalization of the data base relational model. Research Report / RJ / IBM / San Jose, California, RJ909, 1971.
- [117] W. W. W. Consortium. Overview of sgml resources. <https://www.w3.org/MarkUp/SGML/>, 2004.
- [118] W. W. W. Consortium. Extensible Markup Language (XML). <https://www.w3.org/XML/>, 2016.
- [119] J. C. Corbett, J. Dean, M. Epstein, A. Fikes, C. Frost, J. Furman, S. Ghemawat, A. Gubarev, C. Heiser, P. Hochschild, W. Hsieh, S. Kanthak, E. Kogan, H. Li, A. Lloyd, S. Melnik, D. Mwaura, D. Nagle, S. Quinlan, R. Rao, L. Rolig, M. S. Yasushi Saito, C. Taylor, R. Wang, and D. Woodford. Spanner: Google’s Globally-Distributed Database. In OSDI, 2012.
- [120] A. Crotty, V. Leis, and A. Pavlo. Are you sure you want to use MMAP in your database management system? In Conference on Innovative Data Systems Research. www.cidrdb.org, 2022.
- [121] B. Dageville, T. Cruanes, M. Zukowski, V. Antonov, A. Avanes, J. Bock, J. Claybaugh, D. Engovatov, M. Hentschel, J. Huang, A. W. Lee, A. Motivala, A. Q. Munir, S. Pelley, P. Povinec, G. Rahn, S. Triantafyllis, and P. Unterbrunner. The snowflake elastic data warehouse. In Proceedings of the 2016 International Conference on Management of Data, SIGMOD ’16, pages 215–226, 2016. doi: 10.1145/2882903.2903741.
- [122] J. Dean and S. Ghemawat. MapReduce: Simplified data processing on large clusters. In 6th Symposium on Operating Systems Design & Implementation (OSDI 04). USENIX Association, Dec. 2004.
- [123] J. Dean and S. Ghemawat. Mapreduce: A flexible data processing tool. Commun. ACM, 53(1):72–77, Jan. 2010.
- [124] A. Dearmer. Storing apache hadoop data on the cloud - hdfs vs. s3. <https://www.xplenty.com/blog/storing-apache-hadoop-data-cloud-hdfs-vs-s3/>, November 2019.
- [125] G. DeCandia, D. Hastorun, M. Jampani, G. Kakulapati, A. Lakshman, A. Pilchin, S. Sivasubramanian, P. Vosshall, and W. Vogels. Dynamo: Amazon’s highly available key-value store. SIGOPS Oper. Syst. Rev., 41(6):205–220, oct 2007.
- [126] A. Deutsch, N. Francis, A. Green, K. Hare, B. Li, L. Libkin, T. Lindaaker, V. Marsault, W. Martens, J. Michels, F. Murlak, S. Plantikow, P. Selmer, O. van Rest, H. Voigt, D. Vrgoč, M. Wu, and F. Zemke. Graph pattern matching in gql and sql/pgq. In Proceedings of the 2022 International Conference on Management of Data, SIGMOD ’22, pages 2246–2258, 2022. doi: 10.1145/3514221.3526057.
- [127] D. DeWitt and J. Gray. Parallel database systems: The future of high performance database systems. Commun. ACM, 35(6): 85–98, jun 1992. doi: 10.1145/129888.129894.
- [128] C. Diaconu, C. Freedman, E. Ismert, P. Larson, P. Mittal, R. Stonecipher, N. Verma, and M. Zwilling. Hekaton: SQL server’s memory-optimized OLTP engine. In Proceedings of the ACM SIGMOD International Conference on Management of Data, pages 1243–1254, 2013. doi: 10.1145/2463676.2463710.
- [129] M. Elhemali, N. Gallagher, N. Gordon, J. Idziorek, R. Krog, C. Lazier, E. Mo, A. Mritunjai, S. Perianayagam, T. Rath, S. Sivasubramanian, J. C. S. III, S. Sosothikul, D. Terry, and A. Vig. Amazon DynamoDB: A scalable, predictably performant, and fully managed NoSQL database service. In USENIX Annual Technical Conference, pages 1037–1048, July 2022.
- [130] J. Fan, A. G. S. Raj, and J. M. Patel. The case against specialized graph analytics engines. In Seventh Biennial Conference on Innovative Data Systems Research, CIDR, 2015.
- [131] B. Fitzpatrick. Distributed caching with memcached. Linux J., 2004(124):5, aug 2004. ISSN 1075–3583.
- [132] M. Freitag, M. Bandle, T. Schmidt, A. Kemper, and T. Neumann. Adopting worst-case optimal joins in relational database systems. Proc. VLDB Endow., 13(12):1891–1904, jul 2020. doi: 10.14778/3407790.3407797.
- [133] H. Fu, C. Liu, B. Wu, F. Li, J. Tan, and J. Sun. Catsql: Towards real world natural language to sql applications. Proc. VLDB Endow., 16(6):1534–1547, feb 2023. doi: 10.14778/3583140.3583165.
- [134] S. Ghemawat, H. Gobioff, and S.-T. Leung. The google file system. SIGOPS Oper. Syst. Rev., 37(5):29–43, oct 2003. ISSN 0163-5980. doi: 10.1145/1165389.945450.
- [135] J. Gray, A. Bosworth, A. Layman, and H. Pirahesh. Data cube: A relational aggregation operator generalizing group-by, cross-tab, and sub-total. In Proceedings of the International Conference on Data Engineering, pages 152–159, 1996. doi: 10.1109/ICDE.1996.492099.
- [136] S. Gupta, S. Rahnama, J. Hellings, and M. Sadoghi. Resilientdb: Global scale resilient blockchain fabric. Proc. VLDB Endow., 13(6):868–883, 2020. doi: 10.14778/3380750.3380757.
- [137] E. Hanson and A. Comet. Why Your Vector Database Should Not be a Vector Database. <https://www.singlestore.com/blog/why-your-vector-database-should-not-be-a-vector-database/>, April 2023.
- [138] G. Harrison. How WiredTiger Revolutionized MongoDB. <https://www.dbta.com/Columns/MongoDB-Matters/How-WiredTiger-Revolutionized-MongoDB-145510.aspx>, mar 2021.
- [139] G. G. Hendrix, E. D. Sacerdoti, D. Sagalowicz, and J. Slocum. Developing a natural language interface to complex data. ACM Trans. Database Syst., 3(2):105–147, jun 1978. doi: 10.1145/320251.320253.
- [140] Y. Huai, A. Chauhan, A. Gates, G. Hagleitner, E. N. Hanson, O. O’Malley, J. Pandey, Y. Yuan, R. Lee, and X. Zhang. Major technical advancements in apache hive. In Proceedings of the 2014 ACM SIGMOD international conference on Management of data, pages 1235–1246, 2014.
- [141] D. Huang, Q. Liu, Q. Cui, Z. Fang, X. Ma, F. Xu, L. Shen, L. Tang, Y. Zhou, M. Huang, W. Wei, C. Liu, J. Zhang, J. Li, X. Wu, L. Song, R. Sun, S. Yu, L. Zhao, N. Cameron, L. Pei, and X. Tang. Tidb: A raft-based htap database. Proc. VLDB Endow., 13(12):3072–3084, aug 2020. doi: 10.14778/3415478.3415535.
- [142] K. E. Iverson. A Programming Language. John Wiley & Sons, Inc., 1962. ISBN 0471430145.
- [143] A. Jindal, S. Madden, M. Castellanos, and M. Hsu. Graph analytics using vertica relational database. In 2015 IEEE International Conference on Big Data, pages 1191–1200, 2015.
- [144] R. Kallman, H. Kimura, J. Natkins, A. Pavlo, A. Rasin, S. Zdonik, E. P. C. Jones, S. Madden, M. Stonebraker, Y. Zhang, J. Hugg, and D. J. Abadi. H-store: A high-performance, distributed main memory transaction processing system. Proc. VLDB Endow., 1(2):1496–1499, aug 2008. doi: 10.14778/1454159.1454211.
- [145] A. Kane. pgvector. <https://github.com/pgvector/pgvector>, 2024.
- [146] A. Kemper and T. Neumann. Hyper: A hybrid oltp&olap main memory database system based on virtual memory snapshots. In Proceedings of the 27th International Conference on Data Engineering, pages 195–206. IEEE Computer Society, 2011. doi: 10.1109/ICDE.2011.5767867.
- [147] T. Kersten, V. Leis, A. Kemper, T. Neumann, A. Pavlo, and P. Boncz. Everything you always wanted to know about compiled and vectorized queries but were afraid to ask. Proc. VLDB Endow., 11(13):2209–2222, jan 2019. doi: 10.14778/3275366.3284966.
- [148] R. Kimball. The Data Warehouse Toolkit: Practical Techniques for Building Dimensional Data Warehouses. John Wiley, 1996.
- [149] R. Kimball and K. Strehlo. Why decision support fails and how to fix it. SIGMOD Rec., 24(3):92–97, 1995.
- [150] M. Kornacker, A. Behm, V. Bittorf, T. Bobrovytsky, C. Ching, A. Choi, J. Erickson, M. Grund, D. Hecht, M. Jacobs, I. Joshi, L. Kuff, D. Kumar, A. Leblang, N. Li, I. Pandis, H. Robinson, D. Rorke, S. Rus, J. Russell, D. Tsirogiannis, S. Wanderman-Milne, and M. Yoder. Impala: A modern, open-source sql engine for hadoop. In CIDR, 2015.
- [151] T. Kraska, A. Beutel, E. H. Chi, J. Dean, and N. Polyzotis. The case for learned index structures. In Proceedings of the 2018 International Conference on Management of Data, SIGMOD ’18, pages 489–504, 2018. doi: 10.1145/3183713.3196909.
- [152] S. Krishnan, Z. Yang, K. Goldberg, J. Hellerstein, and I. Stoica. Learning to optimize join queries with deep reinforcement learning, 2018. URL <https://arxiv.org/abs/1808.03196>.
- [153] F. Lardinois. Aws gives open source the middle finger. <https://techcrunch.com/2019/01/09/aws-gives-open-source-the-middle-finger/>, jan 2019.
- [154] V. Leis, A. Gubichev, A. Mirchev, P. A. Boncz, A. Kemper, and T. Neumann. How good are query optimizers, really? Proc. VLDB Endow., 9(3):204–215, 2015. doi: 10.14778/2850583.2850594.
- [155] D. Maier and B. Vance. A call to order. In Proceedings of the Twelfth ACM SIGACT-SIGMOD-SIGART Symposium on Principles of Database Systems, pages 1–16, 1993. doi: 10.1145/153850.153851.
- [156] R. Marcus, P. Negi, H. Mao, N. Tatbul, M. Alizadeh, and T. Kraska. Bao: Making learned query optimization practical. In Proceedings of the 2021 International Conference on Management of Data, SIGMOD ’21, pages 1275–1288, 2021. doi: 10.1145/3448016.3452838.
- [157] D. McDiarmid. Vector search with clickhouse. <https://clickhouse.com/blog/vector-search-clickhouse-p2>, May 2023.
- [158] C. McDonnell. The graph-relational database, defined. <https://www.edgedb.com/blog/the-graph-relational-database-defined>, March 2022.
- [159] W. McKinney et al. Data structures for statistical computing in python. In Proceedings of the 9th Python in Science Conference, volume 445, pages 51–56, 2010.
- [160] F. McSherry. Scalability! but at what cost? <http://www.frankmcsherry.org/graph/scalability/cost/2015/01/15/COST.html>, January 2015.
- [161] S. Melnik, A. Gubarev, J. J. Long, G. Romer, S. Shivakumar, M. Tolton, and T. Vassilakis. Dremel: Interactive analysis of web-scale datasets. Proc. VLDB Endow., 3(12):330–339, sep 2010. ISSN 2150-8097. doi: 10.14778/1920841.1920886.
- [162] S. Melnik, A. Gubarev, J. J. Long, G. Romer, S. Shivakumar, M. Tolton, T. Vassilakis, H. Ahmadi, D. Delorey, S. Min, M. Pasumansky, and J. Shute. Dremel: A decade of interactive sql analysis at web scale. Proc. VLDB Endow., 13(12):3461–3472, aug 2020. ISSN 2150-8097. doi: 10.14778/3415478.3415568.
- [163] P. Menon, A. Ngom, T. C. Mowry, A. Pavlo, and L. Ma. Permutable compiled queries: Dynamically adapting compiled queries without recompiling. Proc. VLDB Endow., 14(2):101–113, 2020. doi: 10.14778/3425879.3425882.
- [164] C. Metz. Google search index splits with mapreduce. <https://www.theregister.com/2010/09/09/google_caffeine_explained/>, September 2010.
- [165] J. Michels, K. Hare, K. Kulkarni, C. Zuzarte, Z. H. Liu, B. Hammerschmidt, and F. Zemke. The new and improved sql: 2016 standard. SIGMOD Rec., 47(2):51–60, dec 2018. doi: 10.1145/3299887.3299897.
- [166] D. Misev and P. Baumann. Sql support for multidimensional arrays. Technical Report 34, Jacobs University, July 2017. URL <https://nbn-resolving.org/urn:nbn:de:gbv:579-opus-1007237>.
- [167] F. Nargesian, E. Zhu, R. J. Miller, K. Q. Pu, and P. C. Arocena. Data lake management: Challenges and opportunities. Proc. VLDB Endow., 12(12):1986–1989, aug 2019. doi: 10.14778/3352063.3352116.
- [168] H. Q. Ngo, C. Ré, and A. Rudra. Skew strikes back: New developments in the theory of join algorithms. SIGMOD Rec., 42(4):5–16, feb 2014. doi: 10.1145/2590989.2590991.
- [169] NVIDIA, P. Vingelmann, and F. H. Fitzek. Cuda toolkit. <https://developer.nvidia.com/cuda-toolkit>, 2020.
- [170] M. A. Olson, K. Bostic, and M. I. Seltzer. Berkeley DB. In Proceedings of the FREENIX Track: 1999 USENIX Annual Technical Conference, pages 183–191, 1999.
- [171] A. Pavlo and M. Aslett. What’s really new with newsql? SIGMOD Record, 45(2):45–55, Sep 2016.
- [172] A. Pavlo, E. Paulson, A. Rasin, D. J. Abadi, D. J. DeWitt, S. Madden, and M. Stonebraker. A comparison of approaches to large-scale data analysis. In Proceedings of the ACM SIGMOD International Conference on Management of Data, pages 165–178, 2009.
- [173] A. Pavlo, G. Angulo, J. Arulraj, H. Lin, J. Lin, L. Ma, P. Menon, T. Mowry, M. Perron, I. Quah, S. Santurkar, A. Tomasic, S. Toor, D. V. Aken, Z. Wang, Y. Wu, R. Xian, and T. Zhang. Self-driving database management systems. In CIDR 2017, Conference on Innovative Data Systems Research, 2017.
- [174] A. Pavlo, M. Butrovich, A. Joshi, L. Ma, P. Menon, D. V. Aken, L. Lee, and R. Salakhutdinov. External vs. internal: An essay on machine learning agents for autonomous database management systems. IEEE Data Eng. Bull., 42(2):32–46, 2019.
- [175] P. Pedreira, O. Erling, M. Basmanova, K. Wilfong, L. Sakka, K. Pai, W. He, and B. Chattopadhyay. Velox: Meta’s unified execution engine. Proc. VLDB Endow., 15(12):3372–3384, aug 2022. doi: 10.14778/3554821.3554829.
- [176] P. Pedreira, O. Erling, K. Karanasos, S. Schneider, W. McKinney, S. R. Valluri, M. Zait, and J. Nadeau. The composable data management system manifesto. Proc. VLDB Endow., 16(10):2679–2685, jun 2023. doi: 10.14778/3603581.3603604.
- [177] D. Petersohn, S. Macke, D. Xin, W. Ma, D. Lee, X. Mo, J. E. Gonzalez, J. M. Hellerstein, A. D. Joseph, and A. Parameswaran. Towards scalable dataframe systems. Proc. VLDB Endow., 13(12):2033–2046, jul 2020. doi: 10.14778/3407790.3407807.
- [178] D. Petkovic. SQL/JSON standard: Properties and deficiencies. Datenbank-Spektrum, 17(3):277–287, 2017. doi: 10.1007/s13222-017-0267-4.
- [179] D. Pritchett. BASE: An Acid Alternative: In Partitioned Databases, Trading Some Consistency for Availability Can Lead to Dramatic Improvements in Scalability. ACM Queue, 6(3):48–55, may 2008. doi: 10.1145/1394127.1394128.
- [180] M. Raasveldt and H. Mühleisen. Duckdb: An embeddable analytical database. In Proceedings of the 2019 International Conference on Management of Data, SIGMOD ’19, pages 1981–1984, 2019. doi: 10.1145/3299869.3320212.
- [181] M. Rocklin. Dask: Parallel computation with blocked algorithms and task scheduling. In Proceedings of the 14th Python in Science Conference, pages 130–136, 2015.
- [182] F. Rusu. Multidimensional array data management. Found. Trends Databases, 12(2-3):69–220, 2023. doi: 10.1561/1900000069.
- [183] S. Sakr, A. Bonifati, H. Voigt, A. Iosup, K. Ammar, R. Angles, W. Aref, M. Arenas, M. Besta, P. A. Boncz, K. Daudjee, E. D. Valle, S. Dumbrava, O. Hartig, B. Haslhofer, T. Hegeman, J. Hidders, K. Hose, A. Iamnitchi, V. Kalavri, H. Kapp, W. Martens, M. T. Özsu, E. Peukert, S. Plantikow, M. Ragab, M. R. Ripeanu, S. Salihoglu, C. Schulz, P. Selmer, J. F. Sequeda, J. Shinavier, G. Szárnyas, R. Tommasini, A. Tumeo, A. Uta, A. L. Varbanescu, H.-Y. Wu, N. Yakovets, D. Yan, and E. Yoneki. The future is big graphs: A community view on graph processing systems. Commun. ACM, 64(9):62–71, aug 2021. doi: 10.1145/3434642.
- [184] G. Salton and M. E. Lesk. The smart automatic document retrieval systems–an illustration. Commun. ACM, 8(6):391–398, jun 1965. doi: 10.1145/364955.364990.
- [185] R. Sethi, M. Traverso, D. Sundstrom, D. Phillips, W. Xie, Y. Sun, N. Yegitbasi, H. Jin, E. Hwang, N. Shingte, and C. Berner. Presto: Sql on everything. In 2019 IEEE 35th International Conference on Data Engineering (ICDE), pages 1802–1813, 2019. doi: 10.1109/ICDE.2019.00196.
- [186] M. A. Soliman, L. Antova, V. Raghavan, A. El-Helw, Z. Gu, E. Shen, G. C. Caragea, C. Garcia-Alvarado, F. Rahman, M. Petropoulos, F. Waas, S. Narayanan, K. Krikellas, and R. Baldwin. Orca: a modular query optimizer architecture for big data. In Proceedings of the 2014 ACM SIGMOD International Conference on Management of Data, SIGMOD ’14, pages 337–348, 2014. doi: 10.1145/2588555.2595637.
- [187] M. Stonebraker. The case for polystores. <https://wp.sigmod.org/?p=1629>, 2015.
- [188] M. Stonebraker and J. Hellerstein. Readings in Database Systems, chapter What Goes Around Comes Around, pages 2–41. 4th edition, 2005.
- [189] M. Stonebraker, S. Madden, D. J. Abadi, S. Harizopoulos, N. Hachem, and P. Helland. The end of an architectural era: (it’s time for a complete rewrite). In Proceedings of the 33rd International Conference on Very Large Data Bases, VLDB ’07, pages 1150–1160. VLDB Endowment, 2007.
- [190] M. Stonebraker, D. Abadi, D. J. DeWitt, S. Madden, E. Paulson, A. Pavlo, and A. Rasin. Mapreduce and parallel dbmss: Friends or foes? Commun. ACM, 53(1):64–71, Jan. 2010.
- [191] M. Stonebraker, P. Brown, A. Poliakov, and S. Raman. The architecture of scidb. In Scientific and Statistical Database Management - 23rd International Conference, SSDBM 2011, volume 6809 of Lecture Notes in Computer Science, pages 1–16. Springer, 2011. doi: 10.1007/978-3-642-22351-8_1.（译注：原刊印作 `10.1007/978-3-642-22351-8\_1`。）
- [192] L. Sullivan. Performance issues in mid-sized relational database machines. Master’s thesis, Rochester Institute of Technology, 1989.
- [193] Z. Sun, X. Zhou, and G. Li. Learned index: A comprehensive experimental evaluation. Proc. VLDB Endow., 16(8):1992–2004, apr 2023. doi: 10.14778/3594512.3594528.
- [194] Y. Sverdlik. Google dumps mapreduce in favor of new hyper-scale analytics system. <https://www.datacenterknowledge.com/archives/2014/06/25/google-dumps-mapreduce-favor-new-hyper-scale-analytics-system>, June 2014.
- [195] R. Taft, I. Sharif, A. Matei, N. VanBenschoten, J. Lewis, T. Grieger, K. Niemi, A. Woods, A. Birzin, R. Poss, P. Bardea, A. Ranade, B. Darnell, B. Gruneir, J. Jaffray, L. Zhang, and P. Mattis. Cockroachdb: The resilient geo-distributed SQL database. In Proceedings of the 2020 International Conference on Management of Data, SIGMOD, pages 1493–1509, 2020. doi: 10.1145/3318464.3386134.
- [196] D. ten Wolde, T. Singh, G. Szarnyas, and P. Boncz. Duckpgq: Efficient property graph queries in an analytical rdbms. In CIDR, 2023. URL <https://www.cidrdb.org/cidr2023/papers/p66-wolde.pdf>.
- [197] A. Thusoo, J. S. Sarma, N. Jain, Z. Shao, P. Chakka, N. Zhang, S. Antony, H. Liu, and R. Murthy. Hive - a petabyte scale data warehouse using hadoop. In International Conference on Data Engineering (ICDE 2010), pages 996–1005, 2010. doi: 10.1109/ICDE.2010.5447738.
- [198] E. Totoni, T. A. Anderson, and T. Shpeisman. HPAT: high performance analytics with scripting ease-of-use. In Proceedings of the International Conference on Supercomputing, pages 9:1–9:10, 2017. doi: 10.1145/3079079.3079099.
- [199] T. Trautmann. Understanding the document-relational database. <https://fauna.com/blog/what-is-a-document-relational-database>, September 2021.
- [200] D. Van Aken, A. Pavlo, G. J. Gordon, and B. Zhang. Automatic database management system tuning through large-scale machine learning. In Proceedings of the 2017 ACM International Conference on Management of Data, SIGMOD ’17, pages 1009–1024, 2017. doi: 10.1145/3035918.3064029.
- [201] M. Zaharia, R. S. Xin, P. Wendell, T. Das, M. Armbrust, A. Dave, X. Meng, J. Rosen, S. Venkataraman, M. J. Franklin, A. Ghodsi, J. Gonzalez, S. Shenker, and I. Stoica. Apache spark: a unified engine for big data processing. Commun. ACM, 59(11):56–65, oct 2016. doi: 10.1145/2934664.
- [202] C. Zaniolo. The database language GEM. In SIGMOD, pages 207–218, 1983.
- [203] X. Zeng, Y. Hui, J. Shen, A. Pavlo, W. McKinney, and H. Zhang. An empirical evaluation of columnar storage formats. Proc. VLDB Endow., 17(2):148–161, 2023. URL <https://www.vldb.org/pvldb/vol17/p148-zeng.pdf>.
- [204] X. Zhang, Z. Chang, Y. Li, H. Wu, J. Tan, F. Li, and B. Cui. Facilitating database tuning with hyper-parameter optimization: a comprehensive experimental evaluation. Proc. VLDB Endow., 15(9):1808–1821, may 2022. doi: 10.14778/3538598.3538604.
