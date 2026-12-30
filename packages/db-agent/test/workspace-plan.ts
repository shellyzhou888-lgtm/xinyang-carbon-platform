import assert from "node:assert/strict";
import {quickPlan,planTool} from "../src/workspace-plan.js";
import {chartAction,requestedChart} from "../src/manager-actions.js";
import type {ChartData} from "../src/charts.js";

const command=(message:string)=>quickPlan(message,2025)?.steps;
assert.deepEqual(command("打开绿色家居片区，再定位万华生态"),[
  {operation:"地图",value:"绿色家居",year:2025},
  {operation:"定位企业",value:"万华生态",year:2025}
]);
assert.deepEqual(command("切换到三维，然后放大地图，再隐藏标识")?.map(s=>s.value),["三维","放大","隐藏标识"]);
assert.equal(command("企业名录搜索光电")?.[0].value,"光电");
assert.equal(command("生成 2024 年减碳策略报告")?.[0].year,2024);
assert.equal(command("不要生成减碳报告"),undefined);
assert.equal(command("打开绿色家居再删除企业"),undefined);
assert.equal(command("打开 2025 年 6 月能耗热力图")?.[0].value,"6");
assert.throws(()=>command("切换到13月热力图"));
assert.equal(command("打开https://example.com"),undefined);
assert.equal(command("放大地图，".repeat(10)),undefined);
const steps=command("打开企业名录，再企业名录搜索光电")!;
assert.equal((await planTool.execute("fixture",{steps})).content.length,1);
const data:ChartData={year:2025,profile:"GIP_2026",structure:[],forecast:[],ranking:[],
  monthly:[1,4,10].map(n=>({month:"2025-"+String(n).padStart(2,"0"),tce:n,co2_t:n*2,estimated_share:0}))};
const chart=chartAction("月度碳排放",data,{fromMonth:4,toMonth:6});
assert(chart.kind==="chart");
assert.deepEqual(chart.rows,[{name:"4月",value:8}]);
assert.throws(()=>chartAction("月度碳排放",data,{fromMonth:10,toMonth:1}));
assert.equal(requestedChart("画出2025年上半年能耗趋势",2024)?.toMonth,6);
assert.equal(requestedChart("显示企业能耗排名前5名",2024)?.top,5);
assert.equal(requestedChart("查看上半年企业能耗排名",2024),undefined);
assert.equal(requestedChart("查看碳排放",2024),undefined);
assert.throws(()=>requestedChart("画出12月至1月能耗图",2024));
console.log("Workspace plan and chart filters passed");
