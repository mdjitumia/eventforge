/**
 * API layer (Supabase). Same function names as the mock. The browser never sends an
 * organization id for writes: the database finds it from the signed-in user (RLS + RPC).
 */
import { supabase } from "./supabase";
import { baseTemplate, DEFAULT_THEME } from "./seed";
import { SECTION_META } from "./schemas";
import { PLAN_LIMITS } from "./types";
import type {
  AvailabilityMode, Branding, CheckInOutcome, CheckInResult, CheckLevel, EventRubric, FooterConfig,
  JudgeInviteCheck, JudgeScore, JudgeWorkbenchData, LeaderboardEntry, Member, Org, OrgEvent,
  OrgJudgingOverview, Plan, PortalParticipant, PortalSession, PreEvalReport, ProjectSubmission,
  ProposalStatus, PublishedResult, Registration, RubricCriterion, Section, SectionType, Snapshot,
  TeamMatchingProfile, TeamMatchingState, TeamProposal, TeamRole,
} from "./types";
import { compressImage, slugify, uid, validateSlug } from "./utils";
import { getStore, patchOrg, refresh } from "./store";

const fail = (m: string): never => { throw new Error(m); };

function unwrap(r: { data: any; error: { message: string } | null }): any {
  if (r.error) throw new Error(r.error.message);
  return r.data;
}

function activeOrg(): Org {
  const { db } = getStore();
  const s = db.session;
  const org = s?.role === "org" ? db.orgs.find((o) => o.id === s.orgId) : undefined;
  if (!org) return fail("Please sign in again.");
  if (org.status === "suspended") return fail("This organization is suspended.");
  return org;
}

/** Change the draft locally, validate on the server (save_draft), then update the cache. */
async function editDraft<T>(fn: (d: Snapshot, org: Org) => T): Promise<T> {
  const org = activeOrg();
  const d = structuredClone(org.draft);
  const out = fn(d, org);
  unwrap(await supabase.rpc("save_draft", { p_draft: d }));
  patchOrg(org.id, (o) => ({ ...o, draft: d }));
  return out;
}

// ---------------------------------------------------------------- auth
export async function signupOrg(i: { orgName: string; slug: string; ownerName: string; email: string; password: string; plan?: Plan }) {
  const email = i.email.trim().toLowerCase();
  const slug = i.slug.trim().toLowerCase();
  if (i.orgName.trim().length < 3) fail("Organization name must be at least 3 characters.");
  const slugErr = validateSlug(slug); if (slugErr) fail(slugErr!);
  if (!/^\S+@\S+\.\S+$/.test(email)) fail("Enter a valid email address.");
  if (i.password.length < 8) fail("Password must be at least 8 characters.");

  const free = unwrap(await supabase.rpc("is_slug_available", { p_slug: slug }));
  if (!free) fail("This site address is already taken.");

  const { data, error } = await supabase.auth.signUp({ email, password: i.password });
  if (error) fail(error.message);
  if (!data.session) fail("Email confirmation is ON in Supabase. Turn off 'Confirm email' (Authentication > Providers > Email) while developing.");

  unwrap(await supabase.rpc("create_organization", {
    p_org_name: i.orgName.trim(), p_slug: slug, p_owner_name: i.ownerName.trim(), p_draft: baseTemplate(i.orgName.trim()),
  }));
  if (i.plan && i.plan !== "free") {
    try {
      unwrap(await supabase.rpc("ef_set_initial_plan", { p_plan: i.plan }));
    } catch { /* fallback to free if migration 007 not applied yet */ }
  }
  await refresh();
}

export async function loginOrg(emailIn: string, password: string) {
  const email = emailIn.trim().toLowerCase();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) fail("Wrong email or password.");
  await refresh();
  const { db } = getStore();
  const s = db.session;
  if (s?.role !== "org") {
    await supabase.auth.signOut(); await refresh();
    return fail("No organization is linked to this account.");
  }
  if (db.orgs.find((o) => o.id === s.orgId)?.status === "suspended") {
    await supabase.auth.signOut(); await refresh();
    return fail("This organization has been suspended. Please contact platform support.");
  }
  await supabase.rpc("log_login");
}

export async function loginSuper(emailIn: string, password: string) {
  const { error } = await supabase.auth.signInWithPassword({ email: emailIn.trim().toLowerCase(), password });
  if (error) fail("Wrong email or password.");
  await refresh();
  if (getStore().db.session?.role !== "super") {
    await supabase.auth.signOut(); await refresh();
    return fail("Wrong email or password.");
  }
  await supabase.rpc("log_login");
}

export async function logout() {
  await supabase.auth.signOut();
  await refresh();
}

export async function requestPasswordReset(emailIn: string) {
  const email = emailIn.trim().toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(email)) fail("Enter a valid email address.");
  const redirectTo = typeof window !== "undefined" ? `${window.location.origin}/reset-password` : undefined;
  const { error } = await supabase.auth.resetPasswordForEmail(email, redirectTo ? { redirectTo } : undefined);
  if (error) fail(error.message);
}

