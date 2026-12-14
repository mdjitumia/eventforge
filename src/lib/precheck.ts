import type { CheckLevel, PreEvalCheckItem, PreEvalRepoMeta, PreEvalReport } from "./types";

export interface SubmissionDraftInput {
  title: string;
  tagline: string;
  summary: string;
  repoUrl: string;
  demoUrl: string;
  videoUrl: string;
  slidesUrl: string;
  techStack: string[];
}

function parseUrlSafe(raw: string): URL | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const u = new URL(withProto);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    if (!u.hostname || !u.hostname.includes(".")) return null;
    return u;
  } catch {
    return null;
  }
}

export function parseGitHubRepo(raw: string): { owner: string; repo: string } | null {
  const u = parseUrlSafe(raw);
  if (!u) return null;
  const host = u.hostname.toLowerCase().replace(/^www\./, "");
  if (host !== "github.com") return null;
  const parts = u.pathname.split("/").filter(Boolean);
  if (parts.length < 2) return null;
  const owner = parts[0];
  const repo = parts[1].replace(/\.git$/i, "");
  if (!owner || !repo) return null;
  return { owner, repo };
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 5500): Promise<{ ok: boolean; status: number; data: any }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { Accept: "application/vnd.github+json" },
      signal: ctrl.signal,
    });
    let data: any = null;
    try { data = await res.json(); } catch { /* ignore */ }
    return { ok: res.ok, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: null };
  } finally {
    clearTimeout(timer);
  }
}

function daysSince(iso?: string): number | null {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return null;
  return Math.max(0, Math.floor((Date.now() - t) / 86400000));
}

/**
 * Runs EventForge's Automated Pre-Evaluation Check against a project submission.
 * Performs live GitHub public API verification (repository visibility, README presence,
 * push activity, license & primary language) plus structured completeness checks.
 */
