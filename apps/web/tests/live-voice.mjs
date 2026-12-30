// Run with Node 24+ from apps/web. No outgoing audio, provider requests or database.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
const hooks=registerHooks({
  resolve(specifier,context,next) {
    if(specifier==="server-only") return {url:"data:text/javascript,export{}",shortCircuit:true};
    return next(specifier,context);
  },
});
let socket;
const sent=[],events=[];
class MockSocket extends EventTarget {
  bufferedAmount=0;
  constructor(){super();socket=this;}
  send(data){sent.push(JSON.parse(data));}
  close(){}
  receive(type,extra={}) { this.dispatchEvent(new MessageEvent("message",{data:JSON.stringify({type,...extra})})); }
}
const previous=globalThis.WebSocket;
globalThis.WebSocket=MockSocket;
const {openLiveVoice}=await import("../lib/realtime-voice.server.ts");
hooks.deregister();
globalThis.WebSocket=previous;
let closed=0;
const session=openLiveVoice("fixture",event=>events.push(event),()=>closed++);
function call(id) {
  socket.receive("response.function_call_arguments.done",{call_id:id,name:"run_park_task",arguments:'{"task":"打开能源管理"}'});
}
try {
  socket.dispatchEvent(new Event("open"));
  assert.equal(sent[0].session.turn_detection.type,"server_vad");
  assert.equal(sent[0].session.tools[0].function.name,"run_park_task");
  assert.equal(session.append(Buffer.alloc(3200)),false);
  socket.receive("session.updated");
  socket.receive("input_audio_buffer.speech_started");
  socket.receive("response.created");
  socket.receive("response.audio.delta",{delta:"audio1"});
  assert(session.append(Buffer.alloc(3200)));
  assert.equal(sent.at(-1).type,"input_audio_buffer.append");
  call("cancelled");
  socket.receive("input_audio_buffer.speech_started");
  socket.receive("response.audio.delta",{delta:"stale"});
  socket.receive("response.done",{response:{status:"cancelled"}});
  assert.equal(events.filter(e=>e.type==="audio").length,1);
  assert.equal(events.filter(e=>e.type==="task").length,0);
  socket.receive("response.created");
  call("a");call("b");
  socket.receive("response.done");
  assert.equal(events.filter(e=>e.type==="task").length,2);
  assert(session.result("a","成功"));
  assert.equal(sent.at(-1).type,"conversation.item.create");
  assert(!session.result("a","重复"));
  assert(session.result("b","无数据"));
  assert.equal(sent.at(-1).type,"response.create");
  socket.receive("response.created");call("old");socket.receive("response.done");
  socket.receive("input_audio_buffer.speech_started");
  assert(!session.result("old","失效"));
  socket.receive("response.created");session.cancel();
  assert.equal(sent.at(-1).type,"response.cancel");
} finally {session.close();session.close();}
assert.equal(closed,1);
assert(!session.append(Buffer.alloc(3200)));
console.log("Duplex socket, interruption, tool ordering and cleanup passed");
