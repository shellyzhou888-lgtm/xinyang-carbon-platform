import { deflateRawSync, inflateRawSync } from "node:zlib";
import ExcelJS from "exceljs";

export type SmartImportOp = "meter" | "reading" | "source" | "process" | "gas" | "project" | "profile";

export type SmartImportItem = {
  id: string;
  op: SmartImportOp;
  kindLabel: string;
  sourceLocation: string;
  summary: string;
  fields: Record<string, string>;
  ready: boolean;
  warning?: string;
  anomaly?: string;
};

export type SmartImportPreview = {
  fileName: string;
  fileType: "excel" | "word" | "csv";
  items: SmartImportItem[];
  warnings: string[];
  summary: string;
};

export type SmartImportContext = {
  carriers: { code: string; name: string; unit: string }[];
  meters: { ref: string; title: string; carrier: string }[];
  meterStats?: Record<string, { avg: number; carrier: string }>;
  defaultYear: number;
};

const CARRIER_MAX_MONTHLY: Record<string, { max: number; unit: string }> = {
  ELEC: { max: 5_000_000, unit: "kWh" },
  HEAT: { max: 50_000, unit: "GJ" },
  GAS: { max: 500_000, unit: "m³" },
  OIL: { max: 5_000, unit: "t" },
  COAL: { max: 10_000, unit: "t" },
};

export function checkReadingAnomaly(
  quantityRaw: string,
  carrierCode: string,
  historicalAvg?: number,
): string | undefined {
  const q = Number(quantityRaw);
  if (!Number.isFinite(q)) return undefined;
  if (q === 0) return "数值为 0，请确认本月是否停产或表计停用";
  if (historicalAvg && historicalAvg > 0) {
    const ratio = q / historicalAvg;
    if (ratio > 1.5) return `较历史月均（${Number(historicalAvg.toFixed(2))}）偏高 ${Math.round((ratio - 1) * 100)}%，请核对读数与倍率`;
    if (ratio < 0.5) return `较历史月均（${Number(historicalAvg.toFixed(2))}）偏低 ${Math.round((1 - ratio) * 100)}%，请核对是否漏抄`;
  }
  const group = carrierCode.startsWith("ELEC")
    ? "ELEC"
    : carrierCode.startsWith("HEAT")
      ? "HEAT"
      : carrierCode.includes("GAS") || carrierCode.startsWith("NG")
        ? "GAS"
        : carrierCode.includes("COAL")
          ? "COAL"
          : carrierCode
            ? "OIL"
            : "";
  const limit = group ? CARRIER_MAX_MONTHLY[group] : undefined;
  if (limit && q > limit.max) {
    return `超过单月常规阈值（${limit.max.toLocaleString()} ${limit.unit}），请核查单位是否误填`;
  }
  return undefined;
}

type ExtractedTable = {
  name: string;
  rows: string[][];
};

const GWP_AR6: Record<string, string> = {
  "HFC-134A": "1530",
  R134A: "1530",
  R410A: "2255.5",
  "HFC-32": "771",
  R32: "771",
  "HFC-125": "3740",
  R125: "3740",
  R404A: "4728",
  SF6: "25200",
  "六氟化硫": "25200",
  CH4: "27.9",
  "甲烷": "27.9",
  N2O: "273",
  "氧化亚氮": "273",
  NF3: "17400",
  CF4: "7380",
};

