# NBA 篮球经理·新一代重构交接文档（HANDOFF）

> **给新对话 Agent 的说明**：用户已新建干净工作区，准备基于旧项目 `hoops-26 (v3.0.1)` 的核心数据与玩法沉淀，**另起新仓库从头采用原生 ES Modules 重构**新一代 NBA 总经理网页游戏。本文档包含全部已敲定决策、源仓库逐文件复用清单、目标架构、核心新玩法细则和验收标准，请直接按本文档落地，无需重复访谈。

---

## 1. 源项目信息与操作红线

- **源项目绝对路径**：`C:\Users\19920\.gemini\antigravity\scratch\hoops-26`
- **源项目当前状态**：Git clean，停留在 `v3.0.1`（commit `4bd68eb`），线上地址 `https://yaoo1215.github.io/hoops-26/`。
- **红线**：**只读不写**源目录 `hoops-26`（所有资产均复制到当前新工作区后再清洗/改造，绝不改动源目录）。
- **运行环境注意（Windows PowerShell 5.1）**：
  - 命令行不要使用 bash 的 `&&` / `||`，改用 `;` 配合 `$LASTEXITCODE`。
  - 通过 Node 执行内联脚本请使用单引号 here-string `@' ... '@ | node` 防止 PowerShell 误展开 `$` 变量。
  - 新项目使用原生 ES Modules（`<script type="module">`），部署到 GitHub Pages 可直接打开；本地预览和浏览器测试必须起一个本地静态 HTTP 服务（如 Node `http.createServer` + `path.resolve`，不可双击 `file://` 打开）。

---

## 2. 已与用户对齐的全部产品与架构决策

以下决策已通过两轮 `/grill-me` 逐项确认，直接执行：

1. **产品定位**：硬核 NBA 总经理模拟器（方案 A：保留真实名单/薪资规则/2D 战术球场底盘，重造架构与玩法灵魂）。
2. **技术路线**：**纯原生 ES Modules（`<script type="module">`）**，零构建工具、零第三方依赖、直接推送 GitHub Pages 即可游玩。
3. **能力刻度**：**彻底统一为单一 NBA 2K 刻度（60–99）**。彻底废弃旧代码里“底层 0–99 老刻度 + UI 临时 `toK()` 换算”的历史包袱（无需兼容 v3 旧存档）。
4. **本期（v1.0 新一代首发）两大核心新增「玩法灵魂」**：
   - **灵魂 ①：老板考核与帅位压力**（30 队老板人格、开季沟通定调、月度考核与奢侈税红线、核心长期重伤豁免、被解雇后进入「失业面试大厅」应聘其他空缺球队继续生涯）。
   - **灵魂 ②：活起来的 AI 联盟**（30 队动态周期评估、全联盟货架与非卖品保护、贴近真实 NBA 节奏的常规赛/截止日狂潮 AI 互交易、联盟头条与交易流言板支持「一键截胡报价」）。
5. **必须继承的既有好评体验（来自 `hoops-26` v2/v3）**：
   - 连续 60fps 2D 战术球场（7 套战术、实时 24s 时钟、暂停/叫暂停冷却对手手感、防撞色球衣、Web Audio 音效、季后赛进场执教）。
   - 新人友好交易构建器（每行显示位置/年龄/潜力/场均得分/薪资年限/一键看详情 + **⚡ 自动配平 / 🔍 全联盟询价 / 🎲 随机交易提案** + 严防零薪资超帽白嫖）。
   - 7 种球员性格、更衣室摩擦与一键 **🤝 组织调解会谈**。
   - 选秀大小年（防连年大年）+ 三类高顺位真水货（硬伤/心气/玻璃）+ 真正落入 31–60 顺位的次轮隐藏天才 + 球探评分驱动的试训看破机制。
   - 休赛期三步引导（选秀 → 自由市场/交易 → 开启新赛季）、非季后赛球队一键模拟完季后赛、IndexedDB 4 槽本地存档 + JSON 导入/导出。

---

## 3. 源项目 `hoops-26` 逐文件可复用清单

