import { test } from "node:test";
import assert from "node:assert/strict";
import { gradeOne, compareHistory, evaluate } from "../src/rules/index.ts";
import type { Detection, LedgerRecord } from "../src/domain/types.ts";

const base: Detection = {
  line: "城东线",
  voltage: "110kV",
  tower: "12",
  part: "左相绝缘子",
  defectType: "insulator_broken",
  value: 8,
  confidence: 0.9,
  photo: "a.jpg",
};

test("P1 绝缘子破损按面积分档", () => {
  assert.equal(gradeOne({ ...base, value: 35 })?.severity, "严重");
  assert.equal(gradeOne({ ...base, value: 20 })?.severity, "一般");
  assert.equal(gradeOne({ ...base, value: 8 })?.severity, "观察");
});

test("P1 定级依据写成人话", () => {
  const g = gradeOne({ ...base, value: 35 });
  assert.match(g!.basis, /破损面积 35%/);
});

test("P2 树障按电压等级查安全距离，不是写死的", () => {
  const t = { ...base, defectType: "tree_hazard" };
  assert.equal(gradeOne({ ...t, value: 3.2 })?.severity, "严重"); // 110kV 标准 4.0
  assert.equal(gradeOne({ ...t, value: 5.2 })?.severity, "一般"); // 4.0 ~ 6.0
  assert.equal(gradeOne({ ...t, value: 7 })?.severity, "观察");
  assert.equal(gradeOne({ ...t, voltage: "10kV", value: 2 })?.severity, "一般"); // 10kV 标准 1.5
});

test("P5 字典里没有的类型判不了，不给等级", () => {
  assert.equal(gradeOne({ ...base, defectType: "bird_nest" }), null);
});

test("P3 历史为空算首次", () => {
  const c = compareHistory(base, "观察", []);
  assert.equal(c.type, "首次");
});

test("P4 等级升上去要标升级并带上次依据", () => {
  const h: LedgerRecord[] = [
    {
      date: "2026-11-15",
      line: "城东线",
      voltage: "110kV",
      tower: "12",
      part: "左相绝缘子",
      defectType: "insulator_broken",
      severity: "观察",
      basis: "破损面积 8%",
      action: "",
      photo: "",
      approvedBy: "张三",
      comment: "",
    },
  ];
  const c = compareHistory(base, "严重", h);
  assert.equal(c.type, "升级");
  assert.equal(c.previous, "观察");
  assert.match(c.note, /2026-11-15/);
});

test("P4 结论来回横跳三次以上标反复", () => {
  const mk = (date: string, severity: LedgerRecord["severity"]): LedgerRecord => ({
    date,
    line: "城东线",
    voltage: "110kV",
    tower: "12",
    part: "左相绝缘子",
    defectType: "insulator_broken",
    severity,
    basis: "",
    action: "",
    photo: "",
    approvedBy: "张三",
    comment: "",
  });
  const h = [mk("2026-11-01", "观察"), mk("2026-11-10", "一般"), mk("2026-11-20", "观察"), mk("2026-11-25", "一般")];
  assert.equal(compareHistory(base, "观察", h).type, "反复");
});

test("整体评估：低置信度和未知类型都进判不了", () => {
  const v = evaluate(
    {
      line: "城东线",
      voltage: "110kV",
      date: "2026-12-06",
      detections: [
        { ...base, value: 35, confidence: 0.93 },
        { ...base, defectType: "bird_nest", confidence: 0.83 },
        { ...base, value: 20, confidence: 0.42 },
      ],
    },
    [],
  );
  assert.equal(v.defects.length, 1);
  assert.equal(v.unresolved.length, 2);
  assert.equal(v.summary["存疑"], 2);
});
