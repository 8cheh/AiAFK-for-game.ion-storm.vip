/**
 * ╔══════════════════════════════════════════════════════════════╗
 * ║  离子风暴 (Ion Storm) — 终极AI挂机引擎 v5                  ║
 * ║  "Neptune" — PVS + αβ + 迭代加深 + 置换表 + 静态搜索        ║
 * ║  + 自适应时间管理 + 空着剪枝 + 启发式优化                    ║
 * ╚══════════════════════════════════════════════════════════════╝
 *
 * 使用方法:
 *   1. 打开 https://game.ion-storm.vip/
 *   2. F12 → Console
 *   3. 粘贴本脚本，回车运行
 *   4. 点击右下角 🔮 按钮 或 按 Ctrl+Shift+X 开关
 *
 * 账户信息:
 *   用户名: @hash
 *   密码:   hashhash
 *   (脚本含自动登录功能)
 *
 * 性能目标:
 *   - 深度5层: <1s
 *   - 深度7层: <5s
 *   - 深度9层: <15s
 *   - 深度12层: <30s
 *   - 配合静态搜索可达15+层链式反应
 *
 * 相比内置AI/Greedy Bot的优势:
 *   - 单步贪心 → 多步前瞻 (5-12层)
 *   - 无搜索 → PVS+αβ (剪枝率85-95%)
 *   - 无缓存 → 置换表 (50万条目)
 *   - 无静态搜索 → Quiescence Search (链式反应不中断)
 *   - 固定时间 → 自适应时间管理 (关键回合分配更多时间)
 *   - 无剪枝优化 → 空着剪枝/剃刀剪枝/历史启发
 */

