import { Link } from 'react-router-dom';
import InfoPage from './InfoPage';
import { POLICIES, POLICIES_APPROVED, POLICY_LIST, POLICY_UPDATED, POLICY_VERSION } from '../content/policies';
import { BUSINESS, CONTACT, SOCIAL } from '../utils/siteInfo';

// One template renders every legal policy so layout, version and review state stay consistent.
export default function Policy({ id }) {
  const policy = POLICIES[id];
  const entity = [BUSINESS.legalName, BUSINESS.registrationNo && `Reg. no. ${BUSINESS.registrationNo}`, BUSINESS.ntn && `NTN ${BUSINESS.ntn}`, BUSINESS.address].filter(Boolean);
  return (
    <InfoPage
      title={policy.title}
      eyebrow="Policy"
      meta={policy.title}
      description={policy.description}
      intro={policy.intro}
      noindex={!POLICIES_APPROVED}
    >
      <p className="rounded-2xl border border-forest/10 bg-cream-deep px-4 py-3 text-xs font-semibold text-forest/80 sm:text-sm">
        Version {POLICY_VERSION} · Last updated {POLICY_UPDATED}
      </p>
      {policy.sections.map((s) => (
        <section key={s.h}>
          <h2 className="mb-2 font-serif text-xl font-semibold text-forest">{s.h}</h2>
          {s.p?.map((t) => <p key={t} className="mb-2">{t}</p>)}
          {s.ul && <ul className="list-disc space-y-1.5 pl-5">{s.ul.map((t) => <li key={t}>{t}</li>)}</ul>}
          {s.ol && <ol className="list-decimal space-y-1.5 pl-5">{s.ol.map((t) => <li key={t}>{t}</li>)}</ol>}
        </section>
      ))}
      <section>
        <h2 className="mb-2 font-serif text-xl font-semibold text-forest">Contact</h2>
        <p>
          {BUSINESS.tradingName}{entity.length ? `, ${entity.join(', ')}` : ''}. Reach us through the <Link to="/contact" className="font-semibold underline underline-offset-2">Contact page</Link>
          {CONTACT.email && <>, email <a className="font-semibold underline underline-offset-2" href={`mailto:${CONTACT.email}`}>{CONTACT.email}</a></>}
          {CONTACT.whatsappUrl && <>, WhatsApp <a className="font-semibold underline underline-offset-2" href={CONTACT.whatsappUrl} target="_blank" rel="noopener noreferrer">{CONTACT.whatsapp}</a></>}
          {SOCIAL.instagram && <> or Instagram <a className="font-semibold underline underline-offset-2" href={SOCIAL.instagram} target="_blank" rel="noopener noreferrer">@bazaarretailpk</a></>}.
        </p>
      </section>
      <nav aria-label="Other policies" className="border-t border-forest/10 pt-6">
        <h2 className="mb-3 text-xs font-bold uppercase tracking-[0.18em] text-gold-ink">Other policies</h2>
        <ul className="flex flex-wrap gap-x-5 gap-y-2 text-sm font-semibold">
          {POLICY_LIST.filter((p) => p.path !== policy.path).map((p) => (
            <li key={p.path}><Link to={p.path} className="underline underline-offset-4 hover:text-gold-ink">{p.short}</Link></li>
          ))}
        </ul>
      </nav>
    </InfoPage>
  );
}
