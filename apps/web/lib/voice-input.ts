const voiceUrl = "/api/agent/voice";
const inputRate = 16_000;

async function readVoiceResponse(response: Response) {
  const result = await response.json() as { session?: string; text?: string; error?: string };
  if (!response.ok) throw new Error(result.error ?? "语音连接暂不可用。");
  return result;
}

export function streamVoiceInput(inputSampleRate: number, onPartial: (text: string) => void) {
  const request = new AbortController();
  const opened = fetch(`${voiceUrl}?mode=start`, { method: "POST" }).then(readVoiceResponse).then(({ session }) => {
    if (!session) throw new Error("无法建立语音会话。");
    return session;
  });
  let upload: Promise<unknown> = opened;
  let blocks: Float32Array[] = [];
  let pending = 0;
  let remainder = 0;

  function stop() {
    request.abort();
    void opened.then((session) => fetch(`${voiceUrl}?session=${encodeURIComponent(session)}`, { method: "DELETE" })).catch(() => {});
  }

  function flush() {
    if (!pending) return;
    const source = new Float32Array(pending);
    let offset = 0;
    for (const block of blocks) {
      source.set(block, offset);
      offset += block.length;
    }
    const ratio = inputSampleRate / inputRate;
    const count = Math.floor((pending - remainder) / ratio);
    const pcm = new DataView(new ArrayBuffer(count * 2));
    for (let i = 0; i < count; i++) {
      const start = Math.floor(remainder + i * ratio);
      const end = Math.max(start + 1, Math.floor(remainder + (i + 1) * ratio));
      let sum = 0;
      for (let j = start; j < end; j++) sum += source[j];
      const sample = Math.max(-1, Math.min(1, sum / (end - start)));
      pcm.setInt16(i * 2, Math.round(sample * (sample < 0 ? 32768 : 32767)), true);
    }
    const consumed = remainder + count * ratio;
    const carried = Math.min(pending, Math.floor(consumed));
    blocks = carried < pending ? [source.slice(carried)] : [];
    pending -= carried;
    remainder = carried < source.length ? consumed - carried : 0;
    if (!pcm.byteLength) return;
    upload = upload.then(async () => {
      const session = await opened;
      const data = await fetch(`${voiceUrl}?mode=append&session=${encodeURIComponent(session)}`, {
        method: "POST", body: pcm.buffer, signal: request.signal,
      }).then(readVoiceResponse);
      if (data.text && !request.signal.aborted) onPartial(data.text);
    });
    void upload.catch(() => {});
  }

  void upload.catch(() => {});
  return {
    append(block: Float32Array) {
      if (request.signal.aborted) return;
      blocks.push(block);
      pending += block.length;
      if (pending >= inputSampleRate / 4) flush();
    },
    async finish() {
      flush();
      try {
        await upload;
        const session = await opened;
        const { text } = await fetch(`${voiceUrl}?mode=finish&session=${encodeURIComponent(session)}`, {
          method: "POST", signal: request.signal,
        }).then(readVoiceResponse);
        return text?.trim() ?? "";
      } catch (error) {
        stop();
        throw error;
      }
    },
    cancel: stop,
    signal: request.signal,
  };
}
