/**
 * CLI：先出草稿，人签了字才算报告。
 *
 * 退出码是给别人用的接口：
 *   0  全部正常
 *   1  有严重缺陷，必须处理
 *   2  参数或输入有问题，没跑成
 *   3  有判不了的没确认 / 没签字，报告不成立
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readCsv } from "../detect/csv.ts";
import { evaluate, hasCritical } from "../rules/index.ts";
import { renderReport } from "../report/render.ts";
import { readHistory, appendRecords } from "../store/ledger.ts";
import type { LedgerRecord } from "../domain/types.ts";

const REPORT_DIR = "reports";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}
function has(name: string): boolean {
  return process.argv.includes(`--${name}`);
}

function usage(): never {
  console.log(`电力线路巡检助手

  draft   --flight <csv> [--out <目录>]        出草稿报告，不落台账
  approve --flight <csv> --by <姓名> --comment <意见> [--confirm-unresolved]
                                               签字，落终版报告 + 台账

退出码：0 正常 / 1 有严重缺陷 / 2 参数错 / 3 有判不了的未确认`);
  process.exit(2);
}

const cmd = process.argv[2];
const flightPath = arg("flight");
if (!cmd || !flightPath) usage();

let flight;
try {
  flight = readCsv(flightPath);
} catch (err) {
  console.error(`读取失败：${(err as Error).message}`);
  process.exit(2);
}

const history = readHistory();
const verdict = evaluate(flight, history);
const outDir = arg("out") ?? REPORT_DIR;
const stamp = flight.date.replaceAll("-", "");
const base = join(outDir, `${stamp}_${flight.line}`);

mkdirSync(outDir, { recursive: true });

if (cmd === "draft") {
  const md = renderReport(verdict, { draft: true }, false);
  const p = `${base}.draft.md`;
  writeFileSync(p, md, "utf8");
  console.log(summarize());
  console.log(`草稿：${p}`);
  process.exit(verdict.unresolved.length > 0 ? 3 : hasCritical(verdict) ? 1 : 0);
}

if (cmd === "approve") {
  const by = arg("by");
  const comment = arg("comment") ?? "";
  if (!by) {
    console.error("签字必须写 --by <姓名>");
    process.exit(2);
  }
  const confirmed = has("confirm-unresolved");
  if (verdict.unresolved.length > 0 && !confirmed) {
    console.error(
      `还有 ${verdict.unresolved.length} 项规则判不了，没确认不能签字。\n` +
        `看完这些项、确认无误后，加 --confirm-unresolved 重新执行。`,
    );
    process.exit(3);
  }

  const at = new Date().toISOString();
  const md = renderReport(verdict, { draft: false, approvedBy: by, comment, at }, confirmed);
  const p = `${base}.md`;
  writeFileSync(p, md, "utf8");

  const records: LedgerRecord[] = verdict.defects.map((d) => ({
    date: flight.date,
    line: d.line,
    voltage: d.voltage,
    tower: d.tower,
    part: d.part,
    defectType: d.defectType,
    severity: d.severity,
    basis: d.basis,
    action: d.action,
    photo: d.photo,
    approvedBy: by,
    comment,
  }));
  const dir = appendRecords(records);

  console.log(summarize());
  console.log(`报告：${p}`);
  console.log(`台账：${dir}/records.jsonl（${records.length} 条）`);
  process.exit(hasCritical(verdict) ? 1 : 0);
}

usage();

function summarize(): string {
  const s = verdict.summary;
  return [
    `${flight.line}（${flight.voltage}）`,
    `缺陷 ${verdict.defects.length} 条：严重 ${s["严重"]} / 一般 ${s["一般"]} / 观察 ${s["观察"]}`,
    `判不了 ${verdict.unresolved.length} 项`,
  ].join("　");
}
