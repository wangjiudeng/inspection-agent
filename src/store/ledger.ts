/**
 * 台账：每一次签字件的原始记录。
 *
 * 按月一个目录，目录里两份文件：
 *   records.jsonl  一条缺陷一行，机器读
 *   index.jsonl    一次巡检一行，查历史先读这个，再回去翻明细
 *
 * 归档只搬目录、不改文件名、不删签字件，所以查历史不用管在哪个月。
 */
import { existsSync, mkdirSync, appendFileSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { LedgerRecord } from "../domain/types.ts";

export const LEDGER_ROOT = "data/ledger";

function monthOf(iso: string): string {
  return iso.slice(0, 7);
}

export function appendRecords(records: LedgerRecord[], root = LEDGER_ROOT): string {
  if (records.length === 0) return "";
  const month = monthOf(records[0].date);
  const dir = join(root, month);
  mkdirSync(dir, { recursive: true });

  const recFile = join(dir, "records.jsonl");
  const idxFile = join(dir, "index.jsonl");
  const isNewFile = !existsSync(recFile);

  appendFileSync(recFile, records.map((r) => JSON.stringify(r)).join("\n") + "\n", "utf8");
  if (isNewFile) {
    appendFileSync(recFile, "", "utf8");
  }

  const line = records[0].line;
  appendFileSync(
    idxFile,
    JSON.stringify({
      date: records[0].date,
      line,
      voltage: records[0].voltage,
      towers: [...new Set(records.map((r) => r.tower))].length,
      defects: records.length,
      severe: records.filter((r) => r.severity === "严重").length,
      approvedBy: records[0].approvedBy,
    }) + "\n",
    "utf8",
  );

  return dir;
}

/** 读全部历史。按月目录排列，跨归档目录一样能读到。 */
export function readHistory(root = LEDGER_ROOT): LedgerRecord[] {
  if (!existsSync(root)) return [];
  const out: LedgerRecord[] = [];
  const months = readdirSync(root)
    .filter((d) => statSync(join(root, d)).isDirectory())
    .sort();
  for (const m of months) {
    const p = join(root, m, "records.jsonl");
    if (!existsSync(p)) continue;
    for (const ln of readFileSync(p, "utf8").split("\n")) {
      if (!ln.trim()) continue;
      try {
        out.push(JSON.parse(ln) as LedgerRecord);
      } catch {
        // 坏行跳过，不要因为一行脏数据让整次巡检跑不动
      }
    }
  }
  return out;
}

/** 同一基塔的全部历史，按时间倒序。报告里的"历史对比"就靠这个。 */
export function historyOfTower(
  line: string,
  tower: string,
  history: LedgerRecord[],
): LedgerRecord[] {
  return history
    .filter((r) => r.line === line && r.tower === tower)
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
}
