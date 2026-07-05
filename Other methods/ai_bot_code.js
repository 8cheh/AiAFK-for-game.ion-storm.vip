/**
 * ============================================================
 * 离子风暴 (Ion Storm) — AI/机器人 核心代码提取
 * 来源: https://game.ion-storm.vip/assets/index-ChBG-6Pq.js
 * 提取日期: 2026-07-05
 * ============================================================
 *
 * 游戏AI架构概述:
 * - 机器人(Bot)在本地游戏中由前端直接驱动
 * - 联机游戏中，bot动作通过 /api/rooms/:code/action 提交
 * - AI使用评分函数(Gn)对每个合法操作打分，选最高分执行
 * - 没有使用机器学习，是一个基于规则的启发式AI
 */

// ============================================================
// 1. 核心AI决策函数 va() - 机器人动作选择器
// ============================================================

/**
 * 为指定玩家生成最佳AI操作
 * @param {Object} e - 游戏状态对象 (game state)
 * @param {string} t - 玩家ID
 * @returns {Object} 评分最高的操作(action)
 *
 * 策略:
 * 1. 获取当前玩家的所有合法操作 fn(e, t)
 * 2. 过滤掉"pass"(跳过)操作
 * 3. 用Gn()评分函数对每个操作打分
 * 4. 按分数降序排列，返回最高分操作
 */

// 原始代码:
function va(e, t) {
  const n = fn(e, t).filter(i => i.type !== "pass");
  if (n.length === 0) throw new Error("AI 当前没有可执行的合法操作");
  return n.sort((i, o) => Gn(e, o) - Gn(e, i))[0];
}


// ============================================================
// 2. 操作评分函数 Gn() - AI的"大脑"
// ============================================================

/**
 * 对每个可能的操作进行评分
 * @param {Object} e - 游戏状态
 * @param {Object} t - 待评分的操作
 * @returns {number} 分数 (越高越好)
 */

// 原始代码:
function Gn(e, t) {
  // 打出离子卡: 基础分 = 数量*10 + 目标分数*18
  if (t.type === "play-ion") {
    const o = t.targetId
      ? we(e, t.card, t.count).find(a => a.id === t.targetId)
      : void 0;
    return t.count * 10 + ((o == null ? void 0 : o.score) ?? 0) * 18;
  }

  // 打出特殊卡(金/铀): 固定35分
  if (t.type === "play-special") return 35;

  // 足量反应: 数量*20
  if (t.type === "resolve-enough") return t.count * 20;

  // 杂质反应: 根据目标分数
  if (t.type === "resolve-impurity") {
    return ((n = e.pendingChoice) == null ? void 0 : n.kind) !== "impurity-reaction"
      ? 0
      : ((i = we(e, e.pendingChoice.card, 1)
          .find(o => o.id === t.targetId)) == null
          ? void 0
          : i.score) ?? 0;
  }

  // 跟出功能卡: 40分
  if (t.type === "follow-function") return 40;

  // 反制摸牌: 王炸45, 加钠35
  if (t.type === "counter-draw") return t.method === "WangZha" ? 45 : 35;

  // 接受摸牌: 1分(低保底)
  if (t.type === "accept-draw") return 1;

  // 王炸(强酸+强碱): 产物>3组时60分, 否则12分
  if (t.type === "wang-zha") return e.zones.products.length > 3 ? 60 : 12;

  // 功能卡: 根据游戏状态动态评分
  if (t.type === "play-function") {
    const o = e.zones.products.filter(c => c.kind === "solid").length;  // 沉淀数量
    const a = e.zones.products.filter(c => c.kind === "gas").length;    // 气体数量
    const r = e.zones.solution.filter(
      c => c === "Fe^{2+}" || c === "Fe^{3+}" || c === "Cu^{2+}"
    ).length;  // 有色离子数量

    return {
      Filter:     o * 18,      // 过滤: 沉淀越多越好
      AirWashing: a * 22,      // 洗气: 气体越多越好
      Fade:       r * 16,      // 褪色: 有色离子越多越好
      Distill:    e.zones.products.length === 0
                    ? e.zones.solution.length * 8  // 无产物时蒸馏: 溶液越多越好
                    : -10,                         // 有产物时不划算
      Ban:        28,          // 禁: 固定28分
      Reverse:    e.players.length === 2 ? 28 : 8, // 逆转: 2人对战更好
      AddSodium:  e.zones.products.length + e.zones.solution.length > 8
                    ? 25 : 5,  // 加钠: 场面卡多时划算
      Acid:       18,          // 强酸: 固定18分
      Alkali:     18,          // 强碱: 固定18分
      Enough:     24,          // 足量: 固定24分
      Impurity:   12           // 杂质: 固定12分
    }[t.card] ?? 0;
  }

  return -100;  // 未知操作: 最低分
}