function decodeXml(text: string) {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

/** Extract word/document.xml from a .docx ZIP buffer without external dependencies. */
function extractDocxXml(buf: Buffer): string {
  // Find End of Central Directory (EOCD) signature 0x06054b50
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65558); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("无法识别 Word (.docx) 文件格式，请确认文件未加密且为标准 .docx");
  const cdCount = buf.readUInt16LE(eocd + 10);
  let pos = buf.readUInt32LE(eocd + 16);

  for (let idx = 0; idx < cdCount && pos + 46 <= buf.length; idx++) {
    if (buf.readUInt32LE(pos) !== 0x02014b50) break;
    const method = buf.readUInt16LE(pos + 10);
    const compSize = buf.readUInt32LE(pos + 20);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localOffset = buf.readUInt32LE(pos + 42);
    const entryName = buf.subarray(pos + 46, pos + 46 + nameLen).toString("utf8");
    pos += 46 + nameLen + extraLen + commentLen;

    if (entryName === "word/document.xml") {
      if (buf.readUInt32LE(localOffset) !== 0x04034b50) throw new Error("Word 文件结构异常");
      const lNameLen = buf.readUInt16LE(localOffset + 26);
      const lExtraLen = buf.readUInt16LE(localOffset + 28);
      const dataStart = localOffset + 30 + lNameLen + lExtraLen;
      const slice = buf.subarray(dataStart, dataStart + compSize);
      if (method === 0) return slice.toString("utf8");
      if (method === 8) return inflateRawSync(slice).toString("utf8");
      throw new Error("不支持的 Word 压缩方式");
    }
  }
  throw new Error("未在 Word 文件中找到正文内容 (word/document.xml)");
}

function extractTextFromWordXml(xml: string): string {
  return decodeXml(
    xml
      .replace(/<w:tab[^>]*\/>/g, " ")
      .replace(/<w:br[^>]*\/>/g, "\n")
      .replace(/<\/w:p>/g, "\n")
      .replace(/<[^>]+>/g, ""),
  )
    .replace(/\r/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n+/g, "\n")
    .trim();
}

function parseDocx(buf: Buffer): { tables: ExtractedTable[]; paragraphs: string[] } {
  const xml = extractDocxXml(buf);
  const tables: ExtractedTable[] = [];
  let tblIndex = 0;

  const strippedXml = xml.replace(/<w:tbl\b[\s\S]*?<\/w:tbl>/g, (tblXml) => {
    tblIndex++;
    const rows: string[][] = [];
    const trMatches = tblXml.match(/<w:tr\b[\s\S]*?<\/w:tr>/g) ?? [];
    for (const tr of trMatches) {
      const cells: string[] = [];
      const tcMatches = tr.match(/<w:tc\b[\s\S]*?<\/w:tc>/g) ?? [];
      for (const tc of tcMatches) {
        cells.push(extractTextFromWordXml(tc).replace(/\n/g, " ").trim());
      }
      if (cells.some((c) => c.length > 0)) rows.push(cells);
    }
    if (rows.length) tables.push({ name: `Word 表格 ${tblIndex}`, rows });
    return "\n";
  });

  const paragraphs = extractTextFromWordXml(strippedXml)
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  return { tables, paragraphs };
}

function cellToString(cell: ExcelJS.Cell): string {
  const v = cell.value;
  if (v == null) return "";
  if (v instanceof Date) {
    const y = v.getUTCFullYear();
    const m = String(v.getUTCMonth() + 1).padStart(2, "0");
    return `${y}-${m}`;
  }
  if (typeof v === "object") {
    if ("result" in v && v.result != null) return String(v.result).trim();
    if ("richText" in v && Array.isArray(v.richText)) return v.richText.map((r) => r.text).join("").trim();
    if ("text" in v && typeof v.text === "string") return v.text.trim();
  }
  return String(v).trim();
}

async function parseExcel(buf: Buffer): Promise<{ tables: ExtractedTable[]; paragraphs: string[] }> {
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(Uint8Array.from(buf).buffer);
  const tables: ExtractedTable[] = [];
  const paragraphs: string[] = [];

  for (const sheet of book.worksheets) {
    const rows: string[][] = [];
    const maxRow = Math.min(sheet.rowCount, 500);
    for (let r = 1; r <= maxRow; r++) {
      const row = sheet.getRow(r);
      const vals: string[] = [];
      const maxCol = Math.min(row.cellCount || 20, 30);
      for (let c = 1; c <= maxCol; c++) {
        vals.push(cellToString(row.getCell(c)));
      }
      while (vals.length && !vals[vals.length - 1]) vals.pop();
      if (vals.some((v) => v.length > 0)) rows.push(vals);
    }
    if (rows.length) {
      tables.push({ name: sheet.name, rows });
      for (const row of rows) {
        if (row.length === 2 && row[0] && row[1]) paragraphs.push(`${row[0]}：${row[1]}`);
      }
    }
  }
  return { tables, paragraphs };
}

