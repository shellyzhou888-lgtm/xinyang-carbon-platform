import ExcelJS from "exceljs";
import assert from "node:assert/strict";
import { portalData, portalWrite, companyLogin, closePool, sheet, readingTemplate } from "../dist/index.mjs";
import { randomUUID } from "node:crypto";
const url = new URL(process.env.DATABASE_URL);
assert(
  url.searchParams.get("host")?.startsWith("/private/tmp/gsdb.") &&
    url.hostname === "localhost" &&
    process.env.PORTAL_TEST === "isolated",
);
const org = process.env.TEST_ORG || "E_BAIDE",
  user = "test-" + randomUUID(),
  password = randomUUID(),
  park = { user: (process.env.AUTH_USERNAME = "park-test") };
const save = (op, fields = {}, who = park) => portalWrite(who, { org, op, ...fields });
const month = process.argv[2] || "2025-06",
  year = +month.slice(0, 4),
  carrier = "ELEC_GRID",
  ref = user;
try {
  await save("account", { login: user, password });
  assert.equal(await companyLogin(user, "invalid"), undefined);
  const company = { user, ...(await companyLogin(user, password)) };
  assert.equal(company.org, org);
  const data = () => portalData(company, year);
  const current = async (kind) => (await data()).entries.find((d) => d.kind === kind && d.is_current);
  assert.equal((await data()).companies.length, 1);
  await assert.rejects(() => portalData({ ...company, org: "E_TIANYI" }, year));
  await assert.rejects(() => save("task", { title: "填报", month }, company));
  await save("task", { title: "填报", month });
  await save("task", { title: "核算", month });
  await save("meter", { ref, title: "测试表", carrier, multiplier: "2", location: "车间" }, company);
  await save("rule", { ref, title: "A", other: "B", share: "30" }, company);
  await save("rule", { ref, method: "面积", parts: "车间,30\n仓库,10\n办公,10" }, company);
  await assert.rejects(() => save("rule", { ref, method: "比例", parts: "A,20\nB,30" }, company));
  await save("source", { title: "外购电", boundary: "测试厂区", carrier }, company);
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(await readingTemplate());
  book.worksheets[0].addRow([ref, month, "1000", ""]);
  await portalWrite(company, { op: "upload" }, await book.xlsx.writeBuffer());
  const id = (await current("读数")).id;
  assert.deepEqual(
    JSON.parse((await current("读数")).body.split).allocations.map((r) => r.value),
    [1200, 400, 400],
  );
  await assert.rejects(() => save("approve", { id }, company));
  await save("approve", { id });
  await assert.rejects(() => save("approve", { id }));
  await save(
    "process",
    { month, title: "隔离测试", quantity: "2", unit: "t", rate: "0.5", boundary: "测试", basis: "仅测试" },
    company,
  );
  await save("approve", { id: (await current("工艺")).id });
  await save(
    "gas",
    {
      month,
      title: "隔离测试",
      quantity: "2",
      gas: "测试气体",
      gwp: "100",
      boundary: "测试",
      basis: "虚构系数，仅限自动化验证",
    },
    company,
  );
  await save("approve", { id: (await current("其他气体")).id });
  await save("calculate", { id: (await current("核算")).id }, company);
  assert(+(await current("核算")).body.s2 > 0);
  assert.equal((await current("核算")).body.s1, "1");
  assert.equal((await current("核算")).body.equivalent, "1.2");
  await save("approve", { id: (await current("核算")).id });
  await save("reading", { ref, month, quantity: "1200", note: "复核" }, company);
  await save("approve", { id: (await current("读数")).id });
  assert.equal((await current("核算")).state, "待重算");
  const rows = (await data()).rows.filter((r) => r.month === month);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].quantity, 2400);
  // A second meter can be approved while a correction on the first is pending.
  await save("reading", { ref, month, quantity: "1800", note: "待核" }, company);
  const pending = (await current("读数")).id;
  const other = ref + "-2";
  await save("meter", { ref: other, title: "测试分表", carrier, multiplier: "1", location: "车间二" }, company);
  await save("reading", { ref: other, month, quantity: "10" }, company);
  await save("approve", { id: (await current("读数")).id });
  assert.equal((await data()).rows.find((r) => r.month === month && r.carrier === carrier).quantity, 2410);
  await save("reject", { id: pending, note: "需复查" });
  await save("reading", { ref, month, quantity: "1250", note: "复查完成" }, company);
  await save("approve", { id: (await current("读数")).id });
  assert.equal((await data()).rows.find((r) => r.month === month && r.carrier === carrier).quantity, 2510);
  assert((await sheet(rows, "能耗")).length > 1000);
  await save(
    "meter",
    { ref: ref + "-sub", parent: ref, title: "分表", carrier, multiplier: "1", location: "车间" },
    company,
  );
  await save("reading", { ref: ref + "-sub", month, quantity: "100" }, company);
  await save("approve", { id: (await current("读数")).id });
  assert.equal((await data()).rows.find((r) => r.month === month && r.carrier === carrier).quantity, 2510);
  await save("meter",{ref:ref+"-steam",title:"蒸汽",carrier:"HEAT_FOSSIL",multiplier:"2",location:"热站",gjPerTon:"2.5",heatSource:"仅用于验证换算"},company);
  await save("reading",{ref:ref+"-steam",month,quantity:"10"},company);
  assert.equal((await current("读数")).body.quantity,"50");
  await save("approve",{id:(await current("读数")).id});
  assert.equal((await data()).rows.find(r=>r.month===month&&r.carrier==="HEAT_FOSSIL").quantity,50);
  const nextMonth=year+"-12";
  await save("task",{title:"填报",month:nextMonth});
  await save("reading",{ref,month:nextMonth,quantity:"12"},company);
  await save("approve",{id:(await current("读数")).id});
  assert((await current("填报")).body.missing.includes(ref+"-steam"));
  await save("report", { title: "综合", year: String(year), org: "XYEDZ" });
  assert(!(await data()).entries.some((r) => r.org !== org));
  const archive = (await portalData(park, year)).entries.find((d) => d.kind === "报表");
  assert(!archive.body.snapshot);
  const snapshot = (await portalData(park, year, archive.id)).entries.find((d) => d.id === archive.id);
  assert(JSON.parse(snapshot.body.snapshot).rows.some((r) => r.carrier === "PROCESS"));
  await save("alert", { title: "异常", note: "测试" });
  await save("respond", { id: (await current("预警")).id, note: "完成" }, company);
  await save("approve", { id: (await current("预警")).id });
  await save("account", { login: user, disable: "yes" });
  await assert.rejects(data);
  console.log("PASS", month);
} finally {
  await closePool();
}
