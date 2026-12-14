"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Check, CheckCircle2, Clock, ExternalLink, GitBranch, Inbox, Mail, Pencil, Plus,
  RefreshCw, Search, Send, Sparkles, Trash2, UserPlus, Users, X,
} from "lucide-react";
import type { AvailabilityMode, OrgEvent, TeamMatchingProfile, TeamMatchingState, TeamProposal } from "@/lib/types";
import {
  deleteMatchingProfile, getTeamMatchingState, respondTeamProposal,
  sendTeamProposal, upsertMatchingProfile,
} from "@/lib/api";
import { computeSmartMatch } from "@/lib/matching";
import { SLink } from "@/components/site/ctx";
import { Button, Field, inputCls, Modal, Spinner, useRun } from "@/components/ui";
import { cn, fmtDate } from "@/lib/utils";

const ROLE_PRESETS = [
  "Frontend Developer",
  "Backend Developer",
  "Full-Stack Developer",
  "AI / ML Engineer",
  "UI / UX Designer",
  "Hardware / Robotics",
  "Pitch & Business Lead",
];

const SKILL_SUGGESTIONS = [
  "React", "Next.js", "TypeScript", "Node.js", "Python", "Supabase",
  "AI/ML", "Arduino/IoT", "Figma", "UI/UX", "Pitching", "Data Science",
];

const AVAIL_LABEL: Record<AvailabilityMode, string> = {
  full: "Full-time on event",
  part: "Part-time / flexible",
  remote: "Remote collaboration",
};

