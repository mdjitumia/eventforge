"use client";
import { useMemo, useState } from "react";
import { Download, Search } from "lucide-react";
import { useDB } from "@/lib/store";
import { Badge, Button, Card, inputCls, PageTitle } from "@/components/ui";
import { downloadCsv, fmtDate } from "@/lib/utils";

const tone = (a: string) =>
  (a.includes("deleted") || a.includes("suspended") || a.includes("undo")
    ? "red"
    : a.includes("publish") || a.includes("checkin")
      ? "green"
      : a.includes("created") || a.includes("unlock")
        ? "indigo"
        : a.includes("plan")
          ? "purple"
          : "slate") as "red" | "green" | "indigo" | "purple" | "slate";

export default function ActivityPage() {
  const db = useDB();
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("all");

  const rows = useMemo(() => {
    const query = q.trim().toLowerCase();
    return db.audit
      .filter((a) => {
        if (cat === "all") return true;
        if (cat === "checkin") return a.action.includes("checkin");
        if (cat === "judging") return a.action.includes("score") || a.action.includes("results");
        if (cat === "org") return a.action.includes("org") || a.action.includes("plan") || a.action.includes("publish");
        return true;
      })
      .filter((a) => !query || `${a.action} ${a.detail} ${a.actor} ${a.orgName ?? ""}`.toLowerCase().includes(query));
  }, [db.audit, q, cat]);

  function exportAuditCsv() {
    downloadCsv(`eventforge-audit-log-${new Date().toISOString().slice(0, 10)}.csv`, [
      ["Timestamp", "Action", "Details", "Organization", "Actor"],
      ...rows.map((a) => [a.at, a.action, a.detail, a.orgName ?? "", a.actor]),
    ]);
  }

  return (
    <div className="mx-auto max-w-5xl">
      <PageTitle
        title="Activity & Audit Log"
        desc="Platform-wide audit trail: sign-ins, publishing, plan selections, score unlocks, leaderboard publishing, and QR check-ins."
        actions={
          <Button variant="secondary" onClick={exportAuditCsv} disabled={rows.length === 0}>
            <Download size={15} /> Export Audit CSV
          </Button>
        }
      />
      <div className="mb-4 flex flex-wrap gap-3">
        <div className="relative min-w-[220px] flex-1 max-w-md">
          <Search size={16} className="absolute left-3 top-3 text-slate-400" />
          <input className={inputCls + " pl-9"} placeholder="Filter activity, org, or actor" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <select className={inputCls + " !w-auto"} value={cat} onChange={(e) => setCat(e.target.value)}>
          <option value="all">All actions ({db.audit.length})</option>
          <option value="org">Organizations &amp; Plans</option>
          <option value="judging">Judging &amp; Results</option>
          <option value="checkin">QR Check-In</option>
        </select>
      </div>
      <Card className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="p-3">When</th>
              <th className="p-3">Action</th>
              <th className="p-3">Details</th>
              <th className="p-3">Organization</th>
              <th className="p-3">Actor</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.slice(0, 250).map((a) => (
              <tr key={a.id}>
                <td className="whitespace-nowrap p-3 text-slate-500">{fmtDate(a.at)}</td>
                <td className="p-3"><Badge tone={tone(a.action)}>{a.action}</Badge></td>
                <td className="p-3 text-slate-700">{a.detail}</td>
                <td className="p-3 text-slate-600">{a.orgName ?? "-"}</td>
                <td className="p-3 text-slate-500">{a.actor}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <p className="p-8 text-center text-sm text-slate-500">Nothing here yet.</p>}
      </Card>
    </div>
  );
}
