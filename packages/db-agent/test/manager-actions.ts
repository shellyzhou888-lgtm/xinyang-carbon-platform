import assert from "node:assert/strict";
import { chartAction, destination, requestedNavigation } from "../src/manager-actions.js";
import type { ChartData } from "../src/charts.js";

const current = {page:"/energy",tab:"flow",year:2025};
assert.deepEqual(requestedNavigation("小云，请切换到2022年。",current), destination("能流网络",2022));
assert.deepEqual(requestedNavigation("打开 2025 年碳流网络"), destination("碳流网络",2025));
assert.equal(requestedNavigation("打开碳流网络并分析原因"), undefined);
assert.equal(requestedNavigation("不要打开能源"), undefined);
assert.equal(requestedNavigation("打开https://example.com"), undefined);
assert.throws(()=>destination("constructor",2025));
assert.throws(()=>destination("碳流网络",2021));
const data:ChartData = {year:2025, profile:"GIP_2026", structure:[],ranking:[],forecast:[], monthly:[
  {month:"2024-12", tce:1, co2_t:3, estimated_share:0},
  {month:"2025-01", tce:0, co2_t:null, estimated_share:0},
]};
const chart = chartAction("月度综合能耗",data);
assert(chart.kind==="chart");
assert.deepEqual(chart.rows,[{name:"1月",value:0}]);
assert.throws(()=>chartAction("月度碳排放",data));
console.log("Manager navigation and chart tests passed");
