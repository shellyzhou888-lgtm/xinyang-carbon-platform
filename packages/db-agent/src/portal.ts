import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import type { PoolClient } from "pg";
import ExcelJS from "exceljs";
import { readOnly, write, initPool } from "./db.js";
import { loadConfig } from "./config.js";

export type Identity = { user: string; org?: string; revision?: number };
export type Fields = Record<string, string>;
export type Entry = {
  id: string;
  org: string;
  kind: string;
  ref: string;
  state: string;
  actor: string;
  time: string;
  body: Fields;
  is_current: boolean;
  batch_id: string;
};
export class BusinessError extends Error {}
function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new BusinessError(message);
}
function connect() {
  initPool(loadConfig({ requireModelKey: false }).databaseUrl);
}
const derive = promisify(scrypt);
async function digest(password: string, salt: string) {
  return (await derive(password, salt, 64)) as Buffer;
}
export async function companyLogin(user: string, password: string) {
  connect();
  const a = await readOnly(
    async (c) =>
      (
        await c.query(
          "select a.* from portal.account a join portal.members n on n.code=a.org where login=$1 and active and is_active and node_type='enterprise'",
          [user],
        )
      ).rows[0],
  );
  const [salt, key] = a?.verifier.split(".") ?? ["missing", ""];
  const result = await digest(password, salt);
  if (a && timingSafeEqual(result, Buffer.from(key, "hex")))
    return { org: String(a.org), revision: Number(a.revision), mustChange: salt.startsWith("initial-") };
}
async function authorize(c: PoolClient, s: Identity) {
  if (!s.org) {
    check(s.user === process.env.AUTH_USERNAME, "园区账号已失效");
    return;
  }
  check(
    (
      await c.query(
        "select 1 from portal.account a join portal.members n on n.code=a.org where login=$1 and org=$2 and revision=$3 and active and is_active and node_type='enterprise'",
        [s.user, s.org, s.revision],
      )
    ).rowCount,
    "该账号已变更，请退出后重新登录",
  );
}
const columns =
  "id::text,org,kind,ref,state,body,actor,to_char(created_at at time zone 'Asia/Shanghai','YYYY-MM-DD HH24:MI') as time,is_current,batch_id::text";
