"use client";

import Link from "next/link";
import { useActionState, useId, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { ImageUp, Link2, Plus, QrCode, Trash2 } from "lucide-react";
import { MAX_INTAKE_LINKS, isHttpLink, normalizeLink } from "@aevia/core";
import { inputCls, labelCls } from "@/lib/ui-classes";
import { readCodesFromImage } from "@/lib/qr";
import { saveIntake, type IntakeState } from "../actions";

type LinkRow = { key: number; url: string; source: "manual" | "qr" };

function SaveBar() {
  const { pending } = useFormStatus();
  return (
    <div className="sticky bottom-0 -mx-4 border-t border-line bg-ivory/95 px-4 py-3 backdrop-blur md:static md:mx-0 md:border-0 md:bg-transparent md:px-0">
      <button type="submit" disabled={pending} className="w-full rounded-md bg-action px-6 py-4 text-lg font-semibold text-white hover:brightness-90 disabled:opacity-60 md:w-auto">
        {pending ? "Menyimpan…" : "Simpan pasien"}
      </button>
    </div>
  );
}

let seq = 0;
const row = (url = "", source: LinkRow["source"] = "manual"): LinkRow => ({ key: ++seq, url, source });

/** Daftar link hasil pemeriksaan: ketik/tempel, atau ambil dari gambar berisi QR/barcode. */
function LinksField({ initial }: { initial: LinkRow[] }) {
  // id label/input dari useId + urutan: penghitung `seq` modul berbeda antara server dan klien (hydration mismatch).
  const idBase = useId();
  const [links, setLinks] = useState<LinkRow[]>(initial.length ? initial : [row()]);
  const [qrMsg, setQrMsg] = useState<{ tone: "ok" | "warn"; text: string } | null>(null);
  const [reading, setReading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const full = links.length >= MAX_INTAKE_LINKS;

  const update = (key: number, url: string) => setLinks((ls) => ls.map((l) => (l.key === key ? { ...l, url, source: "manual" } : l)));
  const remove = (key: number) => setLinks((ls) => (ls.length > 1 ? ls.filter((l) => l.key !== key) : [row()]));

  async function onImage(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setReading(true);
    setQrMsg(null);
    try {
      const codes = await readCodesFromImage(file);
      if (!codes.length) {
        setQrMsg({ tone: "warn", text: "QR belum terbaca di gambar ini. Coba potong gambar supaya QR-nya lebih besar, lalu ulangi." });
        return;
      }
      setLinks((ls) => {
        const kept = ls.filter((l) => l.url.trim());
        const have = new Set(kept.map((l) => normalizeLink(l.url)));
        const add = codes.map(normalizeLink).filter((c) => !have.has(c)).map((c) => row(c, "qr"));
        const next = [...kept, ...add].slice(0, MAX_INTAKE_LINKS);
        return next.length ? next : [row()];
      });
      const bad = codes.filter((c) => !isHttpLink(normalizeLink(c)));
      setQrMsg(
        bad.length
          ? { tone: "warn", text: "QR terbaca, tapi isinya bukan alamat web. Periksa lalu betulkan link-nya sebelum menyimpan." }
          : { tone: "ok", text: codes.length > 1 ? `${codes.length} QR terbaca dan ditambahkan.` : "QR terbaca, link ditambahkan." },
      );
    } catch {
      setQrMsg({ tone: "warn", text: "Gambar ini belum bisa dibaca. Coba pilih gambar lain (JPG atau PNG)." });
    } finally {
      setReading(false);
    }
  }

  return (
    <fieldset className="rounded-lg border border-line bg-white p-4">
      <legend className="sr-only">Link hasil pemeriksaan</legend>
      <p aria-hidden="true" className="text-base font-semibold text-navy">Link hasil pemeriksaan <span className="font-normal text-slate">(opsional)</span></p>
      <p className="mt-0.5 text-[13px] text-slate">Mis. hasil skin analyzer atau pemeriksaan di tempat lain. Bisa lebih dari satu.</p>

      <ul className="mt-3 space-y-2">
        {links.map((l, i) => (
          <li key={l.key} className="flex items-center gap-2">
            <label htmlFor={`${idBase}-link-${i}`} className="sr-only">Link {i + 1}</label>
            <div className="relative flex-1">
              <input
                id={`${idBase}-link-${i}`}
                name="link_url"
                type="text"
                inputMode="url"
                autoComplete="off"
                autoCapitalize="none"
                placeholder="https://…"
                value={l.url}
                onChange={(e) => update(l.key, e.target.value)}
                className={`${inputCls} ${l.source === "qr" ? "pr-12" : ""}`}
              />
              {l.source === "qr" && (
                <span title="Dari QR" className="absolute right-3 top-1/2 -translate-y-1/2 text-slate">
                  <QrCode aria-label="Dari QR" size={18} strokeWidth={1.75} />
                </span>
              )}
            </div>
            <input type="hidden" name="link_source" value={l.source} />
            <button type="button" onClick={() => remove(l.key)} aria-label={`Hapus link ${i + 1}`} className="inline-flex size-12 shrink-0 items-center justify-center rounded-md border border-line bg-white text-slate hover:text-critical">
              <Trash2 aria-hidden="true" size={18} strokeWidth={1.75} />
            </button>
          </li>
        ))}
      </ul>

      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" disabled={full} onClick={() => setLinks((ls) => [...ls, row()])} className="inline-flex min-h-11 items-center gap-2 rounded-md border border-line bg-white px-4 text-base font-semibold text-navy hover:bg-ivory disabled:opacity-50">
          <Plus aria-hidden="true" size={18} strokeWidth={2} /> Tambah link
        </button>
        <button type="button" disabled={full || reading} onClick={() => fileRef.current?.click()} className="inline-flex min-h-11 items-center gap-2 rounded-md border border-action bg-white px-4 text-base font-semibold text-action hover:bg-ivory disabled:opacity-50">
          <ImageUp aria-hidden="true" size={18} strokeWidth={2} /> {reading ? "Membaca QR…" : "Ambil dari gambar QR"}
        </button>
        <input ref={fileRef} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={onImage} />
      </div>
      {full && <p className="mt-2 text-[13px] text-slate">Maksimal {MAX_INTAKE_LINKS} link.</p>}
      {qrMsg && (
        <p role="status" className={`mt-2 flex gap-2 text-[13px] ${qrMsg.tone === "ok" ? "text-[var(--status-success)]" : "text-critical"}`}>
          <Link2 aria-hidden="true" size={16} strokeWidth={1.75} className="mt-0.5 shrink-0" /> {qrMsg.text}
        </p>
      )}
    </fieldset>
  );
}

export function IntakeForm() {
  const [s, run] = useActionState<IntakeState, FormData>(saveIntake, {});
  const v = s.values ?? {};
  const text = (k: keyof NonNullable<IntakeState["values"]>) => (typeof v[k] === "string" ? (v[k] as string) : "");
  const initialLinks = (v.links ?? []).map((l) => row(l.url, l.source));
  return (
    <form key={s.attempt ?? 0} action={run} className="mt-6 space-y-4">
      <input type="hidden" name="form" value="simple" />
      {s.error && (
        <div role="alert" className="rounded-md border border-critical bg-white px-4 py-3 text-base text-critical">
          <p>{s.error}</p>
          {s.problems && s.problems.length > 0 && (
            <ul className="mt-2 list-disc pl-5">
              {s.problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}
          {s.existingId && (
            <Link href={`/pasien-baru?tersimpan=${s.existingId}`} className="mt-2 inline-block font-semibold text-action underline underline-offset-4">
              Buka data pasien yang sudah ada
            </Link>
          )}
        </div>
      )}

      <div className="space-y-4 rounded-lg border border-line bg-white p-4">
        <div>
          <label className={labelCls} htmlFor="f-name">Nama lengkap</label>
          <input id="f-name" name="name" required minLength={2} maxLength={120} autoComplete="off" autoCapitalize="words" defaultValue={text("name")} className={`${inputCls} mt-1`} />
        </div>
        <div>
          <label className={labelCls} htmlFor="f-phone">Nomor telepon / WhatsApp</label>
          <input id="f-phone" name="phone" required type="tel" inputMode="tel" autoComplete="off" placeholder="0812 3456 7890" defaultValue={text("phone")} className={`${inputCls} mt-1`} />
          <p className="mt-1 text-[13px] text-slate">Dipakai untuk mencocokkan data pasien.</p>
        </div>
      </div>

      <div className="space-y-4 rounded-lg border border-line bg-white p-4">
        <div>
          <label className={labelCls} htmlFor="f-complaint">Keluhan</label>
          <textarea id="f-complaint" name="complaint" rows={3} maxLength={2000} placeholder="Mis. flek di pipi sejak setahun, kulit kusam" defaultValue={text("complaint")} className={`${inputCls} mt-1`} />
        </div>
        <div>
          <label className={labelCls} htmlFor="f-mr">Rekam medis sebelumnya <span className="font-normal text-slate">(opsional)</span></label>
          <textarea id="f-mr" name="medical_record" rows={2} maxLength={2000} placeholder="No. rekam medis atau catatan singkat" defaultValue={text("medical_record")} className={`${inputCls} mt-1`} />
        </div>
      </div>

      <LinksField initial={initialLinks} />

      <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border border-line bg-white p-4 text-base text-navy has-[:checked]:border-action">
        <input type="checkbox" name="consent" value="1" required defaultChecked={text("consent") === "1"} className="mt-1 size-5 accent-action" />
        <span>Pasien setuju datanya dicatat oleh klinik untuk keperluan konsultasi.</span>
      </label>

      <SaveBar />
    </form>
  );
}
