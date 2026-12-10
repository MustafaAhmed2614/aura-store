import { useLocation } from 'react-router-dom';
import { breadcrumbLd } from '../utils/seo';
import { usePageMeta } from '../hooks/usePageMeta';
import Breadcrumbs from '../components/ui/Breadcrumbs';
import PageHeader from '../components/ui/PageHeader';

export default function InfoPage({ meta, description, eyebrow, title, intro, noindex = false, children }) {
  const { pathname } = useLocation();
  usePageMeta(meta || title, description, {
    noindex,
    jsonLd: noindex ? undefined : breadcrumbLd([{ label: 'Home', to: '/' }, { label: title }], pathname),
  });
  return (
    <div className="page-container max-w-4xl py-8 sm:py-12">
      <Breadcrumbs items={[{ label: 'Home', to: '/' }, { label: title }]} />
      <PageHeader eyebrow={eyebrow} title={title} text={intro} />
      <div className="space-y-8 text-sm leading-7 text-forest/85 sm:text-base">{children}</div>
    </div>
  );
}

export function Block({ title, children }) {
  return (
    <section>
      <h2 className="mb-2 font-serif text-xl font-semibold text-forest">{title}</h2>
      {children}
    </section>
  );
}
