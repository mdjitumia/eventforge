"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Archive, ArchiveRestore, Copy, ExternalLink, Pencil, Plus, Trash2 } from "lucide-react";
import { useCurrentOrg } from "@/lib/store";
import { createEvent, deleteEvent, duplicateEvent, toggleArchiveEvent } from "@/lib/api";
import { PLAN_LIMITS } from "@/lib/types";
import { Badge, Button, Card, Confirm, Empty, PageTitle, useRun } from "@/components/ui";
import { cn } from "@/lib/utils";

export default function EventsPage() {
  const org = useCurrentOrg()!;
  const router = useRouter();
  const run = useRun();
  const [del, setDel] = useState<string | null>(null);
  const [tab, setTab] = useState<"active" | "archived">("active");
  const limit = PLAN_LIMITS[org.plan].events;
  const allEvents = org.draft.events;
  const activeEvents = allEvents.filter((e) => !e.archived);
  const archivedEvents = allEvents.filter((e) => Boolean(e.archived));
  const events = tab === "active" ? activeEvents : archivedEvents;

  async function create() {
    const id = await run(() => createEvent());
    if (id) router.push(`/dashboard/events/${id}`);
  }

  return (
    <div className="mx-auto max-w-5xl">
      <PageTitle
        title="Events & competitions"
        desc={`Active events appear in the Events section of your website. ${allEvents.length} of ${limit > 900 ? "unlimited" : limit} events used on your ${PLAN_LIMITS[org.plan].label} plan.`}
        actions={<Button onClick={create}><Plus size={16} /> New event</Button>}
      />

      {/* Active vs Archived Tabs */}
      <div className="mb-4 flex gap-2">
        <button
          type="button"
          onClick={() => setTab("active")}
          className={cn(
            "rounded-lg px-3.5 py-2 text-xs font-semibold transition",
            tab === "active"
              ? "bg-indigo-600 text-white shadow-sm"
              : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50",
          )}
        >
          Active Events ({activeEvents.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("archived")}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition",
            tab === "archived"
              ? "bg-slate-800 text-white shadow-sm"
              : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50",
          )}
        >
          <Archive size={13} /> Archived ({archivedEvents.length})
        </button>
      </div>

      {events.length === 0 && (
        <Empty
          title={tab === "active" ? "No active events yet" : "No archived events"}
          desc={
            tab === "active"
              ? "Create your first competition or session."
              : "Archive completed events to hide them from your active homepage while preserving all registrations, submissions, and leaderboards."
          }
          action={tab === "active" ? <Button onClick={create}>Create event</Button> : undefined}
        />
      )}

      <div className="space-y-3">
        {events.map((e) => {
          const regs = org.registrations.filter((r) => r.eventId === e.id).length;
          return (
            <Card key={e.id} className="flex flex-wrap items-center gap-4 p-3 sm:p-4">
              <div className="h-16 w-28 shrink-0 overflow-hidden rounded-lg bg-slate-100">
                {e.banner && /* eslint-disable-next-line @next/next/no-img-element */ <img src={e.banner} alt="" className="h-full w-full object-cover" />}
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-slate-900">{e.title}</p>
                <p className="truncate text-sm text-slate-500">{[e.date, e.time, e.location].filter(Boolean).join(" · ") || "No date or location yet"}</p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {e.archived ? (
                    <Badge tone="slate">Archived</Badge>
                  ) : (
                    <Badge tone={e.registrationOpen ? "green" : "slate"}>{e.registrationOpen ? "Registration open" : "Closed"}</Badge>
                  )}
                  <Badge tone="blue">{e.feeAmount > 0 ? e.registrationFee : "Free"}</Badge>
                  <Badge>{regs} registrations</Badge>
                  {e.featured && <Badge tone="purple">Featured</Badge>}
                  {e.isSample && <Badge tone="amber">Sample</Badge>}
                </div>
              </div>
              <div className="flex items-center gap-1">
                <Link href={`/o/${org.slug}/events/${e.slug}?preview=1`} target="_blank" className="rounded p-2 text-slate-500 hover:bg-slate-100" title="Preview page"><ExternalLink size={16} /></Link>
                <button
                  onClick={() =>
                    void run(
                      () => toggleArchiveEvent(e.id, !e.archived),
                      e.archived ? "Event restored to active list (re-publish site to update)." : "Event archived (re-publish site to hide from public homepage).",
                    )
                  }
                  className="rounded p-2 text-slate-500 hover:bg-slate-100"
                  title={e.archived ? "Restore from archive" : "Archive event"}
                >
                  {e.archived ? <ArchiveRestore size={16} /> : <Archive size={16} />}
                </button>
                <button onClick={async () => { const id = await run(() => duplicateEvent(e.id), "Event duplicated"); if (id) router.push(`/dashboard/events/${id}`); }} className="rounded p-2 text-slate-500 hover:bg-slate-100" title="Duplicate"><Copy size={16} /></button>
                <Link href={`/dashboard/events/${e.id}`}><Button size="sm" variant="secondary"><Pencil size={14} /> Edit</Button></Link>
                <button onClick={() => setDel(e.id)} className="rounded p-2 text-slate-400 hover:bg-red-50 hover:text-red-600" title="Delete"><Trash2 size={16} /></button>
              </div>
            </Card>
          );
        })}
      </div>
      <Confirm open={!!del} danger title="Delete this event?" message="It will be removed from your draft. Existing registrations stay in the registrations list." confirmLabel="Delete" onCancel={() => setDel(null)} onConfirm={async () => { const id = del!; setDel(null); await run(() => deleteEvent(id), "Event deleted"); }} />
    </div>
  );
}
