"use client";
import { createContext, useContext, useActionState, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { submit } from "./actions";
import { useChart } from "@/components/EnergyCharts";
import { C } from "@/lib/chart-theme";

const Locked = createContext(false);
const CUSTOM = "__custom__";

export type ChoiceOption = string | { value: string; label: string };

function normalize(options: ChoiceOption[]) {
  return options.map((o) => (typeof o === "string" ? { value: o, label: o } : o));
}

export function AccessMode({ locked, children }: { locked: boolean; children: React.ReactNode }) {
  return <Locked.Provider value={locked}>{children}</Locked.Provider>;
}

export function PasswordNotice() {
  const [dismissed, setDismissed] = useState(false);
  if (dismissed) return null;
  return (
    <div className="op-notice" role="status">
      <span>
        安全提示：当前账号仍在使用初始密码，您可以直接进入使用，建议尽快前往右上角「设置」修改登录密码。
      </span>
      <div className="op-notice-actions">
        <Link href="/portal?tab=settings">前往设置修改密码 →</Link>
        <button type="button" className="op-notice-dismiss" onClick={() => setDismissed(true)}>
          暂不提示
        </button>
      </div>
    </div>
  );
}

export function ChoiceField({
  name,
  label,
  options,
  defaultValue = "",
  optional = false,
  type = "text",
  placeholder,
  allowCustom = true,
  compact = false,
}: {
  name: string;
  label: string;
  options: ChoiceOption[];
  defaultValue?: string;
  optional?: boolean;
  type?: "text" | "number";
  placeholder?: string;
  allowCustom?: boolean;
  compact?: boolean;
}) {
  const items = normalize(options);
  const initialInList = Boolean(defaultValue && items.some((i) => i.value === defaultValue));
  const [selected, setSelected] = useState<string>(() => {
    if (defaultValue) return initialInList ? defaultValue : allowCustom ? CUSTOM : defaultValue;
    return "";
  });
  const [custom, setCustom] = useState<string>(() => (defaultValue && !initialInList ? defaultValue : ""));

  const isCustom = allowCustom && selected === CUSTOM;
  return (
    <label className={compact ? "op-compact-field" : undefined}>
      {label}
      <div className="op-choice-wrap">
        <select
          name={isCustom ? undefined : name}
          value={selected}
          required={!optional && !isCustom}
          onChange={(e) => setSelected(e.target.value)}
        >
          <option value="">{optional ? "（不填，可选）" : "请选择…"}</option>
          {items.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
          {allowCustom && <option value={CUSTOM}>其他（自定义填写）</option>}
        </select>
        {isCustom && (
          <input
            type={type}
            name={name}
            value={custom}
            required={!optional}
            step={type === "number" ? "any" : undefined}
            min={type === "number" ? 0 : undefined}
            maxLength={500}
            placeholder={placeholder || "请输入自定义内容"}
            onChange={(e) => setCustom(e.target.value)}
            autoComplete="off"
          />
        )}
      </div>
    </label>
  );
}

export function MonthSelect({
  name = "month",
  label,
  year,
  defaultMonth,
  hints,
}: {
  name?: string;
  label: string;
  year: number;
  defaultMonth?: string;
  hints?: Record<string, string>;
}) {
  const months = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, "0")}`);
  const initial = defaultMonth && months.includes(defaultMonth) ? defaultMonth : months[0];
  const [selected, setSelected] = useState<string>(initial);
  const [custom, setCustom] = useState<string>(defaultMonth || initial);
  const isCustom = selected === CUSTOM;

  return (
    <label>
      {label}
      <div className="op-choice-wrap">
        <select
          name={isCustom ? undefined : name}
          value={selected}
          required={!isCustom}
          onChange={(e) => setSelected(e.target.value)}
        >
          {months.map((m) => (
            <option key={m} value={m}>
              {m}
              {hints?.[m] ? ` · ${hints[m]}` : ""}
            </option>
          ))}
          <option value={CUSTOM}>其他年份月份…</option>
        </select>
        {isCustom && (
          <input
            type="month"
            name={name}
            value={custom}
            required
            onChange={(e) => setCustom(e.target.value)}
          />
        )}
      </div>
    </label>
  );
}

const SOURCE_PRESETS: Record<string, { titles: string[]; boundaries: string[] }> = {
  ELEC: {
    titles: [
      "外购电力间接排放（生产与公辅用电）",
      "外购绿电与电网电力混合用电",
      "配电室高压外购电力（全厂用电）",
    ],
    boundaries: [
      "范围二 · 法人边界内厂区总配电室及全部用电设备",
      "范围二 · 运营控制权边界内生产车间与办公用电",
      "范围二 · 厂区主生产线及辅助公用工程用电设施",
    ],
  },
  HEAT: {
    titles: [
      "外购蒸汽/热力间接排放（工艺用汽与采暖）",
      "园区集中供热外购热力间接排放",
      "热电联产外购蒸汽间接排放",
    ],
    boundaries: [
      "范围二 · 厂区热力站、蒸汽管网及全部用热车间",
      "范围二 · 生产工艺用汽设施及办公采暖系统",
    ],
  },
  GAS: {
    titles: [
      "天然气固定燃烧排放（锅炉/窑炉/烘干炉）",
      "燃气直燃机及食堂用气燃烧排放",
      "液化石油气/燃气工艺加热燃烧排放",
    ],
    boundaries: [
      "范围一 · 锅炉房、烘干线及厂区燃气调压站覆盖设施",
      "范围一 · 法人边界内全部燃气固定燃烧设施",
    ],
  },
  OIL: {
    titles: [
      "柴油移动源燃烧排放（厂内叉车/物流车辆）",
      "柴油备用发电机及固定设备燃烧排放",
      "汽油厂内公务及生产用车燃烧排放",
    ],
    boundaries: [
      "范围一 · 厂区内部运输车辆及备用柴油发电机组",
      "范围一 · 法人边界内移动源与燃油固定燃烧设施",
    ],
  },
  COAL: {
    titles: [
      "燃煤锅炉固定燃烧排放",
      "煤炭及焦炭工业炉窑燃烧排放",
    ],
    boundaries: [
      "范围一 · 锅炉房及燃煤工业炉窑设施",
      "范围一 · 法人边界内全部燃煤固定燃烧设施",
    ],
  },
};

function carrierGroup(code: string) {
  if (code.startsWith("ELEC")) return "ELEC";
  if (code.startsWith("HEAT")) return "HEAT";
  if (code.includes("GAS") || code.startsWith("NG") || code.startsWith("LPG")) return "GAS";
  if (code.includes("OIL") || code.includes("DIESEL") || code.includes("GASOLINE") || code.includes("FUEL")) return "OIL";
  return "COAL";
}

export function SourceFields({ carriers }: { carriers: { code: string; name: string; unit: string }[] }) {
  const firstCode = carriers[0]?.code ?? "";
  const [carrier, setCarrier] = useState(firstCode);
  const group = SOURCE_PRESETS[carrierGroup(carrier)] ?? SOURCE_PRESETS.ELEC;
  const [title, setTitle] = useState(group.titles[0]);
  const [customTitle, setCustomTitle] = useState("");
  const [boundary, setBoundary] = useState(group.boundaries[0]);
  const [customBoundary, setCustomBoundary] = useState("");

  const handleCarrierChange = (nextCode: string) => {
    setCarrier(nextCode);
    const nextGroup = SOURCE_PRESETS[carrierGroup(nextCode)] ?? SOURCE_PRESETS.ELEC;
    if (title !== CUSTOM) setTitle(nextGroup.titles[0]);
    if (boundary !== CUSTOM) setBoundary(nextGroup.boundaries[0]);
  };

  return (
    <>
      <label>
        能源品种
        <select name="carrier" value={carrier} onChange={(e) => handleCarrierChange(e.target.value)}>
          {carriers.map((c) => (
            <option key={c.code} value={c.code}>
              {c.name} · {c.unit}
            </option>
          ))}
        </select>
      </label>
      <label>
        排放源清单
        <div className="op-choice-wrap">
          <select name={title === CUSTOM ? undefined : "title"} value={title} required={title !== CUSTOM} onChange={(e) => setTitle(e.target.value)}>
            {group.titles.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
            <option value={CUSTOM}>其他（自定义填写）</option>
          </select>
          {title === CUSTOM && (
            <input
              name="title"
              value={customTitle}
              required
              maxLength={500}
              placeholder="请输入排放源名称"
              onChange={(e) => setCustomTitle(e.target.value)}
            />
          )}
        </div>
      </label>
      <label>
        核算边界与覆盖设施
        <div className="op-choice-wrap">
          <select
            name={boundary === CUSTOM ? undefined : "boundary"}
            value={boundary}
            required={boundary !== CUSTOM}
            onChange={(e) => setBoundary(e.target.value)}
          >
            {group.boundaries.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
            <option value={CUSTOM}>其他（自定义填写）</option>
          </select>
          {boundary === CUSTOM && (
            <input
              name="boundary"
              value={customBoundary}
              required
              maxLength={500}
              placeholder="请输入核算边界与覆盖设施"
              onChange={(e) => setCustomBoundary(e.target.value)}
            />
          )}
        </div>
      </label>
    </>
  );
}

const PROCESS_PRESETS = [
  {
    title: "P-01 碳酸盐分解工艺（石灰石/白云石煅烧）",
    boundary: "范围一 · 生产车间煅烧及原料分解工艺装置",
    unit: "t",
    rate: "0.44",
    basis: "生态环境部《中国工业其他行业企业温室气体排放核算方法与报告指南》",
  },
  {
    title: "P-02 工业焊接与切割保护气消耗（CO₂）",
    boundary: "范围一 · 焊接及机加工车间工艺边界",
    unit: "t",
    rate: "1",
    basis: "GB/T 32150-2015 工业企业温室气体排放核算和报告通则",
  },
  {
    title: "P-03 涂装/固化有机废气热力氧化（RTO）",
    boundary: "范围一 · 环保治理设施（RTO/催化燃烧装置）",
    unit: "t",
    rate: "2.93",
    basis: "IPCC 2006 国家温室气体清单指南（2019 修订版）",
  },
  {
    title: "P-04 脱硫剂（碳酸钙）烟气脱硫过程排放",
    boundary: "范围一 · 锅炉烟气脱硫环保设施边界",
    unit: "t",
    rate: "0.44",
    basis: "生态环境部《企业温室气体排放核算与报告指南》",
  },
  {
    title: "P-05 金属冶炼/铸造电极及还原剂消耗",
    boundary: "范围一 · 冶炼及铸造车间工艺装置边界",
    unit: "t",
    rate: "3.667",
    basis: "IPCC 2006 国家温室气体清单指南（2019 修订版）",
  },
  {
    title: "P-06 化学合成及原料转化工业过程排放",
    boundary: "范围一 · 化工合成主装置工艺边界",
    unit: "t",
    rate: "0.5",
    basis: "企业实测/物料衡算法（附检测报告）",
  },
];

const PROCESS_BOUNDARIES = [
  ...new Set(PROCESS_PRESETS.map((p) => p.boundary)),
  "范围一 · 法人边界内全部工业生产过程",
];
const PROCESS_UNITS = ["t", "kg", "m³", "万m³", "t产品", "瓶"];
const PROCESS_BASES = [
  ...new Set(PROCESS_PRESETS.map((p) => p.basis)),
  "企业实测/物料衡算法（附检测报告）",
];

export function ProcessFields({
  year,
  defaultMonth,
  monthHints,
}: {
  year: number;
  defaultMonth: string;
  monthHints?: Record<string, string>;
}) {
  const [title, setTitle] = useState(PROCESS_PRESETS[0].title);
  const [customTitle, setCustomTitle] = useState("");
  const [boundary, setBoundary] = useState(PROCESS_PRESETS[0].boundary);
  const [customBoundary, setCustomBoundary] = useState("");
  const [unit, setUnit] = useState(PROCESS_PRESETS[0].unit);
  const [customUnit, setCustomUnit] = useState("");
  const [rate, setRate] = useState(PROCESS_PRESETS[0].rate);
  const [basis, setBasis] = useState(PROCESS_PRESETS[0].basis);
  const [customBasis, setCustomBasis] = useState("");

  const handlePresetChange = (val: string) => {
    setTitle(val);
    const preset = PROCESS_PRESETS.find((p) => p.title === val);
    if (preset) {
      setBoundary(preset.boundary);
      setUnit(preset.unit);
      setRate(preset.rate);
      setBasis(preset.basis);
    }
  };

  return (
    <>
      <MonthSelect name="month" label="月份" year={year} defaultMonth={defaultMonth} hints={monthHints} />
      <label>
        工艺排放源编号及名称
        <div className="op-choice-wrap">
          <select name={title === CUSTOM ? undefined : "title"} value={title} required={title !== CUSTOM} onChange={(e) => handlePresetChange(e.target.value)}>
            {PROCESS_PRESETS.map((p) => (
              <option key={p.title} value={p.title}>
                {p.title}
              </option>
            ))}
            <option value={CUSTOM}>其他（自定义填写）</option>
          </select>
          {title === CUSTOM && (
            <input name="title" value={customTitle} required maxLength={500} placeholder="如：P-07 其他工艺排放源" onChange={(e) => setCustomTitle(e.target.value)} />
          )}
        </div>
      </label>
      <label>
        核算边界
        <div className="op-choice-wrap">
          <select name={boundary === CUSTOM ? undefined : "boundary"} value={boundary} required={boundary !== CUSTOM} onChange={(e) => setBoundary(e.target.value)}>
            {PROCESS_BOUNDARIES.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
            <option value={CUSTOM}>其他（自定义填写）</option>
          </select>
          {boundary === CUSTOM && (
            <input name="boundary" value={customBoundary} required maxLength={500} placeholder="请输入核算边界" onChange={(e) => setCustomBoundary(e.target.value)} />
          )}
        </div>
      </label>
      <label>
        活动量
        <input type="number" name="quantity" required step="any" min={0} placeholder="请输入数值" autoComplete="off" />
      </label>
      <label>
        活动量单位
        <div className="op-choice-wrap">
          <select name={unit === CUSTOM ? undefined : "unit"} value={unit} required={unit !== CUSTOM} onChange={(e) => setUnit(e.target.value)}>
            {PROCESS_UNITS.map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
            <option value={CUSTOM}>其他（自定义）</option>
          </select>
          {unit === CUSTOM && (
            <input name="unit" value={customUnit} required maxLength={60} placeholder="请输入单位" onChange={(e) => setCustomUnit(e.target.value)} />
          )}
        </div>
      </label>
      <label>
        因子 tCO₂/单位
        <input type="number" name="rate" value={rate} required step="any" min={0} onChange={(e) => setRate(e.target.value)} autoComplete="off" />
      </label>
      <label>
        因子出处及版本
        <div className="op-choice-wrap">
          <select name={basis === CUSTOM ? undefined : "basis"} value={basis} required={basis !== CUSTOM} onChange={(e) => setBasis(e.target.value)}>
            {PROCESS_BASES.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
            <option value={CUSTOM}>其他（自定义填写）</option>
          </select>
          {basis === CUSTOM && (
            <input name="basis" value={customBasis} required maxLength={500} placeholder="请输入因子出处及版本" onChange={(e) => setCustomBasis(e.target.value)} />
          )}
        </div>
      </label>
    </>
  );
}

const GAS_OPTIONS = [
  { gas: "HFC-134a", label: "HFC-134a（R134a 制冷剂）", gwp: "1530" },
  { gas: "R410A", label: "R410A（空调混合制冷剂）", gwp: "2255.5" },
  { gas: "HFC-32", label: "HFC-32（R32 制冷剂）", gwp: "771" },
  { gas: "HFC-125", label: "HFC-125（R125 制冷剂）", gwp: "3740" },
  { gas: "R404A", label: "R404A（冷库混合制冷剂）", gwp: "4728" },
  { gas: "SF6", label: "SF₆（六氟化硫·高压开关）", gwp: "25200" },
  { gas: "CH4", label: "CH₄（甲烷·非化石源）", gwp: "27.9" },
  { gas: "CH4-fossil", label: "CH₄（甲烷·化石源）", gwp: "29.8" },
  { gas: "N2O", label: "N₂O（氧化亚氮）", gwp: "273" },
  { gas: "NF3", label: "NF₃（三氟化氮）", gwp: "17400" },
  { gas: "CF4", label: "CF₄（四氟化碳）", gwp: "7380" },
];

const GAS_SOURCE_PRESETS = [
  { title: "G-01 制冷与空调系统制冷剂补充/逸散", boundary: "范围一 · 厂区制冷空调及冷库系统", gas: "HFC-134a" },
  { title: "G-02 高压开关/GIS 设备 SF₆ 泄漏补充", boundary: "范围一 · 厂区变配电室高压开关设备", gas: "SF6" },
  { title: "G-03 污水处理厌氧池 CH₄ 逸散", boundary: "范围一 · 厂区污水处理站及环保设施", gas: "CH4" },
  { title: "G-04 燃气管网及调压站 CH₄ 逸散", boundary: "范围一 · 厂区燃气调压站与输送管网", gas: "CH4-fossil" },
  { title: "G-05 消防系统灭火剂逸散", boundary: "范围一 · 厂区消防设施与配电房气体灭火系统", gas: "HFC-125" },
];

const GAS_BOUNDARIES = [
  ...new Set(GAS_SOURCE_PRESETS.map((p) => p.boundary)),
  "范围一 · 全厂区非 CO₂ 逸散排放源",
];

const GWP_BASES = [
  "IPCC AR6 (2021) GWP100",
  "IPCC AR5 (2014) GWP100",
  "IPCC AR4 (2007) GWP100",
  "生态环境部温室气体清单指南 GWP100",
];

export function GasFields({
  year,
  defaultMonth,
  monthHints,
}: {
  year: number;
  defaultMonth: string;
  monthHints?: Record<string, string>;
}) {
  const [title, setTitle] = useState(GAS_SOURCE_PRESETS[0].title);
  const [customTitle, setCustomTitle] = useState("");
  const [boundary, setBoundary] = useState(GAS_SOURCE_PRESETS[0].boundary);
  const [customBoundary, setCustomBoundary] = useState("");
  const [gas, setGas] = useState(GAS_OPTIONS[0].gas);
  const [customGas, setCustomGas] = useState("");
  const [gwp, setGwp] = useState(GAS_OPTIONS[0].gwp);
  const [basis, setBasis] = useState(GWP_BASES[0]);
  const [customBasis, setCustomBasis] = useState("");

  const handleSourceChange = (val: string) => {
    setTitle(val);
    const preset = GAS_SOURCE_PRESETS.find((p) => p.title === val);
    if (preset) {
      setBoundary(preset.boundary);
      setGas(preset.gas);
      const found = GAS_OPTIONS.find((g) => g.gas === preset.gas);
      if (found) setGwp(found.gwp);
    }
  };

  const handleGasChange = (val: string) => {
    setGas(val);
    const found = GAS_OPTIONS.find((g) => g.gas === val);
    if (found) setGwp(found.gwp);
  };

  return (
    <>
      <MonthSelect name="month" label="月份" year={year} defaultMonth={defaultMonth} hints={monthHints} />
      <label>
        排放源编号及名称
        <div className="op-choice-wrap">
          <select name={title === CUSTOM ? undefined : "title"} value={title} required={title !== CUSTOM} onChange={(e) => handleSourceChange(e.target.value)}>
            {GAS_SOURCE_PRESETS.map((p) => (
              <option key={p.title} value={p.title}>
                {p.title}
              </option>
            ))}
            <option value={CUSTOM}>其他（自定义填写）</option>
          </select>
          {title === CUSTOM && (
            <input name="title" value={customTitle} required maxLength={500} placeholder="请输入排放源名称" onChange={(e) => setCustomTitle(e.target.value)} />
          )}
        </div>
      </label>
      <label>
        核算边界
        <div className="op-choice-wrap">
          <select name={boundary === CUSTOM ? undefined : "boundary"} value={boundary} required={boundary !== CUSTOM} onChange={(e) => setBoundary(e.target.value)}>
            {GAS_BOUNDARIES.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
            <option value={CUSTOM}>其他（自定义填写）</option>
          </select>
          {boundary === CUSTOM && (
            <input name="boundary" value={customBoundary} required maxLength={500} placeholder="请输入核算边界" onChange={(e) => setCustomBoundary(e.target.value)} />
          )}
        </div>
      </label>
      <label>
        气体名称
        <div className="op-choice-wrap">
          <select name={gas === CUSTOM ? undefined : "gas"} value={gas} required={gas !== CUSTOM} onChange={(e) => handleGasChange(e.target.value)}>
            {GAS_OPTIONS.map((g) => (
              <option key={g.gas} value={g.gas}>
                {g.label}
              </option>
            ))}
            <option value={CUSTOM}>其他非 CO₂ 气体（自定义）</option>
          </select>
          {gas === CUSTOM && (
            <input name="gas" value={customGas} required maxLength={100} placeholder="如：HFC-23" onChange={(e) => setCustomGas(e.target.value)} />
          )}
        </div>
      </label>
      <label>
        实际排放质量 kg
        <input type="number" name="quantity" required step="any" min={0} placeholder="请输入质量 kg" autoComplete="off" />
      </label>
      <label>
        全球变暖潜势 GWP
        <input type="number" name="gwp" value={gwp} required step="any" min={0} onChange={(e) => setGwp(e.target.value)} autoComplete="off" />
      </label>
      <label>
        系数版本、时间尺度和凭证
        <div className="op-choice-wrap">
          <select name={basis === CUSTOM ? undefined : "basis"} value={basis} required={basis !== CUSTOM} onChange={(e) => setBasis(e.target.value)}>
            {GWP_BASES.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
            <option value={CUSTOM}>其他（自定义填写）</option>
          </select>
          {basis === CUSTOM && (
            <input name="basis" value={customBasis} required maxLength={500} placeholder="请输入依据版本及凭证" onChange={(e) => setCustomBasis(e.target.value)} />
          )}
        </div>
      </label>
    </>
  );
}

const RULE_TEMPLATES = [
  { label: "生产 / 仓储 / 办公（70 / 20 / 10）", value: "生产车间,70\n仓储物流,20\n综合办公,10" },
  { label: "主生产线 / 辅助车间 / 办公（60 / 25 / 15）", value: "主生产线,60\n辅助车间,25\n办公公辅,15" },
  { label: "一车间 / 二车间（50 / 50）", value: "一车间,50\n二车间,50" },
  { label: "生产车间 / 研发办公 / 动力公辅（65 / 20 / 15）", value: "生产车间,65\n研发办公,20\n动力公辅,15" },
  { label: "高耗能设备 / 照明空调 / 其他（75 / 15 / 10）", value: "高耗能设备,75\n照明空调,15\n其他负荷,10" },
];

export function RulePartsField() {
  const [text, setText] = useState(RULE_TEMPLATES[0].value);
  return (
    <>
      <label>
        分摊模板（快捷套用）
        <select
          defaultValue={RULE_TEMPLATES[0].value}
          onChange={(e) => {
            if (e.target.value) setText(e.target.value);
          }}
        >
          {RULE_TEMPLATES.map((t) => (
            <option key={t.label} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>
      </label>
      <label>
        分项名称和权重（可按需微调）
        <textarea
          name="parts"
          required
          rows={4}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={"装配,50\n仓储,30\n办公,20"}
        />
      </label>
    </>
  );
}

export function Form({
  op,
  org,
  id,
  label,
  children,
}: {
  op: string;
  org: string;
  id?: string;
  label: string;
  children?: React.ReactNode;
}) {
  const locked = useContext(Locked);
  const [msg, action, pending] = useActionState(submit, "");
  return (
    <form
      action={locked ? undefined : action}
      onSubmit={locked ? (e) => e.preventDefault() : undefined}
      className="op-fields"
    >
      <input type="hidden" name="op" value={op} />
      <input type="hidden" name="org" value={org} />
      {id && <input type="hidden" name="id" value={id} />}
      {children}
      <button disabled={pending || locked}>{pending ? "保存中…" : label}</button>
      {msg && !pending && (
        <span role="status" className={msg === "已保存" ? "ok" : "fail"}>
          {msg}
        </span>
      )}
    </form>
  );
}

export function Print() {
  return (
    <button type="button" onClick={() => window.print()}>
      打印 / 保存 PDF
    </button>
  );
}

type ParsedItem = {
  id: string;
  op: string;
  kindLabel: string;
  sourceLocation: string;
  summary: string;
  fields: Record<string, string>;
  ready: boolean;
  warning?: string;
  anomaly?: string;
};

type ParseResponse = {
  fileName: string;
  fileType: string;
  items: ParsedItem[];
  warnings: string[];
  summary: string;
  error?: string;
};

type CommitResult = { id?: string; op: string; ok: boolean; message: string };

export function SmartImportPanel({ org, year, hint }: { org: string; year: number; hint?: string }) {
  const locked = useContext(Locked);
  const router = useRouter();
  const [source, setSource] = useState<"demo-xlsx" | "demo-docx" | "local">("demo-xlsx");
  const [file, setFile] = useState<File | null>(null);
  const [parsing, setParsing] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<ParseResponse | null>(null);
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [results, setResults] = useState<Record<string, CommitResult>>({});
  const [commitMsg, setCommitMsg] = useState("");

  async function handleParse(e: React.FormEvent) {
    e.preventDefault();
    if (locked || (source === "local" && !file)) return;
    setParsing(true);
    setError("");
    setCommitMsg("");
    setResults({});
    try {
      const form = new FormData();
      if (source === "local" && file) {
        form.append("file", file);
      } else {
        form.append("demoFormat", source === "demo-docx" ? "docx" : "xlsx");
      }
      form.append("org", org);
      form.append("year", String(year));
      const res = await fetch("/api/portal/smart-import", { method: "POST", body: form });
      const data = (await res.json()) as ParseResponse;
      if (!res.ok) {
        setError(data.error || "解析失败，请检查文件格式");
        setPreview(null);
      } else {
        setPreview(data);
        const initial: Record<string, boolean> = {};
        for (const item of data.items) initial[item.id] = item.ready;
        setChecked(initial);
      }
    } catch {
      setError("网络请求失败，请稍后重试");
    } finally {
      setParsing(false);
    }
  }

  async function handleCommit() {
    if (!preview || locked) return;
    const selected = preview.items.filter((i) => checked[i.id] && i.ready);
    if (!selected.length) {
      setError("请先勾选至少一条字段完整的记录");
      return;
    }
    setCommitting(true);
    setError("");
    setCommitMsg("");
    try {
      const res = await fetch("/api/portal/smart-import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          org,
          items: selected.map((i) => ({ id: i.id, op: i.op, fields: i.fields })),
        }),
      });
      const data = (await res.json()) as {
        succeeded?: number;
        failed?: number;
        results?: CommitResult[];
        error?: string;
      };
      if (!res.ok) {
        setError(data.error || "导入失败");
      } else {
        const map: Record<string, CommitResult> = {};
        for (const r of data.results || []) if (r.id) map[r.id] = r;
        setResults(map);
        setCommitMsg(`导入完成：成功 ${data.succeeded ?? 0} 条，失败 ${data.failed ?? 0} 条。`);
        if ((data.succeeded ?? 0) > 0) router.refresh();
      }
    } catch {
      setError("提交失败，请稍后重试");
    } finally {
      setCommitting(false);
    }
  }

  const selectedCount = preview ? preview.items.filter((i) => checked[i.id] && i.ready).length : 0;

  return (
    <div className="op-smart-import">
      <div className="op-actions">
        <a href={`/api/portal/smart-import?format=xlsx&mode=blank&year=${year}`}>下载 Excel 模板 (.xlsx)</a>
        <a href={`/api/portal/smart-import?format=docx&mode=blank&year=${year}`}>下载 Word 模板 (.docx)</a>
        <a href={`/api/portal/smart-import?format=xlsx&mode=demo&year=${year}`}>下载全流程模拟档案 (.xlsx)</a>
        <a href={`/api/portal/smart-import?format=docx&mode=demo&year=${year}`}>下载全流程模拟档案 (.docx)</a>
      </div>
      <form className="op-fields" onSubmit={handleParse}>
        <label>
          选取文件或内置模拟文档
          <div className="op-choice-wrap">
            <select
              value={source}
              disabled={locked}
              onChange={(e) => {
                setSource(e.target.value as "demo-xlsx" | "demo-docx" | "local");
                setPreview(null);
                setError("");
                setCommitMsg("");
                setResults({});
              }}
            >
              <option value="demo-xlsx">【模拟档案】全流程能碳申报表（Excel .xlsx · 16条）</option>
              <option value="demo-docx">【模拟档案】全流程能碳申报表（Word .docx · 16条）</option>
              <option value="local">本地选取文件（.xlsx / .docx / .csv）</option>
            </select>
            {source === "local" && (
              <input
                type="file"
                accept=".xlsx,.docx,.csv"
                disabled={locked}
                onChange={(e) => {
                  setFile(e.target.files?.[0] ?? null);
                  setPreview(null);
                  setError("");
                  setCommitMsg("");
                  setResults({});
                }}
              />
            )}
          </div>
        </label>
        <button type="submit" disabled={(source === "local" && !file) || parsing || locked}>
          {parsing ? "解析匹配中…" : "自动解析并匹配"}
        </button>
      </form>
      <small>
        {hint ||
          "自动识别文档中的表计档案、月度能源读数、排放源与边界、工艺排放、非 CO₂ 温室气体、减排项目及企业档案，按依赖顺序（先表计/排放源，后读数/工艺）一键上传。"}
      </small>
      {error && (
        <p className="fail" role="alert">
          {error}
        </p>
      )}
      {preview && (
        <div className="op-smart-preview">
          <div className="op-smart-bar">
            <strong>
              {preview.fileName} · {preview.summary}
            </strong>
            {preview.items.some((i) => i.ready) && (
              <button type="button" disabled={committing || selectedCount === 0 || locked} onClick={handleCommit}>
                {committing ? "正在写入…" : `确认导入已选（${selectedCount} 条）`}
              </button>
            )}
          </div>
          {commitMsg && (
            <p className="ok" role="status">
              {commitMsg}
            </p>
          )}
          {preview.warnings.map((w, idx) => (
            <p key={idx} className="fail">
              {w}
            </p>
          ))}
          {preview.items.length > 0 && (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>选</th>
                    <th>识别类型</th>
                    <th>来源位置</th>
                    <th>匹配内容</th>
                    <th>校验 / 导入状态</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.items.map((item) => {
                    const res = results[item.id];
                    return (
                      <tr key={item.id}>
                        <td>
                          <input
                            type="checkbox"
                            disabled={!item.ready || committing}
                            checked={Boolean(checked[item.id])}
                            onChange={(e) => setChecked((prev) => ({ ...prev, [item.id]: e.target.checked }))}
                          />
                        </td>
                        <td>
                          <span className="chip">{item.kindLabel}</span>
                        </td>
                        <td>{item.sourceLocation}</td>
                        <td>{item.summary}</td>
                        <td>
                          {res ? (
                            <span className={res.ok ? "ok" : "fail"}>{res.message}</span>
                          ) : item.ready ? (
                            <>
                              <span className="ok">可导入</span>
                              {item.anomaly && <small className="op-warn-inline">⚠ {item.anomaly}</small>}
                            </>
                          ) : (
                            <span className="fail">{item.warning}</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function ReadingFormFields({
  meters,
  meterStats,
  year,
  defaultMonth,
  monthHints,
}: {
  meters: { ref: string; label: string; carrier: string }[];
  meterStats: Record<string, { avg: number; last?: number; carrier: string }>;
  year: number;
  defaultMonth: string;
  monthHints?: Record<string, string>;
}) {
  const [selectedRef, setSelectedRef] = useState(meters[0]?.ref ?? "");
  const [quantity, setQuantity] = useState("");
  const currentMeter = meters.find((m) => m.ref === selectedRef);
  const stat = selectedRef ? meterStats[selectedRef] : undefined;

  let anomaly = "";
  const q = Number(quantity);
  if (quantity !== "" && Number.isFinite(q)) {
    const carrier = currentMeter?.carrier || stat?.carrier || "";
    if (q === 0) {
      anomaly = "异常数值提醒：本期表量为 0，请确认是否停产或表计停用。";
    } else if (stat?.avg && stat.avg > 0) {
      const ratio = q / stat.avg;
      if (ratio > 1.5)
        anomaly = `异常数值提醒：本期用量较该表历史月均（${Number(stat.avg.toFixed(2))}）偏高 ${Math.round((ratio - 1) * 100)}%，请核对读数与倍率（核实无误仍可提交）。`;
      else if (ratio < 0.5)
        anomaly = `异常数值提醒：本期用量较该表历史月均（${Number(stat.avg.toFixed(2))}）偏低 ${Math.round((1 - ratio) * 100)}%，请核对是否漏抄（核实无误仍可提交）。`;
    }
    if (!anomaly) {
      const limit = carrier.startsWith("ELEC")
        ? { max: 5_000_000, unit: "kWh" }
        : carrier.startsWith("HEAT")
          ? { max: 50_000, unit: "GJ" }
          : carrier.includes("GAS") || carrier.startsWith("NG")
            ? { max: 500_000, unit: "m³" }
            : { max: 10_000, unit: "t" };
      if (q > limit.max) {
        anomaly = `异常数值提醒：输入数值超过常规单月阈值（${limit.max.toLocaleString()} ${limit.unit}），请核查单位是否误填。`;
      }
    }
  }

  return (
    <>
      <label>
        表计
        <select name="ref" required value={selectedRef} onChange={(e) => setSelectedRef(e.target.value)}>
          {!meters.length && <option value="">请先在「表计档案」登记表计</option>}
          {meters.map((m) => (
            <option key={m.ref} value={m.ref}>
              {m.label}
            </option>
          ))}
        </select>
      </label>
      <MonthSelect label="任务月份" year={year} defaultMonth={defaultMonth} hints={monthHints} />
      <label>
        本月表量（未乘倍率）
        <input
          type="number"
          name="quantity"
          required
          step="any"
          min={0}
          value={quantity}
          onChange={(e) => setQuantity(e.target.value)}
          placeholder="请输入表计读数"
          autoComplete="off"
        />
      </label>
      <ChoiceField
        name="note"
        label="修正原因（首次选填）"
        optional
        options={["表计抄表复核修正", "供电 / 供气结算单调整", "表计倍率核对更正", "换表期初读数补录"]}
      />
      {anomaly && (
        <div className="op-warn" role="alert">
          ⚠ {anomaly}
        </div>
      )}
    </>
  );
}

export function FactorCreateFields({
  carriers,
  sources,
  year,
}: {
  carriers: { code: string; name: string; unit: string }[];
  sources: { id: string; code: string; title: string; docNo: string }[];
  year: number;
}) {
  const [sourceId, setSourceId] = useState(sources[0]?.id ?? "__new__");
  const [period, setPeriod] = useState(String(year));
  const [validFrom, setValidFrom] = useState(`${year}-01-01`);
  const [validTo, setValidTo] = useState(`${year}-12-31`);

  const handlePeriodChange = (val: string) => {
    setPeriod(val);
    if (val === "long") {
      setValidFrom(`${year}-01-01`);
      setValidTo("");
    } else if (/^20\d\d$/.test(val)) {
      setValidFrom(`${val}-01-01`);
      setValidTo(`${val}-12-31`);
    }
  };

  return (
    <>
      <label>
        能源品种
        <select name="carrier" required>
          {carriers.map((c) => (
            <option key={c.code} value={c.code}>
              {c.name} · {c.unit}
            </option>
          ))}
        </select>
      </label>
      <label>
        因子类型
        <select name="factorKind" defaultValue="co2_per_unit">
          <option value="co2_per_unit">单位活动 CO₂ 排放因子 (co2_per_unit)</option>
          <option value="co2_per_tj">单位热值 CO₂ 排放因子 (co2_per_tj)</option>
          <option value="std_coal">折标准煤系数 (std_coal)</option>
          <option value="ncv">低位发热量 (ncv)</option>
        </select>
      </label>
      <ChoiceField
        name="variant"
        label="适用口径"
        defaultValue="henan"
        options={[
          { value: "henan", label: "河南省电网平均 (henan)" },
          { value: "national_average", label: "全国电力平均 (national_average)" },
          { value: "central_china", label: "华中区域电网 (central_china)" },
          { value: "national_fossil", label: "全国化石能源电力 (national_fossil)" },
          { value: "mee_guideline", label: "生态环境部核算指南 (mee_guideline)" },
          { value: "default", label: "标准缺省口径 (default)" },
        ]}
      />
      <label>
        采用值
        <input type="number" name="value" required step="any" min={0} placeholder="如：0.5897" autoComplete="off" />
      </label>
      <ChoiceField
        name="unit"
        label="因子单位"
        defaultValue="kgCO2/kWh"
        options={["kgCO2/kWh", "tCO2/GJ", "kgCO2/m3", "tCO2/t", "tCO2/TJ", "kgce/kWh", "kgce/m3", "kgce/kg"]}
      />
      <label>
        适用年度（快捷填充）
        <select value={period} onChange={(e) => handlePeriodChange(e.target.value)}>
          {[year - 1, year, year + 1, year + 2].map((y) => (
            <option key={y} value={String(y)}>
              {y} 年度（{y}-01-01 至 {y}-12-31）
            </option>
          ))}
          <option value="long">长期有效（自 {year}-01-01 起）</option>
        </select>
      </label>
      <label>
        生效日期
        <input type="date" name="validFrom" required value={validFrom} onChange={(e) => setValidFrom(e.target.value)} />
      </label>
      <label>
        失效日期（留空为长期）
        <input type="date" name="validTo" value={validTo} onChange={(e) => setValidTo(e.target.value)} />
      </label>
      <label>
        标准出处 / 官方公告
        <select name="sourceId" value={sourceId} onChange={(e) => setSourceId(e.target.value)}>
          {sources.map((s) => (
            <option key={s.id} value={s.id}>
              {s.docNo ? `${s.docNo} · ` : ""}
              {s.title}
            </option>
          ))}
          <option value="__new__">+ 新增年度官方公告出处…</option>
        </select>
      </label>
      {sourceId === "__new__" && (
        <>
          <label>
            新出处标题（官方公告全称）
            <input name="sourceTitle" required maxLength={500} placeholder="如：生态环境部关于发布2024年电力二氧化碳排放因子的公告" />
          </label>
          <label>
            文号（选填）
            <input name="docNo" maxLength={120} placeholder="如：公告2026年第XX号" />
          </label>
        </>
      )}
      <label>
        发布方式
        <select name="publishNow" defaultValue="no">
          <option value="no">保存为待审核（走发布流程）</option>
          <option value="yes">直接批准发布（立即生效）</option>
        </select>
      </label>
    </>
  );
}

export function ReadingUploadField({ defaultMonth }: { defaultMonth: string }) {
  const locked = useContext(Locked);
  const [source, setSource] = useState<"demo" | "local">("demo");
  return (
    <label>
      表计月报（可选内置模拟档案或本地上传）
      <div className="op-choice-wrap">
        <select value={source} disabled={locked} onChange={(e) => setSource(e.target.value as "demo" | "local")}>
          <option value="demo">【模拟档案】表计月度读数（自动按当前企业表计生成 · {defaultMonth}）</option>
          <option value="local">本地选取表计月报（.xlsx）</option>
        </select>
        {source === "demo" ? (
          <>
            <input type="hidden" name="demoWorkbook" value="yes" />
            <input type="hidden" name="demoMonth" value={defaultMonth} />
          </>
        ) : (
          <input type="file" name="workbook" required accept=".xlsx" disabled={locked} />
        )}
      </div>
    </label>
  );
}

export function Monthly({ tce, co2 }: { tce: (number | null)[]; co2: (number | null)[] }) {
  const el = useChart({
    tooltip: { trigger: "axis" },
    legend: { top: 0, textStyle: { color: C.muted } },
    grid: { left: 58, right: 58, bottom: 38, top: 65 },
    xAxis: { type: "category", axisLabel: { color: C.muted }, data: tce.map((_, i) => i + 1 + "月") },
    yAxis: [
      { type: "value", axisLabel: { color: C.muted }, splitLine: { lineStyle: { color: C.faint } }, name: "tce" },
      { type: "value", axisLabel: { color: C.muted }, splitLine: { lineStyle: { color: C.faint } }, name: "tCO₂" },
    ],
    series: [
      {
        name: "综合能耗",
        type: "bar",
        data: tce,
        barMaxWidth: 20,
        itemStyle: { color: C.energy, borderRadius: [5, 5, 0, 0] },
      },
      { name: "碳排放", type: "line", yAxisIndex: 1, data: co2, itemStyle: { color: C.carbon } },
    ],
  });
  return <div ref={el} style={{ height: 260 }} />;
}
