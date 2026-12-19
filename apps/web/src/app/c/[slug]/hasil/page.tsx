import Link from "next/link";
import { notFound } from "next/navigation";
import { ExternalLink, FileText, ScanFace } from "lucide-react";
import { SEVERITY_LABEL, type Annotation, type PatientAnalysis } from "@aevia/core";
import { PatientShell } from "@/components/PatientShell";
import { PoweredByAevia } from "@aevia/ui/logo";
import { PageIntro, btnPrimary, card, eyebrowCls, linkCls } from "@/components/PageIntro";
import { fetchClinic } from "@/lib/api";
import { publicFileUrl } from "@/lib/files";
import { getAnalysisResults, requirePatient } from "@/lib/session";

const SEV_COLOR: Record<Annotation["severity"], string> = { low: "#047857", medium: "#B45309", high: "#BE123C" };
const day = (iso: string) => new Date(iso).toLocaleDateString("id-ID", { dateStyle: "long", timeZone: "Asia/Jakarta" });
const isImage = (f: PatientAnalysis["files"][number]) => f.content_type !== "application/pdf";

function Photo({ slug, f, alt }: { slug: string; f: PatientAnalysis["files"][number]; alt: string }) {
  return (
    <span className="relative inline-block max-w-full overflow-hidden rounded-md">
      {/* eslint-disable-next-line @next/next/no-img-element -- berkas privat lewat rute proxy bercookie, tidak cocok untuk next/image */}
      <img src={`/c/${slug}/hasil/berkas/${f.id}`} alt={alt} loading="lazy" className="block max-h-[420px] max-w-full object-contain" />
      <span aria-hidden="true" className="pointer-events-none absolute inset-0">
        {f.annotations.map((a, k) =>
          a.type === "area" ? (
            <span key={k} className="absolute rounded-[4px] border-2" style={{ left: `${a.x * 100}%`, top: `${a.y * 100}%`, width: `${(a.w ?? 0) * 100}%`, height: `${(a.h ?? 0) * 100}%`, borderColor: SEV_COLOR[a.severity], background: `${SEV_COLOR[a.severity]}22` }} />
          ) : (
            <span key={k} className="absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow" style={{ left: `${a.x * 100}%`, top: `${a.y * 100}%`, background: SEV_COLOR[a.severity] }} />
          ),
        )}
      </span>
    </span>
  );
}

export const metadata = { title: "Hasil" };