export async function completePasswordReset(newPassword: string) {
  if (newPassword.length < 8) fail("Password must be at least 8 characters.");
  const { error } = await supabase.auth.updateUser({ password: newPassword });
  if (error) fail(error.message);
}

// ---------------------------------------------------------------- team & judge invites (Owner)
export async function inviteTeamMember(i: { name: string; email: string; role: TeamRole; assignedEvents: string[] }): Promise<string> {
  activeOrg();
  const email = i.email.trim().toLowerCase();
  if (i.name.trim().length < 2) fail("Name must be at least 2 characters.");
  if (!/^\S+@\S+\.\S+$/.test(email)) fail("Enter a valid email address.");
  const id = unwrap(await supabase.rpc("ef_invite_member", {
    p_email: email,
    p_name: i.name.trim(),
    p_role: i.role,
    p_assigned_events: i.assignedEvents,
  })) as string;
  await refresh();
  return id;
}

export async function updateTeamMemberRole(inviteId: string, role: TeamRole, assignedEvents: string[]) {
  activeOrg();
  unwrap(await supabase.rpc("ef_update_member_role", {
    p_invite_id: inviteId,
    p_role: role,
    p_assigned_events: assignedEvents,
  }));
  await refresh();
}

export async function removeTeamMember(inviteId: string) {
  activeOrg();
  unwrap(await supabase.rpc("ef_remove_team_member", { p_invite_id: inviteId }));
  await refresh();
}

// ---------------------------------------------------------------- organization portal auth (Participant + Invited Judge)
export async function checkOrgInvite(slug: string, emailIn: string): Promise<JudgeInviteCheck> {
  const email = emailIn.trim().toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(email)) fail("Enter a valid email address.");
  return unwrap(await supabase.rpc("ef_check_org_invite", { p_slug: slug, p_email: email })) as JudgeInviteCheck;
}

export async function signupPortalParticipant(slug: string, i: {
  name: string; email: string; password: string; phone?: string; institution?: string; studentId?: string;
}) {
  const email = i.email.trim().toLowerCase();
  if (i.name.trim().length < 2) fail("Full name must be at least 2 characters.");
  if (!/^\S+@\S+\.\S+$/.test(email)) fail("Enter a valid email address.");
  if (i.password.length < 8) fail("Password must be at least 8 characters.");

  const { data, error } = await supabase.auth.signUp({ email, password: i.password });
  if (error) fail(error.message);
  if (!data.session) fail("Email confirmation is ON in Supabase. Turn off 'Confirm email' (Authentication > Providers > Email) while developing.");

  unwrap(await supabase.rpc("ef_register_portal_participant", {
    p_slug: slug,
    p_name: i.name.trim(),
    p_phone: (i.phone ?? "").trim(),
    p_institution: (i.institution ?? "").trim(),
    p_student_id: (i.studentId ?? "").trim(),
  }));
  await refresh();
}

export async function loginPortalParticipant(slug: string, emailIn: string, password: string) {
  const email = emailIn.trim().toLowerCase();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) fail("Wrong email or password.");
  unwrap(await supabase.rpc("ef_register_portal_participant", { p_slug: slug }));
  await refresh();
}

export async function activateInvitedJudge(slug: string, emailIn: string, password: string) {
  const email = emailIn.trim().toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(email)) fail("Enter a valid email address.");
  if (password.length < 8) fail("Password must be at least 8 characters.");

  const check = await checkOrgInvite(slug, email);
  if (!check.invited) fail("This email has not been invited as a Judge or Staff for this organization.");

  const { data, error } = await supabase.auth.signUp({ email, password });
  if (error) {
    if (/already registered/i.test(error.message)) {
      fail("An account with this email already exists. Switch to 'Sign in with password' to accept your invite.");
    }
    fail(error.message);
  }
  if (!data.session) fail("Email confirmation is ON in Supabase. Turn off 'Confirm email' (Authentication > Providers > Email) while developing.");

  unwrap(await supabase.rpc("ef_accept_org_invite", { p_slug: slug }));
  await refresh();
}

export async function loginInvitedJudge(slug: string, emailIn: string, password: string): Promise<{ role: string; name: string }> {
  const email = emailIn.trim().toLowerCase();
  const check = await checkOrgInvite(slug, email);
  if (!check.invited) fail("This email has not been invited as a Judge or Staff for this organization.");

  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) fail("Wrong email or password.");

  try {
    const res = unwrap(await supabase.rpc("ef_accept_org_invite", { p_slug: slug })) as { role: string; name: string };
    await refresh();
    return res;
  } catch (e) {
    await supabase.auth.signOut();
    await refresh();
    throw e;
  }
}

