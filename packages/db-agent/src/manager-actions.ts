import { planTool, type WorkspacePlan } from "./workspace-plan.js";
import { StringEnum, Type } from "@earendil-works/pi-ai";
import type { AgentTool } from "@earendil-works/pi-agent-core";
import { getChartData, type ChartData } from "./charts.js";
import { getDiagnosisLoop } from "./diagnosis-loop.js";

const pages = {
  园区总览: ["/"], 数字孪生: ["/energy","heat"], 用能分析: ["/energy","consumption"],
  能流网络: ["/energy","flow"], 绿能利用: ["/energy","renewable"], 能效对标: ["/energy","intensity"],
  排放分析: ["/carbon","analysis"], 产品碳足迹: ["/carbon","product"], 碳流网络: ["/carbon","flow"],
  减排管理: ["/carbon","targets"], 碳资产: ["/carbon","asset"],
  问题诊断: ["/diagnosis","diagnose"], 定位溯源: ["/diagnosis","locate"], 对标评价: ["/diagnosis","evaluate"],
  策略生成: ["/diagnosis","strategy"], 效果预测: ["/diagnosis","effect"],
  企业名录: ["/enterprises"], 数据管理: ["/admin/data"], 数据治理: ["/admin"], 指标配置: ["/admin/indicators"],
} as const;
const metrics = ["月度综合能耗", "月度碳排放", "能源结构", "企业能耗排名"] as const;
type Metric = typeof metrics[number];
export type ManagerAction = WorkspacePlan
  | { kind: "focus"; target: string }
  | { kind: "navigate"; title: string; href: string }
  | { kind: "chart"; title: string; unit: string; style: "bar" | "line"; rows: { name: string; value: number | null }[] }
  | { kind: "diagnosis"; title: string; href: string; findings: string[]; strategies: string[]; gaps: string[]; forecast: string };

export function destination(title: string, year: number): ManagerAction {
  if (!Object.hasOwn(pages, title)) throw new Error("未知页面");
  const [path, tab] = pages[title as keyof typeof pages];
  const first = path === "/energy" ? 2021 : 2023;
  if (!Number.isInteger(year) || year < first || year > Math.max(2025, new Date().getFullYear()))
    throw new Error("此页不支持该年份，起始年为" + first);
  return { kind: "navigate", title: year + " 年 · " + title, href: path + "?year=" + year + (tab ? "&tab=" + tab : "") };
}

export function chartAction(metric: Metric, data: ChartData, filter:{fromMonth?:number;toMonth?:number;top?:number}={}): Extract<ManagerAction,{kind:"chart"}> {
  const {fromMonth=1,toMonth=12,top=10}=filter;
  if (fromMonth>toMonth) throw new Error("起始月份不能晚于结束月份");
  const carbon = metric === "月度碳排放";
  const rows = metric === "能源结构" ? data.structure.map(r => ({ name:r.name, value:r.tce }))
    : metric === "企业能耗排名" ? data.ranking.slice(0, top).map(r => ({ name:r.name, value:r.tce }))
    : data.monthly.filter(r => r.month.startsWith(data.year + "-") && Number(r.month.slice(5))>=fromMonth && Number(r.month.slice(5))<=toMonth).map(r => ({
        name: Number(r.month.slice(5)) + "月", value: carbon ? r.co2_t : r.tce,
      }));
  if (!rows.some(r => r.value != null)) throw new Error("所选年份暂无该指标数据，不可按零处理");
  return { kind:"chart", title:data.year + " 年 · " + metric + (metric.startsWith("月度") && (fromMonth>1||toMonth<12) ? "（"+fromMonth+"–"+toMonth+"月）" : ""), unit:carbon ? "tCO₂" : "tce",
    style:metric.startsWith("月度") ? "line" : "bar", rows };
}

function result(action: ManagerAction, evidence?: unknown) {
  return { content:[{ type:"text" as const, text:JSON.stringify(evidence ?? action) }], details:{ action } };
}

const year = Type.Integer({minimum:2021, maximum:Math.max(2025, new Date().getFullYear())});
const navigate = Type.Object({ page:StringEnum(Object.keys(pages)), year });
const plot = Type.Object({ metric:StringEnum([...metrics]), year, fromMonth:Type.Optional(Type.Integer({minimum:1,maximum:12})), toMonth:Type.Optional(Type.Integer({minimum:1,maximum:12})), top:Type.Optional(Type.Integer({minimum:1,maximum:10})) });
const diagnose = Type.Object({ year:Type.Integer({minimum:2023, maximum:Math.max(2025, new Date().getFullYear())}) });

