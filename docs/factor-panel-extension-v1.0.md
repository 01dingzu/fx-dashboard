# fx-dashboard 驱动因子面板扩展方案 v1.0

> 状态：**方案 v1.0 已完成首期实施（M1 + M2 核心）**，2026-12-24。勘察与实测基于同日快照。
> 原方案为「只设计，不实现」；用户拍板首期范围后已按下方口径落地，实施差异集中记在 §0.1。

## 0.1 · 首期实施记录（2026-12-24）

**用户拍板**：只做围绕 CNY 的 5 个对 —— `USD/CNY`、`HKD/CNY`、`JPY/CNY`、`EUR/CNY`、`KRW/CNY`（对应用户口述的 CNY/USD、CNY/HKD、CNY/JPY、CNY/EUR、CNY/KRW，方向按项目 catalog 的 `XXX/CNY` 口径）。

**与方案的两处实质差异**：

| 项 | 方案 M1 写法 | 实际落地 | 原因 |
|---|---|---|---|
| 新驱动数据源 | Yahoo `DX-Y.NYB` / `CL=F` | **FRED `fredgraph.csv`** 6 条序列 | 实测本机 Yahoo query1/query2 全部 403，且新 symbol 的 20 年 `period1/period2` 回看需逐个赌；FRED 2026-12-24 实测全部 HTTP 200、有效条数 5255–14027、起点早于 20 年窗口，且官方免费无需 key。方案附录记的「2026-08 起 FRED 静默封锁」已失效 |
| 交叉驱动 | `safe-rmb-rates.json` 单列 `column` | **不用于本批 5 对** | 14 列共享同一个 CNY 分母，直接当驱动会算成恒等式同源（HKD 列 ≈ USD 列 × 常数）。改用 FRED `DEXUSEU`/`DEXJPUS`/`DEXKOUS`/`DEXHKUS`（对方货币兑美元），与 CNY 分母无关 |

**落地清单**：`scripts/update-data.mjs` 新增第 6 任务与 `FACTOR_MAP`；`data/factor-*.json` 6 个新文件（各约 5000 条）；新增 `js/factor-pairs.js`；`js/factor-quant.js` 扩 `DRIVERS` 11→19、补 `GROUP_DRIVERS`、`pickDrivers` 改配置化 + 列级同源排除、共线阈值 0.995→0.90、N<60 标记；`index.html` 引入新脚本并更新 cache-busting。

**Q2–Q5 默认取值**（用户未逐项拍板，按方案建议）：Q2 低频只做背景卡 → 本批不涉及（M3）；Q3 中债 10Y → 跳过，只保留美债三序列；Q4 同源阈值 → 已下调 0.90，并用 `excludeFor` 精确排除 `EUR/CNY` 的 `USDIDX`；Q5 M3 → 不纳入本批。

**验收**：`data-stats.mjs` 29 文件 / 可疑 0 / 退出码 0；Node 断言 31/31；浏览器因素面板冒烟 45/45（5 个对驱动集完全匹配、N 均 >2400、无运行时报错）。

**已知边界**：`KRW/CNY` 不在 dashboard 默认播种的 6 个 fx 内，需在添加面板手动选一次；加入后配置自动生效（冒烟已模拟该路径验证）。

## 0 · 摘要

**一句话结论**：不要新建"汇率分析层"。项目里已经有一套能算 Pearson r / r² / β / 方向一致率并挂分组徽标的驱动因子引擎（`js/factor-quant.js`），真正缺的是**驱动序列池只有 11 条、且按数组顺序硬截断到 8 条**。本方案的核心是**扩池 + 配置化选择**，复用既有计算与渲染，改动面比新建一套小一个量级。

### 三条关键决策

