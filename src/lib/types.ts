export type Plan = "free" | "pro" | "enterprise";

export const PLAN_LIMITS: Record<Plan, { label: string; events: number; registrations: number }> = {
  free: { label: "Free", events: 3, registrations: 100 },
  pro: { label: "Pro", events: 20, registrations: 2000 },
  enterprise: { label: "Enterprise", events: 999, registrations: 100000 },
};

export type SectionType =
  | "hero" | "about" | "events" | "schedule" | "speakers" | "workshop" | "sponsors"
  | "partners" | "venue" | "previous" | "gallery" | "faq" | "contact" | "cta" | "text";

export interface Section {
  id: string;
  type: SectionType;
  visible: boolean;
  isSample: boolean;
  navLabel: string; // empty = not shown in navbar
  data: Record<string, any>;
}

export interface Theme {
  primary: string;
  secondary: string;
  accent: string;
  mode: "light" | "dark";
  font: "modern" | "elegant" | "tech" | "friendly";
  radius: "sharp" | "soft" | "round";
}

export interface Branding {
  orgName: string;
  shortName: string;
  tagline: string;
  logo: string;
  announcement: string;
  theme: Theme;
}

export interface FooterConfig {
  about: string;
  email: string;
  phone: string;
  address: string;
  socials: { platform: string; url: string }[];
  copyright: string;
}

export interface SiteConfig {
  branding: Branding;
  sections: Section[];
  footer: FooterConfig;
  seo: { title: string; description: string };
}

export interface Prize { place: string; amount: string }
export interface Resource { label: string; url: string; type: string }

export interface OrgEvent {
  id: string;
  slug: string;
  code: string;
  title: string;
  tagline: string;
  description: string;
  about: string;
  banner: string;
  date: string;
  time: string;
  location: string;
  startDate: string; // ISO local datetime, for countdown
  tags: string[];
  registrationFee: string;
  feeAmount: number;
  prizes: Prize[];
  totalPrizePool: string;
  eligibility: string;
  teamSize: string;
  maxMembers: number;
  perks: string[];
  whyJoin: string[];
  process: { title: string; detail: string }[];
  resources: Resource[];
  registrationOpen: boolean;
  featured: boolean;
  isSample: boolean;
  archived?: boolean;
}

export interface Snapshot {
  site: SiteConfig;
  events: OrgEvent[];
}

export interface Member { name: string; email: string; phone: string; institution: string; studentId: string }

export interface Registration {
  id: string;
  eventId: string;
  eventTitle: string;
  teamName: string;
  members: Member[];
  paymentMethod: string;
  senderNumber: string;
  txnId: string;
  amount: number;
  status: "pending" | "verified" | "rejected";
  ticketCode?: string;
  checkedInAt?: string;
  checkedInBy?: string;
  createdAt: string;
}

export type TeamRole = "organizer" | "judge" | "volunteer";

export interface OrgInvite {
  id: string;
  orgId: string;
  email: string;
  name: string;
  role: TeamRole;
  assignedEvents: string[];
  status: "pending" | "accepted" | "revoked";
  acceptedUserId?: string;
  createdAt: string;
  acceptedAt?: string;
}

export interface PortalParticipant {
  id: string;
  name: string;
  email: string;
  phone: string;
  institution: string;
  studentId: string;
}

export interface PortalSession {
  orgId: string;
  userId: string;
  email: string;
  staffRole: "owner" | TeamRole | null;
  staffName: string | null;
  assignedEvents: string[];
  isParticipant: boolean;
  registrationCount: number;
  participant: PortalParticipant | null;
}

export interface JudgeInviteCheck {
  invited: boolean;
  status?: "pending" | "accepted";
  role?: "owner" | TeamRole;
  name?: string;
  reason?: string;
}

export type CheckLevel = "pass" | "warn" | "fail";

export interface PreEvalCheckItem {
  id: string;
  label: string;
  status: CheckLevel;
  detail: string;
  points: number;
  maxPoints: number;
}

export interface PreEvalRepoMeta {
  provider: "github" | "gitlab" | "other";
  fullName?: string;
  language?: string | null;
  defaultBranch?: string;
  stars?: number;
  sizeKb?: number;
  pushedAt?: string;
  license?: string | null;
  isFork?: boolean;
  hasReadme?: boolean;
  readmeBytes?: number;
}

export interface PreEvalReport {
  checkedAt: string;
  score: number;
  status: CheckLevel;
  summary: string;
  repoMeta?: PreEvalRepoMeta;
  checks: PreEvalCheckItem[];
}

