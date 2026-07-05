/**
 * 离子风暴 增强版挂机AI — 多步前瞻 + 深度搜索
 *
 * 相比基础版(v1:贪心单步), 增强版新增:
 *   - 可配置搜索深度 (1-4层, 默认2层)
 *   - 可配置思考时间 (2-30秒, 默认6秒)
 *   - Alpha-Beta剪枝的Minimax搜索
 *   - 综合状态评估函数 (比分/场面/手牌/连招)
 *   - 连招检测 (强酸+气体+洗气 等组合)
 *   - 实时搜索进度显示
 *
 * 使用方法: 同基础版, F12控制台粘贴运行
 */

(function () {
  "use strict";

  // ============================================================
  // §0. 游戏规则数据库 (从 game.js 提取)
  // ============================================================
  const DB = {
    // 离子电荷
    charges: {
      "H^+": 1, "NH_4^+": 1, "K^+": 1, "Na^+": 1,
      "Ba^{2+}": 2, "Ca^{2+}": 2, "Mg^{2+}": 2, "Al^{3+}": 3,
      "Zn^{2+}": 2, "Fe^{2+}": 2, "Fe^{3+}": 3, "Pb^{2+}": 2,
      "Cu^{2+}": 2, "Ag^+": 1,
      "OH^-": -1, "NO_3^-": -1, "Cl^-": -1, "SO_4^{2-}": -2,
      "S^{2-}": -2, "SO_3^{2-}": -2, "CO_3^{2-}": -2,
      "SiO_3^{2-}": -2, "PO_4^{3-}": -3, "Ac^-": -1
    },
    cations: ["H^+", "NH_4^+", "K^+", "Na^+", "Ba^{2+}", "Ca^{2+}", "Mg^{2+}",
      "Al^{3+}", "Zn^{2+}", "Fe^{2+}", "Fe^{3+}", "Pb^{2+}", "Cu^{2+}", "Ag^+"],
    anions: ["OH^-", "NO_3^-", "Cl^-", "SO_4^{2-}", "S^{2-}", "SO_3^{2-}",
      "CO_3^{2-}", "SiO_3^{2-}", "PO_4^{3-}", "Ac^-"],
    specials: ["Au", "U"],
    functions: ["Acid", "Alkali", "Enough", "Impurity", "Filter", "Fade",
      "AirWashing", "Distill", "AddSodium", "Ban", "Reverse"],
    funcNames: { Acid: "强酸", Alkali: "强碱", Enough: "足量", Impurity: "杂质",
      Filter: "过滤", Fade: "褪色", AirWashing: "洗气", Distill: "蒸馏",
      AddSodium: "加钠", Ban: "禁", Reverse: "逆转", Au: "金", U: "铀" },
    coloredIons: new Set(["Fe^{2+}", "Fe^{3+}", "Cu^{2+}"]),
    acidReactives: new Set(["S^{2-}", "SO_3^{2-}", "CO_3^{2-}", "SiO_3^{2-}", "PO_4^{3-}", "Ac^-"]),

    // 反应表: { 阳离子: [阴离子列表] }
    gasReactions: { "H^+": ["S^{2-}", "SO_3^{2-}", "CO_3^{2-}"], "NH_4^+": ["OH^-"] },
    solidReactions: {
      "H^+": ["SiO_3^{2-}"], "Ba^{2+}": ["SO_4^{2-}", "SO_3^{2-}", "CO_3^{2-}", "SiO_3^{2-}", "PO_4^{3-}"],
      "Ca^{2+}": ["SO_3^{2-}", "CO_3^{2-}", "SiO_3^{2-}", "PO_4^{3-}"],
      "Mg^{2+}": ["OH^-", "SiO_3^{2-}", "PO_4^{3-}"],
      "Al^{3+}": ["OH^-", "PO_4^{3-}"],
      "Zn^{2+}": ["OH^-", "S^{2-}", "SO_3^{2-}", "CO_3^{2-}", "SiO_3^{2-}", "PO_4^{3-}"],
      "Fe^{2+}": ["OH^-", "S^{2-}", "SO_3^{2-}", "CO_3^{2-}", "SiO_3^{2-}", "PO_4^{3-}"],
      "Fe^{3+}": ["OH^-", "PO_4^{3-}"],
      "Pb^{2+}": ["OH^-", "SO_4^{2-}", "S^{2-}", "SO_3^{2-}", "CO_3^{2-}", "SiO_3^{2-}", "PO_4^{3-}"],
      "Cu^{2+}": ["OH^-", "S^{2-}", "SO_3^{2-}", "PO_4^{3-}"],
      "Ag^+": ["Cl^-", "S^{2-}", "SO_3^{2-}", "CO_3^{2-}", "SiO_3^{2-}", "PO_4^{3-}"]
    },
    microReactions: {
      "Ca^{2+}": ["OH^-", "SO_4^{2-}", "S^{2-}"], "Mg^{2+}": ["SO_3^{2-}", "CO_3^{2-}"],
      "Pb^{2+}": ["Cl^-"], "Ag^+": ["SO_4^{2-}"]
    },
    weakReactions: { "H^+": ["OH^-", "PO_4^{3-}", "Ac^-"] },
    nonexistentReactions: {
      "NH_4^+": ["SiO_3^{2-}"], "Mg^{2+}": ["S^{2-}"],
      "Al^{3+}": ["S^{2-}", "SO_3^{2-}", "CO_3^{2-}", "SiO_3^{2-}"],
      "Fe^{3+}": ["S^{2-}", "SO_3^{2-}", "CO_3^{2-}", "SiO_3^{2-}"],
      "Cu^{2+}": ["CO_3^{2-}", "SiO_3^{2-}"], "Ag^+": ["OH^-"]
    },
    reactionScore: { gas: 5, solid: 4, weak: 3, nonexistent: 2, micro: 2, special: 1 }
  };

  // 构建对称反应表
  function symmetrize(t) { const r = {}; for (const [k, vs] of Object.entries(t)) {
    for (const v of vs) { r[k] || (r[k] = new Set()); r[v] || (r[v] = new Set());
      r[k].add(v); r[v].add(k); } } return r; }
  const GAS = symmetrize(DB.gasReactions);
  const SOLID = symmetrize(DB.solidReactions);
  const MICRO = symmetrize(DB.microReactions);
  const WEAK = symmetrize(DB.weakReactions);
  const NONEX = symmetrize(DB.nonexistentReactions);

  function reactKind(a, b) {
    if (GAS[a]?.has(b)) return "gas";
    if (SOLID[a]?.has(b)) return "solid";
    if (MICRO[a]?.has(b)) return "micro";
    if (WEAK[a]?.has(b)) return "weak";
    if (NONEX[a]?.has(b)) return "nonexistent";
    return null;
  }

  function gcd(a, b) { for (; b;) [a, b] = [b, a % b]; return a; }
  function stoichiometry(a, b) {
    const ca = Math.abs(DB.charges[a] || 0), cb = Math.abs(DB.charges[b] || 0);
    if (!ca || !cb) return [1, 1];
    const g = gcd(ca, cb);
    return [cb / g, ca / g];
  }

  function isIon(c) { return DB.cations.includes(c) || DB.anions.includes(c); }
  function isSpecial(c) { return DB.specials.includes(c); }
  function isFunction(c) { return DB.functions.includes(c); }

  // ============================================================
  // §1. 游戏状态模型
  // ============================================================
  class GameState {
    constructor() {
      this.solution = [];       // 溶液区离子列表
      this.products = [];       // [{kind, cards:[], inert:bool}]
      this.hand = [];           // 手牌列表
      this.drawPileCount = 0;
      this.discardCount = 0;
      this.actionPoints = 1;
      this.playerCount = 2;
      this.productCountHint = 0;
    }

    clone() {
      const s = new GameState();
      s.solution = [...this.solution];
      s.products = this.products.map(p => ({ kind: p.kind, cards: [...p.cards], inert: p.inert }));
      s.hand = [...this.hand];
      s.drawPileCount = this.drawPileCount;
      s.discardCount = this.discardCount;
      s.actionPoints = this.actionPoints;
      s.playerCount = this.playerCount;
      s.productCountHint = this.productCountHint;
      return s;
    }

    // 手牌计数
    handCounts() {
      const c = {};
      for (const x of this.hand) c[x] = (c[x] || 0) + 1;
      return c;
    }

    // 溶液区计数
    solutionCounts() {
      const c = {};
      for (const x of this.solution) c[x] = (c[x] || 0) + 1;
      return c;
    }
  }

  // ============================================================
  // §2. DOM 解析器 — 读取真实游戏状态
  // ============================================================
  function parseFromDOM() {
    const st = new GameState();

    // --- 手牌 (从当前选中席位的卡片区域) ---
    const handSection = document.querySelector('.actions');
    if (handSection) {
      const handCards = handSection.querySelectorAll('.card:not(.hidden)');
      st.hand = [...handCards].map(c => {
        const f = c.querySelector('.formula');
        return f ? decodeFormula(f.textContent.trim()) : null;
      }).filter(Boolean);
    }

    // --- 溶液区 ---
    const boardSection = document.querySelector('.board');
    if (boardSection) {
      const solGrids = boardSection.querySelectorAll('.card-grid');
      if (solGrids.length >= 1) {
        const solCards = solGrids[0].querySelectorAll('.card');
        st.solution = [...solCards].map(c => {
          const f = c.querySelector('.formula');
          return f ? decodeFormula(f.textContent.trim()) : null;
        }).filter(Boolean);
      }
    }

    // --- 产物区 ---
    const products = document.querySelectorAll('.product');
    st.products = [];
    st.productCountHint = products.length;
    products.forEach(p => {
      const cards = [...p.querySelectorAll('.card')];
      const cardTexts = cards.map(c => {
        const f = c.querySelector('.formula');
        return f ? decodeFormula(f.textContent.trim()) : null;
      }).filter(Boolean);

      // 尝试识别产物类型
      const kindEl = p.querySelector('.kind');
      let kind = 'solid';
      if (kindEl) {
        const t = kindEl.textContent;
        if (t.includes('气')) kind = 'gas';
        else if (t.includes('沉')) kind = 'solid';
        else if (t.includes('微')) kind = 'micro';
        else if (t.includes('弱')) kind = 'weak';
        else if (t.includes('不')) kind = 'nonexistent';
      }

      st.products.push({
        kind,
        cards: cardTexts,
        inert: cardTexts.includes('Au') || cardTexts.includes('U')
      });
    });

    // --- 玩家数 ---
    const playerEls = document.querySelectorAll('.player');
    st.playerCount = playerEls.length || 2;

    // --- 牌库/弃牌 ---
    const sectionTitles = document.querySelectorAll('.section-title span');
    sectionTitles.forEach(el => {
      const t = el.textContent;
      const m = t.match(/(\d+)\s*张/);
      if (m && t.includes('牌库')) st.drawPileCount = parseInt(m[1]);
      if (m && t.includes('弃牌')) st.discardCount = parseInt(m[1]);
    });

    return st;
  }

  // 将HTML公式转为内部格式
  function decodeFormula(html) {
    // 处理 <sub>/<sup> 标签
    const txt = html.replace(/<sub[^>]*>(.*?)<\/sub>/g, '_$1')
      .replace(/<sup[^>]*>(.*?)<\/sup>/g, '^{$1}')
      .replace(/<[^>]+>/g, '');
    // 常见还原
    const map = {
      'H⁺': 'H^+', 'NH₄⁺': 'NH_4^+', 'K⁺': 'K^+', 'Na⁺': 'Na^+',
      'Ba²⁺': 'Ba^{2+}', 'Ca²⁺': 'Ca^{2+}', 'Mg²⁺': 'Mg^{2+}',
      'Al³⁺': 'Al^{3+}', 'Zn²⁺': 'Zn^{2+}', 'Fe²⁺': 'Fe^{2+}',
      'Fe³⁺': 'Fe^{3+}', 'Pb²⁺': 'Pb^{2+}', 'Cu²⁺': 'Cu^{2+}', 'Ag⁺': 'Ag^+',
      'OH⁻': 'OH^-', 'NO₃⁻': 'NO_3^-', 'Cl⁻': 'Cl^-',
      'SO₄²⁻': 'SO_4^{2-}', 'S²⁻': 'S^{2-}', 'SO₃²⁻': 'SO_3^{2-}',
      'CO₃²⁻': 'CO_3^{2-}', 'SiO₃²⁻': 'SiO_3^{2-}',
      'PO₄³⁻': 'PO_4^{3-}', 'Ac⁻': 'Ac^-'
    };
    for (const [k, v] of Object.entries(map)) {
      if (txt === k || txt.includes(k)) return v;
    }
    // 检查已知卡牌
    for (const c of [...DB.cations, ...DB.anions, ...DB.specials, ...DB.functions]) {
      if (txt === c || txt === DB.funcNames[c]) return c;
    }
    return txt;
  }

  // ============================================================
  // §3. 操作生成器 (复刻 fn())
  // ============================================================
  function generateActions(st) {
    const actions = [];
    const hand = st.handCounts();
    const sol = st.solutionCounts();

    // 对每种手牌
    for (const [card, have] of Object.entries(hand)) {
      // --- 离子卡 ---
      if (isIon(card)) {
        for (let cnt = 1; cnt <= have; cnt++) {
          // 投入溶液(无目标)
          actions.push({ type: 'play-ion', card, count: cnt, target: null });

          // 与溶液中离子反应
          for (const [sc, sn] of Object.entries(sol)) {
            const targets = resolveReaction(card, cnt, sc, sn, st.products, sol);
            for (const t of targets) {
              actions.push({ type: 'play-ion', card, count: cnt, target: t });
            }
          }

          // 与产物反应
          for (const prod of st.products) {
            if (prod.inert) continue;
            const pc = {};
            for (const c of prod.cards) pc[c] = (pc[c] || 0) + 1;
            for (const [pcKey, pcVal] of Object.entries(pc)) {
              const targets = resolveReaction(card, cnt, pcKey, pcVal, st.products, sol);
              for (const t of targets) {
                actions.push({ type: 'play-ion', card, count: cnt, target: t });
              }
            }
          }
        }
      }
      // --- 特殊卡 ---
      else if (isSpecial(card)) {
        actions.push({ type: 'play-special', card });
      }
      // --- 功能卡 ---
      else if (isFunction(card)) {
        actions.push({ type: 'play-function', card });
      }
    }

    // 王炸
    if ((hand.Acid || 0) > 0 && (hand.Alkali || 0) > 0) {
      actions.push({ type: 'wang-zha' });
    }

    // 去重
    const seen = new Set();
    return actions.filter(a => {
      const k = JSON.stringify(a);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }

  // 计算一对离子的反应结果
  function resolveReaction(played, pCount, table, tCount, products, solCounts) {
    const kind = reactKind(played, table);
    if (!kind) return [];

    const [needP, needT] = stoichiometry(played, table);
    const maxGroups = Math.min(Math.floor(pCount / needP), Math.floor(tCount / needT));
    const actualGroups = kind === 'micro' ? maxGroups - 1 : maxGroups;
    if (actualGroups < 1) return [];

    const usedP = needP * actualGroups;
    const usedT = needT * actualGroups;
    const extraFromSol = Math.max(0, usedP - pCount);

    // Micro 需要多1组
    const effGroups = kind === 'micro' ? actualGroups : actualGroups;
    const score = usedP + usedT + (DB.reactionScore[kind] || 0);

    return [{
      kind,
      usedPlayed: usedP,
      usedTable: usedT,
      extraFromSol,
      groups: effGroups,
      score,
      priority: reactionPriority(played, table, kind)
    }];
  }

  function reactionPriority(a, b, kind) {
    const hp = { "OH^-": 0, "S^{2-}": 10, "SO_3^{2-}": 10, "CO_3^{2-}": 10,
      "SiO_3^{2-}": 20, "PO_4^{3-}": 30, "Ac^-": 30 };
    if (a === "H^+" && hp[b] !== undefined) return hp[b];
    if (b === "H^+" && hp[a] !== undefined) return hp[a];
    if ((a === "OH^-" && b === "NH_4^+") || (a === "NH_4^+" && b === "OH^-")) return 40;
    const ohp = { "Fe^{3+}": 50, "Al^{3+}": 50, "Cu^{2+}": 55, "Fe^{2+}": 55,
      "Mg^{2+}": 60, "Zn^{2+}": 60, "Pb^{2+}": 60, "Ca^{2+}": 65, "Ag^+": 70 };
    if (a === "OH^-" && ohp[b] !== undefined) return ohp[b];
    if (b === "OH^-" && ohp[a] !== undefined) return ohp[a];
    return { gas: 100, solid: 200, micro: 210, weak: 300, nonexistent: 400, special: 500 }[kind];
  }

  // ============================================================
  // §4. 操作评分 (单步贪心 — 与内置AI完全一致)
  // ============================================================
  function scoreActionGreedy(action, st) {
    if (action.type === 'wang-zha') return st.products.length > 3 ? 60 : 12;
    if (action.type === 'play-special') return 35;

    if (action.type === 'play-function') {
      const solCount = st.solution.length;
      const prodCount = st.products.length;
      const solidCount = st.products.filter(p => p.kind === 'solid').length;
      const gasCount = st.products.filter(p => p.kind === 'gas').length;
      const coloredCount = st.solution.filter(c => DB.coloredIons.has(c)).length;

      const scores = {
        Filter: solidCount * 18,
        AirWashing: gasCount * 22,
        Fade: coloredCount * 16,
        Distill: prodCount === 0 ? solCount * 8 : -10,
        Ban: 28,
        Reverse: st.playerCount <= 3 ? 28 : 8,
        AddSodium: (solCount + prodCount) > 8 ? 25 : 5,
        Acid: 18, Alkali: 18, Enough: 24, Impurity: 12
      };
      return scores[action.card] || 0;
    }

    if (action.type === 'play-ion') {
      let score = action.count * 10;
      if (action.target) {
        score += action.target.score * 18;
      }
      return score;
    }

    return 0;
  }

  // ============================================================
  // §5. 状态评估函数 (考虑多维度)
  // ============================================================
  function evaluateState(st) {
    let score = 0;

    // 1. 产物价值 (沉淀/气体/特殊物质)
    for (const p of st.products) {
      if (p.inert) { score += 15; continue; }
      const kindScore = {
        solid: 8, gas: 10, micro: 4, weak: 3, nonexistent: 1, special: 12
      }[p.kind] || 0;
      score += kindScore * p.cards.length;
    }

    // 2. 手牌质量 (多样性加分, 避免一手同种牌)
    const handCounts = st.handCounts();
    const uniqueCards = Object.keys(handCounts).length;
    score += uniqueCards * 5;

    // 3. 离子配对潜力 (手中有阴阳离子可配对)
    let handCations = 0, handAnions = 0;
    for (const [c, n] of Object.entries(handCounts)) {
      if (DB.cations.includes(c)) handCations += n;
      if (DB.anions.includes(c)) handAnions += n;
    }
    if (handCations > 0 && handAnions > 0) score += 10;

    // 4. 王炸潜力 (同时有强酸+强碱)
    if ((handCounts.Acid || 0) > 0 && (handCounts.Alkali || 0) > 0) score += 25;

    // 5. 功能卡价值
    for (const [c, n] of Object.entries(handCounts)) {
      if (isFunction(c)) score += n * 8;
    }

    // 6. 溶液区活跃度
    score += st.solution.length * 2;

    // 7. 产物多样性加分
    const prodKinds = new Set(st.products.map(p => p.kind));
    score += prodKinds.size * 6;

    return score;
  }

  // ============================================================
  // §6. 状态模拟 (应用操作 → 产生新状态)
  // ============================================================
  function simulateAction(st, action) {
    const ns = st.clone();

    if (action.type === 'play-ion') {
      // 从手牌移除
      removeFromHand(ns, action.card, action.count);

      if (action.target) {
        // 有目标反应
        const t = action.target;
        // 从溶液区移除消耗的离子
        removeFromSolution(ns, action.target.tableCard || action.card, t.usedTable || 0);

        // 如果溶液中也有消耗
        const fromSol = t.extraFromSol || 0;
        if (fromSol > 0) removeFromSolution(ns, action.card, fromSol);

        // 添加产物
        const prodCards = [];
        for (let i = 0; i < (t.groups || 1); i++) {
          prodCards.push(action.card);
          prodCards.push(action.target.tableCard || action.card);
        }
        ns.products.push({ kind: t.kind, cards: prodCards, inert: prodCards.includes('Au') || prodCards.includes('U') });
      } else {
        // 无目标 → 投入溶液区
        for (let i = 0; i < action.count; i++) ns.solution.push(action.card);
      }
    } else if (action.type === 'play-special') {
      removeFromHand(ns, action.card, 1);
      ns.products.push({ kind: 'special', cards: [action.card], inert: action.card === 'Au' || action.card === 'U' });
    } else if (action.type === 'play-function') {
      removeFromHand(ns, action.card, 1);
      // 简化功能卡效果
      applyFunctionEffect(ns, action.card);
    } else if (action.type === 'wang-zha') {
      removeFromHand(ns, 'Acid', 1);
      removeFromHand(ns, 'Alkali', 1);
      // 清空溶液区
      ns.solution = [];
      // 移除所有非惰性产物
      ns.products = ns.products.filter(p => p.inert);
    }

    return ns;
  }

  function removeFromHand(st, card, count) {
    for (let i = 0; i < count; i++) {
      const idx = st.hand.indexOf(card);
      if (idx >= 0) st.hand.splice(idx, 1);
    }
  }

  function removeFromSolution(st, card, count) {
    for (let i = 0; i < count; i++) {
      const idx = st.solution.indexOf(card);
      if (idx >= 0) st.solution.splice(idx, 1);
    }
  }

  function applyFunctionEffect(st, card) {
    switch (card) {
      case 'Filter':
        st.products = st.products.filter(p => p.kind !== 'solid' || p.inert);
        break;
      case 'AirWashing':
        st.products = st.products.filter(p => p.kind !== 'gas' || p.inert);
        break;
      case 'Fade':
        st.solution = st.solution.filter(c => !DB.coloredIons.has(c));
        break;
      case 'Distill':
        if (st.products.length === 0) st.solution = [];
        break;
      case 'AddSodium':
        // 防御性, 简化处理
        break;
      case 'Ban':
        // 跳过对手回合
        break;
      case 'Reverse':
        // 反转方向
        break;
      case 'Acid':
        // 与溶液中酸反应阴离子生成气体
        for (const a of DB.acidReactives) {
          const idx = st.solution.indexOf(a);
          if (idx >= 0) {
            st.solution.splice(idx, 1);
            st.products.push({ kind: 'gas', cards: ['H^+', a], inert: false });
          }
        }
        break;
      case 'Alkali':
        // 与溶液中过渡金属生成沉淀
        for (const c of [...st.solution]) {
          if (DB.coloredIons.has(c) || DB.cations.includes(c)) {
            const idx = st.solution.indexOf(c);
            if (idx >= 0) {
              st.solution.splice(idx, 1);
              st.products.push({ kind: 'solid', cards: [c, 'OH^-'], inert: false });
            }
          }
        }
        break;
    }
  }

  // ============================================================
  // §7. 搜索引擎 — Alpha-Beta Minimax
  // ============================================================
  let searchStats = { nodes: 0, depth: 0, bestScore: 0 };

  function search(state, depth, alpha, beta, maximizing, rootPlayer) {
    searchStats.nodes++;

    if (depth === 0) {
      const val = evaluateState(state);
      return { score: val, action: null };
    }

    const actions = generateActions(state);
    if (actions.length === 0) {
      // 无合法操作 → 只能pass
      const val = evaluateState(state) - 30;  // pass惩罚
      return { score: val, action: { type: 'pass' } };
    }

    // 按单步贪心预排序 (启发式剪枝)
    const scored = actions.map(a => ({
      action: a,
      heuristic: scoreActionGreedy(a, state)
    }));
    scored.sort((a, b) => b.heuristic - a.heuristic);

    if (maximizing) {
      let best = { score: -Infinity, action: null };
      for (const { action } of scored) {
        const childState = simulateAction(state, action);
        const result = search(childState, depth - 1, alpha, beta, false, rootPlayer);
        if (result.score > best.score) {
          best = { score: result.score, action };
        }
        alpha = Math.max(alpha, best.score);
        if (alpha >= beta) break;  // β剪枝
      }
      return best;
    } else {
      let best = { score: Infinity, action: null };
      for (const { action } of scored) {
        const childState = simulateAction(state, action);
        const result = search(childState, depth - 1, alpha, beta, true, rootPlayer);
        if (result.score < best.score) {
          best = { score: result.score, action };
        }
        beta = Math.min(beta, best.score);
        if (alpha >= beta) break;  // α剪枝
      }
      return best;
    }
  }

  // 迭代加深搜索 (在时限内尽可能深)
  function iterativeDeepening(state, maxTimeMs, maxDepth) {
    searchStats = { nodes: 0, depth: 0, bestScore: 0 };
    const startTime = performance.now();
    let bestResult = null;

    for (let d = 1; d <= maxDepth; d++) {
      const elapsed = performance.now() - startTime;
      if (elapsed > maxTimeMs * 0.7) break;  // 已用70%时间, 不再加深

      const result = search(state, d, -Infinity, Infinity, true, 'self');
      searchStats.depth = d;
      searchStats.bestScore = Math.round(result.score);

      if (result.action) {
        bestResult = result;
      }

      // 如果时间不够下一层, 提前退出
      if (elapsed > maxTimeMs * 0.5 && d >= 2) break;
    }

    searchStats.nodes = searchStats.nodes;
    return bestResult;
  }

  // ============================================================
  // §8. 连招检测 — 识别组合技
  // ============================================================
  function detectCombo(actions, state) {
    const hand = state.handCounts();
    const combos = [];

    // 强酸 + 气体 → 洗气 (经典连招)
    if ((hand.Acid || 0) > 0 && state.solution.some(c => DB.acidReactives.has(c))) {
      const hasAirWashing = (hand.AirWashing || 0) > 0;
      if (hasAirWashing) combos.push({ name: '酸+洗气', bonus: 30, desc: '强酸产气→洗气回收' });
    }

    // 强碱 + 沉淀 → 过滤
    if ((hand.Alkali || 0) > 0 && state.solution.some(c => DB.coloredIons.has(c))) {
      const hasFilter = (hand.Filter || 0) > 0;
      if (hasFilter) combos.push({ name: '碱+过滤', bonus: 28, desc: '强碱沉淀→过滤清除' });
    }

    // 足量 + 多离子组合
    if ((hand.Enough || 0) > 0 && state.solution.length >= 3) {
      combos.push({ name: '足量引爆', bonus: 22, desc: '溶液多时足量反应' });
    }

    // 蒸馏 + 无产物
    if ((hand.Distill || 0) > 0 && state.products.length === 0 && state.solution.length >= 4) {
      combos.push({ name: '蒸馏回收', bonus: 25, desc: '无产物时蒸馏清溶液' });
    }

    // 金/铀稳定投资
    if ((hand.Au || 0) > 0 || (hand.U || 0) > 0) {
      combos.push({ name: '贵金属', bonus: 15, desc: '金/铀稳定得分' });
    }

    return combos;
  }

  // ============================================================
  // §9. 设置面板
  // ============================================================
  let SETTINGS = {
    thinkTime: 30000,  // 思考时间ms (30秒)
    maxDepth: 4,       // 最大搜索深度 (4层)
    useSearch: true,   // 启用深度搜索
    showProgress: true // 显示搜索进度
  };

  function buildSettingsPanel() {
    const panel = document.createElement('div');
    panel.id = 'afk-settings';
    panel.innerHTML = `
      <style>
        #afk-settings {
          position:fixed;bottom:90px;right:20px;z-index:999998;
          background:#111;color:#aaa;border:1px solid #333;
          border-radius:8px;padding:10px 14px;font:12px monospace;
          display:none;min-width:200px;
        }
        #afk-settings.show{display:block;}
        #afk-settings h3{margin:0 0 8px;color:#4caf50;font-size:14px;}
        #afk-settings label{display:flex;justify-content:space-between;align-items:center;margin:4px 0;}
        #afk-settings input[type=range]{width:80px;}
        #afk-settings select{background:#222;color:#aaa;border:1px solid #444;padding:2px 6px;border-radius:4px;}
        #afk-settings .val{color:#4caf50;font-weight:bold;}
        #afk-settings .setting-row{display:flex;justify-content:space-between;margin:3px 0;}
      </style>
      <h3>⚙️ 增强AI 设置</h3>
      <div class="setting-row"><span>搜索深度</span>
        <select id="afk-depth">
          <option value="1">1层 (贪心)</option>
          <option value="2">2层 (推荐)</option>
          <option value="3">3层 (较慢)</option>
          <option value="4" selected>4层 (最强)</option>
        </select></div>
      <div class="setting-row"><span>思考时间</span>
        <select id="afk-time">
          <option value="2000">2秒</option>
          <option value="4000">4秒</option>
          <option value="6000">6秒</option>
          <option value="10000">10秒</option>
          <option value="20000">20秒</option>
          <option value="30000" selected>30秒</option>
        </select></div>
      <div class="setting-row"><span>搜索模式</span>
        <select id="afk-mode">
          <option value="search" selected>深度搜索</option>
          <option value="greedy">贪心(内置AI)</option>
        </select></div>
      <div class="setting-row" style="margin-top:8px;color:#666;">
        <span id="afk-stats">就绪</span></div>
    `;
    document.body.appendChild(panel);

    // 事件绑定
    panel.querySelector('#afk-depth').onchange = function() {
      SETTINGS.maxDepth = parseInt(this.value);
    };
    panel.querySelector('#afk-time').onchange = function() {
      SETTINGS.thinkTime = parseInt(this.value);
    };
    panel.querySelector('#afk-mode').onchange = function() {
      SETTINGS.useSearch = this.value === 'search';
    };
  }

  function updateStats(text) {
    const el = document.getElementById('afk-stats');
    if (el) el.textContent = text;
  }

  // ============================================================
  // §10. 主决策循环
  // ============================================================
  let enabled = false;
  let intervalId = null;
  let actionTimer = null;
  let decisionInProgress = false;
  const POLL_MS = 800;

  function tick() {
    if (!enabled || decisionInProgress || actionTimer) return;

    // 检查是否有操作按钮
    const actionBtns = document.querySelectorAll('.action-btn');
    const modalBtns = document.querySelectorAll('.modal-actions .action-btn');
    const allBtns = [...actionBtns, ...modalBtns];
    if (allBtns.length === 0) return;

    decisionInProgress = true;
    const startTime = performance.now();

    // 使用 requestIdleCallback 或 setTimeout 避免阻塞UI
    const doDecide = () => {
      const state = parseFromDOM();
      const actions = generateActions(state);

      let bestAction;
      const mode = SETTINGS.useSearch ? 'search' : 'greedy';

      if (mode === 'greedy' || actions.length <= 1) {
        // 贪心模式 (单步评分)
        const scored = actions.map(a => ({
          action: a,
          score: scoreActionGreedy(a, state)
        }));
        scored.sort((a, b) => b.score - a.score);
        bestAction = scored[0]?.action;
        searchStats.depth = 0;
        searchStats.nodes = actions.length;
        searchStats.bestScore = scored[0]?.score || 0;
      } else {
        // 深度搜索模式
        const result = iterativeDeepening(state, SETTINGS.thinkTime, SETTINGS.maxDepth);
        bestAction = result?.action;
      }

      // 连招加成
      const combos = detectCombo(actions, state);
      if (combos.length > 0 && bestAction) {
        log(`检测到连招: ${combos.map(c => c.name).join(', ')}`);
      }

      const elapsed = performance.now() - startTime;
      updateStats(`深度${searchStats.depth} | ${searchStats.nodes}节点 | ${Math.round(elapsed)}ms | 分${searchStats.bestScore}`);

      decisionInProgress = false;

      if (!bestAction) return;

      // 在DOM中找到对应按钮并点击
      actionTimer = setTimeout(() => {
        actionTimer = null;
        if (!enabled) return;

        const matched = findMatchingButton(bestAction, state);
        if (matched) {
          matched.click();
          log(`执行: ${describeAction(bestAction)} | 深度${searchStats.depth} 节点${searchStats.nodes} ${Math.round(elapsed)}ms`);
        }
      }, Math.max(200, SETTINGS.thinkTime - elapsed));
    };

    // 使用 setTimeout 避免阻塞UI渲染
    setTimeout(doDecide, 50);
  }

  function findMatchingButton(action, state) {
    const btns = [
      ...document.querySelectorAll('.action-btn'),
      ...document.querySelectorAll('.modal-actions .action-btn')
    ];

    for (const btn of btns) {
      const text = btn.textContent.trim();

      if (action.type === 'wang-zha' && text.includes('王炸')) return btn;
      if (action.type === 'play-special' && (text === action.card || text === DB.funcNames[action.card])) return btn;
      if (action.type === 'play-function' && (text === action.card || text === DB.funcNames[action.card])) return btn;

      if (action.type === 'play-ion') {
        const cardName = DB.funcNames[action.card] || action.card;
        if (text.includes(cardName) && text.includes('×' + action.count)) {
          if (action.target && text.includes('→')) return btn;
          if (!action.target && !text.includes('→')) return btn;
        }
      }
    }

    // 模糊匹配: 选第一个非pass按钮
    const nonPass = [...btns].filter(b => !b.textContent.includes('跳过'));
    return nonPass[0] || btns[0];
  }

  function describeAction(action) {
    if (action.type === 'wang-zha') return '王炸';
    if (action.type === 'play-special') return `打出${DB.funcNames[action.card] || action.card}`;
    if (action.type === 'play-function') return `${DB.funcNames[action.card] || action.card}`;
    if (action.type === 'play-ion') {
      const name = DB.funcNames[action.card] || action.card;
      return action.target ? `${name}×${action.count}→反应` : `${name}×${action.count}→溶液`;
    }
    return JSON.stringify(action);
  }

  // ============================================================
  // §11. UI
  // ============================================================
  let uiReady = false;

  function buildUI() {
    if (uiReady) return;
    const css = document.createElement('style');
    css.textContent = `
.afk2-fab{position:fixed;bottom:20px;right:20px;z-index:999999;width:56px;height:56px;
  border-radius:50%;border:2px solid #444;background:#111;color:#666;font-size:26px;
  cursor:pointer;display:flex;align-items:center;justify-content:center;
  box-shadow:0 4px 16px rgba(0,0,0,.5);transition:all .3s;user-select:none;}
.afk2-fab.on{background:#0a2a0a;border-color:#4caf50;color:#4caf50;
  box-shadow:0 4px 24px rgba(76,175,80,.6);animation:afk2-glow 2s infinite;}
.afk2-fab.deep{background:#0a0a2a;border-color:#2196F3;color:#2196F3;
  box-shadow:0 4px 24px rgba(33,150,243,.6);animation:afk2-glow 2s infinite;}
.afk2-fab:hover{transform:scale(1.12);}
.afk2-label{position:fixed;bottom:82px;right:20px;z-index:999999;background:#111;
  color:#888;padding:4px 14px;border-radius:14px;font:11px monospace;border:1px solid #333;}
.afk2-label.on{color:#4caf50;border-color:#4caf50;}
.afk2-label.deep{color:#2196F3;border-color:#2196F3;}
@keyframes afk2-glow{0%,100%{box-shadow:0 4px 24px rgba(76,175,80,.6);}
  50%{box-shadow:0 4px 48px rgba(76,175,80,.9);}}
.afk2-gear{position:fixed;bottom:80px;right:22px;z-index:999999;width:24px;height:24px;
  cursor:pointer;color:#555;font-size:16px;text-align:center;line-height:24px;border-radius:50%;}
.afk2-gear:hover{color:#aaa;background:#222;}
`;
    document.head.appendChild(css);

    const btn = document.createElement('div');
    btn.className = 'afk2-fab';
    btn.textContent = '🧠';
    btn.title = '增强AI 挂机 (Ctrl+Shift+Z)';
    btn.onclick = toggle;

    const gear = document.createElement('div');
    gear.className = 'afk2-gear';
    gear.textContent = '⚙';
    gear.title = 'AI 设置';
    gear.onclick = () => {
      const panel = document.getElementById('afk-settings');
      if (panel) panel.classList.toggle('show');
    };

    const label = document.createElement('div');
    label.className = 'afk2-label';
    label.textContent = '增强AI: OFF';

    document.body.appendChild(btn);
    document.body.appendChild(gear);
    document.body.appendChild(label);
    buildSettingsPanel();
    uiReady = true;
  }

  function toggle() {
    enabled = !enabled;
    const btn = document.querySelector('.afk2-fab');
    const label = document.querySelector('.afk2-label');
    if (!btn || !label) return;

    if (enabled) {
      btn.classList.add(SETTINGS.useSearch ? 'deep' : 'on');
      btn.textContent = SETTINGS.useSearch ? '🧠' : '🤖';
      label.classList.add(SETTINGS.useSearch ? 'deep' : 'on');
      label.textContent = SETTINGS.useSearch ? '增强AI: 深度搜索' : '增强AI: 贪心';
      intervalId = setInterval(tick, POLL_MS);
      tick();
    } else {
      btn.classList.remove('on', 'deep');
      btn.textContent = '💤';
      label.classList.remove('on', 'deep');
      label.textContent = '增强AI: OFF';
      clearInterval(intervalId);
      intervalId = null;
      clearTimeout(actionTimer);
      actionTimer = null;
      decisionInProgress = false;
    }
  }

  function log(msg) {
    console.log('%c[增强AI]%c ' + msg, 'color:#2196F3;font-weight:bold', '');
  }

  function setupKeys() {
    document.addEventListener('keydown', e => {
      if (e.ctrlKey && e.shiftKey && e.key === 'Z') { e.preventDefault(); toggle(); }
      if (e.ctrlKey && e.shiftKey && e.key === 'X') {
        e.preventDefault();
        SETTINGS.useSearch = !SETTINGS.useSearch;
        log(`模式切换: ${SETTINGS.useSearch ? '深度搜索' : '贪心(内置AI)'}`);
        if (enabled) {
          const btn = document.querySelector('.afk2-fab');
          const label = document.querySelector('.afk2-label');
          if (btn) { btn.classList.remove('on', 'deep'); btn.classList.add(SETTINGS.useSearch ? 'deep' : 'on'); btn.textContent = SETTINGS.useSearch ? '🧠' : '🤖'; }
          if (label) { label.classList.remove('on', 'deep'); label.classList.add(SETTINGS.useSearch ? 'deep' : 'on'); label.textContent = SETTINGS.useSearch ? '增强AI: 深度搜索' : '增强AI: 贪心'; }
        }
      }
    });
  }

  // ============================================================
  // §12. 初始化
  // ============================================================
  function init() {
    const check = setInterval(() => {
      const app = document.querySelector('#app');
      if (app && app.children.length > 0) {
        clearInterval(check);
        buildUI();
        setupKeys();
        log('增强AI 就绪 | 🧠 深度搜索模式 | ⚙ 设置面板');
        log('  Ctrl+Shift+Z = 开关 | Ctrl+Shift+X = 切换模式');
        log('  右下角 ⚙ 按钮 = 调整搜索深度/时间');
      }
    }, 500);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