| 编号 | 决策 | 理由 |
|---|---|---|
| D1 | 复用 `FactorQuant.DRIVERS` / `align` / `metrics` / `applyGroupBadges`，不重写相关计算 | 引擎、徽标、表格、降级文案、失败登记均已存在且可用；重写等于重复造轮子 + 回归风险 |
| D2 | 把 `pickDrivers()` 的固定 `.slice(0, 8)` 改为「货币对 → 制度/属性 → 驱动子集」配置 | `MAX_DRIVERS = 8` 按数组顺序截断；扩池后新增驱动永远排不进前 8，加了等于没加 |
| D3 | 新数据一律走 `update-data.mjs` → 静态 `data/*.json` → `Adapters._loadStaticJson`，不新增前端运行时 API | 纯静态无服务端、CI 已有每日 01:30 UTC 更新；前端已有 coalesce / 缓存 / 重试 / 失败原因登记，直接继承 |

### 反直觉发现（推翻上一轮的判断）

上一轮我说"看板只有价格、没有驱动层"——**这是错的**。实测项目已有：

- `js/factors-data.js`：20 种货币、84 条定性影响因素、17 个快捷货币对；
- `js/factor-quant.js`：11 条驱动序列，日变动 Pearson r、r²、β、方向一致率、趋势 R²、σ 倍数等；
- `js/analysis.js`：把 84 条定性因素按 6 个语义分组，并给每组挂"实测徽标"。

所以"USDCNY 与 DXY 相关系数"这件事，**项目本来就会算**，只是 DXY 这条序列不在池子里。缺的是数据，不是能力。

---

## 1 · 现状与硬约束

### 1.1 技术约束（会限制设计选择的那些）

| 约束 | 出处 | 对设计的约束 |
|---|---|---|
| 纯静态 GH Pages，无服务端 | `.github/workflows/update-data.yml`、`index.html` | 运行时不能持有 API key；新增序列必须预生成静态文件 |
| CI 每日 01:30 UTC 串行跑 5 个任务 | `update-data.mjs` `tasks` 数组 | 新任务挂进数组即可；每任务独立 try/catch，仅全部失败才 `exit 1` |
| `data-stats.mjs` 阈值 `SUSPECT = 50` | `scripts/data-stats.mjs` | 新文件 <50 条会让 Actions 变红（但 `if: always()` 仍提交）。**低频序列必须避开此检查** |
| `writeSeriesGuarded`：`minOld=60`、`minRatio=0.5`、`trimDays=7300` | `update-data.mjs:118` | 月频序列（20 年 ≈240 条）能触发退化保护；短序列保护不生效 |
| `normalizeSeries` 只保留 `{date, value}` | `update-data.mjs:153` | 多列文件（如 `safe-rmb-rates.json` 14 列）必须走 `mergeByDate`，不能过 `normalizeSeries` |
| `toMap(arr, column)` 支持按列取值 | `factor-quant.js:48` | 现有 14 列汇率文件可直接当交叉驱动，**零新增文件、零新增请求** |
| `align()` 要求日期交集且 `n >= 3` | `factor-quant.js:59` | 低频 / 跨源日历不一致会显著压缩 N，r 不可信 |
| 前端 `_loadStaticJson` 有重试 + coalesce + 超时 | `data-adapters.js:540` | 新驱动只要在 `DRIVERS` 配 `file`，加载路径零改动 |
| 非 CNY 对的 series 来自 Frankfurter 运行时 API | `data-adapters.js:296` | 8 个非 CNY 对（USD/JPY、EUR/USD 等）的标的序列是 ECB 工作日日历，驱动是本地静态 JSON（美国交易日），**跨源对齐会缩水** |
| Twelve Data key 硬编码在前端 | `data-adapters.js:346`、`update-data.mjs:446` | 既有问题，本方案不扩大也不修复，仅登记 |

### 1.2 数据现状实测（`node scripts/data-stats.mjs` + `vm` 直接加载生产 JS，2026-12-24）