export function TeamMatchingSection({
  slug,
  currentUserId,
  events,
}: {
  slug: string;
  currentUserId: string;
  events: OrgEvent[];
}) {
  const run = useRun();

  const teamEvents = useMemo(() => {
    const multi = events.filter((e) => e.maxMembers > 1 && e.registrationOpen);
    return multi.length > 0 ? multi : events.filter((e) => e.registrationOpen);
  }, [events]);

  const [state, setState] = useState<TeamMatchingState>({ myProfiles: [], pool: [], proposals: [] });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState<"discover" | "profiles" | "proposals">("discover");

  // Discovery filters
  const [selectedEvent, setSelectedEvent] = useState<string>("all");
  const [query, setQuery] = useState("");

  // Opt-in / Edit profile modal
  const [profileOpen, setProfileOpen] = useState(false);
  const [pEventId, setPEventId] = useState("");
  const [pRole, setPRole] = useState("");
  const [pSkills, setPSkills] = useState("");
  const [pLooking, setPLooking] = useState("");
  const [pBio, setPBio] = useState("");
  const [pGithub, setPGithub] = useState("");
  const [pAvail, setPAvail] = useState<AvailabilityMode>("full");
  const [pOpen, setPOpen] = useState(true);
  const [savingProfile, setSavingProfile] = useState(false);

  // Send proposal modal
  const [proposalTarget, setProposalTarget] = useState<TeamMatchingProfile | null>(null);
  const [proposedTeam, setProposedTeam] = useState("");
  const [proposalMsg, setProposalMsg] = useState("");
  const [sendingProposal, setSendingProposal] = useState(false);

  const load = useCallback(async (isManual = false) => {
    if (isManual) setRefreshing(true);
    else setLoading(true);
    try {
      const next = await getTeamMatchingState(slug);
      setState(next);
    } catch {
      setState({ myProfiles: [], pool: [], proposals: [] });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [slug]);

  useEffect(() => {
    void load(false);
  }, [load]);

  const myProfileByEvent = useMemo(() => {
    const m = new Map<string, TeamMatchingProfile>();
    for (const p of state.myProfiles) m.set(p.eventId, p);
    return m;
  }, [state.myProfiles]);

  const eventById = useCallback(
    (id: string) => events.find((e) => e.id === id),
    [events],
  );

  // Incoming pending proposals count (for badge)
  const pendingIncoming = state.proposals.filter(
    (p) => p.receiverUserId === currentUserId && p.status === "pending",
  ).length;
  const acceptedMatches = state.proposals.filter((p) => p.status === "accepted");

  // Ranked candidate pool
  const rankedCandidates = useMemo(() => {
    const q = query.trim().toLowerCase();
    return state.pool
      .filter((c) => selectedEvent === "all" || c.eventId === selectedEvent)
      .filter((c) => {
        if (!q) return true;
        const hay = `${c.displayName} ${c.institution} ${c.roleTitle} ${c.skills.join(" ")} ${c.lookingFor.join(" ")} ${c.bio}`.toLowerCase();
        return hay.includes(q);
      })
      .map((candidate) => {
        const mine = myProfileByEvent.get(candidate.eventId);
        const match = computeSmartMatch(mine, candidate);
        const existingProp = state.proposals.find(
          (pr) =>
            pr.eventId === candidate.eventId &&
            (pr.status === "pending" || pr.status === "accepted") &&
            ((pr.senderUserId === currentUserId && pr.receiverUserId === candidate.userId) ||
              (pr.senderUserId === candidate.userId && pr.receiverUserId === currentUserId)),
        );
        return { candidate, match, existingProp };
      })
      .sort((a, b) => b.match.score - a.match.score);
  }, [state.pool, state.proposals, selectedEvent, query, myProfileByEvent, currentUserId]);

  function openNewProfile(presetEventId?: string) {
    const chosenId =
      presetEventId ||
      (selectedEvent !== "all" ? selectedEvent : teamEvents[0]?.id || events[0]?.id || "");
    const existing = myProfileByEvent.get(chosenId);
    setPEventId(chosenId);
    setPRole(existing?.roleTitle ?? "");
    setPSkills(existing?.skills.join(", ") ?? "");
    setPLooking(existing?.lookingFor.join(", ") ?? "");
    setPBio(existing?.bio ?? "");
    setPGithub(existing?.githubUrl ?? "");
    setPAvail(existing?.availability ?? "full");
    setPOpen(existing?.isOpen ?? true);
    setProfileOpen(true);
  }

  function appendChip(current: string, setter: (v: string) => void, tag: string) {
    const list = current.split(",").map((s) => s.trim()).filter(Boolean);
    if (list.some((s) => s.toLowerCase() === tag.toLowerCase())) return;
    setter([...list, tag].join(", "));
  }

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    const ev = eventById(pEventId);
    setSavingProfile(true);
    try {
      const saved = await run(
        () =>
          upsertMatchingProfile(slug, {
            eventId: pEventId,
            eventTitle: ev?.title ?? pEventId,
            roleTitle: pRole,
            skills: pSkills.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 12),
            lookingFor: pLooking.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 12),
            bio: pBio,
            githubUrl: pGithub,
            availability: pAvail,
            isOpen: pOpen,
          }),
        "Team matching profile saved!",
      );
      if (saved) {
        setState((prev) => {
          const exists = prev.myProfiles.some((x) => x.id === saved.id);
          return {
            ...prev,
            myProfiles: exists
              ? prev.myProfiles.map((x) => (x.id === saved.id ? saved : x))
              : [saved, ...prev.myProfiles],
          };
        });
        setProfileOpen(false);
      }
    } finally {
      setSavingProfile(false);
    }
  }

  async function removeProfile(profile: TeamMatchingProfile) {
    if (!confirm(`Remove your team matching listing for ${profile.eventTitle}?`)) return;
    await run(async () => {
      await deleteMatchingProfile(profile.id);
      setState((prev) => ({
        ...prev,
        myProfiles: prev.myProfiles.filter((p) => p.id !== profile.id),
      }));
    }, "Matching profile removed.");
  }

  async function handleSendProposal(e: React.FormEvent) {
    e.preventDefault();
    if (!proposalTarget) return;
    setSendingProposal(true);
    try {
      const created = await run(
        () =>
          sendTeamProposal(slug, {
            targetProfileId: proposalTarget.id,
            proposedTeamName: proposedTeam,
            message: proposalMsg,
          }),
        `Teammate proposal sent to ${proposalTarget.displayName}!`,
      );
      if (created) {
        setState((prev) => ({ ...prev, proposals: [created, ...prev.proposals] }));
        setProposalTarget(null);
        setProposedTeam("");
        setProposalMsg("");
      }
    } finally {
      setSendingProposal(false);
    }
  }

  async function handleRespond(pr: TeamProposal, action: "accepted" | "declined" | "withdrawn") {
    const msg =
      action === "accepted"
        ? `Proposal accepted! You are now matched with ${pr.senderName}.`
        : action === "declined"
          ? "Proposal declined."
          : "Proposal withdrawn.";
    const updated = await run(() => respondTeamProposal(pr.id, action), msg);
    if (updated) {
      setState((prev) => ({
        ...prev,
        proposals: prev.proposals.map((x) => (x.id === pr.id ? updated : x)),
      }));
    }
  }

  return (
    <div className="rounded-site border border-site-fg/10 bg-site-surface p-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Sparkles size={20} className="text-site-primary" />
          <div>
            <h2 className="font-heading text-lg font-bold text-site-fg">Smart Team Matching</h2>
            <p className="text-xs text-site-muted">
              Opt in with your skills, discover complementary teammates ranked by compatibility score, and send proposals.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => openNewProfile()}
            className="inline-flex items-center gap-1.5 rounded-site bg-site-primary px-3.5 py-2 text-xs font-bold text-site-ink shadow-sm hover:opacity-90"
          >
            <UserPlus size={14} /> {state.myProfiles.length > 0 ? "Opt In / Edit Profile" : "Opt In for Matching"}
          </button>
          <button
            type="button"
            onClick={() => void load(true)}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 rounded-site border border-site-fg/20 px-3 py-2 text-xs font-semibold text-site-fg hover:bg-site-fg/5 disabled:opacity-50"
          >
            <RefreshCw size={13} className={cn(refreshing && "animate-spin")} /> Refresh
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="mt-4 flex flex-wrap gap-2 border-b border-site-fg/10 pb-3 text-xs font-semibold">
        <button
          type="button"
          onClick={() => setTab("discover")}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-site px-3.5 py-1.5 transition",
            tab === "discover"
              ? "bg-site-primary text-site-ink"
              : "border border-site-fg/15 text-site-fg hover:bg-site-fg/5",
          )}
        >
          <Users size={13} /> Find Teammates ({rankedCandidates.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("profiles")}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-site px-3.5 py-1.5 transition",
            tab === "profiles"
              ? "bg-site-primary text-site-ink"
              : "border border-site-fg/15 text-site-fg hover:bg-site-fg/5",
          )}
        >
          <Pencil size={13} /> My Opt-In Profiles ({state.myProfiles.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("proposals")}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-site px-3.5 py-1.5 transition",
            tab === "proposals"
              ? "bg-site-primary text-site-ink"
              : "border border-site-fg/15 text-site-fg hover:bg-site-fg/5",
          )}
        >
          <Inbox size={13} /> Proposals &amp; Matches ({state.proposals.length})
          {pendingIncoming > 0 && (
            <span className="rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
              {pendingIncoming} new
            </span>
          )}
        </button>
      </div>

      {loading ? (
        <div className="flex justify-center py-10"><Spinner /></div>
      ) : tab === "discover" ? (
        <div className="mt-4 space-y-4">
          {/* Opt-in nudge if user has no profile yet */}
          {state.myProfiles.length === 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-site border border-site-primary/30 bg-site-primary/10 px-4 py-3 text-xs">
              <p className="text-site-fg">
                <strong>Tip:</strong> Opt in with your skills and what roles you need to unlock personalized compatibility scores and appear to teammates.
              </p>
              <button
                type="button"
                onClick={() => openNewProfile()}
                className="shrink-0 rounded-site bg-site-primary px-3 py-1.5 font-bold text-site-ink hover:opacity-90"
              >
                Create my profile
              </button>
            </div>
          )}

          {/* Filter bar */}
          <div className="flex flex-wrap gap-2.5">
            <div className="relative min-w-[200px] flex-1">
              <Search size={14} className="absolute left-3 top-3 text-site-muted" />
              <input
                className="w-full rounded-site border border-site-fg/20 bg-site-bg py-2 pl-8 pr-3 text-xs text-site-fg placeholder:text-site-muted/60 focus:border-site-primary focus:outline-none"
                placeholder="Search skills (React, Python, Figma), role, or name..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <select
              className="rounded-site border border-site-fg/20 bg-site-bg px-3 py-2 text-xs text-site-fg focus:border-site-primary focus:outline-none"
              value={selectedEvent}
              onChange={(e) => setSelectedEvent(e.target.value)}
            >
              <option value="all">All events</option>
              {events.map((e) => (
                <option key={e.id} value={e.id}>{e.title}</option>
              ))}
            </select>
          </div>

          {rankedCandidates.length === 0 ? (
            <div className="rounded-site border border-dashed border-site-fg/20 bg-site-bg p-8 text-center">
              <Users size={28} className="mx-auto text-site-muted" />
              <p className="mt-2 font-semibold text-site-fg">No open teammates found yet</p>
              <p className="mt-1 text-xs text-site-muted">
                Opt in yourself so other participants can find you—or try switching the event filter above.
              </p>
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {rankedCandidates.map(({ candidate, match, existingProp }) => (
                <div key={candidate.id} className="flex flex-col justify-between rounded-site border border-site-fg/10 bg-site-bg p-4">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-heading text-sm font-bold text-site-fg">{candidate.displayName}</p>
                        <p className="text-xs text-site-muted">
                          {candidate.roleTitle || "Participant"}
                          {candidate.institution ? ` · ${candidate.institution}` : ""}
                        </p>
                      </div>
                      <span
                        className={cn(
                          "shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold",
                          match.score >= 80
                            ? "bg-emerald-100 text-emerald-700"
                            : match.score >= 60
                              ? "bg-indigo-100 text-indigo-700"
                              : "bg-slate-100 text-slate-700",
                        )}
                      >
                        {match.score}% Match
                      </span>
                    </div>

                    <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="rounded bg-site-primary/10 px-2 py-0.5 font-semibold text-site-primary">
                        {candidate.eventTitle}
                      </span>
                      <span className="rounded bg-site-fg/5 px-2 py-0.5 text-site-muted">
                        {AVAIL_LABEL[candidate.availability]}
                      </span>
                    </div>

                    {match.reasons.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {match.reasons.map((r) => (
                          <span key={r} className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                            <Sparkles size={10} /> {r}
                          </span>
                        ))}
                      </div>
                    )}

                    {candidate.skills.length > 0 && (
                      <div className="mt-3">
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-site-muted">Skills</p>
                        <div className="mt-1 flex flex-wrap gap-1">
                          {candidate.skills.map((sk) => (
                            <span key={sk} className="rounded-md border border-site-fg/15 bg-site-surface px-2 py-0.5 text-[11px] text-site-fg">
                              {sk}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {candidate.lookingFor.length > 0 && (
                      <div className="mt-2">
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-site-muted">Looking for</p>
                        <div className="mt-1 flex flex-wrap gap-1">
                          {candidate.lookingFor.map((lf) => (
                            <span key={lf} className="rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                              {lf}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {candidate.bio && (
                      <p className="mt-2.5 line-clamp-3 text-xs text-site-muted">{candidate.bio}</p>
                    )}
                  </div>

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-site-fg/10 pt-3">
                    {candidate.githubUrl ? (
                      <a
                        href={candidate.githubUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-medium text-site-primary hover:underline"
                      >
                        <GitBranch size={12} /> GitHub / Portfolio <ExternalLink size={10} />
                      </a>
                    ) : (
                      <span className="text-[11px] text-site-muted">Email shared after match</span>
                    )}

                    {existingProp?.status === "accepted" ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-semibold text-emerald-700">
                        <CheckCircle2 size={12} /> Matched!
                      </span>
                    ) : existingProp?.status === "pending" ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-800">
                        <Clock size={12} /> {existingProp.senderUserId === currentUserId ? "Proposal Sent" : "Invited You"}
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setProposalTarget(candidate);
                          setProposedTeam("");
                          setProposalMsg("");
                        }}
                        className="inline-flex items-center gap-1.5 rounded-site bg-site-primary px-3 py-1.5 text-xs font-bold text-site-ink hover:opacity-90"
                      >
                        <Send size={12} /> Propose Team
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : tab === "profiles" ? (
        <div className="mt-4 space-y-3">
          {state.myProfiles.length === 0 ? (
            <div className="rounded-site border border-dashed border-site-fg/20 bg-site-bg p-8 text-center">
              <UserPlus size={28} className="mx-auto text-site-muted" />
              <p className="mt-2 font-semibold text-site-fg">You have not opted into Team Matching yet</p>
              <p className="mt-1 text-xs text-site-muted">
                Create an opt-in profile for any event so teammates with complementary skills can discover and invite you.
              </p>
              <button
                type="button"
                onClick={() => openNewProfile()}
                className="mt-4 inline-flex items-center gap-1.5 rounded-site bg-site-primary px-4 py-2 text-xs font-bold text-site-ink hover:opacity-90"
              >
                <Plus size={14} /> Opt In Now
              </button>
            </div>
          ) : (
            state.myProfiles.map((p) => (
              <div key={p.id} className="rounded-site border border-site-fg/10 bg-site-bg p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-heading text-sm font-bold text-site-fg">{p.eventTitle}</h3>
                      <span
                        className={cn(
                          "rounded-full px-2.5 py-0.5 text-[11px] font-semibold",
                          p.isOpen ? "bg-emerald-100 text-emerald-700" : "bg-slate-200 text-slate-600",
                        )}
                      >
                        {p.isOpen ? "Open to proposals" : "Paused / Hidden"}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-site-muted">
                      {p.roleTitle || "Participant"} · {AVAIL_LABEL[p.availability]}
                    </p>
                    {p.skills.length > 0 && (
                      <p className="mt-2 text-xs text-site-fg">
                        <strong>Skills:</strong> {p.skills.join(", ")}
                      </p>
                    )}
                    {p.lookingFor.length > 0 && (
                      <p className="mt-1 text-xs text-site-fg">
                        <strong>Looking for:</strong> {p.lookingFor.join(", ")}
                      </p>
                    )}
                    {p.bio && <p className="mt-1.5 text-xs text-site-muted">{p.bio}</p>}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openNewProfile(p.eventId)}
                      className="inline-flex items-center gap-1 rounded-site border border-site-fg/20 px-3 py-1.5 text-xs font-semibold text-site-fg hover:bg-site-fg/5"
                    >
                      <Pencil size={12} /> Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => void removeProfile(p)}
                      className="inline-flex items-center gap-1 rounded-site border border-red-200 px-2.5 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50"
                      title="Remove listing"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="mt-4 space-y-4">
          {acceptedMatches.length > 0 && (
            <div className="rounded-site border border-emerald-200 bg-emerald-50/70 p-4">
              <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-emerald-800">
                <CheckCircle2 size={14} /> Confirmed Teammate Matches ({acceptedMatches.length})
              </p>
              <div className="mt-3 space-y-2.5">
                {acceptedMatches.map((pr) => {
                  const isSender = pr.senderUserId === currentUserId;
                  const mateName = isSender ? pr.receiverName : pr.senderName;
                  const mateEmail = isSender ? pr.receiverEmail : pr.senderEmail;
                  const ev = eventById(pr.eventId);
                  const regHref = ev
                    ? `/register/${ev.slug}?team=${encodeURIComponent(pr.proposedTeamName || "")}&mateName=${encodeURIComponent(mateName)}&mateEmail=${encodeURIComponent(mateEmail || "")}`
                    : null;
                  return (
                    <div key={pr.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-white p-3 text-xs ring-1 ring-emerald-200">
                      <div>
                        <p className="font-bold text-slate-900">
                          {mateName} <span className="font-normal text-slate-500">· {pr.eventTitle}</span>
                        </p>
                        {pr.proposedTeamName && (
                          <p className="text-slate-600">Proposed Team: <strong>{pr.proposedTeamName}</strong></p>
                        )}
                        {mateEmail && (
                          <p className="mt-0.5 inline-flex items-center gap-1 font-mono text-emerald-700">
                            <Mail size={11} /> {mateEmail}
                          </p>
                        )}
                      </div>
                      {regHref && (
                        <SLink
                          href={regHref}
                          className="inline-flex items-center gap-1.5 rounded-site bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                        >
                          Register Team Together →
                        </SLink>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {state.proposals.length === 0 ? (
            <div className="rounded-site border border-dashed border-site-fg/20 bg-site-bg p-8 text-center">
              <Inbox size={28} className="mx-auto text-site-muted" />
              <p className="mt-2 font-semibold text-site-fg">No proposals yet</p>
              <p className="mt-1 text-xs text-site-muted">
                Browse the Find Teammates tab to send a proposal or opt in so others can invite you.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {state.proposals.map((pr) => {
                const incoming = pr.receiverUserId === currentUserId;
                return (
                  <div key={pr.id} className="rounded-site border border-site-fg/10 bg-site-bg p-4 text-xs">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-bold uppercase", incoming ? "bg-indigo-100 text-indigo-700" : "bg-slate-200 text-slate-700")}>
                            {incoming ? "Incoming" : "Sent"}
                          </span>
                          <span className="font-bold text-site-fg">
                            {incoming ? `From ${pr.senderName}` : `To ${pr.receiverName}`}
                          </span>
                          <span className="text-site-muted">· {pr.eventTitle}</span>
                        </div>
                        {pr.proposedTeamName && (
                          <p className="mt-1 text-site-fg">Team Idea: <strong>{pr.proposedTeamName}</strong></p>
                        )}
                        {pr.message && <p className="mt-1 text-site-muted">“{pr.message}”</p>}
                        <p className="mt-1 text-[11px] text-site-muted">Sent {fmtDate(pr.createdAt)}</p>
                      </div>

                      <div className="flex items-center gap-2">
                        {pr.status === "pending" ? (
                          incoming ? (
                            <>
                              <button
                                type="button"
                                onClick={() => void handleRespond(pr, "accepted")}
                                className="inline-flex items-center gap-1 rounded-site bg-emerald-600 px-3 py-1.5 font-bold text-white hover:bg-emerald-700"
                              >
                                <Check size={12} /> Accept
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleRespond(pr, "declined")}
                                className="inline-flex items-center gap-1 rounded-site border border-red-200 px-3 py-1.5 font-semibold text-red-600 hover:bg-red-50"
                              >
                                <X size={12} /> Decline
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => void handleRespond(pr, "withdrawn")}
                              className="inline-flex items-center gap-1 rounded-site border border-site-fg/20 px-3 py-1.5 font-semibold text-site-fg hover:bg-site-fg/5"
                            >
                              Withdraw
                            </button>
                          )
                        ) : (
                          <span
                            className={cn(
                              "rounded-full px-2.5 py-0.5 font-semibold capitalize",
                              pr.status === "accepted"
                                ? "bg-emerald-100 text-emerald-700"
                                : pr.status === "declined"
                                  ? "bg-red-100 text-red-700"
                                  : "bg-slate-200 text-slate-600",
                            )}
                          >
                            {pr.status}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Opt-In / Edit Matching Profile Modal */}
      <Modal open={profileOpen} onClose={() => setProfileOpen(false)} title="Smart Team Matching Profile" wide>
        <form onSubmit={saveProfile} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Event *">
              <select
                className={inputCls}
                value={pEventId}
                onChange={(e) => {
                  const id = e.target.value;
                  setPEventId(id);
                  const ex = myProfileByEvent.get(id);
                  if (ex) {
                    setPRole(ex.roleTitle);
                    setPSkills(ex.skills.join(", "));
                    setPLooking(ex.lookingFor.join(", "));
                    setPBio(ex.bio);
                    setPGithub(ex.githubUrl);
                    setPAvail(ex.availability);
                    setPOpen(ex.isOpen);
                  }
                }}
                required
              >
                <option value="">Select event...</option>
                {events.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.title} {e.maxMembers > 1 ? `(Up to ${e.maxMembers})` : ""}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Your primary role *">
              <input
                className={inputCls}
                value={pRole}
                onChange={(e) => setPRole(e.target.value)}
                placeholder="e.g. Frontend Developer, AI/ML Engineer"
                required
              />
            </Field>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {ROLE_PRESETS.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setPRole(r)}
                className={cn(
                  "rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition",
                  pRole === r
                    ? "border-indigo-500 bg-indigo-50 text-indigo-700"
                    : "border-slate-200 text-slate-600 hover:bg-slate-50",
                )}
              >
                {r}
              </button>
            ))}
          </div>

          <Field label="Your skills (comma-separated)" help="Tap chips below or type custom skills.">
            <input
              className={inputCls}
              value={pSkills}
              onChange={(e) => setPSkills(e.target.value)}
              placeholder="React, TypeScript, Tailwind CSS, Python"
            />
          </Field>
          <div className="flex flex-wrap gap-1">
            {SKILL_SUGGESTIONS.map((sk) => (
              <button
                key={`my-${sk}`}
                type="button"
                onClick={() => appendChip(pSkills, setPSkills, sk)}
                className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-indigo-100 hover:text-indigo-700"
              >
                + {sk}
              </button>
            ))}
          </div>

          <Field label="Teammate skills you are looking for" help="Used to compute mutual % compatibility scores.">
            <input
              className={inputCls}
              value={pLooking}
              onChange={(e) => setPLooking(e.target.value)}
              placeholder="Backend, AI/ML, UI/UX, Pitching"
            />
          </Field>
          <div className="flex flex-wrap gap-1">
            {SKILL_SUGGESTIONS.map((sk) => (
              <button
                key={`look-${sk}`}
                type="button"
                onClick={() => appendChip(pLooking, setPLooking, sk)}
                className="rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 hover:bg-amber-100"
              >
                + {sk}
              </button>
            ))}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Availability">
              <select className={inputCls} value={pAvail} onChange={(e) => setPAvail(e.target.value as AvailabilityMode)}>
                <option value="full">Full-time on event</option>
                <option value="part">Part-time / flexible</option>
                <option value="remote">Remote collaboration</option>
              </select>
            </Field>
            <Field label="GitHub / Portfolio URL (optional)">
              <input
                className={inputCls}
                value={pGithub}
                onChange={(e) => setPGithub(e.target.value)}
                placeholder="https://github.com/username"
              />
            </Field>
          </div>

          <Field label="Short intro / project idea">
            <textarea
              className={inputCls + " min-h-[72px]"}
              value={pBio}
              onChange={(e) => setPBio(e.target.value)}
              placeholder="Share what you want to build or how you collaborate best..."
            />
          </Field>

          <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
            <input type="checkbox" checked={pOpen} onChange={(e) => setPOpen(e.target.checked)} />
            Make my profile visible in the Smart Team Matching pool (uncheck to pause)
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setProfileOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={savingProfile}>
              {savingProfile ? "Saving…" : "Save Opt-In Profile"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Send Proposal Modal */}
      <Modal
        open={!!proposalTarget}
        onClose={() => setProposalTarget(null)}
        title={proposalTarget ? `Invite ${proposalTarget.displayName} to Team` : ""}
      >
        {proposalTarget && (
          <form onSubmit={handleSendProposal} className="space-y-4">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
              Event: <strong>{proposalTarget.eventTitle}</strong> · Role: <strong>{proposalTarget.roleTitle || "Participant"}</strong>
              <br />
              Once {proposalTarget.displayName} accepts, both of you will see each other’s email and can register your team together with 1 click.
            </div>
            <Field label="Proposed team name (optional)">
              <input
                className={inputCls}
                value={proposedTeam}
                onChange={(e) => setProposedTeam(e.target.value)}
                placeholder="e.g. RoboBuilders Alpha"
              />
            </Field>
            <Field label="Short message *">
              <textarea
                className={inputCls + " min-h-[80px]"}
                value={proposalMsg}
                onChange={(e) => setProposalMsg(e.target.value)}
                placeholder="Hi! Loved your skills — want to team up for this event?"
                required
              />
            </Field>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={() => setProposalTarget(null)}>Cancel</Button>
              <Button type="submit" disabled={sendingProposal}>
                <Send size={14} /> {sendingProposal ? "Sending…" : "Send Proposal"}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