type Line = {
  org: string;
  name: string;
  month: string;
  energy: string;
  carrier: string;
  quantity: number;
  unit: string;
  tce: number | null;
  scope: number;
  co2: number | null;
  factor: string | null;
  batch: string;
  source: string;
  run: string;
  activity: string;
};
async function lines(c: PoolClient, org: string | null, year: number, ready = true) {
  const energy = (
    await c.query<Line>(
      `select n.code org,n.name,to_char(a.period_month,'YYYY-MM') as "month",t.name energy,t.code carrier,a.quantity::float quantity,a.unit,
    (case a.flow when 'send_out' then -a.tce when 'feed_in' then 0 else a.tce end)::float tce,case when t.category in ('heat','electricity') then 2 else 1 end scope,k.co2_t::float co2,
    '#'||f.factor_id||' '||f.value||' '||f.unit||' · '||fs.title factor,a.batch_id::text batch,a.data_source source,k.run_id::text run,a.activity_id::text activity
    from fact.energy_activity a join core.org_node n using(node_id) join core.energy_type t on t.code=a.energy_type_code
    left join fact.carbon_emission k on k.activity_id=a.activity_id and k.is_current and k.profile_code='GIP_2026'
    left join core.factor f on f.factor_id=k.factor_id left join core.factor_source fs on fs.source_id=f.source_id
    where a.is_current and n.node_id in (select engine.accounting_nodes(node_id) from core.org_node where code='XYEDZ') and ($1::text is null or n.code=$1) and extract(year from a.period_month)=$2
    and a.flow in ('consumption','receive','send_out','feed_in') order by n.code,a.period_month,a.activity_id`,
      [org, year],
    )
  ).rows;
  if (!ready) return energy;
  // Industrial process CO2 is reported separately from the energy-only GIP series.
  const processRows = (
    await c.query<Line>(
      `select e.org,n.name,e.body->>'month' as "month",e.body->>'title' energy,
    'PROCESS' carrier,(e.body->>'quantity')::float quantity,e.body->>'unit' unit,null::float tce,1 scope,
    round((e.body->>'quantity')::numeric*(e.body->>'rate')::numeric,6)::float co2,
    concat(e.body->>'rate',' tCO₂/',e.body->>'unit',' · ',e.body->>'basis') factor,
    e.batch_id::text batch,'工艺' source,e.id::text run,'P'||e.id activity,e.body->>'boundary' boundary
    from portal.entry e join portal.members n on n.code=e.org
    where e.kind='工艺' and e.state='已审核' and not exists (select 1 from portal.entry newer where newer.org=e.org and newer.kind=e.kind and newer.ref=e.ref and newer.state='已审核' and newer.id>e.id) and ($1::text is null or e.org=$1)
      and left(e.body->>'month',4)=$2 order by e.id`,
      [org, String(year)],
    )
  ).rows;
  return energy.concat(processRows);
}
export async function portalData(s: Identity, year: number, archive = "", preview = "") {
  connect();
  return readOnly(async (c) => {
    await authorize(c, s);
    const filter = s.org || preview || null;
    const scope = [filter];
    const ready = Boolean(
      (
        await c.query(
          "select to_regclass('portal.entry') is not null and to_regclass('portal.account') is not null as ready",
        )
      ).rows[0].ready,
    );
    const companies = (
      await c.query<{ code: string; name: string; address: string; credit_code: string; products: string }>(
        `select n.code,n.name,p.address,p.credit_code,p.main_products::text products from ${ready?"portal.members":"core.org_node"} n left join core.enterprise_profile p using(node_id) where n.node_type='enterprise' and n.is_active and ($1::text is null or n.code=$1) order by n.code`,
        scope,
      )
    ).rows;
    check(!filter || companies.length === 1, "企业不存在或已停用");
    const entries = !ready
      ? []
      : (
          await c.query<Entry>(
            `select ${columns.replace(",body,", ",case when kind='报表' and id::text<>$2 then body-'snapshot' else body end body,")} from portal.entry where ($1::text is null or org=$1) order by portal.entry.id desc`,
            [...scope, archive],
          )
        ).rows;
    const accounts =
      filter || !ready
        ? []
        : (
            await c.query<{ login: string; org: string; active: boolean }>(
              "select login,org,active from portal.account order by login",
            )
          ).rows;
    const carriers = (
      await c.query<{ code: string; name: string; unit: string }>(
        "select code,name,default_unit unit from core.energy_type where category in ('electricity','heat','gas','oil','coal') order by name",
      )
    ).rows;
    const factors = (
      await c.query<{
        id: string;
        name: string;
        energyCode: string;
        value: string;
        unit: string;
        source: string;
        valid: string;
        validFrom: string;
        validTo: string;
        kind: string;
        variant: string;
        status: string;
        approvedBy: string;
      }>(
        `select f.factor_id::text id,t.name,f.energy_type_code as "energyCode",f.factor_kind kind,coalesce(f.variant,'default') variant,coalesce(f.value::text,'') value,f.unit,s.title source,concat(f.valid_from,' 至 ',coalesce(f.valid_to::text,'长期')) valid,f.valid_from::text as "validFrom",coalesce(f.valid_to::text,'') as "validTo",f.status,coalesce(f.approved_by,'') as "approvedBy" from core.factor f join core.factor_source s using(source_id) join core.energy_type t on t.code=f.energy_type_code where ($1::boolean or f.status='approved') order by case f.status when 'draft' then 0 when 'approved' then 1 else 2 end, f.valid_from desc, f.factor_id desc`,
        [!filter],
      )
    ).rows;
    const factorSources = filter
      ? []
      : (
          await c.query<{ id: string; code: string; title: string; docNo: string; publishedOn: string }>(
            `select source_id::text id, code, title, coalesce(doc_no,'') as "docNo", coalesce(published_on::text,'') as "publishedOn" from core.factor_source order by published_on desc nulls last, source_id desc`,
          )
        ).rows;
    return { ready, companies, entries, accounts, carriers, factors, factorSources, rows: await lines(c, filter, year, ready) };
  });
}
export type PortalData = Awaited<ReturnType<typeof portalData>>;
const monthPattern = /^20\d\d-(0[1-9]|1[0-2])$/;
const positive = (v: string) => /^\d{1,12}(\.\d{1,6})?$/.test(v);
export async function portalWrite(s: Identity, f: Fields, file?: Buffer) {
  connect();
  return write("green_app", async (c) => {
    await c.query("select pg_advisory_xact_lock(7126035)");
    await authorize(c, s);
    const org = s.org || f.org;
    const park = !s.org;
    const node = (
      await c.query(
        "select node_id,name from portal.members where code=$1 and is_active and (node_type='enterprise' or code='XYEDZ')",
        [org],
      )
    ).rows[0];
    check(node && (org !== "XYEDZ" || ["report", "factor_create", "factor_status"].includes(f.op)), "请选择已建档企业");
    check(node.node_id||["account","password","profile","alert","respond","approve","reject","factor_create","factor_status"].includes(f.op),"该企业尚未绑定核算对象，请先在园区核实核算边界");
    const current = async (kind: string, ref: string): Promise<Entry | undefined> =>
      (
        await c.query(`select ${columns} from portal.entry where org=$1 and kind=$2 and ref=$3 and is_current`, [
          org,
          kind,
          ref,
        ])
      ).rows[0];
    const need = (...keys: string[]) => {
      for (const k of keys) check(f[k]?.trim() && f[k].length <= 500, "请完整填写必填项，每项最多 500 字");
    };
    const save = async (kind: string, ref: string, state: string, body: Fields) => {
      const batch = (
        await c.query(
          "insert into raw.import_batch(source_type,source_name,submitted_by,status,row_count) values('form',$1,$2,'loaded',1) returning batch_id",
          ["双端协同/" + kind, s.user],
        )
      ).rows[0].batch_id;
      const record = (
        await c.query(
          "insert into raw.import_record(batch_id,row_no,payload,parse_status,target_table) values($1,1,$2,'ok','portal.entry') returning record_id",
          [batch, { org, kind, ref, state, body }],
        )
      ).rows[0].record_id;
      await c.query("update portal.entry set is_current=false where org=$1 and kind=$2 and ref=$3 and is_current", [
        org,
        kind,
        ref,
      ]);
      const id = (
        await c.query(
          "insert into portal.entry(org,kind,ref,state,body,actor,batch_id) values($1,$2,$3,$4,$5,$6,$7) returning id",
          [org, kind, ref, state, body, s.user, batch],
        )
      ).rows[0].id;
      await c.query("update raw.import_record set target_id=$1 where record_id=$2", [id, record]);
      return { batch, record };
    };
    const { op, ref, month, carrier, note, title } = f;
    if (op === "factor_create" && park) {
      const kind = f.factorKind || "co2_per_unit";
      check(
        ["co2_per_unit", "co2_per_tj", "std_coal", "ncv", "carbon_content", "oxidation_rate"].includes(kind),
        "因子类型无效",
      );
      check((await c.query("select 1 from core.energy_type where code=$1", [carrier])).rowCount, "请选择有效能源品种");
      check(positive(f.value) && +f.value >= 0, "请填写有效非负采用值");
      need("unit", "validFrom");
      check(/^\d{4}-\d{2}-\d{2}$/.test(f.validFrom), "生效日期格式应为 YYYY-MM-DD");
      check(!f.validTo || /^\d{4}-\d{2}-\d{2}$/.test(f.validTo), "失效日期格式应为 YYYY-MM-DD");
      const variant = (f.variant || "default").trim();
      let sourceId = f.sourceId;
      if (!sourceId || sourceId === "__new__") {
        need("sourceTitle");
        const code =
          (f.sourceCode || "").trim() ||
          `CUSTOM_${f.validFrom.slice(0, 4)}_${Date.now().toString(36).toUpperCase()}`;
        const existing = (await c.query("select source_id::text id from core.factor_source where code=$1", [code])).rows[0];
        if (existing) {
          sourceId = existing.id;
        } else {
          sourceId = (
            await c.query(
              "insert into core.factor_source(code,title,doc_no,published_on,note) values($1,$2,$3,$4,$5) returning source_id::text id",
              [code, f.sourceTitle, f.docNo || null, f.validFrom, f.note || "平台在线维护年度更新出处"],
            )
          ).rows[0].id;
        }
      }
      const publishNow = f.publishNow === "yes";
      const dup = (
        await c.query(
          "select 1 from core.factor where factor_kind=$1 and energy_type_code=$2 and basis='default' and coalesce(variant,'default')=$3 and source_id=$4 and valid_from=$5",
          [kind, carrier, variant, sourceId, f.validFrom],
        )
      ).rowCount;
      check(!dup, "同品种、同口径、同出处和同生效日的因子已存在，请调整生效日期或出处");
      const inserted = (
        await c.query(
          `insert into core.factor(factor_kind,energy_type_code,basis,variant,value,unit,source_id,valid_from,valid_to,status,approved_by,approved_at,note)
           values($1,$2,'default',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) returning factor_id::text id`,
          [
            kind,
            carrier,
            variant,
            f.value,
            f.unit,
            sourceId,
            f.validFrom,
            f.validTo || null,
            publishNow ? "approved" : "draft",
            publishNow ? s.user : null,
            publishNow ? new Date().toISOString() : null,
            f.note || null,
          ],
        )
      ).rows[0].id;
      await save("因子", inserted, publishNow ? "已发布" : "待审核", {
        title: `${carrier} · ${kind} (${variant})`,
        rate: f.value,
        unit: f.unit,
        basis: `${f.validFrom} 至 ${f.validTo || "长期"}`,
        note: f.note || "",
      });
      return;
    }
    if (op === "factor_status" && park) {
      check(/^\d+$/.test(f.factorId || ""), "因子编号无效");
      const action = f.action;
      check(["approve", "retire", "draft"].includes(action), "无效的因子状态操作");
      const nextStatus = action === "approve" ? "approved" : action === "retire" ? "retired" : "draft";
      const updated = (
        await c.query(
          `update core.factor set status=$1, approved_by=case when $1='approved' then $2 else approved_by end, approved_at=case when $1='approved' then now() else approved_at end where factor_id=$3 returning factor_id::text id, energy_type_code carrier, factor_kind kind, value::text value, unit`,
          [nextStatus, s.user, f.factorId],
        )
      ).rows[0];
      check(updated, "未找到对应因子记录");
      await save("因子", updated.id, action === "approve" ? "已发布" : action === "retire" ? "已停用" : "待审核", {
        title: `#${updated.id} ${updated.carrier} · ${updated.kind}`,
        rate: updated.value,
        unit: updated.unit,
      });
      return;
    }
    if (op === "target") {
      check(
        /^20\d\d$/.test(f.year) && positive(f.limitTce) && positive(f.limitCo2) && +f.limitTce > 0 && +f.limitCo2 > 0,
        "年度目标应为正数",
      );
      await save("目标", f.year, "已登记", {
        title: f.year + " 年企业目标",
        limitTce: f.limitTce,
        limitCo2: f.limitCo2,
      });
      return;
    }
    if (op === "gas") {
      need("month", "title", "boundary", "gas", "quantity", "gwp", "basis");
      check(
        monthPattern.test(month) &&
          positive(f.quantity) &&
          positive(f.gwp) &&
          +f.gwp > 0 &&
          f.gas.toUpperCase() !== "CO2",
        "请输入非 CO₂ 气体质量及正数 GWP",
      );
      const key = month + "/" + title + "/" + f.gas;
      await save("其他气体", key, park ? "已审核" : "待审核", {
        month,
        title,
        boundary: f.boundary,
        gas: f.gas,
        mass: f.quantity,
        gwp: f.gwp,
        basis: f.basis,
        equivalent: String(+((+f.quantity * +f.gwp) / 1000).toFixed(6)),
      });
      const task = await current("核算", month);
      if (task && task.state !== "待办理") await save("核算", month, "待重算", { title: task.body.title });
      return;
    }
    if (op === "process") {
      need("title", "boundary", "month", "unit", "basis", "rate", "quantity");
      check(
        monthPattern.test(month) && positive(f.quantity) && positive(f.rate) && +f.rate > 0,
        "请填写有效月份、活动量及正数因子",
      );
      const key = month + "/" + title;
      await save("工艺", key, park ? "已审核" : "待审核", {
        title,
        month,
        boundary: f.boundary,
        quantity: f.quantity,
        unit: f.unit,
        basis: f.basis,
        rate: f.rate,
      });
      const task = await current("核算", month);
      if (task && task.state !== "待办理") await save("核算", month, "待重算", { title: task.body.title });
      return;
    }
    if(op==="password"&&!park){
      const old=(await c.query("select verifier from portal.account where login=$1 for update",[s.user])).rows[0];
      const [salt,key]=old.verifier.split(".");
      check(timingSafeEqual(await digest(f.currentPassword||"",salt),Buffer.from(key,"hex")),"当前密码不正确");
      check(f.password?.length>=12&&f.password.length<=128&&f.password!==f.currentPassword&&f.password===f.confirmPassword,"新密码需为 12 至 128 位，两次输入一致且与旧密码不同");
      const nextSalt=randomBytes(16).toString("hex");
      await c.query("update portal.account set verifier=$1,revision=revision+1 where login=$2",[nextSalt+"."+(await digest(f.password,nextSalt)).toString("hex"),s.user]);
      await save("账号",s.user,"已修改密码",{title:s.user});return;
    }
    if (op === "account" && park) {
      need("login");
      check(
        /^[a-zA-Z0-9_.@-]{3,64}$/.test(f.login) && f.login !== process.env.AUTH_USERNAME,
        "账号格式错误或与园区账号重复",
      );
      const old = (await c.query("select org,revision,active from portal.account where login=$1 for update", [f.login])).rows[0];
      if (f.initialOnly === "yes") check(old?.active && old.revision === 1, "账号状态已变更，跳过初始化");
      check(!(old && f.createOnly==="yes"),"账号已存在，已保留原凭据");
      check(!old || old.org === org, "该账号已绑定其他企业");
      if (f.disable === "yes" && old)
        await c.query("update portal.account set active=false,revision=revision+1 where login=$1", [f.login]);
      else {
        const initial = !f.password && (f.initialOnly === "yes" || !old);
        const password = initial ? process.env.ENTERPRISE_INITIAL_PASSWORD : f.password;
        check(password && password.length >= (initial ? 8 : 12) && password.length <= 128,
          "新建账号可使用已配置的初始密码，重置密码需为 12 至 128 位");
        const salt = (initial ? "initial-" : "") + randomBytes(16).toString("hex");
        await c.query(
          "insert into portal.account(login,org,verifier) values($1,$2,$3) on conflict(login) do update set verifier=excluded.verifier,active=true,revision=portal.account.revision+1",
          [f.login, org, salt + "." + (await digest(password, salt)).toString("hex")],
        );
      }
      await save("账号", f.login, f.disable === "yes" ? "停用" : old ? "重置" : "启用", { title: f.login });
      return;
    }
    if (op === "report") {
      const y = Number(f.year);
      check(
        Number.isInteger(y) && y >= 2000 && y <= 2099 && ["综合", "能耗", "碳排"].includes(title),
        "请选择年度与报告类型",
      );
      const rows = await lines(c, org === "XYEDZ" ? null : org, y);
      check(rows.length, "该年度没有可归档的能碳记录");
      check(!rows.every((r) => r.carrier === "PROCESS") || title !== "能耗", "没有能源活动可生成能耗报告");
      const extra = (
        await c.query(
          "select org,kind,state,body from portal.entry where is_current and ($1='XYEDZ' or org=$1) and kind in ('项目','预警','核算','其他气体')",
          [org],
        )
      ).rows;
      await save("报表", crypto.randomUUID(), "已归档", {
        title: y + " 年" + node.name + title + "报告",
        year: f.year,
        snapshot: JSON.stringify({ rows, extra }),
      });
      return;
    }
    if (op === "profile") {
      need("contact", "address", "credit", "policy");
      await save("档案", "profile", park ? "已审核" : "待审核", {
        title: node.name,
        contact: f.contact,
        address: f.address,
        credit: f.credit,
        policy: f.policy,
        products: f.products,
      });
      return;
    }
    if (op === "meter") {
      need("ref", "title", "location", "carrier");
      check(!(await current("表计", ref)), "表号已登记");
      check((await c.query("select 1 from core.energy_type where code=$1", [carrier])).rowCount, "未知能源");
      check(positive(f.multiplier) && +f.multiplier > 0, "倍率必须大于零");
      if (f.parent) {
        const parent = await current("表计", f.parent);
        check(parent && !parent.body.parent && parent.body.carrier === carrier, "请选择相同能源品种的一级总表");
      }
      if (f.gjPerTon)
        check(
          carrier.startsWith("HEAT_") && positive(f.gjPerTon) && +f.gjPerTon > 0 && f.heatSource?.trim(),
          "蒸汽折热需选择热力品种并提供每吨热量和来源",
        );
      await save("表计", ref, "在用", {
        title,
        carrier,
        location: f.location,
        multiplier: f.multiplier,
        gjPerTon: f.gjPerTon || "",
        heatSource: f.heatSource || "",
        parent: f.parent || "",
      });
      return;
    }
    if (op === "rule") {
      const meter = await current("表计", ref);
      check(meter, "未找到表计");
      const method = f.method || "比例";
      check(["比例", "产量", "面积", "实测"].includes(method), "请选择分摊方式");
      const parts = f.parts
        ? f.parts
            .trim()
            .split(/\r?\n/)
            .map((line) => {
              const [name, weight, ...extra] = line.split(/[,，]/).map((v) => v.trim());
              check(
                !extra.length && name && name.length <= 60 && positive(weight) && +weight > 0,
                "每行填写分项名称、逗号及正数权重",
              );
              return { name, weight: +weight };
            })
        : [
            { name: title, weight: +f.share },
            { name: f.other, weight: 100 - Number(f.share) },
          ];
      check(
        parts.length >= 2 &&
          parts.length <= 50 &&
          new Set(parts.map((p) => p.name)).size === parts.length &&
          parts.every((p) => p.name && p.weight > 0),
        "请填写 2 至 50 个不同分项",
      );
      const sum = parts.reduce((n, p) => n + p.weight, 0);
      check(method !== "比例" || Math.abs(sum - 100) < 1e-7, "比例合计必须为 100%");
      await save("分摊", ref, "生效", {
        title: method + "分摊",
        parts: JSON.stringify(parts),
        method,
        allocation: parts.map((p) => p.name + " " + p.weight).join(" · "),
      });
      return;
    }
    if (op === "source") {
      need("title", "boundary", "carrier");
      await save("排放源", carrier, "已登记", { title, boundary: f.boundary, carrier });
      return;
    }
    if (op === "task" && park) {
      check(monthPattern.test(month) && ["填报", "核算"].includes(title), "任务周期或类型有误");
      check(!(await current(title, month)), "该月任务已下发");
      const meters =
        title === "填报"
          ? (
              await c.query("select ref from portal.entry where org=$1 and kind='表计' and is_current order by ref", [
                org,
              ])
            ).rows.map((r) => r.ref)
          : [];
      await save(title, month, "待办理", { title: month + " " + title, note, expectedMeters: JSON.stringify(meters) });
      return;
    }
    if (op === "alert" && park) {
      need("title", "note");
      await save("预警", crypto.randomUUID(), "待整改", { title, note });
      return;
    }
    if (op === "project") {
      need("title", "note");
      check(positive(f.expected) && (!f.actual || positive(f.actual)), "减排量格式有误");
      await save("项目", ref || crypto.randomUUID(), park ? "已审核" : "待审核", {
        title,
        note,
        expected: f.expected,
        actual: f.actual,
      });
      return;
    }
    async function reading(f: Fields) {
      const { ref, month, note } = f;
      check(monthPattern.test(month), "月份无效");
      const meter = await current("表计", ref),
        task = await current("填报", month);
      check(meter && task, "请先登记表计并等待园区下发当月任务");
      check(positive(f.quantity), "用量应为非负数，最多六位小数");
      const key = month + "/" + ref,
        old = await current("读数", key);
      if (old) check(note?.trim() && note.length <= 500, "请填写修正原因");
      const q = Number((+f.quantity * +meter.body.multiplier * Number(meter.body.gjPerTon || 1)).toFixed(6));
      check(Number.isFinite(q) && q < 1e12, "用量超限");
      const rule = (await current("分摊", ref))?.body;
      const parts: { name: string; weight: number }[] = !rule
        ? []
        : rule.parts
          ? JSON.parse(rule.parts)
          : [
              { name: rule.title, weight: +rule.share },
              { name: rule.other, weight: 100 - Number(rule.share) },
            ];
      const weight = parts.reduce((n, p) => n + p.weight, 0);
      let cumulative = 0,
        allocated = 0;
      const allocations = parts.map((p, i) => {
        cumulative += p.weight;
        const next = i === parts.length - 1 ? q : Number(((q * cumulative) / weight).toFixed(6));
        const value = Number((next - allocated).toFixed(6));
        allocated = next;
        return { name: p.name, value };
      });
      const allocation = allocations.map((p) => p.name + " " + p.value).join(" · ");
      await save("读数", key, "待审核", {
        title: meter.body.title,
        parent: meter.body.parent || "",
        gjPerTon: meter.body.gjPerTon || "",
        heatSource: meter.body.heatSource || "",
        month,
        carrier: meter.body.carrier,
        quantity: String(q),
        split: rule ? JSON.stringify({ allocations }) : "",
        reading: f.quantity,
        multiplier: meter.body.multiplier,
        allocation,
        note,
      });
      await save("填报", month, "待审核", task.body);
      return;
    }
    if (op === "reading" && !park) return reading(f);
    if (op === "upload" && !park && file) {
      const book = new ExcelJS.Workbook();
      try {
        await book.xlsx.load(Uint8Array.from(file).buffer);
      } catch {
        throw new BusinessError("无法读取工作簿，请使用平台模板");
      }
      const page = book.worksheets[0];
      check(
        page && page.rowCount >= 2 && page.rowCount <= 201 && page.getCell("A1").text === "表号",
        "请使用平台模板，每次最多 200 条",
      );
      const keys = new Set<string>();
      for (let i = 2; i <= page.rowCount; i++) {
        const [ref, month, quantity, note] = [1, 2, 3, 4].map((n) => page.getRow(i).getCell(n).text.trim());
        if (!ref && !month && !quantity) continue;
        check(!keys.has(ref + month), "同表同月只能提交一行");
        keys.add(ref + month);
        try {
          await reading({ ref, month, quantity, note });
        } catch (e) {
          if (e instanceof BusinessError) throw new BusinessError("第 " + i + " 行：" + e.message);
          throw e;
        }
      }
      check(keys.size, "请填写表计数据");
      return;
    }
    const doc = (
      await c.query<Entry>(`select ${columns} from portal.entry where id=$1 and org=$2 and is_current for update`, [
        f.id || "0",
        org,
      ])
    ).rows[0];
    check(doc, "记录已更新，请刷新页面");
    const { kind, state, body } = doc;
    if (op === "respond" && !park && kind === "预警" && ["待整改", "已退回"].includes(state)) {
      need("note");
      await save(kind, doc.ref, "待复核", { ...body, reply: note });
      return;
    }
    async function calculation() {
      const reporting = await current("填报", doc.ref);
      check(!reporting || reporting.state === "已审核", "请先完成当月全部应报表计的填报与审核");
      const waiting = await c.query(
        "select 1 from portal.entry where org=$1 and is_current and kind in ('读数','工艺','其他气体') and body->>'month'=$2 and state<>'已审核'",
        [org, doc.ref],
      );
      check(!waiting.rowCount, "本月有待审核或已退回的活动数据，请先处理");
      const list = (await lines(c, org, +doc.ref.slice(0, 4))).filter((r) => r.month === doc.ref);
      check(
        list.length && list.every((r) => r.co2 != null && r.factor),
        "缺少核算结果或适用因子，请先核查该月活动数据",
      );
      const detail: Line[] = [];
      for (const row of list) {
        if (row.carrier === "PROCESS") {
          detail.push({ ...row, title: row.energy } as Line);
          continue;
        }
        const source = await current("排放源", row.carrier);
        check(source, "请先登记" + row.energy + "的排放源和边界");
        detail.push({ ...row, ...source.body });
      }
      const sum = (scope: number) =>
        String(+detail.reduce((a, b) => a + (b.scope === scope ? Number(b.co2) : 0), 0).toFixed(6));
      const gas = (
        await c.query(
          "select id,body from portal.entry where org=$1 and kind='其他气体' and is_current and state='已审核' and body->>'month'=$2 order by id",
          [org, doc.ref],
        )
      ).rows;
      const extra = gas.reduce((sum, row) => sum + Number(row.body.equivalent), 0);
      return {
        title: body.title,
        s1: sum(1),
        s2: sum(2),
        equivalent: String(+(Number(sum(1)) + extra).toFixed(6)),
        gasBasis: gas
          .map(
            (r) => r.body.gas + " · " + r.body.mass + " kg × " + r.body.gwp + " / 1000 · " + r.body.basis + " #" + r.id,
          )
          .join("；"),
        detail: JSON.stringify(detail),
      };
    }
    if (op === "calculate" && !park && kind === "核算" && ["待办理", "已退回", "待重算"].includes(state)) {
      await save(kind, doc.ref, "待审核", await calculation());
      return;
    }
    check(park && ["approve", "reject"].includes(op) && ["待审核", "待复核"].includes(state), "无权办理或状态已变化");
    if (op === "reject") {
      need("note");
      await save(kind, doc.ref, "已退回", { ...body, review: note });
      return;
    }
    if (kind === "填报") throw new BusinessError("请逐条审核表计读数");
    if (kind === "核算") {
      const fresh = await calculation();
      const stable = (data: string) => JSON.stringify(JSON.parse(data), (k, v) => (k === "run" ? undefined : v));
      check(
        stable(fresh.detail) === stable(body.detail) && (body.gasBasis || "") === fresh.gasBasis,
        "核算依据已变动，请退回重算",
      );
    }
    const { batch, record } = await save(kind, doc.ref, kind === "预警" ? "已关闭" : "已审核", {
      ...body,
      review: note,
    });
    if (kind === "读数") {
      const { carrier, month } = body;
      const date = month + "-01";
      if (!body.parent) {
        const q = (
          await c.query(
            `select sum((body->>'quantity')::numeric) q from portal.entry where id in (
             select max(id) from portal.entry where org=$1 and kind='读数' and state='已审核'
             and body->>'carrier'=$2 and body->>'month'=$3 and coalesce(body->>'parent','')='' group by ref
           )`,
            [org, carrier, month],
          )
        ).rows[0].q;
        const previous = (
          await c.query(
            `select a.*,b.source_name from fact.energy_activity a left join raw.import_batch b using(batch_id) where node_id=$1 and period_month=$2 and energy_type_code=$3 and is_current and flow in ('receive','consumption')`,
            [node.node_id, date, carrier],
          )
        ).rows;
        check(
          previous.every((a) => a.source_name === "双端协同/读数" && a.flow === "consumption" && a.use_type === "fuel"),
          "已有其他来源的同月同品种数据，请先通过原导入渠道核对，避免覆盖或重复统计",
        );
        await c.query(
          `select engine.upsert_energy($1,$2,$3,'consumption','fuel',$4,default_unit,'manual',$5,$6,'审核通过的表计月用量汇总') from core.energy_type where code=$3`,
          [node.node_id, date, carrier, q, batch, record],
        );
        await c.query("select engine.calc_energy($1,$1)", [date]);
        await c.query("select engine.calc_carbon('GIP_2026',$1,$1)", [date]);
      }
      const task = await current("填报", month);
      const pending = (
        await c.query(
          "select 1 from portal.entry where org=$1 and kind='读数' and body->>'month'=$2 and state<>'已审核' and is_current",
          [org, month],
        )
      ).rowCount;
      if (task && !pending) {
        const refs: string[] = JSON.parse(task.body.expectedMeters || "[]");
        const received = (
          await c.query(
            "select ref from portal.entry where org=$1 and kind='读数' and is_current and body->>'month'=$2 and state='已审核'",
            [org, month],
          )
        ).rows.map((r) => r.ref);
        const missing = refs.filter((ref) => !received.includes(month + "/" + ref));
        await save("填报", month, missing.length ? "待办理" : "已审核", { ...task.body, missing: missing.join("、") });
      }
      const calc = await current("核算", month);
      if (calc && calc.state !== "待办理") await save("核算", month, "待重算", { title: calc.body.title });
    }
  });
}