| 项 | 实测值 | 采集方式 |
|---|---:|---|
| `data/*.json` 文件数 | 23 | `data-stats.mjs` |
| 单序列条数区间 | 4632 – 5115 条 | 同上；可疑（<50 条）0 个 |
| 最新日期 | 2026-12-18 / 2026-12-21 | 同上 |
| 最大单文件 | `safe-rmb-rates.json` 1152.4 KB（14 列 × 5115 天） | 同上 |
| `data/` 总体积 | 约 6.5 MB（23 文件 KB 求和） | 同上 |
| `CURRENCY_INFO` | 20 种货币 / 84 条 factors | `vm.runInContext` 加载 `js/factors-data.js` 后读常量 |
| `QUICK_PAIRS` | 17 对 | 同上 |
| `FactorQuant.DRIVERS` | **11 条**：US10Y, US2Y, VIX, GSPC, XAU, XAG, USDCNY, CSI300, HSI, N225, IXIC | 同上，加载 `js/factor-quant.js` |
| `MAX_DRIVERS` | **8**（实际只显示池内前 8 条，IXIC 等 3 条永远出不来） | 同上 |
| `GROUP_DRIVERS` | 6 组，其中「政治与制度因素」「其他因素」为空数组 | 同上 |
| `ASSET_CATALOG` | fx 23 / metal 4 / bond 3 / index 14 = **44 个标的** | 同上，加载 `js/data-adapters.js` |
| fx 中 CNY 对 / 非 CNY 对 | 15 / 8 | 同上 |

**覆盖率结论**：11 条驱动对 44 个标的，且 100% 集中在美国利率、美股、中国资产、贵金属；**没有任何一条外部汇率、商品、政策或跨境资金序列**。11 条里还被截断 3 条，实际参与计算的只有 8 条。

### 1.3 被排除的方案

| 方案 | 排除理由 |
|---|---|
| 新建独立的"驱动分析页 / 汇率研报模块" | 已有引擎与 UI 挂载点，重复建设且要重做降级、缓存、失败态 |
| 前端直接 fetch Yahoo / FRED / HKMA | 无服务端、CORS 与限流不确定；且会让 44 个标的的首屏并发请求数翻倍 |
| 把 `safe-rmb-rates.json` 拆成 14 个单列文件 | 现成 `column` 参数已支持按列读取，拆分只会多 14 个文件和 14 次请求 |
| 把月频 / 周频序列直接塞进 `DRIVERS` 算日变动 r | `align` 按同日取交集，低频序列与日频标的对齐后 N 极小，r 是假阳性（见 §7） |

---

## 2 · 需求拆解

| 需求 | 技术本质 | 数据形态 | 难度 |
|---|---|---|---|
| 加 DXY、原油、铜等外部驱动 | 扩展既有 fetcher 的 symbol 映射 + 新增静态文件 | 日频 `{date,value}` | 低 |
| 把现有 14 列汇率当交叉驱动 | 只在 `DRIVERS` 加 `file` + `column`，复用 `toMap` | 日频、多列、零新增文件 | 极低 |
| 按货币对给不同驱动 | 建立"关系"（配置），不是"生成文字" | 静态 JS 配置对象 | 中（需改 `pickDrivers`） |
| 补「政治与制度因素」等空组 | 补数据源 + 补 `GROUP_DRIVERS` 映射 | 月频 / 事件型 | 中高 |
| 低频变量展示 | 新 UI 卡片（背景指标），不进相关表 | object 型 JSON | 中（唯一新增 UI） |
| 同源假关联防护 | 配置 `excludeFor` + 调警告阈值 | 配置项 | 低 |

---

## 3 · 数据模型设计

### 3.1 原则

1. **所有日频驱动统一 `{date, value}` 两字段**，与 `normalizeSeries` 契约一致；多列文件只用 `column` 读取，不改文件结构。
2. **低频 / 元信息数据统一进一个 object 型 JSON**（`data/factors-meta.json`）。实测 `data-stats.mjs` 对 object 标 `'obj'` 且**不判可疑**（`metals-current.json` 即如此），这样天然绕开 `SUSPECT=50`。
3. **口径写进配置，不写进计算**：`mode`（abs/pct）、`scale`、`unit`、`group` 已经在 `DRIVERS` 里，新增条目沿用，避免 β 单位错配。

### 3.2 文件清单

