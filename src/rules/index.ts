/**
 * 判定层：确定性规则，不调模型。
 *
 * 模型只负责"看到了什么"（识别结果），这层负责"算几级、要不要报、跟上次比变了没有"。
 * 四个规则：
 *   P1 定级   —— 按字典阈值算等级，不许模型拍
 *   P2 距离   —— 树障按电压等级查安全距离表
 *   P3 重复   —— 同塔同部位 30 天内已报过，算延续不重复计数
 *   P4 反复   —— 同一条缺陷在观察/处理之间来回改，判定口径有问题，标出来
 *   P5 存疑   —— 字典里没有的类型、置信度不够，一律进"判不了的"，不许沉默
 */
import type { Change, Defect, Detection, Flight, Severity, Unresolved, Verdict } from "../domain/types.ts";
import { DEFECTS, MIN_CONFIDENCE, REPEAT_WINDOW_DAYS, SAFE_DISTANCE } from "./dictionary.ts";
import type { LedgerRecord } from "../domain/types.ts";

function daysBetween(a: string, b: string): number {
  const t1 = Date.parse(a);
  const t2 = Date.parse(b);
  if (Number.isNaN(t1) || Number.isNaN(t2)) return Number.POSITIVE_INFINITY;
  return Math.abs(t2 - t1) / 86_400_000;
}

/** P1 + P2：定级。返回空表示判不了。 */
export function gradeOne(d: Detection): { severity: Severity; basis: string; action: string } | null {
  const spec = DEFECTS[d.defectType];
  if (!spec) return null;

  // P2：树障特殊处理——按电压等级查安全距离，低于标准直接严重
  if (d.defectType === "tree_hazard") {
    const safe = SAFE_DISTANCE[d.voltage];
    if (safe === undefined) return null;
    if (d.value < safe) {
      return {
        severity: "严重",
        basis: `净空 ${d.value} 米，低于 ${d.voltage} 标准 ${safe} 米`,
        action: "立即修剪至安全距离以上",
      };
    }
    if (d.value < safe * 1.5) {
      return {
        severity: "一般",
        basis: `净空 ${d.value} 米，接近 ${d.voltage} 标准 ${safe} 米`,
        action: "一个月内修剪",
      };
    }
    return {
      severity: "观察",
      basis: `净空 ${d.value} 米，高于标准 ${safe} 米`,
      action: "下次巡检复查",
    };
  }

  for (const band of spec.bands) {
    if (d.value >= band.min) {
      return {
        severity: band.severity,
        basis: spec.basis.replace("{v}", String(d.value)),
        action: band.action,
      };
    }
  }
  return null;
}

/** P3 + P4：跟历史比。历史按 线路+杆塔+部位+缺陷类型 精确匹配，不做相似度。 */
export function compareHistory(d: Detection, current: Severity, history: LedgerRecord[]): Change {
  const same = history
    .filter(
      (r) =>
        r.line === d.line &&
        r.tower === d.tower &&
        r.part === d.part &&
        r.defectType === d.defectType,
    )
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date));

  if (same.length === 0) {
    return { type: "首次", note: "该部位首次记录该缺陷" };
  }

  const last = same[0];
  const gap = daysBetween(last.date, new Date().toISOString());

  // P4：反复。在 观察 与 一般/严重 之间来回 >= 2 次，说明每个人判的口径不一样
  const flips = same.filter((r, i) => i > 0 && (r.severity === "观察") !== (same[i - 1].severity === "观察")).length;
  if (flips >= 2) {
    return {
      type: "反复",
      previous: last.severity,
      previousDate: last.date,
      note: `该缺陷在"观察"和"处理"之间已来回 ${flips} 次，判定口径不一致，建议统一标准后再定级`,
    };
  }

  const order: Record<string, number> = { 观察: 0, 一般: 1, 严重: 2, 存疑: -1 };
  const now = order[current] ?? -1;
  const before = order[last.severity] ?? -1;

  if (now > before) {
    return {
      type: "升级",
      previous: last.severity,
      previousDate: last.date,
      note: `${last.date} 为${last.severity}，本次${current}，建议提级处理`,
    };
  }
  if (now < before) {
    return {
      type: "降级",
      previous: last.severity,
      previousDate: last.date,
      note: `${last.date} 为${last.severity}，本次${current}，注意是否漏判`,
    };
  }
  if (gap <= REPEAT_WINDOW_DAYS) {
    return {
      type: "延续",
      previous: last.severity,
      previousDate: last.date,
      note: `${last.date} 已报过，状态未变，按延续处理`,
    };
  }
  return {
    type: "延续",
    previous: last.severity,
    previousDate: last.date,
    note: `${last.date} 为${last.severity}，状态未变`,
  };
}

/** 跑一遍全部规则。 */
export function evaluate(flight: Flight, history: LedgerRecord[]): Verdict {
  const defects: Defect[] = [];
  const unresolved: Unresolved[] = [];
  const summary: Record<Severity, number> = { 严重: 0, 一般: 0, 观察: 0, 存疑: 0 };

  for (const d of flight.detections) {
    // P5：置信度不够，不进结论
    if (d.confidence < MIN_CONFIDENCE) {
      unresolved.push({
        detection: d,
        reason: `识别置信度 ${d.confidence}，低于 ${MIN_CONFIDENCE}`,
      });
      summary.存疑 += 1;
      continue;
    }

    const graded = gradeOne(d);
    if (!graded) {
      const spec = DEFECTS[d.defectType];
      unresolved.push({
        detection: d,
        reason: spec
          ? `${spec.title} 缺少 ${d.voltage} 的判定阈值`
          : `缺陷类型 ${d.defectType} 不在字典里`,
      });
      summary.存疑 += 1;
      continue;
    }

    const change = compareHistory(d, graded.severity, history);
    defects.push({ ...d, ...graded, change });
    summary[graded.severity] += 1;
  }

  return { flight, defects, unresolved, summary };
}

/** 有没有必须马上处理的。 */
export function hasCritical(v: Verdict): boolean {
  return v.defects.some((d) => d.severity === "严重" && d.change.type !== "反复");
}
