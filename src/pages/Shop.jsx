import { usePageMeta } from '../hooks/usePageMeta';
import CatalogView from '../components/CatalogView';

const all = () => true;

export default function Shop() {
  usePageMeta('Shop all products', 'Shop affordable electronics, beauty and personal care, fashion accessories and home products online in Pakistan. Cash on Delivery and nationwide delivery from Bazaar Retail.');
  return (
    <CatalogView
      breadcrumbs={[{ label: 'Home', to: '/' }, { label: 'Shop' }]}
      eyebrow="The Bazaar Retail collection"
      title="All products"
      filterFn={all}
      filterKey="all"
      serverCategory=""
    />
  );
}
