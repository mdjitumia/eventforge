"use client";
import { useMemo, useState } from "react";
import { CalendarDays, Check, CheckCircle2, Copy, Download, MapPin, Printer, Ticket, Users, X } from "lucide-react";
import type { OrgEvent, Registration } from "@/lib/types";
import { buildTicketPayload, generateQrMatrix, qrToDataUrl } from "@/lib/qr";
import { fmtDate } from "@/lib/utils";
import { useToast } from "@/components/ui";

export function QrTicketModal({
  open,
  onClose,
  slug,
  orgName,
  registration,
  event,
}: {
  open: boolean;
  onClose: () => void;
  slug: string;
  orgName: string;
  registration: Registration | null;
  event?: OrgEvent;
}) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);

  const ticketCode = registration?.ticketCode || `EF-${(registration?.id ?? "00000000").slice(0, 8).toUpperCase()}`;
  const payload = registration ? buildTicketPayload(slug, ticketCode, registration.id) : "";
  const qrUrl = useMemo(() => (payload ? qrToDataUrl(payload) : ""), [payload]);

  if (!open || !registration) return null;

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(ticketCode);
      setCopied(true);
      toast.success("Ticket code copied.");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Could not copy ticket code.");
    }
  }

  function downloadPassPng() {
    const matrix = generateQrMatrix(payload);
    const canvas = document.createElement("canvas");
    const W = 720;
    const H = 960;
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // Background card
    ctx.fillStyle = "#f8fafc";
    ctx.fillRect(0, 0, W, H);

    // Header banner
    ctx.fillStyle = "#0f172a";
    ctx.fillRect(0, 0, W, 170);

    ctx.fillStyle = "#94a3b8";
    ctx.font = "bold 18px system-ui, -apple-system, sans-serif";
    ctx.fillText(orgName.toUpperCase(), 48, 58);

    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 32px system-ui, -apple-system, sans-serif";
    ctx.fillText(registration!.eventTitle.slice(0, 34), 48, 108);

    ctx.fillStyle = "#38bdf8";
    ctx.font = "600 18px system-ui, -apple-system, sans-serif";
    const meta = [event?.date, event?.location].filter(Boolean).join("  ·  ") || "Verified Entry Pass";
    ctx.fillText(meta.slice(0, 56), 48, 144);

    // QR Code centered
    const qrBox = 380;
    const qrX = (W - qrBox) / 2;
    const qrY = 215;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(qrX - 18, qrY - 18, qrBox + 36, qrBox + 36);
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 2;
    ctx.strokeRect(qrX - 18, qrY - 18, qrBox + 36, qrBox + 36);

    const n = matrix.length;
    const cell = Math.floor(qrBox / (n + 8));
    const drawSize = cell * n;
    const ox = qrX + Math.floor((qrBox - drawSize) / 2);
    const oy = qrY + Math.floor((qrBox - drawSize) / 2);
    ctx.fillStyle = "#0f172a";
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (matrix[r][c]) ctx.fillRect(ox + c * cell, oy + r * cell, cell, cell);
      }
    }

    // Ticket Code
    ctx.textAlign = "center";
    ctx.fillStyle = "#64748b";
    ctx.font = "bold 16px system-ui, -apple-system, sans-serif";
    ctx.fillText("ENTRY TICKET CODE", W / 2, 655);

    ctx.fillStyle = "#0f172a";
    ctx.font = "bold 34px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillText(ticketCode, W / 2, 698);

    // Divider
    ctx.strokeStyle = "#cbd5e1";
    ctx.setLineDash([8, 8]);
    ctx.beginPath();
    ctx.moveTo(48, 735);
    ctx.lineTo(W - 48, 735);
    ctx.stroke();
    ctx.setLineDash([]);

    // Team details
    ctx.textAlign = "left";
    ctx.fillStyle = "#64748b";
    ctx.font = "bold 15px system-ui, -apple-system, sans-serif";
    ctx.fillText("TEAM / PARTICIPANT", 48, 778);
    ctx.fillStyle = "#0f172a";
    ctx.font = "bold 24px system-ui, -apple-system, sans-serif";
    ctx.fillText(registration!.teamName.slice(0, 38), 48, 810);

    ctx.fillStyle = "#475569";
    ctx.font = "18px system-ui, -apple-system, sans-serif";
    const names = registration!.members.map((m) => m.name).join(", ");
    ctx.fillText(`Members: ${names.slice(0, 56)}`, 48, 848);

    ctx.fillStyle = "#10b981";
    ctx.font = "bold 18px system-ui, -apple-system, sans-serif";
    ctx.fillText("STATUS: VERIFIED ENTRY PASS", 48, 892);

    ctx.fillStyle = "#94a3b8";
    ctx.font = "14px system-ui, -apple-system, sans-serif";
    ctx.fillText("Present this QR code at the venue check-in desk.", 48, 926);

    const a = document.createElement("a");
    a.href = canvas.toDataURL("image/png");
    a.download = `${slug}-${ticketCode}.png`;
    a.click();
    toast.success("QR Ticket Pass downloaded as PNG.");
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-900/60 p-4 backdrop-blur-sm"
      onMouseDown={onClose}
    >
      <div
        className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-2xl"
        onMouseDown={(e) => e.stopPropagation()}
      >
        {/* Ticket Header */}
        <div className="relative bg-slate-900 px-6 py-5 text-white">
          <button
            onClick={onClose}
            aria-label="Close ticket"
            className="absolute right-4 top-4 rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white print:hidden"
          >
            <X size={18} />
          </button>
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-sky-300">
            <Ticket size={14} /> {orgName}
          </div>
          <h3 className="mt-1 pr-8 text-xl font-bold">{registration.eventTitle}</h3>
          <div className="mt-2 flex flex-wrap gap-3 text-xs text-slate-300">
            {event?.date && (
              <span className="inline-flex items-center gap-1">
                <CalendarDays size={13} /> {event.date}{event.time ? ` · ${event.time}` : ""}
              </span>
            )}
            {event?.location && (
              <span className="inline-flex items-center gap-1">
                <MapPin size={13} /> {event.location}
              </span>
            )}
          </div>
        </div>

        {/* QR Code Body */}
        <div className="px-6 py-6 text-center">
          <div className="mx-auto inline-block rounded-2xl border-2 border-slate-200 bg-white p-3 shadow-inner">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={qrUrl} alt={`QR pass ${ticketCode}`} className="h-52 w-52" />
          </div>

          <div className="mt-4">
            <p className="text-[11px] font-bold uppercase tracking-widest text-slate-400">Entry Ticket Code</p>
            <div className="mt-1 flex items-center justify-center gap-2">
              <span className="font-mono text-2xl font-extrabold tracking-wider text-slate-900">{ticketCode}</span>
              <button
                type="button"
                onClick={copyCode}
                className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-100 print:hidden"
                title="Copy ticket code"
              >
                {copied ? <Check size={15} className="text-emerald-600" /> : <Copy size={15} />}
              </button>
            </div>
          </div>

          {/* Check-in status pill */}
          <div className="mt-3">
            {registration.checkedInAt ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-700">
                <CheckCircle2 size={14} /> Checked in · {fmtDate(registration.checkedInAt)}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-100 px-3 py-1 text-xs font-bold text-sky-700">
                <CheckCircle2 size={14} /> Verified · Ready for Venue Check-In
              </span>
            )}
          </div>

          {/* Perforated divider */}
          <div className="my-5 border-t-2 border-dashed border-slate-200" />

          {/* Team & Member Info */}
          <div className="rounded-xl bg-slate-50 p-4 text-left text-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-400">Team / Participant</span>
              <span className="text-xs font-semibold text-slate-500">
                {registration.amount > 0 ? `Paid ৳${registration.amount}` : "Free"}
              </span>
            </div>
            <p className="mt-0.5 font-bold text-slate-900">{registration.teamName}</p>
            <div className="mt-2 flex items-start gap-1.5 text-xs text-slate-600">
              <Users size={14} className="mt-0.5 shrink-0 text-slate-400" />
              <span>{registration.members.map((m) => m.name).join(", ")}</span>
            </div>
          </div>

          {/* Actions */}
          <div className="mt-5 grid grid-cols-2 gap-2.5 print:hidden">
            <button
              type="button"
              onClick={downloadPassPng}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800"
            >
              <Download size={16} /> Download PNG
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              <Printer size={16} /> Print Pass
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