// ============================================================
// 3. 合法操作生成器 fn() - 列出所有可执行操作
// ============================================================

/**
 * 为指定玩家生成所有合法操作列表
 * AI从这个列表中选择最优操作
 */

// 原始代码:
function fn(e, t = I(e).id) {
  if (e.status !== "playing") return [];
  const n = e.players.find(a => a.id === t);
  if (!n || n.id !== I(e).id) return [];
  const i = [];
  const o = B(n.hand);  // 手牌计数: {卡名: 数量}

  // --- 状态: 等待玩家选择(杂质/足量) ---
  if (e.pendingChoice) {
    return e.pendingChoice.playerId !== t
      ? []
      : e.pendingChoice.kind === "impurity-reaction"
        ? e.pendingChoice.targetIds.map(a => ({
            type: "resolve-impurity",
            targetId: a
          }))
        : e.pendingChoice.choices.flatMap(({ card: a, maxCount: r }) =>
            Array.from({ length: r }, (d, c) => ({
              type: "resolve-enough",
              card: a,
              count: c + 1
            }))
          );
  }

  // --- 状态: 等待摸牌 ---
  if (e.pendingDraw) {
    i.push({ type: "accept-draw" });  // 接受摸牌
    const a = e.pendingDraw.functionCard;
    // 跟出相同功能卡
    if (a && (o[a] ?? 0) > 0) i.push({ type: "follow-function", card: a });
    // 加钠反制
    if ((o.AddSodium ?? 0) > 0)
      i.push({ type: "counter-draw", method: "AddSodium" });
    // 王炸反制(强酸+强碱同时出)
    if ((o.Acid ?? 0) > 0 && (o.Alkali ?? 0) > 0)
      i.push({ type: "counter-draw", method: "WangZha" });
    return i;
  }

  // --- 正常出牌阶段 ---
  for (const [a, r] of Object.entries(o)) {
    // 离子卡: 尝试不同数量, 列出所有可能的反应目标
    if (ie(a)) {
      for (let d = 1; d <= r; d++) {
        const c = we(e, a, d);  // 评估离子组合
        if (c.length === 0) i.push({ type: "play-ion", card: a, count: d });
        for (const f of c)
          i.push({ type: "play-ion", card: a, count: d, targetId: f.id });
      }
    }
    // 特殊卡(金/铀)
    else if (bi(a)) i.push({ type: "play-special", card: a });
    // 功能卡
    else if (Po(a)) i.push({ type: "play-function", card: a });
  }

  // 同时有强酸+强碱 → 王炸
  if ((o.Acid ?? 0) > 0 && (o.Alkali ?? 0) > 0)
    i.push({ type: "wang-zha" });

  // 人类玩家可以pass, 机器人不能pass
  if (!n.bot) i.push({ type: "pass" });

  return i;
}


// ============================================================
// 4. 离子组合评估 we() - 找到所有可能的反应目标
// ============================================================

/**
 * 评估将某种离子投入溶液区能产生的所有反应
 * @param {Object} e - 游戏状态
 * @param {string} t - 要打出的离子卡
 * @param {number} n - 打出数量
 * @returns {Array} 所有可能的反应目标, 按优先级和分数排序
 */

// 原始代码:
function we(e, t, n) {
  if (!ie(t)) return [];
  const i = [];
  const o = B(e.zones.solution);  // 溶液区离子计数

  // 检查与溶液中每种离子的反应
  for (const [c, f] of Object.entries(o)) {
    const b = xt(t, n, c, f, "solution", void 0, o[t] ?? 0);
    if (b) i.push(b);
  }

  // 检查与每个产物组的反应
  for (const c of e.zones.products) {
    if (c.inert) continue;  // 惰性产物(含金/铀)不反应
    const f = B(c.cards);
    for (const [b, $] of Object.entries(f)) {
      if (!Ht(t, b, c)) continue;  // 检查能否反应
      const y = xt(t, n, b, $, "product", c.id, o[t] ?? 0);
      if (y && vn(c.cards, t, y.playedNeeded, b, y.tableNeeded)) continue;
      if (y) i.push(y);
    }
  }

  // 按优先级(越低越好)和分数(越高越好)排序
  const a = i.sort(
    (c, f) => c.priority - f.priority || f.score - c.score
  );
  const r = a[0]?.priority;

  // 只返回最高优先级的反应
  return r === void 0 ? [] : a.filter(c => c.priority === r);
}


