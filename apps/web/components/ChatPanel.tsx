"use client";

import { guideCommand, highlight, waitForWorkspace, workspaceItems } from "@/lib/workspace-guide";
import { executeStep } from "@/lib/workspace-operations";
import { useLiveVoice } from "./useLiveVoice";
import { useVoice } from "./VoiceAssistant";
import MetricChart from "./MetricChart";
import Link from "next/link";
import type { ManagerAction } from "@xinyang/db-agent";
import { useEffect, useRef, useState } from "react";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import Markdown from "./Markdown";
import { useHealth } from "./HealthContext";

type Report = {kind:"report";html:string;year:number};
type Msg = { role: "user" | "assistant"; text: string; tools: { id:string; name:string; state:string }[]; actions: (ManagerAction|Report)[]; error?: string };

/** Turns configuration errors into an instruction instead of a raw stack message. */
const friendly = (message: string) =>
  /DEEPSEEK_API_KEY/.test(message) ? "AI 助手尚未配置模型密钥：请在项目根目录 .env 中添加 DEEPSEEK_API_KEY 后重启网站。"
  : /HTTP 401/.test(message) ? "登录已过期，请刷新页面重新登录。"
  : message;

const EXAMPLES = ["本页有哪些图表？", "打开排放分析，再标出年度排放额度使用率", "打开绿色家居片区，再定位万华生态", "企业名录搜索光电", "生成 2025 年减碳策略报告", "画出 2025 年月度能耗和碳排放趋势", "运行 2025 年能碳诊断，列出优先策略并打开定位溯源"];

function ReportLink({report}:{report:Report}) {
  const [url,setUrl]=useState("");
  useEffect(()=>{
    const href=URL.createObjectURL(new Blob([report.html],{type:"text/html;charset=utf-8"}));
    setUrl(href);
    return ()=>URL.revokeObjectURL(href);
  },[report]);
  return url ? <section className="manager-result"><a href={url} target="_blank" rel="noopener noreferrer">{report.year} 年减碳策略报告 · 打开打印或另存 PDF ↗</a></section> : null;
}

function Result({ action }: { action: ManagerAction|Report }) {
  if (action.kind === "report") return <ReportLink report={action} />;
  if (action.kind === "plan") return null;
  if (action.kind === "focus") return null;
  if (action.kind === "chart") return <section className="manager-result">
    <b>{action.title}</b>
    <MetricChart rows={action.rows} label={action.title} unit={action.unit} kind={action.style} />
    <details><summary>查看数据 · {action.unit}</summary>
      {action.rows.map((row,i) => <div key={i}>{row.name}　{row.value ?? "缺失"}</div>)}
    </details>
  </section>;
  return <section className="manager-result">
    <Link href={action.href}>{action.title} ↗</Link>
    {action.kind === "diagnosis" && <>
      {action.findings.length > 0 && <details open><summary>重点问题</summary>{action.findings.map((f,i) => <p key={i}>{f}</p>)}</details>}
      {action.strategies.length > 0 && <details><summary>候选策略</summary>{action.strategies.map((f,i) => <p key={i}>{f}</p>)}</details>}
      <b>{action.forecast}</b>{action.gaps.map((g,i) => <p key={i}>{g}</p>)}
    </>}
  </section>;
}

