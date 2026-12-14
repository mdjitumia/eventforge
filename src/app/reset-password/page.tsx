"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCircle2, KeyRound } from "lucide-react";
import { completePasswordReset } from "@/lib/api";
import { Button, Card, Field, inputCls, useRun } from "@/components/ui";
import { PLATFORM_NAME } from "@/lib/config";

export default function ResetPasswordPage() {
  const router = useRouter();
  const run = useRun();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (password !== confirm) {
      await run(async () => { throw new Error("Passwords do not match."); });
      return;
    }
    setBusy(true);
    const ok = await run(async () => {
      await completePasswordReset(password);
      return true;
    }, "Password updated successfully.");
    setBusy(false);
    if (ok) {
      setDone(true);
      setTimeout(() => router.push("/login"), 1800);
    }
  }

  return (
    <div className="grid min-h-screen place-items-center bg-gradient-to-br from-indigo-50 to-white p-4">
      <Card className="w-full max-w-md p-8">
        <Link href="/" className="text-sm font-bold text-indigo-600">{PLATFORM_NAME}</Link>
        {done ? (
          <div className="mt-6 text-center">
            <div className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-emerald-100 text-emerald-600">
              <CheckCircle2 size={24} />
            </div>
            <h1 className="mt-4 text-xl font-bold text-slate-900">Password updated</h1>
            <p className="mt-2 text-sm text-slate-500">Redirecting you to sign in…</p>
          </div>
        ) : (
          <>
            <div className="mt-4 flex items-center gap-2">
              <KeyRound size={20} className="text-indigo-600" />
              <h1 className="text-2xl font-bold">Choose a new password</h1>
            </div>
            <p className="mt-1 text-sm text-slate-500">Enter a new password of at least 8 characters for your account.</p>
            <form onSubmit={submit} className="mt-6 space-y-4">
              <Field label="New password" help="At least 8 characters.">
                <input className={inputCls} type="password" value={password} onChange={(e) => setPassword(e.target.value)} minLength={8} required />
              </Field>
              <Field label="Confirm new password">
                <input className={inputCls} type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} minLength={8} required />
              </Field>
              <Button className="w-full" disabled={busy}>
                {busy ? "Updating…" : "Update password"}
              </Button>
            </form>
          </>
        )}
      </Card>
    </div>
  );
}