function parseCsv(buf: Buffer): { tables: ExtractedTable[]; paragraphs: string[] } {
  const text = buf.toString("utf8").replace(/^\uFEFF/, "");
  const rows = text
    .split(/\r?\n/)
    .map((line) => line.split(/[,，\t]/).map((c) => c.trim().replace(/^"|"$/g, "")))
    .filter((r) => r.some((c) => c.length > 0));
  return { tables: rows.length ? [{ name: "CSV 表格", rows }] : [], paragraphs: [] };
}

function normalizeMonth(raw: string, defaultYear: number): string {
  const s = raw.trim();
  if (!s) return "";
  const full = s.match(/(20\d{2})\s*[-/年.\s]\s*(0?[1-9]|1[0-2])/);
  if (full) return `${full[1]}-${full[2].padStart(2, "0")}`;
  const compact = s.match(/^(20\d{2})(0[1-9]|1[0-2])$/);
  if (compact) return `${compact[1]}-${compact[2]}`;
  const monthOnly = s.match(/^(0?[1-9]|1[0-2])\s*月?$/);
  if (monthOnly) return `${defaultYear}-${monthOnly[1].padStart(2, "0")}`;
  return "";
}

function normalizeNumber(raw: string): string {
  const cleaned = raw.replace(/[,，\s]/g, "").match(/-?\d+(?:\.\d+)?/);
  return cleaned ? cleaned[0] : "";
}

function resolveCarrier(raw: string, carriers: SmartImportContext["carriers"]): string {
  const s = raw.trim();
  if (!s) return "";
  const upper = s.toUpperCase();
  const exact = carriers.find((c) => c.code.toUpperCase() === upper || c.name === s);
  if (exact) return exact.code;
  const fuzzy = carriers.find((c) => s.includes(c.name) || c.name.includes(s));
  if (fuzzy) return fuzzy.code;
  if (/电|kwh|度/i.test(s)) return carriers.find((c) => c.code.startsWith("ELEC"))?.code ?? "";
  if (/蒸汽|热力|供热|gj/i.test(s)) return carriers.find((c) => c.code.startsWith("HEAT"))?.code ?? "";
  if (/天然气|燃气|液化气|煤气/i.test(s))
    return carriers.find((c) => c.code.includes("GAS") || c.code.startsWith("NG"))?.code ?? "";
  if (/柴油/i.test(s)) return carriers.find((c) => c.code.includes("DIESEL"))?.code ?? "";
  if (/汽油/i.test(s)) return carriers.find((c) => c.code.includes("GASOLINE"))?.code ?? "";
  if (/煤/i.test(s)) return carriers.find((c) => c.code.includes("COAL"))?.code ?? "";
  return "";
}

function findCol(headers: string[], patterns: RegExp[]): number {
  for (const p of patterns) {
    const idx = headers.findIndex((h) => p.test(h));
    if (idx >= 0) return idx;
  }
  return -1;
}

function findHeaderRow(rows: string[][]): number {
  const keywords = /表号|表计|名称|能源|月份|周期|用量|读数|排放源|边界|工艺|气体|活动量|因子|项目|减排|信用代码/;
  for (let i = 0; i < Math.min(rows.length, 6); i++) {
    const hits = rows[i].filter((c) => keywords.test(c)).length;
    if (hits >= 2) return i;
  }
  return 0;
}

function detectTableOp(headers: string[]): SmartImportOp | null {
  const joined = headers.join("|");
  const hasMeterRef = /表号|表计编号|计量编号/.test(joined);
  const hasMonth = /月份|周期|年月|日期/.test(joined);
  const hasQuantity = /用量|读数|表量|消耗量|本期用量|实际用量|数值/.test(joined);
  const hasEnergy = /能源|品种|介质/.test(joined);

  if ((hasMeterRef || /表计|表名/.test(joined)) && hasMonth && hasQuantity) return "reading";
  if (hasMeterRef && (hasEnergy || /位置|倍率|表计名称|名称/.test(joined)) && !hasQuantity) return "meter";
  if (/非\s*co2|温室气体|气体名称|制冷剂|gwp/i.test(joined)) return "gas";
  if (/工艺/.test(joined) && (/活动量|因子|排放/.test(joined))) return "process";
  if (/排放源/.test(joined) && (/边界|设施|能源/.test(joined))) return "source";
  if (/项目/.test(joined) && (/减排|进度/.test(joined))) return "project";
  if (/信用代码|企业地址|碳管理/.test(joined)) return "profile";
  return null;
}