| 文件 | 类型 | 来源 | 频率 | 阶段 |
|---|---|---|---|---|
| `data/factor-dxy.json` | 日频序列 | Yahoo `DX-Y.NYB`（2026-12-24 已核 Yahoo 历史页有日线） | 日 | M1 |
| `data/factor-cl.json` | 日频序列 | Yahoo `CL=F` 原油 | 日 | M1 |
| `data/factor-hg.json` | 日频序列 | Yahoo `HG=F` 铜 | 日 | M2 |
| `data/factor-jpy.json` 等 | 不新建 | 复用 `safe-rmb-rates.json` 的 JPY / EUR / GBP / AUD / KRW / SGD 列 | 日 | M1 |
| `data/factor-us10y-cn10y.json` | 日频序列（利差） | 美 10Y 已有；中债 10Y **源待定** | 日 | M2 待决策 |
| `data/factors-meta.json` | object 元信息 | CFTC 周频持仓 / HKMA 总结余与 HIBOR / SAFE 结售汇顺差（手工月更）/ 央行政策利率与干预事件 | 周 / 月 / 事件 | M3 |

### 3.3 驱动配置 schema（JSONC 注释，落点是 `js/factor-quant.js` 的 `DRIVERS`）

```jsonc
{
  "id": "DXY",
  "name": "美元指数",
  "file": "data/factor-dxy.json",
  "mode": "pct",              // 日变动率%，与 align() 的 pct 分支一致
  "unit": "%",
  "group": "市场情绪与资金流动",
  "column": null,             // 多列文件才填，如 'JPY'
  "excludeFor": ["EUR/USD"],  // 结构性同源：DXY 中欧元权重约 57%，EUR/USD 会产生 |r|≈0.95 的假关联
  "forPairs": "G10"           // 选择标签，见 3.4
}
```

### 3.4 货币对 → 驱动子集配置（新增 `js/factor-pairs.js`）

```jsonc
{
  "USD/CNY": { "profile": "managed", "drivers": ["DXY","US10Y","VIX","CSI300","CL","XAU"], "meta": ["SAFE_SETTLEMENT"] },
  "USD/JPY": { "profile": "free",    "drivers": ["DXY","US10Y","N225","VIX","XAU"],        "meta": ["CFTC_JPY"] },
  "EUR/USD": { "profile": "free",    "drivers": ["US10Y","US2Y","VIX","GDAXI","CL"],       "meta": [] },
  "AUD/USD": { "profile": "commodity","drivers": ["XAU","CL","HG","CSI300","VIX"],          "meta": [] },
  "USD/HKD": { "profile": "peg",     "drivers": ["US10Y","VIX"],                           "meta": ["HKMA_AGG_BAL","HKMA_HIBOR"] }
}
```

`profile` 对应上一轮讨论的三类制度：自由浮动 / 管理浮动与篮子 / 联系汇率。**`peg` 类明确不做方向预测**，只显示拆息与总结余背景卡。

---

## 4 · 实现 / 管线设计

```
Yahoo / 已有 JSON 列
      │  fetchYahooDaily(symbol)  [period1/period2 + interval=1d，禁用 range=max]
      ▼
update-data.mjs  ← 新增 task「驱动序列」，挂进 tasks 数组（串行、独立 try/catch）
      │  writeSeriesGuarded(...)  [minOld=60, minRatio=0.5, trimDays=7300]
      ▼
data/factor-*.json  +  data/factors-meta.json(object)  +  data/safe-rmb-rates.json(多列, 不动)
      │  CI: data-stats.mjs (SUSPECT=50，object 型不触发)
      ▼
Adapters._loadStaticJson  [coalesce / 5min 缓存 / 超时 15s / cache-busting 重试]
      ▼
FactorQuant.pickDrivers(asset)  ← 改为查 factor-pairs.js 配置 + excludeFor 过滤
      ▼
align() → metrics() → r / r² / β / 方向一致率 → renderDrivers() + applyGroupBadges()
      ▼
定性 84 条 factors + 6 组实测徽标（既有 UI，零改动）
```

### 分阶段表

