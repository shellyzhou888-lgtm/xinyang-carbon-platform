import { cookies } from "next/headers";
import { SESSION_COOKIE } from "@/lib/auth";
import { openLiveVoice, voiceKey } from "@/lib/realtime-voice.server";
import { requestBytes, requestJson } from "@/lib/read-request";

export const runtime="nodejs";
type Session = ReturnType<typeof openLiveVoice> & {owner:string};
const state = globalThis as typeof globalThis & {parkLive?:Map<string,Session>};
const sessions=state.parkLive ??= new Map<string,Session>();

// The platform proxy checks the signed park login on every request.
export async function POST(req:Request) {
  const owner=(await cookies()).get(SESSION_COOKIE)?.value;
  if (!owner || req.headers.get("sec-fetch-site")==="cross-site") return new Response(null,{status:403});
  if (!voiceKey) return new Response(null,{status:503});
  const query=new URL(req.url).searchParams;
  const id=query.get("id");
  if (id) {
    const session=sessions.get(id);
    if (!session || session.owner!==owner) return new Response(null,{status:410});
    try {
      switch(query.get("op")) {
        case "end":session.close();break;
        case "cancel":session.cancel();break;
        case "result":{
          const data=await requestJson(req,16000) as {call:string;text:string};
          if (typeof data.call!=="string" || typeof data.text!=="string") throw new Error();
          session.result(data.call,data.text);
          break;
        }
        case "audio":
          if (!session.append(await requestBytes(req,16000))) throw new Error();
          break;
        default: throw new Error();
      }
      return new Response(null,{status:204});
    } catch { return new Response(null,{status:400}); }
  }
  if (req.headers.get("x-park-live")!=="start") return new Response(null,{status:400});
  if (sessions.size>=16) return new Response(null,{status:429});
  const encoder=new TextEncoder();
  let live:Session|undefined;
  let cancelled=false;
  const end=()=>live?.close();
  const body=new ReadableStream<Uint8Array>({
    start(controller) {
      const session=openLiveVoice(voiceKey!,event=>{
        if (!cancelled) controller.enqueue(encoder.encode(JSON.stringify(event)+"\n"));
      },()=>{
        sessions.delete(session.id);
        req.signal.removeEventListener("abort",end);
        if (!cancelled) controller.close();
      });
      live={...session,owner};
      sessions.set(session.id,live);
      req.signal.addEventListener("abort",end,{once:true});
      if (req.signal.aborted) end();
    },
    cancel(){ cancelled=true;end(); },
  });
  return new Response(body,{headers:{"Content-Type":"application/x-ndjson","Cache-Control":"no-store, no-transform","X-Accel-Buffering":"no"}});
}
