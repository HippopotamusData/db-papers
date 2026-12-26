---
paper_id: the-fastlanes-compression-layout
title: "The FastLanes Compression Layout: Decoding >100 Billion Integers per Second with Scalar Code"
language: zh-CN
source: source.pdf
---

# The FastLanes Compression Layout: Decoding >100 Billion Integers per Second with Scalar Code（中文译文）

## 译者说明

本文依据同目录的 `source.pdf` 翻译。章节、图表、公式、算法、代码与参考文献按原文结构保留。

- **Azim Afroozeh**，CWI, The Netherlands（`azim@cwi.nl`）
- **Peter Boncz**，CWI, The Netherlands（`boncz@cwi.nl`）

## 摘要

开源项目 FastLanes 旨在从多个方面改进大数据格式（例如 Parquet、ORC 以及列式数据库格式）。本文通过更好的数据并行性，显著加速所有常见轻量级压缩（Light-Weight Compression，LWC）方案的解码过程，包括 DICT、FOR、DELTA 和 RLE。我们借助两个核心思路重新设计压缩布局：(i) 面向一个虚拟的 1024 位 SIMD 寄存器，在位打包/解包（bit-(un)packing）这一基础操作中推广值交错（value interleaving）技术；(ii) 将一张表所有列中的元组都按同一个**统一转置布局（Unified Transposed Layout）**重新排序，使元组块处于统一的“04261537”顺序（下文详述），从而针对所有可能的基本 SIMD 通道宽度（lane width：8、16、32 和 64 位）最大化相互独立的工作量。

为应对硬件日益多样化带来的软件开发、维护与面向未来（future-proofness）的挑战，我们定义了一套虚拟 1024 位指令集，其仅由所有 SIMD 方言共同支持、且同样重要地也能由标量代码支持的简单算子组成。这种交错并经元组重排的布局实际上反而能加快标量解码速度，从当今宽发射（wide-issue）CPU 中挖掘出更多数据并行性。更重要的是，该标量版本可被现代编译器完全自动向量化，从而消除由平台特定 SIMD 内建函数（intrinsics）带来的软件技术债。

在 Intel、AMD、Apple 和 AWS CPU 上的微基准测试表明，FastLanes 可将解码速度提升数倍（每个 CPU 周期解码超过 40 个值）。由于压缩数据降低了带宽需求，而解码开销几乎为零，FastLanes 能够使查询执行得更快。

**PVLDB 引用格式**：
Azim Afroozeh and Peter Boncz. The FastLanes Compression Layout: Decoding >100 Billion Integers per Second with Scalar Code. *PVLDB*, 16(9): 2132 - 2144, 2023.
doi:10.14778/3598581.3598587

**PVLDB 制品可用性**：
源代码、数据及/或其他制品已公开于 `https://github.com/cwida/FastLanes`。

## 1 引言

分析型数据系统通常采用列式存储。这使查询能够跳过不需要的列，节省网络、磁盘和内存带宽。此外，得益于压缩，列式存储往往比行式存储更加紧凑。

**向量化执行（Vectorized execution）**是一种被广泛采用的查询执行设计：查询表达式中的计算工作以诸如 1024 个值为一批的“向量（vector）”为单位进行；表达式解释器调用预编译函数，在这些向量（数组）上以循环执行简单操作，从而将函数调用开销摊销到 1024 个元组上，并允许编译器利用循环流水线化（loop-pipelining）、代码外提（code motion）和自动向量化（auto-vectorization：生成 SIMD 指令）等技术对这些函数进行优化 [5]。

**向量化解码（Vectorized decoding）**在用于压缩数据解码时延续了这些高效特性。我们聚焦于 FOR、DICT、DELTA 和 RLE（分别对应参考帧编码 Frame Of Reference [9]、字典编码 Dictionary、差分编码 Delta 和游程编码 Run Length）。此外，当向量化表扫描解压一个向量时，内存（RAM）中紧凑的压缩数据被解压为一个未压缩向量——它是一个仅含 1024 个值的小数组，能够驻留在 CPU 的 L1/L2 缓存中并立即交由查询流水线处理，因此通常不会溢出到 RAM。由此，解压缩发生在 RAM 与 CPU 之间，降低了内存、网络和磁盘带宽消耗 [39]。

**Parquet** [1] 同样使用列式编码，不过它采用的方案始终应用 DICT，并以变长游程（variable-sized runs）的形式通过位打包（bit-packing）或 RLE 表示字典编码。这种变长自适应机制会阻碍快速的向量化解码 [3]，而且它所采用的非交错位打包与经典 RLE 也没有暴露本文技术所引入的数据并行机会。

**压缩执行（Compressed execution）**。我们认为，下一代数据库系统中的扫描算子不应急于将列解压为其 SQL 类型——该类型往往是较宽的整数（例如以 64 位存储的 decimal）——而应解压为使这些值能被查询算子处理的最小类型。现代系统如 Procella [6]、Velox [20] 和 DuckDB [25] 支持*压缩向量（compressed vectors）*，其中数据既可随机访问，又仍处于部分压缩状态：例如一个 FOR 向量或 DICT 向量，1024 个值表示为 `uint8[1024]`，分别附带一个 `uint64` 基值（FOR）或一个指向字典的指针（DICT）。这种紧凑表示既能为流水线上层算子解锁优化（例如 SIMD），又能缩小数据结构尺寸、减轻（缓存）内存压力。它还使得扫描解码的最佳情形——将向量解压到其最小可能通道宽度——成为常见情形。

**FastLanes** 是在 CWI 发起的一个项目，旨在成为下一代大数据格式的基石。它为压缩列式数据引入了一种新布局，增加了数据并行解码的机会，将性能提升数倍。该布局以一种跨越异构且不断演进的指令集架构（ISA）格局的方式实现，面向未来，并通过仅依赖标量代码将技术债降至最低。

### 1.1 挑战与贡献

在 FastLanes 项目中，我们重新设计列式存储以在数据解码中暴露更多独立性，使未来的查询引擎能够更充分地利用现代硬件中存在的数据并行性。针对表 1 中的六项挑战，我们提出了相应解决方案：

**表 1：大数据格式中高效数据并行解压面临的挑战以及 FastLanes 的应对方案。**

| 挑战 | FastLanes 方案 |
| --- | --- |
| 多种 SIMD 宽度（many SIMD widths） | 面向虚拟 FastLanes `FLMM1024` SIMD 寄存器 |
| 异构 ISA（heterogenous ISAs） | `FLMM1024` 使用所有 ISA 均具备的简单算子 |
| 解码依赖（decoding dependencies） | 重排（转置）列以打破依赖 |
| 每种通道宽度各自一套布局（1 layout per lane-width） | 所有通道宽度共用同一统一转置布局 |
| 保持代码可移植（keeping code portable） | 不使用内建函数：采用标量代码与自动向量化 |
| 受限于 LOAD/STORE（LOAD/STORE-bound） | 向量化执行与解包+解码融合 |

**多种 SIMD 宽度。** 在过去 25 年间，SIMD ISA 的宽度增长了 8 倍。我们没有针对当前最宽的 SIMD ISA 设计专用数据布局，而是提前预判 SIMD 寄存器的进一步加宽，提出一种面向**虚拟 1024 位寄存器** `FLMM1024` 优化的布局，它在任何现有 ISA、乃至标量代码上都能获得最佳性能。在最底层的比特级别上，这意味着 FastLanes 将*交错位打包（interleaved bit-packed）*布局应用于 1024 位，把所有逻辑上连续的（例如 3 位）编码值轮询（round-robin）分散到 128 个独立的 8 位通道（lane）中。在实现层面上，这产生了每次交付 1024 个元组向量的向量化解码函数，有时仅需 17 个 CPU 周期（令人惊叹的每 CPU 核心周期 70 个值）。

**异构 ISA。** 为应对并存的多代 x86 SIMD 硬件，以及 ARM 平台（其中 AWS Graviton1–3 与 Apple M1–2 支持 128 位 NEON，Graviton3 还支持 SVE）和 POWER、RISC-V 的其他 ISA，我们在 `FLMM1024` 上定义了一套**简单指令集**[^1]，它能够很容易地被所有 SIMD 指令集的公共子集所支持。尽管超出本文范围，但我们认为基于 FastLanes 布局的 `FLMM1024` 指令同样可以高效映射到 GPU 以及其他未来数据并行硬件（如 TPU）。

**解码依赖。** RLE 解码存在固有的控制依赖（control-dependency），因为它需要循环来输出重复值，而 SIMD 不支持控制指令。DELTA 解码在相邻值之间存在固有的数据依赖（data-dependency），在 SIMD 中这些值位于相邻通道，但带通道间依赖的指令要慢得多。我们通过一种称为“转置（transposing）”的技术对列进行重排来解决后一问题，使所有通道处理完全独立的 DELTA 序列。随后，我们将 RLE 重新映射为 DELTA 与 DICT 编码的组合，从而借助这一极其高效的 DELTA 解码核函数。

