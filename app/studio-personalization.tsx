"use client";

import {
  ArrowRight, Banknote, BookOpen, CalendarDays, Check, Focus,
  Inbox, Leaf, ListChecks, PencilLine, Settings2, Sparkles, X,
} from "lucide-react";
import { useEffect, useState } from "react";

const spaces = [
  { id: "tasks", title: "任务规划", note: "把事情拆成下一步", icon: ListChecks, tone: "fern" },
  { id: "schedule", title: "日程安排", note: "让重要的事有位置", icon: CalendarDays, tone: "ochre" },
  { id: "timeline", title: "生活记录", note: "回看日常的小确幸", icon: PencilLine, tone: "clay" },
  { id: "review", title: "回顾总结", note: "看见自己的进步", icon: Sparkles, tone: "blue" },
  { id: "topics", title: "专题空间", note: "收藏想深入的事情", icon: BookOpen, tone: "fern" },
  { id: "finance", title: "财务中心", note: "收入与支出心中有数", icon: Banknote, tone: "ochre" },
  { id: "inbox", title: "生活收件箱", note: "先收下，再慢慢整理", icon: Inbox, tone: "blue" },
  { id: "gallery", title: "照片回忆", note: "让美好留下画面", icon: Leaf, tone: "clay" },
  { id: "record", title: "记录此刻", note: "写下刚刚发生的事", icon: PencilLine, tone: "fern" },
];
const defaultSpaces = ["tasks", "schedule", "timeline", "review"];
const storageKey = "richangyu-home-shortcuts";

type Props = {
  compact: boolean;
  onDensity: () => void;
  onView: (view: string) => void;
  onRecord: () => void;
  onNotice: (message: string) => void;
};

export function StudioSpaces({ compact, onDensity, onView, onRecord, onNotice }: Props) {
  const [favorites, setFavorites] = useState(defaultSpaces);
  const [selection, setSelection] = useState(defaultSpaces);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const raw: unknown = JSON.parse(window.localStorage.getItem(storageKey) || "null");
        if (!Array.isArray(raw)) return;
        const valid = [...new Set(raw.filter((id): id is string => typeof id === "string" && spaces.some(space => space.id === id)))].slice(0, 4);
        if (valid.length) { setFavorites(valid); setSelection(valid); }
      } catch { /* Device preferences are optional. */ }
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  function save() {
    if (!selection.length) return;
    setFavorites(selection);
    setEditing(false);
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(selection));
      onNotice("常用入口已保存到此设备。");
    } catch {
      onNotice("入口已更新，但此设备暂时无法记住设置。");
    }
  }

  return <section className="studio-spaces" aria-label="我的常用入口">
    <header><div><span className="studio-section-kicker">让习惯，有自己的位置</span><h2>我的常用<span>最多 4 个入口</span></h2></div>
      <button className="studio-spaces-edit" aria-expanded={editing} aria-controls="studio-space-picker" onClick={() => {
        if (!editing) setSelection(favorites);
        setEditing(!editing);
      }}><Settings2 size={15} />{editing ? "收起" : "自选"}</button>
    </header>
    {editing ? <div className="studio-space-picker" id="studio-space-picker">
      <fieldset><legend>选出最常去的地方</legend><div>{spaces.map(space => {
        const checked = selection.includes(space.id);
        return <label key={space.id} className={checked ? "selected" : ""}><input type="checkbox" checked={checked} disabled={!checked && selection.length >= 4} onChange={() => {
          setSelection(current => current.includes(space.id) ? current.filter(id => id !== space.id) : current.length < 4 ? [...current, space.id] : current);
        }} /><space.icon size={15} /><span>{space.title}</span>{checked && <Check size={13} />}</label>;
      })}</div></fieldset>
      <small>只保存在此设备，不改变云端数据。</small>
      <footer><button onClick={() => setSelection(defaultSpaces)}>恢复默认</button><button onClick={() => { setSelection(favorites); setEditing(false); }}><X size={13} />取消</button><button disabled={!selection.length} onClick={save}><Check size={13} />保存入口</button></footer>
    </div> : <div className="studio-space-grid">{favorites.map(id => {
      const space = spaces.find(item => item.id === id);
      if (!space) return null;
      return <button key={id} className={`studio-space-link ${space.tone}`} onClick={() => id === "record" ? onRecord() : onView(id)}>
        <span className="studio-space-icon"><space.icon size={19} /></span><strong>{space.title}</strong><small>{space.note}</small><ArrowRight size={14} className="studio-space-arrow" />
      </button>;
    })}</div>}
    <button className="studio-density-toggle" aria-pressed={compact} onClick={onDensity}><Focus size={15} /><span><strong>{compact ? "紧凑布局" : "舒展布局"}</strong><small>{compact ? "更少留白，更多内容" : "给日常留一点呼吸感"}</small></span><span className={`studio-density-switch ${compact ? "on" : ""}`} aria-hidden="true"><i /></span></button>
  </section>;
}

export function StudioIsland({ night = false }: { night?: boolean }) {
  return <div className="studio-island" aria-hidden="true">
    <svg viewBox="0 0 388 190" fill="none" focusable="false">
      {night ? <>
        <path d="M219 19a33 33 0 1 1-25 55 31 31 0 0 0 25-55Z" fill="#f9efd3" />
        {[[119,52],[170,23],[294,61],[144,72],[345,45],[268,32],[76,80]].map(([x,y],i) =>
          <circle key={x} cx={x} cy={y} r={i%3===0 ? 2.2 : 1.4} fill="#edd6a7" />)}
      </> : <>
        <circle cx="218" cy="52" r="32" fill="#ffda93" />
        <path d="M61 67h60m-30-8h54m98 13h76m-32-8h66" stroke="#e0e5c5" strokeLinecap="round" strokeWidth="4" opacity=".6" />
        <path d="M130 32q8-1 13 5 3-7 13-9m-47 17q5-1 9 3 3-5 9-6" stroke="#fff3cd" strokeWidth="2.5" strokeLinecap="round" />
      </>}
      <path d="M0 146C87 136 129 72 174 82s61 39 113 4C327 59 350 54 388 54v94Z" fill={night?"#477769":"#57937a"} />
      <path d="M388 84c-102-9-107 42-159 37-86-9-90 15-200 28h359Z" fill={night?"#79a58d":"#8fbd96"} />
      <path d="M388 113c-77-5-132 31-220 17-38-6-96 24-147 21h367Z" fill={night?"#b4cba7":"#cee2a1"} />
      {[[359,86,1.2],[328,101,1],[299,83,1.42],[272,103,.84],[123,116,.55]].map(([x,y,k]) =>
        <g key={x} transform={"translate("+x+" "+y+") scale("+k+")"}>
          <path d="M0 12v28" stroke="#143e34" strokeWidth="4" strokeLinecap="round" />
          <path d="M-15 32 0-5l15 37Z" fill="#1e5345" />
        </g>)}
      <path d="M185 110h44v27h-44Z" fill="#faebc4" />
      <path d="M176 112l31-21 31 21Z" fill="#ea9964" />
      <path d="M201 119h11v18h-11Z" fill="#325548" />
      <path d="M219 118h6v7h-6Z" fill={night?"#f4b647":"#6e968b"} />
      <path d="M44 156h84m61 0h73m-129 17h60m103-6h82m-157 15h54m-215-6h35" stroke="#86af96" strokeWidth="2.4" strokeLinecap="round" opacity=".8" />
      <path d="M173 163h39m-20 6h40m-57 12h24" stroke="#f6da98" strokeLinecap="round" strokeWidth="2" />
    </svg>
  </div>;
}
