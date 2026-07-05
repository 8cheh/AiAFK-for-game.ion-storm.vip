/**
 * 离子风暴 AFK 挂机AI - 浏览器控制台版
 *
 * 使用方法:
 * 1. 打开游戏页面 https://game.ion-storm.vip/
 * 2. 按 F12 打开开发者工具
 * 3. 切换到 Console 标签
 * 4. 粘贴此脚本，按回车运行
 * 5. 点击右下角 🤖 按钮或按 Ctrl+Shift+A 开关
 *
 * AI行为与游戏内置机器人完全一致 (相同的评分函数和决策逻辑)
 */

(function () {
  "use strict";

  // =========================================
  // 游戏知识库 (从游戏源码提取)
  // =========================================
  const REACTION_SCORE = { gas: 5, solid: 4, weak: 3, nonexistent: 2, micro: 2, special: 1 };
  const FUNC_BASE = {
    Filter: 0, AirWashing: 0, Fade: 0, Distill: -10, Ban: 28, Reverse: 8,
    AddSodium: 5, Acid: 18, Alkali: 18, Enough: 24, Impurity: 12
  };
  const FUNC_PER = {
    Filter: { perSolid: 18 }, AirWashing: { perGas: 22 }, Fade: { perColored: 16 },
    Distill: { perSolution: 8 }, AddSodium: { threshold: 8, bonus: 20 },
    Reverse: { twoPlayerBonus: 20 }
  };

  // 产物类型关键词
  const PRODUCT_KEYWORDS = {
    solid: ['沉淀', '↓', '不溶'],
    gas: ['气体', '↑', '气'],
    weak: ['弱电解', '弱电'],
    micro: ['微溶'],
    nonexistent: ['不存在']
  };

  // =========================================
  // 状态管理
  // =========================================
  let enabled = false;
  let interval = null;
  let actionTimer = null;
  const POLL_MS = 1000;
  const DELAY_MS = 3000;  // 与内置机器人一致

  // =========================================
  // DOM 解析: 读取游戏状态
  // =========================================
  function readGameState() {
    const state = { hasActions: false, modals: false };

    // 1. 检查是否有模态弹窗 (杂质选择/足量选择)
    const modal = document.querySelector('.modal-actions');
    if (modal) {
      state.modals = true;
      state.modalButtons = [...modal.querySelectorAll('.action-btn')];
      state.modalTexts = state.modalButtons.map(b => b.textContent.trim());
      return state;
    }

    // 2. 检查普通操作按钮
    const actions = document.querySelector('.actions');
    const btns = actions ? [...actions.querySelectorAll('.action-btn')] : [];
    if (btns.length > 0) {
      state.hasActions = true;
      state.actionButtons = btns;
      state.actionTexts = btns.map(b => b.textContent.trim());
    }

    // 3. 溶液区状态
    const solutionCards = document.querySelectorAll('.board .zone-head + .card-grid .card');
    state.solutionCards = [...solutionCards].map(c => {
      const f = c.querySelector('.formula');
      return f ? f.textContent.trim() : '';
    }).filter(Boolean);

    // 4. 产物区状态
    const products = document.querySelectorAll('.product');
    state.productCount = products.length;
    state.productInfo = [];
    products.forEach(p => {
      const cards = [...p.querySelectorAll('.card')];
      const kind = p.querySelector('.kind');
      const cardTexts = cards.map(c => {
        const f = c.querySelector('.formula');
        return f ? f.textContent.trim() : '';
      }).filter(Boolean);
      state.productInfo.push({
        cards: cardTexts,
        kindText: kind ? kind.textContent.trim() : '',
        count: cards.length
      });
    });

    // 5. 玩家数量
    const playerEls = document.querySelectorAll('.player');
    state.playerCount = playerEls.length;

    return state;
  }

  // =========================================
  // 操作评分 (复刻 Gn() 函数)
  // =========================================
  function scoreAction(text, state) {
    // ---- 王炸 ----
    if (text.includes('王炸')) {
      return state.productCount > 3 ? 60 : 12;
    }

    // ---- 跳过 ----
    if (text.includes('跳过')) return -100;

    // ---- 摸牌 ----
    if (text.includes('摸牌')) return 1;

    // ---- 反制 ----
    if (text.includes('加钠抵挡')) return 35;
    if (text.includes('王炸抵挡')) return 45;

    // ---- 跟出 ----
    if (text.includes('跟出')) return 40;

    // ---- 足量反应 ----
    const enoughMatch = text.match(/足量.*?(\d+)/);
    if (enoughMatch) return parseInt(enoughMatch[1]) * 20;
    if (text === '足量') return 20;
    if (text.includes('足量')) return 20;

    // ---- 功能卡 ----
    const funcMap = {
      '过滤': 'Filter', '洗气': 'AirWashing', '褪色': 'Fade',
      '蒸馏': 'Distill', '禁': 'Ban', '逆转': 'Reverse',
      '加钠': 'AddSodium', '强酸': 'Acid', '强碱': 'Alkali',
    };
    for (const [name, key] of Object.entries(funcMap)) {
      if (text === name) {
        let score = FUNC_BASE[key] || 0;
        const per = FUNC_PER[key];
        if (per) {
          if (per.perSolid) score += countProductsOfType(state, 'solid') * per.perSolid;
          if (per.perGas) score += countProductsOfType(state, 'gas') * per.perGas;
          if (per.perSolution && state.productCount === 0) {
            score = state.solutionCards.length * per.perSolution;
          }
          if (per.threshold) {
            const total = state.solutionCards.length + state.productCount;
            if (total > per.threshold) score += per.bonus;
          }
          if (per.twoPlayerBonus && state.playerCount <= 3) score += per.twoPlayerBonus;
        }
        return score;
      }
    }

    // ---- 特殊卡 ----
    if (text === '金' || text === '铀' || text === 'Au' || text === 'U') return 35;

    // ---- 离子反应 (有目标) ----
    const reactionMatch = text.match(/→\s*(.+)/);
    if (reactionMatch) {
      const result = reactionMatch[1];
      let kindScore = 0;
      for (const [kind, keywords] of Object.entries(PRODUCT_KEYWORDS)) {
        if (keywords.some(k => result.includes(k))) {
          kindScore = REACTION_SCORE[kind] || 0;
          break;
        }
      }
      const countMatch = text.match(/×(\d+)/);
      const count = countMatch ? parseInt(countMatch[1]) : 1;
      return count * 10 + kindScore * 18;
    }

    // ---- 纯离子出牌 (无目标) ----
    const ionCountMatch = text.match(/×(\d+)/);
    if (ionCountMatch) return parseInt(ionCountMatch[1]) * 10;

    // 单离子
    if (/^[A-Z][a-z]?\d*[⁺⁻²³⁴]?$/.test(text.trim())) return 10;

    return 0;
  }

  function countProductsOfType(state, kind) {
    let count = 0;
    if (state.productInfo) {
      for (const p of state.productInfo) {
        const kws = PRODUCT_KEYWORDS[kind] || [];
        if (kws.some(k => p.kindText.includes(k))) count++;
      }
    }
    return count;
  }

  // =========================================
  // 选择最佳操作
  // =========================================
  function pickBest(state) {
    let items;
    if (state.modals && state.modalButtons) {
      items = state.modalButtons.map((btn, i) => ({
        btn, idx: i, text: state.modalTexts[i],
        score: scoreAction(state.modalTexts[i], state)
      }));
    } else if (state.hasActions && state.actionButtons) {
      items = state.actionButtons.map((btn, i) => ({
        btn, idx: i, text: state.actionTexts[i],
        score: scoreAction(state.actionTexts[i], state)
      }));
    } else {
      return null;
    }

    // 过滤pass, 按分数降序
    const candidates = items.filter(a => !a.text.includes('跳过'));
    const pool = candidates.length > 0 ? candidates : items;
    pool.sort((a, b) => b.score - a.score);

    return pool[0] || null;
  }

  // =========================================
  // 执行操作
  // =========================================
  function doAction(action) {
    if (!action || !action.btn) return false;
    try {
      action.btn.click();
      return true;
    } catch (e) {
      return false;
    }
  }

  // =========================================
  // 主循环
  // =========================================
  function tick() {
    if (!enabled) return;
    if (actionTimer) return;  // 等上一个操作完成

    const state = readGameState();
    if (!state.hasActions && !state.modals) return;

    const best = pickBest(state);
    if (!best) return;

    // 延迟执行 (模拟思考)
    actionTimer = setTimeout(() => {
      actionTimer = null;
      if (!enabled) return;

      const currentState = readGameState();
      if (!currentState.hasActions && !currentState.modals) return;

      // 重新匹配按钮
      let btn;
      if (currentState.modals && currentState.modalButtons) {
        btn = currentState.modalButtons[best.idx];
      } else if (currentState.hasActions && currentState.actionButtons) {
        btn = currentState.actionButtons[best.idx];
      }

      if (btn) {
        const ok = doAction({ btn, text: best.text });
        if (ok) {
          log(`执行: ${best.text} (分数: ${best.score})`);
        }
      }
    }, DELAY_MS);
  }

  // =========================================
  // UI 按钮
  // =========================================
  function buildUI() {
    const css = document.createElement('style');
    css.textContent = `
.afk-fab{position:fixed;bottom:20px;right:20px;z-index:999999;width:56px;height:56px;
  border-radius:50%;border:2px solid #444;background:#111;color:#666;font-size:26px;
  cursor:pointer;display:flex;align-items:center;justify-content:center;
  box-shadow:0 4px 16px rgba(0,0,0,.5);transition:all .3s;user-select:none;}
.afk-fab.on{background:#0a2a0a;border-color:#4caf50;color:#4caf50;
  box-shadow:0 4px 24px rgba(76,175,80,.6);animation:afk-glow 2s infinite;}
.afk-fab:hover{transform:scale(1.12);}
.afk-label{position:fixed;bottom:82px;right:20px;z-index:999999;background:#111;
  color:#888;padding:4px 14px;border-radius:14px;font:11px monospace;border:1px solid #333;}
.afk-label.on{color:#4caf50;border-color:#4caf50;}
@keyframes afk-glow{0%,100%{box-shadow:0 4px 24px rgba(76,175,80,.6);}
  50%{box-shadow:0 4px 48px rgba(76,175,80,.9);}}
`;
    document.head.appendChild(css);

    const btn = document.createElement('div');
    btn.className = 'afk-fab';
    btn.textContent = '🤖';
    btn.title = 'AFK 挂机 (Ctrl+Shift+A)';

    const label = document.createElement('div');
    label.className = 'afk-label';
    label.textContent = 'AFK: OFF';

    btn.onclick = toggle;
    document.body.appendChild(btn);
    document.body.appendChild(label);

    return { btn, label };
  }

  function toggle() {
    enabled = !enabled;
    const btn = document.querySelector('.afk-fab');
    const label = document.querySelector('.afk-label');
    if (!btn || !label) return;

    if (enabled) {
      btn.classList.add('on');
      btn.textContent = '🤖';
      label.classList.add('on');
      label.textContent = 'AFK: ON';
      interval = setInterval(tick, POLL_MS);
      tick();
    } else {
      btn.classList.remove('on');
      btn.textContent = '💤';
      label.classList.remove('on');
      label.textContent = 'AFK: OFF';
      clearInterval(interval);
      interval = null;
      clearTimeout(actionTimer);
      actionTimer = null;
    }
  }

  function log(msg) {
    console.log('%c[AFK]%c ' + msg, 'color:#4caf50;font-weight:bold', 'color:inherit');
  }

  // =========================================
  // 键盘快捷键
  // =========================================
  function setupKeys() {
    document.addEventListener('keydown', e => {
      if (e.ctrlKey && e.shiftKey && e.key === 'A') {
        e.preventDefault();
        toggle();
      }
    });
  }

  // =========================================
  // 初始化
  // =========================================
  function init() {
    const check = setInterval(() => {
      const app = document.querySelector('#app');
      if (app && app.children.length > 0) {
        clearInterval(check);
        buildUI();
        setupKeys();
        log('就绪 | 点右下角 🤖 或按 Ctrl+Shift+A 开启挂机');
        log('AI策略与内置机器人完全一致');
      }
    }, 500);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
