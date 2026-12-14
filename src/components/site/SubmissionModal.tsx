"use client";
import { useEffect, useState } from "react";
import { RefreshCw, ShieldCheck, Upload } from "lucide-react";
import type { PreEvalReport, ProjectSubmission, Registration } from "@/lib/types";
import { runPreEvaluationCheck } from "@/lib/precheck";
import { upsertSubmission } from "@/lib/api";
import { Button, Field, inputCls, Modal, useRun } from "@/components/ui";
import { CheckReportCard } from "./CheckReportCard";

export function SubmissionModal({
  open,
  onClose,
  slug,
  registration,
  existing,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  slug: string;
  registration: Registration | null;
  existing?: ProjectSubmission;
  onSaved: (saved: ProjectSubmission) => void;
}) {
  const run = useRun();
  const [title, setTitle] = useState("");
  const [tagline, setTagline] = useState("");
  const [summary, setSummary] = useState("");
  const [repoUrl, setRepoUrl] = useState("");
  const [demoUrl, setDemoUrl] = useState("");
  const [videoUrl, setVideoUrl] = useState("");
  const [slidesUrl, setSlidesUrl] = useState("");
  const [techInput, setTechInput] = useState("");
  const [report, setReport] = useState<PreEvalReport | null>(null);
  const [checking, setChecking] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !registration) return;
    setTitle(existing?.title ?? "");
    setTagline(existing?.tagline ?? "");
    setSummary(existing?.summary ?? "");
    setRepoUrl(existing?.repoUrl ?? "");
    setDemoUrl(existing?.demoUrl ?? "");
    setVideoUrl(existing?.videoUrl ?? "");
    setSlidesUrl(existing?.slidesUrl ?? "");
    setTechInput(existing?.techStack?.join(", ") ?? "");
    setReport(existing?.checkReport?.checks?.length ? existing.checkReport : null);
  }, [open, registration, existing]);

  if (!open || !registration) return null;

  function parseStack(): string[] {
    return techInput
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 12);
  }

  async function runCheck(): Promise<PreEvalReport> {
    setChecking(true);
    try {
      const next = await runPreEvaluationCheck({
        title,
        tagline,
        summary,
        repoUrl,
        demoUrl,
        videoUrl,
        slidesUrl,
        techStack: parseStack(),
      });
      setReport(next);
      return next;
    } finally {
      setChecking(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!registration) return;
    setSaving(true);
    try {
      const latestReport = await runCheck();
      const saved = await run(
        () =>
          upsertSubmission(slug, {
            registrationId: registration.id,
            title,
            tagline,
            summary,
            repoUrl,
            demoUrl,
            videoUrl,
            slidesUrl,
            techStack: parseStack(),
            checkReport: latestReport,
          }),
        existing ? `Submission updated (Rev #${existing.revision + 1}).` : "Project submitted with pre-evaluation report!",
      );
      if (saved) {
        onSaved(saved);
        onClose();
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={existing ? `Update Project · ${registration.eventTitle}` : `Submit Project · ${registration.eventTitle}`}
      wide
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="rounded-lg border border-indigo-200 bg-indigo-50/70 px-3.5 py-2.5 text-xs text-indigo-900">
          Submitting for team <strong>{registration.teamName}</strong>
          {existing ? ` · Current revision #${existing.revision}` : ""}. Run the automated pre-evaluation check to verify your public GitHub repository, README, and links before judges review it.
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Project title *">
            <input
              className={inputCls}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Smart Campus Energy Monitor"
              required
            />
          </Field>
          <Field label="One-line tagline">
            <input
              className={inputCls}
              value={tagline}
              onChange={(e) => setTagline(e.target.value)}
              placeholder="e.g. Real-time IoT dashboard cutting lab energy waste by 28%"
            />
          </Field>
        </div>

        <Field label="Project summary & architecture *" help="Describe the problem, your solution, and key technical highlights (40+ chars recommended).">
          <textarea
            className={inputCls + " min-h-[88px]"}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            placeholder="Explain what your team built, how it works, and how judges should test it..."
            required
          />
        </Field>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="GitHub / Git repository URL" help="Make sure the repository is Public so automated checks & judges can inspect it.">
            <input
              className={inputCls}
              value={repoUrl}
              onChange={(e) => setRepoUrl(e.target.value)}
              placeholder="https://github.com/username/project-repo"
            />
          </Field>
          <Field label="Live demo / deployment URL" help="Optional public link (Vercel, Netlify, Render, etc.).">
            <input
              className={inputCls}
              value={demoUrl}
              onChange={(e) => setDemoUrl(e.target.value)}
              placeholder="https://your-project.vercel.app"
            />
          </Field>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Demo / pitch video URL" help="Optional YouTube, Loom, or Drive video link.">
            <input
              className={inputCls}
              value={videoUrl}
              onChange={(e) => setVideoUrl(e.target.value)}
              placeholder="https://youtu.be/..."
            />
          </Field>
          <Field label="Slides / documentation URL" help="Optional Google Slides, Figma, or PDF link.">
            <input
              className={inputCls}
              value={slidesUrl}
              onChange={(e) => setSlidesUrl(e.target.value)}
              placeholder="https://docs.google.com/presentation/..."
            />
          </Field>
        </div>

        <Field label="Tech stack tags" help="Comma-separated technologies (e.g. Next.js, Supabase, Python, TensorFlow).">
          <input
            className={inputCls}
            value={techInput}
            onChange={(e) => setTechInput(e.target.value)}
            placeholder="Next.js, TypeScript, Tailwind CSS, Supabase"
          />
        </Field>

        {/* Automated Pre-Evaluation Check Preview */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
          <div className="flex items-center gap-2 text-xs text-slate-700">
            <ShieldCheck size={16} className="text-indigo-600" />
            <span>Test repository visibility, README, commit activity &amp; links now.</span>
          </div>
          <Button type="button" variant="secondary" onClick={() => void runCheck()} disabled={checking || saving}>
            <RefreshCw size={14} className={checking ? "animate-spin" : ""} />
            {checking ? "Running checks…" : "Run Pre-Evaluation Check"}
          </Button>
        </div>

        {report && <CheckReportCard report={report} compact />}

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" disabled={saving || checking}>
            <Upload size={15} />
            {saving ? "Checking & Submitting…" : existing ? "Re-check & Update Submission" : "Run Check & Submit Project"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
