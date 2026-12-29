import "server-only";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseEnv } from "node:util";

import { randomUUID } from "node:crypto";
import type { WebSocket as NodeWebSocket } from "undici-types";

// Reuse only the existing server credentials. The legacy SDK selects an older model.
function legacyVoiceSettings() {
  try { return parseEnv(readFileSync(resolve(process.cwd(), ".env.xiaoyun"), "utf8")); }
  catch { return {}; }
}
const legacy = legacyVoiceSettings();
export const voiceKey = process.env.DASHSCOPE_API_KEY?.trim() || legacy.DASHSCOPE_API_KEY?.trim();

const connect = globalThis.WebSocket as unknown as typeof NodeWebSocket;

export const DEFAULT_QWEN_REALTIME_MODEL = "qwen-audio-3.1-realtime-plus";
export const DEFAULT_QWEN_REALTIME_VOICE = "longanqian_v3.1";
const DEFAULT_REALTIME_ENDPOINT = "wss://dashscope.aliyuncs.com/api-ws/v1/realtime";
const AUDIO_CHUNK_BYTES = 16_000 * 2; // 1 second of 16kHz 16-bit mono PCM per frame
export const MAX_RECORDING_BYTES = 16_000 * 2 * 15;
export const MAX_VOICE_CHUNK_BYTES = AUDIO_CHUNK_BYTES * 2;
const MAX_AUDIO_BYTES = 2 * 1024 * 1024;

export interface QwenRealtimeConfig {
  url: string;
  model: string;
  voice: string;
  headers: Record<string, string>;
}

interface RealtimeServerEvent {
  type?: string;
  delta?: string;
  text?: string;
  transcript?: string;
  error?: { message?: string; code?: string };
  response?: { status?: string; status_details?: { error?: { message?: string } } };
}

export function resolveQwenRealtimeConfig(apiKey: string): QwenRealtimeConfig {
  const model = process.env.DASHSCOPE_REALTIME_MODEL?.trim() || DEFAULT_QWEN_REALTIME_MODEL;
  const voice = process.env.DASHSCOPE_REALTIME_VOICE?.trim() || DEFAULT_QWEN_REALTIME_VOICE;
  const workspaceId = process.env.DASHSCOPE_WORKSPACE_ID?.trim();
  const rawEndpoint = process.env.DASHSCOPE_REALTIME_URL?.trim()
    || (workspaceId ? `wss://${workspaceId}.cn-beijing.maas.aliyuncs.com/api-ws/v1/realtime` : process.env.QWEN_REALTIME_URL || (!process.env.DASHSCOPE_API_KEY && legacy.QWEN_REALTIME_URL) || DEFAULT_REALTIME_ENDPOINT);

  const parsed = new URL(rawEndpoint);
  if (parsed.protocol !== "wss:") {
    throw new Error("Invalid DashScope realtime endpoint protocol");
  }
  if (!parsed.searchParams.has("model")) {
    parsed.searchParams.set("model", model);
  }

  const headers: Record<string, string> = {
    Authorization: `Bearer ${apiKey}`,
  };
  if (workspaceId) {
    headers["X-DashScope-WorkSpace"] = workspaceId;
  }

  return {
    url: parsed.toString(),
    model,
    voice,
    headers,
  };
}

function openRealtimeSocket(config: QwenRealtimeConfig): NodeWebSocket {
  return new connect(config.url, { headers: config.headers });
}

function sendEvent(socket: NodeWebSocket, payload: Record<string, unknown>) {
  socket.send(JSON.stringify({ event_id: randomUUID(), ...payload }));
}

function sendPcmChunks(socket: NodeWebSocket, pcm: Buffer) {
  for (let offset = 0; offset < pcm.length; offset += AUDIO_CHUNK_BYTES) {
    const slice = pcm.subarray(offset, Math.min(offset + AUDIO_CHUNK_BYTES, pcm.length));
    sendEvent(socket, {
      type: "input_audio_buffer.append",
      audio: slice.toString("base64"),
    });
  }
}

export interface RealtimeRecognitionSession {
  id: string;
  append(pcm: Buffer, finish: boolean): Promise<string>;
  cancel(): void;
}

const TRANSCRIBE_INSTRUCTIONS =
  "你是语音转写器。请只逐字输出用户音频的原始转写文本（中文或英文），不要回答问题，不要解释，不要添加多余内容。";

