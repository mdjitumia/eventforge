"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Gavel, Lock, Plus, RefreshCw, SlidersHorizontal, Trash2, Unlock,
} from "lucide-react";
import { useCurrentOrg } from "@/lib/store";
import { getOrgJudgingOverview, saveEventRubric, unlockJudgeScore } from "@/lib/api";
import { DEFAULT_RUBRIC_CRITERIA, resolveRubric } from "@/lib/rubric";
import type { EventRubric, JudgeScore, ProjectSubmission, RubricCriterion } from "@/lib/types";
import { Badge, Button, Card, Empty, inputCls, Modal, PageTitle, Spinner, useRun } from "@/components/ui";
import { fmtDate, uid } from "@/lib/utils";

export default function DashboardJudgingPage() {
  const org = useCurrentOrg();
  const run = useRun();

  const [submissions, setSubmissions] = useState<ProjectSubmission[]>([]);
  const [rubrics, setRubrics] = useState<EventRubric[]>([]);
  const [scores, setScores] = useState<JudgeScore[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedEvent, setSelectedEvent] = useState("all");

  // Rubric Editor Modal
  const [rubricEventId, setRubricEventId] = useState<string | null>(null);
  const [editCriteria, setEditCriteria] = useState<RubricCriterion[]>([]);
  const [savingRubric, setSavingRubric] = useState(false);

  const load = useCallback(async () => {
    if (!org) return;
    setLoading(true);
    try {
      const data = await getOrgJudgingOverview(org.id);
      setSubmissions(data.submissions);
      setRubrics(data.rubrics);
      setScores(data.scores);
    } catch {
      setSubmissions([]);
      setRubrics([]);
      setScores([]);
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

  if (!org) return null;

  const lockedScoresCount = scores.filter((s) => s.isLocked).length;
  const draftScoresCount = scores.filter((s) => !s.isLocked).length;

  function openRubricEditor(eventId: string) {
    const current = resolveRubric(rubrics, eventId);
    setEditCriteria(current.map((c) => ({ ...c })));
    setRubricEventId(eventId);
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

  async function handleUnlock(sc: JudgeScore) {
    if (!confirm(`Unlock ${sc.judgeName}'s score (${sc.totalScore}/${sc.maxPossible}) so they can edit and re-lock it?`)) return;
    const updated = await run(() => unlockJudgeScore(sc.id), `Unlocked score for ${sc.judgeName}.`);
    if (updated) {
      setScores((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
    }
  }

  const rubricTotalPts = editCriteria.reduce((s, c) => s + (Number(c.maxScore) || 0), 0);
  const rubricEventTitle = org.draft.events.find((e) => e.id === rubricEventId)?.title ?? "";

  return (
    <div>
      <PageTitle
        title="Judging Oversight & Rubrics"
        desc="Customize event scoring rubrics, monitor judge evaluations in real time, and unlock locked scores when revisions are approved."
        actions={
          <Button variant="secondary" onClick={() => void load()} disabled={loading}>
            <RefreshCw size={15} className={loading ? "animate-spin" : ""} /> Refresh
          </Button>
        }
      />

      {/* KPI Cards */}
      <div className="mb-5 grid gap-3 sm:grid-cols-4">
        {[
          ["Submitted Projects", submissions.length],
          ["Total Evaluations", scores.length],
          ["Locked Final Scores", lockedScoresCount],
          ["Draft Scores", draftScoresCount],
        ].map(([label, val]) => (
          <Card key={String(label)} className="p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">{label}</p>
            <p className="mt-1 text-2xl font-bold text-slate-900">{val}</p>
          </Card>
        ))}
      </div>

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
        <p className="text-xs text-slate-500">
          Leaderboard approval &amp; public publishing will appear here in Step 6.
        </p>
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
