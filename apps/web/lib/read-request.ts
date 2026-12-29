export async function requestBytes(request: Request, limit: number) {
  const declared = Number(request.headers.get("Content-Length") ?? 0);
  if (declared > limit || !request.body) throw new RangeError("请求超过允许长度或没有正文。");
  const reader = request.body.getReader();
  const buffers: Uint8Array[] = [];
  let bytes = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    bytes += value.length;
    if (bytes > limit) {
      await reader.cancel();
      throw new RangeError("请求超过允许长度。");
    }
    buffers.push(value);
  }
  return Buffer.concat(buffers);
}

export async function requestJson(request: Request, limit: number) {
  return JSON.parse((await requestBytes(request, limit)).toString("utf8")) as unknown;
}
