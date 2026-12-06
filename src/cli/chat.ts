/**
 * 交互入口：选一个 agent，跟它对话。
 *
 * 支持三种用法：
 *   node src/cli/chat.ts                         交互
 *   node src/cli/chat.ts --script "a|b|c"        跑一串命令（演示 / 测试用）
 *   node src/cli/chat.ts --session <id>          接着上次的会话
 */
import { createInterface } from "node:readline";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Session } from "../domain/types.ts";
import { AGENTS } from "../domain/types.ts";
import { createSession, loadSession, saveSession, SESSION_DIR } from "../core/session.ts";
import { dispatch, useAgent } from "../core/router.ts";
import { Bus } from "../core/bus.ts";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}

const sessionArg = arg("session");
let session: Session = sessionArg ? loadSession(sessionArg) : createSession();

function banner(): void {
  console.log("");
  console.log("  巡检平台　三个 agent 共用一个会话");
  console.log(`  当前：${AGENTS[session.selected].title} agent`);
  console.log("  /use route|defect|workflow   切换　/context 看上下文　/export 导出网页　/quit 退出");
  console.log("");
}

async function handle(line: string): Promise<void> {
  const text = line.trim();
  if (!text) return;

  if (text === "/quit") {
    console.log(`会话已存：${join(SESSION_DIR, session.id + ".json")}`);
    process.exit(0);
  }
  if (text === "/context") {
    const c = session.context;
    console.log("  ── 共享上下文 ──");
    console.log(`  航线：${c.route ? `${c.route.line} ${c.route.from}→${c.route.to}，${c.route.waypoints.length} 航点` : "（空）"}`);
    console.log(`  缺陷：${c.verdict ? `${c.verdict.defects.length} 条，判不了 ${c.verdict.unresolved.length} 项` : "（空）"}`);
    console.log(`  工单：${c.orders ? `${c.orders.length} 条` : "（空）"}`);
    console.log("");
    return;
  }
  if (text === "/export") {
    const p = exportHtml(session);
    console.log(`  已导出：${p}`);
    console.log("");
    return;
  }
  if (text.startsWith("/use")) {
    const name = text.split(/\s+/)[1] ?? "";
    console.log("  " + useAgent(session, name));
    console.log("");
    return;
  }

  const res = await dispatch(session, text);
  for (const ev of res.events) console.log(Bus.line(ev));
  console.log("");
  console.log(res.output);
  console.log("");
}

/**
 * 导出成自包含网页：事件内联进 HTML，前端只按 type 分发渲染。
 * 这一块对应真实项目里的"业务只说干了什么，页面自己知道怎么画"。
 */
function exportHtml(s: Session): string {
  const data = JSON.stringify(s).replace(/</g, "\\u003c");
  const tpl = readFileSync(new URL("../report/page.html", import.meta.url), "utf8");
  const html = tpl.replace("/*__SESSION__*/null", data);
  const p = join("reports", `session-${s.id}.html`);
  writeFileSync(p, html, "utf8");
  return p;
}

if (existsSync(join(SESSION_DIR, `${session.id}.json`))) saveSession(session);

const script = arg("script");
if (script) {
  for (const cmd of script.split("|")) {
    console.log(`\n> ${cmd.trim()}`);
    await handle(cmd);
  }
  console.log(`会话已存：${join(SESSION_DIR, session.id + ".json")}`);
  process.exit(0);
}

const rl = createInterface({ input: process.stdin, output: process.stdout });
banner();
rl.prompt();
rl.on("line", async (l) => {
  await handle(l);
  rl.prompt();
});
