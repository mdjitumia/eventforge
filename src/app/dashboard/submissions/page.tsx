"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2, Download, ExternalLink, Eye, FileText, Flag, GitBranch,
  Globe, Play, RefreshCw, Search, Trash2,
} from "lucide-react";
import { useCurrentOrg } from "@/lib/store";
import { deleteSubmission, getOrgSubmissions, setSubmissionStatus } from "@/lib/api";
import type { CheckLevel, ProjectSubmission } from "@/lib/types";
import { Badge, Button, Card, Empty, inputCls, Modal, PageTitle, Spinner, useRun } from "@/components/ui";
import { CheckReportCard } from "@/components/site/CheckReportCard";
import { downloadCsv, fmtDate } from "@/lib/utils";

const CHECK_TONE: Record<CheckLevel, "green" | "amber" | "red"> = {
  pass: "green",
  warn: "amber",
  fail: "red",
};

export default function DashboardSubmissionsPage() {
  const org = useCurrentOrg();
  const run = useRun();

  const [subs, setSubs] = useState<ProjectSubmission[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [ev, setEv] = useState("all");
  const [chk, setChk] = useState<"all" | CheckLevel>("all");
  const [view, setView] = useState<ProjectSubmission | null>(null);

  const load = useCallback(async () => {
    if (!org) return;
    setLoading(true);
    try {
      const list = await getOrgSubmissions(org.id);
      setSubs(list);
    } catch {
      setSubs([]);
    } finally {
      setLoading(false);
    }
  }, [org]);

  useEffect(() => {
    void load();
  }, [load]);

  const rows = useMemo(() => {
    const query = q.trim().toLowerCase();
    return subs
      .filter((s) => (ev === "all" || s.eventId === ev) && (chk === "all" || s.checkStatus === chk))
      .filter(
        (s) =>
          !query ||
          `${s.title} ${s.teamName} ${s.submittedByEmail} ${s.techStack.join(" ")}`.toLowerCase().includes(query),
      )
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }, [subs, q, ev, chk]);

  if (!org) return null;

  const passedCount = subs.filter((s) => s.checkStatus === "pass").length;
  const warnCount = subs.filter((s) => s.checkStatus === "warn").length;
  const failCount = subs.filter((s) => s.checkStatus === "fail").length;

  function exportCsv() {
    if (!org) return;
    downloadCsv(`${org.slug}-submissions.csv`, [
      ["ID", "Event", "Team", "ProjectTitle", "CheckScore", "CheckStatus", "Status", "Revision", "RepoURL", "DemoURL", "VideoURL", "SlidesURL", "TechStack", "SubmittedBy", "UpdatedAt"],
      ...rows.map((s) => [
        s.id, s.eventTitle, s.teamName, s.title, s.checkScore, s.checkStatus, s.status, s.revision,
        s.repoUrl, s.demoUrl, s.videoUrl, s.slidesUrl, s.techStack.join("; "), s.submittedByEmail, s.updatedAt,
      ]),
    ]);
  }

  async function toggleFlag(s: ProjectSubmission) {
    const nextStatus = s.status === "flagged" ? "submitted" : "flagged";
    const updated = await run(
      () => setSubmissionStatus(s.id, nextStatus),
      nextStatus === "flagged" ? "Submission flagged for participant revision." : "Flag cleared.",
    );
    if (updated) {
      setSubs((prev) => prev.map((x) => (x.id === s.id ? updated : x)));
      if (view?.id === s.id) setView(updated);
    }
  }

  async function handleDelete(s: ProjectSubmission) {
    if (!confirm(`Delete project submission "${s.title}" by ${s.teamName}?`)) return;
    await run(async () => {
      await deleteSubmission(s.id);
      setSubs((prev) => prev.filter((x) => x.id !== s.id));
      if (view?.id === s.id) setView(null);
    }, "Submission deleted.");
  }

  return (
    <div>
      <PageTitle
        title="Project Submissions"
        desc="Review submitted repositories, live demos, and automated pre-evaluation check reports across your events."
        actions={
          <>
            <Button variant="secondary" onClick={() => void load()} disabled={loading}>
              <RefreshCw size={15} className={loading ? "animate-spin" : ""} /> Refresh
            </Button>
            <Button variant="secondary" onClick={exportCsv} disabled={!rows.length}>
              <Download size={15} /> Export CSV
            </Button>
          </>
        }
      />

      <div className="mb-5 grid gap-3 sm:grid-cols-4">
        {[
          ["Total Submissions", subs.length],
          ["Check Passed", passedCount],
          ["Needs Attention", warnCount],
          ["Action Required", failCount],
        ].map(([label, val]) => (
          <Card key={String(label)} className="p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">{label}</p>
            <p className="mt-1 text-2xl font-bold text-slate-900">{val}</p>
          </Card>
        ))}
      </div>

      <div className="mb-4 flex flex-wrap gap-3">
        <div className="relative min-w-[220px] flex-1">
          <Search size={16} className="absolute left-3 top-3 text-slate-400" />
          <input
            className={inputCls + " pl-9"}
            placeholder="Search project title, team, email or tech stack"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <select className={inputCls + " !w-auto"} value={ev} onChange={(e) => setEv(e.target.value)}>
          <option value="all">All events</option>
          {org.draft.events.map((e) => (
            <option key={e.id} value={e.id}>{e.title}</option>
          ))}
        </select>
        <select className={inputCls + " !w-auto"} value={chk} onChange={(e) => setChk(e.target.value as "all" | CheckLevel)}>
          <option value="all">All check results</option>
          <option value="pass">Ready (Pass)</option>
          <option value="warn">Needs Attention (Warn)</option>
          <option value="fail">Action Required (Fail)</option>
        </select>
      </div>

      {loading ? (
        <div className="flex py-16 justify-center"><Spinner /></div>
      ) : rows.length === 0 ? (
        <Empty
          title="No project submissions yet"
          desc="Verified teams can submit their GitHub repository, demo link, and pre-evaluation check report from your Participant Portal."
        />
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[780px] text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="p-3">Project &amp; Team</th>
                <th className="p-3">Event</th>
                <th className="p-3">Links</th>
                <th className="p-3">Pre-Eval Check</th>
                <th className="p-3">Updated</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((s) => (
                <tr key={s.id}>
                  <td className="p-3">
                    <div className="flex items-center gap-2">
                      <p className="font-semibold text-slate-900">{s.title}</p>
                      {s.status === "flagged" && <Badge tone="red">Flagged</Badge>}
                    </div>
                    <p className="text-xs text-slate-500">
                      {s.teamName} · Rev #{s.revision} · {s.submittedByEmail}
                    </p>
                  </td>
                  <td className="p-3 text-slate-600">{s.eventTitle}</td>
                  <td className="p-3">
                    <div className="flex flex-wrap gap-2 text-xs">
                      {s.repoUrl && (
                        <a href={s.repoUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-indigo-600 hover:underline">
                          <GitBranch size={12} /> Repo
                        </a>
                      )}
                      {s.demoUrl && (
                        <a href={s.demoUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-indigo-600 hover:underline">
                          <Globe size={12} /> Demo
                        </a>
                      )}
                      {s.videoUrl && (
                        <a href={s.videoUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-indigo-600 hover:underline">
                          <Play size={12} /> Video
                        </a>
                      )}
                      {s.slidesUrl && (
                        <a href={s.slidesUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-indigo-600 hover:underline">
                          <FileText size={12} /> Slides
                        </a>
                      )}
                    </div>
                  </td>
                  <td className="p-3">
                    <Badge tone={CHECK_TONE[s.checkStatus]}>
                      {s.checkStatus.toUpperCase()} · {s.checkScore}/100
                    </Badge>
                  </td>
                  <td className="p-3 text-xs text-slate-500">{fmtDate(s.updatedAt)}</td>
                  <td className="p-3">
                    <div className="flex justify-end gap-1">
                      <button
                        onClick={() => setView(s)}
                        className="rounded p-1.5 text-slate-500 hover:bg-slate-100"
                        title="Inspect project & check report"
                      >
                        <Eye size={16} />
                      </button>
                      <button
                        onClick={() => void toggleFlag(s)}
                        className={s.status === "flagged" ? "rounded p-1.5 text-emerald-600 hover:bg-emerald-50" : "rounded p-1.5 text-amber-600 hover:bg-amber-50"}
                        title={s.status === "flagged" ? "Clear flag" : "Flag for revision"}
                      >
                        {s.status === "flagged" ? <CheckCircle2 size={16} /> : <Flag size={16} />}
                      </button>
                      <button
                        onClick={() => void handleDelete(s)}
                        className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                        title="Delete submission"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {/* Submission Detail & Automated Check Report Modal */}
      <Modal
        open={!!view}
        onClose={() => setView(null)}
        title={view ? `${view.title} · ${view.teamName}` : ""}
        wide
      >
        {view && (
          <div className="space-y-4 text-sm">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <Badge tone="indigo">{view.eventTitle}</Badge>
              <span>Revision #{view.revision}</span>
              <span>·</span>
              <span>Submitted by {view.submittedByEmail}</span>
              <span>·</span>
              <span>Updated {fmtDate(view.updatedAt)}</span>
            </div>

            {view.tagline && <p className="font-medium text-slate-700">{view.tagline}</p>}

            {view.summary && (
              <div className="rounded-lg border border-slate-200 bg-white p-3.5 text-xs text-slate-700">
                <p className="mb-1 font-semibold uppercase tracking-wide text-slate-400">Project Summary</p>
                <p className="whitespace-pre-wrap">{view.summary}</p>
              </div>
            )}

            {view.techStack.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {view.techStack.map((t) => (
                  <Badge key={t} tone="slate">{t}</Badge>
                ))}
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              {view.repoUrl && (
                <a href={view.repoUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-indigo-600 hover:bg-slate-50">
                  <GitBranch size={13} /> Open Repository <ExternalLink size={11} />
                </a>
              )}
              {view.demoUrl && (
                <a href={view.demoUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-indigo-600 hover:bg-slate-50">
                  <Globe size={13} /> Open Live Demo <ExternalLink size={11} />
                </a>
              )}
              {view.videoUrl && (
                <a href={view.videoUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-indigo-600 hover:bg-slate-50">
                  <Play size={13} /> Watch Video <ExternalLink size={11} />
                </a>
              )}
              {view.slidesUrl && (
                <a href={view.slidesUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-indigo-600 hover:bg-slate-50">
                  <FileText size={13} /> Open Slides <ExternalLink size={11} />
                </a>
              )}
            </div>

            <CheckReportCard report={view.checkReport} />
          </div>
        )}
      </Modal>
    </div>
  );
}
