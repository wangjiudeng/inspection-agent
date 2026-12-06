/**
 * 工单 agent。
 *
 * 只吃缺陷 agent 产出的结构化缺陷单（或上下文里的缺陷），不吃自然语言。
 * 这就是"agent 之间别传话"的落点：传对象，不传一段话。
 */
import type { AgentId, Session, WorkOrder } from "../domain/types.ts";
import { Bus } from "../core/bus.ts";

export const AGENT: AgentId = "workflow";

/** 处理时限按等级定，代码算，不由模型拍。 */
const SLA_DAYS: Record<string, number> = { 严重: 3, 一般: 30, 观察: 90 };

export interface AgentResult {
  ok: boolean;
  output: string;
  patch?: Record<string, unknown>;
}

function dueDate(base: string, days: number): string {
  const d = new Date(base);
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export async function run(input: string, session: Session, bus: Bus, owner = "巡检班"): Promise<AgentResult> {
  bus.emit(AGENT, "agent.started", { input });

  const defects = session.context.verdict?.defects;
  if (!defects || defects.length === 0) {
    bus.emit(AGENT, "agent.failed", {
      reason: "上下文里没有缺陷单。先选缺陷 agent 跑一次判定，我这边才接得上。",
    });
    return { ok: false, output: "还没缺陷单。先切到缺陷 agent，把 CSV 跑一遍。" };
  }

  const base = session.context.verdict!.flight.date;
  bus.emit(AGENT, "tool.called", { tool: "planOrders", args: { defects: defects.length, owner } });

  const orders: WorkOrder[] = defects
    .filter((d) => d.change.type !== "反复") // 反复的先别派，口径没统一，派了也是白派
    .map((d, i) => ({
      id: `WO-${base.replaceAll("-", "")}-${String(i + 1).padStart(2, "0")}`,
      tower: d.tower,
      part: d.part,
      defectType: d.defectType,
      severity: d.severity,
      dueDate: dueDate(base, SLA_DAYS[d.severity] ?? 30),
      owner,
      state: "待派工",
      sourcePhoto: d.photo,
    }));

  const skipped = defects.filter((d) => d.change.type === "反复").length;

  bus.emit(AGENT, "result.ready", {
    summary: `派工单 ${orders.length} 条，跳过反复项 ${skipped} 条`,
    orders: orders.length,
  });
  if (skipped > 0) {
    bus.emit(AGENT, "needs.confirm", { why: `${skipped} 条状态反复的缺陷未派工，口径统一后再派` });
  }
  bus.emit(AGENT, "agent.finished", {});

  const lines = orders.map(
    (o) => `  ${o.id}　${o.tower} 号塔 ${o.part}　${o.severity}　限 ${o.dueDate}`,
  );
  const out = [
    `派工单 ${orders.length} 条（跳过反复项 ${skipped} 条）`,
    ...lines,
  ].join("\n");

  return { ok: true, output: out, patch: { orders } };
}
