"use client";
import { useState } from "react";
import { Check, Copy, Gavel, Pencil, ShieldCheck, Trash2, UserPlus, Users } from "lucide-react";
import { useCurrentOrg } from "@/lib/store";
import { inviteTeamMember, removeTeamMember, updateTeamMemberRole } from "@/lib/api";
import type { OrgInvite, TeamRole } from "@/lib/types";
import { Badge, Button, Card, Confirm, Empty, Field, inputCls, Modal, PageTitle, useRun, useToast } from "@/components/ui";
import { cn } from "@/lib/utils";

const ROLE_META: Record<TeamRole, { label: string; tone: "purple" | "indigo" | "blue"; desc: string }> = {
  judge: { label: "Judge", tone: "purple", desc: "Evaluates assigned submissions, reviews check reports, and locks scores." },
  organizer: { label: "Organizer", tone: "indigo", desc: "Co-manages events, registrations, and judging workflows." },
  volunteer: { label: "Volunteer", tone: "blue", desc: "Handles venue QR ticket check-in and participant support." },
};

export default function TeamPage() {
  const org = useCurrentOrg()!;
  const run = useRun();
  const toast = useToast();

  const events = org.draft.events;
  const invites = org.invites ?? [];

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<TeamRole>("judge");
  const [assignedEvents, setAssignedEvents] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const [editing, setEditing] = useState<OrgInvite | null>(null);
  const [editRole, setEditRole] = useState<TeamRole>("judge");
  const [editEvents, setEditEvents] = useState<string[]>([]);
  const [removing, setRemoving] = useState<OrgInvite | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const toggleEvent = (list: string[], id: string) =>
    list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

  const eventTitleById = (id: string) => events.find((e) => e.id === id)?.title ?? id;

  function portalLoginUrl(invEmail?: string) {
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    const qs = invEmail ? `?tab=judge&email=${encodeURIComponent(invEmail)}` : "?tab=judge";
    return `${origin}/o/${org.slug}/login${qs}`;
  }

  async function copyLink(inv: OrgInvite) {
    try {
      await navigator.clipboard.writeText(portalLoginUrl(inv.email));
      setCopiedId(inv.id);
      toast.success("Judge login link copied to clipboard.");
      setTimeout(() => setCopiedId((cur) => (cur === inv.id ? null : cur)), 2500);
    } catch {
      toast.error("Could not copy link.");
    }
  }

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const id = await run(
      () => inviteTeamMember({ name, email, role, assignedEvents }),
      `${name.trim()} invited as ${ROLE_META[role].label}.`
    );
    setBusy(false);
    if (id) {
      setName("");
      setEmail("");
      setRole("judge");
      setAssignedEvents([]);
    }
  }

  function openEdit(inv: OrgInvite) {
    setEditing(inv);
    setEditRole(inv.role);
    setEditEvents(inv.assignedEvents ?? []);
  }

  async function saveEdit() {
    if (!editing) return;
    setBusy(true);
    const ok = await run(async () => {
      await updateTeamMemberRole(editing.id, editRole, editEvents);
      return true;
    }, "Member role updated.");
    setBusy(false);
    if (ok) setEditing(null);
  }

  async function confirmRemove() {
    if (!removing) return;
    setBusy(true);
    const ok = await run(async () => {
      await removeTeamMember(removing.id);
      return true;
    }, `${removing.name} removed from team.`);
    setBusy(false);
    if (ok) setRemoving(null);
  }

  return (
    <div className="space-y-6">
      <PageTitle
        title="Team & Judges"
        desc="Invite judges, co-organizers, and venue volunteers by email. Judges have no open registration — only emails added here can activate and sign in through your organization portal."
      />

      {/* Security info banner */}
      <Card className="border-indigo-200 bg-indigo-50/60 p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-indigo-600 text-white">
              <ShieldCheck size={18} />
            </div>
            <div className="text-sm">
              <p className="font-semibold text-slate-900">Invite-only Judge &amp; Staff portal access</p>
              <p className="mt-0.5 text-slate-600">
                After adding an email below, share the portal login link (<span className="font-mono text-xs text-indigo-700">/o/{org.slug}/login?tab=judge</span>).
                {!org.published && <span className="ml-1 font-semibold text-amber-700">Publish your website first so invited judges can open the portal.</span>}
              </p>
            </div>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(portalLoginUrl());
                toast.success("Judge portal login URL copied.");
              } catch {
                toast.error("Could not copy URL.");
              }
            }}
          >
            <Copy size={14} /> Copy Judge Login URL
          </Button>
        </div>
      </Card>

      {/* Owner + Invite Form */}
      <div className="grid gap-6 lg:grid-cols-[1.15fr_1fr]">
        <Card className="p-6">
          <div className="mb-4 flex items-center gap-2">
            <UserPlus size={18} className="text-indigo-600" />
            <h2 className="text-base font-bold text-slate-900">Add Judge or Team Member</h2>
          </div>
          <form onSubmit={handleInvite} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Full name">
                <input
                  className={inputCls}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Dr. Arif Rahman"
                  required
                />
              </Field>
              <Field label="Email address">
                <input
                  className={inputCls}
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="judge@university.edu"
                  required
                />
              </Field>
            </div>

            <Field label="Role">
              <div className="grid gap-2 sm:grid-cols-3">
                {(["judge", "organizer", "volunteer"] as TeamRole[]).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setRole(r)}
                    className={cn(
                      "rounded-lg border p-3 text-left transition",
                      role === r
                        ? "border-indigo-600 bg-indigo-50 ring-2 ring-indigo-200"
                        : "border-slate-200 bg-white hover:bg-slate-50"
                    )}
                  >
                    <p className="text-sm font-semibold text-slate-900">{ROLE_META[r].label}</p>
                    <p className="mt-0.5 text-xs text-slate-500">{ROLE_META[r].desc}</p>
                  </button>
                ))}
              </div>
            </Field>

            {events.length > 0 && (
              <Field
                label="Assigned events (optional)"
                help="Leave unselected to allow access across all events in this organization."
              >
                <div className="flex flex-wrap gap-2">
                  {events.map((ev) => {
                    const active = assignedEvents.includes(ev.id);
                    return (
                      <button
                        key={ev.id}
                        type="button"
                        onClick={() => setAssignedEvents(toggleEvent(assignedEvents, ev.id))}
                        className={cn(
                          "rounded-full border px-3 py-1 text-xs font-medium transition",
                          active
                            ? "border-indigo-600 bg-indigo-600 text-white"
                            : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                        )}
                      >
                        {ev.title}
                      </button>
                    );
                  })}
                </div>
              </Field>
            )}

            <Button disabled={busy} className="w-full sm:w-auto">
              <UserPlus size={16} /> {busy ? "Adding…" : `Add as ${ROLE_META[role].label}`}
            </Button>
          </form>
        </Card>

        {/* Organization Owner summary card */}
        <Card className="p-6">
          <div className="mb-4 flex items-center gap-2">
            <Users size={18} className="text-slate-600" />
            <h2 className="text-base font-bold text-slate-900">Team Summary</h2>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div className="rounded-lg bg-slate-50 p-3 text-center">
              <p className="text-2xl font-bold text-slate-900">{invites.filter((i) => i.role === "judge").length}</p>
              <p className="text-xs font-medium text-slate-500">Judges</p>
            </div>
            <div className="rounded-lg bg-slate-50 p-3 text-center">
              <p className="text-2xl font-bold text-slate-900">{invites.filter((i) => i.role !== "judge").length}</p>
              <p className="text-xs font-medium text-slate-500">Staff</p>
            </div>
            <div className="rounded-lg bg-emerald-50 p-3 text-center">
              <p className="text-2xl font-bold text-emerald-700">{invites.filter((i) => i.status === "accepted").length}</p>
              <p className="text-xs font-medium text-emerald-700">Active</p>
            </div>
          </div>

          <div className="mt-5 rounded-lg border border-slate-200 p-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-sm font-semibold text-slate-900">{org.owner.name}</p>
                <p className="text-xs text-slate-500">{org.owner.email}</p>
              </div>
              <Badge tone="green">Owner</Badge>
            </div>
          </div>

          <div className="mt-4 space-y-1.5 text-xs text-slate-500">
            <p className="font-semibold text-slate-700">How first-time Judge sign-in works:</p>
            <p>1. Add the judge&apos;s email here and copy their personalized login link.</p>
            <p>2. The judge opens <span className="font-mono">/o/{org.slug}/login</span>, enters their invited email, and sets a password once to activate access.</p>
            <p>3. Uninvited emails are automatically blocked from registering or signing in as a judge.</p>
          </div>
        </Card>
      </div>

      {/* Invited / Active Members List */}
      <Card className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2">
            <Gavel size={18} className="text-indigo-600" />
            <h2 className="text-base font-bold text-slate-900">Invited Judges &amp; Staff ({invites.length})</h2>
          </div>
        </div>

        {invites.length === 0 ? (
          <div className="p-6">
            <Empty
              title="No judges or staff invited yet"
              desc="Use the form above to invite judges, co-organizers, or volunteers by email."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-6 py-3">Member</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">Assigned Events</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-6 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {invites.map((inv) => (
                  <tr key={inv.id} className="hover:bg-slate-50/70">
                    <td className="px-6 py-3.5">
                      <p className="font-semibold text-slate-900">{inv.name}</p>
                      <p className="text-xs text-slate-500">{inv.email}</p>
                    </td>
                    <td className="px-4 py-3.5">
                      <Badge tone={ROLE_META[inv.role]?.tone ?? "slate"}>{ROLE_META[inv.role]?.label ?? inv.role}</Badge>
                    </td>
                    <td className="px-4 py-3.5">
                      {inv.assignedEvents.length === 0 ? (
                        <span className="text-xs text-slate-500">All events</span>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {inv.assignedEvents.map((eid) => (
                            <Badge key={eid} tone="slate">{eventTitleById(eid)}</Badge>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3.5">
                      {inv.status === "accepted" ? (
                        <Badge tone="green">Active</Badge>
                      ) : (
                        <Badge tone="amber">Pending activation</Badge>
                      )}
                    </td>
                    <td className="px-6 py-3.5">
                      <div className="flex justify-end gap-1.5">
                        <Button size="sm" variant="secondary" onClick={() => copyLink(inv)} title="Copy direct login link">
                          {copiedId === inv.id ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
                          <span className="hidden sm:inline">{copiedId === inv.id ? "Copied" : "Copy link"}</span>
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => openEdit(inv)} title="Edit role or assigned events">
                          <Pencil size={14} />
                        </Button>
                        <Button size="sm" variant="ghost" className="text-red-600 hover:bg-red-50" onClick={() => setRemoving(inv)} title="Remove member">
                          <Trash2 size={14} />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Edit Role Modal */}
      <Modal open={!!editing} onClose={() => setEditing(null)} title={`Update ${editing?.name ?? "member"}`}>
        <div className="space-y-4">
          <Field label="Role">
            <select
              className={inputCls}
              value={editRole}
              onChange={(e) => setEditRole(e.target.value as TeamRole)}
            >
              <option value="judge">Judge</option>
              <option value="organizer">Organizer</option>
              <option value="volunteer">Volunteer</option>
            </select>
          </Field>
          {events.length > 0 && (
            <Field label="Assigned events" help="Leave empty for all events.">
              <div className="flex flex-wrap gap-2">
                {events.map((ev) => {
                  const active = editEvents.includes(ev.id);
                  return (
                    <button
                      key={ev.id}
                      type="button"
                      onClick={() => setEditEvents(toggleEvent(editEvents, ev.id))}
                      className={cn(
                        "rounded-full border px-3 py-1 text-xs font-medium transition",
                        active
                          ? "border-indigo-600 bg-indigo-600 text-white"
                          : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                      )}
                    >
                      {ev.title}
                    </button>
                  );
                })}
              </div>
            </Field>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setEditing(null)}>Cancel</Button>
            <Button onClick={saveEdit} disabled={busy}>{busy ? "Saving…" : "Save changes"}</Button>
          </div>
        </div>
      </Modal>

      {/* Confirm Removal */}
      <Confirm
        open={!!removing}
        title="Remove team member"
        message={
          <p>
            Remove <strong>{removing?.name}</strong> ({removing?.email}) from your organization? They will immediately lose Judge/Staff access to <span className="font-mono">/o/{org.slug}</span>.
          </p>
        }
        confirmLabel="Remove"
        danger
        onCancel={() => setRemoving(null)}
        onConfirm={confirmRemove}
      />
    </div>
  );
}