| 源文件（位于 `hoops-26/`） | 体量 | 处理策略 | 具体复用与改造要点 |
|---|---:|---|---|
| `assets/logos/*.png` | 30 张 | **直接复制** | 原样复制到新项目 `assets/logos/`。 |
| `js/data.js` | 491 KB | **脚本清洗复用** | 含 2026-27 真实 30 队、球员基础信息、真实合同薪资与老刻度属性。**写一次性 Node 脚本**将所有球员 `ovr`、`pot` 和 15 项子属性转换为统一 2K 刻度（优先参考 `p.k2`/`p.k2a`，缺失项用 `Math.round(68 + (val - 46) / 1.72)` 映射并钳制在 `[45, 99]`，其中 `ovr/pot` 落在 `[65, 99]`），删除冗余 `k2`/`k2a` 字段，输出为 ES Module `src/data/roster-2k.js`。 |
| `js/engine/picks.js` | 171 行 | **轻改 ESM 复用** | 2028–2031 真实首轮互换池、保护顺位与中文备注，逻辑极稳，去掉 IIFE 改为 `export` 即可。 |
| `js/engine/zh.js` | 296 行 | **轻改 ESM 复用** | 完整 NBA 球队/赛区/球员中文名映射，改为 ES Module 导出。 |
| `js/court.js` | 1,774 行 | **封装 ESM 复用** | v2.0 彻底重写过的 60fps 连续 2D 战术球场 + Web Audio 音效。只需去掉 IIFE 改为 ES Module 导出（保留 `init / setLineups / setHot / setSpeed / setPaused / setShotChart / setTacticsVisible / setSound / resolveMatchColors / showEvent / stop / playSfx`），并把里面读取 `three`/`spd` 的阈值适配到 2K 刻度。 |
| `js/engine/core.js` | 264 行 | **按 2K 刻度重写** | 保留 `CAP` 常量、`mulberry32 RNG`、`SAL_ANCHORS`（原本就是 2K 刻度！）、`POS_PEN` 位置惩罚、轮换逻辑；**删掉 `toK()`**，重写 `tradeValue(p)`、`capacityOf(p)`、`expectedUsage(p)`、`lineupRating()` 使之原生吃 2K 刻度。 |
| `js/engine/sim.js` | 679 行 | **按 2K 刻度重标** | 保留 v3.0 校准成果（按球员三分属性控制出手分布使蓝领中锋不乱扔三分、`SF` 同时进入外线与协防池、柔化篮板与球星占比指数）；将命中率/罚球/体力公式的基准值从老刻度均值 ~60 重标为 2K 均值 ~78（如罚球基准 `78 -> 78%`），并通过 82 场校验脚本标定到 NBA 真实水平。 |
| `js/engine/league.js` | 614 行 | **迁移 ESM + 挂钩新系统** | 保留 82 场赛程生成、季后赛与 v3.0.1 全部防死锁修复（`g.date <= state.date`、无空档过渡日、缺人兜底裁决、季后赛体力恢复与伤病倒计时、`po.stage === 'done'` 自愈）。在日历推进中接入 `Owner.monthlyCheck` 和 `AILeague.dailyTick`。 |
| `js/engine/injury.js` | 129 行 | **轻改 ESM + 2K 适配** | 三档伤病（轻伤/重伤/重创）及重创永久掉能力，去掉 `k2`/`k2a` 双写，直接扣 2K 属性。 |
| `js/engine/condition.js` | 413 行 | **轻改 ESM + 2K 适配** | 7 种性格、士气拆解、更衣室摩擦生命周期、老带新导师与 `activeFrictions` / `clearFriction`，调整 `ovr` 阈值到 2K 刻度。 |
| `js/engine/staff.js` | 152 行 | **轻改 ESM** | 5 种教练体系 + 球探体系，调整评分显示与薪资曲线。 |
| `js/engine/scout.js` | 267 行 | **轻改 ESM + 2K 适配** | 球员模板定位、动态联盟/传奇模板对照、无剧透球探报告、8 次试训按球探评分概率看破。把 `ovr`/`pot` 阈值全面改成 2K 刻度。 |
| `js/engine/awards.js` | 130 行 | **轻改 ESM** | MVP / DPOY / ROY / MIP / SMOY / FMVP / 最佳阵容评选，基本零修改。 |
| `js/engine/office.js` | 2,231 行 | **彻底拆解重构** | **不要整体搬运！** 拆成 `trade.js`（含自动配平/全联盟询价/随机提案/零薪资漏洞修复/交易否决权）、`draft.js`（大小年/三类水货/次轮天才）、`fa.js`（竞价谈判/鸟权/先签后换/买断）、`story.js`（严格按 `event.type` 读取结构化日志，杜绝 `undefined`）、`season.js`（休赛期成长/衰老/重置，全部原生 2K 刻度）。 |
| `js/ui.js` | 3,002 行 | **彻底推倒重写** | 不复用其巨石结构；拆分为 `src/ui/` 独立页面模块 + 统一路由与事件委托。保留 v3.0 已验证的好交互细节（交易卡片信息、休赛期三步条、非季后赛直达按钮、快捷快进菜单、IndexedDB 4 槽存档）。 |
| `css/style.css` | 221 行 | **保留配色并重构** | 延续深色现代体育仪表盘质感（`#0b0f17` 底色、`#ff6b35` / `#2fb5ff` / `#37c98b` / `#f5c451` 强调色），补充老板面板、新闻流言板、面试大厅样式。 |

