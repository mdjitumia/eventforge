"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { signupOrg } from "@/lib/api";
import { PLAN_LIMITS, type Plan } from "@/lib/types";
import { Button, Card, Field, inputCls, useRun } from "@/components/ui";
import { PLATFORM_NAME } from "@/lib/config";
import { cn, slugify, validateSlug } from "@/lib/utils";

const PLAN_OPTIONS: Array<{ id: Plan; price: string; perk: string }> = [
  { id: "free", price: "৳0 / event", perk: "Up to 3 events · 100 registrations" },
  { id: "pro", price: "Popular", perk: "Up to 20 events · 2,000 registrations" },
  { id: "enterprise", price: "Campus", perk: "Unlimited events · 100k registrations" },
];

export default function SignupPage() {
  const router = useRouter();
  const run = useRun();
  const [f, setF] = useState<{ orgName: string; slug: string; ownerName: string; email: string; password: string; plan: Plan }>({
    orgName: "", slug: "", ownerName: "", email: "", password: "", plan: "free",
  });
  const [slugTouched, setSlugTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const slugErr = f.slug ? validateSlug(f.slug) : null;
  const set = (k: "orgName" | "slug" | "ownerName" | "email" | "password", v: string) =>
    setF((s) => ({ ...s, [k]: v, ...(k === "orgName" && !slugTouched ? { slug: slugify(v) } : {}) }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const ok = await run(async () => { await signupOrg(f); return true; });
    setBusy(false);
    if (ok) router.push("/dashboard");
  }

  return (
    <div className="grid min-h-screen place-items-center bg-gradient-to-br from-indigo-50 to-white p-4">
      <Card className="w-full max-w-xl p-8">
        <Link href="/" className="text-sm font-bold text-indigo-600">{PLATFORM_NAME}</Link>
        <h1 className="mt-2 text-2xl font-bold">Create your organization</h1>
        <p className="mt-1 text-sm text-slate-500">You get a complete base event website with sample content, ready to customize.</p>
        <form onSubmit={submit} className="mt-6 space-y-4">
          <Field label="Organization / event name">
            <input className={inputCls} value={f.orgName} onChange={(e) => set("orgName", e.target.value)} placeholder="e.g. Tech Innovators Club" required />
          </Field>
          <Field label="Your site address" help={slugErr ?? undefined}>
            <div className="flex items-center rounded-lg border border-slate-300 bg-white focus-within:border-indigo-500 focus-within:ring-2 focus-within:ring-indigo-200">
              <span className="pl-3 text-sm text-slate-400">/o/</span>
              <input className="w-full rounded-lg bg-transparent px-1 py-2 text-sm focus:outline-none" value={f.slug} onChange={(e) => { setSlugTouched(true); set("slug", e.target.value.toLowerCase()); }} required />
            </div>
          </Field>

          <Field label="Choose your plan">
            <div className="grid gap-2.5 sm:grid-cols-3">
              {PLAN_OPTIONS.map((p) => {
                const active = f.plan === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setF((s) => ({ ...s, plan: p.id }))}
                    className={cn(
                      "rounded-xl border p-3 text-left transition",
                      active
                        ? "border-indigo-500 bg-indigo-50/70 ring-2 ring-indigo-200"
                        : "border-slate-200 bg-white hover:border-slate-300",
                    )}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-bold text-slate-900">{PLAN_LIMITS[p.id].label}</span>
                      {active && <Check size={14} className="text-indigo-600" />}
                    </div>
                    <p className="mt-0.5 text-[11px] font-semibold text-indigo-600">{p.price}</p>
                    <p className="mt-1 text-[11px] text-slate-500">{p.perk}</p>
                  </button>
                );
              })}
            </div>
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Your name"><input className={inputCls} value={f.ownerName} onChange={(e) => set("ownerName", e.target.value)} required /></Field>
            <Field label="Email"><input className={inputCls} type="email" value={f.email} onChange={(e) => set("email", e.target.value)} required /></Field>
          </div>
          <Field label="Password" help="At least 8 characters.">
            <input className={inputCls} type="password" value={f.password} onChange={(e) => set("password", e.target.value)} required minLength={8} />
          </Field>
          <Button className="w-full" disabled={busy || !!slugErr}>{busy ? "Creating…" : "Create organization"}</Button>
        </form>
        <p className="mt-5 text-center text-sm text-slate-500">Already have an account? <Link href="/login" className="font-semibold text-indigo-600">Sign in</Link></p>
      </Card>
    </div>
  );
}
