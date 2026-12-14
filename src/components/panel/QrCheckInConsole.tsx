"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle, Camera, CameraOff, CheckCircle2, Download, ImageUp, QrCode,
  RotateCcw, Search, ShieldAlert, Ticket, Users, XCircle,
} from "lucide-react";
import type { CheckInResult, OrgEvent, Registration } from "@/lib/types";
import { checkinTicket } from "@/lib/api";
import { Badge, Button, Card, inputCls, useRun } from "@/components/ui";
import { cn, downloadCsv, fmtDate } from "@/lib/utils";

declare global {
  interface Window {
    BarcodeDetector?: new (opts?: { formats?: string[] }) => {
      detect: (src: ImageBitmapSource) => Promise<Array<{ rawValue: string }>>;
    };
  }
}

export function QrCheckInConsole({
  orgId,
  slug,
  events,
  registrations,
  canUndo = true,
  onRegistrationUpdated,
}: {
  orgId: string;
  slug: string;
  events: OrgEvent[];
  registrations: Registration[];
  canUndo?: boolean;
  onRegistrationUpdated?: (regId: string, checkedInAt?: string, checkedInBy?: string) => void;
}) {
  const run = useRun();

  const [codeInput, setCodeInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [lastResult, setLastResult] = useState<CheckInResult | null>(null);
  const [history, setHistory] = useState<Array<{ at: string; code: string; result: CheckInResult }>>([]);

  // Camera scanner state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastScanRef = useRef<{ code: string; at: number }>({ code: "", at: 0 });
  const [camActive, setCamActive] = useState(false);
  const [camError, setCamError] = useState<string | null>(null);
  const [supportsBarcode, setSupportsBarcode] = useState(false);

  // Roster filters
  const [evFilter, setEvFilter] = useState("all");
  const [ciFilter, setCiFilter] = useState<"all" | "checked_in" | "pending">("all");
  const [q, setQ] = useState("");

  useEffect(() => {
    setSupportsBarcode(typeof window !== "undefined" && "BarcodeDetector" in window);
  }, []);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCamActive(false);
  }, []);

  useEffect(() => () => stopCamera(), [stopCamera]);

  const processScan = useCallback(
    async (rawCode: string, forceUndo = false) => {
      const cleaned = rawCode.trim();
      if (!cleaned) return;
      setBusy(true);
      try {
        const res = await run(() => checkinTicket(cleaned, { orgId, forceUndo }));
        if (res) {
          setLastResult(res);
          setHistory((prev) => [{ at: new Date().toISOString(), code: cleaned, result: res }, ...prev].slice(0, 20));
          if (res.registration && (res.outcome === "checked_in" || res.outcome === "undone")) {
            onRegistrationUpdated?.(
              res.registration.id,
              res.registration.checkedInAt ?? undefined,
              res.registration.checkedInBy ?? undefined,
            );
          }
        }
      } finally {
        setBusy(false);
      }
    },
    [orgId, onRegistrationUpdated, run],
  );

  async function startCamera() {
    setCamError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCamError("Camera access is not available in this browser. Use manual ticket code entry or upload a QR image.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
        audio: false,
      });
      streamRef.current = stream;
      setCamActive(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      });

      if (window.BarcodeDetector) {
        const detector = new window.BarcodeDetector({ formats: ["qr_code"] });
        const tick = async () => {
          if (!streamRef.current) return;
          const v = videoRef.current;
          if (v && v.readyState >= 2) {
            try {
              const codes = await detector.detect(v);
              if (codes.length > 0 && codes[0].rawValue) {
                const raw = codes[0].rawValue.trim();
                const now = Date.now();
                if (raw !== lastScanRef.current.code || now - lastScanRef.current.at > 4000) {
                  lastScanRef.current = { code: raw, at: now };
                  setCodeInput(raw);
                  void processScan(raw, false);
                }
              }
            } catch { /* keep scanning */ }
          }
          rafRef.current = requestAnimationFrame(() => { void tick(); });
        };
        rafRef.current = requestAnimationFrame(() => { void tick(); });
      } else {
        setCamError("Live camera preview is active, but this browser lacks built-in BarcodeDetector. Use Chrome/Edge or enter the EF-XXXX-XXXX code manually.");
      }
    } catch {
      setCamError("Camera permission denied or no camera detected. You can still type/paste ticket codes or upload a QR pass image.");
      stopCamera();
    }
  }

  async function handleImageUpload(file: File | null) {
    if (!file) return;
    if (!window.BarcodeDetector) {
      setCamError("QR image decoding requires Chrome or Edge (BarcodeDetector API). Enter the EF-XXXX-XXXX ticket code manually below.");
      return;
    }
    try {
      const bmp = await createImageBitmap(file);
      const detector = new window.BarcodeDetector({ formats: ["qr_code"] });
      const found = await detector.detect(bmp);
      bmp.close();
      if (found.length > 0 && found[0].rawValue) {
        const raw = found[0].rawValue.trim();
        setCodeInput(raw);
        await processScan(raw, false);
      } else {
        setLastResult({
          outcome: "not_found",
          message: "No readable QR code detected in that image. Try a clearer crop or enter the EF-XXXX-XXXX code manually.",
        });
      }
    } catch {
      setCamError("Could not decode QR from that image. Enter the EF-XXXX-XXXX code manually.");
    }
  }

  const verifiedRegs = useMemo(() => registrations.filter((r) => r.status === "verified"), [registrations]);
  const checkedInCount = verifiedRegs.filter((r) => Boolean(r.checkedInAt)).length;
  const remainingCount = verifiedRegs.length - checkedInCount;
  const attendancePct = verifiedRegs.length > 0 ? Math.round((checkedInCount / verifiedRegs.length) * 100) : 0;

  const rosterRows = useMemo(() => {
    const query = q.trim().toLowerCase();
    return verifiedRegs
      .filter((r) => evFilter === "all" || r.eventId === evFilter)
      .filter((r) => {
        if (ciFilter === "checked_in") return Boolean(r.checkedInAt);
        if (ciFilter === "pending") return !r.checkedInAt;
        return true;
      })
      .filter(
        (r) =>
          !query ||
          `${r.teamName} ${r.ticketCode ?? ""} ${r.eventTitle} ${r.members.map((m) => `${m.name} ${m.email}`).join(" ")}`
            .toLowerCase()
            .includes(query),
      )
      .sort((a, b) => (b.checkedInAt ?? "").localeCompare(a.checkedInAt ?? "") || a.teamName.localeCompare(b.teamName));
  }, [verifiedRegs, evFilter, ciFilter, q]);

  function exportAttendanceCsv() {
    downloadCsv(`${slug}-attendance.csv`, [
      ["TicketCode", "Event", "Team", "Members", "CheckInStatus", "CheckedInAt", "CheckedInBy"],
      ...rosterRows.map((r) => [
        r.ticketCode ?? "",
        r.eventTitle,
        r.teamName,
        r.members.map((m) => `${m.name} (${m.email})`).join("; "),
        r.checkedInAt ? "Checked In" : "Not Checked In",
        r.checkedInAt ?? "",
        r.checkedInBy ?? "",
      ]),
    ]);
  }

  return (
    <div className="space-y-6">
      {/* Live Attendance KPIs */}
      <div className="grid gap-3 sm:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Verified Tickets</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">{verifiedRegs.length}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Checked In</p>
          <p className="mt-1 text-2xl font-bold text-emerald-600">{checkedInCount}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Not Yet Arrived</p>
          <p className="mt-1 text-2xl font-bold text-amber-600">{remainingCount}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Attendance Rate</p>
          <p className="mt-1 text-2xl font-bold text-indigo-600">{attendancePct}%</p>
        </Card>
      </div>

      {/* Scanner & Manual Entry Grid */}
      <div className="grid gap-5 lg:grid-cols-2">
        {/* Left: Live QR Scanner + Upload + Manual Input */}
        <Card className="p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <QrCode size={18} className="text-indigo-600" />
              <h2 className="text-sm font-bold text-slate-900">QR Ticket Scanner &amp; Manual Entry</h2>
            </div>
            <div className="flex flex-wrap gap-2">
              {camActive ? (
                <Button type="button" variant="secondary" onClick={stopCamera}>
                  <CameraOff size={14} /> Stop Camera
                </Button>
              ) : (
                <Button type="button" variant="secondary" onClick={() => void startCamera()}>
                  <Camera size={14} /> Start Camera
                </Button>
              )}
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                <ImageUp size={14} /> Scan QR PNG
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    void handleImageUpload(e.target.files?.[0] ?? null);
                    e.target.value = "";
                  }}
                />
              </label>
            </div>
          </div>

          {camActive && (
            <div className="relative mt-4 overflow-hidden rounded-xl border border-slate-300 bg-slate-950">
              <video ref={videoRef} playsInline muted className="h-60 w-full object-cover" />
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="h-40 w-40 rounded-2xl border-2 border-emerald-400/90 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]" />
              </div>
              <span className="absolute bottom-2 left-3 rounded bg-black/70 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
                {supportsBarcode ? "Live QR detection active — hold ticket steady" : "Camera preview active"}
              </span>
            </div>
          )}

          {camError && (
            <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
              {camError}
            </p>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void processScan(codeInput, false);
            }}
            className="mt-4 flex gap-2"
          >
            <input
              className={inputCls + " font-mono"}
              placeholder="Scan or type EF-XXXX-XXXX or EF1|slug|code|id..."
              value={codeInput}
              onChange={(e) => setCodeInput(e.target.value)}
            />
            <Button type="submit" disabled={busy || !codeInput.trim()}>
              <Ticket size={14} /> {busy ? "Checking…" : "Check In"}
            </Button>
          </form>

          <p className="mt-2 text-xs text-slate-500">
            Supports live webcam/phone QR scanning, downloaded QR Pass PNG uploads, USB barcode scanners, or typing the human-readable <code className="rounded bg-slate-100 px-1 font-mono">EF-XXXX-XXXX</code> code.
          </p>
        </Card>

        {/* Right: Traffic-Light Verification Result & Recent Scans */}
        <Card className="p-5">
          <h2 className="text-sm font-bold text-slate-900">Instant Verification Status</h2>

          {!lastResult ? (
            <div className="mt-4 rounded-xl border border-dashed border-slate-200 bg-slate-50 p-8 text-center">
              <QrCode size={32} className="mx-auto text-slate-300" />
              <p className="mt-2 text-sm font-semibold text-slate-600">Ready for next attendee</p>
              <p className="mt-1 text-xs text-slate-400">
                Duplicate scans are blocked automatically and verified check-ins are logged with staff email &amp; timestamp.
              </p>
            </div>
          ) : (
            <div
              className={cn(
                "mt-4 rounded-xl border-2 p-4",
                lastResult.outcome === "checked_in"
                  ? "border-emerald-400 bg-emerald-50 text-emerald-950"
                  : lastResult.outcome === "duplicate"
                    ? "border-amber-400 bg-amber-50 text-amber-950"
                    : lastResult.outcome === "undone"
                      ? "border-slate-300 bg-slate-50 text-slate-900"
                      : "border-red-400 bg-red-50 text-red-950",
              )}
            >
              <div className="flex items-start gap-3">
                {lastResult.outcome === "checked_in" ? (
                  <CheckCircle2 size={28} className="shrink-0 text-emerald-600" />
                ) : lastResult.outcome === "duplicate" ? (
                  <AlertTriangle size={28} className="shrink-0 text-amber-600" />
                ) : lastResult.outcome === "undone" ? (
                  <RotateCcw size={26} className="shrink-0 text-slate-600" />
                ) : lastResult.outcome === "unverified" ? (
                  <ShieldAlert size={28} className="shrink-0 text-red-600" />
                ) : (
                  <XCircle size={28} className="shrink-0 text-red-600" />
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-extrabold uppercase tracking-wider">
                    {lastResult.outcome === "checked_in"
                      ? "ENTRY APPROVED · CHECKED IN"
                      : lastResult.outcome === "duplicate"
                        ? "DUPLICATE SCAN BLOCKED"
                        : lastResult.outcome === "unverified"
                          ? "UNVERIFIED PAYMENT · ENTRY BLOCKED"
                          : lastResult.outcome === "undone"
                            ? "CHECK-IN REVERTED"
                            : "INVALID TICKET"}
                  </p>
                  <p className="mt-1 text-sm font-semibold">{lastResult.message}</p>

                  {lastResult.registration && (
                    <div className="mt-3 rounded-lg bg-white/80 p-3 text-xs text-slate-800 ring-1 ring-black/5">
                      <p className="font-bold text-slate-900">
                        {lastResult.registration.teamName} · {lastResult.registration.eventTitle}
                      </p>
                      <p className="mt-0.5 font-mono text-slate-600">
                        Code: {lastResult.registration.ticketCode ?? "—"}
                        {lastResult.registration.checkedInAt && ` · Checked in ${fmtDate(lastResult.registration.checkedInAt)}`}
                      </p>
                      {lastResult.registration.members.length > 0 && (
                        <p className="mt-1 flex items-center gap-1 text-slate-600">
                          <Users size={12} /> {lastResult.registration.members.map((m) => m.name).join(", ")}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {history.length > 0 && (
            <div className="mt-4">
              <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-400">
                Recent Scans ({history.length})
              </p>
              <div className="max-h-36 space-y-1.5 overflow-y-auto text-xs">
                {history.slice(0, 6).map((h, i) => (
                  <div key={`${h.at}-${i}`} className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5">
                    <span className="truncate font-medium text-slate-700">
                      {h.result.registration?.teamName ?? h.code}
                    </span>
                    <Badge
                      tone={
                        h.result.outcome === "checked_in"
                          ? "green"
                          : h.result.outcome === "duplicate"
                            ? "amber"
                            : h.result.outcome === "undone"
                              ? "slate"
                              : "red"
                      }
                    >
                      {h.result.outcome.replace("_", " ")}
                    </Badge>
                  </div>
                ))}
              </div>
            </div>
          )}
        </Card>
      </div>

      {/* Verified Attendance Roster */}
      <Card className="p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900">Verified Attendance Roster ({rosterRows.length})</h2>
            <p className="text-xs text-slate-500">Quick-check teams manually at the registration desk or export full attendance CSV.</p>
          </div>
          <Button type="button" variant="secondary" onClick={exportAttendanceCsv} disabled={!rosterRows.length}>
            <Download size={14} /> Export Attendance CSV
          </Button>
        </div>

        <div className="mb-4 flex flex-wrap gap-2.5">
          <div className="relative min-w-[200px] flex-1">
            <Search size={15} className="absolute left-3 top-3 text-slate-400" />
            <input
              className={inputCls + " pl-9"}
              placeholder="Search team, ticket code, or member..."
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
          <select className={inputCls + " !w-auto"} value={evFilter} onChange={(e) => setEvFilter(e.target.value)}>
            <option value="all">All events</option>
            {events.map((e) => (
              <option key={e.id} value={e.id}>{e.title}</option>
            ))}
          </select>
          <select className={inputCls + " !w-auto"} value={ciFilter} onChange={(e) => setCiFilter(e.target.value as "all" | "checked_in" | "pending")}>
            <option value="all">All attendance</option>
            <option value="checked_in">Checked in</option>
            <option value="pending">Not yet checked in</option>
          </select>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[700px] text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="p-3">Team</th>
                <th className="p-3">Event</th>
                <th className="p-3">Ticket Code</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rosterRows.map((r) => (
                <tr key={r.id}>
                  <td className="p-3">
                    <p className="font-semibold text-slate-900">{r.teamName}</p>
                    <p className="text-xs text-slate-500">{r.members.map((m) => m.name).join(", ")}</p>
                  </td>
                  <td className="p-3 text-slate-600">{r.eventTitle}</td>
                  <td className="p-3 font-mono text-xs font-semibold text-slate-700">{r.ticketCode ?? "—"}</td>
                  <td className="p-3">
                    {r.checkedInAt ? (
                      <div>
                        <Badge tone="green">Checked In</Badge>
                        <p className="mt-0.5 text-[11px] text-slate-400">
                          {fmtDate(r.checkedInAt)} {r.checkedInBy ? `· ${r.checkedInBy}` : ""}
                        </p>
                      </div>
                    ) : (
                      <Badge tone="slate">Pending arrival</Badge>
                    )}
                  </td>
                  <td className="p-3 text-right">
                    {r.checkedInAt ? (
                      canUndo ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          disabled={busy}
                          onClick={() => void processScan(r.ticketCode || r.id, true)}
                        >
                          <RotateCcw size={13} /> Undo
                        </Button>
                      ) : (
                        <span className="text-xs text-emerald-600 font-semibold">Done</span>
                      )
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        disabled={busy}
                        onClick={() => void processScan(r.ticketCode || r.id, false)}
                      >
                        <CheckCircle2 size={13} /> Check In
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
              {rosterRows.length === 0 && (
                <tr>
                  <td colSpan={5} className="p-8 text-center text-sm text-slate-500">
                    No verified registrations match this filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