---

## 4. 新项目目录蓝图与核心状态 Schema

### 推荐目录结构
```text
<new-workspace>/
├─ index.html
├─ README.md
├─ assets/
│  └─ logos/                 # 复制自 hoops-26/assets/logos/
├─ css/
│  └─ style.css
├─ tools/
│  ├─ migrate-data.mjs       # 一次性脚本：从 hoops-26/js/data.js 清洗生成 roster-2k.js
│  └─ verify-sim.mjs         # 自动化 3 赛季数值 + AI 交易 + 老板解雇再就业回归测试
└─ src/
   ├─ main.js                # 入口：加载存档、绑定事件、挂载 UI
   ├─ data/
   │  ├─ roster-2k.js        # 单一 2K 刻度数据
   │  ├─ picks-ledger.js
   │  └─ zh.js
   ├─ engine/
   │  ├─ state.js            # createState / Schema 校验 / IndexedDB 4 槽存取
   │  ├─ events.js           # 结构化事件记录器（injury / room / trade / rumor / owner / award）
   │  ├─ core.js
   │  ├─ sim.js
   │  ├─ league.js
   │  ├─ owner.js            # 【核心新系统】老板人格、开季定调、考核、重伤豁免、下课与面试大厅
   │  ├─ ai-league.js        # 【核心新系统】30 队周期定位、货架、常规赛/截止日 AI 互交易、流言与头条
   │  ├─ trade.js
   │  ├─ draft.js
   │  ├─ fa.js
   │  ├─ scout.js
   │  ├─ condition.js
   │  ├─ injury.js
   │  ├─ staff.js
   │  ├─ awards.js
   │  ├─ season.js
   │  └─ story.js
   ├─ court/
   │  └─ court.js            # 60fps 2D 战术球场（ESM）
   └─ ui/
      ├─ dom.js              # 工具函数、格式化、Toast、Modal
      ├─ shell.js            # 顶栏、导航、快进菜单、快捷键
      ├─ dashboard.js        # 总览（含休赛期三步引导、老板简报摘要、联盟头条速览、一键调解）
      ├─ owner-view.js       # 老板办公室 + 开季定调弹窗 + 失业面试大厅弹窗
      ├─ league-feed.js      # 联盟动态 / 交易流言板 / 货架名单（支持一键截胡跳转交易）
      ├─ roster.js
      ├─ trade-view.js       # 新人友好交易构建器 + 询价弹窗
      ├─ draft-view.js
      ├─ fa-view.js
      ├─ playoffs-view.js
      ├─ live-view.js        # 2D 临场执教 & 赛后回放
      ├─ stats-standings.js  # 赛程 / 排名 / 数据榜 / 制服组 / 历史与 GM 履历
      └─ player-modal.js     # 球员详情卡 + 谈话/调解弹窗
```

### 关键新增 State 字段（`schemaVersion: 1`）
- `state.gm`：`{ name, careerWins, careerLosses, titles, seasons, reputation, history: [{ season, team, wins, losses, result, ownerVerdict }], firedFrom: [] }`
- `state.owner`：`{ archetype, name, market, patience, taxTolerance, trust, direction, seasonGoal, capLimit, starGamesMissed, fired, jobOffers: [], monthlyReports: [] }`
- `state.aiProfiles`：`{ [abbr]: { mode: 'contender'|'playin'|'seller'|'tank', needPos, tradeBlock: [pid], untouchables: [pid], updatedAt } }`
- `state.news`：`[{ id, date, kind: 'trade'|'rumor'|'block'|'demand'|'owner'|'milestone', headline, body, teams, playerId, grade }]`
- `state.eventLog`：**严格结构化事件数组**，每条必带 `{ date, season, type, team, payload }`，彻底替代杂乱的 `seasonLog`。

---

## 5. 两大核心新系统规格备忘

### A. 老板考核与帅位压力 (`src/engine/owner.js`)
- **老板人格（3 类）**：
  - `winNow`（豪门求胜：容忍超税线/一围裙，耐心低，缺季后赛重扣信任）
  - `pragmatic`（精明务实：重视性价比与季后赛下限，没争冠实力交高税重扣信任）
  - `rebuilder`（耐心重建：允许低胜率，重点考核清理高薪老将、囤积首轮、23 岁以下高潜新秀场均时间）
