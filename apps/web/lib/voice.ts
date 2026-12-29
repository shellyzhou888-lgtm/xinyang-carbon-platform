export async function probeVoice(timeoutMs = 5000) {
  try {
    const response = await fetch("/api/agent/voice", { cache:"no-store", signal:AbortSignal.timeout(timeoutMs) });
    return response.ok && Boolean((await response.json()).configured);
  } catch { return false; }
}