export default function ChatPanel({ year }: { year:number }) {
  const router = useRouter();
  const task = useRef<AbortController | null>(null);
  const voice = useVoice(send);
  const live = useLiveVoice({run:text=>send(text,undefined,true),interrupt});
  useEffect(() => () => task.current?.abort(), []);
  const page = usePathname();
  const params = useSearchParams();
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const conversationId = useRef<string>("");
  const logRef = useRef<HTMLDivElement>(null);
  const { health } = useHealth();
  const unavailable = !health.loading && health.checkedAt && !health.agent.ok;

  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [messages]);

  function interrupt() {
    const previous = task.current;
    if (!previous) return;
    previous.abort();
    task.current = null;
    setBusy(false);
    update(m => ({...m, error:"已停止", tools:m.tools.map(t => (t.state === "执行中" || t.state === "待执行") ? {...t,state:"中止"} : t)}));
  }

  const update = (fn: (m: Msg) => Msg) =>
    setMessages((all) => [...all.slice(0, -1), fn(all[all.length - 1])]);

  async function send(text: string, audio?: AudioContext, fromLive=false):Promise<string|undefined> {
    const message = text.trim();
    if (!message) return;
    if (live.active && !fromLive) live.cancel();
    interrupt();
    if (!audio) voice.stopSound();
    voice.setStatus("");
    const request = new AbortController();
    task.current = request;
    let answer = "", complete = false;
    if (!fromLive) setInput("");
    setBusy(true);
    setMessages((all) => [...all, { role: "user", text: message, tools: [], actions: [] }, { role: "assistant", text: "", tools: [], actions: [] }]);
    try {
      const guide = guideCommand(message);
      if (guide) {
        const titles = workspaceItems().map(item => item.title);
        answer = guide.target ? highlight(guide.target)
          : titles.length ? "本页可定位的内容有 " + titles.map((title,i) => (i+1) + ". " + title).join("、") + "。可以说“标出" + titles[0] + "”。"
          : "本页暂未找到可定位的图表或指标。";
        update(m => ({...m,text:answer}));
        if (audio) void voice.speak(answer,audio);
        return answer;
      }
      let planIndex=0;
      const res = await fetch("/api/agent", {
        method: "POST", signal:request.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversationId: conversationId.current, message, context: { page, year, tab:params.get("tab") } }),
      });
      request.signal.throwIfAborted();
      if (res.status === 400) throw new Error("请将任务控制在 3000 字以内。");
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { value, done } = await reader.read();
        request.signal.throwIfAborted();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split("\n\n");
        buffer = parts.pop() ?? "";
        for (const part of parts) {
          if (!part.startsWith("data: ")) continue;
          const ev = JSON.parse(part.slice(6));
          if (ev.type === "start") conversationId.current = ev.conversationId;
          else if (ev.type === "text") {
            answer += ev.delta;
            update(m => ({ ...m, text:m.text + ev.delta }));
          } else if (ev.type === "tool_start") {
            update(m => ({ ...m, tools:[...m.tools, { id:ev.id, name:ev.name, state:"执行中" }] }));
          } else if (ev.type === "tool_end") {
            update(m => ({ ...m, tools:m.tools.map(t => t.id === ev.id ? { ...t, state:ev.isError ? "失败" : "完成" } : t) }));
          } else if (ev.type === "action") {
            const action: ManagerAction = ev.action;
            if (action.kind === "plan") {
              const steps=action.steps.map((step,i)=>({id:"step-"+(++planIndex),name:(i+1)+". "+step.operation+" · "+step.value,state:"待执行"}));
              update(m=>({...m,tools:[...m.tools,...steps]}));
              for (const [i,step] of action.steps.entries()) {
                request.signal.throwIfAborted();
                const state=(value:string)=>update(m=>({...m,tools:m.tools.map(t=>t.id===steps[i].id?{...t,state:value}:t)}));
                state("执行中");
                try {
                  const feedback=await executeStep(step,{
                    signal:request.signal,push:href=>router.push(href),
                    report:(html,year)=>update(m=>({...m,actions:[...m.actions,{kind:"report",html,year}]})),
                  });
                  request.signal.throwIfAborted();
                  state("完成");
                  answer+=feedback;
                  update(m=>({...m,text:m.text+feedback}));
                } catch (err) {
                  if (!request.signal.aborted) state("失败");
                  throw err;
                }
              }
            } else if (action.kind === "focus") {
              const feedback = highlight(action.target);
              answer += feedback;
              update(m => ({...m,text:m.text + feedback}));
            } else {
              update(m => ({ ...m, actions:[...m.actions, action] }));
              if (action.kind === "navigate") {
                router.push(action.href);
                await waitForWorkspace(action.href,request.signal);
              }
            }
          } else if (ev.type === "done") complete = true;
          else if (ev.type === "error") throw new Error(ev.message);
        }
      }
      if (!complete) throw new Error("连接中断，请重试。");
      if (audio && answer) void voice.speak(answer.replace(/[*#`|]/g,""), audio);
      else if (audio) voice.stopSound();
      return answer;
    } catch (err) {
      if (task.current !== request) return;
      const failure=request.signal.aborted ? "已停止" : friendly(err instanceof Error ? err.message : String(err));
      request.abort();
      voice.stopSound();
      update(m => ({ ...m, tools:m.tools.map(t => (t.state === "执行中" || t.state === "待执行") ? {...t,state:"中止"} : t),
        error:failure }));
      return answer+"任务中止。"+failure;
    } finally {
      if (task.current === request) { task.current = null; setBusy(false); }
    }
  }

  const recording = voice.listening || voice.transcribing || voice.opening;
  return (
    <>
      <div className="chat-log" ref={logRef}>
        {messages.length === 0 && (unavailable ? (
          <div className="chat-setup">
            <b>可直接切换页面、年份和定位图表</b>
            <p>网站未读取到 DeepSeek 模型密钥。请在项目根目录的 <code>.env</code> 中加入一行 <code>DEEPSEEK_API_KEY=sk-…</code>，然后重启网站。</p>
            <p className="muted">例如，输入“打开 2025 年能流网络”。</p>
          </div>
        ) : (
          <div className="chat-empty">
            <p>点击「实时通话」后可以连续说话，回答中也能插话。可以让我操作地图、筛选图表或生成报告。</p>
            <div className="chat-examples">{EXAMPLES.map((q) => <button type="button" key={q} disabled={recording} onClick={() => send(q)}>{q}</button>)}</div>
          </div>
        ))}
        {messages.map((m, i) => (
          <div key={i} className={`msg ${m.role}`}>
            {m.tools.length > 0 && <div className="tools">{m.tools.map((t, j) => <span key={j}>{t.name} · {t.state}</span>)}</div>}
            {m.actions.map((action,j) => <Result key={j} action={action} />)}
            {m.role === "assistant" ? (m.text ? <Markdown text={m.text} /> : busy && i === messages.length - 1 ? <span className="typing"><i /><i /><i /></span> : "") : m.text}
            {m.error && <div className="msg-error">{m.error}</div>}
          </div>
        ))}
      </div>
      <form className="chat-form" onSubmit={(e) => { e.preventDefault(); send(input); }}>
        {live.status && <div className="live-transcript" role="status">
          <b>{live.active && "● 千问通话中 · "}{live.status}</b>
          {live.heard && <span>你　{live.heard}</span>}
          {live.caption && <span>小云　{live.caption}</span>}
        </div>}
        {voice.status && <span role="status">{voice.status}</span>}
        <textarea disabled={recording} maxLength={3000}
          value={input}
          placeholder="输入任务，Enter 发送，Shift+Enter 换行"
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => { if (!e.nativeEvent.isComposing && e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(input); } }}
        />
        <div className="chat-actions">
          <button type="button" className="btn-ghost small" onClick={() => { live.stop(); voice.stopSound(); setMessages([]); conversationId.current = ""; }} disabled={busy || recording || !messages.length}>新对话</button>
          {voice.speaking && <button type="button" className="btn-ghost small" onClick={voice.stopSound}>停播</button>}
          <button type="button" className={live.active?"btn-ghost small live-on":"btn-primary small"} disabled={!live.active && (recording || !health.voice.ok)}
            aria-pressed={live.active} title="持续收音，回答中可直接插话，收起面板会结束通话"
            onClick={()=>{ if (live.active) live.stop(); else { interrupt(); voice.stopSound(); voice.setStatus(""); void live.start(); } }}>
            {live.active?"结束通话":"实时通话"}
          </button>
          {!live.active && <button type="button" className="btn-ghost small" disabled={voice.transcribing || voice.opening || !health.voice.ok}
              title={health.voice.ok ? "点击说话，最长 12 秒" : "千问语音未配置或暂不可用"} onClick={() => { interrupt(); void voice.microphone(); }}>
              {voice.listening ? "结束并发送" : voice.opening ? "连接中" : busy || voice.speaking ? "打断说话" : "单次语音"}
            </button>}
          {busy && !input.trim() ? <button type="button" className="btn-primary small" onClick={()=>{live.cancel();interrupt();}}>停止</button> :
            <button type="submit" className="btn-primary small" disabled={recording || !input.trim()}>{busy ? "改口" : "发送"}</button>}
        </div>
      </form>
    </>
  );
}
