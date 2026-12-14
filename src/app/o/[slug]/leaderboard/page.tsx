"use client";
import { use, useEffect, useState } from "react";
import {
  Award, CheckCircle2, ExternalLink, GitBranch, Globe, Medal, ShieldCheck, Trophy,
} from "lucide-react";
import { PublicSiteLoader } from "@/components/site/PublicSiteLoader";
import { SLink } from "@/components/site/ctx";
import { getPublicLeaderboard } from "@/lib/api";
import type { PublishedResult, Snapshot } from "@/lib/types";
import { Spinner } from "@/components/ui";
import { cn, fmtDate } from "@/lib/utils";

const PODIUM_STYLES = [
  {
    ring: "border-amber-400/70 bg-gradient-to-b from-amber-50/90 to-site-surface dark:from-amber-950/30",
    badge: "bg-amber-400 text-amber-950",
    icon: Trophy,
  },
  {
    ring: "border-slate-300/80 bg-gradient-to-b from-slate-100/80 to-site-surface dark:from-slate-800/30",
    badge: "bg-slate-300 text-slate-900",
    icon: Medal,
  },
  {
    ring: "border-orange-300/70 bg-gradient-to-b from-orange-50/80 to-site-surface dark:from-orange-950/30",
    badge: "bg-orange-300 text-orange-950",
    icon: Award,
  },
];

