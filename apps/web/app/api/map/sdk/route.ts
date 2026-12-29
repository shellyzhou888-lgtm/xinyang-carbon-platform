/** Fixed upstream and parameters. Only the public browser key is used here. */
export async function GET() {
  const key = process.env.AMAP_JS_KEY;
  if (!key) return new Response(null, { status: 503 });
  const url = new URL("https://webapi.amap.com/maps");
  url.searchParams.set("v", "2.0");
  url.searchParams.set("key", key);
  url.searchParams.set("plugin", "AMap.Scale,AMap.ToolBar");
  try {
    const sdk = await fetch(url, { signal: AbortSignal.timeout(9000), cache: "no-store", redirect: "error" });
    if (sdk.ok && /javascript|ecmascript/i.test(sdk.headers.get("content-type") || "")) {
      return new Response(sdk.body, { headers: {
        "Content-Type": "application/javascript; charset=utf-8",
        "Cache-Control": "private, max-age=300",
        "X-Content-Type-Options": "nosniff",
        "Cross-Origin-Resource-Policy": "same-origin",
      } });
    }
  } catch { /* A network failure should not expose the upstream request URL. */ }
  return new Response(null, { status: 502 });
}
