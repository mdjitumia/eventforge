"use client";
import { use, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { LogOut, QrCode, RefreshCw, ShieldAlert, ShieldCheck } from "lucide-react";
import { PublicSiteLoader } from "@/components/site/PublicSiteLoader";
import { SLink } from "@/components/site/ctx";
import { QrCheckInConsole } from "@/components/panel/QrCheckInConsole";
import { getVolunteerCheckinData, logout } from "@/lib/api";
import { useAuthUser, useMounted } from "@/lib/store";
import type { Registration, Snapshot } from "@/lib/types";
import { Spinner } from "@/components/ui";

function VolunteerCheckInBody({ slug, snapshot }: { slug: string; snapshot: Snapshot }) {
  const router = useRouter();
  const mounted = useMounted();
  const authUser = useAuthUser();
  const [orgId, setOrgId] = useState<string>("");
  const [role, setRole] = useState<string>("");
  const [registrations, setRegistrations] = useState<Registration[]>([]);
  const [loading, setLoading] = useState(true);
  const [denied, setDenied] = useState(false);

  const load = useCallback(async () => {
    if (!authUser) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setDenied(false);
    try {
      const data = await getVolunteerCheckinData(slug);
      setOrgId(data.orgId);
      setRole(data.role);
      setRegistrations(data.registrations);
    } catch {
      setDenied(true);
    } finally {
      setLoading(false);
    }
  }, [authUser, slug]);

  useEffect(() => {
    if (!mounted) return;
    void load();
  }, [mounted, load]);

  if (!mounted || loading) return <div className="flex min-h-[50vh] items-center justify-center"><Spinner /></div>;

  if (!authUser) {
    return (
      <div className="mx-auto max-w-lg rounded-site border border-site-fg/10 bg-site-surface p-8 text-center shadow-lg">
        <QrCode size={36} className="mx-auto text-site-primary" />
        <h1 className="mt-3 font-heading text-2xl font-bold text-site-fg">Venue Check-In Desk</h1>
        <p className="mt-2 text-sm text-site-muted">
          Sign in with your invited Volunteer, Organizer, or Owner email to scan QR entry tickets.
        </p>
        <div className="mt-6">
          <SLink href="/login?tab=judge" className="inline-block rounded-site bg-site-primary px-6 py-2.5 text-sm font-bold text-site-ink">
            Staff / Volunteer Sign In
          </SLink>
        </div>
      </div>
    );
  }

  if (denied || !orgId) {
    return (
      <div className="mx-auto max-w-lg rounded-site border border-red-300 bg-site-surface p-8 text-center shadow-lg">
        <ShieldAlert size={36} className="mx-auto text-red-500" />
        <h1 className="mt-3 font-heading text-2xl font-bold text-site-fg">Volunteer or Staff Access Required</h1>
        <p className="mt-2 text-sm text-site-muted">
          Only invited Volunteers, Organizers, or the Organization Owner for <strong>{snapshot.site.branding.orgName}</strong> can access the check-in desk.
        </p>
        <div className="mt-6 flex justify-center gap-2">
          <SLink href="/portal" className="rounded-site bg-site-primary px-5 py-2.5 text-sm font-bold text-site-ink">Participant Portal</SLink>
          <button
            onClick={async () => { await logout(); router.replace(`/o/${slug}/login?tab=judge`); }}
            className="rounded-site border border-site-fg/20 px-5 py-2.5 text-sm font-semibold text-site-fg"
          >
            Switch account
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-site border border-site-fg/10 bg-site-surface p-5">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-site-primary/15 px-3 py-1 text-xs font-bold capitalize text-site-primary">
            <ShieldCheck size={14} /> Check-In Desk · {role}
          </span>
          <h1 className="mt-2 font-heading text-2xl font-bold text-site-fg">{snapshot.site.branding.orgName}</h1>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5 rounded-site border border-site-fg/20 px-3.5 py-2 text-xs font-semibold text-site-fg hover:bg-site-fg/5"
          >
            <RefreshCw size={14} /> Refresh
          </button>
          <button
            onClick={async () => { await logout(); router.replace(`/o/${slug}`); }}
            className="inline-flex items-center gap-1.5 rounded-site border border-site-fg/20 px-3.5 py-2 text-xs font-semibold text-site-fg hover:bg-site-fg/5"
          >
            <LogOut size={14} /> Sign out
          </button>
        </div>
      </div>

      <QrCheckInConsole
        orgId={orgId}
        slug={slug}
        events={snapshot.events}
        registrations={registrations}
        canUndo={role === "owner" || role === "organizer"}
        onRegistrationUpdated={(regId, checkedInAt, checkedInBy) => {
          setRegistrations((prev) =>
            prev.map((r) => (r.id === regId ? { ...r, checkedInAt, checkedInBy } : r)),
          );
        }}
      />
    </div>
  );
}

export default function OrgVolunteerCheckInPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  return (
    <PublicSiteLoader slug={slug}>
      {(snap) => (
        <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
          <VolunteerCheckInBody slug={slug} snapshot={snap} />
        </div>
      )}
    </PublicSiteLoader>
  );
}
