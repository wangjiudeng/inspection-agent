/** 巡检平台领域模型。类型和常量，不放逻辑。 */

/** 缺陷等级。存疑单列，不许并进"观察"——并进去就是把"判不了"伪装成"没事"。 */
export type Severity = "严重" | "一般" | "观察" | "存疑";

/** 一条识别结果。value 含义随类型变：破损类是面积百分比，树障类是距离米数。 */
export interface Detection {
  line: string;
  voltage: string;
  tower: string;
  part: string;
  defectType: string;
  value: number;
  confidence: number;
  photo: string;
}

export interface Defect extends Detection {
  severity: Severity;
  basis: string;
  action: string;
  change: Change;
}

export type ChangeType = "首次" | "延续" | "升级" | "降级" | "反复";

export interface Change {
  type: ChangeType;
  previous?: Severity;
  previousDate?: string;
  note: string;
}

export interface Flight {
  line: string;
  voltage: string;
  date: string;
  detections: Detection[];
}

export interface Verdict {
  flight: Flight;
  defects: Defect[];
  unresolved: Unresolved[];
  summary: Record<Severity, number>;
}

export interface Unresolved {
  detection: Detection;
  reason: string;
}

export interface LedgerRecord {
  date: string;
  line: string;
  voltage: string;
  tower: string;
  part: string;
  defectType: string;
  severity: Severity;
  basis: string;
  action: string;
  photo: string;
  approvedBy: string;
  comment: string;
}

// ───────────────────────── 多 agent 部分 ─────────────────────────

/** 三个 agent。用户选谁就是谁，路由不靠模型猜。 */
export type AgentId = "route" | "defect" | "workflow";

export const AGENTS: Record<AgentId, { title: string; needs: string[] }> = {
  route: { title: "航线", needs: ["线路", "起始塔号", "结束塔号", "飞行高度"] },
  defect: { title: "缺陷", needs: ["一次飞行的识别结果"] },
  workflow: { title: "工单", needs: ["缺陷单"] },
};

export interface Waypoint {
  tower: string;
  altitude: number;
  /** 与上一航点的水平距离，米 */
  legM: number;
}

export interface Route {
  line: string;
  from: string;
  to: string;
  altitude: number;
  waypoints: Waypoint[];
  distanceM: number;
  estMinutes: number;
  /** 航线检查发现的问题，空表示没问题 */
  warnings: string[];
}

export type WorkOrderState = "待派工" | "已派工" | "已完工";

export interface WorkOrder {
  id: string;
  tower: string;
  part: string;
  defectType: string;
  severity: Severity;
  /** 处理时限，按等级定，代码算的 */
  dueDate: string;
  owner: string;
  state: WorkOrderState;
  sourcePhoto: string;
}

/** 事件。前端只按 type 分发，不认识 payload 细节也能渲染。 */
export type EventType =
  | "agent.started"
  | "agent.message"
  | "tool.called"
  | "result.ready"
  | "needs.confirm"
  | "agent.failed"
  | "agent.finished";

export interface AgentEvent {
  seq: number;
  at: string;
  sessionId: string;
  agent: AgentId;
  type: EventType;
  /** 结构化结果，前端按 type 决定怎么画 */
  payload: Record<string, unknown>;
}

/** 会话共享上下文。三个 agent 共用一个，但各自只读自己那一块。 */
export interface SessionContext {
  route?: Route;
  verdict?: Verdict;
  /** 缺陷单：缺陷 agent 产出、工单 agent 消费。结构化对象，不是一段话 */
  orders?: WorkOrder[];
  /** 签字信息，缺陷 agent 用 */
  approval?: { by: string; comment: string; at: string };
}

export interface Turn {
  at: string;
  agent: AgentId;
  input: string;
  output: string;
  events: AgentEvent[];
}

export interface Session {
  id: string;
  createdAt: string;
  /** 当前选中的 agent */
  selected: AgentId;
  context: SessionContext;
  turns: Turn[];
}