| 阶段 | 输入 | 输出 | 幂等性 |
|---|---|---|---|
| 取数 | symbol + 20 年窗口 | 日频数组 | `fetchWithRetry` 3 次 + `normalizeSeries` 去重 |
| 落盘 | 新数组 + 旧文件 | 合并后文件 | `mergeByDate` 按日期覆盖 + `writeJsonIfChanged` 内容比对 |
| 前端加载 | `cfg.file` | 数组 / null | `_coalesce` 并发合并 + `_setCache` |
| 计算 | 标的 series + 驱动 raw | `metrics` 对象 | 纯函数，无状态 |
| 渲染 | `rows` 按 \|r\| 排序 | 表格 + 徽标 | `innerHTML` 全量重绘，重入安全 |

---

## 5 · 集成设计（含降级，必读）

**挂载点**：`js/analysis.js:580-584` 已调用 `FactorQuant.render(...)`；`factor-quant.js:226-242` 已按 `pickDrivers` 结果逐个 `Adapters._loadStaticJson`。**除 `pickDrivers` 与配置外，前端无新增挂载点**。

**加载策略**：全部静态、按需。只在用户打开某标的的"变动因素"面板时加载该标的配置的 5–6 个驱动文件；`_coalesce` 保证多个标的共用同一文件只发一次请求；不进首屏关键路径。

**降级设计（逐条）**：

| 失败场景 | 行为 | 复用现状 |
|---|---|---|
| 单个驱动文件 404 / 解析失败 | `metrics` 返回 null → 该行不出现在表格，其余行正常 | `factor-quant.js:227-235` 已有 try/catch |
| 全部驱动不可用 | 显示"驱动序列读取失败，定量关联暂不可用（定性因素不受影响）"，84 条定性 factors 与分组完整保留 | `factor-quant.js:239-242` 已有兜底文案 |
| CI 中新源退化（只回 1 个点） | `writeSeriesGuarded` 判退化，只追加新日期，历史点位全部保留 | `update-data.mjs:132-140` |
| CI 全部任务失败 | `exit 1` 让 Actions 变红，但 `if: always()` 仍提交已成功的源 | workflow 现有设计 |
| `excludeFor` 命中 | 直接不加载该文件，不产生"获取失败"错误态 | 新增配置过滤 |
| 低频 `meta` 缺失 | 背景卡显示"暂无数据"，相关表完全不受影响 | 新增、独立渲染 |
| 跨源日历错位导致 N 过小 | `align` 返回 null，该驱动不显示；不硬凑 r | `factor-quant.js:63,75` 已有 n<4 / n<3 判空 |

---

## 6 · 成本估算

**测算口径**：以实测 23 文件 / 约 6.5 MB 为基线；单个日频 20 年序列约 4800–5100 条、170–240 KB（与现有 `index-*.json` 量级一致）。

| 项 | 现状 | M1 后 | M2 后 | M3 后 |
|---|---|---|---|---|
| 新增日频文件 | 0 | 2 | 5–6 | 5–6 |
| `data/` 总体积 | 约 6.5 MB | 约 6.9 MB | 约 7.6 MB | 约 7.7 MB + 1 个 object 文件 |
| 单标的面板加载文件数 | ≤8（被截断） | 5–6（配置化） | 5–6 | 5–6 + 1 object |
| 服务器 / API 费用 | 0 | 0 | 0 | 0（全静态、免费源） |
| CI 运行时长增量 | — | 约数秒 | 约十余秒 | 约十余秒 |

**结论：钱和算力都不是约束，真正的约束是人工口径维护。**

1. 每个新增 symbol 的可用性必须实测——项目注释已记录 Yahoo 对 A 股指数会间歇性只回 1 个点，新 symbol 同样要验证；`DX-Y.NYB` 已于 2026-12-24 核到 Yahoo 历史页日线，但 `period1/period2` 接口的 20 年回看能力仍需在 M1 打样中实测。
2. `mode` / `scale` / `unit` / `group` 四个字段靠人工维护，错一个 β 的单位就全错；`GROUP_DRIVERS` 分组映射也要同步更新，否则徽标显示"暂无可用序列"。
3. 同源排除清单（`excludeFor`）需要逐对人工判断，无法自动推断。

