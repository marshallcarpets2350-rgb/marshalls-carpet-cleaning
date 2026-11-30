import { useState } from "react";
import { trpc } from "@/providers/trpc";

// Little pencil next to a job's email (30 Nov 2026, Benji): swap in whoever
// should actually get the invoice — or clear it (blank = no email on file).
// Module-level child; the parent never subscribes (OwingBadge rule).
// refresh() tells the parent which query to re-run after the save.
export function LeadEmailEditor({ id, email, refresh }: { id: number; email: string | null; refresh?: () => void }) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(email ?? "");
  const utils = trpc.useUtils();
  const save = trpc.admin.setLeadEmail.useMutation({
    onSuccess: () => {
      setOpen(false);
      void utils.admin.listLeads.invalidate();
      refresh?.();
    },
  });

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => {
          setValue(email ?? "");
          setOpen(true);
        }}
        className="ml-1 rounded border border-charcoal/30 bg-white px-1.5 py-0.5 text-[11px] font-bold text-charcoal/60 hover:border-forest hover:text-forest"
        title="Change who the invoice goes to — or clear the email"
      >
        edit
      </button>
    );
  }

  const cleaned = value.trim();
  const bad = cleaned !== "" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned);

  return (
    <span className="ml-1 inline-flex flex-wrap items-center gap-1 align-middle">
      <input
        autoFocus
        type="email"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="who gets the invoice — blank clears it"
        className="w-64 max-w-full rounded border-[1.5px] border-charcoal bg-white px-2 py-1 text-xs"
        onKeyDown={(e) => {
          if (e.key === "Escape") setOpen(false);
          if (e.key === "Enter" && !bad) save.mutate({ id, email: cleaned });
        }}
      />
      <button
        type="button"
        disabled={bad || save.isPending}
        onClick={() => save.mutate({ id, email: cleaned })}
        className="rounded border-[1.5px] border-forest bg-forest px-2 py-1 text-[11px] font-bold text-white disabled:opacity-40"
      >
        {save.isPending ? "Saving…" : "Save"}
      </button>
      <button
        type="button"
        onClick={() => setOpen(false)}
        className="rounded border border-charcoal/30 bg-white px-2 py-1 text-[11px] font-bold text-charcoal/60"
      >
        Cancel
      </button>
      {bad && <span className="text-[11px] font-bold text-red-700">not an email address</span>}
      {save.isError && <span className="text-[11px] font-bold text-red-700">couldn't save — try again</span>}
    </span>
  );
}
