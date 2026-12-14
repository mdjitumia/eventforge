"use client";
import { use, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle, CalendarDays, CheckCircle2, Clock, CreditCard, Gavel, LogOut,
  Pencil, QrCode, RefreshCw, Ticket, Upload, User, Users,
} from "lucide-react";
import { PublicSiteLoader } from "@/components/site/PublicSiteLoader";
import { QrTicketModal } from "@/components/site/QrTicketModal";
import { SLink } from "@/components/site/ctx";
import { getMyRegistrations, getPortalSession, logout, updateParticipantProfile } from "@/lib/api";
import { useAuthUser, useMounted } from "@/lib/store";
import type { PortalSession, Registration, Snapshot } from "@/lib/types";
import { Button, Field, inputCls, Modal, Spinner, useRun } from "@/components/ui";
import { cn, fmtDate } from "@/lib/utils";

const STATUS_STYLE = {
  verified: { label: "Verified", cls: "bg-emerald-100 text-emerald-700 border-emerald-200", icon: CheckCircle2 },
  pending: { label: "Pending Verification", cls: "bg-amber-100 text-amber-800 border-amber-200", icon: Clock },
  rejected: { label: "Rejected", cls: "bg-red-100 text-red-700 border-red-200", icon: AlertCircle },
} as const;