**依赖通道宽度的布局。** 先前工作 [15, 16, 21, 22, 27, 29, 31, 37] 均孤立地研究数据编码，而本文还考察了系统上下文——即多列的表扫描。当最优布局依赖于特定通道宽度（8、16、32、64 位）时，在表扫描场景下会产生问题。在表格式中，不同列会存储不同的值分布，按不同位宽进行位打包，并解码为适配不同通道宽度的类型。我们的转置思路在这方面也会遇到问题：若直接套用，会导致同一张表内不同列具有不同的重排顺序。因此，我们发明了一种针对 1024 个元组的特定重排方式，能够适配所有可能的通道宽度。我们称之为**统一转置布局（Unified Transposed Layout）**。该重排的要旨是将 1024 个值组织为 8 个 $8 \times 16$ 的转置块，并将这 8 个块按“04261537”的顺序排列。下文将解释为何这一顺序对任意列宽都同样有效。

**保持代码可移植。** `FLMM1024` FastLanes 1024 位指令集的简洁设计使其可以用基于 `uint64` 寄存器与运算的标量代码实现。这种可移植性也允许不支持任何 SIMD、甚至只有 32 位寄存器和内存寻址的低端 CPU（但编译器会模拟 64 位算术运算）以与其硬件水准相称的效率运行 FastLanes。在 64 位 CPU 上，当处理较窄通道宽度时，标量 FastLanes 代码可获得类似 SIMD 的加速（即使用 64 位标量处理 8 位值可快 8 倍）。我们觉得值得注意的是，交错与转置这些面向 SIMD 的思路反而加速了标量代码，而非拖慢它。最后同样重要的是，现代编译器能够无性能损失地自动向量化我们的标量代码路径，**避免了对 SIMD 内建函数的需求**，从而减少技术债并进一步增强 FastLanes 的面向未来性。

**避免受限于 LOAD/STORE。** 我们建议在向量化执行中使用 FastLanes 解码：从 RAM 读取压缩数据，解码为 1024 个值的数组，随后由查询流水线直接从 CPU 缓存中处理。这按压缩比（通常为 2–3 倍）减少了内存流量。进一步地，大部分 CPU 时间会消耗在查询流水线的算子上，因此扫描运行速度远低于最大解码速率，进一步降低了带宽压力。顺序扫描还会触发内存硬件预取，从而达到良好的吞吐量。这些因素共同降低了受限于 LOAD 的概率。

然而，由于 FastLanes 解码比先前的 LWC 方案快得多并能达到惊人的速度，即使仅写回 L1 缓存，解码函数也可能变为受限于 STORE（STORE bound）。我们展示，将**位解包核函数与 FOR/DELTA/RLE/DICT 解码核函数融合（fusing）**能够提升性能，因为这省去了一次中间的 STORE+LOAD。

### 1.2 论文结构

本文其余部分安排如下。第 2 节借助一系列可视化语言图示更详细地阐释上述贡献：首先介绍 1024 位交错位解包；围绕 DELTA 解码引出并解释 FastLanes 的统一转置布局；随后讨论基于该基础的 RLE 高效解码。第 3 节评估 FastLanes 位解包以及 DELTA 和 RLE 解码在所有主流硬件平台上的解压性能，并基于 Tectorwise [12] 进行端到端查询执行基准测试，展示采用 FastLanes 解码而非直接扫描未压缩内存数组可以使查询更快。第 4 节讨论相关工作，同时借助示意图表与微基准测试对比 FastLanes 与现有最优方法的主要差异。第 5 节总结全文并讨论未来工作。

## 2 FastLanes

为了说明 FastLanes 压缩数据布局，我们大量使用图 2 所引入的可视化语言绘制示意图。下面详细介绍 FastLanes 的主要特性。

![图 1：1024 位交错布局示意图](assets/fig1-1024-bit-interleaved-layout.png)

**图 1：1024 位交错布局。** $B = 3$ 个相邻的 `FLMM1024` 字（红色方框，自上而下展示）存储 1024 个值。黑色条表示位打包后的值及其在列中的逻辑位置：逻辑上连续的 $W = 3$ 位编码值被轮询分散到 $S = 128$ 个宽度为 $T = 8$ 位的通道中。在第一个字中，位置 256 处的值只能放下前两位（黄、粉），因此在第二个字中继续存放（蓝色位）。位置 640 处的值同样被拆分。所有通道中都会发生这一情况。

![图 2：本文可视化说明的图例](assets/fig2-visual-legend.png)

**图 2：本文可视化说明的图例。**（图中各符号从上至下依次表示：位于位置 `POS`、值为 `VAL` 的整数；包含位于位置 `POS`、值为 `VAL` 的整数的基值；包含 `C` 个 SIMD 通道的 SIMD 寄存器、位于通道 `0` 且值为 `VAL` 的 SIMD 通道、未使用的 SIMD 通道；被打破的数据依赖；数据依赖链中位于位置 `POS` 处的数据依赖；位于位置 `POS`、具有 3 位比特模式的位打包值；加上 `VAL` 的加法操作。）

### 2.1 多种 SIMD 宽度

在过去三十年里，x86 CPU 的 SIMD 寄存器宽度翻倍了三次：从 MMX（64 位）到 SSE1–4（128 位，1999 年）、AVX/AVX2（256 位，2008 年）和 AVX512（512 位，2015 年）。下一次翻倍虽未迫在眉睫，但我们已经看到 GPU——以及 Apple CPU——采用了 1024 位缓存行，这为该演进创造了便利条件。

现有的 SIMD 解码算法及其数据布局通常针对某一特定寄存器宽度。以 4 路交错布局（4-way interleaved layout）[16] 为例，它将位打包后的元组分散到 4 个 SIMD 通道中。该布局避免了若按连续方式位打包所需的昂贵跨通道 `PERMUTE` 或 `BITSHUFFLE` 指令。尽管它在 128 位 SIMD 寄存器上解包四个 32 位值时很高效，但对于 256 位或 512 位寄存器缺乏足够的并行度。作为回应，研究者又提出了 8 路和 16 路交错格式 [10]，但它们彼此各不相同。

为避免每当某个 ISA 开始支持更宽 SIMD 寄存器时就不得不更改数据格式，FastLanes 面向一种目前尚不存在的寄存器宽度——具体而言是 1024 位[^2]。应当指出，只要避免了昂贵的跨通道操作，在较窄的 SIMD 寄存器上支持为更宽寄存器设计的数据布局就十分简单且没有性能惩罚：只需在相邻数据上执行多条相同的较窄指令即可。反之则不成立：在宽寄存器上支持窄布局通常会导致并行工作量不足、通道闲置，或需要 `PERMUTE` 与 `BITSHUFFLE` 等昂贵的补偿操作。

图 1 展示了整数可用 3 位编码（ $W = 3$ ）这一示例情形下的交错位打包布局。为最大化解码性能，我们选用能容纳它的最小通道宽度，即 8 位（ $T = 8$ ），因此我们的 `FLMM1024` 字中共有 128 个通道（ $S = 1024 / T = 128$ ）。需要注意的是，位打包是所有编码都会使用的基础构建块，并且可选地与异常处理技术（例如“Patching”[39]）相结合，以处理（在此例中）偶尔出现、无法装入 3 位的异常值。

### 2.2 异构 ISA

每当引入新的 SIMD ISA 时，我们经常看到两类不对称性：(i) 引入了较窄 ISA 中不存在的新算子；或 (ii) 引入了更宽的寄存器，但较窄寄存器上已有的算子（最初）并未全部在更宽寄存器上获得支持。依赖这些算子的数据布局便难以在所有可能投入使用的硬件平台上都得到高效支持，对于以预编译二进制形式分发的数据系统而言尤其如此。

近来，随着 ARM CPU 在服务器端（AWS Graviton2、Graviton3）和终端用户（如使用 Apple M1、M2 的数据科学家）中日益流行，ISA 异构性显著增强；它们带来了各自的 NEON 子集以及 SVE。

为支持异构 ISA，FastLanes 仅使用简单算子，例如加载/存储（load/store）、左移/右移（left/right-shift）、与/或/异或（and/or/xor）、加法（addition）和置值（set）指令，并对所有通道宽度 $T \in \lbrace 8, 16, 32, 64 \rbrace$ 提供支持，如清单 1 所示。该指令集可以毫不费力地映射为前述所有较窄 ISA 中的内建函数，只需在独立的寄存器或相邻内存位置上执行多条相同指令，即可达到我们虚拟 `FLMM1024` 寄存器的 1024 位宽度。这一点的极端示例是我们的 `Scalar_T64` 代码路径，它仅依赖 64 位整数（`uint64`）：

**清单 1：FastLanes 简单 SIMD 指令集，使用 `FLMM1024` 1024 位寄存器和 $T$ 位通道（ $T \in \lbrace 8, 16, 32, 64 \rbrace$ ）。它可以轻松映射到任何现有 SIMD ISA，也可以映射到使用 `uint64` 的标量代码：具有较窄寄存器的 ISA 只需在多个寄存器与相邻内存上使用多条相同指令以达到 1024 位宽度。**

```cpp
FLMM1024* // A pointer to 1024-bit word memory.
FLMM1024 // A variable of size 1024-bit

// Load 1024-bits from memory address ADR
FLMM1024 LOAD<T>(FLMM1024* ADR);

// Store 1024-bits from REG into memory address ADR
void STORE<T>(FLMM1024* ADR, FLMM1024 REG)

// forall T-bit lanes i in REG return (i & MASK) << N
FLMM1024 AND_LSHIFT<T>(FLMM1024 REG, uint<T> MASK, uint8 N)

// forall T-bit lanes i in REG return (i & (MASK << N)) >> N
FLMM1024 AND_RSHIFT<T>(FLMM1024 REG, uint<T> MASK, uint8 N)

// forall T-bit lanes (a,b) in (A,B) return (a & b)
FLMM1024 AND<T>(FLMM1024 A, FLMM1024 B)

// forall T-bit lanes (a,b) in (A,B) return (a | b)
FLMM1024 OR<T>(FLMM1024 A, FLMM1024 B)

// forall T-bit lanes (a,b) in (A,B) return (a ^ b)
FLMM1024 XOR<T>(FLMM1024 A, FLMM1024 B)

// forall T-bit lanes (a,b) in (A,B) return (a + b)
FLMM1024 ADD<T>(FLMM1024 A, FLMM1024 B)

// forall T-bit lanes, return VAL.
FLMM1024 SET<T>(uint<T> VAL)
```

