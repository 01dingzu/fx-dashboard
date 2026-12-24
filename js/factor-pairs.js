/**
 * factor-pairs.js — 货币对 → 驱动子集配置
 *
 * 解决的问题：FactorQuant.pickDrivers() 原先把 DRIVERS 按数组顺序硬截断到 8 条，
 * 扩池后新驱动永远排不进来。这里改为「货币对 → 汇率制度/属性 → 驱动子集」。
 *
 * 本批只配置围绕 CNY 的 5 个对，它们的标的序列全部来自 data/safe-rmb-rates.json
 * （Frankfurter/ECB 参考汇率，14 列共享同一个 CNY 分母）。因此驱动刻意分成两类：
 *   ① 对方货币兑美元：FRED DEX* 序列，与 CNY 分母无关，是干净的真实外部驱动
 *   ② 共同定价因子：美元指数、美债、VIX、区域股指、原油
 * 不放进 drivers 的：safe-rmb-rates.json 里与本对同源的列（pickDrivers 会按
 * file + column 精确排除），因为 r≈1 是恒等式而非关联。
 *
 * profile 对应汇率制度：managed 管理浮动 / free 自由浮动 / peg 联系汇率 / em 新兴市场。
 * 未出现在此表中的资产（其余 39 个标的）走 pickDrivers 的默认回退逻辑，行为不变。
 */
const FACTOR_PAIRS = {
  'USD/CNY': {
    profile: 'managed',
    label: '管理浮动 · 中间价与结汇供求主导',
    drivers: ['USDIDX', 'US10Y', 'US2Y', 'VIX', 'WTI', 'CSI300', 'USDJPY'],
  },
  'HKD/CNY': {
    profile: 'peg',
    label: '联系汇率 · 港币锚定美元，方向不做预测',
    drivers: ['USDHKD', 'USDIDX', 'US10Y', 'VIX', 'HSI', 'WTI'],
  },
  'JPY/CNY': {
    profile: 'free',
    label: '自由浮动 · 美日利差与避险/套息头寸主导',
    drivers: ['USDJPY', 'USDIDX', 'US10Y', 'VIX', 'N225', 'WTI'],
  },
  'EUR/CNY': {
    profile: 'free',
    label: '自由浮动 · 欧美利差与欧元区基本面主导',
    // USDIDX 写在这里是为了让 excludeFor 显式生效：广义美元指数里欧元权重最大，
    // 与 USDEUR 结构性同源，两条并列只会重复计数同一个信息。
    drivers: ['USDEUR', 'USDIDX', 'US10Y', 'US2Y', 'VIX', 'GDAXI', 'WTI'],
  },
  'KRW/CNY': {
    profile: 'em',
    label: '新兴市场 · 组合资本流与出口景气主导',
    drivers: ['USDKRW', 'USDIDX', 'US10Y', 'VIX', 'KS11', 'WTI'],
  },
};
