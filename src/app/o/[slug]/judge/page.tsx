"use client";
import { use, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CalendarDays, ClipboardCheck, Gavel, Lock, LogOut, ShieldAlert, ShieldCheck } from "lucide-react";
import { PublicSiteLoader } from "@/components/site/PublicSiteLoader";
import { SLink } from "@/components/site/ctx";
import { getPortalSession, logout } from "@/lib/api";
import { useAuthUser, useMounted } from "@/lib/store";
import type { PortalSession, Snapshot } from "@/lib/types";
import { Spinner } from "@/components/ui";

function JudgeConsoleBody({ slug, snapshot }: { slug: string; snapshot: Snapshot }) {
  const router = useRouter();
  const mounted = useMounted();
  const authUser = useAuthUser();
  const [session, setSession] = useState<PortalSession | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!mounted) return;
    if (!authUser) {
      setSession(null);
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    void getPortalSession(slug)
      .then((res) => { if (active) setSession(res); })
      .catch(() => { if (active) setSession(null); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [mounted, authUser, slug]);

  if (!mounted || loading) return <Spinner />;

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

  if (!session.staffRole) {
    return (
      <div className="mx-auto max-w-lg rounded-site border border-red-300 bg-site-surface p-8 text-center shadow-lg">
        <ShieldAlert size={36} className="mx-auto text-red-500" />
        <h1 className="mt-3 font-heading text-2xl font-bold text-site-fg">Judge Access Required</h1>
        <p className="mt-2 text-sm text-site-muted">
          You are currently signed in as <strong>{session.email}</strong>, which does not have an invited Judge or Staff role for{" "}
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

  const assignedEvents =
    session.assignedEvents.length === 0
      ? snapshot.events
      : snapshot.events.filter((e) => session.assignedEvents.includes(e.id));

  return (
    <div className="space-y-6">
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
          {session.staffRole === "owner" && (
            <Link href="/dashboard" className="rounded-site bg-site-primary px-4 py-2 text-sm font-semibold text-site-ink hover:opacity-90">
              Owner Dashboard
            </Link>
          )}
          <button
            onClick={async () => { await logout(); router.replace(`/o/${slug}`); }}
            className="inline-flex items-center gap-1.5 rounded-site border border-site-fg/20 px-4 py-2 text-sm font-semibold text-site-fg hover:bg-site-fg/5"
          >
            <LogOut size={15} /> Sign out
          </button>
        </div>
      </div>

      {/* Assigned Events */}
      <div className="rounded-site border border-site-fg/10 bg-site-surface p-6">
        <div className="flex items-center gap-2">
          <CalendarDays size={18} className="text-site-primary" />
          <h2 className="font-heading text-lg font-bold text-site-fg">
            Assigned Events ({assignedEvents.length})
          </h2>
        </div>
        {assignedEvents.length === 0 ? (
          <p className="mt-3 text-sm text-site-muted">No published events assigned yet.</p>
        ) : (
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {assignedEvents.map((ev) => (
              <div key={ev.id} className="rounded-site border border-site-fg/10 bg-site-bg p-4">
                <p className="font-semibold text-site-fg">{ev.title}</p>
                <p className="mt-1 text-xs text-site-muted">{[ev.date, ev.location].filter(Boolean).join(" · ") || "Published event"}</p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Evaluation Workbench Preview (Step 5) */}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-site border border-site-fg/10 bg-site-surface p-5">
          <div className="flex items-center gap-2 text-site-primary">
            <ClipboardCheck size={18} />
            <h3 className="font-heading text-base font-bold text-site-fg">Automated Pre-Evaluation Checks</h3>
          </div>
          <p className="mt-2 text-sm text-site-muted">
            Inspect repository readiness, live demo links, and duplicate repo alerts before grading. (Step 3 &amp; Step 5)
          </p>
        </div>
        <div className="rounded-site border border-site-fg/10 bg-site-surface p-5">
          <div className="flex items-center gap-2 text-site-primary">
            <Lock size={18} />
            <h3 className="font-heading text-base font-bold text-site-fg">Rubric Scoring &amp; Score Lock</h3>
          </div>
          <p className="mt-2 text-sm text-site-muted">
            Score assigned team projects across weighted criteria and lock final evaluations for leaderboard publishing. (Step 5)
          </p>
        </div>
      </div>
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