export async function getPortalSession(slug: string): Promise<PortalSession | null> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return null;
  const raw = unwrap(await supabase.rpc("ef_get_portal_session", { p_slug: slug }));
  if (!raw) return null;
  return {
    orgId: raw.org_id,
    userId: raw.user_id,
    email: raw.email,
    staffRole: raw.staff_role ?? null,
    staffName: raw.staff_name ?? null,
    assignedEvents: Array.isArray(raw.assigned_events) ? raw.assigned_events : [],
    isParticipant: !!raw.is_participant,
    registrationCount: Number(raw.registration_count ?? 0),
    participant: raw.participant
      ? {
          id: raw.participant.id,
          name: raw.participant.name,
          email: raw.participant.email,
          phone: raw.participant.phone ?? "",
          institution: raw.participant.institution ?? "",
          studentId: raw.participant.student_id ?? "",
        }
      : null,
  };
}

export async function getMyRegistrations(slug: string): Promise<Registration[]> {
  const rows = unwrap(await supabase.rpc("ef_my_registrations", { p_slug: slug })) as any[];
  if (!Array.isArray(rows)) return [];
  return rows.map((r) => ({
    id: r.id,
    eventId: r.event_id,
    eventTitle: r.event_title,
    teamName: r.team_name,
    members: Array.isArray(r.members) ? r.members : [],
    paymentMethod: r.payment_method ?? "",
    senderNumber: r.sender_number ?? "",
    txnId: r.txn_id ?? "",
    amount: Number(r.amount ?? 0),
    status: r.status,
    ticketCode: r.ticket_code ?? undefined,
    checkedInAt: r.checked_in_at ?? undefined,
    checkedInBy: r.checked_in_by ?? undefined,
    createdAt: r.created_at,
  }));
}

export async function updateParticipantProfile(slug: string, i: {
  name: string; phone: string; institution: string; studentId: string;
}): Promise<PortalParticipant> {
  if (i.name.trim().length < 2) fail("Full name must be at least 2 characters.");
  const r = unwrap(await supabase.rpc("ef_update_participant_profile", {
    p_slug: slug,
    p_name: i.name.trim(),
    p_phone: i.phone.trim(),
    p_institution: i.institution.trim(),
    p_student_id: i.studentId.trim(),
  }));
  return {
    id: r.id,
    name: r.name,
    email: r.email,
    phone: r.phone ?? "",
    institution: r.institution ?? "",
    studentId: r.student_id ?? "",
  };
}

// ---------------------------------------------------------------- project submissions & pre-eval checks (Step 3)
function mapSubmission(r: any): ProjectSubmission {
  const rawReport = r.check_report && typeof r.check_report === "object" ? r.check_report : {};
  const checkStatus: CheckLevel =
    r.check_status === "pass" || r.check_status === "fail" ? r.check_status : "warn";
  const checkReport: PreEvalReport = {
    checkedAt: rawReport.checkedAt ?? r.updated_at ?? r.created_at ?? new Date().toISOString(),
    score: Number(rawReport.score ?? r.check_score ?? 0),
    status: rawReport.status === "pass" || rawReport.status === "fail" ? rawReport.status : checkStatus,
    summary: rawReport.summary ?? "",
    repoMeta: rawReport.repoMeta ?? undefined,
    checks: Array.isArray(rawReport.checks) ? rawReport.checks : [],
  };
  return {
    id: r.id,
    orgId: r.org_id,
    eventId: r.event_id,
    eventTitle: r.event_title,
    registrationId: r.registration_id,
    teamName: r.team_name,
    submittedByEmail: r.submitted_by_email ?? "",
    title: r.title ?? "",
    tagline: r.tagline ?? "",
    summary: r.summary ?? "",
    repoUrl: r.repo_url ?? "",
    demoUrl: r.demo_url ?? "",
    videoUrl: r.video_url ?? "",
    slidesUrl: r.slides_url ?? "",
    techStack: Array.isArray(r.tech_stack) ? r.tech_stack : [],
    checkReport,
    checkScore: Number(r.check_score ?? checkReport.score ?? 0),
    checkStatus,
    revision: Number(r.revision ?? 1),
    status: r.status === "flagged" ? "flagged" : "submitted",
    createdAt: r.created_at,
    updatedAt: r.updated_at ?? r.created_at,
  };
}

export async function getMySubmissions(slug: string): Promise<ProjectSubmission[]> {
  const rows = unwrap(await supabase.rpc("ef_my_submissions", { p_slug: slug })) as any[];
  if (!Array.isArray(rows)) return [];
  return rows.map(mapSubmission);
}

