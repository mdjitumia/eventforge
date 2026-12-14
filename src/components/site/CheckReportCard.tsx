"use client";
import { AlertTriangle, CheckCircle2, Code2, GitBranch, ShieldCheck, XCircle } from "lucide-react";
import type { CheckLevel, PreEvalReport } from "@/lib/types";
import { cn, fmtDate } from "@/lib/utils";

const LEVEL_META: Record<CheckLevel, { label: string; badge: string; bar: string; icon: typeof CheckCircle2 }> = {
  pass: {
    label: "Ready for Judging",
    badge: "bg-emerald-100 text-emerald-700 border-emerald-200",
    bar: "bg-emerald-500",
    icon: CheckCircle2,
  },
  warn: {
    label: "Needs Attention",
    badge: "bg-amber-100 text-amber-800 border-amber-200",
    bar: "bg-amber-500",
    icon: AlertTriangle,
  },
  fail: {
    label: "Action Required",
    badge: "bg-red-100 text-red-700 border-red-200",
    bar: "bg-red-500",
    icon: XCircle,
  },
};

export function CheckReportCard({
  report,
  compact = false,
}: {
  report: PreEvalReport;
  compact?: boolean;
}) {
  const meta = LEVEL_META[report.status] ?? LEVEL_META.warn;
  const StatusIcon = meta.icon;

  return (
    <div className={cn("rounded-xl border border-slate-200 bg-slate-50/80 text-slate-900", compact ? "p-3.5" : "p-4")}>
      {/* Header + Readiness Score */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ShieldCheck size={18} className="text-indigo-600" />
          <p className="text-sm font-bold text-slate-900">Automated Pre-Evaluation Check Report</p>
        </div>
        <span className={cn("inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold", meta.badge)}>
          <StatusIcon size={12} /> {meta.label} · {report.score}/100
        </span>
      </div>

      {/* Score progress bar */}
      <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-slate-200">
        <div className={cn("h-full rounded-full transition-all", meta.bar)} style={{ width: `${Math.max(4, Math.min(100, report.score))}%` }} />
      </div>

      <p className="mt-2 text-xs text-slate-600">{report.summary}</p>

      {/* Live GitHub metadata pills if verified */}
      {report.repoMeta?.fullName && (
        <div className="mt-3 flex flex-wrap gap-1.5 text-[11px]">
          <span className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-0.5 font-mono font-semibold text-slate-700 ring-1 ring-slate-200">
            <GitBranch size={11} /> {report.repoMeta.fullName}
          </span>
          {report.repoMeta.language && (
            <span className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-0.5 font-medium text-slate-700 ring-1 ring-slate-200">
              <Code2 size={11} /> {report.repoMeta.language}
            </span>
          )}
          {typeof report.repoMeta.sizeKb === "number" && (
            <span className="rounded-md bg-white px-2 py-0.5 text-slate-600 ring-1 ring-slate-200">
              {report.repoMeta.sizeKb} KB
            </span>
          )}
          {report.repoMeta.hasReadme && (
            <span className="rounded-md bg-emerald-50 px-2 py-0.5 font-medium text-emerald-700 ring-1 ring-emerald-200">
              README {report.repoMeta.readmeBytes ? `(${(report.repoMeta.readmeBytes / 1024).toFixed(1)} KB)` : "OK"}
            </span>
          )}
          {report.repoMeta.license && (
            <span className="rounded-md bg-white px-2 py-0.5 text-slate-600 ring-1 ring-slate-200">
              License: {report.repoMeta.license}
            </span>
          )}
        </div>
      )}

      {/* Itemized checks */}
      {Array.isArray(report.checks) && report.checks.length > 0 && (
        <ul className="mt-3 space-y-1.5">
          {report.checks.map((item) => {
            const im = LEVEL_META[item.status] ?? LEVEL_META.warn;
            const Icon = im.icon;
            return (
              <li key={item.id} className="flex items-start justify-between gap-2 rounded-lg bg-white px-3 py-2 text-xs ring-1 ring-slate-200/80">
                <div className="flex items-start gap-2">
                  <Icon
                    size={14}
                    className={cn(
                      "mt-0.5 shrink-0",
                      item.status === "pass" ? "text-emerald-600" : item.status === "fail" ? "text-red-600" : "text-amber-600",
                    )}
                  />
                  <div>
                    <p className="font-semibold text-slate-800">{item.label}</p>
                    <p className="text-slate-500">{item.detail}</p>
                  </div>
                </div>
                <span className="shrink-0 font-mono text-[11px] font-semibold text-slate-500">
                  {item.points}/{item.maxPoints}
                </span>
              </li>
            );
          })}
        </ul>
      )}

      {report.checkedAt && (
        <p className="mt-2.5 text-[11px] text-slate-400">
          Checked on {fmtDate(report.checkedAt)}
        </p>
      )}
    </div>
  );
}
