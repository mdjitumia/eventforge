"use client";
import { use, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, CheckCircle2, Gavel, Lock, LogIn, ShieldCheck, UserPlus, Users } from "lucide-react";
import { PublicSiteLoader } from "@/components/site/PublicSiteLoader";
import { SLink } from "@/components/site/ctx";
import {
  activateInvitedJudge,
  checkOrgInvite,
  loginInvitedJudge,
  loginPortalParticipant,
  signupPortalParticipant,
} from "@/lib/api";
import type { JudgeInviteCheck } from "@/lib/types";
import { useRun } from "@/components/ui";
import { cn } from "@/lib/utils";

const inp =
  "w-full rounded-site border border-site-fg/20 bg-site-bg px-3 py-2.5 text-sm text-site-fg placeholder:text-site-muted/60 focus:border-site-primary focus:outline-none focus:ring-2 focus:ring-site-primary/30";

const FieldLbl = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <label className="block">
    <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-site-muted">{label}</span>
    {children}
  </label>
);

function PortalAuthCard({ slug, orgName, preview }: { slug: string; orgName: string; preview: boolean }) {
  const router = useRouter();
  const run = useRun();

  const [roleTab, setRoleTab] = useState<"participant" | "judge">("participant");

  // Participant state
  const [pMode, setPMode] = useState<"login" | "signup">("login");
  const [pName, setPName] = useState("");
  const [pEmail, setPEmail] = useState("");
  const [pPhone, setPPhone] = useState("");
  const [pInstitution, setPInstitution] = useState("");
  const [pStudentId, setPStudentId] = useState("");
  const [pPassword, setPPassword] = useState("");

  // Judge / Staff state (invite-only)
  const [jEmail, setJEmail] = useState("");
  const [jCheck, setJCheck] = useState<JudgeInviteCheck | null>(null);
  const [jMode, setJMode] = useState<"activate" | "login">("activate");
  const [jPassword, setJPassword] = useState("");
  const [jConfirm, setJConfirm] = useState("");
  const [checking, setChecking] = useState(false);

  const [busy, setBusy] = useState(false);

  // Read optional ?tab=judge&email=... query params cleanly
  useEffect(() => {
    if (typeof window === "undefined") return;
    const sp = new URLSearchParams(window.location.search);
    if (sp.get("tab") === "judge") setRoleTab("judge");
    const preEmail = sp.get("email");
    if (preEmail) {
      setJEmail(preEmail);
      if (sp.get("tab") === "judge") {
        void (async () => {
          setChecking(true);
          try {
            const res = await checkOrgInvite(slug, preEmail);
            setJCheck(res);
            if (res.invited) setJMode(res.status === "pending" ? "activate" : "login");
          } catch {
            // ignore prefill lookup error
          } finally {
            setChecking(false);
          }
        })();
      }
    }
  }, [slug]);

  if (preview) {
    return (
      <div className="rounded-site border border-site-fg/10 bg-site-surface p-8 text-center text-site-muted">
        Portal sign-in is disabled in draft preview. Publish your site to test Participant and Judge login.
      </div>
    );
  }

  async function submitParticipant(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const ok = await run(async () => {
      if (pMode === "signup") {
        await signupPortalParticipant(slug, {
          name: pName,
          email: pEmail,
          password: pPassword,
          phone: pPhone,
          institution: pInstitution,
          studentId: pStudentId,
        });
      } else {
        await loginPortalParticipant(slug, pEmail, pPassword);
      }
      return true;
    }, pMode === "signup" ? "Participant account created!" : "Signed in to participant portal.");
    setBusy(false);
    if (ok) router.push(`/o/${slug}/portal`);
  }

  async function verifyJudgeEmail(e: React.FormEvent) {
    e.preventDefault();
    setChecking(true);
    const res = await run(() => checkOrgInvite(slug, jEmail));
    setChecking(false);
    if (res) {
      setJCheck(res);
      if (res.invited) {
        setJMode(res.status === "pending" ? "activate" : "login");
      }
    }
  }

  async function submitJudge(e: React.FormEvent) {
    e.preventDefault();
    if (jMode === "activate" && jPassword !== jConfirm) {
      await run(async () => { throw new Error("Passwords do not match."); });
      return;
    }
    setBusy(true);
    const res = await run(async () => {
      if (jMode === "activate") {
        await activateInvitedJudge(slug, jEmail, jPassword);
        return { role: jCheck?.role ?? "judge" };
      }
      return loginInvitedJudge(slug, jEmail, jPassword);
    }, jMode === "activate" ? "Judge access activated!" : "Signed in to Judge Console.");
    setBusy(false);
    if (res) {
      if (res.role === "owner") {
        router.push("/dashboard");
      } else if (res.role === "volunteer") {
        router.push(`/o/${slug}/checkin`);
      } else {
        router.push(`/o/${slug}/judge`);
      }
    }
  }

  return (
    <div className="mx-auto max-w-lg">
      <div className="rounded-site border border-site-fg/10 bg-site-surface p-6 shadow-lg sm:p-8">
        <div className="text-center">
          <p className="text-xs font-bold uppercase tracking-widest text-site-primary">{orgName}</p>
          <h1 className="mt-1 font-heading text-2xl font-bold text-site-fg">Portal Sign In</h1>
          <p className="mt-1 text-sm text-site-muted">Choose your role to access your portal.</p>
        </div>

        {/* Role Selector Tabs */}
        <div className="mt-6 grid grid-cols-2 gap-2 rounded-site border border-site-fg/10 bg-site-bg p-1">
          <button
            type="button"
            onClick={() => setRoleTab("participant")}
            className={cn(
              "flex items-center justify-center gap-2 rounded-site py-2.5 text-sm font-semibold transition",
              roleTab === "participant"
                ? "bg-site-primary text-site-ink shadow-sm"
                : "text-site-muted hover:text-site-fg"
            )}
          >
            <Users size={16} /> Participant
          </button>
          <button
            type="button"
            onClick={() => setRoleTab("judge")}
            className={cn(
              "flex items-center justify-center gap-2 rounded-site py-2.5 text-sm font-semibold transition",
              roleTab === "judge"
                ? "bg-site-primary text-site-ink shadow-sm"
                : "text-site-muted hover:text-site-fg"
            )}
          >
            <Gavel size={16} /> Judge / Staff
          </button>
        </div>

        {/* PARTICIPANT TAB */}
        {roleTab === "participant" && (
          <div className="mt-6">
            <div className="mb-5 flex items-center justify-between border-b border-site-fg/10 pb-3 text-sm">
              <button
                type="button"
                onClick={() => setPMode("login")}
                className={cn(
                  "flex items-center gap-1.5 font-semibold transition",
                  pMode === "login" ? "text-site-primary" : "text-site-muted hover:text-site-fg"
                )}
              >
                <LogIn size={15} /> Sign in
              </button>
              <button
                type="button"
                onClick={() => setPMode("signup")}
                className={cn(
                  "flex items-center gap-1.5 font-semibold transition",
                  pMode === "signup" ? "text-site-primary" : "text-site-muted hover:text-site-fg"
                )}
              >
                <UserPlus size={15} /> Create participant account
              </button>
            </div>

            <form onSubmit={submitParticipant} className="space-y-4">
              {pMode === "signup" && (
                <FieldLbl label="Full name">
                  <input className={inp} value={pName} onChange={(e) => setPName(e.target.value)} placeholder="e.g. Rahim Ahmed" required />
                </FieldLbl>
              )}

              <FieldLbl label="Email">
                <input className={inp} type="email" value={pEmail} onChange={(e) => setPEmail(e.target.value)} placeholder="you@university.edu" required />
              </FieldLbl>

              {pMode === "signup" && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <FieldLbl label="Phone">
                    <input className={inp} value={pPhone} onChange={(e) => setPPhone(e.target.value)} placeholder="01XXXXXXXXX" />
                  </FieldLbl>
                  <FieldLbl label="Institution">
                    <input className={inp} value={pInstitution} onChange={(e) => setPInstitution(e.target.value)} placeholder="University / College" />
                  </FieldLbl>
                  <FieldLbl label="Student ID (optional)">
                    <input className={inp} value={pStudentId} onChange={(e) => setPStudentId(e.target.value)} placeholder="e.g. 221-35-XXX" />
                  </FieldLbl>
                </div>
              )}

              <div>
                <FieldLbl label={pMode === "signup" ? "Password (min 8 chars)" : "Password"}>
                  <input className={inp} type="password" value={pPassword} onChange={(e) => setPPassword(e.target.value)} minLength={pMode === "signup" ? 8 : undefined} required />
                </FieldLbl>
                {pMode === "login" && (
                  <div className="mt-1.5 text-right">
                    <Link href="/forgot-password" className="text-xs font-medium text-site-primary hover:underline">Forgot password?</Link>
                  </div>
                )}
              </div>

              <button
                disabled={busy}
                className={cn(
                  "w-full rounded-site bg-site-primary py-3 text-sm font-bold text-site-ink transition hover:opacity-90",
                  busy && "opacity-60"
                )}
              >
                {busy
                  ? pMode === "signup" ? "Creating account…" : "Signing in…"
                  : pMode === "signup" ? "Create Participant Account" : "Sign In as Participant"}
              </button>
            </form>
          </div>
        )}

        {/* JUDGE / STAFF TAB (INVITE-ONLY) */}
        {roleTab === "judge" && (
          <div className="mt-6 space-y-4">
            <div className="flex items-start gap-2.5 rounded-site border border-site-fg/10 bg-site-bg p-3.5 text-xs text-site-muted">
              <ShieldCheck size={16} className="mt-0.5 shrink-0 text-site-primary" />
              <p>
                <strong className="text-site-fg">Invite-only access:</strong> Open registration is disabled for judges and staff. Only emails added by the {orgName} owner can activate and sign in here.
              </p>
            </div>

            {!jCheck || !jCheck.invited ? (
              <form onSubmit={verifyJudgeEmail} className="space-y-4">
                <FieldLbl label="Invited Email">
                  <input
                    className={inp}
                    type="email"
                    value={jEmail}
                    onChange={(e) => { setJEmail(e.target.value); setJCheck(null); }}
                    placeholder="judge@university.edu"
                    required
                  />
                </FieldLbl>

                {jCheck && !jCheck.invited && (
                  <div className="flex items-start gap-2.5 rounded-site border border-red-300 bg-red-50 p-3.5 text-xs text-red-700">
                    <AlertCircle size={16} className="mt-0.5 shrink-0" />
                    <div>
                      <p className="font-semibold">Email not authorized</p>
                      <p className="mt-0.5">
                        {jCheck.reason || `This email has not been invited as a Judge or Staff for ${orgName}. Please contact the organization owner.`}
                      </p>
                    </div>
                  </div>
                )}

                <button
                  disabled={checking}
                  className={cn(
                    "w-full rounded-site bg-site-primary py-3 text-sm font-bold text-site-ink transition hover:opacity-90",
                    checking && "opacity-60"
                  )}
                >
                  {checking ? "Verifying invite…" : "Verify Invite & Continue"}
                </button>
              </form>
            ) : (
              <form onSubmit={submitJudge} className="space-y-4">
                <div className="flex items-start justify-between gap-2 rounded-site border border-emerald-300 bg-emerald-50 p-3.5 text-xs text-emerald-800">
                  <div className="flex items-start gap-2">
                    <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-600" />
                    <div>
                      <p className="font-semibold">Invite verified for {jCheck.name}</p>
                      <p className="mt-0.5">
                        {jEmail} · Role: <span className="font-semibold capitalize">{jCheck.role}</span>
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => { setJCheck(null); setJPassword(""); setJConfirm(""); }}
                    className="shrink-0 font-semibold text-emerald-700 underline"
                  >
                    Change
                  </button>
                </div>

                {jCheck.status === "pending" && (
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => setJMode("activate")}
                      className={cn(
                        "rounded-site border px-3 py-2 font-semibold transition",
                        jMode === "activate"
                          ? "border-site-primary bg-site-primary/10 text-site-primary"
                          : "border-site-fg/15 text-site-muted"
                      )}
                    >
                      First time? Set password
                    </button>
                    <button
                      type="button"
                      onClick={() => setJMode("login")}
                      className={cn(
                        "rounded-site border px-3 py-2 font-semibold transition",
                        jMode === "login"
                          ? "border-site-primary bg-site-primary/10 text-site-primary"
                          : "border-site-fg/15 text-site-muted"
                      )}
                    >
                      Existing account? Sign in
                    </button>
                  </div>
                )}

                <div>
                  <FieldLbl label={jMode === "activate" ? "Create password (min 8 chars)" : "Password"}>
                    <input
                      className={inp}
                      type="password"
                      value={jPassword}
                      onChange={(e) => setJPassword(e.target.value)}
                      minLength={jMode === "activate" ? 8 : undefined}
                      required
                    />
                  </FieldLbl>
                  {jMode === "login" && (
                    <div className="mt-1.5 text-right">
                      <Link href="/forgot-password" className="text-xs font-medium text-site-primary hover:underline">Forgot password?</Link>
                    </div>
                  )}
                </div>

                {jMode === "activate" && (
                  <FieldLbl label="Confirm password">
                    <input
                      className={inp}
                      type="password"
                      value={jConfirm}
                      onChange={(e) => setJConfirm(e.target.value)}
                      minLength={8}
                      required
                    />
                  </FieldLbl>
                )}

                <button
                  disabled={busy}
                  className={cn(
                    "flex w-full items-center justify-center gap-2 rounded-site bg-site-primary py-3 text-sm font-bold text-site-ink transition hover:opacity-90",
                    busy && "opacity-60"
                  )}
                >
                  <Lock size={15} />
                  {busy
                    ? jMode === "activate" ? "Activating access…" : "Signing in…"
                    : jMode === "activate" ? "Activate & Enter Judge Console" : "Sign In to Judge Console"}
                </button>
              </form>
            )}
          </div>
        )}
      </div>

      <p className="mt-4 text-center text-xs text-site-muted">
        <SLink href="#hero" className="hover:text-site-primary">← Back to {orgName}</SLink>
      </p>
    </div>
  );
}

export default function OrgPortalLoginPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  return (
    <PublicSiteLoader slug={slug}>
      {(snap, preview) => (
        <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16">
          <PortalAuthCard slug={slug} orgName={snap.site.branding.orgName} preview={preview} />
        </div>
      )}
    </PublicSiteLoader>
  );
}