export interface ProjectSubmission {
  id: string;
  orgId: string;
  eventId: string;
  eventTitle: string;
  registrationId: string;
  teamName: string;
  submittedByEmail: string;
  title: string;
  tagline: string;
  summary: string;
  repoUrl: string;
  demoUrl: string;
  videoUrl: string;
  slidesUrl: string;
  techStack: string[];
  checkReport: PreEvalReport;
  checkScore: number;
  checkStatus: CheckLevel;
  revision: number;
  status: "submitted" | "flagged";
  createdAt: string;
  updatedAt: string;
}

export type AvailabilityMode = "full" | "part" | "remote";

export interface TeamMatchingProfile {
  id: string;
  orgId: string;
  eventId: string;
  eventTitle: string;
  userId: string;
  email?: string | null;
  displayName: string;
  institution: string;
  roleTitle: string;
  skills: string[];
  lookingFor: string[];
  bio: string;
  githubUrl: string;
  availability: AvailabilityMode;
  isOpen: boolean;
  createdAt: string;
  updatedAt: string;
}

export type ProposalStatus = "pending" | "accepted" | "declined" | "withdrawn";

export interface TeamProposal {
  id: string;
  orgId: string;
  eventId: string;
  eventTitle: string;
  senderUserId: string;
  senderName: string;
  senderEmail?: string | null;
  receiverUserId: string;
  receiverName: string;
  receiverEmail?: string | null;
  proposedTeamName: string;
  message: string;
  status: ProposalStatus;
  createdAt: string;
  respondedAt?: string | null;
}

export interface TeamMatchingState {
  myProfiles: TeamMatchingProfile[];
  pool: TeamMatchingProfile[];
  proposals: TeamProposal[];
}

export interface RubricCriterion {
  id: string;
  label: string;
  description: string;
  maxScore: number;
}

export interface EventRubric {
  eventId: string;
  criteria: RubricCriterion[];
  updatedAt?: string;
}

export interface JudgeScore {
  id: string;
  orgId: string;
  eventId: string;
  submissionId: string;
  registrationId: string;
  judgeUserId: string;
  judgeEmail: string;
  judgeName: string;
  criteriaScores: Record<string, number>;
  totalScore: number;
  maxPossible: number;
  feedback: string;
  isLocked: boolean;
  lockedAt?: string | null;
  unlockedBy?: string | null;
  unlockedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface JudgeWorkbenchData {
  submissions: ProjectSubmission[];
  rubrics: EventRubric[];
  myScores: JudgeScore[];
}

export interface OrgJudgingOverview {
  submissions: ProjectSubmission[];
  rubrics: EventRubric[];
  scores: JudgeScore[];
}

export interface LeaderboardEntry {
  rank: number;
  submissionId: string;
  registrationId: string;
  teamName: string;
  projectTitle: string;
  tagline: string;
  repoUrl: string;
  demoUrl: string;
  techStack: string[];
  avgScore: number;
  maxPossible: number;
  judgeCount: number;
  lockedCount: number;
  checkScore: number;
  awardLabel: string;
}

export interface PublishedResult {
  id: string;
  orgId: string;
  eventId: string;
  eventTitle: string;
  isPublished: boolean;
  publishedAt?: string | null;
  publishedBy?: string | null;
  announcement: string;
  rankings: LeaderboardEntry[];
  updatedAt: string;
}

export type CheckInOutcome = "checked_in" | "duplicate" | "unverified" | "not_found" | "undone";

export interface CheckInResult {
  outcome: CheckInOutcome;
  message: string;
  registration?: {
    id: string;
    eventId: string;
    eventTitle: string;
    teamName: string;
    members: Member[];
    status: Registration["status"];
    ticketCode?: string;
    checkedInAt?: string | null;
    checkedInBy?: string | null;
  };
}

export interface Org {
  id: string;
  slug: string;
  owner: { name: string; email: string };
  plan: Plan;
  status: "active" | "suspended";
  createdAt: string;
  publishedAt?: string;
  version: number;
  visits: number;
  draft: Snapshot;
  published?: Snapshot;
  registrations: Registration[];
  invites: OrgInvite[];
}

export interface AuditEntry {
  id: string;
  at: string;
  actor: string;
  orgId?: string;
  orgName?: string;
  action: string;
  detail: string;
}

export type Session = { role: "super" } | { role: "org"; orgId: string } | null;

export interface DB {
  orgs: Org[];
  audit: AuditEntry[];
  session: Session;
}