export async function sheet(rows: Line[], type: string) {
  const book = new ExcelJS.Workbook(),
    page = book.addWorksheet(type + "报表");
  page.addRow([
    "对象",
    "月份",
    "能源",
    "活动量",
    "单位",
    "来源",
    "批次",
    ...(type === "能耗" ? ["折标量 tce"] : ["范围", "排放量 tCO₂", "因子与出处", "运行编号"]),
  ]);
  for (const r of rows.filter((r) => type !== "能耗" || r.carrier !== "PROCESS"))
    page.addRow([
      r.name,
      r.month,
      r.energy,
      r.quantity,
      r.unit,
      r.source,
      r.batch,
      ...(type === "能耗" ? [r.tce] : [r.scope, r.co2, r.factor, r.run]),
    ]);
  page.columns.forEach((col, i) => (col.width = i === 0 ? 36 : i === 9 ? 78 : 18));
  page.getRow(1).font = { bold: true };
  page.views = [{ state: "frozen", ySplit: 1 }];
  return book.xlsx.writeBuffer();
}

export async function readingTemplate() {
  const book = new ExcelJS.Workbook(),
    page = book.addWorksheet("企业月度表量");
  page.addRow(["表号", "月份 YYYY-MM", "本期用量（未乘倍率）", "修正原因（首次选填）"]);
  page.columns.forEach((c) => {
    c.width = 30;
    c.numFmt = "@";
  });
  return book.xlsx.writeBuffer();
}

export async function readingDemoWorkbook(refs: string[], month: string) {
  const book = new ExcelJS.Workbook(),
    page = book.addWorksheet("企业月度表量");
  page.addRow(["表号", "月份 YYYY-MM", "本期用量（未乘倍率）", "修正原因（首次选填）"]);
  const list = refs.length ? refs : ["SIM-ELEC-01"];
  list.forEach((ref, idx) => {
    page.addRow([ref, month, String(1200 + idx * 350), "【模拟档案】自动填充月度测试读数"]);
  });
  page.columns.forEach((c) => {
    c.width = 30;
    c.numFmt = "@";
  });
  return Buffer.from(await book.xlsx.writeBuffer());
}

/** Compact dashboard query. No personal or account fields go to the map. */
export async function parkBrief() {
  connect();
  return readOnly(
    async (c) =>
      (
        await c.query<{ kind: string; name: string; title: string; note: string; expected: string }>(`
    select kind,n.name,body->>'title' title,body->>'note' note,body->>'expected' expected
    from portal.entry e join portal.members n on n.code=e.org where e.is_current
      and ((kind='项目' and state='已审核') or (kind='预警' and state<>'已关闭'))
    order by e.id desc limit 50`)
      ).rows,
  );
}