export function createRealtimeRecognitionSession(
  apiKey: string,
  onClose?: (id: string) => void,
): RealtimeRecognitionSession {
  const id = randomUUID();
  const config = resolveQwenRealtimeConfig(apiKey);
  const socket = openRealtimeSocket(config);
  const ready = Promise.withResolvers<void>();
  const result = Promise.withResolvers<string>();
  void ready.promise.catch(() => {});
  void result.promise.catch(() => {});

  let sessionUpdatedSent = false;
  let openTimer: ReturnType<typeof setTimeout> | undefined;
  let partial = "";
  let transcribed = "";
  let responseText = "";
  let bytes = 0;
  let finishing = false;
  let closed = false;

  const end = (error?: Error) => {
    if (closed) return;
    closed = true;
    clearTimeout(openTimer);
    clearTimeout(timeout);
    onClose?.(id);
    if (error) {
      ready.reject(error);
      result.reject(error);
    }
    try {
      socket.close();
    } catch {
      // Ignore close errors on already-closed sockets.
    }
  };

  const timeout = setTimeout(() => end(new Error("语音识别超时。")), 35_000);

  const sendSessionUpdate = () => {
    if (sessionUpdatedSent || closed) return;
    sessionUpdatedSent = true;
    clearTimeout(openTimer);
    sendEvent(socket, {
      type: "session.update",
      session: {
        modalities: ["text"],
        input_audio_format: "pcm",
        turn_detection: null,
        instructions: TRANSCRIBE_INSTRUCTIONS,
      },
    });
  };

  socket.addEventListener("open", () => {
    // Wait briefly for session.created; send session.update if it has not arrived.
    openTimer = setTimeout(sendSessionUpdate, 150);
  });

  socket.addEventListener("message", ({ data }) => {
    try {
      const event = JSON.parse(String(data)) as RealtimeServerEvent;
      switch (event.type) {
        case "session.created":
          sendSessionUpdate();
          break;
        case "session.updated":
          ready.resolve();
          break;
        case "conversation.item.input_audio_transcription.delta":
        case "conversation.item.input_audio_transcription.text": {
          const piece = event.delta ?? event.text ?? "";
          if (piece) {
            partial += piece;
          }
          break;
        }
        case "conversation.item.input_audio_transcription.completed": {
          const finalTranscript = (event.transcript ?? event.text ?? partial).trim();
          transcribed = finalTranscript;
          partial = finalTranscript;
          if (finishing && finalTranscript) {
            result.resolve(finalTranscript);
            end();
          }
          break;
        }
        case "response.text.delta":
        case "response.output_text.delta": {
          if (event.delta) {
            responseText += event.delta;
            if (!transcribed) partial = responseText;
          }
          break;
        }
        case "response.text.done":
        case "response.output_text.done": {
          if (event.text) {
            responseText = event.text;
            if (!transcribed) partial = responseText;
          }
          break;
        }
        case "response.done": {
          if (event.response?.status === "failed") {
            end(new Error(event.response.status_details?.error?.message || "实时语音识别失败。"));
            break;
          }
          const finalText = (transcribed || responseText || partial).trim();
          result.resolve(finalText);
          end();
          break;
        }
        case "error": {
          end(new Error(event.error?.message || "实时语音识别失败。"));
          break;
        }
      }
    } catch {
      end(new Error("语音识别返回了无效事件。"));
    }
  });

  const onSocketClosed = () => end(new Error("实时语音识别已断开。"));
  socket.addEventListener("error", onSocketClosed, { once: true });
  socket.addEventListener("close", onSocketClosed, { once: true });

  return {
    id,
    async append(pcm: Buffer, finish: boolean) {
      if (finishing || pcm.length % 2 !== 0 || (bytes += pcm.length) > MAX_RECORDING_BYTES) {
        throw new Error("语音输入无效。");
      }
      if (finish) finishing = true;
      await ready.promise;
      if (pcm.length > 0) sendPcmChunks(socket, pcm);
      if (!finish) return partial.trim();
      sendEvent(socket, { type: "input_audio_buffer.commit" });
      sendEvent(socket, {
        type: "response.create",
        response: {
          modalities: ["text"],
          instructions: TRANSCRIBE_INSTRUCTIONS,
        },
      });
      return result.promise;
    },
    cancel: () => end(new Error("语音识别已取消。")),
  };
}

const voiceRuntime = globalThis as typeof globalThis & { parkVoiceSessions?: Map<string, RealtimeRecognitionSession> };
export const voiceSessions = voiceRuntime.parkVoiceSessions ??= new Map();

export function startVoiceRecognition(apiKey: string) {
  if (voiceSessions.size >= 24) return null;
  const session = createRealtimeRecognitionSession(apiKey, (id) => voiceSessions.delete(id));
  voiceSessions.set(session.id, session);
  return session.id;
}

