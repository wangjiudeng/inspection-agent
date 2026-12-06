/**
 * 缺陷 agent。
 *
 * 识别结果进来，结构化缺陷单出去。定级全在规则层，模型说了不算。
 * 判不了的明确列出来，不并进"观察"。
 */
import type { AgentId, Session, Verdict } from "../domain/types.ts";
import { Bus } from "../core/bus.ts";
import { readCsv } from "../detect/csv.ts";
import { evaluate } from "../rules/index.ts";
import { readHistory } from "../store/ledger.ts";

export const AGENT: AgentId = "defect";

export interface AgentResult {
  ok: boolean;
  output: string;
  patch?: Record<string, unknown>;
}

export async function run(input: string, session: Session, bus: Bus): Promise<AgentResult> {
  bus.emit(AGENT, "agent.started", { input });

  const path = input.trim().replace(/^["'「]|["'」]$/g, "");
  if (!path.endsWith(".csv")) {
    bus.emit(AGENT, "agent.failed", { reason: "给我一个识别结果 CSV 的路径，比如 data/sample/城东线_2026-12-06.csv" });
    return { ok: false, output: "给我识别结果的 CSV 路径。没有 CSV 的话，先让识别那边导出。" };
  }

  let flight;
  try {
    flight = readCsv(path);
  } catch (err) {
    const reason = (err as Error).message;
    bus.emit(AGENT, "agent.failed", { reason });
    return { ok: false, output: `读不了这个文件：${reason}` };
  }

  bus.emit(AGENT, "tool.called", { tool: "readCsv", args: { path, rows: flight.detections.length } });
  const history = readHistory();
  bus.emit(AGENT, "tool.called", { tool: "readHistory", args: { records: history.length } });

  const verdict: Verdict = evaluate(flight, history);
  const s = verdict.summary;

  bus.emit(AGENT, "result.ready", {
    summary: `缺陷 ${verdict.defects.length} 条（严重 ${s["严重"]} / 一般 ${s["一般"]} / 观察 ${s["观察"]}），判不了 ${verdict.unresolved.length} 项`,
    severe: s["严重"],
    unresolved: verdict.unresolved.length,
  });

  // 判不了就卡住，不许往下走
  if (verdict.unresolved.length > 0) {
    bus.emit(AGENT, "needs.confirm", {
      why: `${verdict.unresolved.length} 项规则判不了，需人看：` +
        verdict.unresolved.map((u) => `${u.detection.tower}号塔 ${u.reason}`).join("；"),
      items: verdict.unresolved.length,
    });
  }
  bus.emit(AGENT, "agent.finished", {});

  const severeList = verdict.defects
    .filter((d) => d.severity === "严重")
    .map((d) => `  · ${d.tower} 号塔 ${d.part} ${d.defectType}：${d.basis}（${d.change.type}）`)
    .join("\n");

  const out = [
    `${flight.line}（${flight.voltage}）${flight.date}`,
    `缺陷 ${verdict.defects.length} 条：严重 ${s["严重"]} / 一般 ${s["一般"]} / 观察 ${s["观察"]}`,
    severeList ? `严重项：\n${severeList}` : "无严重缺陷",
    verdict.unresolved.length
      ? `判不了 ${verdict.unresolved.length} 项：\n` +
        verdict.unresolved.map((u) => `  · ${u.detection.tower} 号塔：${u.reason}`).join("\n")
      : "全部进入判定",
  ].join("\n");

  return { ok: true, output: out, patch: { verdict } };
}
