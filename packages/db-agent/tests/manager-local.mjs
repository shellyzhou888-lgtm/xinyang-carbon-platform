// Run only with a local, populated 2025 trial fixture. No model client or remote API.
import assert from "node:assert/strict";
import { Agent } from "@earendil-works/pi-agent-core";
import { createAssistantMessageEventStream } from "@earendil-works/pi-ai";
import { managerActions } from "../src/manager-actions.ts";
import { initPool, closePool } from "../src/db.ts";

const url = new URL(process.env.DATABASE_URL);
assert(url.hostname === "localhost" && url.pathname === "/green_trial69" &&
  url.searchParams.get("host")?.startsWith("/private/tmp/gsdb."));
initPool(url.toString());
const pending = [
  ["open_workspace", {page:"用能分析", year:2025}],
  ["plot_metric", {metric:"月度综合能耗", year:2025}],
  ["run_diagnosis", {year:2025}],
];
const results = [];
const agent = new Agent({
  initialState:{tools:managerActions, model:{id:"fixture", provider:"local", api:"fixture"}},
  toolExecution:"sequential",
  streamFn() {
    const stream = createAssistantMessageEventStream();
    const call = pending.shift();
    const message = {
      role:"assistant", model:"fixture", provider:"local", api:"fixture", timestamp:Date.now(),
      content:call ? [{type:"toolCall", id:call[0], name:call[0], arguments:call[1]}] : [{type:"text",text:"完成"}],
      stopReason:call ? "toolUse" : "stop",
    };
    stream.push({type:"start",partial:message});
    stream.push({type:"done",reason:message.stopReason,message});
    stream.end();
    return stream;
  },
});
agent.subscribe(event => {
  if (event.type === "tool_execution_end") results.push(event.isError ? "error" : event.result.details.action.kind);
});
try {
  await agent.prompt("打开2025年用能分析，绘制月度能耗图，运行能碳诊断。");
  assert.deepEqual(results, ["navigate","chart","diagnosis"]);
  console.log("Pi sequential local tools passed",results);
} finally { await closePool(); }
