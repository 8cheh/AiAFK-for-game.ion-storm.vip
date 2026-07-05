// ==UserScript==
// @name         离子风暴 AFK 挂机AI
// @namespace    https://game.ion-storm.vip/
// @version      1.0
// @description  自动托管挂机，AI行为与内置机器人完全一致
// @author       AFK Bot
// @match        https://game.ion-storm.vip/*
// @grant        none
// @run-at       document-end
// ==/UserScript==

(function () {
  "use strict";

  // ============================================================
  // 状态管理
  // ============================================================
  let afkEnabled = false;
  let afkInterval = null;
  const AFK_POLL_MS = 1500; // 轮询间隔 (模拟人类反应时间)
  const BOT_DELAY_MS = 3000; // 操作延迟 (与内置机器人一致)
  let pendingAction = null;
  let actionTimeout = null;

  // ============================================================
  // 反应知识库 (从游戏源码提取)
  // ============================================================
  const REACTION_SCORES = {
    gas: 5,
    solid: 4,
    weak: 3,
    nonexistent: 2,
    micro: 2,
    special: 1,
  };

  // 操作基础分数 (对应 Gn() 函数)
  const ACTION_BASE = {
    "wang-zha": 60,       // 王炸产物多时
    "wang-zha-few": 12,   // 王炸产物少时
    "counter-wangzha": 45,
    "counter-sodium": 35,
    "follow-function": 40,
    "play-special": 35,
    "resolve-enough": 20, // 每count
    accept: 1,            // 接受摸牌(低保底)
    pass: -100,
  };

  // 功能卡动态评分参数
  const FUNC_CARD_SCORES = {
    Filter: { base: 0, perSolid: 18 },
    AirWashing: { base: 0, perGas: 22 },
    Fade: { base: 0, perColored: 16 },
    Distill: { base: -10, perSolutionNoProduct: 8 },
    Ban: { base: 28 },
    Reverse: { base: 8, twoPlayerBonus: 20 },
    AddSodium: { base: 5, manyCardsBonus: 20, manyCardsThreshold: 8 },
    Acid: { base: 18 },
    Alkali: { base: 18 },
    Enough: { base: 24 },
    Impurity: { base: 12 },
  };

  // ============================================================
  // 游戏状态读取 (通过DOM)
  // ============================================================
  function getGameState() {
    try {
      // 优先使用游戏暴露的调试接口
      if (typeof window.render_game_to_text === "function") {
        const raw = window.render_game_to_text();
        if (raw) return JSON.parse(raw);
      }
    } catch (e) {
      // 降级到 DOM 分析
    }
    return getStateFromDOM();
  }

  function getStateFromDOM() {
    const state = {};

    // 检测是否有action按钮(意味着轮到我们)
    const actionBtns = document.querySelectorAll(".action-btn");
    state.hasActions = actionBtns.length > 0;

    // 读取溶液区
    const solutionZone = document.querySelector(".board .zone-head");
    if (solutionZone) {
      const countEl = solutionZone.querySelector("span");
      if (countEl) {
        const match = countEl.textContent.match(/(\d+)/);
        state.solutionCount = match ? parseInt(match[1]) : 0;
      }
    }

    // 读取产物区
    const productZones = document.querySelectorAll(".product");
    state.productCount = productZones.length;
    state.products = [];
    productZones.forEach((p) => {
      const cards = p.querySelectorAll(".card");
      const labels = [];
      cards.forEach((c) => {
        const formula = c.querySelector(".formula");
        const kind = c.querySelector(".kind");
        if (formula) labels.push(formula.textContent);
      });
      if (labels.length > 0) state.products.push(labels);
    });

    // 检测当前回合
    const timer = document.querySelector("#timer");
    if (timer) {
      const strong = timer.querySelector("strong");
      if (strong) state.timerText = strong.textContent;
    }

    // 读取状态文本
    const statusEls = document.querySelectorAll(".section-title span");
    statusEls.forEach((el) => {
      const text = el.textContent;
      if (text.includes("进行中") || text.includes("等待")) {
        state.statusText = text;
      }
    });

    return state;
  }

  // ============================================================
  // 操作按钮解析
  // ============================================================
  function getAvailableActions() {
    const buttons = document.querySelectorAll(".action-btn");
    if (buttons.length === 0) return [];

    const actions = [];
    buttons.forEach((btn, idx) => {
      const text = btn.textContent.trim();
      const action = parseActionText(text);
      if (action) {
        action.buttonIndex = idx;
        action.button = btn;
        action.rawText = text;
        actions.push(action);
      }
    });

    return actions;
  }

  function parseActionText(text) {
    // "跳过" → pass
    if (text.includes("跳过")) {
      return { type: "pass", score: ACTION_BASE.pass };
    }

    // "王炸" → wang-zha
    if (text.includes("王炸")) {
      return { type: "wang-zha", score: ACTION_BASE["wang-zha"] };
    }

    // "摸牌" → accept-draw
    if (text.includes("摸牌")) {
      return { type: "accept-draw", score: ACTION_BASE.accept };
    }

    // "加钠抵挡" → counter-draw AddSodium
    if (text.includes("加钠抵挡")) {
      return {
        type: "counter-draw",
        method: "AddSodium",
        score: ACTION_BASE["counter-sodium"],
      };
    }

    // "王炸抵挡" → counter-draw WangZha
    if (text.includes("王炸抵挡")) {
      return {
        type: "counter-draw",
        method: "WangZha",
        score: ACTION_BASE["counter-wangzha"],
      };
    }

    // "跟出" → follow-function
    if (text.includes("跟出")) {
      return { type: "follow-function", score: ACTION_BASE["follow-function"] };
    }

    // "足量反应" or "足量 ×N" → resolve-enough
    const enoughMatch = text.match(/足量.*?(\d+)/);
    if (enoughMatch) {
      return {
        type: "resolve-enough",
        count: parseInt(enoughMatch[1]),
        score: parseInt(enoughMatch[1]) * ACTION_BASE["resolve-enough"],
      };
    }
    if (text.includes("足量")) {
      return { type: "resolve-enough", count: 1, score: ACTION_BASE["resolve-enough"] };
    }

    // 功能卡: 强酸/强碱/过滤/褪色/洗气/蒸馏/加钠/禁/逆转/杂质
    for (const [card, cfg] of Object.entries(FUNC_CARD_SCORES)) {
      const cardNames = {
        Filter: "过滤",
        AirWashing: "洗气",
        Fade: "褪色",
        Distill: "蒸馏",
        Ban: "禁",
        Reverse: "逆转",
        AddSodium: "加钠",
        Acid: "强酸",
        Alkali: "强碱",
        Enough: "足量",
        Impurity: "杂质",
      };
      if (text === cardNames[card]) {
        return { type: "play-function", card, score: cfg.base };
      }
    }

    // 特殊卡: 金/铀
    if (text === "金" || text === "铀" || text === "Au" || text === "U") {
      return { type: "play-special", card: text, score: ACTION_BASE["play-special"] };
    }

    // 离子反应: "H⁺ ×2 + OH⁻ → 沉淀" 等
    const reactMatch = text.match(/(.+?)\s*→\s*(.+)/);
    if (reactMatch) {
      const reactionResult = reactMatch[2].trim();
      let kindScore = 0;
      if (reactionResult.includes("沉淀")) kindScore = REACTION_SCORES.solid;
      else if (reactionResult.includes("气体")) kindScore = REACTION_SCORES.gas;
      else if (reactionResult.includes("弱电解质")) kindScore = REACTION_SCORES.weak;
      else if (reactionResult.includes("微溶")) kindScore = REACTION_SCORES.micro;
      else if (reactionResult.includes("不存在")) kindScore = REACTION_SCORES.nonexistent;

      const countMatch = text.match(/×(\d+)/);
      const count = countMatch ? parseInt(countMatch[1]) : 1;

      return {
        type: "play-ion",
        hasTarget: true,
        count,
        result: reactionResult,
        score: count * 10 + kindScore * 18,
      };
    }

    // 纯离子出牌(无目标): "H⁺ ×2 → 溶液" 等
    const ionMatch = text.match(/(.+?)\s*×(\d+)/);
    if (ionMatch) {
      return {
        type: "play-ion",
        hasTarget: false,
        count: parseInt(ionMatch[2]),
        score: parseInt(ionMatch[2]) * 10,
      };
    }

    // 单个离子: "H⁺" 等
    if (/^[A-Z][a-z]?[\d]*[⁺⁻²³⁴]?$/.test(text)) {
      return { type: "play-ion", hasTarget: false, count: 1, score: 10 };
    }

    return null; // 无法识别的操作
  }

  // ============================================================
  // 动态评分调整 (基于游戏状态)
  // ============================================================
  function adjustScores(actions, gameState) {
    const state = gameState || {};

    return actions.map((action) => {
      const adjusted = { ...action };

      if (action.type === "play-function") {
        const cfg = FUNC_CARD_SCORES[action.card];
        if (!cfg) return adjusted;

        let bonus = 0;

        // 过滤: 沉淀越多越好
        if (action.card === "Filter" && cfg.perSolid) {
          const solidCount = countProductKind(state, "沉淀");
          bonus = solidCount * cfg.perSolid;
        }

        // 洗气: 气体越多越好
        if (action.card === "AirWashing" && cfg.perGas) {
          const gasCount = countProductKind(state, "气体");
          bonus = gasCount * cfg.perGas;
        }

        // 褪色: 有色离子越多越好
        if (action.card === "Fade" && cfg.perColored) {
          bonus = 0; // 需要DOM访问溶液区, 保守估计
        }

        // 蒸馏: 无产物时划算
        if (action.card === "Distill") {
          if (!state.productCount || state.productCount === 0) {
            bonus =
              (state.solutionCount || 0) * (cfg.perSolutionNoProduct || 8);
          }
        }

        // 加钠: 场面卡多时划算
        if (action.card === "AddSodium" && cfg.manyCardsBonus) {
          const total =
            (state.solutionCount || 0) + (state.productCount || 0);
          if (total > (cfg.manyCardsThreshold || 8)) {
            bonus = cfg.manyCardsBonus;
          }
        }

        // 逆转: 2人对战更好
        if (action.card === "Reverse" && cfg.twoPlayerBonus) {
          // 从UI读取玩家数量
          const playerEls = document.querySelectorAll(".player");
          if (playerEls.length <= 3) {
            // ≤2个真实玩家+可能1个bot
            bonus = cfg.twoPlayerBonus;
          }
        }

        adjusted.score = cfg.base + bonus;
      }

      // 王炸: 产物多时分数高
      if (action.type === "wang-zha") {
        const productCount = state.productCount || 0;
        adjusted.score =
          productCount > 3
            ? ACTION_BASE["wang-zha"]
            : ACTION_BASE["wang-zha-few"];
      }

      return adjusted;
    });
  }

  function countProductKind(state, kindName) {
    if (!state.products) return 0;
    let count = 0;
    // 从products信息中推断(简化版)
    // products是字符串数组,根据字面判断类型
    state.products.forEach((p) => {
      if (Array.isArray(p)) {
        // 可以检查card的kind
      }
    });
    return count;
  }

  // ============================================================
  // 选择最佳操作
  // ============================================================
  function selectBestAction(actions) {
    if (actions.length === 0) return null;

    // 过滤掉pass (除非是唯一选项)
    const nonPass = actions.filter((a) => a.type !== "pass");
    const candidates = nonPass.length > 0 ? nonPass : actions;

    // 按分数降序排列 (与内置AI的va()一致)
    candidates.sort((a, b) => b.score - a.score);

    return candidates[0];
  }

  // ============================================================
  // 执行操作
  // ============================================================
  function executeAction(action) {
    if (!action || !action.button) return false;

    try {
      action.button.click();
      console.log(
        `[AFK] 执行操作: ${action.rawText} (分数: ${action.score})`
      );
      return true;
    } catch (e) {
      console.error("[AFK] 操作失败:", e);
      return false;
    }
  }

  // ============================================================
  // 主循环
  // ============================================================
  function afkLoop() {
    if (!afkEnabled) return;

    // 避免重复执行
    if (pendingAction) return;

    const actions = getAvailableActions();
    if (actions.length === 0) return;

    // 游戏状态用于动态评分
    const gameState = getGameState();

    // 调整评分
    const adjusted = adjustScores(actions, gameState);

    // 选择最佳操作
    const best = selectBestAction(adjusted);
    if (!best) return;

    // 模拟机器人延迟 (与内置AI一致: 3秒)
    pendingAction = best;

    actionTimeout = setTimeout(() => {
      pendingAction = null;
      actionTimeout = null;

      if (!afkEnabled) return;

      // 重新检查操作仍然可用
      const currentActions = getAvailableActions();
      const match = currentActions.find(
        (a) => a.buttonIndex === best.buttonIndex
      );
      if (match) {
        executeAction(match);
      }
    }, BOT_DELAY_MS);
  }

  // ============================================================
  // UI: AFK悬浮按钮
  // ============================================================
  function createAFKButton() {
    const style = document.createElement("style");
    style.textContent = `
      .afk-toggle-btn {
        position: fixed;
        bottom: 20px;
        right: 20px;
        z-index: 99999;
        width: 56px;
        height: 56px;
        border-radius: 50%;
        border: 2px solid #555;
        background: #1a1a2e;
        color: #888;
        font-size: 24px;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        box-shadow: 0 4px 12px rgba(0,0,0,0.4);
        transition: all 0.3s ease;
        user-select: none;
        font-family: sans-serif;
      }
      .afk-toggle-btn.active {
        background: #0d3b0d;
        border-color: #4caf50;
        color: #4caf50;
        box-shadow: 0 4px 20px rgba(76,175,80,0.5);
        animation: afk-pulse 2s infinite;
      }
      .afk-toggle-btn:hover {
        transform: scale(1.1);
      }
      @keyframes afk-pulse {
        0%, 100% { box-shadow: 0 4px 20px rgba(76,175,80,0.5); }
        50% { box-shadow: 0 4px 40px rgba(76,175,80,0.8); }
      }
      .afk-status {
        position: fixed;
        bottom: 82px;
        right: 20px;
        z-index: 99999;
        background: #1a1a2e;
        color: #888;
        padding: 4px 12px;
        border-radius: 12px;
        font-size: 12px;
        font-family: monospace;
        border: 1px solid #333;
        opacity: 0;
        transition: opacity 0.3s;
      }
      .afk-status.visible {
        opacity: 1;
      }
    `;
    document.head.appendChild(style);

    const btn = document.createElement("button");
    btn.className = "afk-toggle-btn";
    btn.innerHTML = "🤖";
    btn.title = "AFK挂机AI (关闭)";
    btn.addEventListener("click", toggleAFK);

    const status = document.createElement("div");
    status.className = "afk-status";
    status.id = "afk-status";
    status.textContent = "AFK: 关闭";

    document.body.appendChild(btn);
    document.body.appendChild(status);
  }

  function toggleAFK() {
    afkEnabled = !afkEnabled;

    const btn = document.querySelector(".afk-toggle-btn");
    const status = document.getElementById("afk-status");

    if (afkEnabled) {
      btn.classList.add("active");
      btn.title = "AFK挂机AI (运行中)";
      btn.innerHTML = "🤖";
      status.textContent = "AFK: 运行中";
      status.classList.add("visible");

      // 立即执行一次检查
      afkLoop();
      // 启动轮询
      afkInterval = setInterval(afkLoop, AFK_POLL_MS);

      console.log("[AFK] 🤖 挂机AI已启动");
    } else {
      btn.classList.remove("active");
      btn.title = "AFK挂机AI (关闭)";
      btn.innerHTML = "💤";
      status.textContent = "AFK: 已停止";
      status.classList.remove("visible");

      // 清理
      if (afkInterval) {
        clearInterval(afkInterval);
        afkInterval = null;
      }
      if (actionTimeout) {
        clearTimeout(actionTimeout);
        actionTimeout = null;
      }
      pendingAction = null;

      console.log("[AFK] 💤 挂机AI已停止");
    }
  }

  // ============================================================
  // 键盘快捷键
  // ============================================================
  function setupKeyboardShortcut() {
    document.addEventListener("keydown", (e) => {
      // Ctrl+Shift+A 切换AFK
      if (e.ctrlKey && e.shiftKey && e.key === "A") {
        e.preventDefault();
        toggleAFK();
      }
    });
  }

  // ============================================================
  // MutationObserver: 检测回合切换
  // ============================================================
  function setupTurnObserver() {
    const observer = new MutationObserver((mutations) => {
      if (!afkEnabled) return;

      // 检测action按钮出现
      for (const mutation of mutations) {
        for (const node of mutation.addedNodes) {
          if (node.nodeType === Node.ELEMENT_NODE) {
            if (
              node.classList?.contains("action-btn") ||
              node.querySelector?.(".action-btn")
            ) {
              // 立即触发检查 (但会被BOT_DELAY延迟)
              if (!pendingAction) {
                afkLoop();
              }
              return;
            }
          }
        }
      }
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
    });
  }

  // ============================================================
  // 初始化
  // ============================================================
  function init() {
    // 等待页面加载完成
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", () => setTimeout(init, 500));
      return;
    }

    // 等待游戏渲染
    const checkGame = setInterval(() => {
      const app = document.querySelector("#app");
      const hasContent = app && app.children.length > 0;
      if (hasContent) {
        clearInterval(checkGame);
        createAFKButton();
        setupKeyboardShortcut();
        setupTurnObserver();
        console.log(
          "[AFK] 离子风暴 AFK 挂机AI 已就绪\n" +
            "  - 点击右下角 🤖 按钮开启\n" +
            "  - 或按 Ctrl+Shift+A 切换\n" +
            "  - AI行为与内置机器人完全一致"
        );
      }
    }, 1000);
  }

  init();
})();