---

## 7 · 风险与对策（按严重度）

| 严重度 | 风险 | 对策 |
|---|---|---|
| **高** | **结构性同源假关联**：DXY 中欧元权重约 57%，EUR/USD 与 DXY 的 \|r\| 可达约 0.95；现有"疑似同源"警告阈值 `\|r\|>0.995` 太松，不会触发 | 配置 `excludeFor` 直接排除；并把警告阈值下调到 0.90，标注"结构性同源，仅供参考" |
| **高** | **月频 / 周频混进日变动相关**：`align` 按同日取交集，低频序列与日频标的对齐后 N 极小，得出高 \|r\| 的假阳性 | 低频只进 `factors-meta.json` 背景卡，明确不进 `DRIVERS`；这是继承既有判据前必须测的假阳性率 |
| **高** | **跨源日历错位**：8 个非 CNY 对的 series 来自 Frankfurter（ECB 工作日），驱动来自 Yahoo/本地（美国交易日），交集后 N 缩水 | 在 `fq-table` 的 N 列已有展示；增加 `N < 60` 时加"样本偏少"标记，不隐藏 |
| 中 | Yahoo 新 symbol 退化或返回月线降采样 | 强制走 `period1/period2 + interval=1d`（现有 `fetchYahooDaily` 已实现）；落盘走 `writeSeriesGuarded` |
| 中 | `data-stats.mjs` 对低频序列误报（<50 条让 CI 变红） | 低频统一进 object 型 `factors-meta.json`（实测 object 不判可疑）；或后续给 `data-stats.mjs` 加白名单 |
| 中 | 前端硬编码的免费 API key 暴露点随新增源扩大 | 本方案不新增任何需要 key 的源；既有 key 问题单独登记，不在范围内 |
| 低 | `data/` 体积与 Pages 构建时长 | 增量约 1.2 MB，可忽略 |
| 低 | `A 股红涨绿跌` 配色与 `fq-table` 的 up/down class 冲突 | 现有 class 已按 `net` 正负着色，方案不改动 |

---

## 8 · 分阶段实施计划

### M1 · 打样（约 1 天）

1. `update-data.mjs` 新增 task「驱动序列」，用现成 `fetchYahooDaily` 拉 `DX-Y.NYB`、`CL=F`，落 `factor-dxy.json` / `factor-cl.json`；
2. 在 `DRIVERS` 加 2 条 Yahoo 驱动 + 3 条 `safe-rmb-rates.json` 交叉列驱动（`column: 'JPY' | 'EUR' | 'AUD'`，零新增文件）；
3. 新增 `js/factor-pairs.js`，改 `pickDrivers()` 为「查配置 → 过滤 `excludeFor` → 再 slice」；
4. `GROUP_DRIVERS` 的「市场情绪与资金流动」补 DXY。

**验收标准**：
- 打开 USD/CNY 因素面板，表格出现 DXY 行，`N > 1000`、β 单位为 `%/%`、分组徽标显示实测值；
- `node scripts/data-stats.mjs` 退出码 0、可疑文件 0 个；
- 原有 23 个数据文件条数与最新日期不变（`git diff --stat data/` 仅新增 2 文件）；
- 断网 / 删除 `factor-dxy.json` 后，面板显示"驱动序列读取失败"且 84 条定性因素仍完整。

> **口径提醒**：上一轮研报算的 `+0.591` 是**月度变动**相关，这里是 `factor-quant` 的**日变动**相关，两者数值不会相等，只能验证符号与量级合理，不能要求对齐。

### M2 · 铺开（约 1–2 天）

扩到 12–15 条驱动（含 `HG=F` 铜、`US2Y` 等已有文件复用）、5 个货币对配置、`GROUP_DRIVERS` 补齐「供需与产业因素」「政治与制度因素」、同源警告阈值调 0.90、N<60 标记。
**验收**：5 个配置对的驱动表各自命中预期驱动集；EUR/USD 面板不出现 DXY 行；`MAX_DRIVERS` 不再截断有效驱动。