export async function upsertSubmission(slug: string, i: {
  registrationId: string;
  title: string;
  tagline: string;
  summary: string;
  repoUrl: string;
  demoUrl: string;
  videoUrl: string;
  slidesUrl: string;
  techStack: string[];
  checkReport: PreEvalReport;
}): Promise<ProjectSubmission> {
  if (i.title.trim().length < 3) fail("Project title must be at least 3 characters.");
  const r = unwrap(await supabase.rpc("ef_upsert_submission", {
    p_slug: slug,
    p_registration_id: i.registrationId,
    p_title: i.title.trim(),
    p_tagline: i.tagline.trim(),
    p_summary: i.summary.trim(),
    p_repo_url: i.repoUrl.trim(),
    p_demo_url: i.demoUrl.trim(),
    p_video_url: i.videoUrl.trim(),
    p_slides_url: i.slidesUrl.trim(),
    p_tech_stack: i.techStack.map((t) => t.trim()).filter(Boolean),
    p_check_report: i.checkReport,
    p_check_score: i.checkReport.score,
    p_check_status: i.checkReport.status,
  }));
  return mapSubmission(r);
}

export async function getOrgSubmissions(orgId?: string): Promise<ProjectSubmission[]> {
  const id = orgId ?? activeOrg().id;
  const rows = unwrap(await supabase.rpc("ef_org_submissions", { p_org_id: id })) as any[];
  if (!Array.isArray(rows)) return [];
  return rows.map(mapSubmission);
}

export async function setSubmissionStatus(submissionId: string, status: "submitted" | "flagged"): Promise<ProjectSubmission> {
  const r = unwrap(await supabase.rpc("ef_set_submission_status", {
    p_submission_id: submissionId,
    p_status: status,
  }));
  return mapSubmission(r);
}

export async function deleteSubmission(submissionId: string): Promise<void> {
  unwrap(await supabase.rpc("ef_delete_submission", { p_submission_id: submissionId }));
}

// ---------------------------------------------------------------- smart team matching (Step 4)
function mapMatchingProfile(r: any): TeamMatchingProfile {
  const avail: AvailabilityMode =
    r.availability === "part" || r.availability === "remote" ? r.availability : "full";
  return {
    id: r.id,
    orgId: r.org_id,
    eventId: r.event_id,
    eventTitle: r.event_title,
    userId: r.user_id,
    email: r.email ?? null,
    displayName: r.display_name ?? "",
    institution: r.institution ?? "",
    roleTitle: r.role_title ?? "",
    skills: Array.isArray(r.skills) ? r.skills : [],
    lookingFor: Array.isArray(r.looking_for) ? r.looking_for : [],
    bio: r.bio ?? "",
    githubUrl: r.github_url ?? "",
    availability: avail,
    isOpen: Boolean(r.is_open),
    createdAt: r.created_at,
    updatedAt: r.updated_at ?? r.created_at,
  };
}

function mapTeamProposal(r: any): TeamProposal {
  const st: ProposalStatus =
    r.status === "accepted" || r.status === "declined" || r.status === "withdrawn" ? r.status : "pending";
  return {
    id: r.id,
    orgId: r.org_id,
    eventId: r.event_id,
    eventTitle: r.event_title,
    senderUserId: r.sender_user_id,
    senderName: r.sender_name ?? "",
    senderEmail: r.sender_email ?? null,
    receiverUserId: r.receiver_user_id,
    receiverName: r.receiver_name ?? "",
    receiverEmail: r.receiver_email ?? null,
    proposedTeamName: r.proposed_team_name ?? "",
    message: r.message ?? "",
    status: st,
    createdAt: r.created_at,
    respondedAt: r.responded_at ?? null,
  };
}

export async function getTeamMatchingState(slug: string): Promise<TeamMatchingState> {
  const data = unwrap(await supabase.rpc("ef_team_matching_state", { p_slug: slug }));
  return {
    myProfiles: Array.isArray(data?.my_profiles) ? data.my_profiles.map(mapMatchingProfile) : [],
    pool: Array.isArray(data?.pool) ? data.pool.map(mapMatchingProfile) : [],
    proposals: Array.isArray(data?.proposals) ? data.proposals.map(mapTeamProposal) : [],
  };
}

export async function upsertMatchingProfile(slug: string, i: {
  eventId: string;
  eventTitle: string;
  roleTitle: string;
  skills: string[];
  lookingFor: string[];
  bio: string;
  githubUrl: string;
  availability: AvailabilityMode;
  isOpen: boolean;
}): Promise<TeamMatchingProfile> {
  if (!i.eventId) fail("Please choose an event.");
  const r = unwrap(await supabase.rpc("ef_upsert_matching_profile", {
    p_slug: slug,
    p_event_id: i.eventId,
    p_event_title: i.eventTitle,
    p_role_title: i.roleTitle.trim(),
    p_skills: i.skills.map((s) => s.trim()).filter(Boolean),
    p_looking_for: i.lookingFor.map((s) => s.trim()).filter(Boolean),
    p_bio: i.bio.trim(),
    p_github_url: i.githubUrl.trim(),
    p_availability: i.availability,
    p_is_open: i.isOpen,
  }));
  return mapMatchingProfile(r);
}

