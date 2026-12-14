"use client";
import { use, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle, CalendarDays, CheckCircle2, ClipboardCheck, ExternalLink, FileText, Gavel,
  GitBranch, Globe, Lock, LogOut, Play, RefreshCw, Save, Search, ShieldAlert, ShieldCheck, XCircle,
} from "lucide-react";
import { PublicSiteLoader } from "@/components/site/PublicSiteLoader";
import { CheckReportCard } from "@/components/site/CheckReportCard";
import { SLink } from "@/components/site/ctx";
import { getJudgeWorkbenchData, getPortalSession, logout, saveJudgeScore } from "@/lib/api";
import { computeRubricTotals, resolveRubric } from "@/lib/rubric";
import { useAuthUser, useMounted } from "@/lib/store";
import type {
  CheckLevel, EventRubric, JudgeScore, PortalSession, ProjectSubmission, Snapshot,
} from "@/lib/types";
import { Button, Modal, Spinner, useRun } from "@/components/ui";
import { cn, fmtDate } from "@/lib/utils";

const CHECK_PILL: Record<CheckLevel, { cls: string; icon: typeof CheckCircle2 }> = {
  pass: { cls: "bg-emerald-100 text-emerald-700", icon: CheckCircle2 },
  warn: { cls: "bg-amber-100 text-amber-800", icon: AlertTriangle },
  fail: { cls: "bg-red-100 text-red-700", icon: XCircle },
};

