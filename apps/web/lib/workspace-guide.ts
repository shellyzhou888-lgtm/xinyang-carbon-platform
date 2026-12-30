// Only the app's own dashboard headings and content tabs can be targeted.
// Keep DOM nodes, form data and KPI values in the browser.
const selectors = ".panel-head h2,.kpi-head > span,.float-head .brief-tag,.section-pager-tabs [role=tab] > span";
const normalize = (text: string) => text.replace(/\s/g,"").replace(/₂/g,"2").toLowerCase();

export function workspaceItems() {
  const root = document.getElementById("workspace-content");
  if (!root) return [];
  return Array.from(root.querySelectorAll<HTMLElement>(selectors)).flatMap(label => {
    const node = label.closest<HTMLElement>(".panel,.kpi,.float-card,.section-pager-tabs [role=tab]");
    const title = label.innerText.trim();
    return node && title && node.getClientRects().length && !node.closest("[hidden],[inert],[aria-hidden=true]")
      ? [{ title, node }] : [];
  });
}

export function guideCommand(message: string) {
  const text = message.replace(/\s/g,"").replace(/^(?:小云[，,]?)?(?:请)?(?:帮我)?/,"").replace(/[。？！?!]$/,"");
  if (/^(?:这一?页|本页|当前页(?:面)?|屏幕上)(?:都有|有)(?:什么|哪些)(?:内容|图表|指标|模块)?$/.test(text)) return { list:true };
  const target = text.match(/^(?:指出|高亮|标出|定位到|指给我看|找到)(.{1,48})$/)?.[1]
    ?? text.match(/^(.{1,48})在哪(?:里|儿)?$/)?.[1];
  if (target && !/[，,。；]|然后|并且|并打开|并分析|再打开|原因|为什么|问题在哪|差距在哪/.test(text)) return { target };
}

export function highlight(target: string) {
  const items = workspaceItems();
  const key = normalize(target);
  if (!key) return "请给出要定位的标题。";
  const ordinal = key.match(/^第([一二三四五六七八九十]|[1-9]\d?)个?$/)?.[1];
  if (ordinal) {
    const index = Number(ordinal) || " 一二三四五六七八九十".indexOf(ordinal);
    const selected = items[index-1];
    if (!selected) return "本页只有 " + items.length + " 个可定位项。";
    return mark(selected);
  }
  const exact = items.filter(item => normalize(item.title) === key);
  const matches = exact.length ? exact : items.filter(item => normalize(item.title).includes(key));
  if (!matches.length) return "当前页面没有找到“" + target + "”。可以问我“本页有哪些图表？”";
  if (matches.length > 1) return "有多个匹配项，请指定其中一个。" + matches.map(m => m.title).join("、");
  return mark(matches[0]);
}

function mark({title,node}: {title:string;node:HTMLElement}) {
  if (node.matches(".section-pager-tabs button[role=tab]")) node.click();
  node.scrollIntoView({ block:"center", inline:"nearest", behavior:"instant" });
  const drawer = document.querySelector<HTMLElement>(".assistant-drawer");
  const rect = node.getBoundingClientRect();
  const move = drawer && rect.right > drawer.getBoundingClientRect().left;
  if (move) drawer.dataset.guide = rect.left > drawer.offsetWidth + 35 ? "left" : "compact";
  node.dataset.managerFocus = "true";
  let timer: number;
  const clear = () => {
    window.clearTimeout(timer);
    delete node.dataset.managerFocus;
    if (drawer) delete drawer.dataset.guide;
    document.removeEventListener("click",clear,true);
    document.removeEventListener("keydown",clear,true);
  };
  document.addEventListener("click",clear,true);
  document.addEventListener("keydown",clear,true);
  timer = window.setTimeout(clear,5500);
  return "已标出“" + title + "”。";
}

export async function waitForWorkspace(href: string, signal: AbortSignal) {
  const url = new URL(href,location.origin);
  const start = performance.now();
  while (location.pathname !== url.pathname || location.search !== url.search) {
    signal.throwIfAborted();
    if (performance.now() - start > 12000) throw new Error("页面仍在加载，请稍后再定位。");
    await new Promise(resolve => setTimeout(resolve,60));
  }
  await new Promise(resolve => requestAnimationFrame(resolve));
  signal.throwIfAborted();
}
