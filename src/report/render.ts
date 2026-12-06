/**
 * 报告渲染。md 为主件——能打印、能盖章、能进档案。
 *
 * 三段结构固定：结论 → 缺陷清单 → 判不了的。
 * 最后一节永远留空签字栏，没人签就是草稿。
 */
import type { Unresolved, Verdict } from "../domain/types.ts";

export interface SignOff {
  approvedBy?: string;
  comment?: string;
  at?: string;
  /** 草稿没签字 */
  draft: boolean;
}

function table(rows: string[][], head: string[]): string {
  const out = [`| ${head.join(" | ")} |`, `| ${head.map(() => "---").join(" | ")} |`];
  for (const r of rows) out.push(`| ${r.join(" | ")} |`);
  return out.join("\n");
}

export function renderReport(v: Verdict, sign: SignOff, unresolvedConfirmed: boolean): string {
  const { flight, defects, unresolved, summary } = v;
  const total = defects.length;
  const lines: string[] = [];

  lines.push(`# ${flight.line} 巡检报告`);
  lines.push("");
  lines.push(`- 线路：${flight.line}（${flight.voltage}）`);
  lines.push(`- 巡检日期：${flight.date}`);
  lines.push(`- 缺陷合计：${total} 条（严重 ${summary["严重"]} / 一般 ${summary["一般"]} / 观察 ${summary["观察"]}）`);
  lines.push(`- 判不了：${unresolved.length} 项`);
  lines.push(`- 状态：**${sign.draft ? "草稿（未签字，不得作为检修依据）" : "已签字"}`+"**");
  if (!sign.draft) {
    lines.push(`- 签字人：${sign.approvedBy}　意见：${sign.comment || "无"}　时间：${sign.at}`);
  }
  lines.push("");

  lines.push("## 一、严重缺陷（需立即处理）");
  lines.push("");
  const severe = defects.filter((d) => d.severity === "严重");
  if (severe.length === 0) {
    lines.push("本次未发现严重缺陷。");
  } else {
    for (const d of severe) {
      lines.push(`### ${d.tower} 号塔 · ${d.part} · ${titleOf(d.defectType)}`);
      lines.push("");
      lines.push(`- 判定依据：${d.basis}`);
      lines.push(`- 建议：${d.action}`);
      lines.push(`- 历史：${d.change.note}`);
      lines.push(`- 照片：${d.photo}`);
      lines.push("");
    }
  }
  lines.push("");

  lines.push("## 二、全部缺陷清单");
  lines.push("");
  if (total === 0) {
    lines.push("无。");
  } else {
    lines.push(
      table(
        defects.map((d) => [
          d.tower,
          d.part,
          titleOf(d.defectType),
          d.severity,
          d.basis,
          d.change.type,
          d.action,
        ]),
        ["塔号", "部位", "缺陷", "等级", "依据", "对比上次", "建议"],
      ),
    );
  }
  lines.push("");

  lines.push("## 三、判不了的（规则没覆盖，需人看）");
  lines.push("");
  if (unresolved.length === 0) {
    lines.push("无。本次识别结果全部进入判定。");
  } else {
    if (unresolvedConfirmed) {
      lines.push("以下项目已由签字人人工核对，结论以核对结果为准。");
      lines.push("");
    } else {
      lines.push("**以下几项规则判不了，未确认前本报告不得签字。**");
      lines.push("");
    }
    lines.push(
      table(
        unresolved.map((u: Unresolved) => [
          u.detection.tower,
          u.detection.part,
          u.detection.defectType,
          String(u.detection.value),
          u.detection.photo,
          u.reason,
        ]),
        ["塔号", "部位", "类型", "实测值", "照片", "为什么判不了"],
      ),
    );
  }
  lines.push("");

  lines.push("## 四、签字");
  lines.push("");
  lines.push("| 项目 | 内容 |");
  lines.push("| --- | --- |");
  lines.push(`| 巡检人 | ${sign.draft ? "＿＿＿＿" : sign.approvedBy} |`);
  lines.push(`| 审核意见 | ${sign.draft ? "＿＿＿＿" : sign.comment || "无"} |`);
  lines.push(`| 日期 | ${sign.draft ? "＿＿＿＿" : sign.at} |`);
  lines.push("");
  lines.push("---");
  lines.push("");
  lines.push("本报告由巡检助手按缺陷字典自动定级；等级阈值与安全距离见 `src/rules/dictionary.ts`。");
  lines.push("报告与 `data/ledger/` 下的记录同源，二者不一致时以台账为准。");

  return lines.join("\n");
}

function titleOf(key: string): string {
  const map: Record<string, string> = {
    insulator_broken: "绝缘子破损",
    insulator_shattered: "绝缘子自爆",
    foreign_object: "异物搭挂",
    tree_hazard: "树障",
    pin_missing: "销钉缺失",
    rust: "金具锈蚀",
    foundation_damage: "基础护坡破损",
  };
  return map[key] ?? key;
}
