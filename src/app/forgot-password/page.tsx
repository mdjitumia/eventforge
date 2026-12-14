"use client";
import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, KeyRound } from "lucide-react";
import { requestPasswordReset } from "@/lib/api";
import { Button, Card, Field, inputCls, useRun } from "@/components/ui";
import { PLATFORM_NAME } from "@/lib/config";

export default function ForgotPasswordPage() {
  const run = useRun();
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const ok = await run(async () => {
      await requestPasswordReset(email);
      return true;
    });
    setBusy(false);
    if (ok) setSent(true);
  }

  return (
    <div className="grid min-h-screen place-items-center bg-gradient-to-br from-indigo-50 to-white p-4">
      <Card className="w-full max-w-md p-8">
        <Link href="/" className="text-sm font-bold text-indigo-600">{PLATFORM_NAME}</Link>
        {sent ? (
          <div className="mt-6 text-center">
            <div className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-emerald-100 text-emerald-600">
              <CheckCircle2 size={24} />
            </div>
            <h1 className="mt-4 text-xl font-bold text-slate-900">Reset link sent</h1>
            <p className="mt-2 text-sm text-slate-500">
              If an account exists for <span className="font-medium text-slate-700">{email}</span>, a password reset link has been sent to that email.
            </p>
            <div className="mt-6">
              <Link href="/login" className="inline-flex items-center gap-1.5 text-sm font-semibold text-indigo-600 hover:underline">
                <ArrowLeft size={15} /> Back to sign in
              </Link>
            </div>
          </div>
        ) : (
          <>
            <div className="mt-4 flex items-center gap-2">
              <KeyRound size={20} className="text-indigo-600" />
              <h1 className="text-2xl font-bold">Reset your password</h1>
            </div>
            <p className="mt-1 text-sm text-slate-500">
              Enter the email linked to your Organization, Participant, or Judge account and we&apos;ll send a reset link.
            </p>
            <form onSubmit={submit} className="mt-6 space-y-4">
              <Field label="Email">
                <input
                  className={inputCls}
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  required
                />
              </Field>
              <Button className="w-full" disabled={busy}>
                {busy ? "Sending reset link…" : "Send reset link"}
              </Button>
            </form>
            <p className="mt-5 text-center text-sm text-slate-500">
              Remembered it? <Link href="/login" className="font-semibold text-indigo-600">Sign in</Link>
            </p>
          </>
        )}
      </Card>
    </div>
  );
}
