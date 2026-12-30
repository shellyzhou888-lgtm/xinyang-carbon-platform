"use client";

import { useEffect, useRef, useState } from "react";
import type { LiveEvent } from "@/lib/realtime-voice.server";

const endpoint="/api/agent/live";
type Handlers = { run:(text:string)=>Promise<string|undefined>; interrupt:()=>void };

export function useLiveVoice(handlers:Handlers) {
  const current=useRef(handlers);
  current.current=handlers;
  const control=useRef<{stop:(reason?:string)=>void;cancel:()=>void}|null>(null);
  const [active,setActive]=useState(false);
  const [status,setStatus]=useState("");
  const [heard,setHeard]=useState("");
  const [caption,setCaption]=useState("");
  useEffect(()=>()=>control.current?.stop(),[]);

  async function start() {
    if (control.current) return;
    const abort=new AbortController();
    const signal=abort.signal;
    const sources=new Set<AudioBufferSourceNode>();
    let id="", next=0, turn=0, muted=false;
    let mic:MediaStream|undefined, context:AudioContext|undefined, worklet:AudioWorkletNode|undefined;
    let tasks=Promise.resolve();
    const url=(op:string)=>endpoint+"?id="+encodeURIComponent(id)+"&op="+op;
    function stopAudio() {
      for(const source of sources) { source.onended=null; source.stop(); source.disconnect(); }
      sources.clear();
      next=0;
    }
    function stop(reason="") {
      if (signal.aborted) return;
      turn++;
      abort.abort();
      if (id) void fetch(url("end"),{method:"POST",keepalive:true}).catch(()=>{});
      if (worklet) { worklet.port.onmessage=null; worklet.disconnect(); }
      mic?.getTracks().forEach(track=>track.stop());
      stopAudio();
      if (context && context.state!=="closed") void context.close();
      document.removeEventListener("visibilitychange",hidden);
      window.removeEventListener("pagehide",hidden);
      control.current=null;
      current.current.interrupt();
      setActive(false); setStatus(reason); setCaption(""); setHeard("");
    }
    function hidden(event:Event) { if (event.type==="pagehide" || document.hidden) stop("页面已隐藏，通话已结束。"); }
    async function post(op:string,body?:BodyInit) {
      const res=await fetch(url(op),{method:"POST",body,signal});
      if (!res.ok) throw new Error("通话已断开，请重新连接。");
    }
    function cancel() {
      turn++; muted=true; stopAudio(); setCaption(""); setStatus("正在听");
      if (id) void post("cancel").catch(()=>stop("实时连接中断。"));
    }
    function play(data:string) {
      if (!context || muted) return;
      const bytes=atob(data);
      if (bytes.length<2) return;
      const buffer=context.createBuffer(1,Math.floor(bytes.length/2),24000);
      const floats=buffer.getChannelData(0);
      for (let i=0;i<floats.length;i++) floats[i]=((bytes.charCodeAt(i*2)|(bytes.charCodeAt(i*2+1)<<8))<<16>>16)/32768;
      const source=context.createBufferSource();
      source.buffer=buffer; source.connect(context.destination);
      sources.add(source);
      source.onended=()=>{
        sources.delete(source);
        source.disconnect();
        if (!sources.size && !signal.aborted) setStatus("正在听");
      };
      next=Math.max(next,context.currentTime+0.035);
      source.start(next);
      next+=buffer.duration;
      setStatus("正在回答 · 可以直接插话");
    }
    function handle(e:LiveEvent) {
      if (signal.aborted) return;
      switch(e.type) {
        case "ready":id=e.id; setStatus("正在听"); break;
        case "error":stop(e.message); break;
        case "speech":
          turn++; muted=false; stopAudio(); current.current.interrupt();
          setHeard("");setCaption("");setStatus("正在听你说");break;
        case "thinking":setStatus("正在理解");break;
        case "input":setHeard(e.text);break;
        case "caption":if (!muted) setCaption(s=>(s+e.text).slice(-150));break;
        case "audio":play(e.text);break;
        case "task":{
          if (muted) break;
          const token=turn;
          tasks=tasks.then(async()=>{
            if (token!==turn || signal.aborted) return;
            setStatus("正在操作页面 · 可以插话");
            const text=await current.current.run(e.text);
            if (token!==turn || signal.aborted) return;
            await post("result",JSON.stringify({call:e.call,text:(text||"没有取得结果，请勿声称已完成。").slice(0,1600)}));
          }).catch(()=>stop("任务回传失败，通话已结束。"));
          break;
        }
        case "done":if (!sources.size) setStatus("正在听");break;
      }
    }
    control.current={stop,cancel};
    document.addEventListener("visibilitychange",hidden);
    window.addEventListener("pagehide",hidden);
    setActive(true);setStatus("正在连接千问…");
    try {
      if (!navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode) throw new Error("请使用 HTTPS 或本机浏览器，并允许麦克风。");
      context=new AudioContext({sampleRate:16000});
      await context.resume();
      signal.throwIfAborted();
      mic=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
      if (signal.aborted) { mic.getTracks().forEach(track=>track.stop());return; }
      mic.getAudioTracks()[0].onended=()=>stop("麦克风已断开。");
      await context.audioWorklet.addModule("/park-mic.js");
      signal.throwIfAborted();
      const capture=context.createMediaStreamSource(mic);
      worklet=new AudioWorkletNode(context,"park-mic");
      const queue:ArrayBuffer[]=[];
      let sending=false;
      async function pump() {
        if (sending) return;
        sending=true;
        try {
          while(queue.length && !signal.aborted) await post("audio",new Blob(queue.splice(0,4)));
        } catch { stop("语音上传中断，请重新连接。"); }
        finally { sending=false; }
      }
      worklet.port.onmessage=event=>{
        if (!id || signal.aborted) return;
        if (queue.length>15) return stop("网络拥堵，已停止录音。");
        queue.push(event.data);
        void pump();
      };
      capture.connect(worklet);worklet.connect(context.destination);
      // Retry only before the first ready event. Never silently reopen the mic after a live call ends.
      for (let attempt=0;attempt<3 && !signal.aborted;attempt++) {
        if (attempt) {
          setStatus("正在重试连接（"+attempt+"/2）");
          await new Promise(resolve=>setTimeout(resolve,800*attempt));
          signal.throwIfAborted();
        }
        const res=await fetch(endpoint,{method:"POST",headers:{"x-park-live":"start"},signal});
        if (!res.ok || !res.body) throw new Error("实时语音未连接，请检查登录和模型配置。");
        const reader=res.body.pipeThrough(new TextDecoderStream()).getReader();
        let rest="";
        while(!signal.aborted) {
          const {value,done}=await reader.read();
          if (done) break;
          const lines=(rest+value).split("\n");
          rest=lines.pop()??"";
          for (const line of lines) {
            if (!line) continue;
            const event=JSON.parse(line) as LiveEvent;
            if (event.type==="error" && !id && attempt<2) continue;
            handle(event);
          }
        }
        if (id) break;
      }
      stop("通话已结束。");
    } catch (err) {
      stop(err instanceof DOMException ? "麦克风或音频设备不可用，请检查权限。" : err instanceof Error ? err.message : "连接失败");
    }
  }
  return {start,stop:()=>control.current?.stop(),cancel:()=>control.current?.cancel(),active,status,heard,caption};
}