// ============================================================
// 5. 离子反应求解器 xt() - 计算具体反应参数
// ============================================================

/**
 * 计算一对离子的反应细节
 * @returns {Object|null} 反应目标 {id, kind, score, priority, label, ...}
 */

// 原始代码:
function xt(e, t, n, i, o, a, r = 0) {
  // 同号离子不反应
  if (!ie(n) || Math.sign(Oe[e].charge ?? 0) === Math.sign(Oe[n].charge ?? 0))
    return;

  const d = Ze(e, n);  // 查反应类型(gas/solid/micro/weak/nonexistent)
  if (!d) return;       // 不反应

  const [c, f] = Je(e, n);           // 计算化学计量比
  const b = t + r;                    // 可用打出卡总数
  const $ = Math.min(Math.floor(b / c), Math.floor(i / f));
  const y = d === "micro" ? $ - 1 : $;  // 微溶物需减1组
  if (y < 1) return;

  const M = c * y;                    // 需要消耗的打出卡数量
  const C = f * y;                    // 需要消耗的场上离子数量
  const w = Math.max(0, M - t);       // 需要从溶液中补的数量
  if (t + w < M || w > r || i < C) return;

  const te = ma(e, n, d);  // 反应优先级
  const ae = `${_[e]} + ${_[n]} -> ${wn(d)}`;

  return {
    id: `${o}:${a ?? "solution"}:${e}:${n}:${M}:${w}:${C}:${d}`,
    kind: d,
    playedCard: e,
    playedNeeded: M,
    solutionPlayedNeeded: w,
    tableCard: n,
    tableNeeded: C,
    source: o,
    productId: a,
    priority: te,
    score: M + C + fa(d),
    label: ae,
    groupCount: y
  };
}


// ============================================================
// 6. 反应优先级 ma() - 决定AI偏好哪种反应
// ============================================================

// 原始代码:
function ma(e, t, n) {
  // H+与特定阴离子的优先级 (数值越小越优先)
  const i = {
    "OH^-": 0, "S^{2-}": 10, "SO_3^{2-}": 10,
    "CO_3^{2-}": 10, "SiO_3^{2-}": 20,
    "PO_4^{3-}": 30, "Ac^-": 30
  };
  if (e === "H^+" && i[t] !== void 0) return i[t];
  if (t === "H^+" && i[e] !== void 0) return i[e];

  // NH4+ + OH- → 气体反应
  if ((e === "OH^-" && t === "NH_4^+") || (e === "NH_4^+" && t === "OH^-"))
    return 40;

  // OH-与阳离子的沉淀优先级
  const o = {
    "Fe^{3+}": 50, "Al^{3+}": 50, "Cu^{2+}": 55, "Fe^{2+}": 55,
    "Mg^{2+}": 60, "Zn^{2+}": 60, "Pb^{2+}": 60,
    "Ca^{2+}": 65, "Ag^+": 70
  };
  if (e === "OH^-" && o[t] !== void 0) return o[t];
  if (t === "OH^-" && o[e] !== void 0) return o[e];

  // 按反应类型的默认优先级
  return {
    gas: 100, solid: 200, micro: 210,
    weak: 300, nonexistent: 400, special: 500
  }[n];
}


// ============================================================
// 7. 反应分数加成 fa()
// ============================================================

// 原始代码:
function fa(e) {
  return {
    gas: 5, solid: 4, weak: 3,
    nonexistent: 2, micro: 2, special: 1
  }[e];
}

// 反应名称映射
function wn(e) {
  return {
    solid: "沉淀", gas: "气体", weak: "弱电解质",
    nonexistent: "不存在物", micro: "微溶物", special: "特殊物质"
  }[e];
}


// ============================================================
// 8. 产物反应可行性检查 Ht()
// ============================================================

// 原始代码:
function Ht(e, t, n) {
  return n.kind === "micro"
    ? !!Ze(e, t)  // 微溶物: 能反应就行
    : e === "H^+"
      ? t === "OH^-"
        ? true
        : Hn.has(t)
          ? !(t === "S^{2-}" && n.cards.includes("Cu^{2+}"))  // CuS例外
          : false
      : e === "OH^-" && t === "H^+"
        ? n.cards.some(i => Hn.has(i))
        : false;
}


