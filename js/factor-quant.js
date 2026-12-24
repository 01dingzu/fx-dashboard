/**
 * factor-quant.js — 变动因素模块的定量分析
 *
 * 目标：把「高/中/低影响」的定性描述，补上可由数据复核的数字。
 * 全部指标都由 data/*.json 的日频历史序列现算，不写死结论。
 *
 *  1) 变动结构：趋势解释度 R²、涨跌显著性(σ)、涨跌天数、最大单日贡献、
 *     最大回撤、前后半段波动率、当前值分位
 *  2) 驱动因子实测关联：同区间日变动的 Pearson r、解释力 r²、β、方向一致率、
 *     驱动自身区间净变动（%/bp/点），按 |r| 排序
 *  3) 给每个定性分组挂「实测」徽标，取该组映射驱动里 |r| 最大的一条
 *
 * 口径：相关 ≠ 因果，r² 是线性共同波动占比，不是收益归因。
 */

const FactorQuant = {

  // 驱动序列池：本地静态 JSON + 差分口径 + 归属分组
  // mode='abs' 用一阶差分（利率→bp、VIX→点），mode='pct' 用日变动率%
  DRIVERS: [
    { id: 'US10Y', name: '美债10Y收益率', file: 'data/treasury-us-10y.json', mode: 'abs', scale: 100, unit: 'bp', group: '利率与货币政策', maxFor: ['bond'] },
    { id: 'US2Y',  name: '美债2Y收益率',  file: 'data/treasury-us-2y.json',  mode: 'abs', scale: 100, unit: 'bp', group: '利率与货币政策', maxFor: ['bond'] },
    { id: 'VIX',   name: 'VIX 恐慌指数', file: 'data/index-vix.json',       mode: 'abs', scale: 1,   unit: '点', group: '市场情绪与资金流动' },
    { id: 'GSPC',  name: '标普500',      file: 'data/index-gspc.json',      mode: 'pct', unit: '%', group: '经济基本面' },
    { id: 'XAU',   name: '黄金',         file: 'data/metals-xau.json',      mode: 'pct', unit: '%', group: '供需与产业因素' },
    { id: 'XAG',   name: '白银',         file: 'data/metals-xag.json',      mode: 'pct', unit: '%', group: '供需与产业因素' },
    { id: 'USDCNY',name: '美元/人民币',  file: 'data/safe-rmb-rates.json',  mode: 'pct', unit: '%', group: '经济基本面', column: 'USD' },
    { id: 'CSI300',name: '沪深300',      file: 'data/index-csi300.json',    mode: 'pct', unit: '%', group: '经济基本面' },
    { id: 'HSI',   name: '恒生指数',     file: 'data/index-hsi.json',       mode: 'pct', unit: '%', group: '经济基本面' },
    { id: 'N225',  name: '日经225',      file: 'data/index-n225.json',      mode: 'pct', unit: '%', group: '经济基本面' },
    { id: 'IXIC',  name: '纳斯达克',     file: 'data/index-ixic.json',      mode: 'pct', unit: '%', group: '供需与产业因素' },

    // —— 驱动序列池扩展：FRED 官方 CSV（factor-*.json），与本批 CNY 货币对配套 ——
    // 共同点：都不含 CNY 分母，与 safe-rmb-rates.json 的标的序列不产生恒等式同源。
    // excludeFor：结构性同源，即使被货币对配置点名也不加载（如广义美元指数中欧元权重最大）。
    { id: 'USDIDX', name: '贸易加权美元指数', file: 'data/factor-usd-index.json', mode: 'pct', unit: '%', group: '市场情绪与资金流动', excludeFor: ['EUR/CNY'] },
    { id: 'WTI',    name: 'WTI 原油',        file: 'data/factor-wti.json',       mode: 'pct', unit: '%', group: '供需与产业因素' },
    { id: 'USDEUR', name: '美元/欧元',       file: 'data/factor-usdeur.json',    mode: 'pct', unit: '%', group: '市场情绪与资金流动' },
    { id: 'USDJPY', name: '美元/日元',       file: 'data/factor-usdjpy.json',    mode: 'pct', unit: '%', group: '市场情绪与资金流动' },
    { id: 'USDKRW', name: '美元/韩元',       file: 'data/factor-usdkrw.json',    mode: 'pct', unit: '%', group: '市场情绪与资金流动' },
    { id: 'USDHKD', name: '美元/港币',       file: 'data/factor-usdhkd.json',    mode: 'pct', unit: '%', group: '市场情绪与资金流动' },
    // —— 复用已有 index 文件，零新增文件、零新增请求 ——
    { id: 'GDAXI',  name: '德国DAX',         file: 'data/index-gdaxi.json',      mode: 'pct', unit: '%', group: '经济基本面' },
    { id: 'KS11',   name: '韩国KOSPI',       file: 'data/index-ks11.json',      mode: 'pct', unit: '%', group: '经济基本面' }
  ],

  // 分组 → 该组可用的驱动 id（用于「实测」徽标）
  GROUP_DRIVERS: {
    '利率与货币政策': ['US10Y', 'US2Y'],
    '经济基本面': ['GSPC', 'USDCNY', 'CSI300', 'HSI', 'N225', 'GDAXI', 'KS11'],
    '市场情绪与资金流动': ['VIX', 'USDIDX', 'USDEUR', 'USDJPY', 'USDKRW', 'USDHKD'],
    '供需与产业因素': ['XAU', 'XAG', 'IXIC', 'WTI'],
    '政治与制度因素': [],   // 无高频代理，明确标注，不编数据
    '其他因素': []
  },

  MAX_DRIVERS: 8,

  /* ---------- 纯计算函数（可被 Node 单测直接调用） ---------- */

  toMap(arr, column) {
    const m = new Map();
    if (!Array.isArray(arr)) return m;
    for (const d of arr) {
      const v = column ? d[column] : (d.value != null ? d.value : d.rate);
      if (v != null && isFinite(v)) m.set(d.date, v);
    }
    return m;
  },

  /** 标的与驱动按日期取交集，返回对齐后的日变动序列 */
  align(series, driverRaw, cfg) {
    const sm = this.toMap(series);
    const dm = this.toMap(driverRaw, cfg.column);
    const dates = series.map(d => d.date).filter(dt => sm.has(dt) && dm.has(dt));
    if (dates.length < 4) return null;

    const sv = dates.map(dt => sm.get(dt));
    const dv = dates.map(dt => dm.get(dt));
    const dx = [], dy = [];
    for (let i = 1; i < dates.length; i++) {
      if (!sv[i - 1] || !dv[i - 1]) continue;
      dx.push((sv[i] - sv[i - 1]) / sv[i - 1] * 100);
      dy.push(cfg.mode === 'abs'
        ? (dv[i] - dv[i - 1]) * (cfg.scale || 1)
        : (dv[i] - dv[i - 1]) / dv[i - 1] * 100);
    }
    if (dx.length < 3) return null;
    return {
      dx, dy, n: dx.length,
      net: dv[dv.length - 1] - dv[0],
      netPct: dv[0] ? (dv[dv.length - 1] / dv[0] - 1) * 100 : 0,
      startDate: dates[0], endDate: dates[dates.length - 1]
    };
  },

  pearson(x, y) {
    const n = Math.min(x.length, y.length);
    if (n < 3) return null;
    let sx = 0, sy = 0;
    for (let i = 0; i < n; i++) { sx += x[i]; sy += y[i]; }
    const mx = sx / n, my = sy / n;
    let sxy = 0, sxx = 0, syy = 0;
    for (let i = 0; i < n; i++) {
      const a = x[i] - mx, b = y[i] - my;
      sxy += a * b; sxx += a * a; syy += b * b;
    }
    if (sxx === 0 || syy === 0) return null;
    return sxy / Math.sqrt(sxx * syy);
  },

  /** 单驱动的全部实测指标 */
  metrics(series, driverRaw, cfg) {
    const a = this.align(series, driverRaw, cfg);
    if (!a) return null;
    const r = this.pearson(a.dx, a.dy);
    if (r == null) return null;

    const n = a.n, mx = a.dx.reduce((s, v) => s + v, 0) / n, my = a.dy.reduce((s, v) => s + v, 0) / n;
    let cov = 0, vary = 0;
    for (let i = 0; i < n; i++) { cov += (a.dx[i] - mx) * (a.dy[i] - my); vary += (a.dy[i] - my) ** 2; }
    const beta = vary ? cov / vary : 0;

    let same = 0;
    for (let i = 0; i < n; i++) {
      const sx = Math.sign(a.dx[i]), sy = Math.sign(a.dy[i]);
      if (sx !== 0 && sy !== 0 && sx === sy) same++;
    }

    return {
      ...cfg, r, r2: r * r, beta, agree: same / n * 100,
      n, net: a.net, netPct: a.netPct,
      startDate: a.startDate, endDate: a.endDate
    };
  },

  /** 标的自身序列的变动结构（不需要外部数据） */
  structure(series, stats) {
    if (!series || series.length < 5 || !stats) return null;
    const v = series.map(d => d.value != null ? d.value : d.rate);
    const n = v.length;
    const avg = v.reduce((a, b) => a + b, 0) / n;

    // 线性趋势 R²
    let sx = 0, sxy = 0, sxx = 0, sst = 0;
    for (let i = 0; i < n; i++) { sx += i; sxy += i * v[i]; sxx += i * i; sst += (v[i] - avg) ** 2; }
    const b = (n * sxy - sx * (n * avg)) / (n * sxx - sx * sx || 1);
    const a0 = avg - b * (sx / n);
    let sse = 0;
    for (let i = 0; i < n; i++) sse += (v[i] - (a0 + b * i)) ** 2;
    const trendR2 = sst ? Math.max(0, 1 - sse / sst) : 0;

    // 日收益分布
    const rets = [];
    for (let i = 1; i < n; i++) rets.push((v[i] - v[i - 1]) / v[i - 1] * 100);
    const ups = rets.filter(x => x > 0), downs = rets.filter(x => x < 0);
    const avgUp = ups.length ? ups.reduce((a, c) => a + c, 0) / ups.length : 0;
    const avgDown = downs.length ? downs.reduce((a, c) => a + c, 0) / downs.length : 0;

    // 最大回撤（按收盘价）
    let peak = v[0], maxDD = 0;
    for (const x of v) { if (x > peak) peak = x; const dd = (x - peak) / peak * 100; if (dd < maxDD) maxDD = dd; }

    // 前后半段年化波动率
    const half = Math.floor(rets.length / 2);
    const volOf = (arr) => {
      if (arr.length < 2) return 0;
      const m = arr.reduce((a, c) => a + c, 0) / arr.length;
      const s = Math.sqrt(arr.reduce((a, c) => a + (c - m) ** 2, 0) / arr.length);
      return s * Math.sqrt(252);
    };
    const vol1 = volOf(rets.slice(0, half)), vol2 = volOf(rets.slice(half));

    // 涨跌显著性：区间涨跌幅 / (日波动 × √n)
    const sigma = stats.dailyVol * 100 * Math.sqrt(n);
    const z = sigma ? stats.changePercent / sigma : 0;

    // 当前值在区间高低区间的分位
    const pos = stats.high > stats.low ? (stats.last - stats.low) / (stats.high - stats.low) * 100 : 50;

    const maxDayContribution = stats.changePercent !== 0
      ? Math.abs(stats.maxDailyGain >= Math.abs(stats.maxDailyLoss) ? stats.maxDailyGain : stats.maxDailyLoss) / Math.abs(stats.changePercent) * 100
      : 0;

    return {
      n, trendR2, upDays: ups.length, downDays: downs.length,
      upRatio: ups.length / rets.length * 100, avgUp, avgDown,
      maxDD, vol1, vol2, volRatio: vol1 ? vol2 / vol1 : 1,
      z, sigma, pos, maxDayContribution
    };
  },

  /**
   * 挑驱动：优先查 factor-pairs.js 的货币对配置，未配置的资产回退到原「按类型排除自身 + 截断」逻辑。
   *
   * 同源排除分三层：
   *   1) 文件级：metal/bond/index 标的自己的历史文件；
   *   2) 旧有的 USDCNY 特判；
   *   3) 列级：CNY 对（target=CNY）的标的正是 safe-rmb-rates.json 的 base 列，
   *      任何以该文件同列为驱动的条目都排除。这一层是本批 5 个 CNY 对的关键，
   *      否则 HKD/CNY 配 HKD 列会算出 r=1 的恒等式。
   */
  pickDrivers(asset) {
    const selfFile = {
      metal: `data/metals-${(asset.params.symbol || '').toLowerCase()}.json`,
      bond: `data/treasury-us-${(asset.params.seriesId || '').replace('DGS', '')}y.json`,
      index: `data/index-${(asset.params.indexCode || '').toLowerCase()}.json`
    }[asset.type];
    // safe-rmb-rates.json 的 USD 列 = 1 USD 兑人民币，正是 USD/CNY 标的本身
    const fxSelfId = (asset.type === 'fx' && asset.params.base === 'USD' && asset.params.target === 'CNY')
      ? 'USDCNY' : null;
    const selfColumn = (asset.type === 'fx' && asset.params.target === 'CNY')
      ? asset.params.base : null;

    const pool = this.DRIVERS.filter(d =>
      d.file !== selfFile && d.id !== fxSelfId &&
      !(selfColumn && d.file === 'data/safe-rmb-rates.json' && d.column === selfColumn)
    );

    const pairCode = asset.type === 'fx' ? asset.code : null;
    const pairs = (typeof FACTOR_PAIRS !== 'undefined') ? FACTOR_PAIRS : {};
    const cfg = pairCode && pairs[pairCode];
    if (!cfg) return pool.slice(0, this.MAX_DRIVERS);   // 其余标的保持原行为，不回归

    return cfg.drivers
      .map(id => pool.find(d => d.id === id))
      .filter(d => d && !(d.excludeFor || []).includes(pairCode))
      .slice(0, this.MAX_DRIVERS);
  },

  /* ---------- 渲染 ---------- */

  async render(container, stats, asset, series) {
    if (!container) return;
    const st = this.structure(series, stats);
    if (!st) { container.innerHTML = ''; return; }

    container.innerHTML = `
      <div class="fq-block">
        <div class="fq-title">数据验证 · 变动结构 <span class="fq-note">${st.n} 个交易日 · ${stats.startDate} ~ ${stats.endDate}</span></div>
        <div class="fq-metrics">${this.structureCards(st, stats)}</div>
        <div class="fq-hint">趋势解释度 = 价格对时间线性回归的 R²（越高越像单边趋势，越低越像震荡）；σ 倍数 = 区间涨跌幅 ÷（日波动率×√N）；最大回撤按区间内收盘价计算。</div>
      </div>
      <div class="fq-block" id="fq-drivers-block">
        <div class="fq-title">数据验证 · 驱动因子实测关联 <span class="fq-note">同区间日频数据</span></div>
        <div class="fq-loading">正在读取本地历史序列并计算…</div>
      </div>
    `;

    // 结构结论（定量替代定性描述）
    const concl = document.createElement('div');
    concl.className = 'fq-conclusion';
    concl.innerHTML = `区间涨跌 <b>${stats.changePercent >= 0 ? '+' : ''}${stats.changePercent.toFixed(2)}%</b>，
      相当于 <b>${Math.abs(st.z).toFixed(2)}σ</b> 的波动；
      趋势解释度 <b>${(st.trendR2 * 100).toFixed(1)}%</b>，
      上涨天数占 <b>${st.upRatio.toFixed(1)}%</b>，
      最大回撤 <b>${st.maxDD.toFixed(2)}%</b>。`;
    container.querySelector('.fq-block').appendChild(concl);

    // 异步加载驱动数据并填充
    try {
      const cfgs = this.pickDrivers(asset);
      const loaded = await Promise.all(cfgs.map(async cfg => {
        try {
          const raw = await Adapters._loadStaticJson(cfg.file, 'fq:' + cfg.id);
          return this.metrics(series, raw, cfg);
        } catch (e) {
          console.warn('[factor-quant] 驱动数据不可用', cfg.id, e.message);
          return null;
        }
      }));
      const rows = loaded.filter(Boolean).sort((a, b) => Math.abs(b.r) - Math.abs(a.r));
      this.renderDrivers(document.getElementById('fq-drivers-block'), rows);
      this.applyGroupBadges(rows);
    } catch (e) {
      const el = document.querySelector('#fq-drivers-block .fq-loading');
      if (el) el.textContent = '驱动序列读取失败，定量关联暂不可用（定性因素不受影响）。';
    }
  },

  structureCards(st, stats) {
    const unstable = Math.abs(stats.changePercent) < stats.dailyVol * 100;
    const cards = [
      { label: '趋势解释度 R²', value: (st.trendR2 * 100).toFixed(1) + '%', sub: st.trendR2 >= 0.7 ? '单边趋势为主' : st.trendR2 >= 0.35 ? '趋势与震荡混合' : '震荡为主' },
      { label: '涨跌显著性', value: Math.abs(st.z).toFixed(2) + 'σ', sub: `区间 1σ ≈ ${st.sigma.toFixed(2)}%` },
      { label: '上涨天数占比', value: st.upRatio.toFixed(1) + '%', sub: `涨 ${st.upDays} / 跌 ${st.downDays} / 共 ${st.n - 1} 日` },
      { label: '平均日涨/跌幅', value: `+${st.avgUp.toFixed(2)}% / ${st.avgDown.toFixed(2)}%`, sub: '按上涨日、下跌日分别取均值' },
      { label: '最大单日贡献', value: unstable ? '—' : st.maxDayContribution.toFixed(1) + '%', sub: unstable ? '区间净变动接近 0，比值不稳定' : `单日极值 ÷ 区间净涨跌 · ${stats.maxDailyGain >= Math.abs(stats.maxDailyLoss) ? stats.maxGainDate : stats.maxLossDate}` },
      { label: '最大回撤', value: st.maxDD.toFixed(2) + '%', sub: '区间内收盘价峰值到谷值' },
      { label: '波动率前后段', value: `${st.vol1.toFixed(1)}% → ${st.vol2.toFixed(1)}%`, sub: `后半段为前半段的 ${st.volRatio.toFixed(2)} 倍（年化）` },
      { label: '当前位置分位', value: st.pos.toFixed(1) + '%', sub: `${stats.low.toFixed(2)} ~ ${stats.high.toFixed(2)} 区间内` }
    ];
    return cards.map(c => `
      <div class="fq-metric">
        <div class="fq-metric-label">${c.label}</div>
        <div class="fq-metric-value">${c.value}</div>
        <div class="fq-metric-sub">${c.sub}</div>
      </div>
    `).join('');
  },

  renderDrivers(block, rows) {
    if (!block) return;
    if (!rows.length) {
      const el = block.querySelector('.fq-loading');
      if (el) el.textContent = '没有可用的驱动序列（本地 data/*.json 未加载）。';
      return;
    }
    const fmtNet = (m) => {
      if (m.mode === 'abs') return `${m.net >= 0 ? '+' : ''}${m.net.toFixed(1)} ${m.unit}`;
      return `${m.netPct >= 0 ? '+' : ''}${m.netPct.toFixed(2)}%`;
    };
    const betaUnit = (m) => m.mode === 'abs' ? `%/${m.unit}` : '%/%';

    const top = rows[0];
    block.innerHTML = `
      <div class="fq-title">数据验证 · 驱动因子实测关联 <span class="fq-note">同区间日频数据 · 按 |r| 排序</span></div>
      <div class="fq-lead">本区间关联最强：<b>${top.name}</b>（r = ${top.r >= 0 ? '+' : ''}${top.r.toFixed(3)}，
        解释力 ${(top.r2 * 100).toFixed(1)}%，方向一致率 ${top.agree.toFixed(1)}%），
        区间自身变动 <b>${fmtNet(top)}</b>${Math.abs(top.r) > 0.90 ? '<span class="fq-warn">（|r|>0.90，疑似结构性同源或强共线，仅供参考）</span>' : ''}。</div>
      <div class="fq-table-wrap">
        <table class="fq-table">
          <thead><tr>
            <th>驱动序列</th><th>关联分组</th><th>区间净变动</th>
            <th>日变动 r</th><th>解释力 r²</th><th>方向一致率</th><th>β</th><th>N</th>
          </tr></thead>
          <tbody>
            ${rows.map(m => `
              <tr>
                <td class="fq-name">${m.name}</td>
                <td class="fq-dim">${m.group}</td>
                <td class="fq-num ${m.net >= 0 ? 'up' : 'down'}">${fmtNet(m)}</td>
                <td class="fq-num"><span class="fq-r ${m.r >= 0 ? 'pos' : 'neg'}">${m.r >= 0 ? '+' : ''}${m.r.toFixed(3)}</span></td>
                <td>
                  <div class="fq-bar"><span style="width:${Math.min(100, m.r2 * 100).toFixed(1)}%"></span></div>
                  <div class="fq-bar-label">${(m.r2 * 100).toFixed(1)}%</div>
                </td>
                <td class="fq-num">${m.agree.toFixed(1)}%</td>
                <td class="fq-num" title="标的日变动% / 驱动日变动${m.unit}">${m.beta >= 0 ? '+' : ''}${m.beta.toFixed(m.mode === 'abs' ? 3 : 2)} <span class="fq-dim">${betaUnit(m)}</span></td>
                <td class="fq-dim"${m.n < 60 ? ' title="样本偏少，r 可能不稳定"' : ''}>${m.n}${m.n < 60 ? ' <span class="fq-warn">偏少</span>' : ''}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
      <div class="fq-hint">r = 标的与驱动「日变动」的 Pearson 相关系数；r² 为线性共同波动占比（不是收益归因）；β = 标的日变动% ÷ 驱动日变动（利率/VIX 为 bp/点，其余为 %）；方向一致率 = 同涨同跌天数占比；N = 日期对齐后的有效样本数。相关 ≠ 因果，且样本区间不同结果会变。</div>
    `;
  },

  /** 给定性分组挂实测徽标 */
  applyGroupBadges(rows) {
    const byId = new Map(rows.map(m => [m.id, m]));
    document.querySelectorAll('.fq-group-badge').forEach(el => {
      const title = el.dataset.fqGroup;
      const ids = this.GROUP_DRIVERS[title] || [];
      const candidates = ids.map(id => byId.get(id)).filter(Boolean);
      if (!candidates.length) {
        el.textContent = ids.length ? '暂无可用序列' : '无高频代理序列';
        el.classList.add('empty');
        return;
      }
      const m = candidates.sort((a, b) => Math.abs(b.r) - Math.abs(a.r))[0];
      const net = m.mode === 'abs'
        ? `${m.net >= 0 ? '+' : ''}${m.net.toFixed(1)}${m.unit}`
        : `${m.netPct >= 0 ? '+' : ''}${m.netPct.toFixed(2)}%`;
      el.textContent = `实测 |r| ${Math.abs(m.r).toFixed(2)} · ${m.name} ${net}`;
      el.title = `r=${m.r.toFixed(3)}，解释力 ${(m.r2 * 100).toFixed(1)}%，方向一致率 ${m.agree.toFixed(1)}%，N=${m.n}`;
    });
  }
};
