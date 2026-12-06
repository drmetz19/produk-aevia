"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { setContactStage, type RowState } from "./actions";

const btn = "min-h-11 rounded-md border border-line bg-white px-4 text-base font-semibold text-navy hover:bg-ivory disabled:opacity-60";

function Btn({ value, children }: { value: string; children: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" name="stage" value={value} disabled={pending} className={btn}>
      {children}
    </button>
  );
}

/** Ubah fase dari kartu: sudah dihubungi, tidak lanjut (dengan alasan), atau kembali ke baru. */
export function RowActions({ id, stage }: { id: string; stage: string }) {
  const [s, run] = useActionState<RowState, FormData>(setContactStage, {});
  return (
    <div className="mt-3 space-y-2">
      <form action={run} className="flex flex-wrap gap-2">
        <input type="hidden" name="id" value={id} />
        {stage === "new" && <Btn value="contacted">Sudah dihubungi</Btn>}
        {(stage === "contacted" || stage === "lost") && <Btn value="new">Kembalikan ke baru</Btn>}
      </form>
      {stage !== "lost" && (
        <details className="group">
          <summary className="inline-flex min-h-11 cursor-pointer items-center text-base font-medium text-slate underline underline-offset-4">Tidak lanjut</summary>
          <form action={run} className="mt-2 flex flex-wrap gap-2">
            <input type="hidden" name="id" value={id} />
            <input type="hidden" name="stage" value="lost" />
            <label className="sr-only" htmlFor={`lr-${id}`}>Alasan</label>
            <input id={`lr-${id}`} name="lost_reason" required minLength={2} maxLength={500} placeholder="Alasan singkat, mis. belum siap biaya" className="min-h-11 flex-1 rounded-md border border-line bg-white px-3 text-base text-navy" />
            <button type="submit" className={btn}>Simpan</button>
          </form>
        </details>
      )}
      {s.ok && <p role="status" className="text-[13px] text-body">{s.ok}</p>}
      {s.error && <p role="alert" className="text-[13px] text-critical">{s.error}</p>}
    </div>
  );
}