export default async function Hasil({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const clinic = await fetchClinic(slug);
  if (!clinic) notFound();
  await requirePatient(slug);
  const results = await getAnalysisResults(slug); // terbaru dulu
  // Sebelum–sesudah: foto pertama dari kunjungan paling awal vs paling baru (bila ada ≥ 2 kunjungan berfoto).
  const withPhoto = results.filter((r) => r.files.some(isImage));
  const after = withPhoto.length >= 2 ? withPhoto[0]! : null;
  const before = withPhoto.length >= 2 ? withPhoto[withPhoto.length - 1]! : null;
  const pick = (r: PatientAnalysis) => r.files.find(isImage)!;

  return (
    <PatientShell clinic={clinic} active="hasil" width="max-w-3xl">
      <div className="reveal flex items-center justify-between gap-3 rounded-lg border border-line bg-surface px-4 py-3">
        <span className="flex min-w-0 items-center gap-3">
          {clinic.logo_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={publicFileUrl(clinic.logo_url)} alt={`Logo ${clinic.name}`} className="size-11 shrink-0 rounded-pill object-cover" />
          ) : (
            <span aria-hidden="true" className="flex size-11 shrink-0 items-center justify-center rounded-pill bg-navy text-lg font-bold text-white">{clinic.name.charAt(0).toUpperCase()}</span>
          )}
          <span className="truncate text-base font-semibold text-navy">{clinic.name}</span>
        </span>
        {clinic.brand_mode === "cobrand" && <PoweredByAevia className="shrink-0" />}
      </div>
      <div className="mt-6" />
      <PageIntro eyebrow="Hasil analisa" title="Hasil analisa kulit Anda">
        <p>Foto dan catatan dari dokter setelah analisa kulit Anda di klinik. Halaman ini hanya untuk dilihat; hanya Anda yang dapat membukanya.</p>
      </PageIntro>

      {results.length === 0 ? (
        <div className={`reveal mt-7 text-center ${card}`}>
          <span aria-hidden="true" className="mx-auto flex h-14 w-14 items-center justify-center rounded-pill bg-sand text-copper-ink">
            <ScanFace size={26} strokeWidth={1.75} />
          </span>
          <p role="status" className="mx-auto mt-4 max-w-sm text-base text-body">
            Belum ada hasil analisa yang dibagikan. Setelah dokter membagikan hasil analisa kulit Anda, fotonya akan tampil di sini.
          </p>
          <Link href={`/c/${slug}/beranda`} className={`mt-5 ${btnPrimary}`}>Kembali ke beranda</Link>
        </div>
      ) : (
        <>
          {before && after && (
            <section aria-labelledby="banding" className={`reveal mt-7 ${card}`}>
              <h2 id="banding" className="text-xl font-semibold text-navy">Sebelum dan sesudah</h2>
              <p className="mt-1 text-[15px] text-body">Foto pertama dari kunjungan paling awal dan paling baru.</p>
              <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                {[
                  { label: "Sebelum", r: before },
                  { label: "Sesudah", r: after },
                ].map(({ label, r }) => (
                  <figure key={label} className="min-w-0">
                    <figcaption className={eyebrowCls}>{label} · {day(r.created_at)}</figcaption>
                    <div className="mt-2 flex justify-center rounded-md border border-line bg-ivory p-2">
                      <Photo slug={slug} f={pick(r)} alt={`Foto ${label.toLowerCase()}, ${day(r.created_at)}`} />
                    </div>
                  </figure>
                ))}
              </div>
            </section>
          )}

          <ol className="mt-7 space-y-6" aria-label="Kunjungan">
            {results.map((r, i) => (
              <li key={r.id} style={{ "--d": i } as React.CSSProperties} className={`reveal ${card}`}>
                <p className={eyebrowCls}>{day(r.created_at)} · {r.branch_name}</p>
                <h2 className="mt-1 text-xl font-semibold text-navy">Kunjungan {r.ticket}</h2>

                {r.files.length > 0 && (
                  <ul className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                    {r.files.map((f, k) => (
                      <li key={f.id} className="min-w-0">
                        {isImage(f) ? (
                          <div className="flex justify-center rounded-md border border-line bg-ivory p-2">
                            <Photo slug={slug} f={f} alt={f.caption ?? `Foto ${k + 1}, ${day(r.created_at)}`} />
                          </div>
                        ) : (
                          <a href={`/c/${slug}/hasil/berkas/${f.id}`} target="_blank" rel="noopener noreferrer" className="flex items-center gap-3 rounded-md border border-line bg-ivory p-4 text-navy">
                            <FileText aria-hidden="true" size={22} strokeWidth={1.75} className="text-copper-ink" />
                            <span className="text-base font-semibold">{f.caption ?? "Buka berkas PDF"}</span>
                          </a>
                        )}
                        {f.caption && isImage(f) && <p className="mt-1.5 text-[14px] text-body">{f.caption}</p>}
                        {f.annotations.length > 0 && (
                          <ul className="mt-1 space-y-0.5 text-[14px] text-body">
                            {f.annotations.map((a, j) => (
                              <li key={j} className="flex items-center gap-2">
                                <span aria-hidden="true" className="inline-block size-2.5 shrink-0 rounded-full" style={{ background: SEV_COLOR[a.severity] }} />
                                {a.label || "Tanda"} <span className="text-slate">({SEVERITY_LABEL[a.severity]})</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </li>
                    ))}
                  </ul>
                )}

                {r.analysis_note && (
                  <div className="mt-5">
                    <h3 className="text-base font-semibold text-navy">Catatan dokter</h3>
                    <p className="mt-1 whitespace-pre-line text-base text-body">{r.analysis_note}</p>
                  </div>
                )}
                {r.recommendations.length > 0 && (
                  <div className="mt-5">
                    <h3 className="text-base font-semibold text-navy">Rekomendasi dokter</h3>
                    <ul className="mt-1 list-disc space-y-1 pl-5 text-base text-body">
                      {r.recommendations.map((x) => (
                        <li key={x}>{x}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {r.links.length > 0 && (
                  <div className="mt-5">
                    <h3 className="text-base font-semibold text-navy">Laporan lengkap</h3>
                    <ul className="mt-1 space-y-1">
                      {r.links.map((l) => (
                        <li key={l.url}>
                          <a href={l.url} target="_blank" rel="noopener noreferrer" className={`inline-flex items-center gap-1.5 ${linkCls}`}>
                            {l.label} <ExternalLink aria-hidden="true" size={15} strokeWidth={1.75} />
                          </a>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </li>
            ))}
          </ol>
          <p className="mt-6 text-[14px] text-slate">Hasil ini bukan pengganti pemeriksaan dokter. Tanyakan kepada dokter bila ada yang kurang jelas.</p>
        </>
      )}
    </PatientShell>
  );
}