```cpp
struct { uint64 val[16]; } FLMM1024; // 16*uint64 = FLMM1024
FLMM1024 AND<8>(FLMM1024 A, FLMM1024 B) {
  FLMM1024 R;
  for(int i=0; i<16; i++) R.val[i] = A.val[i] & B.val[i];
  return R;
}
```

作为一个细节，我们注意到我们将移位指令与 `AND` 功能合并在了一起。在位打包操作中，这两种运算通常本就紧挨着执行，因此在这些场景下，组合指令是一种简写。引入这一简写的另一个原因在于操作 `uint64` 值的 `Scalar_T64` 代码路径。如上所示，我们可以利用 `uint64` 上的指令来支持例如八个 8 位通道。然而，`uint64` 上的移位指令可能会将比特从一个通道移入另一个通道，而 SIMD 指令保证不会发生这种情况。通过在移位之前先执行 `AND`，将可能跨通道的比特屏蔽掉，只需调整（常量）掩码值即可无额外开销地防止这一问题[^3]。

清单 2 展示了将 3 位编码（ $W = 3$ ）解包为 8 位整数（ $T = 8$ ）的实现。我们并非手写这类代码，而是对所有 $1 \le W \le 64$ 、 $T \in \lbrace 8, 16, 32, 64 \rbrace$ 且 $W \lt T$ 的组合进行静态代码生成（共 116 个预编译函数，每个函数输出一个 1024 值的向量）。

**清单 2：面向 $T = 8$ 且 $W = 3$ 的 `FLMM1024` SIMD 交错位解包核函数。我们使用代码生成为所有 $T$ 与 $W$ （ $W \lt T$ ）的组合创建此类实现。**

```cpp
uint<8> MASK1 = (1<<1)-1, MASK2 = (1<<2)-1, MASK3 = (1<<3)-1;
FLMM1024 r1, r0;
r0 = LOAD<8>(in+0);
r1 = AND_RSHIFT<8>(r0,0,MASK3); STORE<8>(out+0,r1);
r1 = AND_RSHIFT<8>(r0,3,MASK3); STORE<8>(out+1,r1);
r1 = AND_RSHIFT<8>(r0,6,MASK2);
r0 = LOAD<8>(in+1);             STORE(out+2,OR<8>(r1,
  AND_LSHIFT<8>(r0,2,MASK1)));
r1 = AND_RSHIFT<8>(r0,1,MASK3); STORE<8>(out+3,r1);
r1 = AND_RSHIFT<8>(r0,4,MASK3); STORE<8>(out+4,r1);
r1 = AND_RSHIFT<8>(r0,7,MASK1);
r0 = LOAD<8>(in+2);             STORE(out+5,OR<8>(r1,
  AND_LSHIFT<8>(r0,1,MASK2)));
r1 = AND_RSHIFT<8>(r0,2,MASK3); STORE<8>(out+6,r1);
r1 = AND_RSHIFT<8>(r0,5,MASK3); STORE<8>(out+7,r1);
```

图 3 展示了该算法的执行过程：仅用 10 条指令就解包了 384 个值。在此解包核函数上，Intel AVX512 CPU 可达到令人惊叹的每周期 70 个值的速度——即单个 2 GHz 核心上每秒 1400 亿个值。按每值 3 位计算，这需要 52 GB/s 的带宽——接近 RAM 带宽极限。不过在现实中，查询流水线的算子每个值至少消耗数个周期，因此流水线运行速度要慢 100 倍；但凭借这一解包速度，带解压的扫描几乎是零开销的。

![3 位编码交错位解包执行过程](assets/fig3-bit-unpacking-in-action.png)

**图 3：清单 2 第 3–8 行的执行过程。** 十条 `FLMM1024` 指令将前 384 个 3 位编码解包为 8 位整数。在比特交错上的投入使得仅用少量简单指令即可得到完全顺序排列的解包整数。（译注：原图最下方写为 `STORE<8>(out+3, r1)`，与清单 2 第 7 行 `STORE(out+2, ...)` 存在标号差异，图内按原图保留。）

### 2.3 处理顺序数据依赖

连续值之间的依赖关系对 SIMD 不友好，因为相邻的值会落在相邻通道中。图 4a 显示，默认布局（一个值紧接另一个值）就存在这一问题。DELTA 解码所需的加法是跨通道算子：假设图 4b 中的值为 32 位，那么将位置 0 和位置 1 的值相加就涉及不同通道（例如将位置 0–3 加载进一个 128 位 SIMD 寄存器时）。

在这些图中，黄色方框表示*基值（base values）*。这些基值提供了开始 DELTA 解码的入口点。在 FastLanes 中，我们允许以 1024 个元组为粒度开始解码。基值通常位于压缩列块的头部。但与其每个向量只保留一个基值，图 4c 展示了保留四个基值的思路，从而允许在位置 0、4、8 和 12 处启动解码。不过，这仍未解决跨通道问题。图 4d 展示了**乱序存储数值**的“转置（transposed）”布局。这里前 16 个值的顺序为 0, 4, 8, 12, 1, 5, 9, 13, 2, 6, 10, 14, 3, 7, 11, 15。图 4e 表明这实现了最优的 128 位 SIMD 处理：仅需 4 次加法。

![图 4：转置数据布局](assets/fig4-transposed-data-layout.png)

**图 4：转置数据布局。思路：重排列中的数值，使数据依赖对 SIMD 友好。** (a) 默认 DELTA 布局，箭头上标出数据依赖；(b) 解码 DELTA 编码数据的过程（绿色箭头）；(c) 带多个基值的示例 DELTA 布局；(d) 转置数据布局；(e) 转置布局上的 SIMD 友好 DELTA 解码；(f) 转置布局：数值顺序依赖于宽度 $S$ 与 $T$ （向量中元组数 $N = 1024$，物理类型位宽 $T = \lbrace 8, 16, 32, 64 \rbrace$ ，1024 位 SIMD 寄存器中的通道数 $S = 1024 / T$ ）。

我们将这种重排称为转置，因为其思路是将数值列切分为 SIMD 寄存器大小的块，并将这些块垂直叠放在彼此下方，如图 4f 所示。对于我们的 1024 位 `FLMM1024` 寄存器，这意味着该矩阵恰好有 $T$ 行和 $S$ 列；其中 $T$ 是数值（即通道）位宽， $S$ 是单个寄存器中此类数值的数量。

我们认为，在数据库扫描语境下改变元组顺序并不会造成问题。关系代数基于集合，查询算子语义通常不依赖于顺序，因此如果元组到达时偏离了插入顺序，通常仍可以按到达顺序直接处理。即便顺序对查询结果或算子语义有影响，原始顺序也可以恢复或编码在*选择向量（selection vector）*中。尽管选择向量的存在可能拖慢操作，但往往可以规避：向量化查询执行器通常具备一项优化——当仍有大量元组处于活跃状态时，简单算术算子（不会触发错误的算子）会忽略所有参数上（相同的）选择向量，对全部值执行操作，凭借完全顺序访问（及 SIMD）大幅降低单值开销。

![图 5：为某一种数据类型设计的转置布局不适用于更窄的数据类型](assets/fig5-transposed-layout-unsuited-thinner-types.png)

**图 5：为某一种数据类型设计的转置布局及由此产生的数值重排，不适用于更窄的数据类型。** (a) 将图 4d 的重排应用于半宽列；(b) 此处需要 8 个独立操作，但该布局仅提供 4 个，导致解码时出现闲置的 SIMD 通道。

### 2.4 统一转置布局

在我们的转置布局中，元组的顺序依赖于 $T$。这会给数据库扫描带来问题：关系表由*多列*组成，而不同列具有不同的宽度。然而，当我们重排元组时，所有列应当使用相同的顺序，因为扫描需要产生一致的元组流[^4]。图 5 表明，将图 4d 中的重排应用于宽度减半的数据类型时，对于较窄类型没有足够的独立工作量。在我们的示例中，宽数据类型是 32 位，因此 128 位 SIMD 寄存器可容纳 4 个值。当把一列 16 位整数按该顺序放置时，我们只能利用 4 个通道，而非 8 个。在此示例中，只需换用另一种排序即可解决该问题，如图 6a–c 所示，该排序对两种宽度的列都同样有效。

![图 6：统一转置布局](assets/fig6-unified-transposed-layout.png)