- **开季定调会谈**：新档开局 & 每季 `startNewSeason` 必弹定调弹窗，老板给出推荐方向，玩家三选一（`rebuild` / `playoffs` / `title`）。顺应初始信任 `70`，强逆老板意愿降为 `55` 并附说明。
- **重伤豁免**：统计队内 OVR 前二核心本季因重伤/重创累计缺阵场次；若 `>= 25` 场，赛季末战绩未达标扣分减半并写明“老板理解伤病不可抗力”。
- **解雇与再就业**：赛季末信任 `< 20`（或连续两季严重失职）触发解雇，弹出「失业面试大厅」，从联盟中挑选 2–4 支空缺球队（给出各队现状、老板人格、薪资空间与选秀资产），选择后 `state.userTeam` 切换为新队、`state.gm` 履历完整保留，进入该队休赛期！

### B. 活起来的 AI 联盟 (`src/engine/ai-league.js`)
- **周期重估**：开季、12 月 15 日、截止日前 14 天重算 30 队 `aiProfiles`（`contender` / `playin` / `seller` / `tank`）、`needPos`、货架名单 `tradeBlock` 与非卖品 `untouchables`（24 岁以下潜力 ≥ 86 或队内头牌且无 `tradeRequest`）。
- **AI 互交易节奏**：
  - 常规赛前中段低频触发（每周 ~0.4 笔），**截止日前 14 天进入爆发期**，全联盟每季稳定产出 **10–18 笔**有逻辑的交易。
  - 撮合逻辑：优先在 `contender`（出选秀权+配平合同）与 `seller/tank`（出货架即战力/到期老将）间匹配，或围绕提出 `tradeRequest` 的 AI 球星竞价；**全部通过 `trade.js` 的合法性与价值评估校验**。
- **流言板与一键截胡**：
  - 生成「某队摆上货架」「某球星陷入离队流言」「重磅交易评级（A+~D）」新闻。
  - 流言/货架条目带 **「去报价截胡 →」** 按钮，点击直接切到交易页并预选该球队和对应球员。

---

## 6. 4 阶段实施大纲与强制验收门禁

1. **阶段 1：脚手架 + 2K 刻度数据清洗 + 纯引擎层**
   - 复制队徽、运行 `tools/migrate-data.mjs` 生成单一 2K 刻度 `roster-2k.js`；
   - 实现 `src/engine/` 全部基础模块（无 `toK()` 双刻度）；
   - 跑通 82 场与 3 赛季 `sim.js` 标定。
2. **阶段 2：两大玩法灵魂（`owner.js` + `ai-league.js`）**
   - 落地老板人格/定调/月报/重伤豁免/解雇再就业；
   - 落地 AI 30 队周期定位/货架/互交易/流言头条；
   - 跑通 `tools/verify-sim.mjs` 自动化验收。
3. **阶段 3：模块化 UI (`src/ui/`) + 2D 球场 (`src/court/court.js`)**
   - 按页面拆解并实现全部 UI，包含「老板办公室」「开季定调弹窗」「失业面试大厅」「联盟动态/流言板（含截胡）」「新人友好交易页」「2D 进场执教」。
4. **阶段 4：本地服务器浏览器实测 & Git 初始化**
   - 启动本地静态 HTTP 服务，在浏览器中端到端走通：选队 → 开季老板定调 → 看流言板一键截胡交易 → 2D 进场执教 → 快进到截止日验证 AI 交易潮 → 模拟常规赛/季后赛 → 选秀与自由市场 → 触发下课并跳槽新队继续第 2 季；确认 0 控制台报错、0 `undefined`。

### 强制数值与回归门禁（`tools/verify-sim.mjs`）
- 82 场联盟均值：`PPG 112–116`、`FG% 46–48%`、`3P% 35–37%`、`FT% 77–80%`。
- 角色还原：蓝领中锋（`three < 58`）场均三分 `< 0.8`；小前锋场均盖帽 `> 0.35`。
- AI 生态：单季 AI 互交易 `10–20` 笔，全部满足工资帽配平与 `<= 15` 人名单，非卖品未乱卖。
- 老板系统：模拟达标加信任、重伤触发豁免、信任 `< 20` 触发解雇并生成 2–4 个有效面试下家、换队后可继续模拟完整新赛季。
- 连续 3 赛季回归：年度故事与新闻流 **0 个 `undefined` / `NaN`**，无季后赛/休赛期死锁。
