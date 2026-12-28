export const YEARS = Array.from({length:Math.max(3,new Date().getFullYear()-2022)},(_,i)=>2023+i);
export const ENERGY_YEARS = [2021,2022,...YEARS];
export function selectedYear(value?: string) { const year = Number(value); return YEARS.includes(year as typeof YEARS[number]) ? year : 2025; }
export const formatNumber = (value: number | null | undefined, digits = 1) => value == null || !Number.isFinite(value) ? "—" : value.toLocaleString("zh-CN", { maximumFractionDigits: digits });
