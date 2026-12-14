"use client";
import { use, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarDays, CheckCircle2, Gavel, LogOut, QrCode, Upload, User, Users } from "lucide-react";
import { PublicSiteLoader } from "@/components/site/PublicSiteLoader";
import { SLink } from "@/components/site/ctx";
import { getPortalSession, logout } from "@/lib/api";
import { useAuthUser, useMounted } from "@/lib/store";
import type { PortalSession, Snapshot } from "@/lib/types";
import { Spinner } from "@/components/ui";

function ParticipantPortalBody({ slug, snapshot }: { slug: string; snapshot: Snapshot }) {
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
        <User size={36} className="mx-auto text-site-primary" />
        <h1 className="mt-3 font-heading text-2xl font-bold text-site-fg">Participant Portal</h1>
        <p className="mt-2 text-sm text-site-muted">
          Sign in or create a participant account to view your registrations, QR ticket passes, project submissions, and team matching.
        </p>
        <div className="mt-6">
          <SLink href="/login" className="inline-block rounded-site bg-site-primary px-6 py-2.5 text-sm font-bold text-site-ink hover:opacity-90">
            Sign in / Create Account
          </SLink>
        </div>
      </div>
    );
  }

  const displayName = session.participant?.name || session.staffName || session.email;
  const openEvents = snapshot.events.filter((e) => e.registrationOpen);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4 rounded-site border border-site-fg/10 bg-site-surface p-6 shadow-sm">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-site-primary/15 px-3 py-1 text-xs font-bold text-site-primary">
            <CheckCircle2 size={14} /> Participant Portal
          </span>
          <h1 className="mt-2 font-heading text-2xl font-bold text-site-fg">Welcome, {displayName}</h1>
          <p className="mt-1 text-sm text-site-muted">
            {session.email}
            {session.participant?.institution ? ` · ${session.participant.institution}` : ""}
            {session.participant?.studentId ? ` · ID: ${session.participant.studentId}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {session.staffRole && (
            <SLink
              href="/judge"
              className="inline-flex items-center gap-1.5 rounded-site bg-site-primary px-4 py-2 text-sm font-semibold text-site-ink hover:opacity-90"
            >
              <Gavel size={15} /> Open Judge Console
            </SLink>
          )}
          <button
            onClick={async () => { await logout(); router.replace(`/o/${slug}`); }}
            className="inline-flex items-center gap-1.5 rounded-site border border-site-fg/20 px-4 py-2 text-sm font-semibold text-site-fg hover:bg-site-fg/5"
          >
            <LogOut size={15} /> Sign out
          </button>
        </div>
      </div>

      {/* Portal Modules Overview (Steps 2-4 ready slots) */}
      <div className="grid gap-4 md:grid-cols-3">
        <div className="rounded-site border border-site-fg/10 bg-site-surface p-5">
          <div className="flex items-center gap-2 text-site-primary">
            <QrCode size={18} />
            <h2 className="font-heading text-base font-bold text-site-fg">Registrations &amp; QR Pass</h2>
          </div>
          <p className="mt-2 text-sm text-site-muted">
            Matched registrations for your email: <strong className="text-site-fg">{session.registrationCount}</strong>
          </p>
          <p className="mt-1 text-xs text-site-muted">Detailed payment status &amp; QR pass view arrives in Step 2.</p>
        </div>

        <div className="rounded-site border border-site-fg/10 bg-site-surface p-5">
          <div className="flex items-center gap-2 text-site-primary">
            <Upload size={18} />
            <h2 className="font-heading text-base font-bold text-site-fg">Project Submissions</h2>
          </div>
          <p className="mt-2 text-sm text-site-muted">
            Submit GitHub repositories, live demos, and review automated pre-evaluation checks.
          </p>
          <p className="mt-1 text-xs text-site-muted">Enabled in Step 3.</p>
        </div>

        <div className="rounded-site border border-site-fg/10 bg-site-surface p-5">
          <div className="flex items-center gap-2 text-site-primary">
            <Users size={18} />
            <h2 className="font-heading text-base font-bold text-site-fg">Smart Team Matching</h2>
          </div>
          <p className="mt-2 text-sm text-site-muted">
            Opt in with your skills and find complementary teammates for team competitions.
          </p>
          <p className="mt-1 text-xs text-site-muted">Enabled in Step 4.</p>
        </div>
      </div>

      {/* Available Events Quick Register */}
      <div className="rounded-site border border-site-fg/10 bg-site-surface p-6">
        <div className="flex items-center gap-2">
          <CalendarDays size={18} className="text-site-primary" />
          <h2 className="font-heading text-lg font-bold text-site-fg">Open Events ({openEvents.length})</h2>
        </div>
        {openEvents.length === 0 ? (
          <p className="mt-3 text-sm text-site-muted">No open events right now.</p>
        ) : (
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {openEvents.map((ev) => (
              <div key={ev.id} className="flex items-center justify-between gap-3 rounded-site border border-site-fg/10 bg-site-bg p-4">
                <div className="min-w-0">
                  <p className="truncate font-semibold text-site-fg">{ev.title}</p>
                  <p className="text-xs text-site-muted">{[ev.date, ev.feeAmount > 0 ? ev.registrationFee : "Free"].filter(Boolean).join(" · ")}</p>
                </div>
                <SLink href={`/register/${ev.slug}`} className="shrink-0 rounded-site bg-site-primary px-3.5 py-2 text-xs font-bold text-site-ink hover:opacity-90">
                  Register
                </SLink>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export default function OrgParticipantPortalPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  return (
    <PublicSiteLoader slug={slug}>
      {(snap) => (
        <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
          <ParticipantPortalBody slug={slug} snapshot={snap} />
        </div>
      )}
    </PublicSiteLoader>
  );
}