export async function runPreEvaluationCheck(input: SubmissionDraftInput): Promise<PreEvalReport> {
  const checks: PreEvalCheckItem[] = [];
  let repoMeta: PreEvalRepoMeta | undefined;
  let criticalFail = false;

  // 1. Project Identity & Abstract (max 15 pts)
  const titleLen = input.title.trim().length;
  const summaryLen = input.summary.trim().length;
  if (titleLen >= 3 && summaryLen >= 40) {
    checks.push({
      id: "identity",
      label: "Project title & problem summary",
      status: "pass",
      detail: `Clear title and ${summaryLen}-character abstract provided for judges.`,
      points: 15,
      maxPoints: 15,
    });
  } else if (titleLen >= 3 && summaryLen >= 15) {
    checks.push({
      id: "identity",
      label: "Project title & problem summary",
      status: "warn",
      detail: "Summary is brief. Aim for 40+ characters describing problem, solution, and impact.",
      points: 9,
      maxPoints: 15,
    });
  } else {
    checks.push({
      id: "identity",
      label: "Project title & problem summary",
      status: "fail",
      detail: "Add a descriptive project title and a short summary (at least 40 characters).",
      points: titleLen >= 3 ? 4 : 0,
      maxPoints: 15,
    });
  }

  // 2. Source Repository URL (max 15 pts)
  const repoUrlObj = parseUrlSafe(input.repoUrl);
  const gh = parseGitHubRepo(input.repoUrl);
  if (!input.repoUrl.trim()) {
    checks.push({
      id: "repo_url",
      label: "Source repository link",
      status: "warn",
      detail: "No repository URL provided. Recommended for technical tracks so judges can verify code.",
      points: 4,
      maxPoints: 15,
    });
  } else if (!repoUrlObj) {
    criticalFail = true;
    checks.push({
      id: "repo_url",
      label: "Source repository link",
      status: "fail",
      detail: "Invalid URL format. Provide a full HTTPS link (e.g. https://github.com/owner/repo).",
      points: 0,
      maxPoints: 15,
    });
  } else {
    const host = repoUrlObj.hostname.toLowerCase();
    const provider: PreEvalRepoMeta["provider"] = host.includes("github.com")
      ? "github"
      : host.includes("gitlab.com")
        ? "gitlab"
        : "other";
    repoMeta = { provider };
    checks.push({
      id: "repo_url",
      label: "Source repository link",
      status: "pass",
      detail: gh
        ? `Valid GitHub repository detected (${gh.owner}/${gh.repo}).`
        : `Valid repository URL on ${repoUrlObj.hostname}.`,
      points: 15,
      maxPoints: 15,
    });
  }

  // 3. Live Repository Accessibility & Metadata (max 25 pts)
  // 4. README Documentation Check (max 15 pts)
  // 5. Codebase Size & Recent Activity (max 10 pts)
  if (gh) {
    const repoRes = await fetchJsonWithTimeout(`https://api.github.com/repos/${gh.owner}/${gh.repo}`);
    if (repoRes.ok && repoRes.data) {
      const d = repoRes.data;
      repoMeta = {
        provider: "github",
        fullName: d.full_name || `${gh.owner}/${gh.repo}`,
        language: d.language ?? null,
        defaultBranch: d.default_branch || "main",
        stars: Number(d.stargazers_count ?? 0),
        sizeKb: Number(d.size ?? 0),
        pushedAt: d.pushed_at ?? undefined,
        license: d.license?.spdx_id ?? null,
        isFork: Boolean(d.fork),
      };

      checks.push({
        id: "repo_live",
        label: "Public repository reachability",
        status: "pass",
        detail: `Public repo verified (${repoMeta.fullName}${repoMeta.language ? ` · ${repoMeta.language}` : ""}${repoMeta.license ? ` · ${repoMeta.license}` : ""}).`,
        points: 25,
        maxPoints: 25,
      });

      // README check
      const readmeRes = await fetchJsonWithTimeout(`https://api.github.com/repos/${gh.owner}/${gh.repo}/readme`);
      if (readmeRes.ok && readmeRes.data) {
        const bytes = Number(readmeRes.data.size ?? 0);
        repoMeta.hasReadme = true;
        repoMeta.readmeBytes = bytes;
        if (bytes >= 300) {
          checks.push({
            id: "readme",
            label: "README documentation",
            status: "pass",
            detail: `${readmeRes.data.name || "README.md"} found (${(bytes / 1024).toFixed(1)} KB).`,
            points: 15,
            maxPoints: 15,
          });
        } else {
          checks.push({
            id: "readme",
            label: "README documentation",
            status: "warn",
            detail: `${readmeRes.data.name || "README.md"} is very short (${bytes} bytes). Add setup and architecture notes.`,
            points: 9,
            maxPoints: 15,
          });
        }
      } else if (readmeRes.status === 404) {
        repoMeta.hasReadme = false;
        checks.push({
          id: "readme",
          label: "README documentation",
          status: "fail",
          detail: "No README.md found in repository root. Judges look for setup instructions and overview.",
          points: 0,
          maxPoints: 15,
        });
      } else {
        checks.push({
          id: "readme",
          label: "README documentation",
          status: "warn",
          detail: "Could not verify README right now (GitHub API rate limit or network timeout).",
          points: 10,
          maxPoints: 15,
        });
      }

      // Activity & non-empty codebase check
      const ageDays = daysSince(repoMeta.pushedAt);
      const sizeKb = repoMeta.sizeKb ?? 0;
      if (sizeKb <= 0) {
        checks.push({
          id: "activity",
          label: "Repository content & commit activity",
          status: "fail",
          detail: "Repository appears to be empty (0 KB). Push your source code before judging.",
          points: 0,
          maxPoints: 10,
        });
      } else if (ageDays !== null && ageDays > 180) {
        checks.push({
          id: "activity",
          label: "Repository content & commit activity",
          status: "warn",
          detail: `Repo has ${sizeKb} KB, last pushed ${ageDays} days ago. Confirm latest event work is pushed.`,
          points: 6,
          maxPoints: 10,
        });
      } else {
        checks.push({
          id: "activity",
          label: "Repository content & commit activity",
          status: "pass",
          detail: `Active codebase (${sizeKb} KB${ageDays !== null ? ` · last push ${ageDays === 0 ? "today" : `${ageDays}d ago`}` : ""}${repoMeta.isFork ? " · forked repo" : ""}).`,
          points: 10,
          maxPoints: 10,
        });
      }
    } else if (repoRes.status === 404) {
      criticalFail = true;
      checks.push({
        id: "repo_live",
        label: "Public repository reachability",
        status: "fail",
        detail: `GitHub returned 404 for ${gh.owner}/${gh.repo}. Verify the link or change repository visibility from Private to Public.`,
        points: 0,
        maxPoints: 25,
      });
      checks.push({
        id: "readme",
        label: "README documentation",
        status: "fail",
        detail: "Skipped because the repository is private or unreachable.",
        points: 0,
        maxPoints: 15,
      });
      checks.push({
        id: "activity",
        label: "Repository content & commit activity",
        status: "fail",
        detail: "Skipped because the repository is private or unreachable.",
        points: 0,
        maxPoints: 10,
      });
    } else {
      checks.push({
        id: "repo_live",
        label: "Public repository reachability",
        status: "warn",
        detail: repoRes.status === 403
          ? "GitHub API public rate limit reached; URL format looks valid and can be opened manually."
          : "Live GitHub probe timed out; URL format is valid and will be opened directly by judges.",
        points: 18,
        maxPoints: 25,
      });
      checks.push({
        id: "readme",
        label: "README documentation",
        status: "warn",
        detail: "Could not inspect README automatically right now.",
        points: 10,
        maxPoints: 15,
      });
      checks.push({
        id: "activity",
        label: "Repository content & commit activity",
        status: "warn",
        detail: "Commit metadata unavailable during automatic check.",
        points: 7,
        maxPoints: 10,
      });
    }
  } else if (repoUrlObj) {
    // Non-GitHub repository (GitLab, Bitbucket, custom Git host)
    checks.push({
      id: "repo_live",
      label: "Public repository reachability",
      status: "warn",
      detail: `Hosted on ${repoUrlObj.hostname} (automated metadata probe supports GitHub; judges can inspect manually).`,
      points: 18,
      maxPoints: 25,
    });
    checks.push({
      id: "readme",
      label: "README documentation",
      status: "warn",
      detail: "Ensure a clear README is visible at the root of your repository.",
      points: 10,
      maxPoints: 15,
    });
    checks.push({
      id: "activity",
      label: "Repository content & commit activity",
      status: "warn",
      detail: "Confirm your latest commits are pushed to the default branch.",
      points: 7,
      maxPoints: 10,
    });
  } else {
    checks.push({
      id: "repo_live",
      label: "Public repository reachability",
      status: "warn",
      detail: "No repository linked for automated verification.",
      points: 10,
      maxPoints: 25,
    });
    checks.push({
      id: "readme",
      label: "README documentation",
      status: "warn",
      detail: "Add a repository with README or attach slides/documentation below.",
      points: 6,
      maxPoints: 15,
    });
    checks.push({
      id: "activity",
      label: "Repository content & commit activity",
      status: "warn",
      detail: "No source repository attached.",
      points: 5,
      maxPoints: 10,
    });
  }

  // 6. Live Demo / Deployment URL (max 10 pts)
  const demoUrlObj = parseUrlSafe(input.demoUrl);
  if (!input.demoUrl.trim()) {
    checks.push({
      id: "demo_url",
      label: "Live demo / deployment URL",
      status: "warn",
      detail: "Optional, but attaching a deployed link (Vercel/Netlify/Render) speeds up judging.",
      points: 5,
      maxPoints: 10,
    });
  } else if (!demoUrlObj || /^(localhost|127\.0\.0\.1)$/i.test(demoUrlObj.hostname)) {
    checks.push({
      id: "demo_url",
      label: "Live demo / deployment URL",
      status: "fail",
      detail: "Demo link must be a public HTTPS URL (localhost links cannot be opened by judges).",
      points: 0,
      maxPoints: 10,
    });
  } else {
    checks.push({
      id: "demo_url",
      label: "Live demo / deployment URL",
      status: "pass",
      detail: `Public demo URL verified (${demoUrlObj.hostname}).`,
      points: 10,
      maxPoints: 10,
    });
  }

  // 7. Supporting Pitch Materials & Tech Stack (max 10 pts)
  const hasVideo = Boolean(parseUrlSafe(input.videoUrl));
  const hasSlides = Boolean(parseUrlSafe(input.slidesUrl));
  const stackCount = input.techStack.filter(Boolean).length;
  const badVideo = Boolean(input.videoUrl.trim()) && !hasVideo;
  const badSlides = Boolean(input.slidesUrl.trim()) && !hasSlides;

  if (badVideo || badSlides) {
    checks.push({
      id: "materials",
      label: "Pitch deck, demo video & tech stack",
      status: "fail",
      detail: "One of your video or slides links is not a valid HTTPS URL.",
      points: 2,
      maxPoints: 10,
    });
  } else if ((hasVideo || hasSlides) && stackCount >= 2) {
    checks.push({
      id: "materials",
      label: "Pitch deck, demo video & tech stack",
      status: "pass",
      detail: `Tech stack (${stackCount} tags) and ${[hasVideo && "demo video", hasSlides && "slides/docs"].filter(Boolean).join(" + ")} attached.`,
      points: 10,
      maxPoints: 10,
    });
  } else if (stackCount >= 1 || hasVideo || hasSlides) {
    checks.push({
      id: "materials",
      label: "Pitch deck, demo video & tech stack",
      status: "warn",
      detail: "Add tech stack tags and a pitch deck or walkthrough video for stronger judge context.",
      points: 6,
      maxPoints: 10,
    });
  } else {
    checks.push({
      id: "materials",
      label: "Pitch deck, demo video & tech stack",
      status: "warn",
      detail: "No tech stack tags, demo video, or pitch deck attached yet.",
      points: 3,
      maxPoints: 10,
    });
  }

  const totalPoints = checks.reduce((s, c) => s + c.points, 0);
  const maxPoints = checks.reduce((s, c) => s + c.maxPoints, 0) || 100;
  const score = Math.round((totalPoints / maxPoints) * 100);
  const failCount = checks.filter((c) => c.status === "fail").length;

  let status: CheckLevel;
  let summary: string;
  if (!criticalFail && failCount === 0 && score >= 75) {
    status = "pass";
    summary = "Submission passed automated pre-evaluation checks and is ready for judges.";
  } else if (criticalFail || score < 45) {
    status = "fail";
    summary = "Critical issues detected (such as an invalid or private repository). Fix before judging.";
  } else {
    status = "warn";
    summary = "Submission is valid, with minor recommendations to improve judge readiness.";
  }

  return {
    checkedAt: new Date().toISOString(),
    score,
    status,
    summary,
    repoMeta,
    checks,
  };
}