// ============================================================
// 9. 超时与托管逻辑
// ============================================================

// 超时常量
const gi = 6e4;   // 人类玩家超时: 60秒
const Vt = 15e3;  // 开局换牌超时: 15秒
const ct = 3e3;   // 机器人思考时间: 3秒

// 超时处理 (超时后惩罚减半时间)
function ca(e) {
  e.timeoutStreak += 1;
  e.normalStreak = 0;
  e.timeoutLimitMs = Math.max(7500, Math.floor(e.timeoutLimitMs / 2));
  // 连续超时3次 → 强制托管 (切换到AI控制)
  if (e.timeoutStreak >= 3) {
    e.forcedAutoplay = true;
    e.timeoutLimitMs = ct;  // 使用机器人时限
  }
}

// 正常出牌恢复
function la(e) {
  if (e.bot || e.forcedAutoplay) {
    e.timeoutLimitMs = ct;  // 机器人/托管状态保持3秒
    e.normalStreak = 0;
    return;
  }
  e.timeoutStreak = 0;
  e.normalStreak += 1;
  // 连续正常出牌5次 → 恢复到60秒
  if (e.normalStreak >= 5) {
    e.timeoutLimitMs = gi;
  }
}


// ============================================================
// 10. 本地游戏机器人调度器 ys()
// ============================================================

/**
 * 检测当前回合是否是机器人, 是则在ct毫秒后自动出牌
 */
function ys() {
  if (!s || s.status !== "playing") return;
  const e = I(s);  // 当前玩家
  const t = `${s.id}:${s.revision}:${e.id}:${s.turnStartedAt}:${s.actionPoints}`;

  // 只在本地游戏且当前玩家是机器人时调度
  if (Mt !== t && E === "local" && e.bot) {
    Mt = t;
    if (Ee) window.clearTimeout(Ee);
    const n = z, i = s.id, o = e.id;
    qe = Date.now() + ct;  // 设置机器人超时时间
    In();  // 更新计时器显示

    // 在ct毫秒后执行机器人操作
    Ee = window.setTimeout(() => {
      Ee = 0;
      qe = 0;
      // 验证状态未变化
      if (!(n !== z || E !== "local" || !s || s.id !== i ||
            s.status !== "playing" || I(s).id !== o || !I(s).bot))
        Ne(va(s, o));  // va()生成最优操作 → Ne()执行
    }, ct);
  }
}


// ============================================================
// 11. 联机机器人操作提交 Ne()
// ============================================================

/**
 * 执行操作(本地直接执行; 联机通过API提交)
 */
async function Ne(e) {
  // 联机模式: 通过API提交
  if (E === "online" && l) {
    const a = (e.type === "opening-exchange" || e.type === "opening-double")
      ? Qe() : Te();
    if (!a) return;
    if (a.bot) {
      // 机器人操作: 使用botAction类型
      await Ge(
        { type: "botAction", code: l.code, ownerId: x, botId: a.id, action: e },
        `/api/rooms/${l.code}/action`,
        { playerId: a.id, action: e }
      );
    } else {
      // 人类操作
      await Ge(
        { type: "submitAction", code: l.code, playerId: a.id, action: e },
        `/api/rooms/${l.code}/action`,
        { playerId: a.id, action: e }
      );
    }
    N = "all";
    U = null;
    return;
  }

  // 本地模式: 直接执行
  if (!s) return;
  const t = (e.type === "opening-exchange" || e.type === "opening-double")
    ? Qe() : I(s);
  if (!t) return;
  const n = s;
  const i = Do(n, t.id, e);  // 执行操作
  const o = Ki(i.game);
  s = i.game;
  N = "all";
  U = null;
  if (i.ok) As(e, o);
  else P(i.message);
  if (i.ok && s.status === "ended" && n.status !== "ended") so(s);
  m();  // 重渲染
}


// ============================================================
// 辅助函数
// ============================================================

// 手牌计数
function B(e) {
  return e.reduce((t, n) => {
    t[n] = (t[n] ?? 0) + 1;
    return t;
  }, {});
}

// 从手牌移除卡
function fe(e, t, n) {
  for (let i = 0; i < n; i++) {
    const o = e.indexOf(t);
    if (o >= 0) e.splice(o, 1);
  }
}

// 检查是否是离子卡
function ie(e) {
  return vi.includes(e) || hi.includes(e);
}

