"use client";
import { use, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle, AlertTriangle, CalendarDays, CheckCircle2, Clock, CreditCard, ExternalLink,
  FileText, Gavel, GitBranch, Globe, LogOut, Pencil, Play, QrCode, RefreshCw, ShieldCheck,
  Ticket, Upload, User, Users, XCircle,
} from "lucide-react";
import { PublicSiteLoader } from "@/components/site/PublicSiteLoader";
import { QrTicketModal } from "@/components/site/QrTicketModal";
import { SubmissionModal } from "@/components/site/SubmissionModal";
import { CheckReportCard } from "@/components/site/CheckReportCard";
import { SLink } from "@/components/site/ctx";
import { getMyRegistrations, getMySubmissions, getPortalSession, logout, updateParticipantProfile } from "@/lib/api";
import { useAuthUser, useMounted } from "@/lib/store";
import type { CheckLevel, PortalSession, ProjectSubmission, Registration, Snapshot } from "@/lib/types";
import { Button, Field, inputCls, Modal, Spinner, useRun } from "@/components/ui";
import { cn, fmtDate } from "@/lib/utils";

const STATUS_STYLE = {
  verified: { label: "Verified", cls: "bg-emerald-100 text-emerald-700 border-emerald-200", icon: CheckCircle2 },
  pending: { label: "Pending Verification", cls: "bg-amber-100 text-amber-800 border-amber-200", icon: Clock },
  rejected: { label: "Rejected", cls: "bg-red-100 text-red-700 border-red-200", icon: AlertCircle },
} as const;

const CHECK_BADGE: Record<CheckLevel, { label: string; cls: string; icon: typeof CheckCircle2 }> = {
  pass: { label: "Check Passed", cls: "bg-emerald-100 text-emerald-700 border-emerald-200", icon: CheckCircle2 },
  warn: { label: "Check Warning", cls: "bg-amber-100 text-amber-800 border-amber-200", icon: AlertTriangle },
  fail: { label: "Check Issues", cls: "bg-red-100 text-red-700 border-red-200", icon: XCircle },
};

