import EnergyFlow from "@/components/EnergyFlow";
import Link from "next/link";
import { BusinessError, portalData, type PortalData, type Entry } from "@xinyang/db-agent";
import { identity } from "@/lib/access";
import { PageHeading, Panel } from "@/components/WorkspaceParts";
import { Stat } from "@/components/MotionParts";
import { formatNumber as fmt, ENERGY_YEARS } from "@/lib/workspace";
import { Form, Print, Monthly } from "./Controls";
import "./portal.css";

const tabs: Record<string, string> = {
  flow: "能流网络",
  home: "企业总览",
  analysis: "用能分析",
  input: "能源填报",
  meter: "表计档案",
  rule: "分摊规则",
  review: "采集与修正",
  emission: "排放分析",
  process: "工艺排放",
  source: "排放源与边界",
  calc: "核算任务",
  factor: "因子库",
  project: "减排项目",
  alert: "预警处置",
  profile: "企业档案",
  task: "填报任务",
  account: "企业账号",
  report: "报表中心",
  history: "操作记录",
  brief: "园区动态",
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
}: {
  name: string;
  label: string;
  type?: string;
  value?: string;
  optional?: boolean;
}) {
  return (
    <label>
      {label}
      <input
        type={type}
        name={name}
        required={!optional}
        defaultValue={value}
        step={type === "number" ? "any" : undefined}
        min={type === "number" ? 0 : undefined}
        maxLength={500}
        autoComplete={type === "password" ? "new-password" : "off"}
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
    park = !s.org;
  const year = ENERGY_YEARS.some((y) => y === Number(p.year)) ? Number(p.year) : new Date().getFullYear();
  let data: PortalData;
  try {
    data = await portalData(s, year, p.archive);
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
      ? ["meter", "review", "rule", "task", "report"]
      : ["analysis", "input", "meter", "rule", "review", "flow", "report"],
    carbon: ["emission", "calc", "source", "process", "factor", "project", "report"],
    diagnosis: ["alert"],
    enterprises: ["profile", "report", "history"],
    admin: park ? ["task", "review", "account", "report", "history"] : ["profile", "report", "history"],
  };
  const section = Object.hasOwn(sections, p.section) ? p.section : park ? "admin" : "home";
  const options = sections[section],
    tab = options.includes(p.tab) ? p.tab : options[0];
  const { companies, entries, accounts, carriers, factors } = data;
  const org = s.org || companies.find((o) => o.code === p.org)?.code || "";
  const company = companies.find((o) => o.code === org);
  const name = (code: string) => companies.find((o) => o.code === code)?.name ?? code;
  const link = (t: string, sec = section, code = org) =>
    "/portal?" + new URLSearchParams({ section: sec, tab: t, year: String(year), org: code });
  const scoped = entries.filter((d) => !org || d.org === org);
  const docs = scoped.filter((d) => d.is_current);
  const list = (kind: string) => docs.filter((d) => d.kind === kind);
  const rows = data.rows.filter((r) => !org || r.org === org);
  const meters = list("表计");
  const target = list("目标").find((d) => d.ref === String(year))?.body;
  const transfers = list("读数")
    .filter((d) => d.state === "已审核" && d.body.month.startsWith(String(year)) && d.body.split)
    .flatMap((d) => {
      const { title, other, share } = JSON.parse(d.body.split),
        c = carriers.find((c) => c.code === d.body.carrier);
      return [title, other].map((v, i) => ({
        source: "表计 · " + d.body.title,
        target: "分项 · " + v,
        energy: c?.name ?? d.body.carrier,
        quantity: (Number(d.body.quantity) * (i ? 100 - Number(share) : Number(share))) / 100,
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
        {meters.map((m) => (
          <option key={m.ref} value={m.ref}>
            {m.ref} · {m.body.title} / {carriers.find((c) => c.code === m.body.carrier)?.unit}
          </option>
        ))}
      </select>
    </label>
  );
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
                  <Field name="note" label="原因" />
                </Form>
              </>
            )}
            {!park && !history && d.kind === "核算" && ["待办理", "已退回", "待重算"].includes(d.state) && (
              <Form op="calculate" org={org} id={d.id} label="核算并提交" />
            )}
            {!park && !history && d.kind === "预警" && ["待整改", "已退回"].includes(d.state) && (
              <Form op="respond" org={org} id={d.id} label="提交整改">
                <Field name="note" label="处理结果" />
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
    <Panel title="异常检测与节能建议" subtitle="连续两个月用能增长超过 20% 时提醒复核，作为运营提示。">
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
  const extras = snapshot?.extra ?? docs;
  return (
    <div className="ops">
      <PageHeading
        eyebrow={(park ? "PARK" : "ENTERPRISE") + " · " + year}
        title={archived?.body.title || (!park && tab === "home" ? company?.name || "企业总览" : tabs[tab])}
        description={
          (company?.name || "园区全部企业") + " · " + (archived ? "归档于 " + archived.time : "能碳管理 / " + tabs[tab])
        }
      >
        <form className="op-fields" method="get">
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
      {(park || options.length > 1) && (
        <nav className="op-nav">
          {park && (
            <Link
              href={(section === "home" ? "/" : section === "admin" ? "/admin/data" : "/" + section) + "?year=" + year}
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
              条。合计仅含已计算值，工艺排放另列，不回写园区能源口径；不含其他温室气体。
            </small>
          )}
        </>
      )}
      {tab === "home" && (
        <>
          <div className="op-grid">
            {trend}
            <Panel title="我的待办" subtitle="全部周期 · 选择任务前往办理">
              {tasks.map((d) => (
                <p key={d.id}>
                  <Link
                    href={
                      d.kind === "核算"
                        ? link("calc", "carbon")
                        : d.kind === "预警"
                          ? link("alert", "diagnosis")
                          : d.kind === "工艺"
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
            {mix}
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
              <Field name="month" label="业务月份" type="month" />
              <Field name="note" label="办理要求" optional />
            </Form>,
          )}
          {show("填报")}
          {show("核算")}
        </>
      )}
      {tab === "meter" && (
        <>
          {panel(
            "登记计量表具",
            <Form org={org} op="meter" label="登记">
              <Field name="ref" label="表号" />
              <Field name="title" label="名称" />
              {carrier}
              <Field name="location" label="安装位置" />
              <Field name="multiplier" label="倍率" value="1" type="number" />
            </Form>,
          )}
          {show("表计")}
        </>
      )}
      {tab === "rule" && (
        <>
          {panel(
            "按比例分摊",
            <Form org={org} op="rule" label="保存规则">
              {meter}
              <Field name="title" label="第一分项" />
              <Field name="share" type="number" label="占比 %" />
              <Field name="other" label="剩余用量归属" />
            </Form>,
            "新读数按生效规则拆分展示，园区汇总只计一次总量。",
          )}
          {show("分摊")}
        </>
      )}
      {tab === "input" && (
        <>
          {panel(
            "填报与修正",
            <Form org={org} op="reading" label="提交审核">
              {meter}
              <Field name="month" label="任务月份" type="month" />
              <Field name="quantity" type="number" label="本月表量（未乘倍率）" />
              <Field name="note" label="修正原因（首次选填）" optional />
            </Form>,
            "同一表号及月份再次提交即为修正。仅登记互不重叠的计费表。",
          )}
          <Panel
            title="批量填报"
            action={
              <a className="more-link" href={"/api/portal?type=template&year=" + year}>
                下载 Excel 模板
              </a>
            }
          >
            <Form org={org} op="upload" label="导入并提交">
              <label>
                表计月报
                <input type="file" name="workbook" required accept=".xlsx" />
              </label>
            </Form>
          </Panel>
          {show("填报")}
          {show("读数")}
        </>
      )}
      {tab === "review" && (
        <>
          {show("读数")}
          {show("填报")}
        </>
      )}
      {tab === "source" && (
        <>
          {panel(
            "登记排放源",
            <Form org={org} op="source" label="保存">
              {carrier}
              <Field name="title" label="排放源清单" />
              <Field name="boundary" label="核算边界与覆盖设施" />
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
              <Field name="month" label="月份" type="month" />
              <Field name="title" label="工艺排放源编号及名称" />
              <Field name="boundary" label="核算边界" />
              <Field name="quantity" label="活动量" type="number" />
              <Field name="unit" label="活动量单位" />
              <Field name="rate" label="因子 tCO₂/单位" type="number" />
              <Field name="basis" label="因子出处及版本" />
            </Form>,
            "仅填报未在能源燃烧中计入的工艺 CO₂。活动量乘对应因子，同月同源重新提交将替换版本。",
          )}
          {show("工艺")}
        </>
      )}
      {tab === "calc" && (
        <>
          {park &&
            panel(
              "发起核算",
              <Form org={org} op="task" label="下发核算任务">
                <input type="hidden" name="title" value="核算" />
                <Field name="month" label="核算月份" type="month" />
                <Field name="note" label="要求" optional />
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
        <Panel title="已批准因子" subtitle="沿用园区核算引擎的因子选择、单位换算与版本规则。">
          <Table
            heads={["编号", "能源", "采用值", "单位", "来源", "有效期"]}
            rows={factors.map((f) => [f.id, f.name, f.value, f.unit, f.source, f.valid])}
          />
        </Panel>
      )}
      {tab === "profile" && (
        <>
          {panel(
            "基础与碳管理信息",
            <Form org={org} op="profile" label={park ? "确认档案" : "提交审核"}>
              <Field name="credit" label="统一社会信用代码" value={record?.credit || company?.credit_code} />
              <Field name="address" label="企业地址" value={record?.address || company?.address} />
              <Field name="products" label="主要产品" value={record?.products || company?.products} optional />
              <Field name="contact" label="碳管理负责人及联系方式" value={record?.contact} />
              <Field name="policy" label="碳管理制度及目标" value={record?.policy} />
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
              <Field name="title" label="项目名称" />
              <Field name="note" label="进度与依据" />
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
                <Field name="title" label="预警事项" />
                <Field name="note" label="异常依据与整改要求" />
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
              <Field name="password" label="新密码（至少 12 位）" type="password" />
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
            <Panel title="生成年度报告" action={energyLinks}>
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
  );
}
