/**
 * 事件总线。
 *
 * 所有 agent 的动作都通过这里发事件，前端只认 type、不认 payload 细节。
 * 好处很实际：后来加第四个 agent，前端一行不用改。
 */
import type { AgentEvent, AgentId, EventType, Session } from "../domain/types.ts";

export class Bus {
  seq = 0;
  events: AgentEvent[] = [];
  session: Session;

  constructor(session: Session) {
    this.session = session;
  }

  emit(agent: AgentId, type: EventType, payload: Record<string, unknown> = {}): AgentEvent {
    const ev: AgentEvent = {
      seq: ++this.seq,
      at: new Date().toISOString(),
      sessionId: this.session.id,
      agent,
      type,
      payload,
    };
    this.events.push(ev);
    return ev;
  }

  /** 人话版，CLI 里直接打出来 */
  static line(ev: AgentEvent): string {
    switch (ev.type) {
      case "agent.started":
        return `▸ ${ev.agent} 开始：${String(ev.payload.input ?? "")}`;
      case "tool.called":
        return `  · 调用 ${String(ev.payload.tool)}`;
      case "result.ready":
        return `  ✓ ${String(ev.payload.summary ?? "有结果")}`;
      case "needs.confirm":
        return `  ! 需要人确认：${String(ev.payload.why ?? "")}`;
      case "agent.failed":
        return `  ✗ ${String(ev.payload.reason ?? "失败")}`;
      case "agent.message":
        return `  ${String(ev.payload.text ?? "")}`;
      case "agent.finished":
        return `▸ ${ev.agent} 结束`;
      default:
        return `  ${ev.type}`;
    }
  }
}
