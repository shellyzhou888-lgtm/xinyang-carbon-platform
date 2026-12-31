import EnergyFlow from "@/components/EnergyFlow";
import Link from "next/link";
import { BusinessError, portalData, type PortalData, type Entry } from "@xinyang/db-agent";
import { identity } from "@/lib/access";
import { PageHeading, Panel } from "@/components/WorkspaceParts";
import { Stat } from "@/components/MotionParts";
import { formatNumber as fmt, ENERGY_YEARS } from "@/lib/workspace";
import {
  AccessMode,
  ChoiceField,
  FactorCreateFields,
  Form,
  GasFields,
  MonthSelect,
  Monthly,
  PasswordNotice,
  Print,
  ProcessFields,
  ReadingFormFields,
  ReadingUploadField,
  RulePartsField,
  SmartImportPanel,
  SourceFields,
} from "./Controls";
import "./portal.css";

const tabs: Record<string, string> = {
  flow: "能流网络",
  home: "企业能碳总览",
  analysis: "用能与能源结构",
  input: "采集管理与填报",
  meter: "表计档案",
  rule: "分摊规则",
  review: "补录修正与审核",
  emission: "范围一/范围二核算",
  process: "工艺与非CO₂排放",
  source: "排放源与边界管理",
  calc: "核算任务流程与结果追溯",
  factor: "排放因子库",
  project: "减排项目展示",
  alert: "异常预警与处置",
  profile: "企业能碳档案",
  task: "填报任务",
  account: "企业账号",
  report: "报表中心",
  history: "操作记录",
  brief: "园区能碳驾驶舱",
};
const labels: Record<string, string> = {
  limitTce: "年度能耗 tce",
  limitCo2: "年度排放 tCO₂",
  rate: "因子 tCO₂/单位",
  unit: "活动量单位",
  basis: "因子出处及版本",
  contact: "负责人及联系方式",
  credit: "信用代码",
  address: "地址",
  policy: "碳管理制度与目标",
  products: "主要产品",
  location: "安装位置",
  carrier: "能源代码",
  multiplier: "倍率",
  quantity: "实际用量",
  reading: "本期表量",
  allocation: "分摊结果",
  boundary: "核算边界",
  gas: "气体",
  mass: "排放量 kg",
  gwp: "全球变暖潜势",
  gasBasis: "其他气体折算依据",
  equivalent: "范围一折算 tCO₂e",
  gjPerTon: "蒸汽折热 GJ/t",
  heatSource: "折热依据",
  parent: "上级总表",
  missing: "缺报表号",
  share: "首项占比 %",
  other: "剩余分摊对象",
  expected: "预计减排 tCO₂",
  actual: "申报实际减排 tCO₂",
  note: "说明",
  review: "审核意见",
  reply: "整改反馈",
  s1: "范围一 tCO₂",
  s2: "范围二 tCO₂",
  month: "月份",
};
function Field({
  name,
  label,
  type = "text",
  value,
  optional = false,
  placeholder,
}: {
  name: string;
  label: string;
  type?: string;
  value?: string;
  optional?: boolean;
  placeholder?: string;
}) {
  return (
    <label>
      {label}
      <input
        type={type}
        name={name}
        required={!optional}
        defaultValue={value}
        placeholder={placeholder}
        step={type === "number" ? "any" : undefined}
        min={type === "number" ? 0 : undefined}
        maxLength={500}
        autoComplete={name === "currentPassword" ? "current-password" : type === "password" ? "new-password" : "off"}
      />
    </label>
  );
}
function Table({ heads, rows }: { heads: string[]; rows: React.ReactNode[][] }) {
  return rows.length ? (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            {heads.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {row.map((v, j) => (
                <td key={j}>{v ?? "—"}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ) : (
    <p className="op-empty">暂无记录</p>
  );
}
type Rows = PortalData["rows"];
function Records({ rows }: { rows: Rows }) {
  return (
    <Table
      heads={["企业 / 月份", "能源", "活动量", "折标 tce", "范围", "排放 tCO₂", "因子与出处", "来源 / 批次 / 核算运行"]}
      rows={rows.map((r) => [
        r.name + " · " + r.month,
        r.energy,
        fmt(r.quantity, 6) + " " + r.unit,
        fmt(r.tce, 6),
        r.scope === 1 ? "一" : "二",
        fmt(r.co2, 6),
        r.factor,
        [r.source, r.batch, r.run].join(" / "),
      ])}
    />
  );
}
function total(rows: Rows, k: "tce" | "co2") {
  const values = rows.flatMap((r) => (r[k] == null ? [] : [r[k]]));
  return values.length ? values.reduce((a, b) => a + b, 0) : null;
}
function Metrics({ rows }: { rows: Rows }) {
  return (
    <div className="stats-row">
      <Stat label="综合能耗" unit="tce" value={total(rows, "tce")} digits={3} tone="energy" />
      <Stat label="核算排放" unit="tCO₂" value={total(rows, "co2")} digits={3} tone="carbon" />
      {[1, 2].map((n) => (
        <Stat
          key={n}
          label={n === 1 ? "范围一 · 直接" : "范围二 · 电热"}
          unit="tCO₂"
          digits={3}
          value={total(
            rows.filter((r) => r.scope === n),
            "co2",
          )}
        />
      ))}
    </div>
  );
}
export default async function Portal({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const s = await identity(),
    p = await searchParams,
    preview = !s.org && typeof p.preview === "string" ? p.preview : "",
    park = !s.org && !preview;
  if (s.org && p.tab === "settings") {
    return (
      <div className="ops">
        <PageHeading eyebrow="ACCOUNT SETTINGS" title="设置" description={`企业管理端 · ${s.user}`} />
        <Panel
          title="修改登录密码"
          subtitle={
            s.mustChange
              ? "当前仍在使用初始密码，建议尽快修改以保障账号安全。修改后需使用新密码重新登录。"
              : "修改后所有已登录的设备均需使用新密码重新登录。"
          }
        >
          <Form org={s.org} op="password" label="保存并重新登录">
            <Field name="currentPassword" label="当前密码" type="password" />
            <Field name="password" label="新密码（12 至 128 位）" type="password" />
            <Field name="confirmPassword" label="确认新密码" type="password" />
          </Form>
        </Panel>
        <Link className="btn" href="/portal">
          返回企业工作台
        </Link>
      </div>
    );
  }
  const year = ENERGY_YEARS.some((y) => y === Number(p.year)) ? Number(p.year) : new Date().getFullYear();
  let data: PortalData;
  try {
    data = await portalData(s, year, p.archive, preview);
  } catch (e) {
    return (
      <Panel title="能碳业务暂不可用">
        <p>
          {e instanceof BusinessError
            ? e.message
            : "请检查园区数据库连接及 0035 业务迁移。原有分析页面可从顶部导航进入。"}
        </p>
      </Panel>
    );
  }
  const sections: Record<string, string[]> = {
    home: park ? ["brief", "report"] : ["home"],
    energy: park
      ? ["meter", "rule", "task", "review", "report"]
      : ["analysis", "meter", "rule", "input", "review", "flow", "report"],
    carbon: ["emission", "source", "process", "factor", "calc", "project", "report"],
    diagnosis: ["alert"],
    enterprises: ["profile", "report", "history"],
    admin: park ? ["account", "task", "review", "report", "history"] : ["profile", "report", "history"],
  };
  const section = Object.hasOwn(sections, p.section) ? p.section : park ? "admin" : "home";
  const options = sections[section],
    tab = options.includes(p.tab) ? p.tab : options[0];
  const { companies, entries, accounts, carriers, factors, factorSources } = data;
  const org = s.org || preview || companies.find((o) => o.code === p.org)?.code || "";
  const company = companies.find((o) => o.code === org);
  const name = (code: string) => companies.find((o) => o.code === code)?.name ?? code;
  const link = (t: string, sec = section, code = org) =>
    "/portal?" +
    new URLSearchParams({ section: sec, tab: t, year: String(year), org: code, ...(preview ? { preview } : {}) });
  const scoped = entries.filter((d) => !org || d.org === org);
  const docs = scoped.filter((d) => d.is_current);
  const list = (kind: string) => docs.filter((d) => d.kind === kind);
  const rows = data.rows.filter((r) => !org || r.org === org);
  const meters = list("表计");
  const target = list("目标").find((d) => d.ref === String(year))?.body;
  const transfers = list("读数")
    .filter((d) => d.state === "已审核" && d.body.month.startsWith(String(year)) && d.body.split)
    .flatMap((d) => {
      const { title, other, share, allocations } = JSON.parse(d.body.split),
        c = carriers.find((c) => c.code === d.body.carrier);
      const parts: { name: string; value: number }[] =
        allocations ??
        [title, other].map((name, i) => ({
          name,
          value: (Number(d.body.quantity) * (i ? 100 - Number(share) : Number(share))) / 100,
        }));
      return parts.map((v) => ({
        source: "表计 · " + d.body.title,
        target: "分项 · " + v.name,
        energy: c?.name ?? d.body.carrier,
        quantity: v.value,
        unit: c?.unit ?? "",
      }));
    });
  const progress = target ? (
    <Panel title="企业年度目标进度">
      {(["tce", "co2"] as const).map((k) => {
        const limit = Number(k === "tce" ? target.limitTce : target.limitCo2),
          q = total(rows, k);
        return (
          <div className="op-mix" key={k}>
            {k === "tce" ? "能耗" : "排放"}
            <progress max={limit} value={q ?? 0} />
            {q == null ? "—" : fmt((q / limit) * 100) + "%"} · 上限 {limit} {k === "tce" ? "tce" : "tCO₂"}
          </div>
        );
      })}
    </Panel>
  ) : null;
  const record = list("档案")[0]?.body;
  const archived = tab === "report" ? list("报表").find((r) => r.id === p.archive && r.body.snapshot) : undefined;
  const snapshot: { rows: Rows; extra: Entry[] } | undefined = archived
    ? JSON.parse(archived.body.snapshot)
    : undefined;
  const view = snapshot?.rows ?? rows;
  const reportEnergy = archived?.body.title.endsWith("能耗报告");
  const reportCarbon = archived?.body.title.endsWith("碳排报告");
  const scopeRows = [1, 2].map((n) => view.filter((r) => r.scope === n));
  const reportTable = reportEnergy ? (
    <Table
      heads={["企业", "月份", "能源", "活动量", "单位", "折标 tce", "批次"]}
      rows={view
        .filter((r) => r.carrier !== "PROCESS")
        .map((r) => [r.name, r.month, r.energy, r.quantity, r.unit, fmt(r.tce, 6), r.batch])}
    />
  ) : reportCarbon ? (
    <Table
      heads={["核算范围", "活动记录", "排放 tCO₂"]}
      rows={scopeRows.map((a, i) => ["范围" + (i + 1), a.length, fmt(total(a, "co2"), 6)])}
    />
  ) : null;
  const monthTotals = (k: "tce" | "co2") =>
    Array.from({ length: 12 }, (_, i) =>
      total(
        view.filter((r) => Number(r.month.slice(5)) === i + 1),
        k,
      ),
    );
  const trend = (
    <Panel title="月度能耗与碳排放" subtitle="左轴为折标量，右轴为核算排放。缺失值留空。">
      {view.length ? (
        <Monthly tce={monthTotals("tce")} co2={monthTotals("co2")} />
      ) : (
        <p className="op-empty">该年度暂无能碳记录</p>
      )}
    </Panel>
  );
  const carrier = (
    <label>
      能源品种
      <select name="carrier">
        {carriers.map((c) => (
          <option key={c.code} value={c.code}>
            {c.name} · {c.unit}
          </option>
        ))}
      </select>
    </label>
  );
  const meter = (
    <label>
      表计
      <select name="ref" required>
        {!meters.length && <option value="">请先在「表计档案」登记表计</option>}
        {meters.map((m) => (
          <option key={m.ref} value={m.ref}>
            {m.ref} · {m.body.title} /{" "}
            {m.body.gjPerTon ? "t 蒸汽" : carriers.find((c) => c.code === m.body.carrier)?.unit}
          </option>
        ))}
      </select>
    </label>
  );
  const yearPrefix = String(year) + "-";
  const activityMonths = new Set(rows.map((r) => r.month).filter((m) => m.startsWith(yearPrefix)));
  const reportTasks = list("填报").filter((t) => t.ref.startsWith(yearPrefix));
  const calcTasks = list("核算").filter((t) => t.ref.startsWith(yearPrefix));
  const activityMonthHints: Record<string, string> = {};
  const taskMonthHints: Record<string, string> = {};
  const inputMonthHints: Record<string, string> = {};
  const calcMonthHints: Record<string, string> = {};
  for (const m of activityMonths) {
    activityMonthHints[m] = "已有活动数据";
    calcMonthHints[m] = "已有活动数据";
  }
  for (const t of reportTasks) {
    inputMonthHints[t.ref] = "填报" + t.state;
    taskMonthHints[t.ref] = "已下发填报";
  }
  for (const t of calcTasks) {
    calcMonthHints[t.ref] = "核算" + t.state;
    taskMonthHints[t.ref] = taskMonthHints[t.ref] ? taskMonthHints[t.ref] + " / 核算" : "已下发核算";
  }
  const now = new Date();
  const currentMonth = `${year}-${String(now.getFullYear() === year ? now.getMonth() + 1 : 12).padStart(2, "0")}`;
  const latestActivityMonth = Array.from(activityMonths).sort().at(-1);
  const defaultMonth = latestActivityMonth || currentMonth;
  const defaultInputMonth =
    reportTasks.find((t) => ["待办理", "已退回"].includes(t.state))?.ref || reportTasks[0]?.ref || defaultMonth;
  const defaultCalcMonth =
    Array.from(activityMonths)
      .sort()
      .reverse()
      .find((m) => !calcTasks.some((t) => t.ref === m)) || defaultMonth;
  const readingSums = new Map<string, { sum: number; count: number; last: number; carrier: string }>();
  for (const d of list("读数")) {
    const meterRef = d.ref.includes("/") ? d.ref.slice(d.ref.indexOf("/") + 1) : d.ref;
    const val = Number(d.body.reading || d.body.quantity);
    if (Number.isFinite(val) && val > 0) {
      const prev = readingSums.get(meterRef) ?? { sum: 0, count: 0, last: val, carrier: d.body.carrier || "" };
      prev.sum += val;
      prev.count += 1;
      readingSums.set(meterRef, prev);
    }
  }
  const meterStats: Record<string, { avg: number; last: number; carrier: string }> = {};
  for (const [ref, st] of readingSums) meterStats[ref] = { avg: st.sum / st.count, last: st.last, carrier: st.carrier };
  const meterChoices = meters.map((m) => ({
    ref: m.ref,
    carrier: m.body.carrier || "",
    label: `${m.ref} · ${m.body.title} / ${m.body.gjPerTon ? "t 蒸汽" : carriers.find((c) => c.code === m.body.carrier)?.unit || ""}`,
  }));
  const needOrg = <p className="op-empty">请在上方筛选一家企业后办理。</p>;
  const panel = (title: string, content: React.ReactNode, hint?: string) => (
    <Panel title={title} subtitle={hint}>
      {org ? content : needOrg}
    </Panel>
  );
  const table = (items: Entry[], history = false) => (
    <Table
      heads={["对象 / 单据", "业务明细", "状态", "经办 / 时间", "办理"]}
      rows={items.map((d) => {
        const b = d.body,
          review = park && !history && ["待审核", "待复核"].includes(d.state) && d.kind !== "填报";
        return [
          <>
            {name(d.org)}
            <small>
              {d.kind} · {b.title} {["表计", "读数", "分摊"].includes(d.kind) ? d.ref : ""}
            </small>
          </>,
          <>
            {Object.entries(b).map(([key, v]) =>
              labels[key] && v ? (
                <small key={key}>
                  {labels[key]}　{v}
                </small>
              ) : null,
            )}
            {b.detail && (
              <details>
                <summary>核算依据</summary>
                {(JSON.parse(b.detail) as (Rows[number] & { boundary: string; title: string })[]).map((r) => (
                  <p key={r.activity}>
                    {r.boundary} / {r.title} · {r.energy} {r.quantity} {r.unit} · 因子 {r.factor} · {r.co2} tCO₂ · 批次{" "}
                    {r.batch} / 运行 {r.run}
                  </p>
                ))}
              </details>
            )}
          </>,
          <span className="chip">{d.state}</span>,
          <>
            {d.actor}
            <small>
              {d.time} · 批次 {d.batch_id}
            </small>
          </>,
          <>
            {review && (
              <>
                <Form op="approve" org={d.org} id={d.id} label="通过" />
                <Form op="reject" org={d.org} id={d.id} label="退回">
                  <ChoiceField
                    name="note"
                    label="退回原因"
                    compact
                    options={[
                      "计量凭证或说明不完整，请补充",
                      "表计读数与历史月份偏差较大，请核实",
                      "因子出处及版本未注明，请完善",
                      "核算边界或排放源描述不清晰，请细化",
                      "总分表差额异常，请复核分表读数",
                    ]}
                  />
                </Form>
              </>
            )}
            {!park && !history && d.kind === "核算" && ["待办理", "已退回", "待重算"].includes(d.state) && (
              <Form op="calculate" org={org} id={d.id} label="核算并提交" />
            )}
            {!park && !history && d.kind === "预警" && ["待整改", "已退回"].includes(d.state) && (
              <Form op="respond" org={org} id={d.id} label="提交整改">
                <ChoiceField
                  name="note"
                  label="处理结果"
                  compact
                  options={[
                    "已核查表计读数与倍率，确认无误并附说明",
                    "已完成设备负荷排查与运行参数优化",
                    "已补录缺失数据并重新提交审核",
                    "已制定节能降碳整改计划并落实责任人",
                  ]}
                />
              </Form>
            )}
            {d.kind === "报表" && (
              <Link
                href={
                  link("report", "admin", d.org === "XYEDZ" ? "" : d.org).replace("year=" + year, "year=" + b.year) +
                  "&archive=" +
                  d.id
                }
              >
                查阅快照
              </Link>
            )}
            {!org && d.org !== "XYEDZ" && <Link href={link(tab, section, d.org)}>选择企业</Link>}
          </>,
        ];
      })}
    />
  );
  const show = (kind: string) => <Panel title={kind + "记录"}>{table(list(kind))}</Panel>;
  const energyLinks = (
    <div className="op-actions">
      <a href={`/api/portal?year=${year}&org=${encodeURIComponent(org)}&type=energy`}>能耗 Excel</a>
      <a href={`/api/portal?year=${year}&org=${encodeURIComponent(org)}&type=carbon`}>碳排 Excel</a>
      <Link href={link("report", section === "home" ? "admin" : section)}>报表与归档</Link>
    </div>
  );
  const mix = (
    <Panel title="能源消费结构">
      {Array.from(new Set(view.filter((r) => r.carrier !== "PROCESS").map((r) => r.energy))).map((e) => {
        const q = total(
          view.filter((r) => r.energy === e),
          "tce",
        );
        return (
          <div className="op-mix" key={e}>
            {e}
            <progress value={Math.max(0, q || 0)} max={Math.max(0.000001, total(view, "tce") || 0)} />
            {fmt(q, 3)} tce
          </div>
        );
      })}
      {!view.length && <p className="op-empty">暂无用能数据</p>}
    </Panel>
  );
  const tasks = docs.filter((d) => ["待办理", "已退回", "待重算", "待整改"].includes(d.state));
  const diagnostic = (
    <Panel title="异常检测与节能建议" subtitle="本月用能较上月增长超过 20% 时提醒复核，作为运营提示。">
      {monthTotals("tce").map((v, i, a) =>
        v != null && Number(a[i - 1]) > 0 && v > Number(a[i - 1]) * 1.2 ? (
          <p key={i}>
            {i + 1} 月能耗环比增加 {fmt((v / Number(a[i - 1]) - 1) * 100)}%，请核查产量变化、表计倍率与非生产时段负荷。
          </p>
        ) : null,
      )}
      <p>
        缺失排放结果 {rows.filter((r) => r.co2 == null).length} 条，待办及退回 {tasks.length} 项。
      </p>
    </Panel>
  );
  const volume = total(view, "co2");
  const breakdown = (
    <Panel title="碳排放来源" subtitle="各能源品种及工艺排放占年度核算排放的比例">
      {Array.from(new Set(view.map((r) => r.energy)))
        .map((e) => ({
          name: e,
          value: total(
            view.filter((r) => r.energy === e),
            "co2",
          ),
        }))
        .filter((x) => x.value !== null)
        .sort((a, b) => Number(b.value) - Number(a.value))
        .map((r) => (
          <div className="op-mix op-carbon" key={r.name}>
            {r.name}
            <progress value={Math.max(0, r.value || 0)} max={Math.max(0.000001, volume || 0)} />
            {volume ? fmt((100 * Number(r.value)) / volume) + "%" : "—"}
          </div>
        ))}
      {volume == null && <p className="op-empty">暂无已计算排放</p>}
    </Panel>
  );
  const extras = snapshot?.extra ?? docs;
  const gases = extras.filter(
    (e) => e.kind === "其他气体" && e.state === "已审核" && e.body.month.startsWith(String(year)),
  );
  const nonCO2 = gases.reduce((total, r) => total + Number(r.body.equivalent), 0);
  const checks = list("填报")
    .filter((t) => t.ref.startsWith(String(year)))
    .flatMap((task) => {
      const expected: string[] = JSON.parse(task.body.expectedMeters || "[]");
      const readings = list("读数").filter((r) => r.org === task.org && r.body.month === task.ref);
      const missing = expected.filter((ref) => !readings.some((r) => r.ref === task.ref + "/" + ref));
      const result: string[][] = [
        [
          name(task.org),
          task.ref,
          "填报完整性",
          missing.length
            ? "缺报 " + missing.join("、")
            : "已报 " + readings.length + " 块 · 应报 " + expected.length + " 块",
        ],
      ];
      for (const main of readings.filter((r) => !r.body.parent)) {
        const subs = readings.filter((r) => r.body.parent === main.ref.slice(8));
        if (!subs.length) continue;
        const delta = Number(main.body.quantity) - subs.reduce((sum, r) => sum + Number(r.body.quantity), 0);
        result.push([
          name(task.org),
          task.ref,
          main.body.title + " · 总分表差额",
          fmt(delta, 6) + (delta < 0 ? " · 分表超总表，请复核" : " · 未分配"),
        ]);
      }
      return result;
    });
  return (
    <AccessMode locked={!!preview || !data.ready}>
      <div className="ops">
        {s.org && s.mustChange && <PasswordNotice />}
        {(preview || !data.ready) && (
          <div className="op-readonly" role="status">
            {preview ? "企业端只读预览 · " + company?.name : "只读模式"}
            {!data.ready ? " · 业务库待安装 0035，填报与审批暂不可用" : ""}
            {preview && <Link href={"/?year=" + year}>返回园区总览 →</Link>}
          </div>
        )}
        <PageHeading
          eyebrow={(park ? "PARK" : "ENTERPRISE") + " · " + year}
          title={archived?.body.title || (!park && tab === "home" ? company?.name || "企业总览" : tabs[tab])}
          description={
            (company?.name || "园区全部企业") +
            " · " +
            (archived ? "归档于 " + archived.time : "能碳管理 / " + tabs[tab])
          }
        >
          <form className="op-fields" method="get">
            {preview && <input type="hidden" name="preview" value={preview} />}
            <input type="hidden" name="section" value={section} />
            <input type="hidden" name="tab" value={tab} />
            {park && (
              <select name="org" aria-label="企业" defaultValue={org}>
                <option value="">园区全部企业</option>
                {companies.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}
            <select name="year" aria-label="分析年度" defaultValue={year}>
              {ENERGY_YEARS.map((y) => (
                <option key={y} value={y}>
                  {y} 年
                </option>
              ))}
            </select>
            <button>查看</button>
          </form>
        </PageHeading>
        {park && org && (
          <div className="op-actions">
            <Link href={"/portal?preview=" + encodeURIComponent(org) + "&year=" + year}>预览此企业工作台 →</Link>
          </div>
        )}
        {(park || options.length > 1) && (
          <nav className="op-nav">
            {park && (
              <Link
                href={
                  (section === "home" ? "/" : section === "admin" ? "/admin/data" : "/" + section) + "?year=" + year
                }
              >
                ← 返回
                {
                  (
                    {
                      energy: "能源",
                      carbon: "碳排",
                      home: "总览",
                      enterprises: "名录",
                      admin: "数据管理",
                      diagnosis: "诊断",
                    } as Record<string, string>
                  )[section]
                }
              </Link>
            )}
            {options.map((t) => (
              <Link key={t} aria-current={tab === t ? "page" : undefined} href={link(t)}>
                {t === "report" && !park ? "历史报表" : tabs[t]}
              </Link>
            ))}
          </nav>
        )}
        {["home", "analysis", "emission", "profile", "report", "brief"].includes(tab) && (
          <>
            <Metrics rows={view} />
            {view.length > 0 && (
              <small>
                GIP_2026 能源活动及审核通过的工艺 CO₂ · {view.length} 条记录 · 估算及插值{" "}
                {view.filter((r) => ["estimated", "interpolated"].includes(r.source)).length} 条 · 缺失折标或排放{" "}
                {view.filter((r) => (r.tce == null && r.carrier !== "PROCESS") || r.co2 == null).length}{" "}
                条。合计仅含已计算值，工艺排放另列，不回写园区能源口径；其他温室气体折算结果在核算与报表中单列。
              </small>
            )}
          </>
        )}
        {tab === "home" && (
          <>
            <div className="op-grid">
              {trend}
              {!data.ready ? (
                breakdown
              ) : (
                <Panel title="我的待办" subtitle="全部周期 · 选择任务前往办理">
                  {tasks.map((d) => (
                    <p key={d.id}>
                      <Link
                        href={
                          d.kind === "核算"
                            ? link("calc", "carbon")
                            : d.kind === "预警"
                              ? link("alert", "diagnosis")
                              : ["工艺", "其他气体"].includes(d.kind)
                                ? link("process", "carbon")
                                : d.kind === "档案"
                                  ? link("profile", "admin")
                                  : d.kind === "项目"
                                    ? link("project", "carbon")
                                    : link("input", "energy")
                        }
                      >
                        {d.body.title} · {d.state} →
                      </Link>
                    </p>
                  ))}
                  {!tasks.length && <p className="op-empty">当前没有待办</p>}
                </Panel>
              )}
            </div>
            <div className="op-grid">
              {mix}
              {progress || diagnostic}
            </div>
            {energyLinks}
          </>
        )}
        {["analysis", "emission"].includes(tab) && (
          <>
            {energyLinks}
            <div className="op-grid">
              {trend}
              {tab === "emission" ? breakdown : mix}
            </div>
            <Panel title="活动数据与结果追溯">
              <Records rows={rows} />
            </Panel>
          </>
        )}
        {tab === "task" && (
          <>
            {panel(
              "下发月度任务",
              <Form org={org} op="task" label="下发">
                <label>
                  任务类型
                  <select name="title">
                    <option>填报</option>
                    <option>核算</option>
                  </select>
                </label>
                <MonthSelect label="业务月份" year={year} defaultMonth={defaultMonth} hints={taskMonthHints} />
                <ChoiceField
                  name="note"
                  label="办理要求"
                  optional
                  options={[
                    "请按时核对本月全部表计读数并提交审核",
                    "请于每月 5 日前完成上月用能数据填报",
                    "请先核验当月能耗读数与排放源边界后再发起核算",
                    "请核对总分表差额并附异常波动说明",
                  ]}
                />
              </Form>,
            )}
            {show("填报")}
            {show("核算")}
          </>
        )}
        {tab === "meter" && (
          <>
            <div className="op-flow-hint">
              办理顺序：<strong>1. 表计档案</strong> → <Link href={link("rule", "energy")}>2. 分摊规则（可选）</Link> →{" "}
              <Link href={link("input", "energy")}>3. 能源填报</Link> →{" "}
              <Link href={link("review", "energy")}>4. 采集与修正</Link>
            </div>
            {panel(
              "智能导入 Excel / Word（自动匹配上传）",
              <SmartImportPanel
                org={org}
                year={year}
                hint="支持直接上传企业现有 Excel (.xlsx / .csv) 或 Word (.docx) 表格，自动识别并批量导入表计档案、月度读数等内容。"
              />,
            )}
            {panel(
              "登记计量表具",
              <Form org={org} op="meter" label="登记">
                <Field name="ref" label="表号" placeholder="如：M-ELEC-01" />
                <ChoiceField
                  name="title"
                  label="名称"
                  options={[
                    "厂区总电表",
                    "1号生产车间分电表",
                    "2号生产车间分电表",
                    "办公楼照明空调电表",
                    "配电室高压计费表",
                    "厂区天然气总表",
                    "锅炉房蒸汽总表",
                    "空压站专用电表",
                  ]}
                />
                {carrier}
                <ChoiceField
                  name="location"
                  label="安装位置"
                  options={[
                    "厂区总配电室",
                    "1号生产车间",
                    "2号生产车间",
                    "锅炉房 / 热力站",
                    "燃气调压站",
                    "综合办公楼",
                    "仓储物流区",
                    "动力站 / 空压站",
                    "污水处理站",
                  ]}
                />
                <ChoiceField
                  name="gjPerTon"
                  type="number"
                  label="蒸汽表每吨热量 GJ/t（选填）"
                  optional
                  options={[
                    { value: "2.75", label: "2.75 GJ/t（0.6 MPa 饱和蒸汽）" },
                    { value: "2.78", label: "2.78 GJ/t（1.0 MPa 饱和蒸汽）" },
                    { value: "2.80", label: "2.80 GJ/t（1.2 MPa 过热蒸汽）" },
                    { value: "2.68", label: "2.68 GJ/t（0.3 MPa 低压饱和蒸汽）" },
                    { value: "2.95", label: "2.95 GJ/t（中压过热蒸汽）" },
                  ]}
                />
                <ChoiceField
                  name="heatSource"
                  label="供热方或计量凭证（蒸汽必填）"
                  optional
                  options={[
                    "园区集中供热站月度结算单",
                    "热电联产蒸汽流量计抄表记录",
                    "供热公司月度发票及焓值证明",
                  ]}
                />
                <label>
                  计量层级
                  <select name="parent">
                    <option value="">一级计费表</option>
                    {meters
                      .filter((m) => !m.body.parent)
                      .map((m) => (
                        <option key={m.id} value={m.ref}>
                          分表 · 隶属 {m.body.title}
                        </option>
                      ))}
                  </select>
                </label>
                <ChoiceField
                  name="multiplier"
                  label="倍率"
                  defaultValue="1"
                  type="number"
                  options={["1", "10", "20", "40", "60", "80", "100", "200", "400", "1000"]}
                />
              </Form>,
            )}
            {show("表计")}
          </>
        )}
        {tab === "rule" && (
          <>
            {panel(
              "多分项分摊",
              <Form org={org} op="rule" label="保存规则">
                {meter}
                <label>
                  依据
                  <select name="method">
                    {["比例", "产量", "面积", "实测"].map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                </label>
                <RulePartsField />
              </Form>,
              "百分比合计需为 100，其余方式按权重折算。新读数保存当时规则，汇总仅计总表。",
            )}
            {show("分摊")}
          </>
        )}
        {tab === "input" && (
          <>
            <div className="op-flow-hint">
              办理顺序：<Link href={link("meter", "energy")}>1. 表计档案</Link> →{" "}
              <Link href={link("rule", "energy")}>2. 分摊规则（可选）</Link> → <strong>3. 能源填报</strong> →{" "}
              <Link href={link("review", "energy")}>4. 采集与修正</Link>
              {!meters.length && (
                <>
                  {" "}· <Link href={link("meter", "energy")}>尚未登记表计，前往登记 →</Link>
                </>
              )}
            </div>
            {panel(
              "智能导入 Excel / Word（自动匹配上传）",
              <SmartImportPanel org={org} year={year} />,
            )}
            {panel(
              "采集管理与补录修正（含超阈值异常数值提醒）",
              <Form org={org} op="reading" label="提交审核">
                <ReadingFormFields
                  meters={meterChoices}
                  meterStats={meterStats}
                  year={year}
                  defaultMonth={defaultInputMonth}
                  monthHints={inputMonthHints}
                />
              </Form>,
              "同一表号及月份再次提交即为补录修正。系统自动执行简易超阈值校验（0 值、较历史月均波动超 50% 或超品种单月阈值时提醒复核，核实无误仍可提交）。",
            )}
            <Panel
              title="批量填报（Excel 模板上传）"
              subtitle="支持下载平台标准模板填写后上传，或直接选用内置【模拟档案】；系统校验表号、月份并按批次留痕。"
              action={
                <a className="more-link" href={"/api/portal?type=template&year=" + year}>
                  下载 Excel 模板
                </a>
              }
            >
              <Form org={org} op="upload" label="导入并提交">
                <ReadingUploadField defaultMonth={defaultInputMonth} />
              </Form>
            </Panel>
            {show("填报")}
            {show("读数")}
          </>
        )}
        {tab === "review" && (
          <>
            <Panel title="月度缺报与总分表核对" subtitle="按任务下发时的应报清单核查，差额为总表用量减去已报分表之和。">
              <Table heads={["企业", "月份", "检查项", "结果"]} rows={checks} />
            </Panel>
            {show("读数")}
            {show("填报")}
          </>
        )}
        {tab === "source" && (
          <>
            <div className="op-flow-hint">
              办理顺序：<strong>1. 排放源与边界</strong> →{" "}
              <Link href={link("process", "carbon")}>2. 工艺与非 CO₂ 排放（如有）</Link> →{" "}
              <Link href={link("factor", "carbon")}>3. 因子库</Link> →{" "}
              <Link href={link("calc", "carbon")}>4. 核算任务</Link>
            </div>
            {panel(
              "智能导入 Excel / Word（排放源 / 工艺 / 减排项目）",
              <SmartImportPanel
                org={org}
                year={year}
                hint="上传包含排放源清单、工艺排放、非 CO₂ 温室气体或减排项目的 Excel / Word 文档，自动解析匹配后一键入库。"
              />,
            )}
            {panel(
              "登记排放源",
              <Form org={org} op="source" label="保存">
                <SourceFields carriers={carriers} />
              </Form>,
              "按能源品种维护有效版本。电力、热力计入范围二，燃料燃烧计入范围一。",
            )}
            {show("排放源")}
          </>
        )}
        {tab === "process" && (
          <>
            {panel(
              "工艺直接排放",
              <Form org={org} op="process" label={park ? "确认登记" : "提交审核"}>
                <ProcessFields year={year} defaultMonth={defaultMonth} monthHints={activityMonthHints} />
              </Form>,
              "仅填报未在能源燃烧中计入的工艺 CO₂。活动量乘对应因子，同月同源重新提交将替换版本。",
            )}
            {show("工艺")}
            {panel(
              "其他直接排放 · 非 CO₂ 温室气体",
              <Form org={org} op="gas" label={park ? "确认登记" : "提交审核"}>
                <GasFields year={year} defaultMonth={defaultMonth} monthHints={activityMonthHints} />
              </Form>,
              "填入同一核算口径的 GWP。质量乘 GWP 再除以 1000，单列吨 CO₂e，不计入能源 CO₂ 图表。",
            )}
            {show("其他气体")}
          </>
        )}
        {tab === "calc" && (
          <>
            <div className="op-flow-hint">
              办理顺序：<Link href={link("source", "carbon")}>1. 排放源与边界</Link> →{" "}
              <Link href={link("process", "carbon")}>2. 工艺与非 CO₂ 排放（如有）</Link> →{" "}
              <Link href={link("factor", "carbon")}>3. 因子库</Link> → <strong>4. 核算任务</strong>
            </div>
            {park &&
              panel(
                "发起核算",
                <Form org={org} op="task" label="下发核算任务">
                  <input type="hidden" name="title" value="核算" />
                  <MonthSelect label="核算月份" year={year} defaultMonth={defaultCalcMonth} hints={calcMonthHints} />
                  <ChoiceField
                    name="note"
                    label="核算要求"
                    optional
                    options={[
                      "请先核对当月全部能源活动数据与排放源边界后提交核算",
                      "按 GIP_2026 口径完成范围一、范围二核算并附工艺/其他气体说明",
                      "请于本月 10 日前完成上月碳排放核算自查并提交审核",
                      "年度汇算清缴复核，请核查因子版本与缺报项",
                    ]}
                  />
                </Form>,
              )}
            {show("核算")}
            <Panel
              title="原始活动与核算依据"
              subtitle="活动量换算至因子分母单位后乘以排放因子。间接燃烧因子另经热值换算。"
              action={energyLinks}
            >
              <Records rows={rows} />
            </Panel>
          </>
        )}
        {tab === "factor" && (
          <>
            {park && (
              <Panel
                title="新增 / 年度更新排放因子"
                subtitle="依据生态环境部、国家统计局及国家发改委年度官方公告维护因子版本。历史年度保留原版本追溯，新年度因子批准发布后自动参与对应生效期的正式核算。"
              >
                <Form org="XYEDZ" op="factor_create" label="保存因子">
                  <FactorCreateFields carriers={carriers} sources={factorSources} year={year} />
                </Form>
              </Panel>
            )}
            <Panel
              title="排放因子库"
              subtitle="已内置 2021–2023 年生态环境部电力排放因子（含河南省省级与全国化石能源口径）、GB/T 2589 折标系数及发改环资〔2025〕910 号热力因子，支持按年度动态更新与发布审核。"
            >
              <Table
                heads={
                  park
                    ? ["编号", "状态", "能源", "类型 / 口径", "采用值", "单位", "来源", "有效期", "发布管理"]
                    : ["编号", "能源", "类型 / 口径", "采用值", "单位", "来源", "有效期"]
                }
                rows={factors.map((f) => {
                  const statusLabel = f.status === "approved" ? "已发布" : f.status === "retired" ? "已停用" : "待审核";
                  const base = [f.id, f.name, f.kind + " / " + f.variant, f.value, f.unit, f.source, f.valid];
                  if (!park) return base;
                  return [
                    f.id,
                    <span className="chip" key="st">
                      {statusLabel}
                    </span>,
                    f.name,
                    f.kind + " / " + f.variant,
                    f.value,
                    f.unit,
                    f.source,
                    f.valid,
                    <div className="op-actions" key="act">
                      {f.status !== "approved" && (
                        <Form org="XYEDZ" op="factor_status" label="批准发布">
                          <input type="hidden" name="factorId" value={f.id} />
                          <input type="hidden" name="action" value="approve" />
                        </Form>
                      )}
                      {f.status !== "retired" && (
                        <Form org="XYEDZ" op="factor_status" label="停用">
                          <input type="hidden" name="factorId" value={f.id} />
                          <input type="hidden" name="action" value="retire" />
                        </Form>
                      )}
                    </div>,
                  ];
                })}
              />
            </Panel>
          </>
        )}
        {tab === "profile" && (
          <>
            {org.startsWith("DIR_")&&<p role="status">尚未关联核算对象，可先维护企业档案。园区核实核算边界前不汇入园区统计。</p>}
            {panel(
              "企业基础信息与碳管理信息",
              <Form org={org} op="profile" label={park ? "确认档案" : "提交审核"}>
                <Field name="credit" label="统一社会信用代码" value={record?.credit || company?.credit_code} />
                <Field name="address" label="企业地址" value={record?.address || company?.address} />
                <Field name="products" label="主要产品" value={record?.products || company?.products} optional />
                <Field name="contact" label="碳管理负责人及联系方式" value={record?.contact} placeholder="姓名 / 电话" />
                <ChoiceField
                  name="policy"
                  label="碳管理制度及目标"
                  defaultValue={record?.policy}
                  options={[
                    "建立企业能碳管理台账制度，年度单位产值碳排放同比下降 3% 以上",
                    "设立碳管理专员，落实月度能源计量统计、季度碳排自查与年度核查",
                    "推进清洁能源替代与重点用能设备节能改造，力争创建市级/省级绿色工厂",
                    "严格执行 ISO 14064 / GB/T 32150 碳核算规范，完善碳足迹与减排档案",
                  ]}
                />
              </Form>,
            )}
            {show("档案")}
            {org && (
              <Panel title="能碳数据档案" action={energyLinks}>
                <Records rows={rows} />
              </Panel>
            )}
          </>
        )}
        {tab === "flow" && (
          <Panel title="表计与用能分项" subtitle="根据提交时的分摊规则展示本年已审核用量。">
            {transfers.length ? (
              <EnergyFlow rows={transfers} />
            ) : (
              <p className="op-empty">先设置分摊规则，提交当月表量，审核后显示能流。</p>
            )}
          </Panel>
        )}
        {tab === "project" && (
          <>
            {progress}
            {panel(
              "企业年度目标",
              <Form org={org} op="target" label="保存目标">
                <input type="hidden" name="year" value={year} />
                <Field name="limitTce" label="年度能耗上限 tce" type="number" value={target?.limitTce} />
                <Field name="limitCo2" label="年度排放上限 tCO₂" type="number" value={target?.limitCo2} />
              </Form>,
            )}
            {panel(
              "减排项目登记",
              <Form org={org} op="project" label="提交项目">
                <label>
                  项目
                  <select name="ref">
                    <option value="">新增项目</option>
                    {list("项目").map((d) => (
                      <option key={d.id} value={d.ref}>
                        {d.body.title}
                      </option>
                    ))}
                  </select>
                </label>
                <ChoiceField
                  name="title"
                  label="项目名称"
                  options={[
                    "屋顶分布式光伏发电项目",
                    "高效永磁电机与变频节能改造",
                    "空压机系统余热回收与节能改造",
                    "厂区绿色照明（LED）智能改造",
                    "工业锅炉煤改气 / 电代煤清洁替代",
                    "蒸汽管网保温与冷凝水回收改造",
                    "工艺废气余热利用改造",
                    "厂内物流叉车油改电替代项目",
                    "能源管理系统（EMS）与分项计量建设",
                    "绿电交易 / 绿证采购零碳用能项目",
                  ]}
                />
                <ChoiceField
                  name="note"
                  label="进度与依据"
                  options={[
                    "已立项/设计阶段，预计减排量按可行性研究报告测算",
                    "施工建设中，已完成主体设备采购与安装",
                    "已投运试运行，按改造前后实测能耗对比核算",
                    "已竣工验收并稳定运行，附第三方节能量审核报告",
                    "已完成绿电/绿证交易，附交易凭证与核销证明",
                  ]}
                />
                <Field name="expected" label="预计减排 tCO₂" type="number" />
                <Field name="actual" label="申报实际 tCO₂" type="number" optional />
              </Form>,
            )}
            {show("项目")}
          </>
        )}
        {tab === "alert" && (
          <>
            {diagnostic}
            {park &&
              panel(
                "下发整改",
                <Form org={org} op="alert" label="下发">
                  <ChoiceField
                    name="title"
                    label="预警事项"
                    options={[
                      "月度综合能耗环比异常增长（超 20%）",
                      "表计读数缺报或总分表差额异常",
                      "排放强度高于年度控制目标进度",
                      "缺失排放源边界或因子口径待核实",
                      "高耗能设备非生产时段空载负荷偏高",
                    ]}
                  />
                  <ChoiceField
                    name="note"
                    label="异常依据与整改要求"
                    options={[
                      "请核查当月产量变化、表计倍率及抄表记录，5 个工作日内反馈说明",
                      "请核对总表与分表计量差额，排查漏计或倍率设置问题",
                      "请制定针对性节能降碳措施并提交整改计划",
                      "请补充完善排放源清单及佐证材料后重新提交审核",
                    ]}
                  />
                </Form>,
              )}
            {show("预警")}
          </>
        )}
        {tab === "account" && (
          <>
            {panel(
              "企业账号授权",
              <Form org={org} op="account" label="创建 / 重置">
                <Field name="login" label="登录名" />
                <Field name="password" label="密码（新建留空使用初始密码，重置至少 12 位）" type="password" optional />
              </Form>,
              "同名账号将重置密码并重新启用，旧会话失效。企业账号只能办理本企业业务。",
            )}
            <Panel title="账号清单">
              <Table
                heads={["账号", "企业", "状态", "操作"]}
                rows={accounts
                  .filter((a) => !org || org === a.org)
                  .map((a) => [
                    a.login,
                    name(a.org),
                    a.active ? "正常" : "已停用",
                    a.active && (
                      <Form org={a.org} op="account" label="停用">
                        <input type="hidden" name="login" value={a.login} />
                        <input type="hidden" name="disable" value="yes" />
                      </Form>
                    ),
                  ])}
              />
            </Panel>
          </>
        )}
        {tab === "history" && <Panel title="历次版本与办理记录">{table(scoped, true)}</Panel>}
        {tab === "brief" && (
          <>
            {trend}
            <div className="op-actions">
              <Link href={"/diagnosis?tab=effect&year=" + year}>月度预测与情景路线 →</Link>
              <Link href={link("report")}>园区综合报告 →</Link>
            </div>
            {show("预警")}
            <Panel title="已审核减排项目">{table(list("项目").filter((d) => d.state === "已审核"))}</Panel>
          </>
        )}
        {tab === "report" && (
          <>
            {!archived && (
              <Panel title={park ? "能耗/碳排报表 · 园区综合报告生成" : "能耗/碳排报表与综合报告生成"} action={energyLinks}>
                <Form op="report" org={org || "XYEDZ"} label="生成并归档">
                  <input type="hidden" name="year" value={year} />
                  <label>
                    类型
                    <select name="title">
                      <option>综合</option>
                      <option>能耗</option>
                      <option>碳排</option>
                    </select>
                  </label>
                </Form>
              </Panel>
            )}
            <div className="op-grid">
              {trend}
              {mix}
            </div>
            <Panel
              title="年度能碳统计与明细"
              action={<Print />}
              subtitle={`覆盖 ${new Set(view.map((r) => r.org)).size} 个核算对象、${new Set(view.map((r) => r.month)).size} 个月。以下为归档或查询时的有效活动数据。`}
            >
              {reportTable}
              {!reportEnergy && <Records rows={view} />}
            </Panel>
            {!reportEnergy && (
              <Panel
                title="核算范围与数据质量"
                subtitle="下列 CO₂e 仅汇总已登记、已审核的其他气体及范围一 CO₂。未报数据不能视为零排放。"
              >
                <p>
                  范围一 CO₂ {fmt(total(scopeRows[0], "co2"), 3)} t · 其他气体{" "}
                  {gases.length ? fmt(nonCO2, 3) + " tCO₂e" : "暂无审核记录"} · 范围二 CO₂{" "}
                  {fmt(total(scopeRows[1], "co2"), 3)} t
                </p>
                {!!gases.length && (
                  <Table
                    heads={["月份", "气体", "质量 kg", "GWP", "tCO₂e", "依据"]}
                    rows={gases.map((g) => [
                      g.body.month,
                      g.body.gas,
                      g.body.mass,
                      g.body.gwp,
                      g.body.equivalent,
                      g.body.basis,
                    ])}
                  />
                )}
                <Table
                  heads={["对象", "覆盖月份", "估算及插值", "缺失排放值", "核算审核进度"]}
                  rows={Array.from(new Set(view.map((r) => r.org))).map((code) => {
                    const items = view.filter((r) => r.org === code);
                    const done = extras.filter(
                      (e) =>
                        e.org === code &&
                        e.kind === "核算" &&
                        e.state === "已审核" &&
                        e.body.title.startsWith(String(year)),
                    ).length;
                    return [
                      items[0].name,
                      new Set(items.map((r) => r.month)).size + " / 12",
                      items.filter((r) => ["estimated", "interpolated"].includes(r.source)).length + " 条",
                      items.filter((r) => r.co2 == null).length + " 条",
                      done + " 个月已复核",
                    ];
                  })}
                />
              </Panel>
            )}
            {!reportEnergy && !reportCarbon && (
              <Panel title="减排项目与预警" subtitle="生成时点的项目和预警状态，申报量与预计量分列。">
                <Table
                  heads={["对象", "事项", "状态", "说明", "预计 tCO₂", "申报 tCO₂"]}
                  rows={extras
                    .filter((e) => ["预警", "项目"].includes(e.kind))
                    .map((e) => [name(e.org), e.body.title, e.state, e.body.note, e.body.expected, e.body.actual])}
                />
              </Panel>
            )}
            {!archived && show("报表")}
          </>
        )}
      </div>
    </AccessMode>
  );
}