### M3 · 低频与官方口径（可选，约 2 天）

`factors-meta.json` + 背景卡 UI；CFTC 周频持仓、HKMA 总结余/HIBOR、SAFE 结售汇顺差（手工月更）、央行政策利率与干预事件。
**验收**：背景卡显示"数据截至 XXXX-XX-XX"，缺失时显示"暂无数据"；相关表数值与 M2 完全一致（证明低频未污染相关计算）。

---

## 9 · 待决策项（请拍板）

| 编号 | 待决策 | 选项与影响 |
|---|---|---|
| Q1 | 首期覆盖哪些货币对 | 建议 5 个：USD/CNY、USD/JPY、EUR/USD、AUD/USD、USD/HKD（覆盖三类制度）。全 23 对铺开会显著增加口径维护量 |
| Q2 | 是否接受"低频变量只做背景卡、不进相关计算" | 接受 → 相关表保持可信、M3 需新增 UI；不接受 → 需改 `align` 支持重采样，风险与工期都上一个台阶 |
| Q3 | 中债 10Y 数据源 | 目前**无可靠免费日频源**。可选：①暂用美 10Y 单序列作利差代理（不严谨）；②手工维护月频；③M2 跳过利差，只保留已有美债三序列。建议 ③ |
| Q4 | 同源警告阈值是否从 0.995 下调到 0.90 | 下调能自动提示 EUR/USD–DXY 类假关联，但可能对正常的强相关资产产生误报 |
| Q5 | M3 是否纳入本次范围 | CFTC / HKMA / SAFE 三项都需人工或半自动维护，属于长期运营成本，建议 M1+M2 验收后再定 |

---

## 附录 A · 引用的实测数据与采集方式

| 数据 | 采集方式 | 时点 |
|---|---|---|
| 23 文件、条数区间、最新日期、体积、`SUSPECT` 0 个 | 生产脚本 `node scripts/data-stats.mjs` | 2026-12-24 |
| 20 货币 / 84 factors / 17 QUICK_PAIRS / 11 DRIVERS / MAX_DRIVERS=8 / 6 组 GROUP_DRIVERS / 44 标的 / 15+8 fx 分布 | `vm.runInContext` 直接加载 `js/factors-data.js`、`js/factor-quant.js`、`js/data-adapters.js` 后读常量（未重写统计逻辑）；对照组非空已断言 | 2026-12-24 |
| 约束条目（函数签名、阈值、分支条件） | 逐行 Read `update-data.mjs` / `data-adapters.js` / `factor-quant.js` / `analysis.js` / `update-data.yml` / `data-stats.mjs` | 2026-12-24 |
| Yahoo `DX-Y.NYB` 日线可用 | WebSearch 命中 Yahoo Finance 历史页，2026-12 逐日 OHLC 完整 | 2026-12-24 |
| FRED `fredgraph.csv` 可用性 | 项目源码注释实测记录：**2026-08 起对本客户端静默封锁返回空体**，仅作兜底；WebSearch 未找到可靠补充，故本方案不依赖 FRED | 源码注释，需核实原文 |
| Twelve Data 免费版 800 次/天 | `data-adapters.js:345` 注释（非一手，需核实原文）；本方案不新增依赖 | — |

## 附录 B · 不在本方案范围内

- 不新增需要 API key / 付费的数据源；不新增前端运行时 API 调用。
- 不修复既有硬编码 key、不改造 Frankfurter 非 CNY 对的运行时取数路径。
- 不做 25-delta 风险反转、期权隐含波动率曲面、订单流（需彭博/路透）。
- 不接 MAS 的 S$NEER 政策区间边界（官方不公开）、不做 USD/SGD 的篮子重算。
- 不改 `safe-rmb-rates.json` 的 14 列结构、不拆文件、不改既有 23 个数据文件。
- 不改 `index.html` 的时间区间按钮与「⚙ 区间」配置面板。
- 不做多用户、后端、登录、构建工具链（项目为纯静态零依赖）。
- 本文件不附带任何实现代码；M1 起才动源码。
