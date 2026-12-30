import { StringEnum, Type, type Static } from "@earendil-works/pi-ai";
import type { AgentTool } from "@earendil-works/pi-agent-core";

const cameras = ["园区全景","绿色家居","电子信息","科创研发","科创部落","卫星图","矢量图","三维","俯视","放大","缩小","左转","右转","显示标识","隐藏标识"] as const;
const operations = ["地图","定位企业","搜索名录","热力月份","生成报告","高亮","打开页面"] as const;
const step = Type.Object({
  operation:StringEnum([...operations]),
  value:Type.String({maxLength:60,description:"地图动作、企业名称、数字月份、面板标题或页面名。报告填减碳策略。"}),
  year:Type.Integer({minimum:2021,maximum:Math.max(2025,new Date().getFullYear())}),
});
export type WorkspaceStep=Static<typeof step>;
export type WorkspacePlan={kind:"plan";steps:WorkspaceStep[]};
const schema=Type.Object({steps:Type.Array(step,{minItems:1,maxItems:8})});

function checked(s:WorkspaceStep):WorkspaceStep {
  if (!Number.isInteger(s.year) || s.year<(s.operation==="热力月份" ? 2021 : 2023) || s.year>Math.max(2025,new Date().getFullYear()))
    throw new Error("此页不支持该年份");
  if (!s.value.trim() || s.value.length>60) throw new Error("缺少操作对象");
  if (s.operation==="地图" && !cameras.some(c=>c===s.value)) throw new Error("未知地图操作");
  if (s.operation==="热力月份" && !/^(?:[1-9]|1[0-2])$/.test(s.value)) throw new Error("月份无效");
  if (s.operation==="生成报告" && s.value!=="减碳策略") throw new Error("当前只支持减碳策略报告");
  return s;
}

export const planTool:AgentTool<typeof schema>={
  name:"plan_workspace",label:"规划页面任务",parameters:schema,
  description:"按用户明确要求安排1至8步页面操作，顺序执行，按当前页面补全年份。地图可用："+cameras.join("、")+"。定位企业在园区地图上定位；搜索名录筛选企业名称；热力月份操作数字孪生时间轴；生成报告仅限明确要求生成减碳报告。打开页面使用open_workspace的页面名称。只返回计划，实际执行以浏览器回执为准。",
  async execute(_,args) {
    const action:WorkspacePlan={kind:"plan",steps:args.steps.map(checked)};
    return {content:[{type:"text",text:"已交浏览器按顺序执行，请勿重复调用或声称已完成。"}],details:{action}};
  },
};

// Exact, bounded commands avoid an extra planning request. Any unknown clause goes to Pi.
export function quickPlan(message:string, currentYear:number):WorkspacePlan|undefined {
  const parts=message.replace(/\s/g,"").replace(/^(?:小云[，,]?)?(?:请)?(?:帮我)?(?:先)?/,"")
    .replace(/[。！!]$/,"").split(/(?:[，,；;](?:然后|再|并)?|然后|再|并且|并)/);
  if (!parts.length || parts.length>8) return;
  const steps:WorkspaceStep[]=[];
  let year=currentYear;
  for (const part of parts) {
    const y=part.match(/20\d{2}年/);
    if (y) year=Number(y[0].slice(0,4));
    const text=part.replace(/20\d{2}年的?/,"");
    const add=(operation:WorkspaceStep["operation"],value:string)=>steps.push({operation,value,year});
    const camera=(text==="显示标识"?text:text.replace(/^(?:(?:打开|进入|切换到|切到|显示|查看|回到|返回|切换为)(?:地图的?)?|地图)/,""))
      .replace(/(?:片区|产业园区|视角|模式)$/,"").replace(/^卫星地图$/,"卫星图").replace(/^矢量地图$/,"矢量图")
      .replace(/^3[Dd]$/,"三维").replace(/^二维$/,"俯视").replace(/^(放大|缩小)地图$/,"$1");
    const enterprise=text.match(/^(?:在地图上|地图)?(?:定位到?|找到企业)(?:企业)?([\u4e00-\u9fffA-Za-z0-9（）()·]{2,36})$/);
    const search=text.match(/^(?:在)?(?:企业)?名录(?:里|中)?(?:搜索|筛选|查找)(.{1,36})$/);
    const heat=text.match(/^(?:打开|查看|切到|切换到)?(?:能耗|能源)?(?:热力图|数字孪生)(?:切到|切换到|的)?(\d{1,2})月$/)
      ?? text.match(/^(?:打开|查看|切到|切换到)?(\d{1,2})月的?(?:能耗|能源)?热力图$/);
    const focus=text.match(/^(?:高亮|标出|指出)(.{1,48})$/);
    const page=text.match(/^(?:打开|进入|切换到)(园区总览|排放分析|用能分析|能流网络|碳流网络|数字孪生|企业名录|减排管理|问题诊断|定位溯源|效果预测|策略生成)$/);
    if (cameras.some(c=>c===camera)) add("地图",camera);
    else if (/^(?:生成|导出|制作)(?:园区)?减碳(?:策略)?报告$/.test(text)) add("生成报告","减碳策略");
    else if (heat) add("热力月份",String(Number(heat[1])));
    else if (search) add("搜索名录",search[1]);
    else if (enterprise && !/溯源|问题|原因|差距|为什么|分析|哪里/.test(enterprise[1])) add("定位企业",enterprise[1]);
    else if (focus) add("高亮",focus[1]);
    else if (page) add("打开页面",page[1]);
    else return;
  }
  if (steps.filter(s=>s.operation==="生成报告").length>1) throw new Error("一次只生成一份报告");
  if (steps.every(s=>s.operation==="打开页面" || s.operation==="高亮")) return;
  return {kind:"plan",steps:steps.map(checked)};
}