**图 6：统一转置布局。** (a)–(c) 顺序统一的思路：(a) 该重排对宽类型同样 SIMD 友好，但…… (b) ……将其应用于窄类型时…… (c) ……对窄类型也同样 SIMD 友好；(d) 我们的统一方法如何得出 $8 \times 16$ 瓦片（绿色）的 `04261537` 顺序（蓝色）及最终数值顺序（绿色）：从右上角包含 $8 \times 1$ 个（每个为 $8 \times 16$ 值的）瓦片的 64 位转置布局出发，针对 32 位类型统一为 $4 \times 2$ 瓦片，随后针对 16 位统一为 $2 \times 4$，针对 8 位统一为 $1 \times 8$，形成 `04261537` 瓦片顺序；最终数值顺序为 `0,64,..,960,32,96,..,992,..,..,63,127,..,1023`（自上而下，从右到左重复）；(e) 该布局如何为所有可能的通道宽度提供数据并行性：`04261537` 瓦片顺序对所有通道宽度均为 SIMD 友好；注：图中带编号的蓝红方框是一个 $8 \times 16$ 瓦片的简写，在 DELTA 解码期间各自隐含 8 次 SIMD `ADD` 操作，且该布局惠及所有含依赖的编码（即同样包括 RLE）。值得注意的是，FastLanes 不仅将每段 1024 个元组按此重排置换存储，而且各列通常还会用某种 LWC 方案（DELTA、FOR、DICT、RLE）编码，其中涉及使用 1024 位交错的位打包（图 1）。因此最终存储的比特序列对人类而言难以直观把握；但解码这些值只需要极其规整、速度惊人且完全数据并行的计算。

我们的统一转置布局针对所有通道宽度提供了通用解决方案。基本构建块是 $8 \times 16$ 个值的转置瓦片（tile）。对于每个 1024 元组的向量，我们共有 8 个这样的瓦片。对于最宽的 64 位类型，瓦片中的每一行恰好是一个 `FLMM1024` 寄存器，使其适合逐瓦片处理：在 DELTA 解码时，8 行使用 8 条 `FLMM1024 ADD<64>` 处理。然而对于 32 位值，一行只占半个寄存器，因此我们需要将两个可独立处理的瓦片组合进同一个寄存器。做法是将 0–7 号瓦片的下半部分移至左侧，得到 4 行、每行 2 个瓦片。对 16 位和 8 位重复这一过程，最终得到按 `04261357`（译注：原文此处印作 `04261357`，按图 6 与本节下方证明应为 `04261537`）顺序排列的单行 8 个瓦片（蓝色）。全部 1024 个元组的完整数值顺序以绿色示出。

人们可能会问，`04261357`（译注：同上，原文此处印作 `04261357`，按本节下方证明应为 `04261537`）是否是唯一适用于 DELTA 解码（且以 0 开头）的排序。我们希望以 0 开头，是因为对于 64 位值我们每次处理一个瓦片，从瓦片 0 开始；因此对于 64 位数据，头部只需保存瓦片 0 的基值（见图 6a–b 中黄色的基值）。除以 0 开头外，第二个期望性质是在 SIMD 操作中处理瓦片时，需要后续操作在同一 SIMD 通道位置上访问直接后继的瓦片编号。

下面给出证明。考虑 16 位值，此时 SIMD 寄存器宽度可容纳四个瓦片，且已知 0 排在首位；可见 1 必须位于第四个位置（因为在 `0xxx` $\to$ `1xxx` 中它必须是直接后继）。事实上，要使排序前后两半各自对应后继编号，唯一的方法是将所有偶数排在前半部分，所有奇数排在后半部分。现在考虑 32 位数据类型，此时每次处理来自两个瓦片的数据，排序必须以 `04` 开头：因为若以 `02` 开头，在 `02` $\to$ `13` 之后，下一次 SIMD 操作应处理 `24`，但瓦片 2 已经处理过了；另一种偶数选择 `06` 则会无事可做，因为在 `06` $\to$ `17` 之后不存在瓦片 8。既然第一对是 `04`，第三对就必须是 `15`，从而将第二对固定为 `26`、最后一对固定为 `37`；由此得出 `04261537` 是唯一满足所需性质的排序。图 6e 展示：对于 8 位类型，DELTA 解码处理顺序为 $\text{bases} \to 04261537$（与本文中所有布局图一样，图中按从右到左绘制）；对于 16 位类型，处理顺序为 $\text{bases} \to 0426 \to 1537$；对于 32 位为 $\text{bases} \to 04 \to 15 \to 26 \to 37$；对于 64 位为 $\text{bases} \to 0 \to 1 \to \cdots \to 7$。

**FastLanes-RLE。** 在经典 RLE 中，数值序列被编码为 `(value, length)` 元组。解码需要两层嵌套循环：外层遍历元组，内层遍历 `length` 同时写出 `value`。循环按定义是标量的，且内层循环在短游程上会遭受分支预测失败。迄今为止针对 RLE 的最佳 SIMD 加速适用于游程很长、使未压缩游程远大于 SIMD 寄存器的场景。在这种情况下，可以将 SIMD 寄存器的所有通道设为常量 `value`，从而将 `STORE` 指令数量按通道数倍减少 [7]。

我们提出一种名为 FastLanes-RLE（原文此处写作 Fastlanes-RLE）的新方案，它将 RLE 映射到 DELTA 并支持按统一转置布局重排存储。它面向 Velox [20] 和 DuckDB [25] 这类系统——它们更倾向于将解码后的 RLE 表示为紧凑的在途字典向量（compact in-flight Dictionary vectors），而非完全/急切解压的向量。这里的巧思在于：字典即 RLE 的游程值（Run Value）向量，因此可以包含重复项；而索引向量（Index Vector）每当新游程开始时单调加 1。对于包含大量短游程的向量，FastLanes-RLE 使用 16 位索引，其余情况使用 8 位索引。这些索引向量仅用每值 1 位进行 DELTA 编码。8 位情形下的基值存储可采用 3 位位打包，每值额外增加 0.375 位存储开销，使平均游程长度不超过 12 时压缩比都优于经典 RLE。对于更长的平均游程长度，应采用 0 位 DELTA 编码：先用 `memset` 将索引向量清零，再由异常机制插入其中的 `1`（我们将在后续工作中讨论此类机制）。

![图 7：FastLanes-RLE 编码与重排示意图](assets/fig7-fastlanes-rle.png)

**图 7：FastLanes-RLE：一种面向在途部分压缩向量 [20, 33] 的快速且紧凑的编码方案。** (a) 一个解压向量及其以两个向量（Run Values 与 Run Lengths）表示的经典 RLE 形式；(b) FastLanes-RLE 及其索引向量（Index Vector）如何进行 DELTA 编码；(c) FastLanes-RLE 按统一转置布局重排索引向量：与其他列兼容并支持快速解码。

## 3 实验评估

C++ FastLanes 库以 MIT 许可证开源发布，并将于 1 月 7 日上传至 `github.com/cwida/FastLanes`。我们现在通过实验评估以下问题：

- **(Q1)** 所提出的 FastLanes 1024 位交错位解包的绝对速度是多少？
- **(Q2)** 解码性能是否随 SIMD 宽度扩展，并在表 2 所列各平台间有何差异？
- **(Q3)** 标量代码能否从 1024 位交错和统一转置布局中受益？
- **(Q4)** 标量实现的性能如何，且编译器自动向量化与显式使用 SIMD 内建函数相比表现如何？
- **(Q5)** 所提出的统一转置布局如何影响解码性能，特别是针对具有顺序依赖的 LWC 方案（如 DELTA）？
- **(Q6)** 采用 FastLanes 会对端到端查询性能产生何种影响？

我们还研究了将位解包核函数与解码核函数融合实现所带来的性能收益。此外，在第 4 节将 FastLanes 与相关工作进行对比时，我们还会展示额外的微基准测试。

![图 8：1024 位交错布局的位解包性能](assets/fig8-bit-unpacking-performance.png)

**图 8：1024 位交错布局的位解包性能。** (1) `Scalar_T64` 将 64 位标量寄存器用作准 SIMD，比朴素 `Scalar` 快多达 8 倍。(2) `clang++` 能够完美自动向量化 `Scalar`，性能与显式 SIMD 内建函数持平。(3) 解码速度可达 70 元组/周期（ $T = 8, W = 1$ ）。除本图最左侧方框（单位为元组/周期，tuples/cycle）外，本文所有图表中均越低越好（单位为周期/元组，cycles/tuple）。

### 3.1 微基准测试

我们用 4 种不同方式实现了向 $T = \lbrace 8, 16, 32, 64 \rbrace$ 结果列进行位解包和解码：`Scalar`、`Scalar_T64`、`SIMD` 以及 `Auto-vectorized`。`Scalar` 代码每次解包/解码一个 `uintT` 值。`Scalar_T64` 实现将一个 `uint64` 变量视为包含 $64 / T$ 个 $T$ 位通道的准 SIMD 寄存器。

我们在实验中使用 `clang++`。为确保标量代码不被自动向量化，我们使用 `-O3 -mno-sse -fno-slp-vectorize -fno-vectorize` 为 `Scalar` 和 `Scalar_T`（译注：原文此处写作 `Scalar_T`，即前文 `Scalar_T64`）实现显式禁用了自动向量化器。

**表 2：实验所使用的硬件平台**

| 架构 | 标量 ISA | 最优 SIMD ISA | CPU 型号 | 频率 |
| --- | --- | --- | --- | --- |
| Intel Ice Lake | x86_64 | AVX512 | 8375C | 3.5 GHz |
| AMD Zen3 | x86_64 | AVX2 (256-bits) | EPYC 7R13 | 3.6 GHz |
| AMD Zen4 | x86_64 | AVX512 | Ryzen9 7950X | 4.5 GHz |
| Apple M1 | ARM64 | NEON (128-bits) | Apple M1 | 3.2 GHz |
| AWS Graviton2 | ARM64 | NEON (128-bits) | Neoverse-N1 | 2.5 GHz |
| AWS Graviton3 | ARM64 | NEON (128-bits) / SVE (variable) | modified Neoverse-V1 | 2.6 GHz |

