/**
 * 航线 agent。
 *
 * 输入是一句人话，输出是结构化的航线对象。听不懂就问，不猜。
 * 这里的解析是规则匹配，不是模型——面试被问就直说：够用的地方不用模型，
 * 因为它要求的是确定性，不是想象力。
 */
import type { AgentId, Route, Waypoint } from "../domain/types.ts";
import { Bus } from "../core/bus.ts";
import type { Session } from "../domain/types.ts";

export const AGENT: AgentId = "route";

/** 默认档距，米。真实项目里从台账取，这里先给常数。 */
const DEFAULT_SPAN_M = 60;
/** 默认飞行速度，米/分钟。多旋翼巡检一般 5-8 m/s。 */
const SPEED_M_PER_MIN = 240;
/** 最低安全飞行高度，米 */
const MIN_ALTITUDE = 15;

interface Parsed {
  line?: string;
  from: string;
  to: string;
  altitude: number;
}

export function parse(input: string): Parsed | null {
  const towers = [...input.matchAll(/(\d+)\s*号?塔?/g)].map((m) => m[1]);
  const alt = input.match(/高(?:度)?\s*(\d+)/);
  const line = input.match(/([\u4e00-\u9fa5]{2,6}线)/);
  if (towers.length < 2 && !(towers.length === 1 && input.includes("单塔"))) return null;
  const from = towers[0];
  const to = towers.length >= 2 ? towers[1] : towers[0];
  return {
    line: line?.[1],
    from,
    to,
    altitude: alt ? Number(alt[1]) : 30,
  };
}

export function buildRoute(p: Parsed, line: string): Route {
  const from = Number(p.from);
  const to = Number(p.to);
  const step = to >= from ? 1 : -1;
  const waypoints: Waypoint[] = [];
  const warnings: string[] = [];

  for (let t = from; step > 0 ? t <= to : t >= to; t += step) {
    waypoints.push({ tower: String(t), altitude: p.altitude, legM: waypoints.length === 0 ? 0 : DEFAULT_SPAN_M });
  }

  // 航线检查：这三条是规则，不是建议
  if (from === to) warnings.push("起止塔号相同，只会拍一座塔，确认是否漏填");
  if (to < from) warnings.push("起止塔号是倒序，已按倒序生成，确认飞行方向");
  if (p.altitude < MIN_ALTITUDE) {
    warnings.push(`飞行高度 ${p.altitude} 米低于安全下限 ${MIN_ALTITUDE} 米`);
  }
  const towers = waypoints.map((w) => w.tower);
  if (new Set(towers).size !== towers.length) warnings.push("航点里有重复塔号");

  const distanceM = (waypoints.length - 1) * DEFAULT_SPAN_M;
  return {
    line,
    from: p.from,
    to: p.to,
    altitude: p.altitude,
    waypoints,
    distanceM,
    estMinutes: Math.max(1, Math.round(distanceM / SPEED_M_PER_MIN)),
    warnings,
  };
}

export interface AgentResult {
  ok: boolean;
  output: string;
  patch?: Record<string, unknown>;
}

export async function run(input: string, session: Session, bus: Bus, line?: string): Promise<AgentResult> {
  bus.emit(AGENT, "agent.started", { input });
  const p = parse(input);
  if (!p) {
    bus.emit(AGENT, "agent.failed", {
      reason: "听不懂。需要：线路名、起始塔号、结束塔号、飞行高度。例如「城东线 12 到 15 号塔，高 30 米」",
    });
    return {
      ok: false,
      output: "没说清。给我线路名、起止塔号、高度，比如：城东线 12 到 15 号塔，高 30 米",
    };
  }

  const lineName = p.line ?? line ?? "未命名线路";
  bus.emit(AGENT, "tool.called", { tool: "buildRoute", args: { from: p.from, to: p.to, altitude: p.altitude } });
  const route = buildRoute(p, lineName);

  bus.emit(AGENT, "result.ready", {
    summary: `${route.waypoints.length} 个航点，${route.distanceM} 米，约 ${route.estMinutes} 分钟`,
    waypoints: route.waypoints.length,
    warnings: route.warnings.length,
  });
  if (route.warnings.length > 0) {
    bus.emit(AGENT, "needs.confirm", { why: route.warnings.join("；") });
  }
  bus.emit(AGENT, "agent.finished", {});

  const out = [
    `${route.line}　${route.from} → ${route.to} 号塔，高度 ${route.altitude} 米`,
    `航点 ${route.waypoints.length} 个，总长 ${route.distanceM} 米，预计 ${route.estMinutes} 分钟`,
    route.warnings.length ? `注意：${route.warnings.join("；")}` : "航线检查无异常",
  ].join("\n");

  return { ok: true, output: out, patch: { route } };
}
