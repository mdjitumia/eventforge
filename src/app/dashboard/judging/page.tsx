"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2, Download, ExternalLink, EyeOff, Gavel, Lock, Plus, RefreshCw,
  Rocket, SlidersHorizontal, Trash2, Trophy, Unlock,
} from "lucide-react";
import { useCurrentOrg } from "@/lib/store";
import {
  getOrgJudgingOverview, getOrgPublishedResults, publishEventResults,
  saveEventRubric, unlockJudgeScore, unpublishEventResults,
} from "@/lib/api";
import { DEFAULT_RUBRIC_CRITERIA, resolveRubric } from "@/lib/rubric";
import type { EventRubric, JudgeScore, ProjectSubmission, PublishedResult, RubricCriterion } from "@/lib/types";
import { Badge, Button, Card, Empty, Field, inputCls, Modal, PageTitle, Spinner, useRun } from "@/components/ui";
import { downloadCsv, fmtDate, uid } from "@/lib/utils";

export default function DashboardJudgingPage() {
  const org = useCurrentOrg();
  const run = useRun();

  const [submissions, setSubmissions] = useState<ProjectSubmission[]>([]);
  const [rubrics, setRubrics] = useState<EventRubric[]>([]);
  const [scores, setScores] = useState<JudgeScore[]>([]);
  const [publishedResults, setPublishedResults] = useState<PublishedResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedEvent, setSelectedEvent] = useState("all");

  // Rubric Editor Modal
  const [rubricEventId, setRubricEventId] = useState<string | null>(null);
  const [editCriteria, setEditCriteria] = useState<RubricCriterion[]>([]);
  const [savingRubric, setSavingRubric] = useState(false);

  // Publish Results Modal
  const [publishEventId, setPublishEventId] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [includeDrafts, setIncludeDrafts] = useState(false);
  const [publishing, setPublishing] = useState(false);

  const load = useCallback(async () => {
    if (!org) return;
    setLoading(true);
    try {
      const [overview, pubs] = await Promise.all([
        getOrgJudgingOverview(org.id),
        getOrgPublishedResults(org.id).catch(() => [] as PublishedResult[]),
      ]);
      setSubmissions(overview.submissions);
      setRubrics(overview.rubrics);
      setScores(overview.scores);
      setPublishedResults(pubs);
    } catch {
      setSubmissions([]);
      setRubrics([]);
      setScores([]);
      setPublishedResults([]);
    } finally {
      setLoading(false);
    }
  }, [org]);

  useEffect(() => {
    void load();
  }, [load]);

  const filteredSubs = useMemo(
    () => submissions.filter((s) => selectedEvent === "all" || s.eventId === selectedEvent),
    [submissions, selectedEvent],
  );

  const pubByEvent = useMemo(() => {
    const m = new Map<string, PublishedResult>();
    for (const pr of publishedResults) m.set(pr.eventId, pr);
    return m;
  }, [publishedResults]);

  // Live preview of rankings inside the Publish modal
  const publishPreviewRows = useMemo(() => {
    if (!publishEventId) return [];
    const evSubs = submissions.filter((s) => s.eventId === publishEventId);
    return evSubs
      .map((sub) => {
        const eligible = scores.filter(
          (sc) => sc.submissionId === sub.id && (sc.isLocked || includeDrafts),
        );
        if (!eligible.length) return null;
        const avg = Math.round((eligible.reduce((a, b) => a + b.totalScore, 0) / eligible.length) * 100) / 100;
        const maxPossible = Math.round((eligible.reduce((a, b) => a + b.maxPossible, 0) / eligible.length) * 100) / 100;
        return {
          submission: sub,
          avgScore: avg,
          maxPossible,
          judgeCount: eligible.length,
          lockedCount: eligible.filter((x) => x.isLocked).length,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .sort((a, b) => b.avgScore - a.avgScore || b.submission.checkScore - a.submission.checkScore);
  }, [publishEventId, submissions, scores, includeDrafts]);

  if (!org) return null;

  const lockedScoresCount = scores.filter((s) => s.isLocked).length;
  const publishedEventsCount = publishedResults.filter((r) => r.isPublished).length;

  function openRubricEditor(eventId: string) {
    const current = resolveRubric(rubrics, eventId);
    setEditCriteria(current.map((c) => ({ ...c })));
    setRubricEventId(eventId);
  }

  function openPublishModal(eventId: string) {
    const existing = pubByEvent.get(eventId);
    setAnnouncement(existing?.announcement ?? "");
    setIncludeDrafts(false);
    setPublishEventId(eventId);
  }

  async function handleSaveRubric(e: React.FormEvent) {
    e.preventDefault();
    if (!rubricEventId || !org) return;
    const cleaned = editCriteria
      .map((c) => ({
        id: c.id || uid("crit"),
        label: c.label.trim(),
        description: c.description.trim(),
        maxScore: Math.max(1, Number(c.maxScore) || 10),
      }))
      .filter((c) => c.label.length > 0);
    if (!cleaned.length) return;
    setSavingRubric(true);
    try {
      const saved = await run(() => saveEventRubric(rubricEventId, cleaned, org.id), "Event rubric saved!");
      if (saved) {
        setRubrics((prev) => {
          const exists = prev.some((r) => r.eventId === saved.eventId);
          return exists ? prev.map((r) => (r.eventId === saved.eventId ? saved : r)) : [...prev, saved];
        });
        setRubricEventId(null);
      }
    } finally {
      setSavingRubric(false);
    }
  }

  async function handlePublishResults(e: React.FormEvent) {
    e.preventDefault();
    if (!publishEventId || !org) return;
    const ev = org.draft.events.find((x) => x.id === publishEventId);
    setPublishing(true);
    try {
      const res = await run(
        () =>
          publishEventResults({
            eventId: publishEventId,
            eventTitle: ev?.title ?? publishEventId,
            announcement,
            includeDrafts,
            orgId: org.id,
          }),
        `Official results published for ${ev?.title ?? "event"}!`,
      );
      if (res) {
        setPublishedResults((prev) => {
          const exists = prev.some((x) => x.eventId === res.eventId);
          return exists ? prev.map((x) => (x.eventId === res.eventId ? res : x)) : [res, ...prev];
        });
        setPublishEventId(null);
      }
    } finally {
      setPublishing(false);
    }
  }

  async function handleUnpublish(eventId: string, eventTitle: string) {
    if (!org) return;
    if (!confirm(`Hide published leaderboard for "${eventTitle}" from public visitors?`)) return;
    const res = await run(() => unpublishEventResults(eventId, org.id), `Leaderboard unpublished for ${eventTitle}.`);
    if (res) {
      setPublishedResults((prev) => prev.map((x) => (x.eventId === res.eventId ? res : x)));
    }
  }

  function exportResultCsv(pr: PublishedResult) {
    if (!org) return;
    downloadCsv(`${org.slug}-${pr.eventId}-leaderboard.csv`, [
      ["Rank", "Award", "Team", "Project", "AvgScore", "MaxPossible", "Judges", "LockedJudges", "PreCheckScore", "RepoURL", "DemoURL"],
      ...pr.rankings.map((r) => [
        r.rank, r.awardLabel, r.teamName, r.projectTitle, r.avgScore, r.maxPossible,
        r.judgeCount, r.lockedCount, r.checkScore, r.repoUrl, r.demoUrl,
      ]),
    ]);
  }

  async function handleUnlock(sc: JudgeScore) {
    if (!confirm(`Unlock ${sc.judgeName}'s score (${sc.totalScore}/${sc.maxPossible}) so they can edit and re-lock it?`)) return;
    const updated = await run(() => unlockJudgeScore(sc.id), `Unlocked score for ${sc.judgeName}.`);
    if (updated) {
      setScores((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
    }
  }

  const rubricTotalPts = editCriteria.reduce((s, c) => s + (Number(c.maxScore) || 0), 0);
  const rubricEventTitle = org.draft.events.find((e) => e.id === rubricEventId)?.title ?? "";
  const publishEventTitle = org.draft.events.find((e) => e.id === publishEventId)?.title ?? "";

  return (
    <div>
      <PageTitle
        title="Judging & Results Publishing"
        desc="Customize event rubrics, monitor judge evaluations, unlock scores when approved, and publish official leaderboards to your site."
        actions={
          <>
            <Link
              href={`/o/${org.slug}/leaderboard`}
              target="_blank"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-indigo-600 shadow-sm hover:bg-slate-50"
            >
              <Trophy size={15} /> Public Leaderboard <ExternalLink size={13} />
            </Link>
            <Button variant="secondary" onClick={() => void load()} disabled={loading}>
              <RefreshCw size={15} className={loading ? "animate-spin" : ""} /> Refresh
            </Button>
          </>
        }
      />

      {/* KPI Cards */}
      <div className="mb-5 grid gap-3 sm:grid-cols-4">
        {[
          ["Submitted Projects", submissions.length],
          ["Total Evaluations", scores.length],
          ["Locked Final Scores", lockedScoresCount],
          ["Published Leaderboards", publishedEventsCount],
        ].map(([label, val]) => (
          <Card key={String(label)} className="p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">{label}</p>
            <p className="mt-1 text-2xl font-bold text-slate-900">{val}</p>
          </Card>
        ))}
      </div>

      {/* Approve & Publish Official Results Panel */}
      <Card className="mb-5 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Trophy size={18} className="text-amber-500" />
            <div>
              <h2 className="text-sm font-bold text-slate-900">Approve &amp; Publish Official Leaderboards</h2>
              <p className="text-xs text-slate-500">
                Approve locked judge scores per event to publish rankings publicly at{" "}
                <span className="font-mono text-indigo-600">/o/{org.slug}/leaderboard</span>.
              </p>
            </div>
          </div>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {org.draft.events.map((ev) => {
            const evSubs = submissions.filter((s) => s.eventId === ev.id);
            const evScores = scores.filter((sc) => sc.eventId === ev.id);
            const evLocked = evScores.filter((sc) => sc.isLocked).length;
            const pub = pubByEvent.get(ev.id);
            const isLive = Boolean(pub?.isPublished);

            return (
              <div key={ev.id} className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-bold text-slate-900">{ev.title}</p>
                    {isLive ? (
                      <Badge tone="green"><CheckCircle2 size={11} className="mr-1" /> Published</Badge>
                    ) : (
                      <Badge tone="slate">Unpublished</Badge>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    {evSubs.length} submission{evSubs.length === 1 ? "" : "s"} · {evLocked} locked / {evScores.length} total score{evScores.length === 1 ? "" : "s"}
                  </p>
                  {isLive && pub && (
                    <p className="mt-1 text-[11px] text-emerald-700">
                      Live since {pub.publishedAt ? fmtDate(pub.publishedAt) : "now"} · {pub.rankings.length} ranked team{pub.rankings.length === 1 ? "" : "s"}
                    </p>
                  )}
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <Button type="button" onClick={() => openPublishModal(ev.id)} disabled={evScores.length === 0}>
                    <Rocket size={13} /> {isLive ? "Republish Results" : "Approve & Publish"}
                  </Button>
                  {isLive && pub && (
                    <>
                      <Button type="button" variant="secondary" onClick={() => exportResultCsv(pub)}>
                        <Download size={13} /> CSV
                      </Button>
                      <Button type="button" variant="secondary" onClick={() => void handleUnpublish(ev.id, ev.title)}>
                        <EyeOff size={13} /> Unpublish
                      </Button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      {/* Event Rubric Configuration Bar */}
      <Card className="mb-5 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <SlidersHorizontal size={16} className="text-indigo-600" />
            <h2 className="text-sm font-bold text-slate-900">Event Scoring Rubrics</h2>
          </div>
          <p className="text-xs text-slate-500">Click any event to customize its weighted rubric criteria.</p>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {org.draft.events.map((ev) => {
            const custom = rubrics.find((r) => r.eventId === ev.id);
            const criteria = resolveRubric(rubrics, ev.id);
            const maxPts = criteria.reduce((s, c) => s + c.maxScore, 0);
            return (
              <button
                key={ev.id}
                type="button"
                onClick={() => openRubricEditor(ev.id)}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:border-indigo-300 hover:bg-indigo-50"
              >
                <span>{ev.title}</span>
                <Badge tone={custom ? "indigo" : "slate"}>
                  {criteria.length} criteria · {maxPts} pts
                </Badge>
              </button>
            );
          })}
        </div>
      </Card>

      {/* Filter Bar */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <select
          className={inputCls + " !w-auto"}
          value={selectedEvent}
          onChange={(e) => setSelectedEvent(e.target.value)}
        >
          <option value="all">All events ({submissions.length} submissions)</option>
          {org.draft.events.map((ev) => (
            <option key={ev.id} value={ev.id}>{ev.title}</option>
          ))}
        </select>
      </div>

      {loading ? (
        <div className="flex justify-center py-16"><Spinner /></div>
      ) : filteredSubs.length === 0 ? (
        <Empty
          title="No submitted projects to evaluate yet"
          desc="Once verified teams submit their projects, assigned judges can score them from /o/your-slug/judge and their evaluations will appear here."
        />
      ) : (
        <div className="space-y-4">
          {filteredSubs.map((sub) => {
            const subScores = scores.filter((sc) => sc.submissionId === sub.id);
            const lockedOnly = subScores.filter((sc) => sc.isLocked);
            const avgBase = lockedOnly.length > 0 ? lockedOnly : subScores;
            const avgScore =
              avgBase.length > 0
                ? Math.round((avgBase.reduce((s, x) => s + x.totalScore, 0) / avgBase.length) * 100) / 100
                : null;
            const maxPts = avgBase[0]?.maxPossible ?? 100;

            return (
              <Card key={sub.id} className="p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone="indigo">{sub.eventTitle}</Badge>
                      <h3 className="text-base font-bold text-slate-900">{sub.title}</h3>
                      <span className="text-xs text-slate-500">Team: {sub.teamName}</span>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      Pre-Evaluation Check: <strong>{sub.checkScore}/100 ({sub.checkStatus.toUpperCase()})</strong> · {subScores.length} judge evaluation{subScores.length === 1 ? "" : "s"} ({lockedOnly.length} locked)
                    </p>
                  </div>

                  <div className="rounded-lg bg-slate-900 px-3.5 py-2 text-right text-white">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      {lockedOnly.length > 0 ? "Locked Avg" : "Preliminary Avg"}
                    </p>
                    <p className="font-mono text-lg font-bold">
                      {avgScore !== null ? `${avgScore} / ${maxPts}` : "—"}
                    </p>
                  </div>
                </div>

                {subScores.length === 0 ? (
                  <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500">
                    Waiting for assigned judges to evaluate this project.
                  </p>
                ) : (
                  <div className="mt-4 divide-y divide-slate-100 rounded-lg border border-slate-200">
                    {subScores.map((sc) => (
                      <div key={sc.id} className="flex flex-wrap items-center justify-between gap-3 p-3 text-xs">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold text-slate-900">{sc.judgeName}</span>
                            <span className="text-slate-400">{sc.judgeEmail}</span>
                            {sc.isLocked ? (
                              <Badge tone="green"><Lock size={10} className="mr-1" /> Locked</Badge>
                            ) : (
                              <Badge tone="amber">Draft</Badge>
                            )}
                          </div>
                          {sc.feedback && <p className="mt-1 text-slate-600">“{sc.feedback}”</p>}
                          <p className="mt-0.5 text-[11px] text-slate-400">
                            Updated {fmtDate(sc.updatedAt)}
                            {sc.unlockedBy ? ` · Unlocked earlier by ${sc.unlockedBy}` : ""}
                          </p>
                        </div>

                        <div className="flex items-center gap-3">
                          <span className="font-mono text-sm font-bold text-slate-900">
                            {sc.totalScore} / {sc.maxPossible}
                          </span>
                          {sc.isLocked && (
                            <Button type="button" variant="secondary" onClick={() => void handleUnlock(sc)}>
                              <Unlock size={13} /> Unlock Score
                            </Button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      {/* Approve & Publish Results Modal */}
      <Modal
        open={!!publishEventId}
        onClose={() => setPublishEventId(null)}
        title={`Approve & Publish Results · ${publishEventTitle}`}
        wide
      >
        <form onSubmit={handlePublishResults} className="space-y-4">
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
            Approving publishes an official ranked leaderboard publicly on your event website at{" "}
            <strong className="font-mono">/o/{org.slug}/leaderboard</strong>.
          </div>

          <Field label="Congratulatory announcement (optional)">
            <textarea
              className={inputCls + " min-h-[70px]"}
              value={announcement}
              onChange={(e) => setAnnouncement(e.target.value)}
              placeholder="e.g. Congratulations to all winning teams! Prize distribution starts at 4:00 PM in Main Auditorium."
            />
          </Field>

          <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              checked={includeDrafts}
              onChange={(e) => setIncludeDrafts(e.target.checked)}
            />
            Include unlocked draft judge scores (by default, only locked final scores count)
          </label>

          {/* Live Standings Preview */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">
              Preview Official Standings ({publishPreviewRows.length} team{publishPreviewRows.length === 1 ? "" : "s"})
            </p>
            {publishPreviewRows.length === 0 ? (
              <p className="text-xs text-red-600">
                No {includeDrafts ? "judge scores" : "locked judge scores"} found for this event yet. Have judges lock their scores (or check the draft option above).
              </p>
            ) : (
              <div className="divide-y divide-slate-200 rounded-lg bg-white ring-1 ring-slate-200">
                {publishPreviewRows.map((row, idx) => (
                  <div key={row.submission.id} className="flex items-center justify-between gap-3 px-3 py-2 text-xs">
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-900 font-mono text-[11px] font-bold text-white">
                        #{idx + 1}
                      </span>
                      <div>
                        <p className="font-bold text-slate-900">{row.submission.teamName} — {row.submission.title}</p>
                        <p className="text-[11px] text-slate-500">
                          {row.judgeCount} judge{row.judgeCount === 1 ? "" : "s"} ({row.lockedCount} locked) · Pre-Check {row.submission.checkScore}/100
                        </p>
                      </div>
                    </div>
                    <span className="font-mono text-sm font-bold text-indigo-700">
                      {row.avgScore} / {row.maxPossible}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setPublishEventId(null)}>Cancel</Button>
            <Button type="submit" disabled={publishing || publishPreviewRows.length === 0}>
              <Rocket size={14} /> {publishing ? "Publishing…" : "Approve & Publish Leaderboard"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Custom Event Rubric Modal */}
      <Modal
        open={!!rubricEventId}
        onClose={() => setRubricEventId(null)}
        title={`Customize Rubric · ${rubricEventTitle}`}
        wide
      >
        <form onSubmit={handleSaveRubric} className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
            <span>Define criteria &amp; maximum points for judges scoring <strong>{rubricEventTitle}</strong>.</span>
            <span className="font-mono font-bold text-slate-900">Total: {rubricTotalPts} pts</span>
          </div>

          <div className="space-y-3">
            {editCriteria.map((c, idx) => (
              <div key={c.id} className="rounded-lg border border-slate-200 p-3">
                <div className="grid gap-2 sm:grid-cols-12">
                  <div className="sm:col-span-5">
                    <input
                      className={inputCls}
                      placeholder="Criterion name"
                      value={c.label}
                      onChange={(e) =>
                        setEditCriteria((prev) => prev.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x)))
                      }
                      required
                    />
                  </div>
                  <div className="sm:col-span-5">
                    <input
                      className={inputCls}
                      placeholder="Short guidance for judges"
                      value={c.description}
                      onChange={(e) =>
                        setEditCriteria((prev) => prev.map((x, i) => (i === idx ? { ...x, description: e.target.value } : x)))
                      }
                    />
                  </div>
                  <div className="flex items-center gap-1 sm:col-span-2">
                    <input
                      type="number"
                      min={1}
                      max={200}
                      className={inputCls + " text-right font-mono"}
                      value={c.maxScore}
                      onChange={(e) =>
                        setEditCriteria((prev) => prev.map((x, i) => (i === idx ? { ...x, maxScore: Number(e.target.value) || 1 } : x)))
                      }
                      required
                    />
                    {editCriteria.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setEditCriteria((prev) => prev.filter((_, i) => i !== idx))}
                        className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                        title="Remove criterion"
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() =>
                  setEditCriteria((prev) => [
                    ...prev,
                    { id: uid("crit"), label: "", description: "", maxScore: 20 },
                  ])
                }
              >
                <Plus size={14} /> Add Criterion
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => setEditCriteria(DEFAULT_RUBRIC_CRITERIA.map((c) => ({ ...c })))}
              >
                Reset Default
              </Button>
            </div>

            <div className="flex gap-2">
              <Button type="button" variant="secondary" onClick={() => setRubricEventId(null)}>Cancel</Button>
              <Button type="submit" disabled={savingRubric}>
                <Gavel size={14} /> {savingRubric ? "Saving…" : "Save Rubric"}
              </Button>
            </div>
          </div>
        </form>
      </Modal>
    </div>
  );
}