function ParticipantPortalBody({ slug, snapshot }: { slug: string; snapshot: Snapshot }) {
  const router = useRouter();
  const mounted = useMounted();
  const authUser = useAuthUser();
  const run = useRun();

  const [session, setSession] = useState<PortalSession | null>(null);
  const [registrations, setRegistrations] = useState<Registration[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // QR Ticket Modal
  const [activeTicket, setActiveTicket] = useState<Registration | null>(null);

  // Profile Edit Modal
  const [editOpen, setEditOpen] = useState(false);
  const [pName, setPName] = useState("");
  const [pPhone, setPPhone] = useState("");
  const [pInstitution, setPInstitution] = useState("");
  const [pStudentId, setPStudentId] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);

  const loadAll = useCallback(async (isManual = false) => {
    if (!authUser) {
      setSession(null);
      setRegistrations([]);
      setLoading(false);
      return;
    }
    if (isManual) setRefreshing(true);
    else setLoading(true);
    try {
      const [sess, regs] = await Promise.all([
        getPortalSession(slug),
        getMyRegistrations(slug).catch(() => [] as Registration[]),
      ]);
      setSession(sess);
      setRegistrations(regs);
    } catch {
      setSession(null);
      setRegistrations([]);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [authUser, slug]);

  useEffect(() => {
    if (!mounted) return;
    void loadAll(false);
  }, [mounted, loadAll]);

  function openProfileModal() {
    setPName(session?.participant?.name || session?.staffName || "");
    setPPhone(session?.participant?.phone || "");
    setPInstitution(session?.participant?.institution || "");
    setPStudentId(session?.participant?.studentId || "");
    setEditOpen(true);
  }

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSavingProfile(true);
    const updated = await run(
      () => updateParticipantProfile(slug, { name: pName, phone: pPhone, institution: pInstitution, studentId: pStudentId }),
      "Profile updated."
    );
    setSavingProfile(false);
    if (updated) {
      setSession((prev) => (prev ? { ...prev, participant: updated, isParticipant: true } : prev));
      setEditOpen(false);
    }
  }

  if (!mounted || loading) return <Spinner />;

  if (!authUser || !session) {
    return (
      <div className="mx-auto max-w-lg rounded-site border border-site-fg/10 bg-site-surface p-8 text-center shadow-lg">
        <User size={36} className="mx-auto text-site-primary" />
        <h1 className="mt-3 font-heading text-2xl font-bold text-site-fg">Participant Portal</h1>
        <p className="mt-2 text-sm text-site-muted">
          Sign in or create a participant account to view your registrations, track payment verification, and download your QR ticket pass.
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
  const verifiedCount = registrations.filter((r) => r.status === "verified").length;
  const pendingCount = registrations.filter((r) => r.status === "pending").length;
  const checkedInCount = registrations.filter((r) => !!r.checkedInAt).length;

  const eventById = (id: string) => snapshot.events.find((e) => e.id === id);

  return (
    <div className="space-y-6">
      {/* Profile Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 rounded-site border border-site-fg/10 bg-site-surface p-6 shadow-sm">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-site-primary/15 px-3 py-1 text-xs font-bold text-site-primary">
            <CheckCircle2 size={14} /> Participant Portal
          </span>
          <h1 className="mt-2 font-heading text-2xl font-bold text-site-fg">Welcome, {displayName}</h1>
          <p className="mt-1 text-sm text-site-muted">
            {session.email}
            {session.participant?.phone ? ` · ${session.participant.phone}` : ""}
            {session.participant?.institution ? ` · ${session.participant.institution}` : ""}
            {session.participant?.studentId ? ` · ID: ${session.participant.studentId}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openProfileModal}
            className="inline-flex items-center gap-1.5 rounded-site border border-site-fg/20 px-3.5 py-2 text-sm font-semibold text-site-fg hover:bg-site-fg/5"
          >
            <Pencil size={14} /> Edit Profile
          </button>
          {session.staffRole && (
            <SLink
              href="/judge"
              className="inline-flex items-center gap-1.5 rounded-site bg-site-primary px-4 py-2 text-sm font-semibold text-site-ink hover:opacity-90"
            >
              <Gavel size={15} /> Judge Console
            </SLink>
          )}
          <button
            type="button"
            onClick={async () => { await logout(); router.replace(`/o/${slug}`); }}
            className="inline-flex items-center gap-1.5 rounded-site border border-site-fg/20 px-3.5 py-2 text-sm font-semibold text-site-fg hover:bg-site-fg/5"
          >
            <LogOut size={15} /> Sign out
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-site border border-site-fg/10 bg-site-surface p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-site-muted">My Registrations</p>
          <p className="mt-1 font-heading text-2xl font-bold text-site-fg">{registrations.length}</p>
        </div>
        <div className="rounded-site border border-site-fg/10 bg-site-surface p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-site-muted">Verified Passes</p>
          <p className="mt-1 font-heading text-2xl font-bold text-emerald-600">{verifiedCount}</p>
        </div>
        <div className="rounded-site border border-site-fg/10 bg-site-surface p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-site-muted">Pending Payment</p>
          <p className="mt-1 font-heading text-2xl font-bold text-amber-600">{pendingCount}</p>
        </div>
        <div className="rounded-site border border-site-fg/10 bg-site-surface p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-site-muted">Checked In</p>
          <p className="mt-1 font-heading text-2xl font-bold text-site-primary">{checkedInCount}</p>
        </div>
      </div>

      {/* My Registrations & Payment Status + QR Ticket Pass */}
      <div className="rounded-site border border-site-fg/10 bg-site-surface p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Ticket size={20} className="text-site-primary" />
            <div>
              <h2 className="font-heading text-lg font-bold text-site-fg">My Registrations &amp; QR Ticket Passes</h2>
              <p className="text-xs text-site-muted">
                Matched automatically for <span className="font-medium text-site-fg">{session.email}</span>. Verified teams unlock their scannable QR entry pass.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void loadAll(true)}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 rounded-site border border-site-fg/20 px-3 py-1.5 text-xs font-semibold text-site-fg hover:bg-site-fg/5 disabled:opacity-50"
          >
            <RefreshCw size={13} className={cn(refreshing && "animate-spin")} /> Refresh status
          </button>
        </div>

        {registrations.length === 0 ? (
          <div className="mt-5 rounded-site border border-dashed border-site-fg/20 bg-site-bg p-8 text-center">
            <Ticket size={28} className="mx-auto text-site-muted" />
            <p className="mt-2 font-semibold text-site-fg">No event registrations found yet</p>
            <p className="mt-1 text-xs text-site-muted">
              Register for any open event below using <strong>{session.email}</strong> and your team status &amp; QR pass will appear right here.
            </p>
          </div>
        ) : (
          <div className="mt-5 space-y-4">
            {registrations.map((reg) => {
              const st = STATUS_STYLE[reg.status] ?? STATUS_STYLE.pending;
              const StIcon = st.icon;
              const ev = eventById(reg.eventId);
              return (
                <div key={reg.id} className="rounded-site border border-site-fg/10 bg-site-bg p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-heading text-base font-bold text-site-fg">{reg.eventTitle}</h3>
                        <span className={cn("inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold", st.cls)}>
                          <StIcon size={12} /> {st.label}
                        </span>
                        {reg.checkedInAt && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2.5 py-0.5 text-xs font-semibold text-sky-700">
                            <CheckCircle2 size={12} /> Checked In
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-sm font-medium text-site-fg">
                        Team: {reg.teamName}
                        {reg.ticketCode && (
                          <span className="ml-2 rounded bg-site-fg/5 px-2 py-0.5 font-mono text-xs text-site-muted">
                            {reg.ticketCode}
                          </span>
                        )}
                      </p>
                      <p className="mt-1 text-xs text-site-muted">
                        Registered on {fmtDate(reg.createdAt)}
                        {ev?.date ? ` · Event: ${ev.date}` : ""}
                        {ev?.location ? ` · ${ev.location}` : ""}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {reg.status === "verified" ? (
                        <button
                          type="button"
                          onClick={() => setActiveTicket(reg)}
                          className="inline-flex items-center gap-1.5 rounded-site bg-site-primary px-4 py-2 text-xs font-bold text-site-ink shadow-sm transition hover:opacity-90"
                        >
                          <QrCode size={15} /> View QR Ticket Pass
                        </button>
                      ) : reg.status === "pending" ? (
                        <span className="inline-flex items-center gap-1.5 rounded-site border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800">
                          <Clock size={13} /> QR Pass unlocks after payment verification
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 rounded-site border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-700">
                          <AlertCircle size={13} /> Payment rejected — contact organizer
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Team Members + Payment Details */}
                  <div className="mt-4 grid gap-3 border-t border-site-fg/10 pt-3 text-xs sm:grid-cols-2">
                    <div>
                      <p className="mb-1 flex items-center gap-1 font-semibold uppercase tracking-wide text-site-muted">
                        <Users size={12} /> Members ({reg.members.length})
                      </p>
                      <ul className="space-y-0.5 text-site-fg">
                        {reg.members.map((m, idx) => (
                          <li key={idx}>
                            {m.name} <span className="text-site-muted">({m.email})</span>
                            {idx === 0 && <span className="ml-1 font-semibold text-site-primary">· Leader</span>}
                          </li>
                        ))}
                      </ul>
                    </div>
                    <div>
                      <p className="mb-1 flex items-center gap-1 font-semibold uppercase tracking-wide text-site-muted">
                        <CreditCard size={12} /> Payment Details
                      </p>
                      {reg.amount > 0 ? (
                        <p className="text-site-fg">
                          Fee: <strong>৳{reg.amount}</strong> · Method: <span className="uppercase">{reg.paymentMethod || "-"}</span>
                          <br />
                          Sender: {reg.senderNumber || "-"} · Txn ID: <span className="font-mono">{reg.txnId || "-"}</span>
                        </p>
                      ) : (
                        <p className="text-site-fg">Free event (no payment required)</p>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Upcoming Portal Modules (Steps 3 & 4) */}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-site border border-site-fg/10 bg-site-surface p-5">
          <div className="flex items-center gap-2 text-site-primary">
            <Upload size={18} />
            <h3 className="font-heading text-base font-bold text-site-fg">Project Submissions &amp; Checks</h3>
          </div>
          <p className="mt-1.5 text-sm text-site-muted">
            Submit your GitHub repository, live demo, and inspect automated pre-evaluation checks. (Step 3)
          </p>
        </div>
        <div className="rounded-site border border-site-fg/10 bg-site-surface p-5">
          <div className="flex items-center gap-2 text-site-primary">
            <Users size={18} />
            <h3 className="font-heading text-base font-bold text-site-fg">Smart Team Matching</h3>
          </div>
          <p className="mt-1.5 text-sm text-site-muted">
            Opt in with your skills and send/accept teammate proposals for competitions. (Step 4)
          </p>
        </div>
      </div>

      {/* Open Events Quick Register */}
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

      {/* QR Ticket Pass Modal */}
      <QrTicketModal
        open={!!activeTicket}
        onClose={() => setActiveTicket(null)}
        slug={slug}
        orgName={snapshot.site.branding.orgName}
        registration={activeTicket}
        event={activeTicket ? eventById(activeTicket.eventId) : undefined}
      />

      {/* Edit Profile Modal */}
      <Modal open={editOpen} onClose={() => setEditOpen(false)} title="Edit Participant Profile">
        <form onSubmit={saveProfile} className="space-y-4">
          <Field label="Full name">
            <input className={inputCls} value={pName} onChange={(e) => setPName(e.target.value)} required />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Phone">
              <input className={inputCls} value={pPhone} onChange={(e) => setPPhone(e.target.value)} placeholder="01XXXXXXXXX" />
            </Field>
            <Field label="Institution">
              <input className={inputCls} value={pInstitution} onChange={(e) => setPInstitution(e.target.value)} placeholder="University / College" />
            </Field>
          </div>
          <Field label="Student ID">
            <input className={inputCls} value={pStudentId} onChange={(e) => setPStudentId(e.target.value)} placeholder="Optional" />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setEditOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={savingProfile}>{savingProfile ? "Saving…" : "Save profile"}</Button>
          </div>
        </form>
      </Modal>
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
