import { getSettings } from "@/lib/server/settings";
import { openWave, releasedPortfolioIds, loadCommittees, loadPortfolios, loadTeam, placeHoldingCount } from "@/lib/server/data";
import RegistrationForm, { type FormCommittee } from "@/components/public/RegistrationForm";

export const dynamic = "force-dynamic";

export default async function RegisterPage() {
  const s = await getSettings();
  const wave = await openWave();

  if (!wave) {
    return (
      <Shell title={s.event_name}>
        <div className="card space-y-2 text-center">
          <h2>Registration is closed right now</h2>
          <p className="text-sm text-slate-600">
            Registrations open in waves. Please check back soon{s.contact_email ? <> or write to <a href={`mailto:${s.contact_email}`}>{s.contact_email}</a></> : ""}.
          </p>
        </div>
      </Shell>
    );
  }

  const [released, committees, portfolios, team, held] = await Promise.all([
    releasedPortfolioIds(wave.id),
    loadCommittees(true),
    loadPortfolios(true),
    loadTeam(),
    placeHoldingCount(),
  ]);

  const formCommittees: FormCommittee[] = committees
    .map((c) => ({
      id: c.id,
      name: c.name,
      agenda: c.agenda,
      portfolios: portfolios
        .filter((p) => p.committee_id === c.id && released.has(p.id))
        .map((p) => ({ id: p.id, name: p.name, tier: s.show_tiers ? p.tier : null })),
    }))
    .filter((c) => c.portfolios.length > 0);

  return (
    <Shell title={s.event_name}>
      <RegistrationForm
        committees={formCommittees}
        team={team.filter((t) => t.active).map((t) => ({ code: t.referral_code, name: t.name }))}
        colleges={s.somaiya_colleges}
        feeSomaiya={s.fee_somaiya}
        feeOutside={s.fee_outside}
        hasQr={Boolean(s.upi_qr_path)}
        upiId={s.upi_id}
        labels={{ committee: s.label_committee, portfolio: s.label_portfolio }}
        maxCertMb={s.max_certificate_mb}
        waitlistMode={held >= s.registration_cap}
        refundPolicy={s.refund_policy}
        contactEmail={s.contact_email}
      />
    </Shell>
  );
}

function Shell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="mx-auto max-w-xl px-4 pb-16 pt-6">
      <header className="mb-5 text-center">
        <p className="text-xs font-semibold uppercase tracking-wide text-brand-600">Somaiya Debating Society</p>
        <h1 className="mt-1 text-2xl font-bold">{title}</h1>
        <p className="text-sm text-slate-600">Delegate registration</p>
      </header>
      {children}
    </main>
  );
}
