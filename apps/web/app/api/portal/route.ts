import { portalData, sheet, readingTemplate } from "@xinyang/db-agent";
import { identity } from "@/lib/access";
export async function GET(request: Request) {
  const actor = await identity(),
    p = new URL(request.url).searchParams,
    year = Number(p.get("year"));
  if (actor.mustChange) return new Response(null, { status: 403 });
  if (!Number.isInteger(year) || year < 2000 || year > 2099) return new Response(null, { status: 400 });
  const data = await portalData(actor, year),
    org = actor.org || p.get("org");
  if (p.get("type") === "template")
    return new Response(new Uint8Array(await readingTemplate()), {
      headers: { "Content-Disposition": "attachment; filename=readings.xlsx", "Cache-Control": "no-store" },
    });
  const type = p.get("type") === "energy" ? "能耗" : "碳排";
  const rows = data.rows.filter((r) => !org || org === r.org);
  return new Response(new Uint8Array(await sheet(rows, type)), {
    headers: {
      "Cache-Control": "private, no-store",
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": "attachment; filename=" + (type === "能耗" ? "energy" : "carbon") + "-" + year + ".xlsx",
    },
  });
}
