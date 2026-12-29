import { Suspense } from "react";
import { cookies } from "next/headers";
import PlatformShell from "@/components/PlatformShell";
import { readSession, SESSION_COOKIE } from "@/lib/auth";

export default async function PlatformLayout({ children }: { children: React.ReactNode }) {
  const session = await readSession((await cookies()).get(SESSION_COOKIE)?.value);
  return (
    <Suspense fallback={<div className="boot-screen" role="status"><span />正在加载园区工作台…</div>}>
      <PlatformShell company={!!session?.org} user={session?.user ?? ""}>{process.env.PORTAL_TRIAL==="1"&&<span style={{position:"fixed",right:12,bottom:8,zIndex:9999,padding:"5px 12px",borderRadius:16,background:"#ffab3d",color:"#151515",pointerEvents:"none"}}>演练库 · 不计入正式统计</span>}{children}</PlatformShell>
    </Suspense>
  );
}
