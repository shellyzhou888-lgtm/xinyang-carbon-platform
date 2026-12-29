import { requestBytes, requestJson } from "@/lib/read-request";
import {
  voiceKey, MAX_RECORDING_BYTES, MAX_VOICE_CHUNK_BYTES, startVoiceRecognition, synthesizeWithQwenRealtime,
  transcribeWithQwenRealtime, voiceSessions,
} from "@/lib/realtime-voice.server";

export const runtime = "nodejs";

const streamingHeaders = { "Cache-Control": "no-store", "X-Accel-Buffering": "no" };

export function GET() {
  return Response.json({ configured: Boolean(voiceKey) }, { headers: streamingHeaders });
}

export function DELETE(request: Request) {
  const id = new URL(request.url).searchParams.get("session") ?? "";
  voiceSessions.get(id)?.cancel();
  return new Response(null, { status: 204 });
}

export async function POST(request: Request) {
  const apiKey = voiceKey;
  if (!apiKey) return Response.json({ error: "语音暂不可用，可以继续输入文字。" }, { status: 503 });
  const url = new URL(request.url);
  const mode = url.searchParams.get("mode");
  try {
    if (mode === "start") {
      const session = startVoiceRecognition(apiKey);
      return session ? Response.json({ session }, { headers: streamingHeaders })
        : Response.json({ error: "当前语音会话较多，请稍后重试。" }, { status: 429 });
    }
    if (mode === "append" || mode === "finish") {
      const recognition = voiceSessions.get(url.searchParams.get("session") ?? "");
      if (!recognition) return Response.json({ error: "语音会话已结束，请重新录音。" }, { status: 410 });
      try {
        const finishing = mode === "finish";
        const audio = finishing ? Buffer.alloc(0) : await requestBytes(request, MAX_VOICE_CHUNK_BYTES);
        if (!finishing && (!audio.length || audio.length % 2)) {
          recognition.cancel();
          return Response.json({ error: "录音格式无效。" }, { status: 400 });
        }
        const text = await recognition.append(audio, finishing);
        return Response.json({ text }, { headers: streamingHeaders });
      } catch (error) {
        recognition.cancel();
        throw error;
      }
    }
    if (mode === "transcribe") {
      const audio = await requestBytes(request, MAX_RECORDING_BYTES);
      if (!audio.length || audio.length % 2) return Response.json({ error: "录音为空或格式无效。" }, { status: 400 });
      const text = await transcribeWithQwenRealtime(apiKey, audio, request.signal);
      return Response.json({ text });
    }
    if (mode !== "speak") return Response.json({ error: "语音操作无效。" }, { status: 400 });
    const input = await requestJson(request, 4096) as { text?: unknown };
    const text = typeof input?.text === "string" ? input.text.trim() : "";
    if (!text || text.length > 700) return Response.json({ error: "播报文字长度无效。" }, { status: 400 });
    const cancel = new AbortController();
    const signal = AbortSignal.any([request.signal, cancel.signal]);
    const parts = synthesizeWithQwenRealtime(apiKey, text, signal);
    const first = await parts.next();
    if (first.done) throw new Error("缺少播报音频。");
    return new Response(new ReadableStream<Uint8Array>({
      start(controller) { controller.enqueue(new Uint8Array(first.value)); },
      async pull(controller) {
        try {
          const { value, done } = await parts.next();
          if (done) controller.close();
          else controller.enqueue(new Uint8Array(value));
        } catch (error) { controller.error(error); }
      },
      cancel() { cancel.abort(); void parts.return(); },
    }), { headers: { ...streamingHeaders, "Content-Type": "audio/pcm; rate=24000; channels=1" } });
  } catch (error) {
    return Response.json({ error: error instanceof RangeError ? "录音或文本超过长度限制。"
      : mode === "speak" ? "千问播报暂不可用。" : "千问语音识别暂不可用，请重试。" },
    { status: error instanceof RangeError ? 413 : 502 });
  }
}