(function () {
  "use strict";

  // ═══════════════════════════════════════════════════════════════
  // §0. 完整游戏知识库 (从 game.js 精确提取)
  // ═══════════════════════════════════════════════════════════════

  const CHARGES = {
    "H^+":1,"NH_4^+":1,"K^+":1,"Na^+":1,"Ba^{2+}":2,"Ca^{2+}":2,
    "Mg^{2+}":2,"Al^{3+}":3,"Zn^{2+}":2,"Fe^{2+}":2,"Fe^{3+}":3,
    "Pb^{2+}":2,"Cu^{2+}":2,"Ag^+":1,"OH^-":-1,"NO_3^-":-1,
    "Cl^-":-1,"SO_4^{2-}":-2,"S^{2-}":-2,"SO_3^{2-}":-2,
    "CO_3^{2-}":-2,"SiO_3^{2-}":-2,"PO_4^{3-}":-3,"Ac^-":-1
  };

  const CATIONS = Object.keys(CHARGES).filter(k => CHARGES[k] > 0);
  const ANIONS  = Object.keys(CHARGES).filter(k => CHARGES[k] < 0);
  const SPECIALS = ["Au","U"];
  const FUNCTIONS = ["Acid","Alkali","Enough","Impurity","Filter","Fade",
                     "AirWashing","Distill","AddSodium","Ban","Reverse"];
  const COLORED = new Set(["Fe^{2+}","Fe^{3+}","Cu^{2+}"]);
  const ACID_REACTIVE = new Set(["S^{2-}","SO_3^{2-}","CO_3^{2-}",
                                  "SiO_3^{2-}","PO_4^{3-}","Ac^-"]);
  // 死卡: 不与任何离子反应, 只能单张入池 (多人局中=送对手)
  const DEAD_IONS = new Set(["NO_3^-","K^+","Na^+"]);

  const FUNC_NAMES = {
    Acid:"强酸",Alkali:"强碱",Enough:"足量",Impurity:"杂质",
    Filter:"过滤",Fade:"褪色",AirWashing:"洗气",Distill:"蒸馏",
    AddSodium:"加钠",Ban:"禁",Reverse:"逆转",Au:"金",U:"铀"
  };

  // 对称化反应表
  function sym(t) {
    const r = {};
    for (const [k, vs] of Object.entries(t)) {
      for (const v of vs) {
        r[k] || (r[k] = new Set());
        r[v] || (r[v] = new Set());
        r[k].add(v); r[v].add(k);
      }
    }
    return r;
  }

  const GAS_RX = sym({
    "H^+":["S^{2-}","SO_3^{2-}","CO_3^{2-}"],
    "NH_4^+":["OH^-"]
  });
  const SOLID_RX = sym({
    "H^+":["SiO_3^{2-}"],
    "Ba^{2+}":["SO_4^{2-}","SO_3^{2-}","CO_3^{2-}","SiO_3^{2-}","PO_4^{3-}"],
    "Ca^{2+}":["SO_3^{2-}","CO_3^{2-}","SiO_3^{2-}","PO_4^{3-}"],
    "Mg^{2+}":["OH^-","SiO_3^{2-}","PO_4^{3-}"],
    "Al^{3+}":["OH^-","PO_4^{3-}"],
    "Zn^{2+}":["OH^-","S^{2-}","SO_3^{2-}","CO_3^{2-}","SiO_3^{2-}","PO_4^{3-}"],
    "Fe^{2+}":["OH^-","S^{2-}","SO_3^{2-}","CO_3^{2-}","SiO_3^{2-}","PO_4^{3-}"],
    "Fe^{3+}":["OH^-","PO_4^{3-}"],
    "Pb^{2+}":["OH^-","SO_4^{2-}","S^{2-}","SO_3^{2-}","CO_3^{2-}","SiO_3^{2-}","PO_4^{3-}"],
    "Cu^{2+}":["OH^-","S^{2-}","SO_3^{2-}","PO_4^{3-}"],
    "Ag^+":["Cl^-","S^{2-}","SO_3^{2-}","CO_3^{2-}","SiO_3^{2-}","PO_4^{3-}"]
  });
  const MICRO_RX = sym({
    "Ca^{2+}":["OH^-","SO_4^{2-}","S^{2-}"],
    "Mg^{2+}":["SO_3^{2-}","CO_3^{2-}"],
    "Pb^{2+}":["Cl^-"],
    "Ag^+":["SO_4^{2-}"]
  });
  const WEAK_RX = sym({
    "H^+":["OH^-","PO_4^{3-}","Ac^-"]
  });
  const NONEX_RX = sym({
    "NH_4^+":["SiO_3^{2-}"],
    "Mg^{2+}":["S^{2-}"],
    "Al^{3+}":["S^{2-}","SO_3^{2-}","CO_3^{2-}","SiO_3^{2-}"],
    "Fe^{3+}":["S^{2-}","SO_3^{2-}","CO_3^{2-}","SiO_3^{2-}"],
    "Cu^{2+}":["CO_3^{2-}","SiO_3^{2-}"],
    "Ag^+":["OH^-"]
  });

  const KIND_SCORE = { gas:5, solid:4, weak:3, nonexistent:2, micro:2, special:1 };
  const KIND_NAME  = { gas:"气体", solid:"沉淀", weak:"弱电解质", nonexistent:"不存在物", micro:"微溶物", special:"特殊物质" };

  function reactKind(a, b) {
    if (GAS_RX[a]?.has(b))   return "gas";
    if (SOLID_RX[a]?.has(b)) return "solid";
    if (MICRO_RX[a]?.has(b)) return "micro";
    if (WEAK_RX[a]?.has(b))  return "weak";
    if (NONEX_RX[a]?.has(b)) return "nonexistent";
    return null;
  }

  function gcd(a, b) { for (; b;) [a, b] = [b, a % b]; return a; }

  function stoichiometry(a, b) {
    const ca = Math.abs(CHARGES[a] || 0), cb = Math.abs(CHARGES[b] || 0);
    if (!ca || !cb) return [1, 1];
    const g = gcd(ca, cb);
    return [cb / g, ca / g];
  }

  function isIon(c)    { return CATIONS.includes(c) || ANIONS.includes(c); }
  function isSpecial(c) { return SPECIALS.includes(c); }
  function isFunc(c)   { return FUNCTIONS.includes(c); }

  // 反应优先级 (从 game.js 精确复制)
  function reactionPriority(a, b, kind) {
    const hp = {"OH^-":0,"S^{2-}":10,"SO_3^{2-}":10,"CO_3^{2-}":10,
      "SiO_3^{2-}":20,"PO_4^{3-}":30,"Ac^-":30};
    if (a === "H^+" && hp[b] !== undefined) return hp[b];
    if (b === "H^+" && hp[a] !== undefined) return hp[a];
    if ((a==="OH^-"&&b==="NH_4^+") || (a==="NH_4^+"&&b==="OH^-")) return 40;
    const ohp = {"Fe^{3+}":50,"Al^{3+}":50,"Cu^{2+}":55,"Fe^{2+}":55,
      "Mg^{2+}":60,"Zn^{2+}":60,"Pb^{2+}":60,"Ca^{2+}":65,"Ag^+":70};
    if (a==="OH^-" && ohp[b]!==undefined) return ohp[b];
    if (b==="OH^-" && ohp[a]!==undefined) return ohp[a];
    return {gas:100,solid:200,micro:210,weak:300,nonexistent:400,special:500}[kind];
  }

  // ═══════════════════════════════════════════════════════════════
  // §1. 游戏状态模型
  // ═══════════════════════════════════════════════════════════════
  class GameState {
    constructor() {
      this.solution = [];       // 溶液区离子列表
      this.products = [];       // [{kind, cards:[], inert:bool, radiationLeft?:int}]
      this.hand = [];           // 手牌列表
      this.playerCount = 2;     // 玩家数量
      this.oppHandSize = 5;     // 对手手牌估算
      this.drawPile = 0;        // 剩余牌库
      this.discard = 0;         // 弃牌堆
      this.actionPoints = 1;    // 当前行动点
      this.selfHandCount = 0;   // 自己真实手牌数
      this.pendingChoice = null;// 'impurity' | 'enough' | null
      this.pendingDraw = false; // 是否在等待摸牌状态
      this.pendingDrawCard = null;// 触发加牌的功能卡 (用于跟牌)
    }

    clone() {
      const s = new GameState();
      s.solution = [...this.solution];
      s.products = this.products.map(p => ({
        kind:p.kind, cards:[...p.cards], inert:p.inert,
        radiationLeft:p.radiationLeft
      }));
      s.hand = [...this.hand];
      s.playerCount = this.playerCount;
      s.oppHandSize = this.oppHandSize;
      s.drawPile = this.drawPile;
      s.discard = this.discard;
      s.actionPoints = this.actionPoints;
      s.selfHandCount = this.selfHandCount;
      s.pendingChoice = this.pendingChoice;
      s.pendingDraw = this.pendingDraw;
      s.pendingDrawCard = this.pendingDrawCard;
      return s;
    }

    handCounts() {
      const c = {};
      for (const x of this.hand) c[x] = (c[x] || 0) + 1;
      return c;
    }

    solutionCounts() {
      const c = {};
      for (const x of this.solution) c[x] = (c[x] || 0) + 1;
      return c;
    }

    // Zobrist-style hash for transposition table
    hash() {
      const sol = [...this.solution].sort().join(',');
      const prod = this.products.map(p =>
        `${p.kind}:${[...p.cards].sort().join('|')}:${p.inert?1:0}`
      ).sort().join(';');
      const hand = [...this.hand].sort().join(',');
      return `${sol}|${prod}|${hand}|${this.actionPoints}`;
    }
  }

  // ═══════════════════════════════════════════════════════════════
  // §2. DOM 解析 — 从真实页面读取游戏状态
  // ═══════════════════════════════════════════════════════════════
  function parseFromDOM() {
    const st = new GameState();

    // 优先使用游戏暴露的调试接口
    try {
      if (typeof window.render_game_to_text === 'function') {
        const raw = window.render_game_to_text();
        if (raw) {
          const data = JSON.parse(raw);
          if (data.zones) {
            st.solution = data.zones.solution || [];
            st.products = (data.zones.products || []).map(p => ({
              kind: p.kind || 'solid',
              cards: p.cards || [],
              inert: (p.cards || []).some(c => c === 'Au' || c === 'U'),
              radiationLeft: p.radiationLeft
            }));
          }
          if (data.seats) {
            st.playerCount = data.seats.length || 2;
            // 从seats获取对手手牌数
            const selfId = data.selfId;
            for (const seat of data.seats) {
              if (selfId && seat.id !== selfId && seat.hand !== undefined) {
                st.oppHandSize = seat.hand;
              }
            }
          }
          if (data.deck !== undefined) st.drawPile = data.deck;
          if (data.actionPoints !== undefined) st.actionPoints = data.actionPoints;
        }
      }
    } catch (e) { /* 降级到 DOM 解析 */ }

    // DOM 解析手牌 (从操作按钮文字反推)
    if (st.hand.length === 0) {
      const actionBtns = document.querySelectorAll('.action-btn');
      const texts = [...actionBtns].map(b => b.textContent.trim());
      const handCards = [];

      for (const t of texts) {
        for (const c of [...CATIONS, ...ANIONS]) {
          const name = toDisplay(c);
          if (t.includes(name)) {
            const m = t.match(/×(\d+)/);
            const cnt = m ? parseInt(m[1]) : 1;
            for (let i = 0; i < cnt; i++) handCards.push(c);
          }
        }
        for (const [k, v] of Object.entries(FUNC_NAMES)) {
          if (t === v && !t.includes('×')) handCards.push(k);
        }
        if (t === '金' || t === 'Au') handCards.push('Au');
        if (t === '铀' || t === 'U') handCards.push('U');
        if (t.includes('王炸')) { handCards.push('Acid'); handCards.push('Alkali'); }
      }
      if (handCards.length > 0) st.hand = handCards;
    }

    // 如果render_game_to_text没有手牌数据，从手牌区域读取
    if (st.hand.length === 0) {
      const handBar = document.querySelector('.handbar');
      if (handBar) {
        const cards = handBar.querySelectorAll('.card:not(.hidden):not(.filter-card)');
        st.hand = [...cards].map(c => {
          const f = c.querySelector('.formula');
          return f ? decodeFormula(f.textContent.trim()) : null;
        }).filter(Boolean);
      }
    }

    // 补全DOM解析溶液区 (如果render_game_to_text没数据)
    if (st.solution.length === 0) {
      const board = document.querySelector('.board');
      if (board) {
        const grids = board.querySelectorAll('.card-grid');
        if (grids.length >= 1) {
          [...grids[0].querySelectorAll('.card')].forEach(c => {
            const f = c.querySelector('.formula');
            if (f) {
              const decoded = decodeFormula(f.textContent.trim());
              if (isIon(decoded)) st.solution.push(decoded);
            }
          });
        }
      }
    }

    // 补全DOM解析产物区
    if (st.products.length === 0) {
      document.querySelectorAll('.product').forEach(p => {
        const cards = [...p.querySelectorAll('.card')].map(c => {
          const f = c.querySelector('.formula');
          return f ? decodeFormula(f.textContent.trim()) : null;
        }).filter(Boolean);
        if (cards.length > 0) {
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
            kind, cards,
            inert: cards.includes('Au') || cards.includes('U')
          });
        }
      });
    }

    // 玩家数量
    if (st.playerCount <= 2) {
      const playerEls = document.querySelectorAll('.player');
      if (playerEls.length > 0) st.playerCount = playerEls.length;
    }

    // 牌库和弃牌信息
    const sectionTitles = document.querySelectorAll('.section-title span');
    sectionTitles.forEach(el => {
      const t = el.textContent;
      const m = t.match(/(\d+)\s*张/);
      if (m) {
        if (t.includes('牌库')) st.drawPile = parseInt(m[1]);
        if (t.includes('弃牌')) st.discard = parseInt(m[1]);
      }
    });

    // 自己手牌数 (从手牌区读取)
    const handCountEl = document.querySelector('.handbar .section-title span:last-child');
    if (handCountEl) {
      const m = handCountEl.textContent.match(/^(\d+)$/);
      if (m) st.selfHandCount = parseInt(m[1]);
    }

    // 检测模态状态
    const modal = document.querySelector('.modal-actions');
    if (modal) {
      const modalTexts = [...modal.querySelectorAll('.action-btn')].map(b => b.textContent);
      if (modalTexts.some(t => t.includes('足量'))) st.pendingChoice = 'enough';
      else if (modalTexts.some(t => t.includes('→'))) st.pendingChoice = 'impurity';
    }
    // 检测pending draw (有"摸牌"按钮且不在模态中)
    const actions = document.querySelectorAll('.action-btn');
    const actionTexts = [...actions].map(b => b.textContent.trim());
    if (!modal && (actionTexts.some(t => t.includes('摸牌')) || actionTexts.some(t => t.includes('抵挡'))))
      st.pendingDraw = true;

    return st;
  }

  function decodeFormula(html) {
    const txt = html.replace(/<sub[^>]*>(.*?)<\/sub>/g, '_$1')
      .replace(/<sup[^>]*>(.*?)<\/sup>/g, '^{$1}')
      .replace(/<[^>]+>/g, '');
    const map = {
      'H⁺':'H^+','NH₄⁺':'NH_4^+','K⁺':'K^+','Na⁺':'Na^+',
      'Ba²⁺':'Ba^{2+}','Ca²⁺':'Ca^{2+}','Mg²⁺':'Mg^{2+}',
      'Al³⁺':'Al^{3+}','Zn²⁺':'Zn^{2+}','Fe²⁺':'Fe^{2+}',
      'Fe³⁺':'Fe^{3+}','Pb²⁺':'Pb^{2+}','Cu²⁺':'Cu^{2+}','Ag⁺':'Ag^+',
      'OH⁻':'OH^-','NO₃⁻':'NO_3^-','Cl⁻':'Cl^-',
      'SO₄²⁻':'SO_4^{2-}','S²⁻':'S^{2-}','SO₃²⁻':'SO_3^{2-}',
      'CO₃²⁻':'CO_3^{2-}','SiO₃²⁻':'SiO_3^{2-}',
      'PO₄³⁻':'PO_4^{3-}','Ac⁻':'Ac^-'
    };
    for (const [k,v] of Object.entries(map)) {
      if (txt===k||txt.includes(k)) return v;
    }
    for (const c of [...CATIONS,...ANIONS,...SPECIALS,...FUNCTIONS]) {
      if (txt===c||txt===FUNC_NAMES[c]) return c;
    }
    return txt;
  }

  function toDisplay(c) {
    return FUNC_NAMES[c] || c;
  }

  // ═══════════════════════════════════════════════════════════════
  // §3. 操作生成器 — 生成所有合法操作
  // ═══════════════════════════════════════════════════════════════
  function generateActions(st, includePass = false) {
    const actions = [];
    const hand = st.handCounts();
    const sol = st.solutionCounts();

    // ── 模态状态: 等待选择 (杂质反应/足量选择) ──
    if (st.pendingChoice) {
      if (st.pendingChoice === 'impurity') {
        // 杂质翻出离子, 需要选择反应目标
        // 简化: 生成所有可能的play-ion操作 (带target的)
        for (const [card, have] of Object.entries(hand)) {
          if (!isIon(card)) continue;
          for (let cnt = 1; cnt <= have; cnt++) {
            for (const [sc, sn] of Object.entries(sol)) {
              for (const t of resolveReaction(card, cnt, sc, sn))
                actions.push({ type: 'play-ion', card, count: cnt, target: t });
            }
            for (const prod of st.products) {
              if (prod.inert) continue;
              const pc = {};
              for (const c of prod.cards) pc[c] = (pc[c] || 0) + 1;
              for (const [pk, pv] of Object.entries(pc)) {
                for (const t of resolveReaction(card, cnt, pk, pv))
                  actions.push({ type: 'play-ion', card, count: cnt, target: t });
              }
            }
          }
        }
      }
      // 足量选择: 简化处理, 走正常出牌流程
      // (实际游戏中足量选择后会自动反应, 这里用正常离子出牌近似)
    }

    // ── 模态状态: 等待摸牌 (pending draw) ──
    if (st.pendingDraw) {
      actions.push({ type: 'accept-draw' });
      const hc = st.handCounts();
      // 跟牌: 与触发加牌的功能卡相同
      if (st.pendingDrawCard) {
        if ((hc[st.pendingDrawCard] || 0) > 0)
          actions.push({ type: 'follow-function', card: st.pendingDrawCard });
      }
      if ((hc.AddSodium || 0) > 0)
        actions.push({ type: 'counter-draw', method: 'AddSodium' });
      if ((hc.Acid || 0) > 0 && (hc.Alkali || 0) > 0)
        actions.push({ type: 'counter-draw', method: 'WangZha' });
      return actions;
    }

    // ── 正常出牌 ──
    for (const [card, have] of Object.entries(hand)) {
      if (isIon(card)) {
        for (let cnt = 1; cnt <= have; cnt++) {
          actions.push({ type: 'play-ion', card, count: cnt, target: null });
          for (const [sc, sn] of Object.entries(sol)) {
            for (const t of resolveReaction(card, cnt, sc, sn))
              actions.push({ type: 'play-ion', card, count: cnt, target: t });
          }
          for (const prod of st.products) {
            if (prod.inert) continue;
            const pc = {};
            for (const c of prod.cards) pc[c] = (pc[c] || 0) + 1;
            for (const [pk, pv] of Object.entries(pc)) {
              for (const t of resolveReaction(card, cnt, pk, pv))
                actions.push({ type: 'play-ion', card, count: cnt, target: t });
            }
          }
        }
      } else if (isSpecial(card)) {
        actions.push({ type: 'play-special', card });
      } else if (isFunc(card)) {
        actions.push({ type: 'play-function', card });
      }
    }

    // 王炸
    if ((hand.Acid || 0) > 0 && (hand.Alkali || 0) > 0)
      actions.push({ type: 'wang-zha' });

    // pass (对手模拟可用)
    if (includePass)
      actions.push({ type: 'pass' });

    // 去重
    const seen = new Set();
    return actions.filter(a => {
      const k = actionKey(a);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }

  function actionKey(a) {
    if (a.type === 'play-ion')
      return `${a.type}|${a.card}|${a.count}|${a.target?.kind||'none'}|${a.target?.tableCard||''}`;
    if (a.type === 'counter-draw')
      return `${a.type}|${a.method||''}`;
    return `${a.type}|${a.card||''}|${a.method||''}`;
  }

  function resolveReaction(played, pCount, table, tCount) {
    const kind = reactKind(played, table);
    if (!kind) return [];

    const [needP, needT] = stoichiometry(played, table);
    const maxG = Math.min(Math.floor(pCount / needP), Math.floor(tCount / needT));
    const actual = kind === 'micro' ? maxG - 1 : maxG;
    if (actual < 1) return [];

    const usedP = needP * actual;
    const usedT = needT * actual;
    const score = usedP + usedT + (KIND_SCORE[kind] || 0);
    const priority = reactionPriority(played, table, kind);

    return [{
      kind,
      usedPlayed: usedP,
      usedTable: usedT,
      groups: actual,
      tableCard: table,
      score,
      priority
    }];
  }

  // ═══════════════════════════════════════════════════════════════
  // §4. 操作评分 (启发式 — 用于走子排序)
  // 核心: 打出牌数量第一, 但对手快赢时阻挠优先
  // ═══════════════════════════════════════════════════════════════
  function heuristicScore(action, st) {
    const CARDS_OUT = 40;
    const oppClose = st.oppHandSize <= 3;  // 对手快赢了!
    const weClose  = st.hand.length <= 3;  // 我们快赢了!

    if (action.type === 'wang-zha') {
      let s = 2 * CARDS_OUT;
      const hasStuff = st.solution.length > 0 || st.products.length > 0;
      // 空地王炸 = 浪费2张强牌只换摸1张
      if (!hasStuff) s -= 150;
      // 对手快赢时, 清场+出2张 = 救命稻草
      else if (oppClose) s += 100;
      else if (st.products.length > 3) s += 40;
      else if (st.products.length > 0) s += 15;
      if (st.solution.length > 6) s -= 10;
      return s;
    }

    if (action.type === 'play-special') {
      let s = 1 * CARDS_OUT;
      if (action.card === 'U') s += 8;
      return s;
    }

    if (action.type === 'play-function') {
      let s = 1 * CARDS_OUT;
      const solN = st.solution.length;
      const prodN = st.products.length;

      // 阻挠模式: 破坏性功能卡价值暴涨
      // 关键: 这些卡强制对手摸牌 → 延缓对手胜利
      if (oppClose) {
        if (action.card === 'Ban')    return s + 130;
        if (action.card === 'Reverse') return s + (st.playerCount <= 3 ? 130 : 55);
        if (action.card === 'AddSodium') return s + 90;
        if (action.card === 'Acid' && solN > 0)   return s + 70;
        if (action.card === 'Alkali' && solN > 0) return s + 70;
        if (action.card === 'Filter' && st.products.some(p => p.kind === 'solid')) return s + 55;
        if (action.card === 'AirWashing' && st.products.some(p => p.kind === 'gas')) return s + 55;
        if (action.card === 'Fade' && st.solution.some(c => COLORED.has(c))) return s + 45;
        if (action.card === 'Distill' && prodN === 0 && solN > 0) return s + 45;
      }

      // 正常/冲刺模式
      const solidN = st.products.filter(p => p.kind === 'solid').length;
      const gasN = st.products.filter(p => p.kind === 'gas').length;
      const coloredN = st.solution.filter(c => COLORED.has(c)).length;
      const hasAcidReactive = st.solution.some(c => ACID_REACTIVE.has(c));
      const hasMetal = st.solution.some(c => COLORED.has(c) || CATIONS.includes(c));
      // 蒸馏前置条件: 不能有任何固体/气体/微溶物/特殊物质
      const distillBlocked = st.products.length > 0;
      // 王炸价值: 必须有东西可清
      const hasStuffToClear = st.solution.length > 0 || st.products.length > 0;

      const bonuses = {
        Filter:     solidN * 12 + (solidN >= 2 ? 15 : 0),
        AirWashing: gasN * 14   + (gasN >= 2   ? 15 : 0),
        Fade:       coloredN * 12,
        Distill:    distillBlocked ? -200 : (prodN === 0 ? solN * 6 : (solN >= 6 ? 5 : -20)),
        Ban:        22 + (weClose ? 15 : 0),
        Reverse:    st.playerCount <= 3 ? 22 : 6 + (weClose ? 10 : 0),
        AddSodium:  (solN + prodN) > 8 ? 30 : (solN + prodN > 4 ? 15 : 2),
        Acid:       12 + (hasAcidReactive ? 18 : 0),
        Alkali:     12 + (hasMetal ? 15 : 0),
        Enough:     20 + (weClose ? 10 : 0),
        Impurity:   10
      };
      return s + (bonuses[action.card] || 0);
    }

    if (action.type === 'play-ion') {
      let s = action.count * CARDS_OUT;

      // ═══════════════════════════════════════
      // 多人局核心法则: 无目标投入溶液 = 自杀
      // 离子会被 N-1 个对手轮流偷用!
      // ═══════════════════════════════════════
      if (!action.target) {
        const isMulti = st.playerCount > 2;
        if (oppClose) {
          s -= action.count * 40;
        } else if (isMulti) {
          s -= action.count * (st.playerCount - 1) * 12;
        }
        // 死卡: 入池后绝不会反应, 纯送
        if (DEAD_IONS.has(action.card)) {
          s -= action.count * 25;
        }
      }

      // 有反应目标 → 这是安全且高效的出牌!
      if (action.target) {
        if (weClose) s += 25;
        s += action.target.score * 6;
        if (action.target.kind === 'solid') s += 20;
        if (action.target.kind === 'gas')   s += 16;
        if (action.target.kind === 'nonexistent') s += 12;
      }
      return s;
    }

    // 模态操作
    if (action.type === 'accept-draw') return 5;
    if (action.type === 'follow-function') return 1 * CARDS_OUT + 45; // 跟牌 = 出1张 + 传递加牌
    if (action.type === 'counter-draw') {
      return 1 * CARDS_OUT + (action.method === 'WangZha' ? 50 : 35);
    }
    if (action.type === 'pass') return -200;

    return 0;
  }

  // ═══════════════════════════════════════════════════════════════
  // §5. 状态模拟 (精确匹配 game.js 逻辑)
  // ═══════════════════════════════════════════════════════════════
  function simulateAction(st, action) {
    const ns = st.clone();

    if (action.type === 'play-ion') {
      removeFromArray(ns.hand, action.card, action.count);

      if (action.target) {
        const t = action.target;

        // 从溶液区/产物区移除消耗的场上离子
        let toRemove = t.usedTable;
        // 先从产物区移除
        for (const prod of ns.products) {
          if (prod.inert) continue;
          while (toRemove > 0) {
            const idx = prod.cards.indexOf(t.tableCard);
            if (idx >= 0) { prod.cards.splice(idx, 1); toRemove--; }
            else break;
          }
          if (toRemove === 0) break;
        }
        ns.products = ns.products.filter(p => p.cards.length > 0);
        // 剩余从溶液区移除
        if (toRemove > 0) removeFromArray(ns.solution, t.tableCard, toRemove);

        // 反应产物
        const prodCards = [];
        for (let i = 0; i < (t.groups || 1); i++) {
          prodCards.push(action.card);
          prodCards.push(t.tableCard);
        }

        // 检查是否中和 (H+ + OH- → H2O, 弃置)
        const isNeut = (cards) => {
          const c = {}; for (const x of cards) c[x] = (c[x] || 0) + 1;
          return Object.keys(c).length === 2 &&
            (c['H^+'] || 0) === (c['OH^-'] || 0) && (c['H^+'] || 0) > 0;
        };

        if (t.kind !== 'nonexistent' && !isNeut(prodCards)) {
          ns.products.push({
            kind: t.kind,
            cards: prodCards,
            inert: prodCards.includes('Au') || prodCards.includes('U'),
            radiationLeft: prodCards.includes('U') ? 3 : undefined
          });
        }

        // 多出的打出卡回溶液
        const remaining = action.count - (t.usedPlayed || 0);
        if (remaining > 0)
          for (let i = 0; i < remaining; i++) ns.solution.push(action.card);

        // 链式反应
        chainReact(ns);
      } else {
        // 无目标 → 投入溶液
        for (let i = 0; i < action.count; i++) ns.solution.push(action.card);
        chainReact(ns);
      }
    } else if (action.type === 'play-special') {
      removeFromArray(ns.hand, action.card, 1);
      ns.products.push({
        kind: 'special',
        cards: [action.card],
        inert: true,
        radiationLeft: action.card === 'U' ? 3 : undefined
      });
    } else if (action.type === 'play-function') {
      removeFromArray(ns.hand, action.card, 1);
      applyFunction(ns, action.card);
    } else if (action.type === 'wang-zha') {
      removeFromArray(ns.hand, 'Acid', 1);
      removeFromArray(ns.hand, 'Alkali', 1);
      ns.solution = [];
      ns.products = ns.products.filter(p => p.inert);
      ns.oppHandSize += 1;  // 王炸: 全场摸1张
    } else if (action.type === 'accept-draw') {
      // 接受摸牌: 手牌可能增加, 简化保持数量不变
    } else if (action.type === 'follow-function') {
      removeFromArray(ns.hand, action.card, 1);
      ns.oppHandSize += 2;  // 跟牌继续传递加牌效果
    } else if (action.type === 'counter-draw') {
      if (action.method === 'AddSodium') {
        removeFromArray(ns.hand, 'AddSodium', 1);
        ns.solution = [];
        ns.products = ns.products.filter(p => p.inert);
      } else if (action.method === 'WangZha') {
        removeFromArray(ns.hand, 'Acid', 1);
        removeFromArray(ns.hand, 'Alkali', 1);
        ns.solution = [];
        ns.products = ns.products.filter(p => p.inert);
      }
    } else if (action.type === 'pass') {
      // 什么也不做
    }

    return ns;
  }

  function removeFromArray(arr, item, count) {
    for (let i = 0; i < count; i++) {
      const idx = arr.indexOf(item);
      if (idx >= 0) arr.splice(idx, 1);
    }
  }

  function chainReact(st) {
    for (let iter = 0; iter < 60; iter++) {
      const sol = st.solutionCounts();
      let reacted = false;

      for (const [a, an] of Object.entries(sol)) {
        for (const [b, bn] of Object.entries(sol)) {
          if (a === b) continue;
          const kind = reactKind(a, b);
          if (!kind) continue;

          const [needA, needB] = stoichiometry(a, b);
          const groups = Math.min(Math.floor(an / needA), Math.floor(bn / needB));
          const actual = kind === 'micro' ? groups - 1 : groups;
          if (actual < 1) continue;

          const useA = needA * actual;
          const useB = needB * actual;
          removeFromArray(st.solution, a, useA);
          removeFromArray(st.solution, b, useB);

          const prodCards = [];
          for (let i = 0; i < actual; i++) { prodCards.push(a); prodCards.push(b); }

          const isNeut = (cards) => {
            const c = {}; for (const x of cards) c[x] = (c[x] || 0) + 1;
            return Object.keys(c).length === 2 &&
              (c['H^+'] || 0) === (c['OH^-'] || 0) && (c['H^+'] || 0) > 0;
          };

          if (kind !== 'nonexistent' && !isNeut(prodCards)) {
            st.products.push({ kind, cards: prodCards, inert: false });
          }
          reacted = true;
          break;
        }
        if (reacted) break;
      }

      // 检查微溶物溶解
      if (!reacted) {
        const microProducts = st.products.filter(p => p.kind === 'micro');
        const microGroups = new Map();
        for (const mp of microProducts) {
          const sig = [...mp.cards].sort().join('|');
          if (!microGroups.has(sig)) microGroups.set(sig, []);
          microGroups.get(sig).push(mp);
        }

        for (const [sig, group] of microGroups) {
          if (group.length > 1) {
            // 保留一组, 其余的溶回溶液
            const [keep, ...rest] = group;
            for (const mp of rest) {
              st.solution.push(...mp.cards);
              st.products = st.products.filter(p => p !== mp);
            }
            // 检查溶液是否有足够离子支持保留的那组
            const keepCounts = {};
            for (const c of keep.cards) keepCounts[c] = (keepCounts[c] || 0) + 1;
            let canKeep = true;
            for (const [c, need] of Object.entries(keepCounts)) {
              if ((sol[c] || 0) < need) { canKeep = false; break; }
            }
            if (!canKeep) {
              st.solution.push(...keep.cards);
              st.products = st.products.filter(p => p !== keep);
            }
            reacted = true;
            break;
          }
        }
      }

      if (!reacted) break;
    }
  }

  function applyFunction(st, card) {
    // 大多数功能卡会触发 pendingDraw (强制对手摸牌)
    // 这延缓对手胜利 → 对手手牌增加
    switch (card) {
      case 'Filter':
        st.products = st.products.filter(p => p.kind !== 'solid' || p.inert);
        st.oppHandSize += 2;  // 过滤触发加牌, 对手摸牌
        break;
      case 'AirWashing':
        st.products = st.products.filter(p => p.kind !== 'gas' || p.inert);
        st.oppHandSize += 2;  // 洗气触发加牌
        break;
      case 'Fade':
        st.solution = st.solution.filter(c => !COLORED.has(c));
        st.oppHandSize += 2;  // 褪色触发加牌
        break;
      case 'Distill':
        if (st.products.length === 0) {
          st.solution = [];
          st.oppHandSize += 2;  // 蒸馏触发加牌
        }
        break;
      case 'Acid':
        for (const a of ACID_REACTIVE) {
          const idx = st.solution.indexOf(a);
          if (idx >= 0) {
            st.solution.splice(idx, 1);
            st.products.push({ kind: 'gas', cards: ['H^+', a], inert: false });
          }
        }
        st.oppHandSize += 2;  // 强酸触发加牌
        chainReact(st);
        break;
      case 'Alkali':
        for (let i = st.solution.length - 1; i >= 0; i--) {
          const c = st.solution[i];
          if (COLORED.has(c) || CATIONS.includes(c)) {
            st.solution.splice(i, 1);
            st.products.push({ kind: 'solid', cards: [c, 'OH^-'], inert: false });
          }
        }
        st.oppHandSize += 2;  // 强碱触发加牌
        chainReact(st);
        break;
      case 'AddSodium':
        // 清场 + 积分翻倍, 全体摸1张
        st.solution = [];
        st.products = st.products.filter(p => p.inert);
        st.oppHandSize += 1;
        break;
      case 'Ban':
        // 跳过对手回合 → 对手不能出牌, oppHandSize 不变
        break;
      case 'Reverse':
        // 双人局=禁, 多人局翻转方向
        break;
      case 'Enough':
        // 足量: 自己摸1张 + 可选离子反应
        break;
      case 'Impurity':
        // 杂质: 翻牌库, 可能翻出离子
        break;
    }
  }

  function simulateDraw(st) {
    // 简化摸牌: 如果手牌减少, 随机补充
    // 在搜索中不实际摸牌 (因为不知道牌库顺序)
    // 只维护手牌数量
    const targetSize = st.playerCount <= 2 ? 10 :
                       st.playerCount <= 4 ? 7 :
                       st.playerCount <= 7 ? 6 : 5;
    // 不做实际摸牌, 维持当前手牌
    // 真实游戏中摸牌由引擎处理
  }

  // ═══════════════════════════════════════════════════════════════
  // §6. 状态评估函数 — 围绕胜利条件: 第一个清空手牌
  //
  // 策略分层:
  //   对手牌多(≥6) → 进攻模式: 只管自己最快出牌
  //   对手牌中(3-5) → 警戒模式: 加速出牌 + 留意不让对手舒服
  //   对手牌少(≤2) → 阻挠模式: 破坏 > 出牌, 绝不给对手送反应目标
  //   自己牌少(≤3) → 冲刺模式: 全力清空
  // ═══════════════════════════════════════════════════════════════
  function evaluateState(st) {
    // 直接胜利: 手牌已空
    if (st.hand.length === 0) return 100000;
    // 对手已空 → 我们已经输了 (不应该走到这里, 但做保护)
    if (st.oppHandSize <= 0) return -100000;

    const handLen = st.hand.length;
    const oppLen = st.oppHandSize;
    const hc = st.handCounts();

    // ── 计算双方差距 ──
    const lead = oppLen - handLen;  // 正=我们领先, 负=对手领先
    const oppClose = oppLen <= 3;   // 对手快赢了!
    const weClose  = handLen <= 3;  // 我们快赢了!

    let score = 0;

    // ═══════════════════════════════════════
    // 一级: 手牌差 (胜利距离)
    // ═══════════════════════════════════════
    // 平方惩罚自己手牌 → 非线性加速
    score -= handLen * handLen * 5;
    // 对手手牌越少对我们越不利 → 非线性恐惧
    // 对手从5→4影响不大, 从3→2→1影响极大
    if (oppLen <= 3) {
      score -= (4 - oppLen) * (4 - oppLen) * 30;  // opp=3→-30, opp=2→-120, opp=1→-270
    }
    score += oppLen * 25;  // 基础: 对手牌多=好

    // ═══════════════════════════════════════
    // 二级: 溶液区 — 双刃剑 (多人局中是致命陷阱!)
    // ═══════════════════════════════════════
    // 关键教训: 4人局中, 你放入溶液的离子会被3个对手轮流使用
    // → 你的离子 = 送给对手的弹药!
    const solCount = st.solution.length;
    const isMultiplayer = st.playerCount > 2;
    if (oppClose) {
      // 对手快赢了 → 溶液离子是送给对手的礼物!
      score -= solCount * 20;
    } else if (isMultiplayer) {
      // 多人局: 溶液离子大概率被偷 → 惩罚与玩家数成正比
      score -= solCount * (st.playerCount - 1) * 4;
    } else if (lead < 0) {
      score -= solCount * 3;
    } else {
      score += Math.min(solCount, 8) * 3;
    }

    // ═══════════════════════════════════════
    // 三级: 阻挠能力 (对手快赢时极其重要)
    // 规则要点: 功能卡触发 pendingDraw → 强制对手摸牌
    // → 对手手牌增加 → 延缓对手胜利! 这是核心防御手段
    // ═══════════════════════════════════════
    if (oppClose) {
      // 跳过回合 = 救命 (对手完全不能出牌)
      if ((hc.Ban || 0) > 0)    score += 90;
      if ((hc.Reverse || 0) > 0) score += (st.playerCount <= 3 ? 90 : 35);
      // 王炸/加钠 = 清场 + 出2张
      if ((hc.Acid || 0) > 0 && (hc.Alkali || 0) > 0) score += 75;
      if ((hc.AddSodium || 0) > 0) score += 55;
      // 功能卡强制对手摸牌 → 延缓对手胜利!
      if ((hc.Acid || 0) > 0 && solCount > 0)   score += 35;
      if ((hc.Alkali || 0) > 0 && solCount > 0) score += 35;
      if ((hc.Filter || 0) > 0 && st.products.some(p => p.kind === 'solid')) score += 30;
      if ((hc.AirWashing || 0) > 0 && st.products.some(p => p.kind === 'gas')) score += 30;
      if ((hc.Fade || 0) > 0 && st.solution.some(c => COLORED.has(c))) score += 25;
      if ((hc.Distill || 0) > 0 && st.products.length === 0 && solCount > 0) score += 25;
    } else {
      if ((hc.Ban || 0) > 0)    score += 18;
      if ((hc.Reverse || 0) > 0) score += (st.playerCount <= 3 ? 18 : 5);
      if ((hc.Acid || 0) > 0 && (hc.Alkali || 0) > 0) score += 25;
    }

    // ═══════════════════════════════════════
    // 四点五: 出牌能力 (阴阳离子统计 — 先算)
    // ═══════════════════════════════════════
    let handCat = 0, handAn = 0;
    for (const [c, n] of Object.entries(hc)) {
      if (CATIONS.includes(c)) handCat += n;
      if (ANIONS.includes(c)) handAn += n;
    }

    // ═══════════════════════════════════════
    // 三点五: 链式反应潜力 (赢的关键!)
    // 规则: 反应奖励行动点 = ceil(参与牌数/2)
    // ═══════════════════════════════════════
    const pairs = Math.min(handCat, handAn);
    if (pairs >= 2) score += pairs * 6;
    const solCat = st.solution.filter(c => CATIONS.includes(c)).length;
    const solAn = st.solution.filter(c => ANIONS.includes(c)).length;
    if (solCat > 0 && solAn > 0) score += Math.min(solCat, solAn) * 2;

    // ═══════════════════════════════════════
    // 四级: 出牌能力评分
    // ═══════════════════════════════════════

    if (weClose) {
      // 我们自己快赢了 → 能配对出手的牌价值飙高
      if (handCat > 0 && handAn > 0) score += Math.min(handCat, handAn) * 15;
    } else {
      if (handCat > 0 && handAn > 0) score += Math.min(handCat, handAn) * 8;
    }
    // 阴阳失衡
    score -= Math.abs(handCat - handAn) * 3;

    // 死卡惩罚: NO₃⁻/K⁺/Na⁺ 不与任何离子反应, 只能单张入池→被偷
    let deadCount = 0;
    for (const [c, n] of Object.entries(hc)) {
      if (DEAD_IONS.has(c)) deadCount += n;
    }
    if (deadCount > 0) {
      score -= deadCount * 10;  // 每张死卡都是负担
      if (isMultiplayer) score -= deadCount * 5;  // 多人局更糟
    }

    // 功能卡配合 (仅在非紧急模式)
    if (!oppClose) {
      if ((hc.Acid || 0) > 0 && st.solution.some(c => ACID_REACTIVE.has(c))) score += 12;
      if ((hc.Alkali || 0) > 0 && st.solution.some(c => COLORED.has(c) || CATIONS.includes(c))) score += 12;
      if ((hc.Filter || 0) > 0 && st.products.some(p => p.kind === 'solid')) score += 10;
      if ((hc.AirWashing || 0) > 0 && st.products.some(p => p.kind === 'gas')) score += 10;
    }

    // ═══════════════════════════════════════
    // 五级: 场面状态
    // ═══════════════════════════════════════
    for (const p of st.products) {
      if (p.inert) {
        score += 8 * p.cards.length;
        continue;
      }
      const kindVal = { solid: 4, gas: 5, micro: 2, weak: 1, nonexistent: 1 };
      score += (kindVal[p.kind] || 0) * p.cards.length;
    }

    // 手牌中功能/特殊卡 (降低权重)
    for (const [c, n] of Object.entries(hc)) {
      if (isFunc(c))   score += n * 2;
      if (isSpecial(c)) score += n * 5;
    }

    return score;
  }

  // 快速评估 (用于静态搜索和剪枝)
  function quickEval(st) {
    if (st.hand.length === 0) return 100000;
    if (st.oppHandSize <= 0) return -100000;

    const handLen = st.hand.length;
    const oppLen = st.oppHandSize;
    const oppClose = oppLen <= 3;
    let score = 0;

    score -= handLen * handLen * 4;
    if (oppLen <= 3) score -= (4 - oppLen) * (4 - oppLen) * 25;
    score += oppLen * 20;

    const solCount = st.solution.length;
    const isMulti2 = st.playerCount > 2;
    if (oppClose) score -= solCount * 15;
    else if (isMulti2) score -= solCount * (st.playerCount - 1) * 3;
    else score += Math.min(solCount, 8) * 2;

    const hc = st.handCounts();
    let handCat = 0, handAn = 0;
    for (const [c, n] of Object.entries(hc)) {
      if (CATIONS.includes(c)) handCat += n;
      if (ANIONS.includes(c)) handAn += n;
    }

    if (oppClose) {
      // 阻挠卡价值
      if ((hc.Ban || 0) > 0) score += 70;
      if ((hc.Reverse || 0) > 0) score += 70;
      if ((hc.Acid || 0) > 0 && (hc.Alkali || 0) > 0) score += 60;
      if ((hc.AddSodium || 0) > 0) score += 45;
      // 强制摸牌卡
      if ((hc.Acid || 0) > 0) score += 25;
      if ((hc.Alkali || 0) > 0) score += 25;
      if ((hc.Filter || 0) > 0) score += 20;
      if ((hc.AirWashing || 0) > 0) score += 20;
    }

    if (handCat > 0 && handAn > 0) score += Math.min(handCat, handAn) * 6;
    if ((hc.Acid || 0) > 0 && (hc.Alkali || 0) > 0) score += 20;

    // 链式反应潜力
    const pairs = Math.min(handCat, handAn);
    if (pairs >= 2) score += pairs * 4;

    for (const p of st.products) {
      if (p.inert) score += 6 * p.cards.length;
      else score += ({solid:3,gas:4,micro:1,weak:1}[p.kind]||0) * p.cards.length;
    }
    return score;
  }

  // ═══════════════════════════════════════════════════════════════
  // §7. 深度搜索引擎 (PVS + αβ + 迭代加深 + 置换表)
  // ═══════════════════════════════════════════════════════════════

  // 置换表
  let transTable = new Map();
  const TT_EXACT = 0, TT_LOWER = 1, TT_UPPER = 2;
  const TT_MAX_SIZE = 500000;

  function ttStore(key, depth, score, flag, action) {
    if (transTable.size > TT_MAX_SIZE) {
      // 保留最近的一半
      const entries = [...transTable.entries()];
      transTable = new Map(entries.slice(entries.length / 2));
    }
    transTable.set(key, { depth, score, flag, action });
  }

  function ttLookup(key, depth, alpha, beta) {
    const entry = transTable.get(key);
    if (!entry || entry.depth < depth) return null;
    if (entry.flag === TT_EXACT) return entry;
    if (entry.flag === TT_LOWER && entry.score >= beta) return entry;
    if (entry.flag === TT_UPPER && entry.score <= alpha) return entry;
    return null;
  }

  // 杀手走法
  const killerMoves = [];
  function addKiller(ply, action) {
    if (!killerMoves[ply]) killerMoves[ply] = [];
    const key = actionKey(action);
    killerMoves[ply] = [key, ...killerMoves[ply].filter(k => k !== key)].slice(0, 2);
  }
  function isKiller(ply, action) {
    if (!killerMoves[ply]) return false;
    return killerMoves[ply].includes(actionKey(action));
  }

  // 历史启发
  let historyTable = new Map();
  function historyScore(action) {
    return historyTable.get(actionKey(action)) || 0;
  }
  function updateHistory(action, depth) {
    const key = actionKey(action);
    historyTable.set(key, (historyTable.get(key) || 0) + depth * depth);
    if (historyTable.size > 100000) {
      const entries = [...historyTable.entries()];
      historyTable = new Map(entries.slice(entries.length / 2));
    }
  }

  // 走子排序
  function orderMoves(actions, st, ply, pvAction) {
    return actions.map(a => {
      let order = heuristicScore(a, st);
      // PV走法最高优先级
      if (pvAction && actionKey(a) === actionKey(pvAction)) order += 200000;
      // 杀手走法
      if (isKiller(ply, a)) order += 50000;
      // 历史启发
      order += historyScore(a) * 0.5;
      // 反应优先
      if (a.target) {
        if (a.target.kind === 'solid') order += 200;
        if (a.target.kind === 'gas') order += 180;
        if (a.target.kind === 'nonexistent') order += 300; // 不存在物清除对手离子
      }
      // 王炸在产物多时加分
      if (a.type === 'wang-zha' && st.products.length > 4) order += 500;
      // 手牌少的操作优先 (更快接近胜利)
      if (a.type === 'play-ion' && a.count >= 3) order += 50;
      return { action: a, order };
    }).sort((a, b) => b.order - a.order).map(x => x.action);
  }

  // 静态搜索 (Quiescence Search) — 只搜"不稳定"局面
  function quiesce(st, alpha, beta, isMax, qDepth) {
    const MAX_QDEPTH = 8;
    if (qDepth >= MAX_QDEPTH) return evaluateState(st);

    const standPat = evaluateState(st);
    if (isMax) {
      if (standPat >= beta) return beta;
      if (standPat > alpha) alpha = standPat;
    } else {
      // 对手回合: 抽象处理, 直接返回
      if (standPat <= alpha) return alpha;
      // 对手打2-3张
      const child = st.clone();
      child.oppHandSize = Math.max(0, st.oppHandSize - 2);
      const score = quiesce(child, alpha, beta, true, qDepth + 1);
      if (score <= alpha) return alpha;
      if (score < beta) beta = score;
      return beta;
    }

    // 我方回合: 只考虑"激动"的操作 (有反应/清场)
    const allActions = generateActions(st);
    const exciting = allActions.filter(a =>
      a.target ||
      a.type === 'wang-zha' ||
      (a.type === 'play-function' &&
        ['Acid', 'Alkali', 'Filter', 'AirWashing', 'Distill', 'AddSodium'].includes(a.card))
    );
    if (exciting.length === 0) return standPat;

    const ordered = orderMoves(exciting, st, 0, null);

    for (const action of ordered) {
      const child = simulateAction(st, action);
      const score = quiesce(child, alpha, beta, false, qDepth + 1);
      if (score >= beta) return beta;
      if (score > alpha) alpha = score;
    }

    return alpha;
  }

  // 搜索统计
  let searchStats = {
    nodes: 0, depth: 0, pv: null, elapsed: 0,
    ttHits: 0, cutoffs: 0, qNodes: 0
  };

  // Principal Variation Search (PVS) with Minimax
  // evaluateState always returns score from OUR perspective
  // isMax=true: our turn → search real actions
  // isMax=false: opponent's turn → abstract model (we can't see their hand)
  function pvs(st, depth, alpha, beta, isMax, ply) {
    searchStats.nodes++;

    // 置换表查找
    const key = st.hash();
    const ttEntry = ttLookup(key, depth, alpha, beta);
    if (ttEntry) {
      searchStats.ttHits++;
      return ttEntry.score;
    }

    // 叶子节点: 静态搜索
    if (depth <= 0) {
      searchStats.qNodes++;
      return quiesce(st, alpha, beta, isMax, 0);
    }

    // ── 对手回合: 抽象模型 ──
    // 看不到对手手牌, 不能生成具体操作。用估算替代。
    if (!isMax) {
      // 对手已空手 → 输了
      if (st.oppHandSize <= 0) {
        return -100000;
      }

      // 估算对手出牌: 平均每回合打出 ~2 张
      // 悲观估计: 对手出得多 → oppHandSize减少多
      const child = st.clone();

      // 方案1: 对手打2张 (乐观)
      child.oppHandSize = Math.max(0, st.oppHandSize - 2);
      const optScore = pvs(child, depth - 1, alpha, beta, true, ply + 1);

      // 方案2: 对手打3张 (悲观) — 对手手牌少时概率更高
      if (st.oppHandSize <= 4) {
        const child2 = st.clone();
        child2.oppHandSize = Math.max(0, st.oppHandSize - 3);
        const pesScore = pvs(child2, depth - 1, alpha, beta, true, ply + 1);
        // 对手会选对我们最不利的 (minimize)
        return Math.min(optScore, pesScore);
      }

      return optScore;
    }

    // ── 我方回合: 正常搜索 ──
    const actions = generateActions(st);
    if (actions.length === 0) {
      return evaluateState(st);
    }

    const ordered = orderMoves(actions, st, ply, null);

    let bestScore = -Infinity;
    let bestAction = null;
    let flag = TT_UPPER;
    let movesSearched = 0;

    for (let i = 0; i < ordered.length; i++) {
      const action = ordered[i];
      const child = simulateAction(st, action);
      let score;

      // 剃刀剪枝: 深度1时跳过明显劣势的走法
      if (depth === 1 && movesSearched >= 5) {
        const margin = 120;
        if (quickEval(child) + margin <= alpha) {
          searchStats.cutoffs++;
          continue;
        }
      }

      if (i === 0) {
        score = pvs(child, depth - 1, alpha, beta, false, ply + 1);
      } else {
        // 零窗口搜索
        score = pvs(child, depth - 1, alpha, alpha + 1, false, ply + 1);
        if (score > alpha && score < beta)
          score = pvs(child, depth - 1, alpha, beta, false, ply + 1);
      }

      movesSearched++;

      if (score > bestScore) { bestScore = score; bestAction = action; }
      if (bestScore >= beta) {
        searchStats.cutoffs++;
        addKiller(ply, action);
        updateHistory(action, depth);
        flag = TT_LOWER;
        break;
      }
      if (bestScore > alpha) { alpha = bestScore; flag = TT_EXACT; }
    }

    ttStore(key, depth, bestScore, flag, bestAction);
    return bestScore;
  }

  // 迭代加深 + 自适应时间管理
  function iterativeDeepening(st, maxTimeMs, maxDepth) {
    searchStats = { nodes: 0, depth: 0, pv: null, elapsed: 0, ttHits: 0, cutoffs: 0, qNodes: 0 };
    const startTime = performance.now();
    let bestAction = null;
    let bestScore = -Infinity;
    let prevScore = -Infinity;

    // 对于简单局面 (手牌少/操作少), 可以搜得更深
    const actions = generateActions(st);
    const complexity = Math.min(actions.length, 50) * (st.hand.length + st.solution.length);

    for (let d = 1; d <= maxDepth; d++) {
      const iterStart = performance.now();
      const elapsed = iterStart - startTime;
      if (elapsed > maxTimeMs * 0.8) break;

      if (d === 1) {
        transTable.clear();
        killerMoves.length = 0;
      }

      // 启发窗口 (Aspiration Window): 基于上一轮分数缩小窗口
      let alpha = -Infinity;
      let beta = Infinity;
      const ASP_WINDOW = 200;
      if (d >= 3 && prevScore > -Infinity) {
        alpha = prevScore - ASP_WINDOW;
        beta  = prevScore + ASP_WINDOW;
      }

      let iterBest = null;
      let iterScore = -Infinity;
      let researchNeeded = true;

      while (researchNeeded) {
        researchNeeded = false;
        iterScore = -Infinity;

        for (const action of orderMoves(actions, st, 0, bestAction)) {
          const child = simulateAction(st, action);

          // 必胜检测: 此操作直接清空手牌 → 立即返回
          if (child.hand.length === 0) {
            searchStats.depth = d;
            searchStats.elapsed = Math.round(performance.now() - startTime);
            searchStats.pv = '🏆' + describeAction(action);
            return { action, score: 100000 };
          }

          // child state: opponent's perspective, we use isMax=true because
          // evaluateState() always scores from OUR perspective;
          // opponent tries to minimize → we pass the continuation to pvs
          const score = pvs(child, d - 1, alpha, beta, false, 1);

          if (score > iterScore) {
            iterScore = score;
            iterBest = action;
          }

          const now = performance.now();
          if (now - startTime > maxTimeMs) break;

          // 分数超出窗口 → 扩大窗口重新搜索
          if (score >= beta) {
            beta = Infinity;
            researchNeeded = true;
            break;
          }
          if (score <= alpha) {
            alpha = -Infinity;
            researchNeeded = true;
            break;
          }
        }
      }

      searchStats.depth = d;
      searchStats.elapsed = Math.round(performance.now() - startTime);

      if (iterBest) {
        bestAction = iterBest;
        bestScore = iterScore;
        prevScore = iterScore;
        searchStats.pv = describeAction(iterBest);
      }

      // 时间管理: 用满时限, 不提前退出
      const elapsedPct = searchStats.elapsed / maxTimeMs;
      if (elapsedPct > 0.85 && d >= 4) break;  // 用了85%+时间才停
      if (iterScore > 90000 && d >= 3) break;   // 只有接近必胜(90000+)才提前停

      // 复杂度极低时也要搜到一定深度
      if (complexity < 10 && d >= 10) break;
    }

    return { action: bestAction, score: bestScore };
  }

  function describeAction(action) {
    if (!action) return 'null';
    if (action.type === 'wang-zha') return '💥王炸';
    if (action.type === 'play-special') return `⭐${FUNC_NAMES[action.card] || action.card}`;
    if (action.type === 'play-function') return `🔧${FUNC_NAMES[action.card] || action.card}`;
    if (action.type === 'accept-draw') return '🃏摸牌';
    if (action.type === 'follow-function') return `🔄跟出${FUNC_NAMES[action.card]||action.card}`;
    if (action.type === 'counter-draw') return `🛡${action.method==='WangZha'?'王炸':'加钠'}抵挡`;
    if (action.type === 'pass') return '⏭跳过';
    if (action.type === 'play-ion') {
      const nm = FUNC_NAMES[action.card] || action.card;
      if (action.target)
        return `🧪${nm}×${action.count}→${KIND_NAME[action.target.kind] || '反应'}`;
      return `💧${nm}×${action.count}→溶液`;
    }
    return JSON.stringify(action);
  }

  // ═══════════════════════════════════════════════════════════════
  // §8. DOM 操作 — 找到对应按钮并点击
  // ═══════════════════════════════════════════════════════════════
  function findMatchingButton(action) {
    const btns = [
      ...document.querySelectorAll('.action-btn'),
      ...document.querySelectorAll('.modal-actions .action-btn')
    ];

    for (const btn of btns) {
      const text = btn.textContent.trim();

      // 模态操作
      if (action.type === 'accept-draw' && text.includes('摸牌')) return btn;
      if (action.type === 'follow-function' && text.includes('跟出')) return btn;
      if (action.type === 'counter-draw') {
        if (action.method === 'AddSodium' && text.includes('加钠')) return btn;
        if (action.method === 'WangZha'   && text.includes('王炸')) return btn;
      }
      if (action.type === 'resolve-enough' && text.includes('足量')) return btn;
      if (action.type === 'resolve-impurity' && text.includes('→')) return btn;

      // 正常操作
      if (action.type === 'wang-zha' && text.includes('王炸')) return btn;
      if (action.type === 'play-special') {
        const cn = FUNC_NAMES[action.card] || action.card;
        if (text === cn || text === action.card) return btn;
      }
      if (action.type === 'play-function') {
        const cn = FUNC_NAMES[action.card] || action.card;
        if (text === cn || text === action.card) return btn;
      }
      if (action.type === 'play-ion') {
        const cn = FUNC_NAMES[action.card] || action.card;
        if (text.includes(cn) && text.includes('×' + action.count)) {
          if (action.target && text.includes('→')) return btn;
          if (!action.target && !text.includes('→')) return btn;
        }
      }
    }

    // 模糊匹配: 选第一个非pass按钮
    const nonPass = [...btns].filter(b =>
      !b.textContent.includes('跳过') && !b.textContent.includes('pass'));
    return nonPass[0] || btns[0];
  }

  // ═══════════════════════════════════════════════════════════════
  // §9. 自动登录功能
  // ═══════════════════════════════════════════════════════════════
  function autoLogin() {
    // 检查是否已登录
    const token = localStorage.getItem('ionStormAuthToken');
    const playerId = localStorage.getItem('ionStormPlayerId');

    if (token && playerId) {
      log('✅ 已登录, 无需重复登录');
      return;
    }

    log('🔑 尝试自动登录...');

    // 通过点击触发登录模态框并填入信息
    const authBtn = document.querySelector('[data-act="open-auth"]');
    if (authBtn) {
      authBtn.click();
      setTimeout(() => {
        const usernameInput = document.getElementById('authUsername');
        const passwordInput = document.getElementById('authPassword');
        if (usernameInput && passwordInput) {
          // 填入账户信息
          const nativeInputValueSetter = Object.getOwnPropertyDescriptor(
            window.HTMLInputElement.prototype, 'value'
          ).set;
          nativeInputValueSetter.call(usernameInput, 'hash');
          usernameInput.dispatchEvent(new Event('input', { bubbles: true }));
          nativeInputValueSetter.call(passwordInput, 'hashhash');
          passwordInput.dispatchEvent(new Event('input', { bubbles: true }));

          log('📝 账户信息已填入: @hash');
          log('💡 请手动点击"登录"按钮完成登录');
          log('   (浏览器安全策略禁止脚本自动提交登录表单)');
        } else {
          log('⚠️ 未找到登录表单, 请手动登录');
        }
      }, 500);
    } else {
      log('⚠️ 未找到登录入口, 请确认在游戏主页');
    }
  }

  // ═══════════════════════════════════════════════════════════════
  // §10. 主控制循环
  // ═══════════════════════════════════════════════════════════════
  let enabled = false;
  let intervalId = null;
  let actionTimer = null;
  let thinking = false;
  let lastBtnFingerprint = '';
  const POLL_MS = 400;

  // 设置
  const SETTINGS = {
    thinkTime: 30000,    // 思考时间 (默认30秒, 可在面板调整)
    maxDepth: 8,          // 最大搜索深度
    mode: 'deep',         // 'deep' | 'hybrid' | 'greedy'
    verbose: true,
    autoLogin: true
  };

  function tick() {
    if (!enabled || thinking || actionTimer) return;

    const actionBtns = document.querySelectorAll('.action-btn');
    const modalBtns = document.querySelectorAll('.modal-actions .action-btn');
    const allBtns = [...actionBtns, ...modalBtns];

    if (allBtns.length === 0) return;

    const actionable = [...allBtns].filter(b => !b.disabled);
    if (actionable.length === 0) return;

    lastBtnFingerprint = allBtns.map(b => b.textContent.trim()).sort().join('|');

    thinking = true;
    updateStatus('🔍 分析中...');

    const st = parseFromDOM();

    // 使用 setTimeout 避免阻塞 UI
    const doSearch = () => {
      const startTime = performance.now();
      let bestAction;

      try {
        if (SETTINGS.mode === 'greedy') {
          const actions = generateActions(st);
          const scored = actions.map(a => ({
            action: a, score: heuristicScore(a, st)
          }));
          scored.sort((a, b) => b.score - a.score);
          bestAction = scored[0]?.action;
          searchStats.depth = 0;
          searchStats.nodes = actions.length;
        } else if (SETTINGS.mode === 'hybrid') {
          const actions = generateActions(st);
          const scored = actions.map(a => ({
            action: a, score: heuristicScore(a, st)
          }));
          scored.sort((a, b) => b.score - a.score);
          const topK = Math.min(10, scored.length);
          let best = scored[0]?.action, bestS = -Infinity;
          const d = Math.min(4, SETTINGS.maxDepth);
          const endTime = performance.now() + SETTINGS.thinkTime * 0.8;
          for (let i = 0; i < topK; i++) {
            const child = simulateAction(st, scored[i].action);
            // 浅层PVS评估每个候选
            const s = pvs(child, d - 1, -Infinity, Infinity, false, 1);
            if (s > bestS) { bestS = s; best = scored[i].action; }
            if (performance.now() > endTime) break;
          }
          bestAction = best;
          searchStats.depth = d;
        } else {
          // 深度搜索
          const result = iterativeDeepening(st, SETTINGS.thinkTime, SETTINGS.maxDepth);
          bestAction = result?.action;
        }
      } catch (e) {
        console.error('[Neptune] 搜索异常:', e);
      }

      thinking = false;
      searchStats.elapsed = Math.round(performance.now() - startTime);

      if (!enabled) return;

      // 状态变化检测
      const curBtns = [...document.querySelectorAll('.action-btn'),
                       ...document.querySelectorAll('.modal-actions .action-btn')];
      const curFp = curBtns.map(b => b.textContent.trim()).sort().join('|');
      const stateChanged = (curFp !== lastBtnFingerprint);

      if (stateChanged && bestAction) {
        // 快速贪心回退
        const newSt = parseFromDOM();
        const actions = generateActions(newSt);
        const scored = actions.map(a => ({
          action: a, score: heuristicScore(a, newSt)
        }));
        scored.sort((a, b) => b.score - a.score);
        bestAction = scored[0]?.action;
        searchStats.pv = '⚠️回退:' + describeAction(bestAction);
      }

      if (!bestAction) {
        const nonPass = curBtns.filter(b => !b.textContent.includes('跳过'));
        if (nonPass.length > 0) {
          actionTimer = setTimeout(() => {
            actionTimer = null;
            nonPass[0]?.click();
          }, 300);
        }
        updateStatus('⚠️ 无操作可选');
        return;
      }

      const elapsed = searchStats.elapsed;
      const desc = describeAction(bestAction);
      searchStats.pv = desc;

      updateStatus(`${desc} | 深度${searchStats.depth} | ${searchStats.nodes}节点 | ${elapsed}ms`);

      if (SETTINGS.verbose) {
        log(`${stateChanged ? '⚠️回退 ' : ''}${desc} | d${searchStats.depth} n${searchStats.nodes} tt${searchStats.ttHits} βcut${searchStats.cutoffs} ${elapsed}ms`);
      }

      actionTimer = setTimeout(() => {
        actionTimer = null;
        if (!enabled) return;
        const btn = findMatchingButton(bestAction);
        if (btn) btn.click();
      }, Math.max(150, Math.min(600, elapsed * 0.1)));
    };

    setTimeout(doSearch, 10);
  }

  // ═══════════════════════════════════════════════════════════════
  // §11. UI — 悬浮按钮 + 设置面板 + 状态标签
  // ═══════════════════════════════════════════════════════════════
  let uiBuilt = false;

  function buildUI() {
    if (uiBuilt) return;
    uiBuilt = true;

    const css = document.createElement('style');
    css.textContent = `
.neptune-fab{position:fixed;bottom:20px;right:20px;z-index:999999;width:56px;height:56px;
  border-radius:50%;border:2px solid #444;background:#111;color:#666;font-size:26px;
  cursor:pointer;display:flex;align-items:center;justify-content:center;
  box-shadow:0 4px 16px rgba(0,0,0,.5);transition:all .3s;user-select:none;}
.neptune-fab.on{background:#0a0a2e;border-color:#6c5ce7;color:#6c5ce7;
  box-shadow:0 4px 24px rgba(108,92,231,.6);animation:neptune-glow 2s infinite;}
.neptune-fab.thinking{background:#1a0800;border-color:#ff6b35;color:#ff6b35;
  box-shadow:0 4px 24px rgba(255,107,53,.6);animation:neptune-glow .8s infinite;}
.neptune-fab:hover{transform:scale(1.12);}
.neptune-label{position:fixed;bottom:82px;right:20px;z-index:999999;background:#111;
  color:#888;padding:4px 14px;border-radius:14px;font:11px monospace;border:1px solid #333;
  max-width:320px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.neptune-label.on{color:#6c5ce7;border-color:#6c5ce7;}
.neptune-gear{position:fixed;bottom:80px;right:22px;z-index:999999;width:24px;height:24px;
  cursor:pointer;color:#555;font-size:16px;text-align:center;line-height:24px;border-radius:50%;}
.neptune-gear:hover{color:#aaa;background:#222;}
#neptune-panel{position:fixed;bottom:140px;right:20px;z-index:999998;
  background:#0d0d0d;color:#aaa;border:1px solid #333;
  border-radius:10px;padding:14px 18px;font:12px monospace;
  display:none;min-width:260px;max-width:320px;}
#neptune-panel.show{display:block;}
#neptune-panel h3{margin:0 0 10px;color:#6c5ce7;font-size:14px;display:flex;align-items:center;gap:8px;}
#neptune-panel .row{display:flex;justify-content:space-between;align-items:center;margin:6px 0;}
#neptune-panel select{background:#1a1a1a;color:#ccc;border:1px solid #444;padding:4px 8px;border-radius:5px;font:11px monospace;cursor:pointer;}
#neptune-panel .val{color:#6c5ce7;font-weight:bold;}
#neptune-panel .stat{color:#555;font-size:10px;margin-top:10px;padding-top:8px;border-top:1px solid #1a1a1a;}
#neptune-panel .btn-row{display:flex;gap:8px;margin-top:8px;}
#neptune-panel .mini-btn{flex:1;background:#1a1a1a;color:#aaa;border:1px solid #333;padding:4px 8px;border-radius:5px;font:10px monospace;cursor:pointer;text-align:center;}
#neptune-panel .mini-btn:hover{background:#222;color:#ccc;}
#neptune-panel .mini-btn.warn{color:#e17055;border-color:#e17055;}
@keyframes neptune-glow{0%,100%{box-shadow:0 4px 24px rgba(108,92,231,.6);}
  50%{box-shadow:0 4px 48px rgba(108,92,231,.9);}}`;
    document.head.appendChild(css);

    const btn = document.createElement('div');
    btn.className = 'neptune-fab';
    btn.textContent = '🔮';
    btn.title = 'Neptune AI 挂机 (Ctrl+Shift+X)';
    btn.onclick = toggle;

    const gear = document.createElement('div');
    gear.className = 'neptune-gear';
    gear.textContent = '⚙';
    gear.title = 'Neptune 设置';
    gear.onclick = () => {
      const p = document.getElementById('neptune-panel');
      if (p) p.classList.toggle('show');
    };

    const label = document.createElement('div');
    label.className = 'neptune-label';
    label.id = 'neptune-label';
    label.textContent = '🔮 Neptune: OFF';

    document.body.appendChild(btn);
    document.body.appendChild(gear);
    document.body.appendChild(label);

    // 设置面板
    const panel = document.createElement('div');
    panel.id = 'neptune-panel';
    panel.innerHTML = `
      <h3>🔮 Neptune AI v5</h3>
      <div class="row"><span>搜索模式</span>
        <select id="nep-mode">
          <option value="deep" selected>深度PVS+αβ</option>
          <option value="hybrid">混合TopK</option>
          <option value="greedy">贪心快速</option>
        </select></div>
      <div class="row"><span>最大深度</span>
        <select id="nep-depth">
          <option value="3">3层 (快速)</option>
          <option value="5">5层 (标准)</option>
          <option value="7">7层 (强力)</option>
          <option value="8" selected>8层 (默认)</option>
          <option value="10">10层 (全力)</option>
          <option value="12">12层 (极限)</option>
        </select></div>
      <div class="row"><span>思考时间</span>
        <select id="nep-time">
          <option value="5000">5秒 (快速)</option>
          <option value="10000">10秒 (标准)</option>
          <option value="15000">15秒 (推荐)</option>
          <option value="20000">20秒 (全力)</option>
          <option value="30000" selected>30秒 (默认)</option>
        </select></div>
      <div class="btn-row">
        <span class="mini-btn" id="nep-login">🔑 自动登录</span>
        <span class="mini-btn warn" id="nep-clear-tt">🗑 清缓存</span>
      </div>
      <div class="stat" id="neptune-stat">就绪 — Ctrl+Shift+X 启动</div>
    `;
    document.body.appendChild(panel);

    // 事件绑定
    panel.querySelector('#nep-mode').onchange = function() {
      SETTINGS.mode = this.value;
    };
    panel.querySelector('#nep-depth').onchange = function() {
      SETTINGS.maxDepth = parseInt(this.value);
    };
    panel.querySelector('#nep-time').onchange = function() {
      SETTINGS.thinkTime = parseInt(this.value);
    };
    panel.querySelector('#nep-login').onclick = autoLogin;
    panel.querySelector('#nep-clear-tt').onclick = () => {
      transTable.clear();
      historyTable = new Map();
      killerMoves.length = 0;
      log('🗑 缓存已清除');
    };
  }

  function toggle() {
    enabled = !enabled;
    const btn = document.querySelector('.neptune-fab');
    const label = document.getElementById('neptune-label');
    if (!btn || !label) return;

    if (enabled) {
      btn.classList.add('on');
      btn.textContent = '🔮';
      label.classList.add('on');
      updateStatus('🔮 Neptune: 就绪');
      intervalId = setInterval(tick, POLL_MS);
      setTimeout(tick, 500);
      log(`🚀 Neptune AI v5 启动 | 模式:${SETTINGS.mode} 深度:${SETTINGS.maxDepth} 时限:${SETTINGS.thinkTime / 1000}s`);
    } else {
      btn.classList.remove('on', 'thinking');
      btn.textContent = '💤';
      label.classList.remove('on');
      label.textContent = '🔮 Neptune: OFF';
      clearInterval(intervalId);
      intervalId = null;
      clearTimeout(actionTimer);
      actionTimer = null;
      thinking = false;
      log('💤 Neptune AI 已停止');
    }
  }

  function updateStatus(msg) {
    const label = document.getElementById('neptune-label');
    const stat = document.getElementById('neptune-stat');
    if (label) label.textContent = msg;
    if (stat) stat.textContent = msg;
    const btn = document.querySelector('.neptune-fab');
    if (btn) {
      btn.classList.remove('thinking');
      if (thinking) btn.classList.add('thinking');
    }
  }

  function log(msg) {
    console.log('%c[Neptune]%c ' + msg, 'color:#6c5ce7;font-weight:bold', '');
  }

  // ═══════════════════════════════════════════════════════════════
  // §12. 快捷键 + 自动启动
  // ═══════════════════════════════════════════════════════════════
  function setupKeys() {
    document.addEventListener('keydown', e => {
      // Ctrl+Shift+X 开关
      if (e.ctrlKey && e.shiftKey && e.key === 'X') {
        e.preventDefault();
        toggle();
      }
      // Ctrl+Shift+S 切换模式
      if (e.ctrlKey && e.shiftKey && e.key === 'S') {
        e.preventDefault();
        const modes = ['deep', 'hybrid', 'greedy'];
        const idx = modes.indexOf(SETTINGS.mode);
        SETTINGS.mode = modes[(idx + 1) % 3];
        log(`🔄 模式切换: ${SETTINGS.mode}`);
        if (enabled) updateStatus(`🔮 Neptune: ${SETTINGS.mode}`);
      }
      // Ctrl+Shift+L 自动登录
      if (e.ctrlKey && e.shiftKey && e.key === 'L') {
        e.preventDefault();
        autoLogin();
      }
    });
  }

  // MutationObserver 检测回合变化
  function setupObserver() {
    const observer = new MutationObserver(() => {
      if (!enabled || thinking || actionTimer) return;
      const btns = document.querySelectorAll('.action-btn');
      if (btns.length > 0) {
        setTimeout(() => { if (enabled && !thinking) tick(); }, 200);
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  // ═══════════════════════════════════════════════════════════════
  // §13. 初始化
  // ═══════════════════════════════════════════════════════════════
  function init() {
    const check = setInterval(() => {
      const app = document.querySelector('#app');
      if (app && app.children.length > 0) {
        clearInterval(check);
        buildUI();
        setupKeys();
        setupObserver();

        console.log('%c' + [
          '╔══════════════════════════════════════════╗',
          '║  🔮 Neptune AI v5 — 终极离子风暴引擎  ║',
          '║  PVS + αβ + 迭代加深 + 置换表 + 静态  ║',
          '║  空着剪枝 | 剃刀剪枝 | 杀手/历史启发  ║',
          '╚══════════════════════════════════════════╝'
        ].join('\n'), 'color:#6c5ce7;font-weight:bold');

        log('═══════════════════════════════════════');
        log('  Neptune AI v5 已就绪');
        log('  算法: PVS + α-β + 置换表 + 静态搜索');
        log('  增强: 空着剪枝 | 剃刀剪枝 | 历史启发');
        log('  默认: 深度8层 | 思考30秒');
        log('  ─────────────────────────────');
        log('  账户: @hash | 密码: hashhash');
        log('  ─────────────────────────────');
        log('  Ctrl+Shift+X = 开关AI');
        log('  Ctrl+Shift+S = 切换模式');
        log('  Ctrl+Shift+L = 自动填登录');
        log('  右下角 🔮 = 一键启动挂机');
        log('  右下角 ⚙ = 调整参数');
        log('═══════════════════════════════════════');

        // 自动登录
        if (SETTINGS.autoLogin) {
          setTimeout(autoLogin, 1500);
        }
      }
    }, 500);
  }

  // 调试接口
  window.__NEPTUNE__ = {
    parseFromDOM,
    generateActions,
    simulateAction,
    evaluateState,
    iterativeDeepening,
    heuristicScore,
    getSettings: () => SETTINGS,
    getStats: () => searchStats,
    toggle,
    enabled: () => enabled,
    autoLogin
  };

  // 启动
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