function LeaderboardBody({ slug, snapshot }: { slug: string; snapshot: Snapshot }) {
  const [results, setResults] = useState<PublishedResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeEventId, setActiveEventId] = useState<string>("");

  useEffect(() => {
    let active = true;
    setLoading(true);
    void getPublicLeaderboard(slug)
      .then((list) => {
        if (!active) return;
        setResults(list);
        if (list.length > 0) setActiveEventId(list[0].eventId);
      })
      .catch(() => { if (active) setResults([]); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [slug]);

  if (loading) {
    return (
      <div className="flex min-h-[55vh] items-center justify-center">
        <Spinner />
      </div>
    );
  }

  const current = results.find((r) => r.eventId === activeEventId) ?? results[0];

  return (
    <div className="space-y-8">
      {/* Hero Banner */}
      <div className="rounded-site border border-site-fg/10 bg-site-surface p-8 text-center shadow-sm">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-site-primary/15 px-3.5 py-1 text-xs font-bold uppercase tracking-wide text-site-primary">
          <Trophy size={14} /> Official Results &amp; Leaderboard
        </span>
        <h1 className="mt-3 font-heading text-3xl font-extrabold text-site-fg sm:text-4xl">
          {snapshot.site.branding.orgName} Standings
        </h1>
        <p className="mx-auto mt-2 max-w-2xl text-sm text-site-muted">
          Verified judge evaluations approved and published by the event organizers.
        </p>

        {results.length > 1 && (
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            {results.map((r) => (
              <button
                key={r.eventId}
                type="button"
                onClick={() => setActiveEventId(r.eventId)}
                className={cn(
                  "rounded-site px-4 py-2 text-xs font-bold transition",
                  r.eventId === current?.eventId
                    ? "bg-site-primary text-site-ink shadow-sm"
                    : "border border-site-fg/20 text-site-fg hover:bg-site-fg/5",
                )}
              >
                {r.eventTitle} ({r.rankings.length})
              </button>
            ))}
          </div>
        )}
      </div>

      {!current ? (
        <div className="rounded-site border border-dashed border-site-fg/20 bg-site-surface p-12 text-center">
          <Trophy size={40} className="mx-auto text-site-muted" />
          <h2 className="mt-3 font-heading text-xl font-bold text-site-fg">Results Coming Soon</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-site-muted">
            Official leaderboards haven’t been published yet. Once judges finalize evaluations and organizers approve the standings, winners will appear right here.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-2.5">
            <SLink href="/" className="rounded-site bg-site-primary px-5 py-2.5 text-sm font-bold text-site-ink hover:opacity-90">
              Back to Event Site
            </SLink>
            <SLink href="/portal" className="rounded-site border border-site-fg/20 px-5 py-2.5 text-sm font-semibold text-site-fg hover:bg-site-fg/5">
              Participant Portal
            </SLink>
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Event Result Header + Announcement */}
          <div className="rounded-site border border-site-fg/10 bg-site-surface p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-heading text-2xl font-bold text-site-fg">{current.eventTitle}</h2>
                <p className="mt-0.5 text-xs text-site-muted">
                  Published {current.publishedAt ? fmtDate(current.publishedAt) : "officially"} · {current.rankings.length} ranked team{current.rankings.length === 1 ? "" : "s"}
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-700">
                <CheckCircle2 size={13} /> Official Approved Standings
              </span>
            </div>
            {current.announcement && (
              <div className="mt-4 rounded-site border border-site-primary/25 bg-site-primary/10 px-4 py-3 text-sm text-site-fg">
                {current.announcement}
              </div>
            )}
          </div>

          {/* Top 3 Podium Showcase */}
          <div className="grid gap-4 md:grid-cols-3">
            {current.rankings.slice(0, 3).map((entry, idx) => {
              const st = PODIUM_STYLES[idx] ?? PODIUM_STYLES[2];
              const Icon = st.icon;
              return (
                <div
                  key={entry.submissionId || idx}
                  className={cn("flex flex-col justify-between rounded-site border-2 p-6 shadow-sm", st.ring)}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className={cn("inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-extrabold", st.badge)}>
                        <Icon size={13} /> {entry.awardLabel}
                      </span>
                      <span className="font-mono text-xs font-bold text-site-muted">#{entry.rank}</span>
                    </div>

                    <h3 className="mt-4 font-heading text-xl font-extrabold text-site-fg">{entry.teamName}</h3>
                    <p className="mt-0.5 text-sm font-semibold text-site-primary">{entry.projectTitle}</p>
                    {entry.tagline && <p className="mt-1.5 text-xs text-site-muted">{entry.tagline}</p>}

                    {entry.techStack.length > 0 && (
                      <div className="mt-3 flex flex-wrap gap-1">
                        {entry.techStack.slice(0, 5).map((t) => (
                          <span key={t} className="rounded bg-site-fg/10 px-2 py-0.5 text-[10px] font-semibold text-site-fg">
                            {t}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="mt-5 border-t border-site-fg/10 pt-4">
                    <div className="flex items-end justify-between">
                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-site-muted">Final Score</p>
                        <p className="font-mono text-2xl font-extrabold text-site-fg">
                          {entry.avgScore} <span className="text-xs font-normal text-site-muted">/ {entry.maxPossible}</span>
                        </p>
                      </div>
                      <div className="text-right text-[11px] text-site-muted">
                        <p>{entry.judgeCount} judge{entry.judgeCount === 1 ? "" : "s"}</p>
                        <p className="inline-flex items-center gap-1 font-medium text-emerald-600">
                          <ShieldCheck size={11} /> Check {entry.checkScore}/100
                        </p>
                      </div>
                    </div>

                    {(entry.repoUrl || entry.demoUrl) && (
                      <div className="mt-3 flex flex-wrap gap-3 text-xs">
                        {entry.repoUrl && (
                          <a href={entry.repoUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-site-primary hover:underline">
                            <GitBranch size={12} /> Repo <ExternalLink size={10} />
                          </a>
                        )}
                        {entry.demoUrl && (
                          <a href={entry.demoUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-site-primary hover:underline">
                            <Globe size={12} /> Live Demo <ExternalLink size={10} />
                          </a>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Complete Official Standings Table */}
          <div className="overflow-x-auto rounded-site border border-site-fg/10 bg-site-surface">
            <table className="w-full min-w-[680px] text-left text-sm">
              <thead className="border-b border-site-fg/10 bg-site-bg2 text-xs uppercase tracking-wide text-site-muted">
                <tr>
                  <th className="p-3.5">Rank</th>
                  <th className="p-3.5">Team &amp; Project</th>
                  <th className="p-3.5">Links</th>
                  <th className="p-3.5">Pre-Check</th>
                  <th className="p-3.5">Judges</th>
                  <th className="p-3.5 text-right">Official Score</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-site-fg/10">
                {current.rankings.map((entry) => (
                  <tr key={entry.submissionId || entry.rank}>
                    <td className="p-3.5">
                      <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-site-primary/15 font-mono text-xs font-extrabold text-site-primary">
                        #{entry.rank}
                      </span>
                    </td>
                    <td className="p-3.5">
                      <p className="font-bold text-site-fg">{entry.teamName}</p>
                      <p className="text-xs text-site-muted">{entry.projectTitle}</p>
                    </td>
                    <td className="p-3.5">
                      <div className="flex flex-wrap gap-2.5 text-xs">
                        {entry.repoUrl && (
                          <a href={entry.repoUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-site-primary hover:underline">
                            <GitBranch size={12} /> Repo
                          </a>
                        )}
                        {entry.demoUrl && (
                          <a href={entry.demoUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-site-primary hover:underline">
                            <Globe size={12} /> Demo
                          </a>
                        )}
                      </div>
                    </td>
                    <td className="p-3.5 text-xs font-semibold text-site-muted">{entry.checkScore}/100</td>
                    <td className="p-3.5 text-xs text-site-muted">{entry.judgeCount}</td>
                    <td className="p-3.5 text-right font-mono text-base font-extrabold text-site-fg">
                      {entry.avgScore} <span className="text-xs font-normal text-site-muted">/ {entry.maxPossible}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

export default function OrgLeaderboardPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  return (
    <PublicSiteLoader slug={slug}>
      {(snap) => (
        <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
          <LeaderboardBody slug={slug} snapshot={snap} />
        </div>
      )}
    </PublicSiteLoader>
  );
}
