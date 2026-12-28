"use client";
import { createContext, useContext, useActionState } from "react";
import { submit } from "./actions";
import { useChart } from "@/components/EnergyCharts";
import { C } from "@/lib/chart-theme";
const Locked = createContext(false);
export function AccessMode({ locked, children }: { locked: boolean; children: React.ReactNode }) {
  return <Locked.Provider value={locked}>{children}</Locked.Provider>;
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