function JudgeConsoleBody({ slug, snapshot }: { slug: string; snapshot: Snapshot }) {
  const router = useRouter();
  const mounted = useMounted();
  const authUser = useAuthUser();
  const run = useRun();

  const [session, setSession] = useState<PortalSession | null>(null);
  const [submissions, setSubmissions] = useState<ProjectSubmission[]>([]);
  const [rubrics, setRubrics] = useState<EventRubric[]>([]);
  const [myScores, setMyScores] = useState<JudgeScore[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Filters
  const [selectedEventId, setSelectedEventId] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "unscored" | "draft" | "locked">("all");
  const [query, setQuery] = useState("");

  // Active Evaluation Modal
  const [activeSub, setActiveSub] = useState<ProjectSubmission | null>(null);
  const [draftScores, setDraftScores] = useState<Record<string, number>>({});
  const [draftFeedback, setDraftFeedback] = useState("");
  const [saving, setSaving] = useState(false);

  const loadAll = useCallback(async (isManual = false) => {
    if (!authUser) {
      setSession(null);
      setSubmissions([]);
      setRubrics([]);
      setMyScores([]);
      setLoading(false);
      return;
    }
    if (isManual) setRefreshing(true);
    else setLoading(true);
    try {
      const sess = await getPortalSession(slug);
      setSession(sess);
      if (sess?.staffRole && ["owner", "organizer", "judge"].includes(sess.staffRole)) {
        const wb = await getJudgeWorkbenchData(slug);
        setSubmissions(wb.submissions);
        setRubrics(wb.rubrics);
        setMyScores(wb.myScores);
      } else {
        setSubmissions([]);
        setRubrics([]);
        setMyScores([]);
      }
    } catch {
      setSubmissions([]);
      setRubrics([]);
      setMyScores([]);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [authUser, slug]);

  useEffect(() => {
    if (!mounted) return;
    void loadAll(false);
  }, [mounted, loadAll]);

  const scoreBySubId = useMemo(() => {
    const m = new Map<string, JudgeScore>();
    for (const sc of myScores) m.set(sc.submissionId, sc);
    return m;
  }, [myScores]);

  const assignedEvents = useMemo(() => {
    if (!session) return [];
    return session.assignedEvents.length === 0
      ? snapshot.events
      : snapshot.events.filter((e) => session.assignedEvents.includes(e.id));
  }, [session, snapshot.events]);

  const filteredSubmissions = useMemo(() => {
    const q = query.trim().toLowerCase();
    return submissions
      .filter((s) => selectedEventId === "all" || s.eventId === selectedEventId)
      .filter((s) => {
        const sc = scoreBySubId.get(s.id);
        if (statusFilter === "unscored") return !sc;
        if (statusFilter === "draft") return Boolean(sc && !sc.isLocked);
        if (statusFilter === "locked") return Boolean(sc && sc.isLocked);
        return true;
      })
      .filter((s) => !q || `${s.title} ${s.teamName} ${s.eventTitle} ${s.techStack.join(" ")}`.toLowerCase().includes(q));
  }, [submissions, selectedEventId, statusFilter, query, scoreBySubId]);

  function openEvaluate(sub: ProjectSubmission) {
    const criteria = resolveRubric(rubrics, sub.eventId);
    const existing = scoreBySubId.get(sub.id);
    const initial: Record<string, number> = {};
    for (const c of criteria) {
      const prevVal = existing?.criteriaScores?.[c.id];
      initial[c.id] = typeof prevVal === "number" ? prevVal : 0;
    }
    setDraftScores(initial);
    setDraftFeedback(existing?.feedback ?? "");
    setActiveSub(sub);
  }

  async function submitScore(lock: boolean) {
    if (!activeSub) return;
    if (lock && !confirm("Lock this final score? Once locked, only the organization owner can unlock it for edits.")) {
      return;
    }
    const criteria = resolveRubric(rubrics, activeSub.eventId);
    const totals = computeRubricTotals(criteria, draftScores);
    setSaving(true);
    try {
      const saved = await run(
        () =>
          saveJudgeScore(slug, {
            submissionId: activeSub.id,
            criteriaScores: draftScores,
            totalScore: totals.total,
            maxPossible: totals.maxPossible,
            feedback: draftFeedback,
            lock,
          }),
        lock ? "Final score locked!" : "Draft score saved.",
      );
      if (saved) {
        setMyScores((prev) => {
          const exists = prev.some((x) => x.submissionId === saved.submissionId);
          return exists ? prev.map((x) => (x.submissionId === saved.submissionId ? saved : x)) : [saved, ...prev];
        });
        if (lock) setActiveSub(null);
      }
    } finally {
      setSaving(false);
    }
  }

  if (!mounted || loading) return <div className="flex min-h-[50vh] items-center justify-center"><Spinner /></div>;

  if (!authUser || !session) {
    return (
      <div className="mx-auto max-w-lg rounded-site border border-site-fg/10 bg-site-surface p-8 text-center shadow-lg">
        <Gavel size={36} className="mx-auto text-site-primary" />
        <h1 className="mt-3 font-heading text-2xl font-bold text-site-fg">Judge &amp; Staff Console</h1>
        <p className="mt-2 text-sm text-site-muted">
          Sign in with your organization-invited email to access assigned events and project evaluations.
        </p>
        <div className="mt-6">
          <SLink href="/login?tab=judge" className="inline-block rounded-site bg-site-primary px-6 py-2.5 text-sm font-bold text-site-ink hover:opacity-90">
            Judge Sign In
          </SLink>
        </div>
      </div>
    );
  }

  if (!session.staffRole || !["owner", "organizer", "judge"].includes(session.staffRole)) {
    return (
      <div className="mx-auto max-w-lg rounded-site border border-red-300 bg-site-surface p-8 text-center shadow-lg">
        <ShieldAlert size={36} className="mx-auto text-red-500" />
        <h1 className="mt-3 font-heading text-2xl font-bold text-site-fg">Judge Access Required</h1>
        <p className="mt-2 text-sm text-site-muted">
          You are currently signed in as <strong>{session.email}</strong>, which does not have an invited Judge or Organizer role for{" "}
          <strong>{snapshot.site.branding.orgName}</strong>.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <SLink href="/portal" className="rounded-site bg-site-primary px-5 py-2.5 text-sm font-bold text-site-ink">
            Go to Participant Portal
          </SLink>
          <button
            onClick={async () => { await logout(); router.replace(`/o/${slug}/login?tab=judge`); }}
            className="rounded-site border border-site-fg/20 px-5 py-2.5 text-sm font-semibold text-site-fg hover:bg-site-fg/5"
          >
            Sign in with another account
          </button>
        </div>
      </div>
    );
  }

  const totalSubmissions = submissions.length;
  const lockedCount = submissions.filter((s) => scoreBySubId.get(s.id)?.isLocked).length;
  const draftCount = submissions.filter((s) => {
    const sc = scoreBySubId.get(s.id);
    return sc && !sc.isLocked;
  }).length;
  const remainingCount = totalSubmissions - lockedCount - draftCount;

  const activeCriteria = activeSub ? resolveRubric(rubrics, activeSub.eventId) : [];
  const activeExisting = activeSub ? scoreBySubId.get(activeSub.id) : undefined;
  const activeIsLocked = Boolean(activeExisting?.isLocked);
  const activeTotals = computeRubricTotals(activeCriteria, draftScores);

  return (
    <div className="space-y-6">
      {/* Judge Identity Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 rounded-site border border-site-fg/10 bg-site-surface p-6 shadow-sm">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-site-primary/15 px-3 py-1 text-xs font-bold capitalize text-site-primary">
            <ShieldCheck size={14} /> Verified {session.staffRole}
          </span>
          <h1 className="mt-2 font-heading text-2xl font-bold text-site-fg">
            {session.staffName || session.email}
          </h1>
          <p className="mt-1 text-sm text-site-muted">
            {session.email} · {snapshot.site.branding.orgName}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadAll(true)}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 rounded-site border border-site-fg/20 px-3.5 py-2 text-xs font-semibold text-site-fg hover:bg-site-fg/5 disabled:opacity-50"
          >
            <RefreshCw size={14} className={cn(refreshing && "animate-spin")} /> Refresh
          </button>
          {session.staffRole === "owner" && (
            <Link href="/dashboard/judging" className="rounded-site bg-site-primary px-4 py-2 text-xs font-semibold text-site-ink hover:opacity-90">
              Owner Judging Panel
            </Link>
          )}
          <button
            onClick={async () => { await logout(); router.replace(`/o/${slug}`); }}
            className="inline-flex items-center gap-1.5 rounded-site border border-site-fg/20 px-3.5 py-2 text-xs font-semibold text-site-fg hover:bg-site-fg/5"
          >
            <LogOut size={14} /> Sign out
          </button>
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid gap-3 sm:grid-cols-4">
        <div className="rounded-site border border-site-fg/10 bg-site-surface p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-site-muted">Assigned Submissions</p>
          <p className="mt-1 font-heading text-2xl font-bold text-site-fg">{totalSubmissions}</p>
        </div>
        <div className="rounded-site border border-site-fg/10 bg-site-surface p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-site-muted">Pending Review</p>
          <p className="mt-1 font-heading text-2xl font-bold text-amber-600">{remainingCount}</p>
        </div>
        <div className="rounded-site border border-site-fg/10 bg-site-surface p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-site-muted">Draft Scores</p>
          <p className="mt-1 font-heading text-2xl font-bold text-indigo-600">{draftCount}</p>
        </div>
        <div className="rounded-site border border-site-fg/10 bg-site-surface p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-site-muted">Locked Final Scores</p>
          <p className="mt-1 font-heading text-2xl font-bold text-emerald-600">{lockedCount}</p>
        </div>
      </div>

      {/* Clickable Assigned Events Selector */}
      <div className="rounded-site border border-site-fg/10 bg-site-surface p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CalendarDays size={18} className="text-site-primary" />
            <h2 className="font-heading text-lg font-bold text-site-fg">
              Assigned Events ({assignedEvents.length})
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setSelectedEventId("all")}
            className={cn(
              "rounded-site px-3 py-1.5 text-xs font-semibold transition",
              selectedEventId === "all"
                ? "bg-site-primary text-site-ink"
                : "border border-site-fg/20 text-site-fg hover:bg-site-fg/5",
            )}
          >
            Show All Events ({totalSubmissions})
          </button>
        </div>

        {assignedEvents.length === 0 ? (
          <p className="mt-3 text-sm text-site-muted">No published events assigned yet.</p>
        ) : (
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {assignedEvents.map((ev) => {
              const evSubs = submissions.filter((s) => s.eventId === ev.id);
              const evLocked = evSubs.filter((s) => scoreBySubId.get(s.id)?.isLocked).length;
              const isSelected = selectedEventId === ev.id;
              return (
                <button
                  key={ev.id}
                  type="button"
                  onClick={() => setSelectedEventId(isSelected ? "all" : ev.id)}
                  className={cn(
                    "rounded-site border p-4 text-left transition",
                    isSelected
                      ? "border-site-primary bg-site-primary/10 ring-2 ring-site-primary/30"
                      : "border-site-fg/10 bg-site-bg hover:border-site-primary/40",
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-semibold text-site-fg">{ev.title}</p>
                    <span className="shrink-0 rounded-full bg-site-fg/10 px-2 py-0.5 text-[11px] font-bold text-site-fg">
                      {evSubs.length} {evSubs.length === 1 ? "project" : "projects"}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-site-muted">
                    {[ev.date, ev.location].filter(Boolean).join(" · ") || "Published event"}
                  </p>
                  <p className="mt-2 text-[11px] font-semibold text-site-primary">
                    {evSubs.length > 0 ? `${evLocked}/${evSubs.length} locked · Click to judge` : "No submissions yet"}
                  </p>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Submissions Evaluation Queue */}
      <div className="rounded-site border border-site-fg/10 bg-site-surface p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ClipboardCheck size={20} className="text-site-primary" />
            <div>
              <h2 className="font-heading text-lg font-bold text-site-fg">
                Evaluation Queue ({filteredSubmissions.length})
              </h2>
              <p className="text-xs text-site-muted">
                Inspect each team’s repository, live demo, and automated pre-evaluation check report before locking your rubric score.
              </p>
            </div>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-2.5">
          <div className="relative min-w-[220px] flex-1">
            <Search size={14} className="absolute left-3 top-3 text-site-muted" />
            <input
              className="w-full rounded-site border border-site-fg/20 bg-site-bg py-2 pl-8 pr-3 text-xs text-site-fg placeholder:text-site-muted/60 focus:border-site-primary focus:outline-none"
              placeholder="Search team name, project title, or tech stack..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <select
            className="rounded-site border border-site-fg/20 bg-site-bg px-3 py-2 text-xs text-site-fg focus:border-site-primary focus:outline-none"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as "all" | "unscored" | "draft" | "locked")}
          >
            <option value="all">All statuses</option>
            <option value="unscored">Not yet scored</option>
            <option value="draft">Draft saved</option>
            <option value="locked">Locked final</option>
          </select>
        </div>

        {filteredSubmissions.length === 0 ? (
          <div className="mt-5 rounded-site border border-dashed border-site-fg/20 bg-site-bg p-8 text-center">
            <Gavel size={28} className="mx-auto text-site-muted" />
            <p className="mt-2 font-semibold text-site-fg">No submissions match this filter</p>
            <p className="mt-1 text-xs text-site-muted">
              Once verified teams submit their projects from the Participant Portal, they will appear here automatically.
            </p>
          </div>
        ) : (
          <div className="mt-5 space-y-3">
            {filteredSubmissions.map((sub) => {
              const mySc = scoreBySubId.get(sub.id);
              const chk = CHECK_PILL[sub.checkStatus] ?? CHECK_PILL.warn;
              const ChkIcon = chk.icon;
              return (
                <div key={sub.id} className="rounded-site border border-site-fg/10 bg-site-bg p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded bg-site-primary/10 px-2 py-0.5 text-[11px] font-semibold text-site-primary">
                          {sub.eventTitle}
                        </span>
                        <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold", chk.cls)}>
                          <ChkIcon size={11} /> Pre-Check {sub.checkScore}/100
                        </span>
                        {sub.status === "flagged" && (
                          <span className="rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-semibold text-red-700">
                            Flagged
                          </span>
                        )}
                      </div>
                      <h3 className="mt-1.5 font-heading text-base font-bold text-site-fg">
                        {sub.title}
                        <span className="ml-2 text-xs font-normal text-site-muted">by {sub.teamName} (Rev #{sub.revision})</span>
                      </h3>
                      {sub.tagline && <p className="mt-0.5 text-xs text-site-muted">{sub.tagline}</p>}

                      <div className="mt-2 flex flex-wrap items-center gap-3 text-xs">
                        {sub.repoUrl && (
                          <a href={sub.repoUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-site-primary hover:underline">
                            <GitBranch size={12} /> Repo <ExternalLink size={10} />
                          </a>
                        )}
                        {sub.demoUrl && (
                          <a href={sub.demoUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-site-primary hover:underline">
                            <Globe size={12} /> Demo <ExternalLink size={10} />
                          </a>
                        )}
                        {sub.videoUrl && (
                          <a href={sub.videoUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-site-primary hover:underline">
                            <Play size={12} /> Video <ExternalLink size={10} />
                          </a>
                        )}
                        {sub.slidesUrl && (
                          <a href={sub.slidesUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-site-primary hover:underline">
                            <FileText size={12} /> Slides <ExternalLink size={10} />
                          </a>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-col items-end gap-2">
                      {mySc ? (
                        <span
                          className={cn(
                            "inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-bold",
                            mySc.isLocked ? "bg-emerald-100 text-emerald-700" : "bg-indigo-100 text-indigo-700",
                          )}
                        >
                          {mySc.isLocked ? <Lock size={12} /> : <Save size={12} />}
                          {mySc.totalScore}/{mySc.maxPossible} ({mySc.isLocked ? "Locked" : "Draft"})
                        </span>
                      ) : (
                        <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-800">
                          Not scored yet
                        </span>
                      )}

                      <button
                        type="button"
                        onClick={() => openEvaluate(sub)}
                        className="inline-flex items-center gap-1.5 rounded-site bg-site-primary px-4 py-2 text-xs font-bold text-site-ink shadow-sm hover:opacity-90"
                      >
                        <Gavel size={14} /> {mySc?.isLocked ? "View Locked Score" : mySc ? "Continue Scoring" : "Evaluate & Score"}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Rubric Evaluation & Check Report Modal */}
      <Modal
        open={!!activeSub}
        onClose={() => setActiveSub(null)}
        title={activeSub ? `Evaluate · ${activeSub.title} (${activeSub.teamName})` : ""}
        wide
      >
        {activeSub && (
          <div className="space-y-5 text-sm">
            {/* Project overview + links */}
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                <span>Event: <strong className="text-slate-900">{activeSub.eventTitle}</strong> · Revision #{activeSub.revision}</span>
                <span>Updated {fmtDate(activeSub.updatedAt)}</span>
              </div>
              {activeSub.tagline && <p className="mt-1.5 font-semibold text-slate-800">{activeSub.tagline}</p>}
              {activeSub.summary && (
                <p className="mt-1.5 whitespace-pre-wrap text-xs text-slate-600">{activeSub.summary}</p>
              )}
              {activeSub.techStack.length > 0 && (
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {activeSub.techStack.map((t) => (
                    <span key={t} className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">{t}</span>
                  ))}
                </div>
              )}
              <div className="mt-3 flex flex-wrap gap-2">
                {activeSub.repoUrl && (
                  <a href={activeSub.repoUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-indigo-600 hover:bg-slate-50">
                    <GitBranch size={13} /> Open GitHub Repo <ExternalLink size={11} />
                  </a>
                )}
                {activeSub.demoUrl && (
                  <a href={activeSub.demoUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-indigo-600 hover:bg-slate-50">
                    <Globe size={13} /> Live Demo <ExternalLink size={11} />
                  </a>
                )}
                {activeSub.videoUrl && (
                  <a href={activeSub.videoUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-indigo-600 hover:bg-slate-50">
                    <Play size={13} /> Demo Video <ExternalLink size={11} />
                  </a>
                )}
                {activeSub.slidesUrl && (
                  <a href={activeSub.slidesUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-indigo-600 hover:bg-slate-50">
                    <FileText size={13} /> Slides <ExternalLink size={11} />
                  </a>
                )}
              </div>
            </div>

            {/* Automated Pre-Evaluation Check Report */}
            <CheckReportCard report={activeSub.checkReport} compact />

            {/* Weighted Rubric Scoring Panel */}
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Rubric Scoring Sheet</h3>
                  <p className="text-xs text-slate-500">
                    {activeIsLocked
                      ? `Locked on ${activeExisting?.lockedAt ? fmtDate(activeExisting.lockedAt) : "final submission"}. Ask the organization owner to unlock if revisions are required.`
                      : "Adjust each criterion below. Save a draft anytime, or lock your final score when ready."}
                  </p>
                </div>
                <div className="rounded-lg bg-slate-900 px-3.5 py-2 text-right text-white">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Total Score</p>
                  <p className="font-mono text-lg font-bold">
                    {activeTotals.total} <span className="text-xs font-normal text-slate-400">/ {activeTotals.maxPossible}</span>
                  </p>
                </div>
              </div>

              {activeExisting?.unlockedBy && !activeIsLocked && (
                <div className="mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  Previously unlocked by owner ({activeExisting.unlockedBy}) — you may edit and re-lock your score.
                </div>
              )}

              <div className="mt-4 space-y-3">
                {activeCriteria.map((c) => {
                  const val = draftScores[c.id] ?? 0;
                  return (
                    <div key={c.id} className="rounded-lg border border-slate-200 bg-white p-3">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="text-xs font-bold text-slate-900">{c.label}</p>
                          {c.description && <p className="text-[11px] text-slate-500">{c.description}</p>}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            min={0}
                            max={c.maxScore}
                            step={0.5}
                            disabled={activeIsLocked}
                            value={val}
                            onChange={(e) => {
                              const n = Math.max(0, Math.min(c.maxScore, Number(e.target.value) || 0));
                              setDraftScores((prev) => ({ ...prev, [c.id]: n }));
                            }}
                            className="w-16 rounded-md border border-slate-300 px-2 py-1 text-right font-mono text-xs font-bold text-slate-900 disabled:bg-slate-100"
                          />
                          <span className="text-xs text-slate-400">/ {c.maxScore}</span>
                        </div>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={c.maxScore}
                        step={0.5}
                        disabled={activeIsLocked}
                        value={val}
                        onChange={(e) => setDraftScores((prev) => ({ ...prev, [c.id]: Number(e.target.value) }))}
                        className="mt-2.5 w-full accent-indigo-600 disabled:opacity-50"
                      />
                    </div>
                  );
                })}
              </div>

              <div className="mt-4">
                <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                  Judge Feedback &amp; Remarks
                </label>
                <textarea
                  disabled={activeIsLocked}
                  value={draftFeedback}
                  onChange={(e) => setDraftFeedback(e.target.value)}
                  placeholder="Share constructive feedback on technical execution, strengths, or areas to improve..."
                  className="min-h-[76px] w-full rounded-lg border border-slate-300 bg-white p-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none disabled:bg-slate-100"
                />
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
                <Button type="button" variant="secondary" onClick={() => setActiveSub(null)}>
                  Close
                </Button>
                {!activeIsLocked && (
                  <>
                    <Button type="button" variant="secondary" onClick={() => void submitScore(false)} disabled={saving}>
                      <Save size={14} /> {saving ? "Saving…" : "Save Draft"}
                    </Button>
                    <Button type="button" onClick={() => void submitScore(true)} disabled={saving}>
                      <Lock size={14} /> {saving ? "Locking…" : "Submit & Lock Score"}
                    </Button>
                  </>
                )}
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

export default function OrgJudgeConsolePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  return (
    <PublicSiteLoader slug={slug}>
      {(snap) => (
        <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
          <JudgeConsoleBody slug={slug} snapshot={snap} />
        </div>
      )}
    </PublicSiteLoader>
  );
}