export async function deleteMatchingProfile(profileId: string): Promise<void> {
  unwrap(await supabase.rpc("ef_delete_matching_profile", { p_profile_id: profileId }));
}

export async function sendTeamProposal(slug: string, i: {
  targetProfileId: string;
  proposedTeamName: string;
  message: string;
}): Promise<TeamProposal> {
  const r = unwrap(await supabase.rpc("ef_send_team_proposal", {
    p_slug: slug,
    p_target_profile_id: i.targetProfileId,
    p_proposed_team_name: i.proposedTeamName.trim(),
    p_message: i.message.trim(),
  }));
  return mapTeamProposal(r);
}

export async function respondTeamProposal(
  proposalId: string,
  action: "accepted" | "declined" | "withdrawn",
): Promise<TeamProposal> {
  const r = unwrap(await supabase.rpc("ef_respond_team_proposal", {
    p_proposal_id: proposalId,
    p_action: action,
  }));
  return mapTeamProposal(r);
}

// ---------------------------------------------------------------- judging workbench & rubrics (Step 5)
function mapEventRubric(r: any): EventRubric {
  const criteria: RubricCriterion[] = Array.isArray(r.criteria)
    ? r.criteria.map((c: any, idx: number) => ({
        id: String(c.id || `crit_${idx + 1}`),
        label: String(c.label || `Criterion ${idx + 1}`),
        description: String(c.description || ""),
        maxScore: Math.max(1, Number(c.maxScore ?? c.max_score ?? 25)),
      }))
    : [];
  return {
    eventId: r.event_id,
    criteria,
    updatedAt: r.updated_at ?? undefined,
  };
}

function mapJudgeScore(r: any): JudgeScore {
  return {
    id: r.id,
    orgId: r.org_id,
    eventId: r.event_id,
    submissionId: r.submission_id,
    registrationId: r.registration_id,
    judgeUserId: r.judge_user_id,
    judgeEmail: r.judge_email ?? "",
    judgeName: r.judge_name ?? "",
    criteriaScores: r.criteria_scores && typeof r.criteria_scores === "object" ? r.criteria_scores : {},
    totalScore: Number(r.total_score ?? 0),
    maxPossible: Number(r.max_possible ?? 100),
    feedback: r.feedback ?? "",
    isLocked: Boolean(r.is_locked),
    lockedAt: r.locked_at ?? null,
    unlockedBy: r.unlocked_by ?? null,
    unlockedAt: r.unlocked_at ?? null,
    createdAt: r.created_at,
    updatedAt: r.updated_at ?? r.created_at,
  };
}

export async function getJudgeWorkbenchData(slug: string): Promise<JudgeWorkbenchData> {
  const data = unwrap(await supabase.rpc("ef_judge_workbench_data", { p_slug: slug }));
  return {
    submissions: Array.isArray(data?.submissions) ? data.submissions.map(mapSubmission) : [],
    rubrics: Array.isArray(data?.rubrics) ? data.rubrics.map(mapEventRubric) : [],
    myScores: Array.isArray(data?.my_scores) ? data.my_scores.map(mapJudgeScore) : [],
  };
}

export async function saveJudgeScore(slug: string, i: {
  submissionId: string;
  criteriaScores: Record<string, number>;
  totalScore: number;
  maxPossible: number;
  feedback: string;
  lock: boolean;
}): Promise<JudgeScore> {
  const r = unwrap(await supabase.rpc("ef_save_judge_score", {
    p_slug: slug,
    p_submission_id: i.submissionId,
    p_criteria_scores: i.criteriaScores,
    p_total_score: i.totalScore,
    p_max_possible: i.maxPossible,
    p_feedback: i.feedback.trim(),
    p_lock: i.lock,
  }));
  return mapJudgeScore(r);
}

export async function getOrgJudgingOverview(orgId?: string): Promise<OrgJudgingOverview> {
  const id = orgId ?? activeOrg().id;
  const data = unwrap(await supabase.rpc("ef_org_judging_overview", { p_org_id: id }));
  return {
    submissions: Array.isArray(data?.submissions) ? data.submissions.map(mapSubmission) : [],
    rubrics: Array.isArray(data?.rubrics) ? data.rubrics.map(mapEventRubric) : [],
    scores: Array.isArray(data?.scores) ? data.scores.map(mapJudgeScore) : [],
  };
}

export async function saveEventRubric(eventId: string, criteria: RubricCriterion[], orgId?: string): Promise<EventRubric> {
  const id = orgId ?? activeOrg().id;
  if (!criteria.length) fail("Add at least one rubric criterion.");
  const r = unwrap(await supabase.rpc("ef_upsert_event_rubric", {
    p_org_id: id,
    p_event_id: eventId,
    p_criteria: criteria,
  }));
  return mapEventRubric(r);
}

export async function unlockJudgeScore(scoreId: string): Promise<JudgeScore> {
  const r = unwrap(await supabase.rpc("ef_unlock_judge_score", { p_score_id: scoreId }));
  return mapJudgeScore(r);
}

