/**
 * 路由。
 *
 * 用户点哪个 agent 就是哪个——不让模型猜意图。
 * 猜错一次，用户就得重新说一遍，比多点一下难受。
 */
import type { AgentId, Session } from "../domain/types.ts";
import { AGENTS } from "../domain/types.ts";
import { Bus } from "./bus.ts";
import { saveSession, sliceFor } from "./session.ts";
import * as routeAgent from "../agents/route.ts";
import * as defectAgent from "../agents/defect.ts";
import * as workflowAgent from "../agents/workflow.ts";

const RUNNERS = {
  route: routeAgent.run,
  defect: defectAgent.run,
  workflow: workflowAgent.run,
};

export interface DispatchResult {
  ok: boolean;
  output: string;
  events: ReturnType<Bus["emit"]>[];
}

export async function dispatch(session: Session, input: string): Promise<DispatchResult> {
  const agent = session.selected;
  const bus = new Bus(session);
  const slice = sliceFor(agent, session.context);

  // 把切片交给 agent，模拟真实环境里的上下文注入
  bus.emit(agent, "agent.message", {
    text: `上下文切片 ${Object.keys(slice).length} 个字段：${Object.keys(slice).join("、") || "空"}`,
  });

  const runner = RUNNERS[agent] as (
    input: string,
    session: Session,
    bus: Bus,
    extra?: string,
  ) => Promise<{ ok: boolean; output: string; patch?: Record<string, unknown> }>;

  const line = session.context.verdict?.flight.line;
  const res = await runner(input, session, bus, line);

  if (res.patch) {
    session.context = { ...session.context, ...res.patch };
  }
  session.turns.push({
    at: new Date().toISOString(),
    agent,
    input,
    output: res.output,
    events: bus.events,
  });
  saveSession(session);

  return { ok: res.ok, output: res.output, events: bus.events };
}

export function useAgent(session: Session, name: string): string {
  if (!(name in AGENTS)) {
    return `没有这个 agent。可选：${Object.keys(AGENTS).join(" / ")}`;
  }
  session.selected = name as AgentId;
  saveSession(session);
  return `已切到「${AGENTS[name as AgentId].title}」agent。它需要：${AGENTS[name as AgentId].needs.join("、")}`;
}