// 检查是否是特殊卡(金/铀)
function bi(e) {
  return e === "Au" || e === "U";
}

// 检查是否是功能卡
function Po(e) {
  return Ao.includes(e);
}

// 反应类型查询
function Ze(e, t) {
  if (it(xo, e, t)) return "gas";
  if (it(So, e, t)) return "solid";
  if (it(Mo, e, t)) return "micro";
  if (it(Io, e, t)) return "weak";
  if (it(Eo, e, t)) return "nonexistent";
}

// 化学计量比计算(最小整数比)
function Je(e, t) {
  const n = Math.abs(Jt[e] ?? 0);
  const i = Math.abs(Jt[t] ?? 0);
  if (!n || !i) return [1, 1];
  const o = Co(n, i);
  return [i / o, n / o];
}

// 最大公约数
function Co(e, t) {
  for (; t; ) [e, t] = [t, e % t];
  return e;
}

// 对称关系构建
function ft(e) {
  const t = {};
  for (const [n, i] of Object.entries(e)) {
    t[n] ?? (t[n] = new Set());
    for (const o of i) {
      t[n].add(o);
      t[o] ?? (t[o] = new Set());
      t[o].add(n);
    }
  }
  return t;
}

// 集合查询
function it(e, t, n) {
  return !!((e[t] != null) && e[t].has(n));
}

// 手牌数量规则
function pa(e) {
  return e <= 2 ? 10 : e <= 4 ? 7 : e <= 7 ? 6 : 5;
}

// 牌库总数
function Yt() {
  return Object.values(kt).reduce((e, t) => e + t, 0);
}

// 选择动作后自动补全targetId
function ra(e, t) {
  if (t.type !== "play-ion" || t.targetId) return t;
  const n = we(e, t.card, t.count);
  return n.length === 1 ? { ...t, targetId: n[0].id } : t;
}


// ============================================================
// 游戏配置常量
// ============================================================

const gi = 6e4;                              // 人类超时: 60秒
const Vt = 15e3;                             // 开局换牌: 15秒
const ct = 3e3;                              // 机器人: 3秒
const Hn = new Set([                         // 遇酸反应阴离子
  "S^{2-}", "SO_3^{2-}", "CO_3^{2-}",
  "SiO_3^{2-}", "PO_4^{3-}", "Ac^-"
]);
const Oe = Object.fromEntries(               // 卡牌定义
  Object.keys(kt).map(e => [e, {
    id: e,
    label: _[e] ?? e,
    kind: vi.includes(e) ? "cation"
        : hi.includes(e) ? "anion"
        : ko.includes(e) ? "special"
        : "function",
    charge: Jt[e],
    count: kt[e]
  }])
);


// ============================================================
// AI决策流程总结
// ============================================================
//
// 1. ys() 检测当前玩家是否为机器人
//     └─ 是 → 在ct(3秒)后调用 Ne(va(game, playerId))
//
// 2. va(game, playerId) — AI核心
//     ├─ 调用 fn(game, playerId) 获取所有合法操作
//     ├─ 过滤掉 type==="pass" 的操作
//     ├─ 用 Gn(game, action) 对每个操作评分
//     └─ 返回最高分操作
//
// 3. Gn(game, action) — 评分函数
//     ├─ play-ion:      数量×10 + 目标分数×18
//     ├─ play-function: 根据场面动态评分
//     ├─ play-special:  固定35分
//     ├─ resolve-enough: 数量×20
//     ├─ accept-draw:   1分(保底)
//     ├─ wang-zha:      产物>3组→60, 否则→12
//     └─ counter-draw:  王炸45, 加钠35
//
// 4. fn(game, playerId) — 合法操作生成
//     ├─ pendingChoice? → 杂质/足量选项
//     ├─ pendingDraw?   → 摸牌/跟牌/反制
//     └─ 正常出牌:
//         ├─ 离子卡: 遍历所有可能反应 we()
//         ├─ 特殊卡: 金/铀
//         └─ 功能卡: 强酸/强碱/过滤/...
//
// 5. we(game, card, count) — 反应评估
//     ├─ 检查与溶液中每种离子的反应 xt()
//     └─ 检查与每个产物组中离子的反应 xt()
//
// 6. xt() — 反应计算
//     ├─ Ze(): 查反应表确定类型(gas/solid/...)
//     ├─ Je(): 计算化学计量比
//     ├─ ma(): 获取优先级(数字越小越优先)
//     └─ 返回 {id, kind, score, priority, ...}
//
// ============================================================