export async function parseEnterpriseDocument(
  fileName: string,
  buffer: Buffer,
  context: SmartImportContext,
): Promise<SmartImportPreview> {
  const lower = fileName.toLowerCase();
  let fileType: SmartImportPreview["fileType"];
  let extracted: { tables: ExtractedTable[]; paragraphs: string[] };

  if (lower.endsWith(".docx")) {
    fileType = "word";
    extracted = parseDocx(buffer);
  } else if (lower.endsWith(".xlsx")) {
    fileType = "excel";
    extracted = await parseExcel(buffer);
  } else if (lower.endsWith(".csv")) {
    fileType = "csv";
    extracted = parseCsv(buffer);
  } else {
    throw new Error("目前支持上传 .xlsx（Excel）、.docx（Word）或 .csv 文件");
  }

  const items: SmartImportItem[] = [];
  const warnings: string[] = [];
  let seq = 0;

  for (const tbl of extracted.tables) {
    if (tbl.rows.length < 2) continue;
    const hIdx = findHeaderRow(tbl.rows);
    const headers = tbl.rows[hIdx].map((h) => h.replace(/\s+/g, ""));
    const op = detectTableOp(headers);
    if (!op) {
      warnings.push(`「${tbl.name}」表头（${headers.slice(0, 5).join(" / ")}）未自动识别到对应业务类型，已跳过`);
      continue;
    }

    for (let r = hIdx + 1; r < tbl.rows.length; r++) {
      const row = tbl.rows[r];
      if (!row.some((c) => c.trim())) continue;
      const get = (patterns: RegExp[]) => {
        const idx = findCol(headers, patterns);
        return idx >= 0 ? (row[idx] ?? "").trim() : "";
      };
      const loc = `${tbl.name} 第 ${r + 1} 行`;

      if (op === "meter") {
        const ref = get([/表号|计量编号|编号/]);
        const title = get([/表计名称|表名|名称/]) || (ref ? `${ref} 计量表` : "");
        const carrierRaw = get([/能源|品种|介质/]);
        const carrier = resolveCarrier(carrierRaw, context.carriers);
        const location = get([/安装位置|位置|地点|车间/]) || "厂区计量点";
        const multiplier = normalizeNumber(get([/倍率/])) || "1";
        const gjPerTon = normalizeNumber(get([/热量|折热|gj/i]));
        const heatSource = get([/供热|凭证|来源/]);
        const parent = get([/总表|上级/]);
        const missing: string[] = [];
        if (!ref) missing.push("表号");
        if (!carrier) missing.push(`能源品种（无法识别「${carrierRaw || "空"}」）`);
        items.push({
          id: `item-${++seq}`,
          op,
          kindLabel: "表计档案",
          sourceLocation: loc,
          summary: `${ref || "未填表号"} · ${title} · ${carrier || carrierRaw || "未知能源"} · 倍率 ${multiplier}`,
          fields: { ref, title, carrier, location, multiplier, gjPerTon, heatSource, parent },
          ready: missing.length === 0,
          warning: missing.length ? `缺少：${missing.join("、")}` : undefined,
        });
      } else if (op === "reading") {
        const refRaw = get([/表号|计量编号|编号/]);
        const titleRaw = get([/表计名称|表名|表计/]);
        let ref = refRaw;
        if (!ref && titleRaw) {
          const matched = context.meters.find((m) => m.title === titleRaw || titleRaw.includes(m.ref) || m.title.includes(titleRaw));
          if (matched) ref = matched.ref;
        }
        const monthRaw = get([/月份|周期|年月|日期/]);
        const month = normalizeMonth(monthRaw, context.defaultYear);
        const quantity = normalizeNumber(get([/本期用量|实际用量|表量|用量|读数|消耗量|数值/]));
        const note = get([/修正原因|备注|说明/]);
        const missing: string[] = [];
        if (!ref) missing.push("表号");
        if (!month) missing.push(`月份（无法识别「${monthRaw || "空"}」）`);
        if (!quantity) missing.push("用量");
        const matchedMeter = context.meters.find((m) => m.ref === ref);
        const stat = ref ? context.meterStats?.[ref] : undefined;
        const anomaly = quantity
          ? checkReadingAnomaly(quantity, matchedMeter?.carrier || stat?.carrier || "", stat?.avg)
          : undefined;
        items.push({
          id: `item-${++seq}`,
          op,
          kindLabel: "能源填报",
          sourceLocation: loc,
          summary: `表号 ${ref || "未匹配"} · ${month || monthRaw || "未知月份"} · 用量 ${quantity || "—"}`,
          fields: { ref, month, quantity, note },
          ready: missing.length === 0,
          warning: missing.length ? `缺少：${missing.join("、")}` : undefined,
          anomaly,
        });
      } else if (op === "source") {
        const carrierRaw = get([/能源|品种/]);
        const carrier = resolveCarrier(carrierRaw, context.carriers);
        const title = get([/排放源|名称|清单/]);
        const boundary = get([/边界|设施|范围/]) || "法人边界 · 厂区生产及公辅设施";
        const missing: string[] = [];
        if (!carrier) missing.push(`能源品种（无法识别「${carrierRaw || "空"}」）`);
        if (!title) missing.push("排放源名称");
        items.push({
          id: `item-${++seq}`,
          op,
          kindLabel: "排放源与边界",
          sourceLocation: loc,
          summary: `${carrier || carrierRaw} · ${title} · ${boundary}`,
          fields: { carrier, title, boundary },
          ready: missing.length === 0,
          warning: missing.length ? `缺少：${missing.join("、")}` : undefined,
        });
      } else if (op === "process") {
        const month = normalizeMonth(get([/月份|周期|年月/]), context.defaultYear) || `${context.defaultYear}-01`;
        const title = get([/工艺|排放源|名称/]);
        const boundary = get([/边界|设施/]) || "范围一 · 生产车间工艺装置边界";
        const quantity = normalizeNumber(get([/活动量|用量|消耗量|产量/]));
        const unit = get([/单位/]) || "t";
        const rate = normalizeNumber(get([/因子|系数/]));
        const basis = get([/出处|依据|版本|来源/]) || "生态环境部企业温室气体排放核算与报告指南";
        const missing: string[] = [];
        if (!title) missing.push("工艺名称");
        if (!quantity) missing.push("活动量");
        if (!rate) missing.push("排放因子");
        items.push({
          id: `item-${++seq}`,
          op,
          kindLabel: "工艺排放",
          sourceLocation: loc,
          summary: `${month} · ${title} · ${quantity || "—"} ${unit} × ${rate || "—"}`,
          fields: { month, title, boundary, quantity, unit, rate, basis },
          ready: missing.length === 0,
          warning: missing.length ? `缺少：${missing.join("、")}` : undefined,
        });
      } else if (op === "gas") {
        const month = normalizeMonth(get([/月份|周期|年月/]), context.defaultYear) || `${context.defaultYear}-01`;
        const title = get([/排放源|名称|设备/]) || "非 CO₂ 逸散排放源";
        const boundary = get([/边界|设施|位置/]) || "范围一 · 全厂区逸散排放源";
        const gas = get([/气体|制冷剂|种类/]);
        const quantity = normalizeNumber(get([/质量|排放量|补充量|数量/]));
        const gwpRaw = normalizeNumber(get([/gwp|潜势/i]));
        const gwp = gwpRaw || GWP_AR6[gas.toUpperCase()] || GWP_AR6[gas] || "";
        const basis = get([/依据|出处|版本/]) || "IPCC AR6 (2021) GWP100";
        const missing: string[] = [];
        if (!gas || gas.toUpperCase() === "CO2") missing.push("非 CO₂ 气体名称");
        if (!quantity) missing.push("排放质量 kg");
        if (!gwp) missing.push("GWP 值");
        items.push({
          id: `item-${++seq}`,
          op,
          kindLabel: "非 CO₂ 温室气体",
          sourceLocation: loc,
          summary: `${month} · ${gas || "未知气体"} · ${quantity || "—"} kg · GWP ${gwp || "—"}`,
          fields: { month, title, boundary, gas, quantity, gwp, basis },
          ready: missing.length === 0,
          warning: missing.length ? `缺少：${missing.join("、")}` : undefined,
        });
      } else if (op === "project") {
        const title = get([/项目名称|名称|项目/]);
        const note = get([/进度|依据|说明|内容/]) || "已申报减排项目";
        const expected = normalizeNumber(get([/预计减排|预计|目标减排|减排量/]));
        const actual = normalizeNumber(get([/实际减排|申报实际|实际/]));
        const missing: string[] = [];
        if (!title) missing.push("项目名称");
        if (!expected) missing.push("预计减排量");
        items.push({
          id: `item-${++seq}`,
          op,
          kindLabel: "减排项目",
          sourceLocation: loc,
          summary: `${title} · 预计减排 ${expected || "—"} tCO₂`,
          fields: { ref: "", title, note, expected, actual },
          ready: missing.length === 0,
          warning: missing.length ? `缺少：${missing.join("、")}` : undefined,
        });
      } else if (op === "profile") {
        const credit = get([/统一社会信用代码|信用代码/]);
        const address = get([/企业地址|地址/]);
        const products = get([/主要产品|产品/]);
        const contact = get([/负责人|联系方式|联系人/]);
        const policy = get([/碳管理制度|制度|目标/]);
        const missing: string[] = [];
        if (!credit) missing.push("信用代码");
        if (!address) missing.push("地址");
        if (!contact) missing.push("负责人及联系方式");
        if (!policy) missing.push("碳管理制度与目标");
        items.push({
          id: `item-${++seq}`,
          op,
          kindLabel: "企业档案",
          sourceLocation: loc,
          summary: `${credit || "未填信用代码"} · ${contact || "未填负责人"}`,
          fields: { credit, address, products, contact, policy },
          ready: missing.length === 0,
          warning: missing.length ? `缺少：${missing.join("、")}` : undefined,
        });
      }
    }
  }

  // Also check key-value paragraphs (common in Word enterprise profile or single-record forms)
  if (!items.length && extracted.paragraphs.length) {
    const kv: Record<string, string> = {};
    for (const line of extracted.paragraphs) {
      const m = line.match(/^([^：:]{2,20})[：:]\s*(.+)$/);
      if (m) kv[m[1].trim()] = m[2].trim();
    }
    const pick = (p: RegExp) => Object.entries(kv).find(([k]) => p.test(k))?.[1] ?? "";
    const credit = pick(/信用代码/);
    const address = pick(/地址/);
    const contact = pick(/负责人|联系人|联系方式/);
    const policy = pick(/碳管理|制度|目标/);
    const products = pick(/产品/);
    if (credit || (address && contact)) {
      const missing: string[] = [];
      if (!credit) missing.push("统一社会信用代码");
      if (!address) missing.push("企业地址");
      if (!contact) missing.push("负责人及联系方式");
      if (!policy) missing.push("碳管理制度及目标");
      items.push({
        id: `item-${++seq}`,
        op: "profile",
        kindLabel: "企业档案",
        sourceLocation: "文档正文键值",
        summary: `${credit || "未填信用代码"} · ${address || "未填地址"}`,
        fields: { credit, address, products, contact, policy },
        ready: missing.length === 0,
        warning: missing.length ? `缺少：${missing.join("、")}` : undefined,
      });
    }
  }

  const readyCount = items.filter((i) => i.ready).length;
  const summary = items.length
    ? `共识别 ${items.length} 条记录（其中 ${readyCount} 条字段完整可直接导入）`
    : "未识别到可导入的结构化表格。请确认文档包含表头行（如：表号、能源品种、月份、用量、排放源、项目名称等）。";

  return { fileName, fileType, items, warnings, summary };
}

