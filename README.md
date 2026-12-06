# 巡检平台 · 多 Agent

电力线路无人机巡检：**识别结果进来，缺陷单出去，人签了字才算数。**

这不是产品，是我按工作里那套形态自己搭的一版。我在大疆驻场做 Copilot 前端，后端那套多 Agent（航线、缺陷、工单）不是我写的，所以我把没写的那半边补了一遍，验证我理解得对不对。

## 它长什么样

进来先选一个 agent，然后跟它说话。

```
/use route     城东线 12 到 15 号塔，高 30 米    →  4 个航点，180 米
/use defect    data/sample/城东线_2026-12-06.csv →  6 条缺陷，2 项判不了
/use workflow  派工                              →  6 张工单，按等级定期限
```

三次之间不传一句话，传的是结构化对象。

## 三个 agent

| agent | 输入 | 输出 |
|---|---|---|
| `route` 航线 | 一句人话 | 航点列表 + 航线检查警告 |
| `defect` 缺陷 | 一份识别结果 CSV | 缺陷单（定级、查历史、标判不了） |
| `workflow` 工单 | 缺陷单 | 派工单（按等级算期限） |

## 架构

```
cli/chat.ts        选 agent、对话、导出网页
   ↓
core/router.ts     显式路由：点谁就是谁，不让模型猜意图
   ↓
core/session.ts    共享上下文 + 切片：每个 agent 只拿到自己那块
   ↓
agents/            route / defect / workflow
   ↓
rules/             确定性规则：定级、安全距离、重复、反复
   ↓
store/             台账：按月 jsonl，签字件
```

### 四条设计决定

**1. 路由不让模型猜**

用户点哪个 agent 就是哪个。猜错一次，用户得重新说一遍，比多点一下难受。三个人能分清的边界，没必要上 planner。

**2. 上下文切片**

每个 agent 只拿到自己需要的字段：

```
route    → {line, voltage}
defect   → {approval}
workflow → {defects, line}
```

航线 agent 拿不到缺陷，缺陷 agent 拿不到航点。不是靠提示词里写「别看别的」，是压根没传给它。跑的时候第一行就打印切片有几个字段，可验证。

**3. 结构化传递，不传话**

缺陷 agent 给工单的是带 `tower / part / severity / photo` 的对象，不是一段描述。工单据此算「严重 3 天、一般 30 天、观察 90 天」。传一段话的话，换个说法期限就算错了。

**4. 事件流和业务数据分两条线**

七个事件类型，给前端用：

```
agent.started / tool.called / result.ready / needs.confirm
agent.failed / agent.finished / agent.message
```

前端只认 `type`，不认业务。加第四个 agent，前端一行不用改。

## 五条规则（确定性，不调模型）

| 规则 | 干什么 |
|---|---|
| 定级 | 破损面积 ≥30% 才算严重；自爆直接严重 |
| 安全距离 | 树障按电压等级查表，110kV 标准 4 米，10kV 才 1.5 米 |
| 重复上报 | 同塔同部位 30 天内已报过，算延续，不重复计数 |
| 状态反复 | 同一条缺陷在「观察」和「处理」之间来回 ≥2 次，标出来，不派工 |
| 判不了 | 字典里没有的类型、置信度低于 0.6，不进结论 |

**为什么等级不让模型算**：同一个塔跑两次结论不一样，客户不会签字。

## 记忆

| | 在哪 | 跨不跨次 |
|---|---|---|
| 会话上下文 | `data/sessions/*.json` | 同一次作业内有效；新窗口默认不继承 |
| 台账 | `data/ledger/<月>/records.jsonl` | 跨次，但只认签过字的 |

**跨次只走台账，不走聊天记录。**台账里每条都签过字、是结构化的；聊天记录里没签字的话不能当依据。

新窗口不自动继承上一个会话，也是故意的：巡检按次作业，昨天飞 12 到 15 号塔，今天飞 30 到 40，串了会污染判断。

读的时候按四个键精确匹配：`线路 + 杆塔 + 部位 + 缺陷类型`。不做相似度，因为这件事有主键，而且同一个缺陷今天查和明天查结论必须一样。

## 退出码

```
0  全部正常
1  有严重缺陷，必须处理
2  参数或输入有问题
3  有判不了的没确认 / 没签字
```

关键在 **3**。以前「判不了」和「没问题」输出一样，等于把不确定伪装成确定。

## 跑起来

```bash
node -v            # 需要 22.6+，用了 --experimental-strip-types
npm test           # 15 条测试
npm run chat       # 进交互
```

先签一次历史巡检，建立台账，再跑新的那次才能看到「升级」：

```bash
node --experimental-strip-types src/cli/inspect.ts approve \
  --flight data/sample/城东线_2026-11-15.csv --by 王九登 --comment "已核对照片"
```

出报告：

```bash
node --experimental-strip-types src/cli/inspect.ts draft --flight data/sample/城东线_2026-12-06.csv
# 有判不了的项，退出码 3，直接签字会被拦
node --experimental-strip-types src/cli/inspect.ts approve \
  --flight data/sample/城东线_2026-12-06.csv --by 王九登 \
  --comment "58号塔鸟窝已确认；63号塔照片模糊" --confirm-unresolved
```

## 是什么，不是什么

**是**：一个能跑完一圈的 demo——选 agent、对话、出缺陷单、卡住签字、签了字落台账、下次读台账标升级。15 条测试，全绿。

**不是**：产品。三处边界，说在前面：

- **识别层是 CSV**，没接真模型。接口留好了，加一个 `src/detect/xxx.ts` 就行，规则层一行不用改。我只做了识别之后那一段：定级、签字、留档。
- **只有电力线路字典**，光伏没做。换行业换 `rules/dictionary.ts`，结构不用动。
- **没有 planner**，不会自己编排。三个 agent 的边界人能分清，上 planner 只会引入没法单测的不确定性。

数据是我按真实缺陷类型造的，不是客户数据。要看它值不值得做下去，得先回答一个问题：巡检班组现在写一份报告花多久。

## 目录

```
src/
  agents/     route.ts defect.ts workflow.ts
  core/       bus.ts router.ts session.ts
  rules/      dictionary.ts index.ts
  detect/     csv.ts
  store/      ledger.ts
  report/     render.ts page.html
  cli/        chat.ts inspect.ts
data/
  sample/     两份模拟巡检结果
  ledger/     台账（按月）
reports/      报告与会话导出
tests/        15 条
```
