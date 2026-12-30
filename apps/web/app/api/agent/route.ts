import { randomUUID } from "node:crypto";
import { charts, conversation, logMessage } from "@/lib/server";
import { chartAction, requestedChart, quickPlan, destination, type ManagerAction, guidedNavigation, requestedNavigation, managerPrompt, type ManagerContext } from "@xinyang/db-agent";
import { requestJson } from "@/lib/read-request";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const active = new Map<string, Promise<void>>();

export async function POST(req: Request) {
  const body = await requestJson(req, 16384).catch(() => null) as {
    conversationId?: string; message?: string; context?: ManagerContext;
  } | null;
  const message = typeof body?.message === "string" ? body.message.trim() : "";
  if (!message || message.length > 3000) return Response.json({ error:"请输入 1–3000 字的任务" }, { status:400 });
  const conversationId = typeof body?.conversationId === "string" && /^[a-f0-9-]{36}$/.test(body.conversationId)
    ? body.conversationId : randomUUID();
  const cancel = new AbortController();
  const signal = AbortSignal.any([cancel.signal, req.signal]);
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const emit = (text: string) => { if (!signal.aborted) controller.enqueue(encoder.encode(text)); };
      const send = (event: Record<string, unknown>) => emit(`data: ${JSON.stringify(event)}\n\n`);
      let reportRequested=false;
      function publish(action:ManagerAction) {
        if (action.kind!=="plan") return send({type:"action",action});
        const steps=action.steps.map(step=>{
          if (step.operation==="生成报告" && (reportRequested || /不要|别生成|取消生成/.test(message) || !/(生成|导出|制作|出一份|写一份).{0,30}报告/.test(message)))
            throw new Error("请明确要求生成减碳报告。");
          if (step.operation==="生成报告") reportRequested=true;
          if (step.operation!=="打开页面") return step;
          const page=destination(step.value,step.year);
          if (page.kind!=="navigate") throw new Error("未知页面");
          return {...step,href:page.href};
        });
        send({type:"action",action:{kind:"plan",steps}});
      }
      const heartbeat = setInterval(() => emit(": waiting\n\n"), 8000);
      let release: (() => void) | undefined;
      let cleanup: (() => void) | undefined;
      try {
        const chart=requestedChart(message,body?.context?.year ?? 2025);
        if (chart) {
          send({type:"start",conversationId});
          send({type:"tool_start",id:"filter",name:"筛选园区图表"});
          const action=chartAction(chart.metric,await charts(chart.year),chart);
          send({type:"tool_end",id:"filter",isError:false});
          publish(action);
          send({type:"text",delta:"已生成"+action.title+"。"});
          send({type:"done"});
          return;
        }
        const plan=quickPlan(message,body?.context?.year ?? 2025);
        if (plan) {
          send({type:"start",conversationId});
          publish(plan);
          send({type:"done"});
          return;
        }
        const guided = guidedNavigation(message, body?.context ?? {});
        const direct = guided?.navigation ?? requestedNavigation(message, body?.context ?? {});
        if (direct?.kind === "navigate") {
          send({ type:"start", conversationId });
          send({ type:"action", action:direct });
          if (guided) send({type:"action",action:{kind:"focus",target:guided.target}});
          else send({ type:"text", delta:"正在打开" + direct.title + "。" });
          send({ type:"done" });
          return;
        }
        // An interrupted request can still be cleaning up Pi subscriptions and audit writes.
        // Never attach the next turn to a manager while its previous turn is draining.
        const previous = active.get(conversationId);
        if (previous) {
          await previous;
          if (signal.aborted) return;
          if (active.has(conversationId)) throw new Error("当前对话正在执行任务");
        }
        active.set(conversationId,new Promise<void>(resolve => { release = resolve; }));
        const { agent, sessionId } = await conversation(conversationId);
        if (signal.aborted) return;
        if (agent.state.isStreaming) throw new Error("当前对话正在执行任务");
        send({ type:"start", conversationId });
        let answer = "";
        const abort = () => agent.abort();
        signal.addEventListener("abort", abort);
        const unsubscribe = agent.subscribe((event) => {
          if (event.type === "message_update" && event.assistantMessageEvent.type === "text_delta") {
            answer += event.assistantMessageEvent.delta;
            send({ type:"text", delta:event.assistantMessageEvent.delta });
          } else if (event.type === "tool_execution_start") {
            const label = agent.state.tools.find(tool => tool.name === event.toolName)?.label;
            send({ type:"tool_start", id:event.toolCallId, name:label || event.toolName });
          } else if (event.type === "tool_execution_end") {
            send({ type:"tool_end", id:event.toolCallId, isError:event.isError });
            if (!event.isError && ["open_workspace","plot_metric","run_diagnosis","focus_workspace","plan_workspace"].includes(event.toolName)) {
              const action = event.result?.details?.action;
              if (action) publish(action);
            }
          }
        });
        cleanup = () => { unsubscribe(); signal.removeEventListener("abort", abort); };
        await logMessage(sessionId, "user", message);
        if (signal.aborted) return;
        await agent.prompt(managerPrompt(message, body?.context ?? {}));
        const last = agent.state.messages.at(-1);
        await logMessage(sessionId, "assistant", answer);
        if (last?.role === "assistant" && last.errorMessage) throw new Error("模型响应失败，请稍后重试");
        send({ type:"done" });
      } catch (err) {
        const reason = err instanceof Error ? err.message : "";
        send({ type:"error", message:/DEEPSEEK_API_KEY|当前对话|此页不支持|请明确要求|月份无效|未知页面|所选年份暂无|一次只生成/.test(reason) ? reason : "任务未完成，请检查数据库和模型连接后重试。" });
      } finally {
        clearInterval(heartbeat);
        cleanup?.();
        if (release) { active.delete(conversationId); release(); }
        if (!cancel.signal.aborted) controller.close();
      }
    },
    cancel() { cancel.abort(); },
  });
  return new Response(stream, { headers: { "Content-Type":"text/event-stream; charset=utf-8", "Cache-Control":"no-store, no-transform", "X-Accel-Buffering":"no" } });
}