const openPage: AgentTool<typeof navigate> = {
  name:"open_workspace", label:"打开工作区", parameters:navigate,
  description:"仅在用户要求打开、切换、返回页面或切换年份时调用。能源默认数字孪生，碳排默认排放分析。仅能源支持2021和2022。",
  async execute(_, args) { return result(destination(args.page, args.year)); },
};
const chart: AgentTool<typeof plot> = {
  name:"plot_metric", label:"生成园区图表", parameters:plot,
  description:"生成指定年度的园区真实数据图表。月度指标可指定fromMonth和toMonth，企业能耗排名可指定top前1至10。多指标或多年份分别调用。",
  async execute(_, args) { return result(chartAction(args.metric, await getChartData(args.year),args)); },
};
const diagnosis: AgentTool<typeof diagnose> = {
  name:"run_diagnosis", label:"执行能碳诊断", parameters:diagnose,
  description:"按页面规则对园区与企业运行年度诊断、定位问题、匹配策略并计算次年情景预测。返回重点样例和整体效果，不修改业务数据。",
  async execute(_, args) {
    const { findings, strategies, effect, gaps, matrix } = await getDiagnosisLoop(args.year);
    if (!matrix.length || !matrix.some(r => Object.values(r.results).some(v => v !== "na")))
      throw new Error("该年缺少可诊断数据");
    const priorities = { high:0, warning:1, info:2 };
    const top = findings.sort((a,b) => priorities[a.severity]-priorities[b.severity]).slice(0,5);
    const options = strategies.sort((a,b) => b.co2Reduction-a.co2Reduction).slice(0,5);
    const action: ManagerAction = {
      kind:"diagnosis", title:args.year + " 年 · " + findings.length + " 项问题，" + strategies.length + " 项候选策略",
      href:"/diagnosis?year=" + args.year + "&tab=diagnose",
      findings:top.map(f => f.objectName + " · " + f.title + "（" + f.evidence + "）"),
      strategies:options.map(s => s.enterpriseName + " · " + s.name + "，预计减排 " + s.co2Reduction + " tCO₂"),
      gaps:gaps.slice(0,3),
      forecast:effect.withStrategiesCo2 == null ? "缺少次年排放预测" :
        effect.nextYear + " 年策略情景排放 " + effect.withStrategiesCo2 + " tCO₂",
    };
    return result(action, { ...action, effect, note:"问题与策略各最多展示五项，效果为情景测算" });
  },
};
const focusSchema = Type.Object({target:Type.String({minLength:1,maxLength:48})});
const focus: AgentTool<typeof focusSchema> = {
  name:"focus_workspace", label:"定位页面内容", parameters:focusSchema,
  description:"用户明确要求定位或标出图表、指标、内容标签时调用。传入标题关键词。可先打开指定页面再定位。只有浏览器能确认是否找到，不能声称已找到。",
  async execute(_, {target}) { return result({kind:"focus",target}, {status:"已请求浏览器定位",target}); },
};
export const managerActions = [openPage, chart, diagnosis, focus, planTool];

// Only exact navigation commands bypass the model. Leave questions and compound requests to Pi.
export function requestedNavigation(message: string, context: {page?:string; tab?:string; year?:number} = {}) {
  const match = message.replace(/\s/g,"").match(/^(?:小云[，,]?)?(?:请)?(?:帮我)?(?:先)?(?:打开|切换到?|切到|跳转到?|进入|回到|返回)(?:(20\d{2})年?的?)?([\u4e00-\u9fff]*)[。！!]?$/);
  if (!match) return;
  const [, explicit, label] = match;
  const aliases: Record<string,string> = {
    总览:"园区总览", 首页:"园区总览", 能源:"数字孪生", 能源管理:"数字孪生",
    碳排:"排放分析", 碳排管理:"排放分析", 碳管理:"排放分析", 诊断:"问题诊断",
    综合诊断:"问题诊断", 名录:"企业名录", 后台:"数据管理", 指标体系:"指标配置",
  };
  const current = Object.entries(pages).find(([, [path, tab]]) =>
    path === context.page && (!context.tab || context.tab === tab));
  const title = label ? aliases[label] ?? label : explicit && current?.[0];
  if (!title || !Object.hasOwn(pages, title)) return;
  return destination(title, explicit ? Number(explicit) : context.year ?? 2025);
}

// Validate both halves before taking any action. Leave ambiguous requests to Pi.
export function guidedNavigation(message:string, context:Parameters<typeof requestedNavigation>[1]) {
  const pair = message.trim().match(/^(.+?)(?:[，,]\s*(?:然后|再|并)?|然后|再|并)\s*(?:帮我)?(?:指出|高亮|标出|定位到|找到)([^，,。；！？]{1,48})[。！]?$/);
  if (!pair || !pair[2].trim() || /然后|并|再|解释/.test(pair[2])) return;
  const navigation = requestedNavigation(pair[1], context);
  if (navigation?.kind === "navigate") return { navigation, target:pair[2] };
}

// Common filter requests can use the same read-only chart query without a planning round trip.
export function requestedChart(message:string,currentYear:number) {
  const text=message.replace(/\s/g,"").replace(/^(?:小云[，,]?)?(?:请)?(?:帮我)?/,"").replace(/[。！]$/,"");
  const match=text.match(/^(?:画出|绘制|展示|查看|只看|显示)(?:(20\d{2})年的?)?(?:园区)?(?:(上半年|下半年)|(\d{1,2})月?(?:到|至|[-–])(\d{1,2})月)?的?(?:月度)?(综合能耗|能耗|碳排放|企业能耗排名|能源结构)(?:前(\d{1,2})名?)?(?:趋势图?|折线图|柱状图|图表|图)?$/);
  if (!match) return;
  const [,explicit,half,start,end,label,limit]=match;
  const year=Number(explicit||currentYear);
  if (!Number.isInteger(year)||year<2021||year>Math.max(2025,new Date().getFullYear())) throw new Error("此页不支持该年份");
  const fromMonth=start?Number(start):half==="下半年"?7:1;
  const toMonth=end?Number(end):half==="上半年"?6:12;
  const top=limit?Number(limit):10;
  if (fromMonth<1 || toMonth>12 || fromMonth>toMonth || top<1 || top>10) throw new Error("月份无效或排名超出前十");
  const metric:Metric=label==="企业能耗排名" || label==="能源结构"?label:label==="碳排放"?"月度碳排放":"月度综合能耗";
  if ((start || half) && !metric.startsWith("月度") || limit && metric!=="企业能耗排名") return;
  if (metric.startsWith("月度") && !half && !start && !/图|月度|趋势/.test(text)) return;
  return {year,metric,fromMonth,toMonth,top};
}