export async function transcribeWithQwenRealtime(
  apiKey: string,
  pcm: Buffer,
  signal: AbortSignal,
): Promise<string> {
  if (signal.aborted) throw new Error("语音识别已取消。");
  const session = createRealtimeRecognitionSession(apiKey);
  const onAbort = () => session.cancel();
  signal.addEventListener("abort", onAbort, { once: true });
  try {
    return (await session.append(pcm, true)).trim();
  } finally {
    signal.removeEventListener("abort", onAbort);
    session.cancel();
  }
}

const SYNTHESIS_SYSTEM_INSTRUCTIONS =
  "你是小云的语音播报员。请严格逐字朗读用户要求朗读的文本，不要增删、改写、解释或回答任何内容，保持自然清晰的中文播报语调。";

export async function* synthesizeWithQwenRealtime(
  apiKey: string,
  text: string,
  signal: AbortSignal,
): AsyncGenerator<Buffer, void, void> {
  if (signal.aborted) throw new Error("语音播报已取消。");
  const config = resolveQwenRealtimeConfig(apiKey);
  const socket = openRealtimeSocket(config);

  const queue: Buffer[] = [];
  let notify: (() => void) | null = null;
  let done = false;
  let failure: Error | null = null;
  let totalBytes = 0;
  let sessionUpdatedSent = false;
  let openTimer: ReturnType<typeof setTimeout> | undefined;
  let requestSent = false;

  const wake = () => {
    const resolve = notify;
    notify = null;
    resolve?.();
  };

  const finish = (error?: Error) => {
    if (done) return;
    done = true;
    if (error && !failure) failure = error;
    clearTimeout(openTimer);
    clearTimeout(timeout);
    signal.removeEventListener("abort", onAbort);
    try {
      socket.close();
    } catch {
      // Ignore close errors on already-closed sockets.
    }
    wake();
  };

  const onAbort = () => finish(new Error("语音播报已取消。"));
  signal.addEventListener("abort", onAbort, { once: true });
  const timeout = setTimeout(() => finish(new Error("千问语音播报超时。")), 25_000);

  const sendSessionUpdate = () => {
    if (sessionUpdatedSent || done) return;
    sessionUpdatedSent = true;
    clearTimeout(openTimer);
    sendEvent(socket, {
      type: "session.update",
      session: {
        modalities: ["text", "audio"],
        voice: config.voice,
        output_audio_format: "pcm",
        turn_detection: null,
        instructions: SYNTHESIS_SYSTEM_INSTRUCTIONS,
      },
    });
  };

  const sendSynthesisRequest = () => {
    if (requestSent || done) return;
    requestSent = true;
    sendEvent(socket, {
      type: "conversation.item.create",
      item: {
        type: "message",
        role: "user",
        content: [{ type: "input_text", text: `请逐字朗读以下内容：\n${text}` }],
      },
    });
    sendEvent(socket, {
      type: "response.create",
      response: {
        modalities: ["text", "audio"],
        instructions: "只逐字朗读“请逐字朗读以下内容：”之后的文本，不要朗读提示语本身，不要增删或回答。",
      },
    });
  };

  socket.addEventListener("open", () => {
    openTimer = setTimeout(sendSessionUpdate, 150);
  });

  socket.addEventListener("message", ({ data }) => {
    try {
      const event = JSON.parse(String(data)) as RealtimeServerEvent;
      switch (event.type) {
        case "session.created":
          sendSessionUpdate();
          break;
        case "session.updated":
          sendSynthesisRequest();
          break;
        case "response.audio.delta":
        case "response.output_audio.delta": {
          if (!event.delta) break;
          const pcm = Buffer.from(event.delta, "base64");
          if (pcm.length === 0) break;
          totalBytes += pcm.length;
          if (totalBytes > MAX_AUDIO_BYTES || pcm.length % 2 !== 0) {
            finish(new Error("千问返回了无效音频。"));
            break;
          }
          queue.push(pcm);
          wake();
          break;
        }
        case "response.done": {
          if (event.response?.status === "failed") {
            finish(new Error(event.response.status_details?.error?.message || "千问播报失败。"));
            break;
          }
          finish();
          break;
        }
        case "error": {
          finish(new Error(event.error?.message || "千问播报失败。"));
          break;
        }
      }
    } catch {
      finish(new Error("千问语音返回了无效事件。"));
    }
  });

  socket.addEventListener("error", () => finish(new Error("千问语音连接异常。")), { once: true });
  socket.addEventListener("close", () => finish(new Error("千问语音连接已断开。")), { once: true });

  try {
    while (true) {
      while (queue.length > 0) {
        const next = queue.shift();
        if (next) yield next;
      }
      if (failure) throw failure;
      if (done) break;
      await new Promise<void>((resolve) => {
        notify = resolve;
      });
    }
    if (totalBytes === 0) {
      throw new Error("千问未返回播报音频。");
    }
  } finally {
    finish();
  }
}
