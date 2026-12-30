import { randomUUID } from "node:crypto";
import { conversation, logMessage } from "@/lib/server";
import { guidedNavigation, requestedNavigation, managerPrompt, type ManagerContext } from "@xinyang/db-agent";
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
      const heartbeat = setInterval(() => emit(": waiting\n\n"), 8000);
      let release: (() => void) | undefined;
      let cleanup: (() => void) | undefined;
      try {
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
            if (!event.isError && ["open_workspace","plot_metric","run_diagnosis","focus_workspace"].includes(event.toolName)) {
              const action = event.result?.details?.action;
              if (action) send({ type:"action", action });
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
        send({ type:"error", message:/DEEPSEEK_API_KEY|当前对话|此页不支持/.test(reason) ? reason : "任务未完成，请检查数据库和模型连接后重试。" });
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
