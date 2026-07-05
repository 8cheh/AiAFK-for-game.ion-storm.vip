// ==UserScript==
// @name         离子风暴 深度DFS挂机AI v3
// @namespace    https://game.ion-storm.vip/
// @version      3.0.0
// @description  深度DFS搜索 + 迭代加深 + PVS剪枝 + 置换表 + 静态搜索 — 自动挂机
// @author       Deep DFS Bot
// @match        https://game.ion-storm.vip/*
// @grant        none
// @run-at       document-end
// ==/UserScript==

(function () {
  "use strict";

  // ================================================================
  // §0. 完整游戏知识库 (从 game.js 提取)
  // ================================================================
  const CHARGES = {
    "H^+":1,"NH_4^+":1,"K^+":1,"Na^+":1,"Ba^{2+}":2,"Ca^{2+}":2,"Mg^{2+}":2,
    "Al^{3+}":3,"Zn^{2+}":2,"Fe^{2+}":2,"Fe^{3+}":3,"Pb^{2+}":2,"Cu^{2+}":2,"Ag^+":1,
    "OH^-":-1,"NO_3^-":-1,"Cl^-":-1,"SO_4^{2-}":-2,"S^{2-}":-2,"SO_3^{2-}":-2,
    "CO_3^{2-}":-2,"SiO_3^{2-}":-2,"PO_4^{3-}":-3,"Ac^-":-1
  };
  const CATIONS = Object.keys(CHARGES).filter(k => CHARGES[k] > 0);
  const ANIONS  = Object.keys(CHARGES).filter(k => CHARGES[k] < 0);
  const SPECIALS = ["Au","U"];
  const FUNCTIONS = ["Acid","Alkali","Enough","Impurity","Filter","Fade",
                     "AirWashing","Distill","AddSodium","Ban","Reverse"];
  const FUNC_NAMES = { Acid:"强酸",Alkali:"强碱",Enough:"足量",Impurity:"杂质",
    Filter:"过滤",Fade:"褪色",AirWashing:"洗气",Distill:"蒸馏",
    AddSodium:"加钠",Ban:"禁",Reverse:"逆转",Au:"金",U:"铀" };
  const COLORED = new Set(["Fe^{2+}","Fe^{3+}","Cu^{2+}"]);
  const ACID_REACTIVE = new Set(["S^{2-}","SO_3^{2-}","CO_3^{2-}","SiO_3^{2-}","PO_4^{3-}","Ac^-"]);

  // 反应表 (对称化后的)
  function sym(t) { const r={}; for(const[k,vs]of Object.entries(t)){
    for(const v of vs){ r[k]||(r[k]=new Set()); r[v]||(r[v]=new Set());
    r[k].add(v); r[v].add(k); } } return r; }
  const GAS_RX    = sym({"H^+":["S^{2-}","SO_3^{2-}","CO_3^{2-}"],"NH_4^+":["OH^-"]});
  const SOLID_RX  = sym({"H^+":["SiO_3^{2-}"],"Ba^{2+}":["SO_4^{2-}","SO_3^{2-}","CO_3^{2-}","SiO_3^{2-}","PO_4^{3-}"],
    "Ca^{2+}":["SO_3^{2-}","CO_3^{2-}","SiO_3^{2-}","PO_4^{3-}"],"Mg^{2+}":["OH^-","SiO_3^{2-}","PO_4^{3-}"],
    "Al^{3+}":["OH^-","PO_4^{3-}"],"Zn^{2+}":["OH^-","S^{2-}","SO_3^{2-}","CO_3^{2-}","SiO_3^{2-}","PO_4^{3-}"],
    "Fe^{2+}":["OH^-","S^{2-}","SO_3^{2-}","CO_3^{2-}","SiO_3^{2-}","PO_4^{3-}"],
    "Fe^{3+}":["OH^-","PO_4^{3-}"],"Pb^{2+}":["OH^-","SO_4^{2-}","S^{2-}","SO_3^{2-}","CO_3^{2-}","SiO_3^{2-}","PO_4^{3-}"],
    "Cu^{2+}":["OH^-","S^{2-}","SO_3^{2-}","PO_4^{3-}"],"Ag^+":["Cl^-","S^{2-}","SO_3^{2-}","CO_3^{2-}","SiO_3^{2-}","PO_4^{3-}"]});
  const MICRO_RX  = sym({"Ca^{2+}":["OH^-","SO_4^{2-}","S^{2-}"],"Mg^{2+}":["SO_3^{2-}","CO_3^{2-}"],
    "Pb^{2+}":["Cl^-"],"Ag^+":["SO_4^{2-}"]});
  const WEAK_RX   = sym({"H^+":["OH^-","PO_4^{3-}","Ac^-"]});
  const NONEX_RX  = sym({"NH_4^+":["SiO_3^{2-}"],"Mg^{2+}":["S^{2-}"],
    "Al^{3+}":["S^{2-}","SO_3^{2-}","CO_3^{2-}","SiO_3^{2-}"],
    "Fe^{3+}":["S^{2-}","SO_3^{2-}","CO_3^{2-}","SiO_3^{2-}"],
    "Cu^{2+}":["CO_3^{2-}","SiO_3^{2-}"],"Ag^+":["OH^-"]});
  const KIND_SCORE = { gas:5, solid:4, weak:3, nonexistent:2, micro:2, special:1 };

  function reactKind(a,b) {
    if (GAS_RX[a]?.has(b))   return "gas";
    if (SOLID_RX[a]?.has(b)) return "solid";
    if (MICRO_RX[a]?.has(b)) return "micro";
    if (WEAK_RX[a]?.has(b))  return "weak";
    if (NONEX_RX[a]?.has(b)) return "nonexistent";
    return null;
  }
  function gcd(a,b) { for(;b;)[a,b]=[b,a%b]; return a; }
  function stoichiometry(a,b) {
    const ca=Math.abs(CHARGES[a]||0), cb=Math.abs(CHARGES[b]||0);
    if(!ca||!cb) return [1,1];
    const g=gcd(ca,cb); return [cb/g, ca/g];
  }
  function isIon(c)   { return CATIONS.includes(c)||ANIONS.includes(c); }
  function isSpecial(c){ return SPECIALS.includes(c); }
  function isFunc(c)  { return FUNCTIONS.includes(c); }

  // ================================================================
  // §1. 游戏状态模型 (轻量级, 用于DFS搜索)
  // ================================================================
  class GameState {
    constructor() {
      this.solution = [];     // 溶液区离子列表
      this.products = [];     // [{id, kind, cards:[], inert:bool}]
      this.hand = [];         // 手牌列表
      this.handSize = 0;      // 手牌数量(模糊信息)
      this.playerCount = 2;
      this.actionPoints = 1;
    }
    clone() {
      const s = new GameState();
      s.solution = [...this.solution];
      s.products = this.products.map(p => ({
        kind:p.kind, cards:[...p.cards], inert:p.inert
      }));
      s.hand = [...this.hand];
      s.handSize = this.handSize;
      s.playerCount = this.playerCount;
      s.actionPoints = this.actionPoints;
      return s;
    }
    handCounts() {
      const c = {}; for (const x of this.hand) c[x] = (c[x]||0)+1; return c;
    }
    solutionCounts() {
      const c = {}; for (const x of this.solution) c[x] = (c[x]||0)+1; return c;
    }
    hash() {
      // 快速哈希: 用于置换表
      const sol = [...this.solution].sort().join(',');
      const prod = this.products.map(p => `${p.kind}:${[...p.cards].sort().join('|')}`).sort().join(';');
      const hand = [...this.hand].sort().join(',');
      return `${sol}|${prod}|${hand}`;
    }
  }

  // ================================================================
  // §2. DOM 解析 — 从真实页面读取游戏状态
  // ================================================================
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
              inert: (p.cards||[]).some(c => c==='Au'||c==='U')
            }));
            st.playerCount = (data.seats || []).length || 2;
          }
        }
      }
    } catch(e) { /* 降级到 DOM 解析 */ }

    // DOM 解析手牌
    const actionBtns = document.querySelectorAll('.action-btn');
    const texts = [...actionBtns].map(b => b.textContent.trim());

    // 从按钮文字反推手牌 (有限推断)
    const handCards = [];
    for (const t of texts) {
      // 离子卡名
      for (const c of [...CATIONS, ...ANIONS]) {
        const name = toDisplayName(c);
        if (t.includes(name)) {
          const m = t.match(/×(\d+)/);
          const cnt = m ? parseInt(m[1]) : 1;
          for (let i=0; i<cnt; i++) handCards.push(c);
        }
      }
      // 功能卡
      for (const [k, v] of Object.entries(FUNC_NAMES)) {
        if (t === v && !t.includes('×')) handCards.push(k);
      }
      // 特殊卡
      if (t==='金'||t==='Au') handCards.push('Au');
      if (t==='铀'||t==='U') handCards.push('U');
      // 王炸
      if (t.includes('王炸')) { handCards.push('Acid'); handCards.push('Alkali'); }
    }
    if (handCards.length > 0) st.hand = handCards;

    // DOM 解析溶液区
    const board = document.querySelector('.board');
    if (board) {
      const grids = board.querySelectorAll('.card-grid');
      if (grids.length >= 1) {
        const solCards = grids[0].querySelectorAll('.card');
        [...solCards].forEach(c => {
          const f = c.querySelector('.formula');
          if (f) {
            const decoded = decodeFormula(f.textContent.trim());
            if (isIon(decoded)) st.solution.push(decoded);
          }
        });
      }
    }

    // DOM 解析产物区
    const prodEls = document.querySelectorAll('.product');
    prodEls.forEach(p => {
      const cards = [...p.querySelectorAll('.card')].map(c => {
        const f = c.querySelector('.formula');
        return f ? decodeFormula(f.textContent.trim()) : null;
      }).filter(Boolean);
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
        cards,
        inert: cards.includes('Au') || cards.includes('U')
      });
    });

    // 玩家数
    const playerEls = document.querySelectorAll('.player');
    if (playerEls.length > 0) st.playerCount = playerEls.length;

    return st;
  }

  function decodeFormula(html) {
    const txt = html.replace(/<sub[^>]*>(.*?)<\/sub>/g,'_$1')
      .replace(/<sup[^>]*>(.*?)<\/sup>/g,'^{$1}')
      .replace(/<[^>]+>/g,'');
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
  function toDisplayName(c) {
    return FUNC_NAMES[c] || c;
  }

  // ================================================================
  // §3. 操作生成器 — 生成所有合法操作
  // ================================================================
  function generateActions(st) {
    const actions = [];
    const hand = st.handCounts();
    const sol = st.solutionCounts();

    for (const [card, have] of Object.entries(hand)) {
      // 离子卡
      if (isIon(card)) {
        for (let cnt = 1; cnt <= have; cnt++) {
          // 投入溶液(无目标)
          actions.push({ type:'play-ion', card, count:cnt, target:null, solutionAdd:cnt });

          // 与溶液中离子反应
          for (const [sc, sn] of Object.entries(sol)) {
            const targets = resolveReaction(card, cnt, sc, sn, st.products, sol);
            for (const t of targets) {
              actions.push({ type:'play-ion', card, count:cnt, target:t });
            }
          }

          // 与产物反应
          for (const prod of st.products) {
            if (prod.inert) continue;
            const pc = {};
            for (const c of prod.cards) pc[c] = (pc[c]||0)+1;
            for (const [pk, pv] of Object.entries(pc)) {
              const targets = resolveReaction(card, cnt, pk, pv, st.products, sol);
              for (const t of targets) {
                actions.push({ type:'play-ion', card, count:cnt, target:t });
              }
            }
          }
        }
      }
      // 特殊卡
      else if (isSpecial(card)) {
        actions.push({ type:'play-special', card });
      }
      // 功能卡
      else if (isFunc(card)) {
        actions.push({ type:'play-function', card });
      }
    }

    // 王炸
    if ((hand.Acid||0) > 0 && (hand.Alkali||0) > 0) {
      actions.push({ type:'wang-zha' });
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

  function resolveReaction(played, pCount, table, tCount, products, solCounts) {
    const kind = reactKind(played, table);
    if (!kind) return [];

    const [needP, needT] = stoichiometry(played, table);
    const maxGroups = Math.min(Math.floor(pCount/needP), Math.floor(tCount/needT));
    const actualGroups = kind==='micro' ? maxGroups-1 : maxGroups;
    if (actualGroups < 1) return [];

    const usedP = needP * actualGroups;
    const usedT = needT * actualGroups;
    const extraFromSol = Math.max(0, usedP - pCount);
    const score = usedP + usedT + (KIND_SCORE[kind]||0);

    return [{
      kind,
      usedPlayed: usedP,
      usedTable: usedT,
      extraFromSol,
      groups: actualGroups,
      tableCard: table,
      score,
      priority: reactionPriority(played, table, kind)
    }];
  }

  function reactionPriority(a, b, kind) {
    const hp = {"OH^-":0,"S^{2-}":10,"SO_3^{2-}":10,"CO_3^{2-}":10,
      "SiO_3^{2-}":20,"PO_4^{3-}":30,"Ac^-":30};
    if (a==="H^+" && hp[b]!==undefined) return hp[b];
    if (b==="H^+" && hp[a]!==undefined) return hp[a];
    if ((a==="OH^-"&&b==="NH_4^+")||(a==="NH_4^+"&&b==="OH^-")) return 40;
    const ohp = {"Fe^{3+}":50,"Al^{3+}":50,"Cu^{2+}":55,"Fe^{2+}":55,
      "Mg^{2+}":60,"Zn^{2+}":60,"Pb^{2+}":60,"Ca^{2+}":65,"Ag^+":70};
    if (a==="OH^-" && ohp[b]!==undefined) return ohp[b];
    if (b==="OH^-" && ohp[a]!==undefined) return ohp[a];
    return {gas:100,solid:200,micro:210,weak:300,nonexistent:400,special:500}[kind];
  }

  // ================================================================
  // §4. 操作评分 (贪心启发式 — 用于走子排序)
  // ================================================================
  function heuristicScore(action, st) {
    if (action.type === 'wang-zha')
      return st.products.length > 3 ? 60 : 12;
    if (action.type === 'play-special') return 35;

    if (action.type === 'play-function') {
      const solN = st.solution.length;
      const prodN = st.products.length;
      const solidN = st.products.filter(p => p.kind==='solid').length;
      const gasN = st.products.filter(p => p.kind==='gas').length;
      const coloredN = st.solution.filter(c => COLORED.has(c)).length;
      return {
        Filter: solidN*18, AirWashing: gasN*22, Fade: coloredN*16,
        Distill: prodN===0 ? solN*8 : -10, Ban: 28,
        Reverse: st.playerCount<=3 ? 28 : 8,
        AddSodium: (solN+prodN)>8 ? 25 : 5,
        Acid:18, Alkali:18, Enough:24, Impurity:12
      }[action.card] || 0;
    }

    if (action.type === 'play-ion') {
      let score = action.count * 10;
      if (action.target) score += action.target.score * 18;
      return score;
    }

    return 0;
  }

  // ================================================================
  // §5. 状态模拟 — 前向模拟一个操作
  // ================================================================
  function simulateAction(st, action) {
    const ns = st.clone();

    if (action.type === 'play-ion') {
      removeFromArray(ns.hand, action.card, action.count);

      if (action.target) {
        const t = action.target;
        // 从溶液区或产物区移除消耗的离子
        if (t.usedTable > 0) {
          let removed = removeFromProducts(ns, t.tableCard, t.usedTable);
          if (removed < t.usedTable) {
            removeFromArray(ns.solution, t.tableCard, t.usedTable - removed);
          }
        }
        if (t.extraFromSol > 0)
          removeFromArray(ns.solution, action.card, t.extraFromSol);

        // 检查是否是不存在物(反应物全部弃置)
        const prodCards = [];
        for (let i=0; i<(t.groups||1); i++) {
          prodCards.push(action.card);
          prodCards.push(t.tableCard || action.card);
        }

        if (t.kind === 'nonexistent' || isNeutralization(prodCards)) {
          // 不存在物: 全部弃置
        } else {
          ns.products.push({
            kind: t.kind,
            cards: prodCards,
            inert: prodCards.includes('Au') || prodCards.includes('U')
          });
        }
        // 余量回溶液
        const remaining = action.count - (t.usedPlayed || 0);
        if (remaining > 0) {
          for (let i=0; i<remaining; i++) ns.solution.push(action.card);
        }

        // 链式反应: 溶液区自动反应
        chainReactions(ns);
      } else {
        // 无目标 → 全部投入溶液区
        for (let i=0; i<action.count; i++) ns.solution.push(action.card);
        chainReactions(ns);
      }
    } else if (action.type === 'play-special') {
      removeFromArray(ns.hand, action.card, 1);
      ns.products.push({
        kind: 'special',
        cards: [action.card],
        inert: true
      });
    } else if (action.type === 'play-function') {
      removeFromArray(ns.hand, action.card, 1);
      applyFunction(ns, action.card);
    } else if (action.type === 'wang-zha') {
      removeFromArray(ns.hand, 'Acid', 1);
      removeFromArray(ns.hand, 'Alkali', 1);
      ns.solution = [];
      ns.products = ns.products.filter(p => p.inert);
    }

    return ns;
  }

  function removeFromArray(arr, item, count) {
    for (let i=0; i<count; i++) {
      const idx = arr.indexOf(item);
      if (idx >= 0) arr.splice(idx, 1);
    }
  }

  function isNeutralization(cards) {
    const counts = {};
    for (const c of cards) counts[c] = (counts[c]||0)+1;
    return Object.keys(counts).length===2 &&
           (counts['H^+']||0)===(counts['OH^-']||0) &&
           (counts['H^+']||0)>0;
  }

  function removeFromProducts(st, card, count) {
    let removed = 0;
    for (const prod of st.products) {
      if (prod.inert) continue;
      for (let i = 0; i < count - removed; i++) {
        const idx = prod.cards.indexOf(card);
        if (idx >= 0) { prod.cards.splice(idx, 1); removed++; }
        else break;
      }
      if (removed >= count) break;
    }
    st.products = st.products.filter(p => p.cards.length > 0);
    return removed;
  }

  function chainReactions(st) {
    // 简化链式反应: 只检查溶液区的直接反应
    for (let iter=0; iter<50; iter++) {
      const sol = st.solutionCounts();
      let reacted = false;
      for (const [a, an] of Object.entries(sol)) {
        for (const [b, bn] of Object.entries(sol)) {
          if (a===b) continue;
          const kind = reactKind(a, b);
          if (!kind) continue;
          const [needA, needB] = stoichiometry(a, b);
          const groups = Math.min(Math.floor(an/needA), Math.floor(bn/needB));
          const actual = kind==='micro' ? groups-1 : groups;
          if (actual < 1) continue;

          const useA = needA * actual;
          const useB = needB * actual;
          removeFromArray(st.solution, a, useA);
          removeFromArray(st.solution, b, useB);

          const prodCards = [];
          for (let i=0; i<actual; i++) { prodCards.push(a); prodCards.push(b); }
          if (kind !== 'nonexistent' && !isNeutralization(prodCards)) {
            st.products.push({ kind, cards: prodCards, inert: false });
          }
          reacted = true;
          break;
        }
        if (reacted) break;
      }
      if (!reacted) break;
    }
  }

  function applyFunction(st, card) {
    switch (card) {
      case 'Filter':
        st.products = st.products.filter(p => p.kind!=='solid' || p.inert);
        break;
      case 'AirWashing':
        st.products = st.products.filter(p => p.kind!=='gas' || p.inert);
        break;
      case 'Fade':
        st.solution = st.solution.filter(c => !COLORED.has(c));
        break;
      case 'Distill':
        if (st.products.length === 0) st.solution = [];
        break;
      case 'Acid':
        for (const a of ACID_REACTIVE) {
          const idx = st.solution.indexOf(a);
          if (idx >= 0) {
            st.solution.splice(idx, 1);
            st.products.push({ kind:'gas', cards:['H^+',a], inert:false });
          }
        }
        break;
      case 'Alkali':
        for (let i=st.solution.length-1; i>=0; i--) {
          const c = st.solution[i];
          if (COLORED.has(c) || CATIONS.includes(c)) {
            st.solution.splice(i, 1);
            st.products.push({ kind:'solid', cards:[c,'OH^-'], inert:false });
          }
        }
        break;
      case 'AddSodium':
      case 'Ban':
      case 'Reverse':
      case 'Enough':
      case 'Impurity':
        // 简化处理: 这些功能卡的效果依赖对手/牌库交互
        break;
    }
  }

  // ================================================================
  // §6. 状态评估函数 (多维度综合评分)
  // ================================================================
  function evaluateState(st) {
    let score = 0;

    // 1. 产物价值
    for (const p of st.products) {
      if (p.inert) { score += 15 * p.cards.length; continue; }
      const ks = { solid:8, gas:10, micro:4, weak:3, nonexistent:1, special:12 };
      score += (ks[p.kind]||0) * p.cards.length;
    }

    // 2. 手牌质量
    const hc = st.handCounts();
    const uniqueCards = Object.keys(hc).length;
    score += uniqueCards * 5;

    // 离子配对潜力
    let handCat=0, handAn=0;
    for (const [c,n] of Object.entries(hc)) {
      if (CATIONS.includes(c)) handCat += n;
      if (ANIONS.includes(c)) handAn += n;
    }
    if (handCat>0 && handAn>0) score += 15;

    // 王炸潜力
    if ((hc.Acid||0)>0 && (hc.Alkali||0)>0) score += 30;

    // 强酸+酸反应阴离子 → 即将产生气体
    if ((hc.Acid||0)>0 && st.solution.some(c => ACID_REACTIVE.has(c))) score += 18;

    // 强碱+有色离子 → 即将产生沉淀
    if ((hc.Alkali||0)>0 && st.solution.some(c => COLORED.has(c))) score += 18;

    // 3. 功能卡价值
    for (const [c,n] of Object.entries(hc)) {
      if (isFunc(c)) score += n * 10;
      if (isSpecial(c)) score += n * 20;
    }

    // 4. 溶液区活跃度
    score += st.solution.length * 3;

    // 5. 产物多样性
    const prodKinds = new Set(st.products.map(p => p.kind));
    score += prodKinds.size * 8;

    // 6. 场面控制分
    // 有大量沉淀 → 过滤会很好
    const solidCount = st.products.filter(p => p.kind==='solid').length;
    if ((hc.Filter||0)>0 && solidCount>=3) score += 20;

    const gasCount = st.products.filter(p => p.kind==='gas').length;
    if ((hc.AirWashing||0)>0 && gasCount>=3) score += 20;

    // 7. 手牌数量惩罚 (鼓励出牌)
    // (在DFS中由对手模型处理, 这里主要是自我评估)

    return score;
  }

  // ================================================================
  // §7. 深度DFS搜索引擎
  // ================================================================

  // ---- 置换表 (Transposition Table) ----
  const transTable = new Map();
  const TT_EXACT = 0, TT_LOWER = 1, TT_UPPER = 2;
  const TT_MAX_SIZE = 500000;

  function ttKey(st) {
    // 只对搜索中的状态做哈希 (简化)
    const solKey = [...st.solution].sort().join(',');
    const prodKey = st.products.map(p =>
      `${p.kind}:${[...p.cards].sort().join('|')}`
    ).sort().join(';');
    const handKey = [...st.hand].sort().join(',');
    return `${solKey}|${prodKey}|${handKey}`;
  }

  function ttStore(key, depth, score, flag, action) {
    if (transTable.size > TT_MAX_SIZE) transTable.clear();
    transTable.set(key, { depth, score, flag, action });
  }

  function ttLookup(key, depth, alpha, beta) {
    const entry = transTable.get(key);
    if (!entry || entry.depth < depth) return null;
    if (entry.flag === TT_EXACT) return entry;
    if (entry.flag === TT_LOWER && entry.score >= beta) return entry;
    if (entry.flag === TT_UPPER && entry.score <= alpha) return entry;
    return null; // 不可用
  }

  // ---- 杀手走法表 (Killer Move Heuristic) ----
  const killerMoves = []; // killerMoves[depth] = [action1, action2]

  function addKiller(depth, action) {
    if (!killerMoves[depth]) killerMoves[depth] = [];
    const entry = JSON.stringify(action);
    killerMoves[depth] = [entry, ...killerMoves[depth].filter(k => k!==entry)].slice(0,2);
  }

  function isKiller(depth, action) {
    if (!killerMoves[depth]) return false;
    const entry = JSON.stringify(action);
    return killerMoves[depth].includes(entry);
  }

  // ---- 历史启发表 ----
  const historyTable = new Map();

  function historyScore(action) {
    return historyTable.get(JSON.stringify(action)) || 0;
  }

  function updateHistory(action, depth) {
    const key = JSON.stringify(action);
    historyTable.set(key, (historyTable.get(key)||0) + depth*depth);
    if (historyTable.size > 100000) historyTable.clear();
  }

  // ---- 走子排序 ----
  function orderMoves(actions, st, depth, pvMove) {
    return actions.map(a => {
      let order = heuristicScore(a, st);
      // PV走法优先
      if (pvMove && JSON.stringify(a)===JSON.stringify(pvMove)) order += 100000;
      // 杀手走法加分
      if (isKiller(depth, a)) order += 5000;
      // 历史启发
      order += historyScore(a) * 0.1;
      // 反应优先 (产生沉淀/气体)
      if (a.target && a.target.kind==='solid') order += 200;
      if (a.target && a.target.kind==='gas') order += 180;
      return { action:a, order };
    }).sort((a,b) => b.order - a.order).map(x => x.action);
  }

  // ---- 静态搜索 (Quiescence Search) ----
  // 在深度到达时, 继续搜索"不稳定"的局面
  function quiesce(st, alpha, beta, isMax, qDepth) {
    const MAX_QDEPTH = 6;
    if (qDepth >= MAX_QDEPTH) return evaluateState(st);

    const standPat = evaluateState(st);
    if (isMax) {
      if (standPat >= beta) return beta;
      if (standPat > alpha) alpha = standPat;
    } else {
      if (standPat <= alpha) return alpha;
      if (standPat < beta) beta = standPat;
    }

    // 只考虑"激动"的操作 (有反应目标的操作)
    const allActions = generateActions(st);
    const exciting = allActions.filter(a =>
      a.target || a.type==='wang-zha' ||
      (a.type==='play-function' && ['Acid','Alkali','Filter','AirWashing','Distill'].includes(a.card))
    );
    if (exciting.length === 0) return standPat;

    const ordered = orderMoves(exciting, st, 0, null);

    for (const action of ordered) {
      const child = simulateAction(st, action);
      const score = quiesce(child, alpha, beta, !isMax, qDepth+1);
      if (isMax) {
        if (score >= beta) return beta;
        if (score > alpha) alpha = score;
      } else {
        if (score <= alpha) return alpha;
        if (score < beta) beta = score;
      }
    }

    return isMax ? alpha : beta;
  }

  // ---- Principal Variation Search (PVS) ----
  function pvs(st, depth, alpha, beta, isMax, ply) {
    // 置换表查找
    const key = ttKey(st);
    const ttEntry = ttLookup(key, depth, alpha, beta);
    if (ttEntry) return ttEntry.score;

    if (depth <= 0) {
      const score = quiesce(st, alpha, beta, isMax, 0);
      return score;
    }

    const actions = generateActions(st);
    if (actions.length === 0) {
      const score = evaluateState(st);
      return score;
    }

    // 走子排序
    const ordered = orderMoves(actions, st, ply, null);

    let bestScore = isMax ? -Infinity : Infinity;
    let bestAction = null;
    let flag = TT_UPPER;

    for (let i = 0; i < ordered.length; i++) {
      const action = ordered[i];
      const child = simulateAction(st, action);
      let score;

      if (i === 0) {
        // 第一个走法: 全窗口搜索
        score = pvs(child, depth-1, alpha, beta, !isMax, ply+1);
      } else {
        // 零窗口搜索 (null window)
        score = pvs(child, depth-1, alpha, alpha+1, !isMax, ply+1);

        // 如果零窗口搜索表明这个走法更好, 重新全窗口搜索
        if (isMax && score > alpha && score < beta) {
          score = pvs(child, depth-1, alpha, beta, !isMax, ply+1);
        } else if (!isMax && score < beta && score > alpha) {
          score = pvs(child, depth-1, alpha, beta, !isMax, ply+1);
        }
      }

      if (isMax) {
        if (score > bestScore) {
          bestScore = score;
          bestAction = action;
        }
        if (bestScore >= beta) {
          addKiller(ply, action);
          updateHistory(action, depth);
          flag = TT_LOWER;
          break;
        }
        if (bestScore > alpha) {
          alpha = bestScore;
          flag = TT_EXACT;
        }
      } else {
        if (score < bestScore) {
          bestScore = score;
          bestAction = action;
        }
        if (bestScore <= alpha) {
          addKiller(ply, action);
          updateHistory(action, depth);
          flag = TT_UPPER;
          break;
        }
        if (bestScore < beta) {
          beta = bestScore;
          flag = TT_EXACT;
        }
      }
    }

    // 存入置换表
    ttStore(key, depth, bestScore, flag, bestAction);

    return bestScore;
  }

  // ---- 迭代加深 ----
  let searchStats = { nodes:0, depth:0, pv:null, elapsed:0, ttHits:0 };

  function iterativeDeepening(st, maxTimeMs, maxDepth) {
    // 重置搜索状态
    searchStats = { nodes:0, depth:0, pv:null, elapsed:0, ttHits:0 };
    const startTime = performance.now();
    let bestAction = null;
    let bestScore = -Infinity;

    for (let d = 1; d <= maxDepth; d++) {
      const iterStart = performance.now();
      const elapsed = iterStart - startTime;
      if (elapsed > maxTimeMs * 0.75) break;

      // 每次迭代清理置换表(避免陈旧数据)
      if (d === 1) transTable.clear();

      // 对每个候选走法做PVS搜索
      const actions = generateActions(st);
      if (actions.length === 0) break;

      const ordered = orderMoves(actions, st, 0, bestAction);

      let alpha = -Infinity;
      const beta = Infinity;
      let iterBest = null;
      let iterScore = -Infinity;

      for (const action of ordered) {
        const child = simulateAction(st, action);
        const score = pvs(child, d-1, alpha, beta, false, 1);

        if (score > iterScore) {
          iterScore = score;
          iterBest = action;
        }

        const now = performance.now();
        if (now - startTime > maxTimeMs) break;
      }

      searchStats.depth = d;
      searchStats.elapsed = Math.round(performance.now() - startTime);

      if (iterBest) {
        bestAction = iterBest;
        bestScore = iterScore;
        searchStats.pv = describeAction(iterBest);
      }

      // 如果时间不够下一层, 退出
      if (searchStats.elapsed > maxTimeMs * 0.5 && d >= 2) break;

      // 如果找到了必胜走法, 不再加深
      if (iterScore > 5000) break;
    }

    return { action:bestAction, score:bestScore };
  }

  function describeAction(action) {
    if (!action) return 'null';
    if (action.type==='wang-zha') return '王炸';
    if (action.type==='play-special') return `${FUNC_NAMES[action.card]||action.card}`;
    if (action.type==='play-function') return `${FUNC_NAMES[action.card]||action.card}`;
    if (action.type==='play-ion') {
      const nm = FUNC_NAMES[action.card]||action.card;
      return action.target ? `${nm}×${action.count}→反应` : `${nm}×${action.count}→溶液`;
    }
    return JSON.stringify(action);
  }

  // ================================================================
  // §8. 分块执行调度器 (Chunked Execution)
  // ================================================================
  function chunkedSearch(st, maxTimeMs, maxDepth, callback) {
    const startTime = performance.now();

    function doSearch() {
      const result = iterativeDeepening(st, maxTimeMs - (performance.now()-startTime), maxDepth);
      callback(result);
    }

    // 使用 setTimeout 避免阻塞UI
    setTimeout(doSearch, 10);
  }

  // ================================================================
  // §9. DOM 操作 — 找到对应按钮并点击
  // ================================================================
  function findMatchingButton(action, st) {
    const btns = [
      ...document.querySelectorAll('.action-btn'),
      ...document.querySelectorAll('.modal-actions .action-btn')
    ];

    for (const btn of btns) {
      const text = btn.textContent.trim();

      if (action.type==='wang-zha' && text.includes('王炸')) return btn;
      if (action.type==='play-special') {
        const cn = FUNC_NAMES[action.card] || action.card;
        if (text===cn || text===action.card) return btn;
      }
      if (action.type==='play-function') {
        const cn = FUNC_NAMES[action.card] || action.card;
        if (text===cn || text===action.card) return btn;
      }
      if (action.type==='play-ion') {
        const cn = FUNC_NAMES[action.card] || action.card;
        if (text.includes(cn) && text.includes('×'+action.count)) {
          if (action.target && text.includes('→')) return btn;
          if (!action.target && !text.includes('→')) return btn;
        }
      }
    }

    // 模糊匹配: 选第一个非pass按钮
    const nonPass = [...btns].filter(b => !b.textContent.includes('跳过'));
    return nonPass[0] || btns[0];
  }

  // ================================================================
  // §10. 主控制循环
  // ================================================================
  let enabled = false;
  let intervalId = null;
  let actionTimer = null;
  let thinking = false;
  const POLL_MS = 600;
  const ACT_DELAY_MS = 800; // 操作前短暂延迟(比内置机器人的3秒快)

  // 设置 (可通过UI面板修改)
  let SETTINGS = {
    thinkTime: 8000,   // 思考时间 (ms)
    maxDepth: 5,       // 最大搜索深度
    mode: 'deep',      // 'deep' | 'greedy' | 'hybrid'
    autoStart: true,   // 检测到回合自动开始
    verbose: true      // 详细日志
  };

  function tick() {
    if (!enabled || thinking || actionTimer) return;

    // 检查是否有可用操作
    const actionBtns = document.querySelectorAll('.action-btn');
    const modalBtns = document.querySelectorAll('.modal-actions .action-btn');
    const allBtns = [...actionBtns, ...modalBtns];
    if (allBtns.length === 0) return;

    // 确保没有"跳过"以外的按钮都是可操作的
    const actionable = allBtns.filter(b => !b.disabled);
    if (actionable.length === 0) return;

    // 记录搜索前按钮指纹 (用于检测联机模式下状态变化)
    lastBtnFingerprint = allBtns.map(b => b.textContent.trim()).sort().join('|');

    thinking = true;
    updateStatus('思考中...');

    const st = parseFromDOM();

    if (SETTINGS.mode === 'greedy') {
      // 纯贪心模式
      const actions = generateActions(st);
      const scored = actions.map(a => ({
        action:a, score:heuristicScore(a,st)
      }));
      scored.sort((a,b) => b.score - a.score);
      const best = scored[0]?.action;
      searchStats.depth = 0;
      searchStats.nodes = actions.length;
      searchStats.pv = best ? describeAction(best) : 'null';
      searchStats.elapsed = 0;
      thinking = false;
      scheduleAction(best);
    } else if (SETTINGS.mode === 'hybrid') {
      // 混合: 先用贪心筛选top-k, 再深度搜索
      const actions = generateActions(st);
      const scored = actions.map(a => ({
        action:a, score:heuristicScore(a,st)
      }));
      scored.sort((a,b) => b.score - a.score);
      // 取top-8做深度搜索
      const topK = Math.min(8, scored.length);
      const candidates = scored.slice(0, topK).map(s => s.action);

      // 对每个候选做有限深度的PVS
      let bestAction = candidates[0];
      let bestScore = -Infinity;
      const d = Math.min(3, SETTINGS.maxDepth);

      for (const action of candidates) {
        const child = simulateAction(st, action);
        const score = pvs(child, d-1, -Infinity, Infinity, false, 1);
        if (score > bestScore) {
          bestScore = score;
          bestAction = action;
        }
      }
      searchStats.depth = d;
      searchStats.pv = describeAction(bestAction);
      thinking = false;
      scheduleAction(bestAction);
    } else {
      // 深度DFS模式
      chunkedSearch(st, SETTINGS.thinkTime, SETTINGS.maxDepth, (result) => {
        thinking = false;
        if (!enabled) return;

        const best = result?.action;
        if (!best) {
          // 降级: 随便选一个非pass按钮
          const nonPass = [...allBtns].filter(b => !b.textContent.includes('跳过'));
          if (nonPass.length > 0) {
            actionTimer = setTimeout(() => {
              actionTimer = null;
              nonPass[0].click();
            }, ACT_DELAY_MS);
          }
          updateStatus('无操作可选');
          return;
        }

        scheduleAction(best);
      });
    }
  }

  function scheduleAction(best) {
    if (!best) {
      updateStatus('无最佳操作');
      return;
    }

    updateStatus(`执行: ${describeAction(best)} | 深度${searchStats.depth} ${searchStats.elapsed}ms`);

    actionTimer = setTimeout(() => {
      actionTimer = null;
      if (!enabled) return;

      // 重新检查当前按钮, 检测状态是否变化
      const curBtns = [...document.querySelectorAll('.action-btn'),
                       ...document.querySelectorAll('.modal-actions .action-btn')];
      const curFp = curBtns.map(b => b.textContent.trim()).sort().join('|');
      const stateChanged = (curFp !== lastBtnFingerprint);

      let finalAction = best;
      if (stateChanged) {
        // 状态已变化 → 快速贪心重评估
        log('d-deg status changed, greedy fallback');
        const newSt = parseFromDOM();
        const actions = generateActions(newSt);
        if (actions.length > 0) {
          const scored = actions.map(a => ({action:a, score:heuristicScore(a, newSt)}));
          scored.sort((a,b) => b.score - a.score);
          finalAction = scored[0]?.action;
        }
      }

      const st = parseFromDOM();
      const btn = findMatchingButton(finalAction || best, st);
      if (btn) {
        btn.click();
        if (SETTINGS.verbose) {
          log(`${stateChanged?'[fallback] ':''}${describeAction(finalAction||best)} | d${searchStats.depth} n${searchStats.nodes} ${searchStats.elapsed}ms`);
        }
      } else {
        // 最终降级：选当前第一个非pass按钮
        const nonPass = curBtns.filter(b => !b.textContent.includes('跳过'));
        if (nonPass.length > 0) nonPass[0].click();
      }
    }, ACT_DELAY_MS);
  }

  // ================================================================
  // §11. UI — 悬浮按钮 + 设置面板 + 状态显示
  // ================================================================
  function buildUI() {
    // 注入CSS
    const css = document.createElement('style');
    css.textContent = `
.dfs-fab{position:fixed;bottom:20px;right:20px;z-index:999999;width:56px;height:56px;
  border-radius:50%;border:2px solid #444;background:#111;color:#666;font-size:26px;
  cursor:pointer;display:flex;align-items:center;justify-content:center;
  box-shadow:0 4px 16px rgba(0,0,0,.5);transition:all .3s;user-select:none;}
.dfs-fab.on{background:#0a0a2a;border-color:#7c4dff;color:#7c4dff;
  box-shadow:0 4px 24px rgba(124,77,255,.6);animation:dfs-glow 2s infinite;}
.dfs-fab.deep{background:#0a0a2a;border-color:#7c4dff;color:#7c4dff;
  box-shadow:0 4px 24px rgba(124,77,255,.6);animation:dfs-glow 2s infinite;}
.dfs-fab.thinking{background:#1a0a00;border-color:#ff9800;color:#ff9800;
  box-shadow:0 4px 24px rgba(255,152,0,.6);animation:dfs-glow 1s infinite;}
.dfs-fab:hover{transform:scale(1.12);}
.dfs-label{position:fixed;bottom:82px;right:20px;z-index:999999;background:#111;
  color:#888;padding:4px 14px;border-radius:14px;font:11px monospace;border:1px solid #333;max-width:280px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.dfs-label.on{color:#7c4dff;border-color:#7c4dff;}
.dfs-gear{position:fixed;bottom:80px;right:22px;z-index:999999;width:24px;height:24px;
  cursor:pointer;color:#555;font-size:16px;text-align:center;line-height:24px;border-radius:50%;}
.dfs-gear:hover{color:#aaa;background:#222;}
#dfs-panel{position:fixed;bottom:140px;right:20px;z-index:999998;
  background:#111;color:#aaa;border:1px solid #333;
  border-radius:8px;padding:12px 16px;font:12px monospace;
  display:none;min-width:240px;max-width:300px;}
#dfs-panel.show{display:block;}
#dfs-panel h3{margin:0 0 8px;color:#7c4dff;font-size:14px;}
#dfs-panel .row{display:flex;justify-content:space-between;align-items:center;margin:5px 0;}
#dfs-panel select,#dfs-panel input{background:#222;color:#aaa;border:1px solid #444;padding:3px 8px;border-radius:4px;font:11px monospace;}
#dfs-panel .val{color:#7c4dff;font-weight:bold;}
#dfs-panel .stat{color:#666;font-size:10px;margin-top:8px;padding-top:6px;border-top:1px solid #222;}
@keyframes dfs-glow{0%,100%{box-shadow:0 4px 24px rgba(124,77,255,.6);}
  50%{box-shadow:0 4px 48px rgba(124,77,255,.9);}}`;
    document.head.appendChild(css);

    // 主按钮
    const btn = document.createElement('div');
    btn.className = 'dfs-fab';
    btn.textContent = '🧠';
    btn.title = '深度DFS挂机AI (Ctrl+Shift+D)';
    btn.onclick = toggle;

    // 齿轮按钮
    const gear = document.createElement('div');
    gear.className = 'dfs-gear';
    gear.textContent = '⚙';
    gear.title = 'DFS 设置';
    gear.onclick = () => {
      const p = document.getElementById('dfs-panel');
      if (p) p.classList.toggle('show');
    };

    // 状态标签
    const label = document.createElement('div');
    label.className = 'dfs-label';
    label.id = 'dfs-label';
    label.textContent = 'DFS: OFF';

    document.body.appendChild(btn);
    document.body.appendChild(gear);
    document.body.appendChild(label);

    // 设置面板
    const panel = document.createElement('div');
    panel.id = 'dfs-panel';
    panel.innerHTML = `
      <h3>🧠 深度DFS 设置</h3>
      <div class="row"><span>搜索模式</span>
        <select id="dfs-mode">
          <option value="deep" selected>深度DFS (PVS+αβ)</option>
          <option value="hybrid">混合 (TopK+搜索)</option>
          <option value="greedy">贪心 (内置AI)</option>
        </select></div>
      <div class="row"><span>最大深度</span>
        <select id="dfs-depth">
          <option value="1">1层</option>
          <option value="2">2层</option>
          <option value="3">3层</option>
          <option value="4">4层</option>
          <option value="5" selected>5层 (推荐)</option>
          <option value="6">6层 (慢)</option>
          <option value="7">7层 (很慢)</option>
        </select></div>
      <div class="row"><span>思考时间</span>
        <select id="dfs-time">
          <option value="3000">3秒</option>
          <option value="5000">5秒</option>
          <option value="8000" selected>8秒 (推荐)</option>
          <option value="12000">12秒</option>
          <option value="20000">20秒</option>
          <option value="30000">30秒</option>
        </select></div>
      <div class="stat" id="dfs-stat">就绪 — 按 Ctrl+Shift+D 启动</div>
    `;
    document.body.appendChild(panel);

    // 事件绑定
    panel.querySelector('#dfs-mode').onchange = function() {
      SETTINGS.mode = this.value;
    };
    panel.querySelector('#dfs-depth').onchange = function() {
      SETTINGS.maxDepth = parseInt(this.value);
    };
    panel.querySelector('#dfs-time').onchange = function() {
      SETTINGS.thinkTime = parseInt(this.value);
    };
  }

  function toggle() {
    enabled = !enabled;
    const btn = document.querySelector('.dfs-fab');
    const label = document.getElementById('dfs-label');
    if (!btn || !label) return;

    if (enabled) {
      btn.classList.add(SETTINGS.mode==='greedy'?'on':'deep');
      btn.textContent = '🧠';
      label.classList.add('on');
      updateStatus('DFS: 深度搜索');
      intervalId = setInterval(tick, POLL_MS);
      // 立即检查一次
      setTimeout(tick, 500);
      log('深度DFS引擎启动 | ' +
        `模式:${SETTINGS.mode} 深度:${SETTINGS.maxDepth} 时间:${SETTINGS.thinkTime/1000}s`);
    } else {
      btn.classList.remove('on','deep','thinking');
      btn.textContent = '💤';
      label.classList.remove('on');
      label.textContent = 'DFS: OFF';
      clearInterval(intervalId);
      intervalId = null;
      clearTimeout(actionTimer);
      actionTimer = null;
      thinking = false;
      log('DFS引擎已停止');
    }
  }

  function updateStatus(msg) {
    const label = document.getElementById('dfs-label');
    const stat = document.getElementById('dfs-stat');
    if (label) label.textContent = msg;
    if (stat) stat.textContent = msg;
    const btn = document.querySelector('.dfs-fab');
    if (btn) {
      btn.classList.remove('thinking');
      if (thinking) btn.classList.add('thinking');
    }
  }

  function log(msg) {
    console.log('%c[深度DFS]%c ' + msg, 'color:#7c4dff;font-weight:bold','');
  }

  // ================================================================
  // §12. 键盘快捷键 + 自动启动
  // ================================================================
  function setupKeys() {
    document.addEventListener('keydown', e => {
      // Ctrl+Shift+D 开关
      if (e.ctrlKey && e.shiftKey && e.key==='D') {
        e.preventDefault();
        toggle();
      }
      // Ctrl+Shift+M 切换模式
      if (e.ctrlKey && e.shiftKey && e.key==='M') {
        e.preventDefault();
        const modes = ['deep','hybrid','greedy'];
        const idx = modes.indexOf(SETTINGS.mode);
        SETTINGS.mode = modes[(idx+1)%3];
        log(`模式切换: ${SETTINGS.mode}`);
        if (enabled) updateStatus(`DFS: ${SETTINGS.mode}`);
      }
    });
  }

  // ================================================================
  // §13. MutationObserver — 回合变化检测
  // ================================================================
  function setupObserver() {
    const observer = new MutationObserver(() => {
      if (!enabled || thinking || actionTimer) return;

      const btns = document.querySelectorAll('.action-btn');
      if (btns.length > 0) {
        // 检测到action按钮出现, 立即触发tick
        setTimeout(() => { if (enabled && !thinking) tick(); }, 300);
      }
    });

    observer.observe(document.body, { childList:true, subtree:true });
  }

  // ================================================================
  // §14. 初始化
  // ================================================================
  function init() {
    const check = setInterval(() => {
      const app = document.querySelector('#app');
      if (app && app.children.length > 0) {
        clearInterval(check);
        buildUI();
        setupKeys();
        setupObserver();

        log('═══════════════════════════════════════');
        log('  离子风暴 深度DFS挂机AI v3 已就绪');
        log('  算法: PVS + α-β剪枝 + 置换表 + 静态搜索');
        log('  特性: 迭代加深 | 杀手走法 | 历史启发');
        log('  默认: 深度5层 | 思考8秒');
        log('  Ctrl+Shift+D = 开关');
        log('  Ctrl+Shift+M = 切换模式 (deep/hybrid/greedy)');
        log('  右下角 ⚙ = 调整参数');
        log('  点 🧠 = 一键启动挂机');
        log('═══════════════════════════════════════');

        // 自动启动 (可选)
        if (SETTINGS.autoStart) {
          log('💡 检测到游戏页面, 可直接点右下角 🧠 启动');
        }
      }
    }, 500);
  }

  // ================================================================
  // §15. 导出调试接口
  // ================================================================
  window.__DFS_DEBUG__ = {
    parseFromDOM,
    generateActions,
    simulateAction,
    evaluateState,
    iterativeDeepening,
    heuristicScore,
    getSettings: () => SETTINGS,
    getStats: () => searchStats,
    toggle,
    enabled: () => enabled
  };

  // 启动
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
