/**
 * 识别层：把"看到什么"变成结构化数据。
 *
 * 现在只有 CSV 一种来源（识别结果可以是模型给的、也可以是第三方软件导出的）。
 * 接真模型时只加一个 detect/xxx.ts，规则层一行都不用改。
 */
import { readFileSync } from "node:fs";
import type { Detection, Flight } from "../domain/types.ts";

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (const ch of line) {
    if (ch === '"') {
      quoted = !quoted;
    } else if (ch === "," && !quoted) {
      out.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

export function readCsv(path: string): Flight {
  const raw = readFileSync(path, "utf8").replace(/^\uFEFF/, "");
  const lines = raw.split(/\r?\n/).filter((l) => l.trim() && !l.startsWith("#"));
  if (lines.length < 2) throw new Error("CSV 至少要有表头和一行数据");

  const head = splitCsvLine(lines[0]);
  const need = ["line", "voltage", "tower", "part", "defectType", "value", "confidence", "photo"];
  for (const k of need) {
    if (!head.includes(k)) throw new Error(`CSV 缺少列：${k}`);
  }
  const idx = (k: string) => head.indexOf(k);

  const detections: Detection[] = [];
  let line = "";
  let voltage = "";
  // 日期从文件名里取（城东线_2026-11-15.csv），取不到再用今天
  const fromName = path.match(/(\d{4}-\d{2}-\d{2})/);
  const date = fromName ? fromName[1] : new Date().toISOString().slice(0, 10);

  for (const l of lines.slice(1)) {
    const c = splitCsvLine(l);
    line = c[idx("line")] || line;
    voltage = c[idx("voltage")] || voltage;
    detections.push({
      line,
      voltage,
      tower: c[idx("tower")],
      part: c[idx("part")],
      defectType: c[idx("defectType")],
      value: Number(c[idx("value")] ?? 0),
      confidence: Number(c[idx("confidence")] ?? 1),
      photo: c[idx("photo")] ?? "",
    });
  }

  return { line, voltage, date, detections };
}
