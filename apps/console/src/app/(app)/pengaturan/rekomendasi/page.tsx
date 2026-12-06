import { recommendationTemplatesViewSchema, DEFAULT_RECOMMENDATIONS } from "@aevia/core";
import { requireStaff, staffFetch } from "@/lib/api";
import { PageHead, ActionForm, Submit } from "@/components/Ui";
import { inputCls, labelCls, primaryCls } from "@/lib/ui-classes";
import { SettingsTabs } from "@/components/SettingsTabs";
import { saveRecommendationTemplates } from "../actions";

export default async function Rekomendasi() {
  await requireStaff(["clinic_admin"]);
  const res = await staffFetch("/v1/staff/recommendation-templates");
  const t = res.ok ? recommendationTemplatesViewSchema.parse(await res.json()) : { items: [...DEFAULT_RECOMMENDATIONS], is_default: true };
  return (
    <main className="mx-auto max-w-4xl space-y-6 px-4 py-10 md:px-8">
      <PageHead
        eyebrow="Pengaturan"
        title="Template rekomendasi"
        lead="Pilihan rekomendasi yang muncul sebagai tombol cepat saat dokter atau staf menulis hasil analisa kulit. Satu baris = satu rekomendasi."
      />
      <SettingsTabs current="/pengaturan/rekomendasi" />
      <section className="rounded-lg border border-line bg-white p-5 shadow-soft sm:p-6">
        <p className="mb-4 text-sm text-body">
          {t.is_default ? "Saat ini memakai daftar bawaan AEVIA. Simpan untuk memakai daftar milik klinik Anda." : `Daftar milik klinik Anda (${t.items.length} rekomendasi).`}
        </p>
        <ActionForm action={saveRecommendationTemplates} className="space-y-4">
          <label className={labelCls} htmlFor="items">Rekomendasi (satu per baris, maks. 50)</label>
          <textarea id="items" name="items" rows={12} defaultValue={t.items.join("\n")} className={`${inputCls} font-sans leading-relaxed`} required />
          <Submit className={primaryCls}>Simpan template</Submit>
        </ActionForm>
      </section>
    </main>
  );
}
