import { revalidatePath } from "next/cache";
import {
  BusinessError,
  loadConfig,
  parseEnterpriseDocument,
  portalData,
  portalWrite,
  smartImportExcelTemplate,
  smartImportWordTemplate,
  triggerGovernance,
  type SmartImportOp,
} from "@xinyang/db-agent";
import { identity } from "@/lib/access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  await identity();
  const p = new URL(request.url).searchParams;
  const format = p.get("format") === "docx" ? "docx" : "xlsx";
  const mode = p.get("mode") === "demo" ? "demo" : "blank";
  const yearRaw = Number(p.get("year"));
  const year = Number.isInteger(yearRaw) && yearRaw >= 2000 && yearRaw <= 2099 ? yearRaw : new Date().getFullYear();

  const buffer =
    format === "docx" ? smartImportWordTemplate(mode, year) : await smartImportExcelTemplate(mode, year);
  const label = mode === "demo" ? `模拟档案-全流程能碳申报表-${year}.${format}` : `企业能碳智能导入模板-${year}.${format}`;
  const ascii = mode === "demo" ? `demo-archive-${year}.${format}` : `smart-import-template-${year}.${format}`;
  const contentType =
    format === "docx"
      ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
      : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

  return new Response(new Uint8Array(buffer), {
    headers: {
      "Cache-Control": "private, no-store",
      "Content-Type": contentType,
      "Content-Disposition": `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(label)}`,
    },
  });
}

const OP_ORDER: Record<SmartImportOp, number> = {
  profile: 1,
  meter: 2,
  source: 3,
  reading: 4,
  process: 5,
  gas: 6,
  project: 7,
};

export async function POST(request: Request) {
  const actor = await identity();
  const contentType = request.headers.get("content-type") || "";

  if (contentType.includes("application/json")) {
    const body = (await request.json().catch(() => null)) as {
      org?: string;
      items?: { id?: string; op: SmartImportOp; fields: Record<string, string> }[];
    } | null;
    if (!body?.items?.length) return Response.json({ error: "请先勾选要导入的记录" }, { status: 400 });
    const org = actor.org || body.org || "";
    if (!org) return Response.json({ error: "请先选择目标企业" }, { status: 400 });

    const ordered = [...body.items].sort((a, b) => (OP_ORDER[a.op] ?? 9) - (OP_ORDER[b.op] ?? 9));
    const results: { id?: string; op: string; ok: boolean; message: string }[] = [];
    for (const item of ordered) {
      try {
        await portalWrite(actor, { ...item.fields, op: item.op, org });
        results.push({ id: item.id, op: item.op, ok: true, message: "已导入" });
      } catch (e) {
        results.push({
          id: item.id,
          op: item.op,
          ok: false,
          message: e instanceof BusinessError ? e.message : "导入失败，请核对字段格式",
        });
      }
    }
    const succeeded = results.filter((r) => r.ok).length;
    if (succeeded > 0) {
      if (process.env.PORTAL_TRIAL !== "1") triggerGovernance(loadConfig({ requireModelKey: false }), "import");
      revalidatePath("/portal");
    }
    return Response.json({ succeeded, failed: results.length - succeeded, results });
  }

  const form = await request.formData().catch(() => null);
  const demoFormat = String(form?.get("demoFormat") || "");
  const file = form?.get("file");
  const isDemo = demoFormat === "xlsx" || demoFormat === "docx";
  if (!isDemo && !(file instanceof File))
    return Response.json({ error: "请选择 Excel (.xlsx) / Word (.docx) 文件或内置模拟档案" }, { status: 400 });
  if (!isDemo && file instanceof File && file.size > 5 * 1024 * 1024)
    return Response.json({ error: "文件大小不能超过 5 MB" }, { status: 400 });

  const yearRaw = Number(form?.get("year"));
  const year = Number.isInteger(yearRaw) && yearRaw >= 2000 && yearRaw <= 2099 ? yearRaw : new Date().getFullYear();
  const org = actor.org || String(form?.get("org") || "");

  try {
    const data = await portalData(actor, year);
    const meters = data.entries
      .filter((e) => e.is_current && e.kind === "表计" && (!org || e.org === org))
      .map((e) => ({ ref: e.ref, title: e.body.title || e.ref, carrier: e.body.carrier || "" }));
    const readingSums = new Map<string, { sum: number; count: number; carrier: string }>();
    for (const e of data.entries) {
      if (e.is_current && e.kind === "读数" && (!org || e.org === org)) {
        const meterRef = e.ref.includes("/") ? e.ref.slice(e.ref.indexOf("/") + 1) : e.ref;
        const val = Number(e.body.reading || e.body.quantity);
        if (Number.isFinite(val) && val > 0) {
          const prev = readingSums.get(meterRef) ?? { sum: 0, count: 0, carrier: e.body.carrier || "" };
          prev.sum += val;
          prev.count += 1;
          readingSums.set(meterRef, prev);
        }
      }
    }
    const meterStats: Record<string, { avg: number; carrier: string }> = {};
    for (const [ref, s] of readingSums) meterStats[ref] = { avg: s.sum / s.count, carrier: s.carrier };
    const fileName = isDemo
      ? `模拟档案-全流程能碳申报表-${year}.${demoFormat}`
      : (file as File).name;
    const buffer = isDemo
      ? demoFormat === "docx"
        ? smartImportWordTemplate("demo", year)
        : await smartImportExcelTemplate("demo", year)
      : Buffer.from(await (file as File).arrayBuffer());
    const preview = await parseEnterpriseDocument(fileName, buffer, {
      carriers: data.carriers,
      meters,
      meterStats,
      defaultYear: year,
    });
    return Response.json(preview);
  } catch (e) {
    return Response.json(
      { error: e instanceof Error ? e.message : "文档解析失败，请确认文件格式为 .xlsx / .docx / .csv" },
      { status: 400 },
    );
  }
}
