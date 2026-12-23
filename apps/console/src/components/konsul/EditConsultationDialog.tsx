"use client";

import { useActionState, useRef } from "react";
import { updateConsultationAction, type AcceptState } from "@/app/actions";

type Option = { id: string; name: string };

/** Tombol "Ubah" + dialog: ganti staf yang ditugaskan, jadwal, atau tautan pertemuan. */
export function EditConsultationDialog({
  consultationId,
  back,
  staff,
  professional,
  scheduledLocal,
  meetingUrl,
}: {
  consultationId: string;
  /** Halaman tujuan setelah tersimpan, mis. /pasien/<id> atau /konsultasi/<id>. */
  back: string;
  staff: Option[];
  professional: Option | null;
  /** Jadwal sekarang dalam format datetime-local WIB (YYYY-MM-DDTHH:mm). */
  scheduledLocal: string;
  meetingUrl: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [state, action, pending] = useActionState<AcceptState, FormData>(updateConsultationAction, {});
  const input = "mt-1 w-full rounded-md border border-line bg-ivory px-4 py-3 text-base text-navy";
  // Staf yang sedang ditugaskan tetap muncul di pilihan walau sudah tidak aktif / bukan profesional.
  const options = professional && !staff.some((s) => s.id === professional.id) ? [professional, ...staff] : staff;
  const k = consultationId;
  return (
    <>
      <button type="button" onClick={() => ref.current?.showModal()} className="min-h-11 rounded-md border border-line bg-surface px-4 py-2 text-base font-semibold text-navy">
        Ubah
      </button>
      <dialog ref={ref} aria-labelledby={`e-${k}`} className="m-auto w-[min(92vw,440px)] rounded-lg border border-line bg-white p-4 md:p-6 backdrop:bg-black/40">
        <h3 id={`e-${k}`} className="text-xl font-semibold leading-7 text-navy">Ubah konsultasi</h3>
        <p className="mt-1 text-base text-body">Ganti staf yang ditugaskan, jadwal, atau tautan pertemuan. Perubahan tercatat di riwayat.</p>
        <form action={action} className="mt-4 space-y-4">
          <input type="hidden" name="consultation_id" value={k} />
          <input type="hidden" name="back" value={back} />
          <input type="hidden" name="orig_professional_id" value={professional?.id ?? ""} />
          <input type="hidden" name="orig_scheduled_local" value={scheduledLocal} />
          <input type="hidden" name="orig_meeting_url" value={meetingUrl} />
          <div>
            <label htmlFor={`ep-${k}`} className="block text-[13px] font-medium text-navy">Staf yang ditugaskan</label>
            <select id={`ep-${k}`} name="professional_id" defaultValue={professional?.id ?? ""} className={input}>
              {!professional && <option value="">Pilih staf</option>}
              {options.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor={`ew-${k}`} className="block text-[13px] font-medium text-navy">Tanggal dan jam (WIB)</label>
            <input id={`ew-${k}`} name="scheduled_local" type="datetime-local" required defaultValue={scheduledLocal} className={input} />
          </div>
          <div>
            <label htmlFor={`eu-${k}`} className="block text-[13px] font-medium text-navy">Tautan Google Meet atau Zoom</label>
            <input id={`eu-${k}`} name="meeting_url" type="url" required defaultValue={meetingUrl} placeholder="https://meet.google.com/..." className={input} />
          </div>
          {state.error && <p role="alert" className="text-base text-critical">{state.error}</p>}
          <div className="flex gap-3">
            <button type="submit" disabled={pending} className="rounded-md bg-action px-6 py-3 text-base font-semibold text-white">Simpan perubahan</button>
            <button type="button" onClick={() => ref.current?.close()} className="rounded-md border border-line bg-surface px-6 py-3 text-base font-semibold text-navy">Batal</button>
          </div>
        </form>
      </dialog>
    </>
  );
}
