"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE } from "@/lib/auth";
import { identity } from "@/lib/access";
import { BusinessError, loadConfig, portalData, portalWrite, readingDemoWorkbook, triggerGovernance } from "@xinyang/db-agent";
import { revalidatePath } from "next/cache";
export async function submit(_: string, data: FormData) {
  const actor = await identity();
  const fields = Object.fromEntries(
    Array.from(data.entries())
      .filter(([k]) => !k.startsWith("$"))
      .map(([k, v]) => [k, k.toLowerCase().endsWith("password") ? String(v) : String(v).trim()]),
  );
  const file = data.get("workbook");
  let uploadBuf: Buffer | undefined;
  if (fields.op === "upload") {
    if (fields.demoWorkbook === "yes") {
      const month = /^20\d\d-(0[1-9]|1[0-2])$/.test(fields.demoMonth || "")
        ? fields.demoMonth
        : `${new Date().getFullYear()}-12`;
      const d = await portalData(actor, Number(month.slice(0, 4)));
      const org = actor.org || fields.org;
      const refs = d.entries.filter((e) => e.is_current && e.kind === "表计" && (!org || e.org === org)).map((e) => e.ref);
      uploadBuf = await readingDemoWorkbook(refs, month);
    } else if (!(file instanceof File) || file.size > 512000) {
      return "请选择小于 500 KB 的月度模板";
    } else {
      uploadBuf = Buffer.from(await file.arrayBuffer());
    }
  }
  try {
    await portalWrite(actor, fields, uploadBuf);
  } catch (e) {
    if (e instanceof BusinessError) return e.message;
    console.error("业务提交失败", (e as { code?: string }).code);
    return "提交未完成，请检查数据和数据库连接";
  }
  if (fields.op === "password" && actor.org) {
    (await cookies()).delete(SESSION_COOKIE);
    redirect("/login?next=/portal");
  }
  if (fields.op === "approve" && process.env.PORTAL_TRIAL!=="1") triggerGovernance(loadConfig({ requireModelKey: false }), "import");
  revalidatePath("/portal");
  return "已保存";
}
