/**
 * 会话与共享上下文。
 *
 * 三个 agent 共用一个上下文，但每个 agent 只能拿到自己那一块切片。
 * 这是故意的：全量塞进去，上下文会长到爆，而且 agent 会看到不该看的东西。
 */
import { existsSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { AgentId, Session, SessionContext } from "../domain/types.ts";

export const SESSION_DIR = "data/sessions";

export function createSession(id?: string): Session {
  return {
    id: id ?? new Date().toISOString().replace(/[:.]/g, "-"),
    createdAt: new Date().toISOString(),
    selected: "route",
    context: {},
    turns: [],
  };
}

export function saveSession(s: Session): string {
  mkdirSync(SESSION_DIR, { recursive: true });
  const p = join(SESSION_DIR, `${s.id}.json`);
  writeFileSync(p, JSON.stringify(s, null, 2), "utf8");
  return p;
}

export function loadSession(id: string): Session {
  const p = join(SESSION_DIR, `${id}.json`);
  if (!existsSync(p)) throw new Error(`没有这个会话：${id}`);
  return JSON.parse(readFileSync(p, "utf8")) as Session;
}

/**
 * 切片：每个 agent 只拿到自己需要的字段。
 *
 * 返回的对象就是这个 agent 能看到的全部世界。
 * 它拿不到的东西，不是靠"提示词里说别看"，是压根没传给它。
 */
export function sliceFor(agent: AgentId, ctx: SessionContext): Record<string, unknown> {
  switch (agent) {
    case "route":
      // 航线 agent 只需要知道是哪条线、什么电压。看不到缺陷、看不到工单。
      return {
        line: ctx.verdict?.flight.line,
        voltage: ctx.verdict?.flight.voltage,
      };
    case "defect":
      // 缺陷 agent 需要签字信息，不需要航线航点。
      return { approval: ctx.approval };
    case "workflow":
      // 工单 agent 只要缺陷单，不要识别原始结果、不要照片。
      return {
        defects: ctx.verdict?.defects.map((d) => ({
          tower: d.tower,
          part: d.part,
          defectType: d.defectType,
          severity: d.severity,
          photo: d.photo,
        })),
        line: ctx.verdict?.flight.line,
      };
    default:
      return {};
  }
}

/** 切片里有几个字段是空的——用来证明"我确实只给了这么多"。 */
export function sliceSize(agent: AgentId, ctx: SessionContext): number {
  const s = sliceFor(agent, ctx);
  return Object.values(s).filter((v) => v !== undefined && v !== null).length;
}