`SIMD` 实现使用显式 SIMD 内建函数。需注意，对于 ARM64，所有 `SIMD` 实现均基于 NEON 指令，这是因为我们在 Graviton3 上的实验表明 SVE [30] 比 NEON 慢。最后，`Auto-vectorized` 实现与 `Scalar` 实现相同，区别仅在于未禁用自动向量化。

这些微基准测试旨在刻画纯 CPU 开销，对单个向量重复解压 3000 万次，因此所有数据均常驻 L1 缓存。我们报告每值 CPU 周期数（**越低越好！**），但对于 $T = 8$ 的位解包同时报告其倒数：每周期处理的值数量（因为该情形下每值周期数接近 0，难以分辨）。由于实验硬件跨越不同频率档次（高/中/低端、消费级与服务器级），相比经过时间，这些指标使跨平台对比更有意义。在支持睿频（CPU turbo scaling）的平台上我们均予以禁用，以保证时钟归一化稳定。

**位解包（Bit-unpacking）。** 从图 9 可以看到，打包数据的 1024 位交错甚至不会妨碍 `Scalar` 解码：其性能与朴素的“水平（horizontal）”（非交错）位打包布局持平。但只有交错布局提供了并行解码多个通道的机会，`Scalar_T64` 正是抓住了这一机会，在 8 位值上比 `Scalar` 快 8 倍。针对 **(Q1)**，图 8 展示了 FastLanes 解码的高速表现：得益于 SIMD，它在所有平台上均显著超越 `Scalar`——8 位类型为 40–70 倍，64 位类型为 3–4 倍。关于 **(Q2)**，我们可以看到 Graviton 平台的 SIMD 较弱，这一点在 64 位类型上尤为明显。Apple M1 同样只有 128 位 NEON，但显然具备更高的指令级并行度（ILP）。更宽的 SIMD 并不总是等同于更高性能：尽管支持 AVX512，Zen4 并未比 Zen3 更快。如果 CPU 使用两个 AVX2（256 位）单元来执行一条 AVX512 指令，这一现象是符合预期的。FastLanes 代码缺乏依赖且暴露出数据并行机会，使其能够受益于 CPU 的整体执行能力——即 ILP 与寄存器宽度的乘积。

![图 9：水平布局与 1024 位交错布局的标量位解包对比](assets/fig9-horizontal-vs-interleaved.png)

**图 9：水平布局与 1024 位交错布局对比。** 采用 1024 位交错的 `Scalar` 位解包性能与朴素水平布局持平（红线 = 蓝线）。位交错方法使 `Scalar_T64`（绿线）可快达 8 倍（Ice Lake）。（译注：原文图注此处写作 `red=blue` 与 `Scalar_T64 (green)`，但图 9 实际图例中 `Scalar Horizontal` 为红线、`Scalar Interleaved` 为绿线、`Scalar_T64 Interleaved` 为蓝线。）

![图 10：全位宽与全平台的 FastLanes DELTA 解码性能](assets/fig10-delta-decoding-performance.png)

**图 10：覆盖所有位宽与平台的 FastLanes DELTA 解码性能：**`Auto-vectorized` 表现极佳。此外，`Scalar_T64` 也受益于统一转置布局中的数据并行性，而 `Scalar` 则无法受益，可能比 `SIMD` 慢超过 40 倍。

![图 11：融合 1024 位交错位解包与 FOR 解码的性能提升](assets/fig11-fusing-unpack-for-performance.png)

**图 11：将 1024 位交错位解包与解码（FOR）融合可提升性能（Ice Lake）。**

图 8 凸显出三点：(1) 对于不同的 $T$，`Scalar_T64` 确实比 `Scalar` 快 $\frac{64}{T}$ 倍 **(Q3)**；(2) `clang++` 可以自动向量化我们的 `Scalar` 代码，性能与显式内建函数（记为 `SIMD`）持平 **(Q4)**；(3) 对于 SIMD 并行度最大的 8 位类型，FastLanes 每周期可解压 70 个元组 **(Q1)**。第 (2) 点意味着在未来系统中集成 FastLanes 时，我们建议直接使用标量代码路径；事实上，对于本文描述的核函数，仅使用 `Scalar_64`（译注：原文此处写作 `Scalar_64`，即前文 `Scalar_T64`）代码就已足够。这一结果显著增强了 FastLanes 的面向未来性。

**统一转置布局（Unified Transposed Layout）。** 我们针对 **(Q5)** 在全部六个硬件平台上进行了 DELTA 解码实验。图 10 表明，统一转置布局——即重排元组以打破顺序依赖的思路——同样惠及我们的 `Scalar_T64` 代码路径，它将 `uint64` 标量寄存器当作 $8 \times 8$ 位、 $4 \times 16$ 位或 $2 \times 32$ 位的 SIMD 寄存器使用。就标量性能而言，同频下 M1 超过 Ice Lake。值得注意的是，Graviton 和 Zen3 在 8 位和 16 位数字上的标量加法比在 32 位和 64 位上更慢。Graviton 平台再次表现出较弱的 SIMD 能力。整体性能同样可以非常高，例如在较快平台上 8 位 DELTA 解码可超过每周期 40 个元组。大多数 DELTA 解码会发生在较大数据类型（32 位、64 位）上，但 FastLanes-RLE（后文评估）在 16 位通道中采用了极快的 1 位解码。

由于位解包和 FastLanes 解码使用无依赖指令，列数据内容对性能毫无影响。只有位宽起作用，因此我们评估了所有位宽[^5]。

**融合位打包与解码（Fusing Bit-packing and Decoding）。** 我们针对所有位打包宽度 $W$ 和解包后类型宽度 $T \le W$ （译注：原文此处印作 $T \le W$，按第 2.2 节与清单 2 应为 $W \lt T$ ，对应 116 个核函数）生成的 116 个位解包核函数，可以与 DELTA、FOR、DICT 和 FastLanes-RLE 的解码核函数融合为同时完成解包与解码的单个核函数。融合的好处在于省去了位解包末尾的 `STORE` 指令以及解码开头的 `LOAD` 指令。图 11 表明融合确实提高了解压速度。

在解码为压缩向量的情形下，DICT 和 FOR 无需融合（此时解码本身就是位解包——因此我们不对这两种方案单独做微基准测试）。而将 DELTA 解码为压缩 FOR 向量时，则可以使用融合；此时只需为每个向量维护 MinMax 统计信息，并在解码前从基值中减去 Min 即可。

### 3.2 端到端查询性能

我们还将 FastLanes 集成到实验性向量化查询处理器 Tectorwise [12] 中，运行了完整的查询流水线。我们创建了一张含单列 `COL` 的表 `TAB`，包含 $10 \times 2^{28}$ 个 `uint32` 整数值（10 GB），并在 Ice Lake 平台上对查询 `SELECT SUM(COL) FROM TAB` 进行了基准测试。

![图 12：Ice Lake 上不同位宽与线程数的端到端查询耗时](assets/fig12-end-to-end-query-performance.png)

**图 12：Ice Lake 上不同 `COL` 位宽与线程数（T）下 `SELECT SUM(COL) FROM TAB` 的运行时间。** 带解压扫描（折线）超越普通数组扫描（水平线）的交叉点，从 `Scalar` 解码所需的至少 4 倍压缩比（约 8 位）移动到了 FastLanes 仅需 25% 压缩（约 24 位）。注意随着线程数增加，交叉点（粗虚线）略微右移，因为 RAM 带宽变得更为稀缺。此时 FastLanes 可将端到端性能相比未压缩提升多达 7 倍，相比标量提升多达 4 倍。

