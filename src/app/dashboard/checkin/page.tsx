"use client";
import Link from "next/link";
import { ExternalLink, RefreshCw } from "lucide-react";
import { refresh, useCurrentOrg } from "@/lib/store";
import { QrCheckInConsole } from "@/components/panel/QrCheckInConsole";
import { Button, PageTitle } from "@/components/ui";

export default function DashboardCheckInPage() {
  const org = useCurrentOrg();
  if (!org) return null;

  return (
    <div className="mx-auto max-w-6xl">
      <PageTitle
        title="Event-Day QR Check-In"
        desc="Scan participant QR passes with your camera, upload a pass PNG, or enter ticket codes. Duplicate scans are automatically blocked."
        actions={
          <>
            <Link
              href={`/o/${org.slug}/checkin`}
              target="_blank"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-indigo-600 shadow-sm hover:bg-slate-50"
            >
              Volunteer Check-In Desk <ExternalLink size={13} />
            </Link>
            <Button variant="secondary" onClick={() => void refresh()}>
              <RefreshCw size={15} /> Refresh
            </Button>
          </>
        }
      />
      <QrCheckInConsole
        orgId={org.id}
        slug={org.slug}
        events={org.draft.events}
        registrations={org.registrations}
        canUndo
      />
    </div>
  );
}