// ---------------------------------------------------------------- published results & leaderboard (Step 6)
function mapPublishedResult(r: any): PublishedResult {
  const rawRankings = Array.isArray(r.rankings) ? r.rankings : [];
  const rankings: LeaderboardEntry[] = rawRankings.map((x: any, idx: number) => ({
    rank: Number(x.rank ?? idx + 1),
    submissionId: String(x.submission_id ?? x.submissionId ?? ""),
    registrationId: String(x.registration_id ?? x.registrationId ?? ""),
    teamName: String(x.team_name ?? x.teamName ?? ""),
    projectTitle: String(x.project_title ?? x.projectTitle ?? ""),
    tagline: String(x.tagline ?? ""),
    repoUrl: String(x.repo_url ?? x.repoUrl ?? ""),
    demoUrl: String(x.demo_url ?? x.demoUrl ?? ""),
    techStack: Array.isArray(x.tech_stack) ? x.tech_stack : Array.isArray(x.techStack) ? x.techStack : [],
    avgScore: Number(x.avg_score ?? x.avgScore ?? 0),
    maxPossible: Number(x.max_possible ?? x.maxPossible ?? 100),
    judgeCount: Number(x.judge_count ?? x.judgeCount ?? 0),
    lockedCount: Number(x.locked_count ?? x.lockedCount ?? 0),
    checkScore: Number(x.check_score ?? x.checkScore ?? 0),
    awardLabel: String(x.award_label ?? x.awardLabel ?? "Finalist"),
  }));
  return {
    id: r.id,
    orgId: r.org_id,
    eventId: r.event_id,
    eventTitle: r.event_title,
    isPublished: Boolean(r.is_published),
    publishedAt: r.published_at ?? null,
    publishedBy: r.published_by ?? null,
    announcement: r.announcement ?? "",
    rankings,
    updatedAt: r.updated_at ?? r.published_at ?? new Date().toISOString(),
  };
}

export async function getOrgPublishedResults(orgId?: string): Promise<PublishedResult[]> {
  const id = orgId ?? activeOrg().id;
  const rows = unwrap(await supabase.rpc("ef_org_published_results", { p_org_id: id })) as any[];
  if (!Array.isArray(rows)) return [];
  return rows.map(mapPublishedResult);
}

export async function publishEventResults(i: {
  eventId: string;
  eventTitle: string;
  announcement: string;
  includeDrafts: boolean;
  orgId?: string;
}): Promise<PublishedResult> {
  const id = i.orgId ?? activeOrg().id;
  const r = unwrap(await supabase.rpc("ef_publish_event_results", {
    p_org_id: id,
    p_event_id: i.eventId,
    p_event_title: i.eventTitle,
    p_announcement: i.announcement.trim(),
    p_include_drafts: i.includeDrafts,
  }));
  return mapPublishedResult(r);
}

export async function unpublishEventResults(eventId: string, orgId?: string): Promise<PublishedResult> {
  const id = orgId ?? activeOrg().id;
  const r = unwrap(await supabase.rpc("ef_unpublish_event_results", {
    p_org_id: id,
    p_event_id: eventId,
  }));
  return mapPublishedResult(r);
}

export async function getPublicLeaderboard(slug: string): Promise<PublishedResult[]> {
  const rows = unwrap(await supabase.rpc("ef_public_leaderboard", { p_slug: slug })) as any[];
  if (!Array.isArray(rows)) return [];
  return rows.map(mapPublishedResult);
}

// ---------------------------------------------------------------- event-day QR check-in (Step 7)
export async function checkinTicket(code: string, options?: { orgId?: string; forceUndo?: boolean }): Promise<CheckInResult> {
  const orgId = options?.orgId ?? activeOrg().id;
  const r = unwrap(await supabase.rpc("ef_checkin_ticket", {
    p_org_id: orgId,
    p_code: code.trim(),
    p_force_undo: Boolean(options?.forceUndo),
  }));
  const reg = r?.registration
    ? {
        id: r.registration.id,
        eventId: r.registration.event_id,
        eventTitle: r.registration.event_title,
        teamName: r.registration.team_name,
        members: Array.isArray(r.registration.members) ? r.registration.members : [],
        status: r.registration.status,
        ticketCode: r.registration.ticket_code ?? undefined,
        checkedInAt: r.registration.checked_in_at ?? null,
        checkedInBy: r.registration.checked_in_by ?? null,
      }
    : undefined;

  if (reg && (r.outcome === "checked_in" || r.outcome === "undone")) {
    try {
      patchOrg(orgId, (o) => ({
        ...o,
        registrations: o.registrations.map((x) =>
          x.id === reg.id
            ? { ...x, checkedInAt: reg.checkedInAt ?? undefined, checkedInBy: reg.checkedInBy ?? undefined }
            : x,
        ),
      }));
    } catch { /* volunteer portal may not have owner org in store */ }
  }

  return {
    outcome: (r?.outcome ?? "not_found") as CheckInOutcome,
    message: String(r?.message ?? "Unknown check-in response."),
    registration: reg,
  };
}

