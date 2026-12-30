import type { WorkspaceStep } from "@xinyang/db-agent";
import { enterprises } from "./park-geography";
import { highlight, waitForWorkspace } from "./workspace-guide";

export type PageCommand = {step:WorkspaceStep; code?:string; reply?:(text:string,error?:boolean)=>void};
export const operationEvent="park:manager-operation";

export function matchEnterprise(query:string) {
  const clean=(text:string)=>text.replace(/[（）()\s]/g,"").toLowerCase();
  const key=clean(query);
  if (!key) throw new Error("请提供企业名称。");
  const candidates=enterprises.filter(({properties:p})=>[p.name,p.poiName,p.code].some(s=>s && clean(s).includes(key)));
  const exact=candidates.filter(({properties:p})=>[p.name,p.poiName,p.code].some(s=>s && clean(s)===key));
  const matches=exact.length ? exact : candidates;
  if (!matches.length) throw new Error("地图没有该企业点位，请试试名录搜索。");
  if (matches.length>1) throw new Error("匹配多个点位，请指定企业全称。"+matches.slice(0,6).map(f=>f.properties.name).join("、"));
  return matches[0].properties;
}

type Context = {signal:AbortSignal; push:(href:string)=>void; report:(html:string,year:number)=>void};
export async function executeStep(step:WorkspaceStep & {href?:string}, ctx:Context) {
  const {signal,push}=ctx;
  const {operation,value,year}=step;
  signal.throwIfAborted();
  if (operation==="生成报告") {
    const res=await fetch("/api/diagnosis/report",{method:"POST",signal,headers:{"Content-Type":"application/json"},body:JSON.stringify({year})});
    if (!res.ok) throw new Error((await res.json().catch(()=>({}))).error || "报告生成失败");
    if (!res.headers.get("Content-Type")?.includes("text/html")) throw new Error("报告格式错误。");
    const html=await res.text();
    signal.throwIfAborted();
    ctx.report(html,year);
    return year+" 年减碳策略报告已生成，可打开打印或另存为 PDF。";
  }
  if (operation==="高亮") {
    const result=highlight(value);
    if (!result.startsWith("已标出")) throw new Error(result);
    return result;
  }
  const site=operation==="定位企业"?matchEnterprise(value):undefined;
  const href=operation==="打开页面" ? step.href : operation==="搜索名录"?"/enterprises?year="+year :
    operation==="热力月份"?"/energy?year="+year+"&tab=heat":"/?year="+year;
  if (!href || !/^\/[a-z/]*\?year=\d{4}(&tab=[a-z]+)?$/.test(href)) throw new Error("页面地址无效。");
  if (location.pathname+location.search!==href) {
    push(href);
    await waitForWorkspace(href,signal);
  }
  if (operation==="打开页面") return "已打开"+year+" 年"+value+"。";
  if (operation==="热力月份") {
    const button=Array.from(document.querySelectorAll<HTMLButtonElement>("#workspace-content .twin-months button"))
      .find(b=>b.textContent?.trim()===value+"月");
    if (!button) throw new Error(year+" 年 "+value+" 月没有可用热力图。");
    button.click();
    await new Promise(resolve=>requestAnimationFrame(resolve));
    if (button.getAttribute("aria-pressed")!=="true") throw new Error("未能切换热力图月份。");
    return "热力图已切换至"+year+" 年 "+value+" 月。";
  }
  const start=performance.now();
  while (performance.now()-start<10000) {
    signal.throwIfAborted();
    let reply="",failed=false;
    const detail:PageCommand={step,code:site?.code,reply:(text,error)=>{ reply=text; failed=!!error; }};
    window.dispatchEvent(new CustomEvent(operationEvent,{detail}));
    if (failed) throw new Error(reply);
    if (reply) {
      await new Promise(resolve=>requestAnimationFrame(resolve));
      signal.throwIfAborted();
      return reply;
    }
    await new Promise(resolve=>setTimeout(resolve,100));
  }
  throw new Error("页面控件还未就绪，请稍后重试。");
}