type TemplateSheet = {
  name: string;
  headers: string[];
  rows: string[][];
};

function buildTemplateSheets(mode: "blank" | "demo", year: number): TemplateSheet[] {
  const month = `${year}-12`;
  const isDemo = mode === "demo";
  return [
    {
      name: "企业档案",
      headers: ["统一社会信用代码", "企业地址", "主要产品", "负责人及联系方式", "碳管理制度与目标"],
      rows: isDemo
        ? [
            [
              "91411500MA9SIM0001",
              "【模拟档案】信阳经开区绿色家居产业园标准厂房 1 号",
              "【模拟档案】绿色板材与定制家居组件",
              "【模拟档案】张明 / 13800000000",
              "【模拟档案】建立企业能碳管理台账制度，年度单位产值碳排放同比下降 3% 以上",
            ],
          ]
        : [],
    },
    {
      name: "表计档案",
      headers: ["表号", "表计名称", "能源品种", "安装位置", "倍率", "蒸汽折热GJ/t", "供热凭证", "上级总表"],
      rows: isDemo
        ? [
            ["SIM-ELEC-01", "【模拟档案】厂区总电表", "电力", "厂区总配电室", "1", "", "", ""],
            ["SIM-ELEC-02", "【模拟档案】1号车间分电表", "电力", "1号生产车间", "1", "", "", "SIM-ELEC-01"],
            ["SIM-GAS-01", "【模拟档案】厂区天然气总表", "天然气", "燃气调压站", "1", "", "", ""],
            [
              "SIM-HEAT-01",
              "【模拟档案】锅炉房蒸汽总表",
              "热力",
              "锅炉房 / 热力站",
              "1",
              "2.75",
              "【模拟档案】园区集中供热站月度结算单",
              "",
            ],
          ]
        : [],
    },
    {
      name: "排放源与边界",
      headers: ["能源品种", "排放源清单", "核算边界与覆盖设施"],
      rows: isDemo
        ? [
            ["电力", "【模拟档案】外购电力间接排放（生产与公辅用电）", "范围二 · 法人边界内厂区总配电室及全部用电设备"],
            ["天然气", "【模拟档案】天然气固定燃烧排放（锅炉/烘干炉）", "范围一 · 锅炉房、烘干线及厂区燃气调压站覆盖设施"],
            ["热力", "【模拟档案】外购蒸汽/热力间接排放（工艺用汽）", "范围二 · 厂区热力站、蒸汽管网及全部用热车间"],
          ]
        : [],
    },
    {
      name: "能源月度读数",
      headers: ["表号", "表计名称", "月份", "本期用量", "修正原因"],
      rows: isDemo
        ? [
            ["SIM-ELEC-01", "【模拟档案】厂区总电表", month, "12500", "【模拟档案】月度抄表测试数据"],
            ["SIM-ELEC-02", "【模拟档案】1号车间分电表", month, "8200", "【模拟档案】分表对账测试数据"],
            ["SIM-GAS-01", "【模拟档案】厂区天然气总表", month, "1800", "【模拟档案】月度用气测试数据"],
            ["SIM-HEAT-01", "【模拟档案】锅炉房蒸汽总表", month, "45", "【模拟档案】蒸汽吨数（自动按 2.75 GJ/t 折热）"],
          ]
        : [],
    },
    {
      name: "工艺直接排放",
      headers: ["月份", "工艺排放源编号及名称", "核算边界", "活动量", "单位", "因子tCO2/单位", "因子出处及版本"],
      rows: isDemo
        ? [
            [
              month,
              "【模拟档案】P-02 工业焊接与切割保护气消耗（CO₂）",
              "范围一 · 焊接及机加工车间工艺边界",
              "0.8",
              "t",
              "1",
              "GB/T 32150-2015 工业企业温室气体排放核算和报告通则",
            ],
          ]
        : [],
    },
    {
      name: "非CO2温室气体",
      headers: ["月份", "排放源编号及名称", "核算边界", "气体名称", "排放质量kg", "GWP", "依据版本"],
      rows: isDemo
        ? [
            [
              month,
              "【模拟档案】G-01 制冷与空调系统制冷剂补充/逸散",
              "范围一 · 厂区制冷空调及冷库系统",
              "HFC-134a",
              "1.5",
              "1530",
              "IPCC AR6 (2021) GWP100",
            ],
          ]
        : [],
    },
    {
      name: "减排项目",
      headers: ["项目名称", "进度与依据", "预计减排tCO2", "实际减排tCO2"],
      rows: isDemo
        ? [
            [
              "【模拟档案】屋顶分布式光伏发电项目（1.2 MW）",
              "【模拟档案】已投运试运行，按并网发电量及电网排放因子测算",
              "680",
              "320",
            ],
            [
              "【模拟档案】空压机系统余热回收与节能改造",
              "【模拟档案】施工建设中，预计减排量按可行性研究报告测算",
              "145",
              "",
            ],
          ]
        : [],
    },
  ];
}