export async function getVolunteerCheckinData(slug: string): Promise<{
  orgId: string;
  role: string;
  registrations: Registration[];
}> {
  const r = unwrap(await supabase.rpc("ef_volunteer_checkin_data", { p_slug: slug }));
  const list = Array.isArray(r?.registrations)
    ? r.registrations.map((x: any) => ({
        id: x.id,
        eventId: x.event_id,
        eventTitle: x.event_title,
        teamName: x.team_name,
        members: Array.isArray(x.members) ? x.members : [],
        paymentMethod: x.payment_method ?? "",
        senderNumber: x.sender_number ?? "",
        txnId: x.txn_id ?? "",
        amount: Number(x.amount ?? 0),
        status: x.status,
        ticketCode: x.ticket_code ?? undefined,
        checkedInAt: x.checked_in_at ?? undefined,
        checkedInBy: x.checked_in_by ?? undefined,
        createdAt: x.created_at,
      }))
    : [];
  return { orgId: r.org_id, role: r.role, registrations: list };
}

export async function toggleArchiveEvent(id: string, archived: boolean) {
  await editDraft((d) => {
    const e = d.events.find((x) => x.id === id) ?? fail("Event not found.");
    e.archived = archived;
    if (archived) e.registrationOpen = false;
  });
}

// ---------------------------------------------------------------- branding & site (draft)
export async function updateBranding(patch: Partial<Branding>) {
  await editDraft((d) => { d.site.branding = { ...d.site.branding, ...patch }; });
}

export async function updateTheme(patch: Partial<Branding["theme"]>) {
  await editDraft((d) => { d.site.branding.theme = { ...d.site.branding.theme, ...patch }; });
}

export async function updateSection(id: string, patch: Partial<Pick<Section, "data" | "visible" | "navLabel">>, markEdited = true) {
  await editDraft((d) => {
    const s = d.site.sections.find((x) => x.id === id) ?? fail("Section not found.");
    if (patch.data !== undefined) s.data = patch.data;
    if (patch.visible !== undefined) s.visible = patch.visible;
    if (patch.navLabel !== undefined) s.navLabel = patch.navLabel;
    if (markEdited && patch.data !== undefined) s.isSample = false;
  });
}

export async function moveSection(id: string, dir: -1 | 1) {
  await editDraft((d) => {
    const a = d.site.sections;
    const i = a.findIndex((x) => x.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= a.length) return;
    [a[i], a[j]] = [a[j], a[i]];
  });
}

export async function addSection(type: SectionType): Promise<string> {
  return editDraft((d) => {
    const meta = SECTION_META[type];
    const s: Section = { id: uid("sec"), type, visible: true, isSample: false, navLabel: meta.defaultNav, data: meta.blank() };
    const contactIdx = d.site.sections.findIndex((x) => x.type === "contact");
    if (contactIdx >= 0) d.site.sections.splice(contactIdx, 0, s); else d.site.sections.push(s);
    return s.id;
  });
}

export async function deleteSection(id: string) {
  await editDraft((d) => { d.site.sections = d.site.sections.filter((s) => s.id !== id); });
}

export async function updateFooter(patch: Partial<FooterConfig>) {
  await editDraft((d) => { d.site.footer = { ...d.site.footer, ...patch }; });
}

export async function updateSeo(patch: Partial<{ title: string; description: string }>) {
  await editDraft((d) => { d.site.seo = { ...d.site.seo, ...patch }; });
}

// ---------------------------------------------------------------- events (draft)
export const blankEvent = (title = "New Event"): OrgEvent => ({
  id: uid("evt"), slug: slugify(title) || "event", code: "", title, tagline: "", description: "", about: "", banner: "", date: "", time: "", location: "",
  startDate: "", tags: [], registrationFee: "Free", feeAmount: 0, prizes: [], totalPrizePool: "-", eligibility: "", teamSize: "Individual", maxMembers: 1,
  perks: [], whyJoin: [], process: [], resources: [], registrationOpen: true, featured: false, isSample: false,
});

function uniqueSlug(events: OrgEvent[], base: string, selfId?: string) {
  let s = slugify(base) || "event", n = 2;
  while (events.some((e) => e.slug === s && e.id !== selfId)) s = `${slugify(base) || "event"}-${n++}`;
  return s;
}

export async function createEvent(title = "New Event"): Promise<string> {
  return editDraft((d, o) => {
    const limit = PLAN_LIMITS[o.plan].events;
    if (d.events.length >= limit) fail(`Your ${PLAN_LIMITS[o.plan].label} plan allows ${limit} events. Ask the platform owner to upgrade your plan.`);
    const e = blankEvent(title);
    e.slug = uniqueSlug(d.events, title);
    d.events.push(e);
    return e.id;
  });
}

