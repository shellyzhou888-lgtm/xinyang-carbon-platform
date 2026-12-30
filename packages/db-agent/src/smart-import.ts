import { inflateRawSync } from "node:zlib";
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
  defaultYear: number;
};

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
        items.push({
          id: `item-${++seq}`,
          op,
          kindLabel: "能源填报",
          sourceLocation: loc,
          summary: `表号 ${ref || "未匹配"} · ${month || monthRaw || "未知月份"} · 用量 ${quantity || "—"}`,
          fields: { ref, month, quantity, note },
          ready: missing.length === 0,
          warning: missing.length ? `缺少：${missing.join("、")}` : undefined,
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
