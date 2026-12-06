import { test } from "node:test";
import assert from "node:assert/strict";
import { parse, buildRoute } from "../src/agents/route.ts";
import { createSession, sliceFor } from "../src/core/session.ts";
import { dispatch, useAgent } from "../src/core/router.ts";
import type { Verdict } from "../src/domain/types.ts";

test("航线：从一句话里取出起止塔号和高度", () => {
  const p = parse("城东线 12 到 15 号塔，高 30 米");
  assert.deepEqual(p, { line: "城东线", from: "12", to: "15", altitude: 30 });
});

test("航线：缺塔号就听不懂，不猜", () => {
  assert.equal(parse("帮我飞一下"), null);
});

test("航线：倒序和低高度都给警告", () => {
  const r = buildRoute({ line: "城东线", from: "15", to: "12", altitude: 8 }, "城东线");
  assert.equal(r.waypoints.length, 4);
  assert.ok(r.warnings.some((w) => w.includes("倒序")));
  assert.ok(r.warnings.some((w) => w.includes("低于安全下限")));
});

test("切片：航线 agent 拿不到缺陷", () => {
  const s = createSession("t-slice");
  s.context.verdict = {
    flight: { line: "城东线", voltage: "110kV", date: "2026-12-06", detections: [] },
    defects: [],
    unresolved: [],
    summary: { 严重: 0, 一般: 0, 观察: 0, 存疑: 0 },
  } as Verdict;
  const slice = sliceFor("route", s.context);
  assert.equal("defects" in slice, false);
  assert.equal(slice.line, "城东线");
});

test("工单：没有缺陷单就拒绝，不编", async () => {
  const s = createSession("t-nowork");
  s.selected = "workflow";
  const res = await dispatch(s, "派工");
  assert.equal(res.ok, false);
  assert.match(res.output, /还没缺陷单/);
});

test("三个 agent 串起来：航线 → 缺陷 → 工单，上下文会传下去", async () => {
  const s = createSession("t-chain");
  assert.match(useAgent(s, "route"), /航线/);

  const r1 = await dispatch(s, "城东线 12 到 15 号塔，高 30 米");
  assert.equal(r1.ok, true);
  assert.ok(s.context.route);

  assert.match(useAgent(s, "defect"), /缺陷/);
  const r2 = await dispatch(s, "data/sample/城东线_2026-12-06.csv");
  assert.equal(r2.ok, true);
  assert.ok(s.context.verdict);

  assert.match(useAgent(s, "workflow"), /工单/);
  const r3 = await dispatch(s, "派工");
  assert.equal(r3.ok, true);
  assert.equal(s.context.orders?.length, 6);
});

test("每个 agent 都发同样的事件，前端不用改", async () => {
  const s = createSession("t-events");
  useAgent(s, "route");
  const res = await dispatch(s, "城东线 1 到 3 号塔，高 30 米");
  const types = res.events.map((e) => e.type);
  assert.ok(types.includes("agent.started"));
  assert.ok(types.includes("result.ready"));
  assert.ok(types.includes("agent.finished"));
});
