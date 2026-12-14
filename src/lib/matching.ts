import type { TeamMatchingProfile } from "./types";

export interface MatchBreakdown {
  score: number;
  reasons: string[];
}

function normTokens(list: string[], extra = ""): string[] {
  const raw = [...list, ...(extra ? extra.split(/[/,&]+/) : [])];
  return Array.from(
    new Set(
      raw
        .map((s) => s.trim().toLowerCase())
        .filter((s) => s.length >= 2),
    ),
  );
}

function overlaps(needles: string[], haystack: string[]): string[] {
  const hits: string[] = [];
  for (const n of needles) {
    if (haystack.some((h) => h === n || h.includes(n) || n.includes(h))) {
      hits.push(n);
    }
  }
  return hits;
}

/**
 * Computes a transparent 0-100% compatibility score between the current participant's
 * opt-in profile and a candidate teammate in the same event.
 */
export function computeSmartMatch(
  mine: TeamMatchingProfile | undefined,
  candidate: TeamMatchingProfile,
): MatchBreakdown {
  const reasons: string[] = [];

  if (!mine) {
    // Baseline profile completeness score when viewer hasn't opted in yet
    let base = 50;
    if (candidate.skills.length >= 2) {
      base += 15;
      reasons.push(`${candidate.skills.length} listed skills`);
    }
    if (candidate.roleTitle) {
      base += 10;
      reasons.push(candidate.roleTitle);
    }
    if (candidate.bio.trim().length >= 20) base += 10;
    if (candidate.githubUrl.trim()) {
      base += 10;
      reasons.push("Portfolio / GitHub linked");
    }
    return { score: Math.min(95, base), reasons: reasons.slice(0, 3) };
  }

  let score = 20; // base score for same event & open status

  const mySkills = normTokens(mine.skills, mine.roleTitle);
  const myNeeds = normTokens(mine.lookingFor);
  const candSkills = normTokens(candidate.skills, candidate.roleTitle);
  const candNeeds = normTokens(candidate.lookingFor);

  // 1. Candidate has skills I am looking for (up to 25 pts)
  const candFillsMyNeed = overlaps(myNeeds, candSkills);
  if (candFillsMyNeed.length > 0) {
    const pts = Math.min(25, Math.round((candFillsMyNeed.length / Math.max(1, myNeeds.length)) * 25) + 6);
    score += Math.min(25, pts);
    reasons.push(`Has ${candFillsMyNeed.slice(0, 2).join(", ")}`);
  } else if (myNeeds.length === 0 && candidate.skills.length > 0) {
    score += 12;
  }

  // 2. I have skills the candidate is looking for (up to 20 pts)
  const iFillCandNeed = overlaps(candNeeds, mySkills);
  if (iFillCandNeed.length > 0) {
    const pts = Math.min(20, Math.round((iFillCandNeed.length / Math.max(1, candNeeds.length)) * 20) + 5);
    score += Math.min(20, pts);
    reasons.push(`Needs your ${iFillCandNeed.slice(0, 2).join(", ")}`);
  } else if (candNeeds.length === 0) {
    score += 10;
  }

  // 3. Complementary role diversity (up to 15 pts)
  const myRole = mine.roleTitle.trim().toLowerCase();
  const candRole = candidate.roleTitle.trim().toLowerCase();
  if (myRole && candRole && myRole !== candRole) {
    score += 15;
    reasons.push("Complementary role");
  } else if (candRole) {
    score += 7;
  }

  // 4. Availability alignment (up to 10 pts)
  if (mine.availability === candidate.availability) {
    score += 10;
    reasons.push(
      candidate.availability === "full"
        ? "Full-time match"
        : candidate.availability === "remote"
          ? "Remote friendly"
          : "Part-time match",
    );
  } else {
    score += 4;
  }

  // 5. Same institution / portfolio bonus (up to 10 pts)
  if (
    mine.institution.trim() &&
    candidate.institution.trim() &&
    mine.institution.trim().toLowerCase() === candidate.institution.trim().toLowerCase()
  ) {
    score += 6;
    reasons.push("Same institution");
  }
  if (candidate.githubUrl.trim()) {
    score += 4;
  }

  return {
    score: Math.max(25, Math.min(99, Math.round(score))),
    reasons: reasons.slice(0, 3),
  };
}