function ParticipantPortalBody({ slug, snapshot }: { slug: string; snapshot: Snapshot }) {
  const router = useRouter();
  const mounted = useMounted();
  const authUser = useAuthUser();
  const run = useRun();

  const [session, setSession] = useState<PortalSession | null>(null);
  const [registrations, setRegistrations] = useState<Registration[]>([]);
  const [submissions, setSubmissions] = useState<ProjectSubmission[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // QR Ticket Modal
  const [activeTicket, setActiveTicket] = useState<Registration | null>(null);

  // Project Submission Modal & Check Report Viewer Modal
  const [subTarget, setSubTarget] = useState<Registration | null>(null);
  const [viewReportSub, setViewReportSub] = useState<ProjectSubmission | null>(null);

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
      setSubmissions([]);
      setLoading(false);
      return;
    }
    if (isManual) setRefreshing(true);
    else setLoading(true);
    try {
      const [sess, regs, subs] = await Promise.all([
        getPortalSession(slug),
        getMyRegistrations(slug).catch(() => [] as Registration[]),
        getMySubmissions(slug).catch(() => [] as ProjectSubmission[]),
      ]);
      setSession(sess);
      setRegistrations(regs);
      setSubmissions(subs);
    } catch {
      setSession(null);
      setRegistrations([]);
      setSubmissions([]);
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
    try {
      const updated = await run(
        () => updateParticipantProfile(slug, { name: pName, phone: pPhone, institution: pInstitution, studentId: pStudentId }),
        "Profile updated.",
      );
      if (updated) {
        setSession((prev) => (prev ? { ...prev, isParticipant: true, participant: updated } : prev));
        setEditOpen(false);
      }
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleSignOut() {
    await logout();
    router.replace(`/o/${slug}/login`);
  }

  function handleSubmissionSaved(saved: ProjectSubmission) {
    setSubmissions((prev) => {
      const idx = prev.findIndex((s) => s.registrationId === saved.registrationId);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = saved;
        return next;
      }
      return [saved, ...prev];
    });
  }

  if (!mounted || loading) {
    return (
      <div className="flex min-h-[55vh] items-center justify-center">
        <Spinner />
      </div>
    );
  }

  if (!authUser || !session) {
    return (
      <div className="mx-auto max-w-lg rounded-site border border-site-fg/10 bg-site-surface p-8 text-center">
        <User size={36} className="mx-auto text-site-primary" />
        <h1 className="mt-3 font-heading text-2xl font-bold text-site-fg">Sign in to Participant Portal</h1>
        <p className="mt-2 text-sm text-site-muted">
          Track your registrations, verify payment status, unlock your QR entry ticket, and submit your project for{" "}
          <strong>{snapshot.site.branding.orgName}</strong>.
        </p>
        <SLink
          href="/login"
          className="mt-5 inline-flex items-center gap-2 rounded-site bg-site-primary px-5 py-2.5 text-sm font-bold text-site-ink hover:opacity-90"
        >
          Sign in / Create account
        </SLink>
      </div>
    );
  }

  const displayName = session.participant?.name || session.staffName || session.email.split("@")[0];
  const openEvents = snapshot.events.filter((e) => e.registrationOpen);
  const verifiedCount = registrations.filter((r) => r.status === "verified").length;
  const pendingCount = registrations.filter((r) => r.status === "pending").length;
  const eventById = (id: string) => snapshot.events.find((e) => e.id === id);
  const subByRegId = (regId: string) => submissions.find((s) => s.registrationId === regId);

  return (
    <div className="space-y-6">
      {/* Header Card */}
      <div className="flex flex-wrap items-start justify-between gap-4 rounded-site border border-site-fg/10 bg-site-surface p-6">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-site-primary/15 px-3 py-1 text-xs font-semibold text-site-primary">
            <User size={13} /> Participant Portal
          </span>
          <h1 className="mt-2 font-heading text-2xl font-bold text-site-fg">{displayName}</h1>
          <p className="text-sm text-site-muted">
            {session.email}
            {session.participant?.institution ? ` · ${session.participant.institution}` : ""}
            {session.participant?.studentId ? ` · ID ${session.participant.studentId}` : ""}
            {session.participant?.phone ? ` · ${session.participant.phone}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openProfileModal}
            className="inline-flex items-center gap-1.5 rounded-site border border-site-fg/20 px-3.5 py-2 text-xs font-semibold text-site-fg hover:bg-site-fg/5"
          >
            <Pencil size={13} /> Edit profile
          </button>
          {session.staffRole && (
            <SLink
              href={session.staffRole === "judge" ? "/judge" : "/login"}
              className="inline-flex items-center gap-1.5 rounded-site border border-site-primary/30 bg-site-primary/10 px-3.5 py-2 text-xs font-semibold text-site-primary hover:opacity-90"
            >
              <Gavel size={14} /> Open {session.staffRole} view
            </SLink>
          )}
          <button
            type="button"
            onClick={handleSignOut}
            className="inline-flex items-center gap-1.5 rounded-site border border-site-fg/20 px-3.5 py-2 text-xs font-semibold text-site-fg hover:bg-site-fg/5"
          >
            <LogOut size={14} /> Sign out
          </button>
        </div>
      </div>

      {/* Quick KPI Row */}
      <div className="grid gap-3 sm:grid-cols-4">
        <div className="rounded-site border border-site-fg/10 bg-site-surface p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-site-muted">My Registrations</p>
          <p className="mt-1 font-heading text-2xl font-bold text-site-fg">{registrations.length}</p>
        </div>
        <div className="rounded-site border border-site-fg/10 bg-site-surface p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-site-muted">Verified Tickets</p>
          <p className="mt-1 font-heading text-2xl font-bold text-emerald-600">{verifiedCount}</p>
        </div>
        <div className="rounded-site border border-site-fg/10 bg-site-surface p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-site-muted">Pending Verification</p>
          <p className="mt-1 font-heading text-2xl font-bold text-amber-600">{pendingCount}</p>
        </div>
        <div className="rounded-site border border-site-fg/10 bg-site-surface p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-site-muted">Projects Submitted</p>
          <p className="mt-1 font-heading text-2xl font-bold text-site-primary">{submissions.length}</p>
        </div>
      </div>

      {/* My Registrations, QR Ticket Passes & Project Submissions */}
      <div className="rounded-site border border-site-fg/10 bg-site-surface p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Ticket size={20} className="text-site-primary" />
            <div>
              <h2 className="font-heading text-lg font-bold text-site-fg">My Registrations, QR Passes &amp; Submissions</h2>
              <p className="text-xs text-site-muted">
                Matched automatically for <span className="font-medium text-site-fg">{session.email}</span>. Verified teams unlock their QR entry pass and project submission portal.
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
              Register for any open event below using <strong>{session.email}</strong> and your team status, QR pass &amp; submission actions will appear right here.
            </p>
          </div>
        ) : (
          <div className="mt-5 space-y-4">
            {registrations.map((reg) => {
              const st = STATUS_STYLE[reg.status] ?? STATUS_STYLE.pending;
              const StIcon = st.icon;
              const ev = eventById(reg.eventId);
              const sub = subByRegId(reg.id);
              const chk = sub ? (CHECK_BADGE[sub.checkStatus] ?? CHECK_BADGE.warn) : null;
              const ChkIcon = chk?.icon;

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
                        <>
                          <button
                            type="button"
                            onClick={() => setActiveTicket(reg)}
                            className="inline-flex items-center gap-1.5 rounded-site bg-site-primary px-3.5 py-2 text-xs font-bold text-site-ink shadow-sm transition hover:opacity-90"
                          >
                            <QrCode size={14} /> View QR Pass
                          </button>
                          <button
                            type="button"
                            onClick={() => setSubTarget(reg)}
                            className="inline-flex items-center gap-1.5 rounded-site border border-site-primary/40 bg-site-primary/10 px-3.5 py-2 text-xs font-bold text-site-primary transition hover:opacity-90"
                          >
                            <Upload size={14} /> {sub ? `Edit Project (Rev #${sub.revision})` : "Submit Project"}
                          </button>
                        </>
                      ) : reg.status === "pending" ? (
                        <span className="inline-flex items-center gap-1.5 rounded-site border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800">
                          <Clock size={13} /> QR Pass &amp; Project Submission unlock after verification
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 rounded-site border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-700">
                          <AlertCircle size={13} /> Payment rejected — contact organizer
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Submitted Project Summary Banner (if submitted) */}
                  {sub && chk && ChkIcon && (
                    <div className="mt-4 rounded-site border border-site-primary/20 bg-site-surface p-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-bold uppercase tracking-wide text-site-primary">Submitted Project</span>
                            <span className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold", chk.cls)}>
                              <ChkIcon size={11} /> {chk.label} · {sub.checkScore}/100
                            </span>
                            {sub.status === "flagged" && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-semibold text-red-700">
                                Flagged by organizer — please update
                              </span>
                            )}
                          </div>
                          <p className="mt-1 font-heading text-sm font-bold text-site-fg">
                            {sub.title}
                            {sub.tagline ? <span className="font-normal text-site-muted"> — {sub.tagline}</span> : null}
                          </p>
                          <div className="mt-2 flex flex-wrap items-center gap-3 text-xs">
                            {sub.repoUrl && (
                              <a href={sub.repoUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-site-primary hover:underline">
                                <GitBranch size={12} /> Repository <ExternalLink size={11} />
                              </a>
                            )}
                            {sub.demoUrl && (
                              <a href={sub.demoUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-site-primary hover:underline">
                                <Globe size={12} /> Live Demo <ExternalLink size={11} />
                              </a>
                            )}
                            {sub.videoUrl && (
                              <a href={sub.videoUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-site-primary hover:underline">
                                <Play size={12} /> Video <ExternalLink size={11} />
                              </a>
                            )}
                            {sub.slidesUrl && (
                              <a href={sub.slidesUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-site-primary hover:underline">
                                <FileText size={12} /> Slides <ExternalLink size={11} />
                              </a>
                            )}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => setViewReportSub(sub)}
                          className="inline-flex shrink-0 items-center gap-1.5 rounded-site border border-site-fg/20 px-3 py-1.5 text-xs font-semibold text-site-fg hover:bg-site-fg/5"
                        >
                          <ShieldCheck size={14} className="text-site-primary" /> View Check Report
                        </button>
                      </div>
                    </div>
                  )}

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

      {/* Upcoming Portal Module (Step 4) */}
      <div className="rounded-site border border-site-fg/10 bg-site-surface p-5">
        <div className="flex items-center gap-2 text-site-primary">
          <Users size={18} />
          <h3 className="font-heading text-base font-bold text-site-fg">Smart Team Matching</h3>
        </div>
        <p className="mt-1.5 text-sm text-site-muted">
          Opt in with your skills and send/accept teammate proposals for competitions. (Coming in Step 4)
        </p>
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

      {/* Project Submission Modal */}
      <SubmissionModal
        open={!!subTarget}
        onClose={() => setSubTarget(null)}
        slug={slug}
        registration={subTarget}
        existing={subTarget ? subByRegId(subTarget.id) : undefined}
        onSaved={handleSubmissionSaved}
      />

      {/* Pre-Evaluation Check Report Viewer Modal */}
      <Modal
        open={!!viewReportSub}
        onClose={() => setViewReportSub(null)}
        title={viewReportSub ? `${viewReportSub.title} · Pre-Evaluation Report` : ""}
        wide
      >
        {viewReportSub && (
          <div className="space-y-4">
            <div className="text-xs text-slate-600">
              Team <strong>{viewReportSub.teamName}</strong> · Event <strong>{viewReportSub.eventTitle}</strong> · Revision #{viewReportSub.revision} · Updated {fmtDate(viewReportSub.updatedAt)}
            </div>
            <CheckReportCard report={viewReportSub.checkReport} />
            {viewReportSub.summary && (
              <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs text-slate-700">
                <p className="font-semibold text-slate-900">Submitted Summary</p>
                <p className="mt-1 whitespace-pre-wrap">{viewReportSub.summary}</p>
              </div>
            )}
          </div>
        )}
      </Modal>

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