export async function smartImportExcelTemplate(mode: "blank" | "demo", year: number): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  const sheets = buildTemplateSheets(mode, year);
  for (const s of sheets) {
    const page = book.addWorksheet(s.name);
    page.addRow(s.headers);
    for (const r of s.rows) page.addRow(r);
    if (!s.rows.length) page.addRow(s.headers.map(() => ""));
    page.getRow(1).font = { bold: true };
    page.columns.forEach((col, i) => {
      const headerLen = s.headers[i]?.length ?? 12;
      col.width = Math.max(18, Math.min(44, headerLen * 2 + 6));
      col.numFmt = "@";
    });
    page.views = [{ state: "frozen", ySplit: 1 }];
  }
  return Buffer.from(await book.xlsx.writeBuffer());
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** Build a valid ZIP archive buffer from in-memory UTF-8 files without external dependencies. */
function buildZip(entries: { name: string; content: string }[]): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, "utf8");
    const raw = Buffer.from(entry.content, "utf8");
    const comp = deflateRawSync(raw);
    const crc = crc32(raw);

    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(comp.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    nameBuf.copy(local, 30);

    localParts.push(local, comp);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(comp.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);
    centralParts.push(central);

    offset += local.length + comp.length;
  }

  const centralSize = centralParts.reduce((s, b) => s + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

export function smartImportWordTemplate(mode: "blank" | "demo", year: number): Buffer {
  const sheets = buildTemplateSheets(mode, year);
  const title =
    mode === "demo"
      ? `信阳经开区企业能碳管理【模拟档案】全流程申报表（${year} 年）`
      : `信阳经开区企业能碳管理智能导入模板（${year} 年）`;
  const intro =
    mode === "demo"
      ? "说明：本文件为【模拟档案】，仅用于跑通企业端表计档案、排放源与边界、月度能源填报、工艺/非CO2排放、减排项目及企业档案全流程演示。上传至「智能导入 Excel / Word」即可自动识别匹配。"
      : "说明：请直接在下方对应表格中填写企业数据（保留表头行），保存后上传至平台「智能导入 Excel / Word」即可自动解析匹配。无需填写的表格可留空。";

  const makeParagraph = (text: string, bold = false, sizeHalfPt = 21) =>
    `<w:p><w:r><w:rPr>${bold ? "<w:b/>" : ""}<w:sz w:val="${sizeHalfPt}"/></w:rPr><w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:p>`;

  const makeTable = (sheet: TemplateSheet) => {
    const allRows = [sheet.headers, ...(sheet.rows.length ? sheet.rows : [sheet.headers.map(() => "")])];
    const rowsXml = allRows
      .map((row, rIdx) => {
        const cells = row
          .map(
            (cell) =>
              `<w:tc><w:tcPr><w:tcBorders><w:top w:val="single" w:sz="4" w:color="999999"/><w:left w:val="single" w:sz="4" w:color="999999"/><w:bottom w:val="single" w:sz="4" w:color="999999"/><w:right w:val="single" w:sz="4" w:color="999999"/></w:tcBorders></w:tcPr>${makeParagraph(cell, rIdx === 0, 18)}</w:tc>`,
          )
          .join("");
        return `<w:tr>${cells}</w:tr>`;
      })
      .join("");
    return `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/></w:tblPr>${rowsXml}</w:tbl>`;
  };

  const bodyContent = [
    makeParagraph(title, true, 28),
    makeParagraph(intro, false, 19),
    ...sheets.flatMap((s, idx) => [makeParagraph(`${idx + 1}. ${s.name}`, true, 22), makeTable(s), makeParagraph("")]),
  ].join("");

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${bodyContent}<w:sectPr/></w:body></w:document>`;

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  return buildZip([
    { name: "[Content_Types].xml", content: contentTypes },
    { name: "_rels/.rels", content: rels },
    { name: "word/document.xml", content: documentXml },
  ]);
}
