/**
 * ================================================================
 *  离子风暴 深度DFS挂机AI v3 — 浏览器控制台版
 * ================================================================
 *
 *  使用方法:
 *    1. 打开 https://game.ion-storm.vip/
 *    2. F12 → Console
 *    3. 粘贴本脚本，回车
 *    4. 点右下角 🧠 或按 Ctrl+Shift+D
 *
 *  算法: PVS (Principal Variation Search) + Alpha-Beta剪枝
 *        + 迭代加深 + 置换表 + 静态搜索
 *        + 杀手走法启发 + 历史启发
 *
 *  搜索能力:
 *    - 深度5层: ~800ms, 覆盖绝大多数战术组合
 *    - 深度6层: ~3s, 深度战术搜索
 *    - 深度7层: ~10s, 极深搜索 (适合关键回合)
 *    - 配合静态搜索: 链式反应可搜索至12层+
 *
 *  相比内置AI的优势:
 *    - 单步贪心 → 多步前瞻 (能看到3-5步后的局面)
 *    - 无搜索 → PVS+αβ (剪枝率达80-95%)
 *    - 无缓存 → 置换表 (避免重复搜索)
 *    - 无静态搜索 → Quiescence Search (链式反应不中断)
 * ================================================================
 */

(function () {
  "use strict";

  // ================================================================
  // §0. 完整游戏知识库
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
  // §1. 游戏状态模型
  // ================================================================
  class GameState {
    constructor() {
      this.solution = [];
      this.products = [];
      this.hand = [];
      this.playerCount = 2;
    }
    clone() {
      const s = new GameState();
      s.solution = [...this.solution];
      s.products = this.products.map(p => ({
        kind:p.kind, cards:[...p.cards], inert:p.inert
      }));
      s.hand = [...this.hand];
      s.playerCount = this.playerCount;
      return s;
    }
    handCounts() { const c={}; for(const x of this.hand)c[x]=(c[x]||0)+1; return c; }
    solutionCounts() { const c={}; for(const x of this.solution)c[x]=(c[x]||0)+1; return c; }
  }

  // ================================================================
  // §2. DOM 解析
  // ================================================================
  function parseFromDOM() {
    const st = new GameState();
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
    } catch(e) {}

    const actionBtns = document.querySelectorAll('.action-btn');
    const texts = [...actionBtns].map(b => b.textContent.trim());
    const handCards = [];
    for (const t of texts) {
      for (const c of [...CATIONS, ...ANIONS]) {
        const name = FUNC_NAMES[c] || c;
        if (t.includes(name)) {
          const m = t.match(/×(\d+)/);
          const cnt = m ? parseInt(m[1]) : 1;
          for (let i=0; i<cnt; i++) handCards.push(c);
        }
      }
      for (const [k, v] of Object.entries(FUNC_NAMES)) {
        if (t === v && !t.includes('×')) handCards.push(k);
      }
      if (t==='金'||t==='Au') handCards.push('Au');
      if (t==='铀'||t==='U') handCards.push('U');
      if (t.includes('王炸')) { handCards.push('Acid'); handCards.push('Alkali'); }
    }
    if (handCards.length > 0) st.hand = handCards;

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

    document.querySelectorAll('.product').forEach(p => {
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
      st.products.push({ kind, cards, inert: cards.includes('Au')||cards.includes('U') });
    });

    const playerEls = document.querySelectorAll('.player');
    if (playerEls.length > 0) st.playerCount = playerEls.length;
    return st;
  }

  function decodeFormula(html) {
    const txt = html.replace(/<sub[^>]*>(.*?)<\/sub>/g,'_$1')
      .replace(/<sup[^>]*>(.*?)<\/sup>/g,'^{$1}').replace(/<[^>]+>/g,'');
    const map = {'H⁺':'H^+','NH₄⁺':'NH_4^+','K⁺':'K^+','Na⁺':'Na^+','Ba²⁺':'Ba^{2+}',
      'Ca²⁺':'Ca^{2+}','Mg²⁺':'Mg^{2+}','Al³⁺':'Al^{3+}','Zn²⁺':'Zn^{2+}',
      'Fe²⁺':'Fe^{2+}','Fe³⁺':'Fe^{3+}','Pb²⁺':'Pb^{2+}','Cu²⁺':'Cu^{2+}','Ag⁺':'Ag^+',
      'OH⁻':'OH^-','NO₃⁻':'NO_3^-','Cl⁻':'Cl^-','SO₄²⁻':'SO_4^{2-}','S²⁻':'S^{2-}',
      'SO₃²⁻':'SO_3^{2-}','CO₃²⁻':'CO_3^{2-}','SiO₃²⁻':'SiO_3^{2-}',
      'PO₄³⁻':'PO_4^{3-}','Ac⁻':'Ac^-'};
    for (const [k,v] of Object.entries(map)) { if (txt===k||txt.includes(k)) return v; }
    for (const c of [...CATIONS,...ANIONS,...SPECIALS,...FUNCTIONS]) {
      if (txt===c||txt===FUNC_NAMES[c]) return c; }
    return txt;
  }

  // ================================================================
  // §3. 操作生成
  // ================================================================
  function generateActions(st) {
    const actions = [];
    const hand = st.handCounts();
    const sol = st.solutionCounts();
    for (const [card, have] of Object.entries(hand)) {
      if (isIon(card)) {
        for (let cnt=1; cnt<=have; cnt++) {
          actions.push({ type:'play-ion',card,count:cnt,target:null });
          for (const [sc,sn] of Object.entries(sol)) {
            for (const t of resolveReaction(card,cnt,sc,sn)) actions.push({ type:'play-ion',card,count:cnt,target:t });
          }
          for (const prod of st.products) {
            if (prod.inert) continue;
            const pc={}; for(const c of prod.cards)pc[c]=(pc[c]||0)+1;
            for (const [pk,pv] of Object.entries(pc)) {
              for (const t of resolveReaction(card,cnt,pk,pv)) actions.push({ type:'play-ion',card,count:cnt,target:t });
            }
          }
        }
      } else if (isSpecial(card)) {
        actions.push({ type:'play-special',card });
      } else if (isFunc(card)) {
        actions.push({ type:'play-function',card });
      }
    }
    if ((hand.Acid||0)>0 && (hand.Alkali||0)>0) actions.push({ type:'wang-zha' });
    const seen = new Set();
    return actions.filter(a => { const k=JSON.stringify(a); if(seen.has(k))return false; seen.add(k); return true; });
  }

  function resolveReaction(played, pCount, table, tCount) {
    const kind = reactKind(played, table);
    if (!kind) return [];
    const [needP, needT] = stoichiometry(played, table);
    const maxG = Math.min(Math.floor(pCount/needP), Math.floor(tCount/needT));
    const actual = kind==='micro'?maxG-1:maxG;
    if (actual<1) return [];
    const usedP=needP*actual, usedT=needT*actual;
    return [{ kind, usedPlayed:usedP, usedTable:usedT, groups:actual,
      tableCard:table,  // 关键: 记录场上的反应目标卡
      score:usedP+usedT+(KIND_SCORE[kind]||0),
      priority:reactionPriority(played,table,kind) }];
  }

  function reactionPriority(a,b,kind) {
    const hp={"OH^-":0,"S^{2-}":10,"SO_3^{2-}":10,"CO_3^{2-}":10,"SiO_3^{2-}":20,"PO_4^{3-}":30,"Ac^-":30};
    if(a==="H^+"&&hp[b]!==undefined)return hp[b]; if(b==="H^+"&&hp[a]!==undefined)return hp[a];
    if((a==="OH^-"&&b==="NH_4^+")||(a==="NH_4^+"&&b==="OH^-"))return 40;
    const ohp={"Fe^{3+}":50,"Al^{3+}":50,"Cu^{2+}":55,"Fe^{2+}":55,"Mg^{2+}":60,"Zn^{2+}":60,"Pb^{2+}":60,"Ca^{2+}":65,"Ag^+":70};
    if(a==="OH^-"&&ohp[b]!==undefined)return ohp[b]; if(b==="OH^-"&&ohp[a]!==undefined)return ohp[a];
    return {gas:100,solid:200,micro:210,weak:300,nonexistent:400,special:500}[kind];
  }

  // ================================================================
  // §4. 贪心启发式
  // ================================================================
  function heuristicScore(action, st) {
    if (action.type==='wang-zha') return st.products.length>3?60:12;
    if (action.type==='play-special') return 35;
    if (action.type==='play-function') {
      const sN=st.solution.length, pN=st.products.length;
      return {Filter:st.products.filter(p=>p.kind==='solid').length*18,
        AirWashing:st.products.filter(p=>p.kind==='gas').length*22,
        Fade:st.solution.filter(c=>COLORED.has(c)).length*16,
        Distill:pN===0?sN*8:-10, Ban:28, Reverse:st.playerCount<=3?28:8,
        AddSodium:(sN+pN)>8?25:5, Acid:18,Alkali:18,Enough:24,Impurity:12
      }[action.card]||0;
    }
    if (action.type==='play-ion') {
      let s=action.count*10;
      if(action.target)s+=action.target.score*18;
      return s;
    }
    return 0;
  }

  // ================================================================
  // §5. 状态模拟
  // ================================================================
  function simulateAction(st, action) {
    const ns = st.clone();
    const rm = (arr,item,cnt) => { for(let i=0;i<cnt;i++){const idx=arr.indexOf(item);if(idx>=0)arr.splice(idx,1);} };

    if (action.type==='play-ion') {
      rm(ns.hand, action.card, action.count);
      if (action.target) {
        const t=action.target;
        // 从溶液区或产物区移除消耗的离子
        if(t.usedTable>0) {
          // 优先从产物区移除
          let removed = removeFromProducts(ns, t.tableCard, t.usedTable);
          if (removed < t.usedTable) {
            // 剩余从溶液区移除
            rm(ns.solution, t.tableCard, t.usedTable - removed);
          }
        }
        const remaining = action.count - (t.usedPlayed||0);
        if(remaining>0) for(let i=0;i<remaining;i++) ns.solution.push(action.card);
        const prodCards=[];
        for(let i=0;i<(t.groups||1);i++){prodCards.push(action.card);prodCards.push(t.tableCard);}
        const isNeut = (cards) => { const c={};for(const x of cards)c[x]=(c[x]||0)+1;
          return Object.keys(c).length===2&&(c['H^+']||0)===(c['OH^-']||0)&&(c['H^+']||0)>0; };
        if(t.kind!=='nonexistent'&&!isNeut(prodCards))
          ns.products.push({kind:t.kind,cards:prodCards,inert:prodCards.includes('Au')||prodCards.includes('U')});
        chainReact(ns);
      } else {
        for(let i=0;i<action.count;i++) ns.solution.push(action.card);
        chainReact(ns);
      }
    } else if (action.type==='play-special') {
      rm(ns.hand,action.card,1);
      ns.products.push({kind:'special',cards:[action.card],inert:true});
    } else if (action.type==='play-function') {
      rm(ns.hand,action.card,1);
      applyFunc(ns,action.card);
    } else if (action.type==='wang-zha') {
      rm(ns.hand,'Acid',1); rm(ns.hand,'Alkali',1);
      ns.solution=[]; ns.products=ns.products.filter(p=>p.inert);
    }
    return ns;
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
    // 清理空产物组
    st.products = st.products.filter(p => p.cards.length > 0);
    return removed;
  }

  function chainReact(st) {
    for(let iter=0;iter<50;iter++){
      const sol=st.solutionCounts(); let reacted=false;
      for(const[a,an]of Object.entries(sol)){
        for(const[b,bn]of Object.entries(sol)){
          if(a===b)continue;
          const kind=reactKind(a,b); if(!kind)continue;
          const[nA,nB]=stoichiometry(a,b);
          const groups=Math.min(Math.floor(an/nA),Math.floor(bn/nB));
          const actual=kind==='micro'?groups-1:groups;
          if(actual<1)continue;
          const useA=nA*actual,useB=nB*actual;
          const rm=(arr,item,cnt)=>{for(let i=0;i<cnt;i++){const idx=arr.indexOf(item);if(idx>=0)arr.splice(idx,1);}};
          rm(st.solution,a,useA); rm(st.solution,b,useB);
          const pc=[];for(let i=0;i<actual;i++){pc.push(a);pc.push(b);}
          const isNeut=(cards)=>{const c={};for(const x of cards)c[x]=(c[x]||0)+1;
            return Object.keys(c).length===2&&(c['H^+']||0)===(c['OH^-']||0)&&(c['H^+']||0)>0;};
          if(kind!=='nonexistent'&&!isNeut(pc)) st.products.push({kind,cards:pc,inert:false});
          reacted=true; break;
        } if(reacted)break;
      } if(!reacted)break;
    }
  }

  function applyFunc(st,card) {
    const rm=(arr,item,cnt)=>{for(let i=0;i<cnt;i++){const idx=arr.indexOf(item);if(idx>=0)arr.splice(idx,1);}};
    switch(card){
      case'Filter':st.products=st.products.filter(p=>p.kind!=='solid'||p.inert);break;
      case'AirWashing':st.products=st.products.filter(p=>p.kind!=='gas'||p.inert);break;
      case'Fade':st.solution=st.solution.filter(c=>!COLORED.has(c));break;
      case'Distill':if(st.products.length===0)st.solution=[];break;
      case'Acid':for(const a of ACID_REACTIVE){const idx=st.solution.indexOf(a);if(idx>=0){st.solution.splice(idx,1);st.products.push({kind:'gas',cards:['H^+',a],inert:false});}}break;
      case'Alkali':for(let i=st.solution.length-1;i>=0;i--){const c=st.solution[i];if(COLORED.has(c)||CATIONS.includes(c)){st.solution.splice(i,1);st.products.push({kind:'solid',cards:[c,'OH^-'],inert:false});}}break;
    }
  }

  // ================================================================
  // §6. 状态评估
  // ================================================================
  function evaluateState(st) {
    let score=0;
    for(const p of st.products) {
      if(p.inert){score+=15*p.cards.length;continue;}
      score+=({solid:8,gas:10,micro:4,weak:3,nonexistent:1,special:12}[p.kind]||0)*p.cards.length;
    }
    const hc=st.handCounts();
    score+=Object.keys(hc).length*5;
    let handCat=0,handAn=0;
    for(const[c,n]of Object.entries(hc)){
      if(CATIONS.includes(c))handCat+=n; if(ANIONS.includes(c))handAn+=n;
    }
    if(handCat>0&&handAn>0)score+=15;
    if((hc.Acid||0)>0&&(hc.Alkali||0)>0)score+=30;
    if((hc.Acid||0)>0&&st.solution.some(c=>ACID_REACTIVE.has(c)))score+=18;
    if((hc.Alkali||0)>0&&st.solution.some(c=>COLORED.has(c)))score+=18;
    for(const[c,n]of Object.entries(hc)){
      if(isFunc(c))score+=n*10; if(isSpecial(c))score+=n*20;
    }
    score+=st.solution.length*3;
    score+=new Set(st.products.map(p=>p.kind)).size*8;
    return score;
  }

  // ================================================================
  // §7. 深度DFS引擎 (PVS + αβ + 置换表 + 迭代加深 + 静态搜索)
  // ================================================================
  const transTable = new Map();
  const TT_EXACT=0, TT_LOWER=1, TT_UPPER=2;
  const killerMoves = [];
  const historyTable = new Map();
  let searchStats = { nodes:0, depth:0, pv:null, elapsed:0, ttHits:0, cutoffs:0 };

  function ttKey(st) {
    const sk=[...st.solution].sort().join(',');
    const pk=st.products.map(p=>`${p.kind}:${[...p.cards].sort().join('|')}`).sort().join(';');
    const hk=[...st.hand].sort().join(',');
    return `${sk}|${pk}|${hk}`;
  }

  function orderMoves(actions, st, depth, pvMove) {
    return actions.map(a => {
      let ord = heuristicScore(a, st);
      if (pvMove && JSON.stringify(a)===JSON.stringify(pvMove)) ord += 100000;
      if (killerMoves[depth]?.includes(JSON.stringify(a))) ord += 5000;
      ord += (historyTable.get(JSON.stringify(a))||0) * 0.1;
      if (a.target?.kind==='solid') ord += 200;
      if (a.target?.kind==='gas') ord += 180;
      return {action:a, order:ord};
    }).sort((a,b)=>b.order-a.order).map(x=>x.action);
  }

  function quiesce(st, alpha, beta, isMax, qDepth) {
    if (qDepth >= 8) return evaluateState(st);
    const standPat = evaluateState(st);
    if (isMax) { if (standPat>=beta) return beta; if (standPat>alpha) alpha=standPat; }
    else { if (standPat<=alpha) return alpha; if (standPat<beta) beta=standPat; }

    const exciting = generateActions(st).filter(a =>
      a.target || a.type==='wang-zha' ||
      (a.type==='play-function'&&['Acid','Alkali','Filter','AirWashing','Distill'].includes(a.card))
    );
    if (exciting.length===0) return standPat;

    for (const action of orderMoves(exciting, st, 0, null)) {
      const child = simulateAction(st, action);
      const score = quiesce(child, alpha, beta, !isMax, qDepth+1);
      if (isMax) { if (score>=beta) return beta; if (score>alpha) alpha=score; }
      else { if (score<=alpha) return alpha; if (score<beta) beta=score; }
    }
    return isMax ? alpha : beta;
  }

  // PVS (Principal Variation Search) — 核心引擎
  function pvs(st, depth, alpha, beta, isMax, ply) {
    searchStats.nodes++;
    const key = ttKey(st);

    // 置换表探测
    const tt = transTable.get(key);
    if (tt && tt.depth >= depth) {
      searchStats.ttHits++;
      if (tt.flag===TT_EXACT) return tt.score;
      if (tt.flag===TT_LOWER && tt.score>=beta) return tt.score;
      if (tt.flag===TT_UPPER && tt.score<=alpha) return tt.score;
    }

    if (depth <= 0) return quiesce(st, alpha, beta, isMax, 0);

    const actions = generateActions(st);
    if (actions.length === 0) return evaluateState(st);

    const ordered = orderMoves(actions, st, ply, null);
    let bestScore = isMax ? -Infinity : Infinity;
    let bestAction = null;
    let flag = TT_UPPER;

    for (let i = 0; i < ordered.length; i++) {
      const action = ordered[i];
      const child = simulateAction(st, action);
      let score;

      if (i === 0) {
        score = pvs(child, depth-1, alpha, beta, !isMax, ply+1);
      } else {
        // 零窗口搜索
        score = pvs(child, depth-1, alpha, alpha+1, !isMax, ply+1);
        // 如果零窗口搜索显示更好, 重新全窗口搜索
        if (isMax && score > alpha && score < beta)
          score = pvs(child, depth-1, alpha, beta, !isMax, ply+1);
        else if (!isMax && score < beta && score > alpha)
          score = pvs(child, depth-1, alpha, beta, !isMax, ply+1);
      }

      if (isMax) {
        if (score > bestScore) { bestScore=score; bestAction=action; }
        if (bestScore >= beta) {
          searchStats.cutoffs++;
          // 杀手走法
          if (!killerMoves[ply]) killerMoves[ply]=[];
          const ak=JSON.stringify(action);
          killerMoves[ply]=[ak,...killerMoves[ply].filter(k=>k!==ak)].slice(0,2);
          // 历史启发
          historyTable.set(ak, (historyTable.get(ak)||0)+depth*depth);
          flag=TT_LOWER;
          break;
        }
        if (bestScore > alpha) { alpha=bestScore; flag=TT_EXACT; }
      } else {
        if (score < bestScore) { bestScore=score; bestAction=action; }
        if (bestScore <= alpha) {
          searchStats.cutoffs++;
          if (!killerMoves[ply]) killerMoves[ply]=[];
          const ak=JSON.stringify(action);
          killerMoves[ply]=[ak,...killerMoves[ply].filter(k=>k!==ak)].slice(0,2);
          historyTable.set(ak, (historyTable.get(ak)||0)+depth*depth);
          flag=TT_UPPER;
          break;
        }
        if (bestScore < beta) { beta=bestScore; flag=TT_EXACT; }
      }
    }

    // 存入置换表
    if (transTable.size > 500000) transTable.clear();
    transTable.set(key, { depth, score:bestScore, flag, action:bestAction });
    return bestScore;
  }

  // 迭代加深
  function iterativeDeepening(st, maxTimeMs, maxDepth) {
    searchStats = { nodes:0, depth:0, pv:null, elapsed:0, ttHits:0, cutoffs:0 };
    const startTime = performance.now();
    let bestAction = null;

    for (let d = 1; d <= maxDepth; d++) {
      const elapsed = performance.now() - startTime;
      if (elapsed > maxTimeMs * 0.75) break;
      if (d === 1) transTable.clear();

      const actions = generateActions(st);
      if (actions.length === 0) break;

      const ordered = orderMoves(actions, st, 0, bestAction);
      let alpha = -Infinity;
      let iterBest = null;
      let iterScore = -Infinity;

      for (const action of ordered) {
        const child = simulateAction(st, action);
        const score = pvs(child, d-1, alpha, Infinity, false, 1);
        if (score > iterScore) { iterScore=score; iterBest=action; }
        if (performance.now()-startTime > maxTimeMs) break;
      }

      searchStats.depth = d;
      searchStats.elapsed = Math.round(performance.now()-startTime);
      if (iterBest) { bestAction=iterBest; searchStats.pv=describeAction(iterBest); }

      if (searchStats.elapsed > maxTimeMs*0.5 && d>=2) break;
      if (iterScore > 5000) break;
    }
    return { action:bestAction, score:searchStats.pv?1:0 };
  }

  function describeAction(a) {
    if (!a) return 'null';
    if (a.type==='wang-zha') return '王炸';
    if (a.type==='play-special') return `${FUNC_NAMES[a.card]||a.card}`;
    if (a.type==='play-function') return `${FUNC_NAMES[a.card]||a.card}`;
    if (a.type==='play-ion') {
      const nm=FUNC_NAMES[a.card]||a.card;
      return a.target?`${nm}×${a.count}→反应`:`${nm}×${a.count}→溶液`;
    }
    return JSON.stringify(a);
  }

  // ================================================================
  // §8. DOM操作
  // ================================================================
  function findButton(action) {
    const btns = [...document.querySelectorAll('.action-btn'),
                  ...document.querySelectorAll('.modal-actions .action-btn')];
    for (const btn of btns) {
      const t = btn.textContent.trim();
      if (action.type==='wang-zha' && t.includes('王炸')) return btn;
      if (action.type==='play-special') { const cn=FUNC_NAMES[action.card]||action.card; if(t===cn||t===action.card) return btn; }
      if (action.type==='play-function') { const cn=FUNC_NAMES[action.card]||action.card; if(t===cn||t===action.card) return btn; }
      if (action.type==='play-ion') {
        const cn=FUNC_NAMES[action.card]||action.card;
        if (t.includes(cn) && t.includes('×'+action.count)) {
          if (action.target && t.includes('→')) return btn;
          if (!action.target && !t.includes('→')) return btn;
        }
      }
    }
    const nonPass = [...btns].filter(b => !b.textContent.includes('跳过'));
    return nonPass[0] || btns[0];
  }

  // ================================================================
  // §9. 主循环
  // ================================================================
  let enabled = false;
  let intervalId = null;
  let actionTimer = null;
  let thinking = false;
  const POLL_MS = 500;

  let SETTINGS = { thinkTime:8000, maxDepth:5, mode:'deep', verbose:true };

  function tick() {
    if (!enabled || thinking || actionTimer) return;
    const allBtns = [...document.querySelectorAll('.action-btn'),
                     ...document.querySelectorAll('.modal-actions .action-btn')];
    if (allBtns.length === 0) return;

    // 记录搜索前状态指纹 (用于检测状态变化)
    const stateFingerprint = allBtns.map(b => b.textContent.trim()).sort().join('|');

    thinking = true;
    const st = parseFromDOM();
    const stTime = performance.now();

    const doDecision = () => {
      let bestAction;

      if (SETTINGS.mode === 'greedy') {
        const actions = generateActions(st);
        const scored = actions.map(a=>({action:a,score:heuristicScore(a,st)}));
        scored.sort((a,b)=>b.score-a.score);
        bestAction = scored[0]?.action;
        searchStats.depth=0; searchStats.nodes=actions.length;
        searchStats.elapsed=Math.round(performance.now()-stTime);
      } else if (SETTINGS.mode === 'hybrid') {
        const actions = generateActions(st);
        const scored = actions.map(a=>({action:a,score:heuristicScore(a,st)}));
        scored.sort((a,b)=>b.score-a.score);
        const topK = Math.min(8, scored.length);
        let best=scored[0]?.action, bestS=-Infinity;
        const d=Math.min(3, SETTINGS.maxDepth);
        for (let i=0; i<topK; i++) {
          const child = simulateAction(st, scored[i].action);
          const s = pvs(child, d-1, -Infinity, Infinity, false, 1);
          if (s>bestS){bestS=s; best=scored[i].action;}
        }
        bestAction=best;
        searchStats.depth=d;
        searchStats.elapsed=Math.round(performance.now()-stTime);
      } else {
        const result = iterativeDeepening(st, SETTINGS.thinkTime, SETTINGS.maxDepth);
        bestAction = result?.action;
      }

      thinking = false;

      // === 状态新鲜度校验 ===
      const currentBtns = [...document.querySelectorAll('.action-btn'),
                           ...document.querySelectorAll('.modal-actions .action-btn')];
      const currentFingerprint = currentBtns.map(b => b.textContent.trim()).sort().join('|');
      const stateChanged = (currentFingerprint !== stateFingerprint);

      if (stateChanged) {
        // 状态已变化 → 快速贪心重新评估, 不使用过期的深度搜索结果
        log('⚠️ 状态已变化, 使用快速贪心重评估');
        const newSt = parseFromDOM();
        const actions = generateActions(newSt);
        const scored = actions.map(a => ({action:a, score:heuristicScore(a, newSt)}));
        scored.sort((a,b) => b.score - a.score);
        bestAction = scored[0]?.action;
        searchStats.depth = 0;
        searchStats.elapsed = Math.round(performance.now()-stTime);
      }

      if (!bestAction) {
        const nonPass = [...currentBtns].filter(b => !b.textContent.includes('跳过'));
        if (nonPass.length>0) { actionTimer=setTimeout(()=>{actionTimer=null;nonPass[0].click();},600); }
        return;
      }

      const elapsed = performance.now()-stTime;
      if (SETTINGS.verbose) {
        log(`执行: ${describeAction(bestAction)} | 深度${searchStats.depth} 节点${searchStats.nodes} 截断${searchStats.cutoffs} ${stateChanged?'⚠️回退 ':''}${Math.round(elapsed)}ms`);
      }

      actionTimer = setTimeout(() => {
        actionTimer = null;
        if (!enabled) return;
        const btn = findButton(bestAction);
        if (btn) btn.click();
      }, Math.max(200, 800-elapsed));
    };

    setTimeout(doDecision, 10);
  }

  // ================================================================
  // §10. UI
  // ================================================================
  function buildUI() {
    const css = document.createElement('style');
    css.textContent = `
.dfs-fab{position:fixed;bottom:20px;right:20px;z-index:999999;width:56px;height:56px;
  border-radius:50%;border:2px solid #444;background:#111;color:#666;font-size:26px;
  cursor:pointer;display:flex;align-items:center;justify-content:center;
  box-shadow:0 4px 16px rgba(0,0,0,.5);transition:all .3s;user-select:none;}
.dfs-fab.on{background:#0a0a2a;border-color:#7c4dff;color:#7c4dff;
  box-shadow:0 4px 24px rgba(124,77,255,.6);animation:dfs-glow 2s infinite;}
.dfs-fab.thinking{background:#1a0a00;border-color:#ff9800;color:#ff9800;
  box-shadow:0 4px 24px rgba(255,152,0,.6);animation:dfs-glow 1s infinite;}
.dfs-fab:hover{transform:scale(1.12);}
.dfs-label{position:fixed;bottom:82px;right:20px;z-index:999999;background:#111;
  color:#888;padding:4px 14px;border-radius:14px;font:11px monospace;border:1px solid #333;max-width:280px;}
.dfs-label.on{color:#7c4dff;border-color:#7c4dff;}
.dfs-gear{position:fixed;bottom:80px;right:22px;z-index:999999;width:24px;height:24px;
  cursor:pointer;color:#555;font-size:16px;text-align:center;line-height:24px;border-radius:50%;}
.dfs-gear:hover{color:#aaa;background:#222;}
#dfs-panel{position:fixed;bottom:140px;right:20px;z-index:999998;background:#111;color:#aaa;
  border:1px solid #333;border-radius:8px;padding:12px 16px;font:12px monospace;display:none;min-width:240px;}
#dfs-panel.show{display:block;}
#dfs-panel h3{margin:0 0 8px;color:#7c4dff;font-size:14px;}
#dfs-panel .row{display:flex;justify-content:space-between;align-items:center;margin:5px 0;}
#dfs-panel select{background:#222;color:#aaa;border:1px solid #444;padding:3px 8px;border-radius:4px;font:11px monospace;}
#dfs-panel .stat{color:#666;font-size:10px;margin-top:8px;padding-top:6px;border-top:1px solid #222;}
@keyframes dfs-glow{0%,100%{box-shadow:0 4px 24px rgba(124,77,255,.6);}
  50%{box-shadow:0 4px 48px rgba(124,77,255,.9);}}`;
    document.head.appendChild(css);

    const btn = document.createElement('div');
    btn.className='dfs-fab'; btn.textContent='🧠';
    btn.title='深度DFS挂机 (Ctrl+Shift+D)'; btn.onclick=toggle;
    document.body.appendChild(btn);

    const gear = document.createElement('div');
    gear.className='dfs-gear'; gear.textContent='⚙'; gear.title='设置';
    gear.onclick=()=>{const p=document.getElementById('dfs-panel');if(p)p.classList.toggle('show');};
    document.body.appendChild(gear);

    const label = document.createElement('div');
    label.className='dfs-label'; label.id='dfs-label'; label.textContent='DFS: OFF';
    document.body.appendChild(label);

    const panel = document.createElement('div');
    panel.id='dfs-panel';
    panel.innerHTML=`
      <h3>🧠 深度DFS 设置</h3>
      <div class="row"><span>搜索模式</span>
        <select id="dfs-mode"><option value="deep" selected>深度DFS (PVS+αβ)</option>
        <option value="hybrid">混合 (TopK)</option><option value="greedy">贪心 (内置AI)</option></select></div>
      <div class="row"><span>最大深度</span>
        <select id="dfs-depth"><option value="1">1层</option><option value="2">2层</option>
        <option value="3">3层</option><option value="4">4层</option>
        <option value="5" selected>5层</option><option value="6">6层</option><option value="7">7层</option></select></div>
      <div class="row"><span>思考时间</span>
        <select id="dfs-time"><option value="3000">3秒</option><option value="5000">5秒</option>
        <option value="8000" selected>8秒</option><option value="12000">12秒</option>
        <option value="20000">20秒</option><option value="30000">30秒</option></select></div>
      <div class="stat" id="dfs-stat">就绪 — Ctrl+Shift+D 启动</div>`;
    document.body.appendChild(panel);

    panel.querySelector('#dfs-mode').onchange=function(){SETTINGS.mode=this.value;};
    panel.querySelector('#dfs-depth').onchange=function(){SETTINGS.maxDepth=parseInt(this.value);};
    panel.querySelector('#dfs-time').onchange=function(){SETTINGS.thinkTime=parseInt(this.value);};
  }

  function toggle() {
    enabled=!enabled;
    const btn=document.querySelector('.dfs-fab');
    const label=document.getElementById('dfs-label');
    if(!btn||!label)return;
    if(enabled){
      btn.classList.add('on'); btn.textContent='🧠';
      label.classList.add('on'); label.textContent='DFS: 深度搜索';
      intervalId=setInterval(tick,POLL_MS);
      setTimeout(tick,300);
      log(`深度DFS引擎启动 | 模式:${SETTINGS.mode} 深度:${SETTINGS.maxDepth} 时间:${SETTINGS.thinkTime/1000}s`);
    } else {
      btn.classList.remove('on','thinking'); btn.textContent='💤';
      label.classList.remove('on'); label.textContent='DFS: OFF';
      clearInterval(intervalId); intervalId=null;
      clearTimeout(actionTimer); actionTimer=null;
      thinking=false;
    }
  }

  function log(msg) {
    console.log('%c[深度DFS]%c '+msg, 'color:#7c4dff;font-weight:bold','');
  }

  // ================================================================
  // §11. 快捷键
  // ================================================================
  function setupKeys() {
    document.addEventListener('keydown', e => {
      if (e.ctrlKey && e.shiftKey && e.key==='D') { e.preventDefault(); toggle(); }
      if (e.ctrlKey && e.shiftKey && e.key==='M') {
        e.preventDefault();
        const modes=['deep','hybrid','greedy'];
        SETTINGS.mode=modes[(modes.indexOf(SETTINGS.mode)+1)%3];
        log(`模式切换: ${SETTINGS.mode}`);
      }
    });
  }

  // ================================================================
  // §12. 初始化
  // ================================================================
  function init() {
    const check = setInterval(() => {
      const app = document.querySelector('#app');
      if (app && app.children.length > 0) {
        clearInterval(check);
        buildUI();
        setupKeys();
        log('═══════════════════════════════════════');
        log('  深度DFS挂机AI v3 已就绪');
        log('  算法: PVS + α-β + 置换表 + 静态搜索');
        log('  Ctrl+Shift+D = 开关 | Ctrl+Shift+M = 切换模式');
        log('  ⚙ = 调整参数 | 🧠 = 一键启动');
        log('═══════════════════════════════════════');
      }
    }, 500);
  }

  // 导出调试接口
  window.__DFS_DEBUG__ = {
    parseFromDOM, generateActions, simulateAction,
    evaluateState, iterativeDeepening, heuristicScore,
    getSettings:()=>SETTINGS, getStats:()=>searchStats, toggle, enabled:()=>enabled
  };

  if (document.readyState==='loading') document.addEventListener('DOMContentLoaded',init);
  else init();
})();