export async function duplicateEvent(id: string): Promise<string> {
  return editDraft((d, o) => {
    const src = d.events.find((e) => e.id === id) ?? fail("Event not found.");
    const limit = PLAN_LIMITS[o.plan].events;
    if (d.events.length >= limit) fail(`Your plan allows ${limit} events.`);
    const copy: OrgEvent = { ...structuredClone(src), id: uid("evt"), title: `${src.title} (copy)`, isSample: false };
    copy.slug = uniqueSlug(d.events, copy.title);
    d.events.push(copy);
    return copy.id;
  });
}

export async function updateEvent(id: string, next: OrgEvent) {
  await editDraft((d) => {
    const i = d.events.findIndex((e) => e.id === id);
    if (i < 0) fail("Event not found.");
    if (!next.title.trim()) fail("Event title is required.");
    next.slug = uniqueSlug(d.events, next.slug || next.title, id);
    next.isSample = false;
    next.maxMembers = Math.max(1, Math.min(10, Number(next.maxMembers) || 1));
    next.feeAmount = Math.max(0, Number(next.feeAmount) || 0);
    d.events[i] = next;
  });
}

export async function deleteEvent(id: string) {
  await editDraft((d) => { d.events = d.events.filter((e) => e.id !== id); });
}

// ---------------------------------------------------------------- publish
export async function publishSite() {
  activeOrg();
  unwrap(await supabase.rpc("publish_site"));
  await refresh();
}

export async function unpublishSite() {
  activeOrg();
  unwrap(await supabase.rpc("unpublish_site"));
  await refresh();
}

export async function changeSlug(slugIn: string) {
  const slug = slugIn.trim().toLowerCase();
  const err = validateSlug(slug); if (err) fail(err!);
  activeOrg();
  unwrap(await supabase.rpc("change_slug", { p_slug: slug }));
  await refresh();
}

// ---------------------------------------------------------------- registrations
/** Public (visitors). All rules are enforced inside the database function submit_registration. */
export async function submitRegistration(slug: string, eventId: string, input: { teamName: string; members: Member[]; paymentMethod: string; senderNumber: string; txnId: string }): Promise<string> {
  return unwrap(await supabase.rpc("submit_registration", {
    p_slug: slug, p_event_id: eventId, p_team_name: input.teamName, p_members: input.members,
    p_payment_method: input.paymentMethod, p_sender_number: input.senderNumber, p_txn_id: input.txnId,
  })) as string;
}

export async function setRegistrationStatus(id: string, status: Registration["status"]) {
  const org = activeOrg();
  const r = await supabase.from("registrations").update({ status }).eq("id", id).eq("org_id", org.id).select("id");
  if (r.error) throw new Error(r.error.message);
  if (!r.data?.length) fail("Registration not found.");
  patchOrg(org.id, (o) => ({ ...o, registrations: o.registrations.map((x) => (x.id === id ? { ...x, status } : x)) }));
}

export async function deleteRegistration(id: string) {
  const org = activeOrg();
  const r = await supabase.from("registrations").delete().eq("id", id).eq("org_id", org.id).select("id");
  if (r.error) throw new Error(r.error.message);
  if (!r.data?.length) fail("Registration not found.");
  patchOrg(org.id, (o) => ({ ...o, registrations: o.registrations.filter((x) => x.id !== id) }));
}

export function trackVisit(slug: string) {
  const key = `eventforge.visit.${slug}`;
  if (typeof window === "undefined" || sessionStorage.getItem(key)) return;
  sessionStorage.setItem(key, "1");
  void Promise.resolve(supabase.rpc("track_visit", { p_slug: slug })).catch(() => { /* ignore */ });
}

// ---------------------------------------------------------------- images (Supabase Storage)
export async function uploadImage(file: File): Promise<string> {
  const org = activeOrg();
  const blob = await compressImage(file);
  const ext = blob.type === "image/png" ? "png" : "jpg";
  const path = `${org.id}/${crypto.randomUUID()}.${ext}`;
  const up = await supabase.storage.from("media").upload(path, blob, { contentType: blob.type, cacheControl: "31536000" });
  if (up.error) fail(up.error.message);
  return supabase.storage.from("media").getPublicUrl(path).data.publicUrl;
}

// ---------------------------------------------------------------- super admin
export async function setOrgStatus(orgId: string, status: Org["status"]) {
  unwrap(await supabase.rpc("admin_set_status", { p_org: orgId, p_status: status }));
  await refresh();
}

export async function setOrgPlan(orgId: string, plan: Plan) {
  unwrap(await supabase.rpc("admin_set_plan", { p_org: orgId, p_plan: plan }));
  await refresh();
}

export async function deleteOrg(orgId: string) {
  unwrap(await supabase.rpc("admin_delete_org", { p_org: orgId }));
  await refresh();
}

export { DEFAULT_THEME };