图 12 展示了该查询的性能随列值域的变化情况，列值从值域 $[0\text{-}2^W\rangle$ 均匀随机生成。我们运行了未修改的 Tectorwise 查询（从 `uint32` 数组读取 `COL`）以及两个修改版本（FastLanes 与 Scalar），它们扫描压缩后的 `COL`——每个值按 $W$ 位进行位打包。在所有情形下数据均常驻 RAM。针对 **(Q6)**，我们由此看到：尽管需要解压，从 FastLanes 读取通常仍会使查询**更快**，因为查询所需的 RAM 带宽更少。并行执行加剧了 RAM 瓶颈：在 8 线程下，相比未压缩版本我们观察到高达 7 倍的端到端性能提升（相比 Scalar 达 4 倍）。FastLanes 将查询变快的交叉点从超过 4 倍压缩比的数据（Scalar）大幅拓展到几乎任意数据。

## 4 相关工作

二十多年来，研究人员一直尝试利用 SIMD 指令提升数据库系统性能 [14, 38]。其中大量工作聚焦于数据压缩与解压缩的 SIMD 化 [15, 16, 21, 22, 27, 29, 31, 37]。关于这些 SIMD 化压缩方案的综述见 [3, 7]。

**位打包（Bit-packing）。** Zukowski 等人提出以相同位宽顺序位打包 128 个整数 [39]。Schlegel 等人将这种布局称为水平布局（horizontal）[27]。Willhalm 等人提出了面向水平布局的 SIMD 化位解包 [35]。除水平布局外，Schlegel 等人还提出了 $k$ 路垂直布局（ $k$-way vertical layout）[27]，将每 $k$ 个连续的位打包值分散到连续的内存字中。这种垂直思路也被称为交错布局（interleaved layout），本文沿用这一术语。这种分布使位打包值落入不同 SIMD 通道，避免了水平布局所需的额外 `PERMUTE` 指令。Lemire 等人使用 4 路垂直布局（ $k = 4$ ）在带 SSE 寄存器的 CPU 上对 32 位整数的位解包进行 SIMD 化 [16]。此外，Habich 等人针对 AVX2 和 AVX512 寄存器使用了 8 路和 16 路垂直布局 [10]。然而，这些布局并未涵盖表 1 中讨论的所有挑战：它们与特定 SIMD 宽度绑定，未解决作用于解码后数据的 LWC（如 DELTA）中的顺序数据依赖问题，也未处理与此相关的不同数据类型宽度问题。

![4 路布局与 1024 位交错布局在 T=32 下的位解包对比](assets/fig13-4way-vs-1024bit-interleaved.png)

**图 13：4 路布局与 1024 位交错布局的位解包对比， $T = 32$ （Ice Lake）。** 4 路布局无法利用宽 SIMD 寄存器，在 AVX2 和 AVX512 上分别存在 2 倍和 4 倍的性能惩罚。

图 13 显示，4 路布局在 AVX2 和 AVX512 ISA 上仅略微变快。另一方面，交错布局在 AVX2 和 AVX512 上分别快了 2 倍和 4 倍。这证实了 4 路布局无法利用更宽的寄存器，而 1024 位交错布局可以。

除侧重解压速度的位打包布局外，还有一些更侧重过滤扫描（filter scan）的位打包布局，BitWeaving [18] 和 ByteSlice [8] 即是其中两个例子。BitWeaving 提出了两种新颖的位打包数据布局：HBP 和 VBP。这些布局允许在过滤扫描期间充分利用 SIMD 寄存器的全部位级并行性。HBP 更侧重支持高效查找操作，而 VBP 提供更快的过滤扫描。ByteSlice 尝试以逐字节（而非逐比特）方式应用所有 BitWeaving 技术，以同时实现快速查找与快速过滤扫描。然而，BitWeaving 与 ByteSlice 都未提供快速高效的方法来真正解压数据。Polychroniou 等人提出了面向 VBP 布局的 SIMD 化位解包 [24]，但其报告的性能比我们的 1024 位交错布局大约慢 30 倍。

**DELTA 编码**是一种通过将每个整数替换为其与前一个整数之差来编码整数序列的 LWC [19]。DELTA 通常叠放在位打包之上，以减少表示数值所需的位数。尽管提升了压缩比，DELTA 解码与位打包结合时会成为瓶颈。学界已提出三种对 DELTA 解码进行数据并行化的方法：垂直计算（vertical computation）[36]、水平计算（horizontal computation）[11, 17] 和 SIMD 化树状计算（SIMDized tree computation）[36]。垂直计算基于非顺序访问模式的 SIMD `SCATTER`/`GATHER` 指令；遗憾的是，这些指令代价高昂，并不能加快解码 [36]。水平计算将 DELTA 解码的复杂度从 $O(n)$ 降至 $\log(n)$，这是借助 SIMD `SHIFT` 指令实现的；然而，这些指令并非在所有 ISA 中都存在，模拟它们代价高昂。最后，树状方法基于 Guy 等人的工作 [4]，同样依赖 `SCATTER`/`GATHER` 指令 [36]。

**表 3：所有已提出的 SIMD DELTA 解码方法汇总。解压代价（Decompression Cost）是解码 $S$ 个值所需的 `ADD` 指令数，压缩开销（Compression Overhead）是所需的额外比特数。**

| 方法 | 解压代价 | 压缩开销 | 缺点 |
| --- | --- | --- | --- |
| Scalar [19] | $S$ | $0$ | 数据依赖（Data dependent） |
| Four Cursor [3] | $S$ | $\frac{4 \cdot T}{N}$ | 数据依赖（Data dependent） |
| Vertical [36] | $2$ | $0$ | 随机访问（Random access） |
| Horizontal [11] | $\log S$ | $0$ | 效率不高（Not efficient） |
| Tree [36] | $2$ | $0$ | 随机访问（Random access） |
| D4 [16] | $1$ | $\log S$ | 压缩比（Compression ratio） |
| DM [16] | $2$ | $\log \frac{(S + S - 1 + \cdots + 1)}{S}$ | 压缩比（Compression ratio） |
| Unified Transposed Layout | $1$ | $\frac{1024}{S}$ | - |

![图 14：统一转置布局与 D4、DM 布局的位宽对比](assets/fig14-unified-transposed-vs-d4-dm.png)

**图 14：统一转置布局由于保持相邻值之间的差分（DELTA），所需比特数少于 D4 和 DM。** (a) 统一转置布局：最大差分为 6，因此向量可用每值 3 位进行位打包；(b) `D4` 数据布局：最大差分变为 19，因此每个值需要 5 位进行位打包；(c) `DM` 数据布局：最大差分变为 18，因此每个值需要 5 位进行位打包。

水平计算的 SIMD 实现可视为现有最优方法 [36]。该实现依赖于将比特整体向右任意移动若干位的 `SHIFT` 指令，但该指令仅存在于 SSE 寄存器中。Zhang 等人提出通过两条 `SET` 指令和 `ALIGNR` 指令模拟 `SHIFT` 指令，将该实现扩展至 AVX-512 [36]。该实现每 16 个整数需要 12 条指令。与 FastLanes 相比，可见这种 SIMD 化并未解决前文提及的所有挑战：首先，数据依赖依然存在；其次，这些实现并非为支持所有 SIMD ISA 而设计。

![图 15：统一转置布局与其他 DELTA 解码方法的性能对比](assets/fig15-delta-decoding-comparison.png)

**图 15：在统一转置布局上进行 DELTA 解码比替代方案快 3–40 倍（Ice Lake）。** 注意，由于需要 `_mm512_alignr_epi` 指令，AVX512 水平计算在 $T = 8$ 和 $T = 16$ 时退回为标量实现。

与其对朴素 DELTA 布局的解码部分进行 SIMD 化，若干研究转而改变 DELTA 的数据布局。Lemire 等人 [16] 提出了两种方法：DM 和 D4。这两种方法的核心思想是保存相邻批次（batches）数值之间的差分，而非相邻数值之间的差分。如图 14b 所示，D4 按批次逐元素做差，而 DM（图 14c）则用下一批次减去上一批次的最后一个值。虽然 D4 提供了更多数据并行性，但问题在于差分值变大了，因为它们是距离更远的数值之差。在 D4 中，差值增大为 4 倍，通常使压缩因子按 $\log_2(4)$ 降低，即降低 2 倍（译注：指每值多出 $\log_2(4) = 2$ 比特）。遗憾的是，为支持更宽的 SIMD 寄存器，需要更大的批次，从而进一步增加这一开销。

另一种为缓解数据依赖问题而提出的布局是四游标布局（four cursors layout）[3]。其核心思想是保存更多基值，从而可以无依赖地并行解码更多数值。图 4c 已展示了这种布局。注意，尽管我们无法使用 SIMD 指令同时解码这四个值，但它允许宽发射标量 CPU 在同一个标量循环内操作四个游标，从而获得更好的 ILP。

图 15 展示了表 3 所汇总的 DELTA 解码方法的性能。水平方法的性能表现并不一致，因为关键 SIMD 指令并非在所有寄存器与通道宽度组合上都可用。四游标方法相比 `Scalar` 略有提升。统一转置布局遥遥领先、速度最快。它确实增加了每个向量的基值数量：从 1 增加到 $S$（即通道数 $1024 / T$）。存放差分的位打包向量占用 $W \times 1024$ 位，每个基值占用 $W$ 位（译注：原文此处写作每个基值 $W$ 位并紧接得出每值 1 位开销；按非压缩基值各占 $T$ 位、共 $1024 / T$ 个基值计，总计恰为 1024 位即每值 1 位），因此开销为每值 1 位。但基值是递增的，因此可以在行组（row-group）头部对连续向量的所有基值进行 DELTA 编码。由于每个向量的每个通道有 $T$ 个值，而 $T$ 个 $W$ 位值之和需要 $W + \log(T)$ 位，故一个经 DELTA 编码的基值可用 $W + \log(T) + 1$ 位存储，其中的 $+1$ 是因为这些基值本身也需要（未压缩的）基值。由于 1024 个主数值需要 $1024 / T$ 个基值，对基值进行 DELTA 编码可将基值开销从 1 降至 $(B + \log(T) + 1) / T$ 位/值（译注：此处原文用 $B$ 表示差分位宽 $W$）。例如，对于 $T = 64$ 位数据类型以及可装入 $W = 7$ 位的 DELTA，额外开销为 $((7 + \log(64) + 1) / 64) = 0.21$ 位/值。因此每值 $W = 7$ 位变为 7.21 位/值（3% 开销）。

![图 16：RLE 解码性能对比](assets/fig16-rle-decoding-comparison.png)

**图 16：RLE 解码对比：Scalar、SIMDized 与 FastLanes-RLE（Ice Lake）。** 除游程长度大于 333（即 1024 值向量中平均 3 个游程）的情形外，FastLanes-RLE 均快得多。

**RLE** 已被证明在列式数据库中非常有用 [2]。与其他 LWC 相比，RLE 在本质上有所不同：其他 LWC 将原始数据表示为小整数序列，而 RLE 减少了表示原始数据所需的数值数量。由于涉及可变数量的数值，对 RLE 进行数据并行化极具挑战性。尽管如此，已有若干将 RLE SIMD 化的尝试。RLE 的编码部分已在 [15, 21, 31] 中实现 SIMD 化。对于 RLE 的解码部分，Damme 等人提出了一种可视为现有最优水平的新实现 [7]。我们在引入 FastLanes-RLE 时已讨论过该方案，此处称之为 `SIMDized RLE`。

图 16 显示，当游程短于 333（即在所测 1024 值向量中多于 3 个游程）时，FastLanes-RLE 显著快于其他方案。原因有二。首先，`SIMDized RLE` 和 `Scalar` 都会遭受分支预测失败。这发生在存储新游程时，因为需要走另一条路径加载新值，且游程越多、该分支触发越频繁。其次，`SIMDized RLE` 方法无法充分利用 SIMD 寄存器的全部宽度，因为下一条 `STORE` 指令可能会覆盖前一条 `STORE` 指令所存储的大部分值。

在介绍 FastLanes-RLE 时我们已提到，对于平均长度 $\le 12$ 的游程（在图 16 中对应一个向量内超过 80 个游程），其压缩比更优；但在更长游程上开始变差，因为其游程长度（Run Lengths）需要每值 1.375 位（ $W = 1$ 加上用于基值的 $(1 + \log(16) + 1) / 16$，因为 FastLanes-RLE 依赖 $W = 1, T = 16$ 的 FastLanes-DELTA）。然而，RLE 压缩比通常并不主要取决于游程长度，而是取决于游程值（Run Values），当游程值是字符串时更是如此。此外，我们关于级联编码（cascading encodings，即压缩游程值和 DELTA 基值）以及异常处理方案的未来工作，将通过面向长游程向量转向以 1 位作为异常项的 0 位 DELTA 存储，进一步改善 FastLanes-RLE 的压缩比。

## 5 结论与未来工作

当前数据库系统仅在有限程度上受益于 SIMD 所能带来的潜力 [23, 24, 38]。随着 CPU 主频和核心数增长趋缓，这仍然是获取性能收益的重要机会。在我们的愿景中，需要从重新设计基础——数据存储——着手以抓住这一机遇。这正是 FastLanes 提出一种新数据布局的原因：它在数据并行硬件上创造了独立工作的机会。除 SIMD 外，我们指出其他流行的数据并行硬件还包括 GPU 和 TPU，而且我们正处于硬件持续创新的时代。FastLanes 的核心要旨在于，这个时代需要一种消除顺序解码依赖的数据格式，因此其关键思想是将元组按特殊的“04261357”（译注：原文此处印作 `"04261357"`，按图 6 与第 2.4 节证明应为 `"04261537"`） $8 \times 16$ 瓦片顺序重新排列。

FastLanes 可以用虚拟（且面向未来）的 1024 位寄存器上的简单操作来表达所有常见的 LWC 解码方法，这些操作能够高效映射到现有 SIMD 指令集，正如我们在 Intel、AMD、Apple 和 AWS 硬件上的实验所示。

我们没有孤立地审视数值解码，而是将其置于数据库系统上下文中考察：解压缩是流水线的一部分，应与硬件资源限制保持平衡；列并非孤立地被完整解码，而是增量地（逐向量）作为查询流水线的源头被解码，供后续进一步处理，且一次扫描会解码多个不同的列；同时，解码基础设施属于（向量化）软件子系统的一部分 [13]，在日益异构的硬件环境中，代码可移植性对于控制开发成本与技术债至关重要。

FastLanes 还拥有一条标量代码路径，它在紧凑数据类型上暴露的数据并行性甚至使标量解码相比朴素的顺序位打包存储获得了加速。一项关键结果是，现代编译器可以完全自动向量化这条标量代码路径，且相比显式 SIMD 内建函数没有任何性能惩罚。这使得 FastLanes 具备极高的可移植性。

FastLanes 的性能优势始于大幅提速的解压缩：我们的位解包结合 FOR 与 DELTA 解压，往往比朴素的顺序位打包布局快一个数量级（甚至更多）。我们还证明，与直接扫描内存数组相比，常驻 RAM 的查询在 FastLanes 压缩数据上甚至可以运行得更快。

**未来工作。** 我们提出的核函数（如 FastLanes-RLE）并非以完全/急切解压为目标，而是面向部分解压为*压缩向量表示（compressed vector representations）*。此类向量表示以远小于完全解压值的通道宽度将向量数据存放在紧凑数组中，从而为流水线上层的关系算子利用压缩执行创造了机会 [2, 6, 20, 25, 33, 34]。

后续研究可验证 FastLanes 所创造的数据并行性是否同样适合在 TPU 和 GPU 等大规模并行硬件上高效扫描和处理数据 [28]。

在 FastLanes 中，我们的目标不仅是提升 LWC 解码速度，还包括提升压缩比。我们正在研究*级联 LWC（cascading LWCs）* [26] 的思路——将多种压缩方法层叠组合，并与各类异常处理方案结合——其最终目标是降低大数据格式对 zstd、Snappy 乃至 LZ4 等通用压缩方法的依赖，因为这些方法的解码速度比 FastLanes 慢数个数量级，制约了系统性能。

我们将完整系统在端到端基准测试上的评估留作未来工作。我们计划将 FastLanes 集成到一个完整的开源、面向未来的大数据文件格式中。级联压缩意味着每个逻辑列块可能存储在多个递归压缩的物理子列块中，这涉及在行组、数据块和元数据组织方面做出并评估诸多设计决策。

## 参考文献

1. [n.d.]. Apache Parquet. http://parquet.apache.org/.
2. Daniel J. Abadi, Samuel Madden, and Miguel Ferreira. 2006. Integrating compression and execution in column-oriented database systems. In *Proceedings of the ACM SIGMOD*, Surajit Chaudhuri, Vagelis Hristidis, and Neoklis Polyzotis (Eds.). ACM, 671–682.
3. A Afroozeh. 2020. Towards a New File Format for Big Data: SIMD-Friendly Composable Compression. https://homepages.cwi.nl/~boncz/msc/2020-AzimAfroozeh.pdf
4. Guy E. Blelloch. 2004. Prefix sums and their applications. (5 2004). https://doi.org/10.1184/R1/6608579.v1
5. Peter A. Boncz, Marcin Zukowski, and Niels Nes. 2005. MonetDB/X100: Hyper-Pipelining Query Execution. In *CIDR*.
6. Biswapesh Chattopadhyay, Priyam Dutta, Weiran Liu, Ott Tinn, Andrew McCormick, Aniket Mokashi, Paul Harvey, Hector Gonzalez, David Lomax, Sagar Mittal, Roee Aharon Ebenstein, Nikita Mikhaylin, Hung ching Lee, Xiaoyan Zhao, Guanzhong Xu, Luis Antonio Perez, Farhad Shahmohammadi, Tran Bui, Neil McKay, Vera Lychagina, and Brett Elliott. 2019. Procella: Unifying serving and analytical data at YouTube. *PVLDB* 12(12) (2019), 2022–2034.
7. Patrick Damme, Dirk Habich, Juliana Hildebrandt, and Wolfgang Lehner. 2017. Lightweight Data Compression Algorithms: An Experimental Survey (Experiments and Analyses). In *EDBT*.
8. Ziqiang Feng, Eric Lo, Ben Kao, and Wenjian Xu. 2015. ByteSlice: Pushing the Envelop of Main Memory Data Processing with a New Storage Layout. In *Proceedings of the 2015 ACM SIGMOD International Conference on Management of Data, Melbourne, Victoria, Australia, May 31 - June 4, 2015*, Timos K. Sellis, Susan B. Davidson, and Zachary G. Ives (Eds.). ACM, 31–46.
9. Jonathan Goldstein, Raghu Ramakrishnan, and Uri Shaft. 1998. Compressing Relations and Indexes. In *Proceedings of the Fourteenth International Conference on Data Engineering, Orlando, Florida, USA, February 23-27, 1998*, Susan Darling Urban and Elisa Bertino (Eds.). IEEE Computer Society, 370–379.
10. Dirk Habich, Patrick Damme, Annett Ungethüm, and Wolfgang Lehner. 2018. Make Larger Vector Register Sizes New Challenges? Lessons Learned from the Area of Vectorized Lightweight Compression Algorithms. In *Proceedings of the Workshop on Testing Database Systems (Houston, TX, USA) (DBTest'18)*. Association for Computing Machinery, New York, NY, USA, Article 8, 6 pages.
11. W. Daniel Hillis and Guy L. Steele. 1986. Data Parallel Algorithms. *Commun. ACM* 29, 12 (dec 1986), 1170–1183.
12. Timo Kersten, Viktor Leis, Alfons Kemper, Thomas Neumann, Andrew Pavlo, and Peter A. Boncz. 2018. Everything You Always Wanted to Know About Compiled and Vectorized Queries But Were Afraid to Ask. *Proc. VLDB Endow.* 11, 13 (2018), 2209–2222.
13. Harald Lang, Tobias Mühlbauer, Florian Funke, Peter A. Boncz, Thomas Neumann, and Alfons Kemper. 2016. Data Blocks: Hybrid OLTP and OLAP on Compressed Storage Using Both Vectorization and Compilation. In *Proceedings of the 2016 International Conference on Management of Data (San Francisco, California, USA) (SIGMOD '16)*. Association for Computing Machinery, New York, NY, USA, 311–326.
14. Harald Lang, Linnea Passing, Andreas Kipf, Peter Boncz, Thomas Neumann, and Alfons Kemper. 2020. Make the most out of your SIMD investments: counter control flow divergence in compiled query pipelines. *The VLDB Journal* 29, 2 (01 May 2020), 757–774.
15. Florian Lemaitre, Arthur Hennequin, and Lionel Lacassagne. 2020. How to Speed Connected Component Labeling up with SIMD RLE Algorithms. In *Proceedings of the 2020 Sixth Workshop on Programming Models for SIMD/Vector Processing (San Diego, CA, USA) (WPMVP'20)*. Association for Computing Machinery, New York, NY, USA, Article 2, 8 pages.
16. Daniel Lemire and Leonid Boytsov. 2015. Decoding billions of integers per second through vectorization. *Software: Practice and Experience* 45 (01 2015).
17. Daniel Lemire, Leonid Boytsov, and Nathan Kurz. 2016. SIMD Compression and the Intersection of Sorted Integers. *Softw. Pract. Exper.* 46, 6 (jun 2016), 723–749.
18. Yinan Li and Jignesh Patel. 2013. BitWeaving: Fast scans for main memory data processing. *Proceedings of the ACM SIGMOD International Conference on Management of Data*, 289–300.
19. Wee Keong Ng and Chinya V. Ravishankar. 1997. Block-Oriented Compression Techniques for Large Statistical Databases. *IEEE Trans. on Knowl. and Data Eng.* 9, 2 (March 1997), 314–328.
20. Pedro Pedreira, Orri Erling, Maria Basmanova, Kevin Wilfong, Laith S. Sakka, Krishna Pai, Wei He, and Biswapesh Chattopadhyay. 2022. Velox: Meta's Unified Execution Engine. *Proc. VLDB Endow.* 15, 12 (2022), 3372–3384.
21. Johannes Pietrzyk, Annett Ungethüm, Dirk Habich, and Wolfgang Lehner. 2018. Beyond Straightforward Vectorization of Lightweight Data Compression Algorithms for Larger Vector Sizes. In *Grundlagen von Datenbanken*.
22. Jeff Plaisance, Nathan Kurz, and Daniel Lemire. 2015. Vectorized VByte Decoding. *ArXiv* (2015).
23. Orestis Polychroniou, Arun Raghavan, and Kenneth A. Ross. 2015. Rethinking SIMD Vectorization for In-Memory Databases. In *ACM SIGMOD*, Timos K. Sellis, Susan B. Davidson, and Zachary G. Ives (Eds.). ACM, 1493–1508.
24. Orestis Polychroniou and Kenneth A. Ross. 2015. Efficient Lightweight Compression Alongside Fast Scans. In *Proceedings of the 11th International Workshop on Data Management on New Hardware (Melbourne, VIC, Australia) (DaMoN'15)*. Association for Computing Machinery, New York, NY, USA, Article 9, 6 pages.
25. Mark Raasveldt and Hannes Mühleisen. 2020. Data Management for Data Science - Towards Embedded Analytics. In *10th Conference on Innovative Data Systems Research, CIDR 2020, Amsterdam, The Netherlands, January 12-15, 2020, Online Proceedings*. www.cidrdb.org. http://www.duckdb.org
26. Vijayshankar Raman and Garret Swart. 2006. How to Wring a Table Dry: Entropy Compression of Relations and Querying of Compressed Relations. In *Proceedings of the 32nd International Conference on Very Large Data Bases (Seoul, Korea) (VLDB '06)*. VLDB Endowment, 858–869.
27. Benjamin Schlegel, Rainer Gemulla, and Wolfgang Lehner. 2010. Fast integer compression using SIMD instructions. 34–40.
28. Anil Shanbhag, Bobbi W. Yogatama, Xiangyao Yu, and Samuel Madden. 2022. Tile-Based Lightweight Integer Compression in GPU. In *Proceedings of the 2022 International Conference on Management of Data (Philadelphia, PA, USA) (SIGMOD '22)*. Association for Computing Machinery, New York, NY, USA, 1390–1403.
29. Alexander A. Stepanov, Anil R. Gangolli, Daniel E. Rose, Ryan J. Ernst, and Paramjit S. Oberoi. 2011. SIMD-Based Decoding of Posting Lists. In *Proceedings of the 20th ACM International Conference on Information and Knowledge Management (Glasgow, Scotland, UK) (CIKM '11)*. Association for Computing Machinery, New York, NY, USA, 317–326.
30. Nigel Stephens, Stuart Biles, Matthias Boettcher, Jacob Eapen, Mbou Eyole, Giacomo Gabrielli, Matt Horsnell, Grigorios Magklis, Alejandro Martinez, Nathanaël Prémillieu, Alastair Reid, Alejandro Rico, and Paul Walker. 2018. The ARM Scalable Vector Extension. *CoRR* abs/1803.06185 (2018).
31. Annett Ungethüm, Johannes Pietrzyk, Patrick Damme, Dirk Habich, and Wolfgang Lehner. 2018. Conflict Detection-Based Run-Length Encoding - AVX-512 CD Instruction Set in Action. 96–101.
32. Annett Ungethüm, Johannes Pietrzyk, Patrick Damme, Alexander Krause, Dirk Habich, Wolfgang Lehner, and Erich Focht. 2020. Hardware-Oblivious SIMD Parallelism for In-Memory Column-Stores. In *10th Conference on Innovative Data Systems Research, CIDR 2020, Amsterdam, The Netherlands, January 12-15, 2020, Online Proceedings*. www.cidrdb.org.
33. Richard Michael Grantham Wesley and Pawel Terlecki. 2014. Leveraging Compression in the Tableau Data Engine. In *Proceedings of the 2014 ACM SIGMOD International Conference on Management of Data (Snowbird, Utah, USA) (SIGMOD '14)*. Association for Computing Machinery, New York, NY, USA, 563–573.
34. Till Westmann, Donald Kossmann, Sven Helmer, and Guido Moerkotte. 2000. The Implementation and Performance of Compressed Databases. *SIGMOD Rec.* 29, 3 (sep 2000), 55–67.
35. Thomas Willhalm, Nicolae Popovici, Yazan Boshmaf, Hasso Plattner, Alexander Zeier, and Jan Schaffner. 2009. SIMD-Scan: Ultra Fast in-Memory Table Scan Using on-Chip Vector Processing Units. *Proc. VLDB Endow.* 2, 1 (aug 2009), 385–394.
36. Wangda Zhang, Yanbin Wang, and Kenneth Ross. 2020. Parallel Prefix Sum with SIMD. (09 2020).
37. Wayne Zhao, Xudong Zhang, Daniel Lemire, Dongdong Shan, Jian-yun Nie, Hongfei Yan, and Ji-Rong Wen. 2015. A General SIMD-Based Approach to Accelerating Compression Algorithms. *ACM Transactions on Information Systems* 33 (02 2015).
38. Jingren Zhou and Kenneth A. Ross. 2002. Implementing Database Operations Using SIMD Instructions. In *Proceedings of the 2002 ACM SIGMOD International Conference on Management of Data (Madison, Wisconsin) (SIGMOD '02)*. Association for Computing Machinery, New York, NY, USA, 145–156.
39. Marcin Zukowski, Sándor Héman, Niels Nes, and Peter A. Boncz. 2006. Super-Scalar RAM-CPU Cache Compression. In *Proceedings of the 22nd International Conference on Data Engineering, ICDE 2006, 3-8 April 2006, Atlanta, GA, USA*, Ling Liu, Andreas Reuter, Kyu-Young Whang, and Jianjun Zhang (Eds.). IEEE Computer Society, 59.

[^1]: 该思路与 [32] 类似，但由于 SIMD 宽度与数据布局相互影响，我们面向具体的 1024 位宽度进行设计。我们没有试图用内建函数覆盖所有 ISA，而是为简单的 `FLMM1024` 指令集提供可被自动向量化的标量实现。
[^2]: 我们本来也可以选择 2048 或 4096 位；我们之所以采取保守选择，是因为布局块大小会随之增长：一个包含 1024 个 W 位宽编码值的块恰好装入 W 个 `FLMM1024` 寄存器中。更大的块大小会导致更差的压缩比，因为位打包的位宽取决于块的值域（使用异常机制去除离群值有助于缓解此问题）。它们还会增大扫描子系统所受的最小向量大小（即访问粒度）。
[^3]: 注意，跨通道比特溢出在 `ADD` 算子中同样存在风险。然而，由于 SIMD ISA 不支持溢出检测，使用 SIMD ISA 进行求和本来就必须采用防溢出技术以保证正确性。因此对于 `ADD`，我们可以假设不会发生溢出。
[^4]: 即使查询处理器能够处理各自具有不同数值顺序的列向量（例如为每列附带各自恢复顺序的选择向量），这也很可能会因需要间接内存访问而带来性能惩罚，并将我们格式的适用范围局限在能够做到这一点的系统上。因此我们强制要求能够以相同顺序检索所有列的数据。
[^5]: 关于（有序的）DELTA 列，我们最后认为，即使解压后保持元组顺序处于转置状态，后续查询性能也不太可能受到影响，因为转置引起的置换仅限于单个 1024 向量内部、因而是局部的，从而在很大程度上保留了列的原有顺序。
