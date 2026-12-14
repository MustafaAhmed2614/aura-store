import { useParams } from 'react-router-dom';
import { usePageMeta } from '../hooks/usePageMeta';
import CatalogView from '../components/CatalogView';
import { useProducts } from '../hooks/useStore';
import { breadcrumbLd } from '../utils/seo';
import { slugify, unslug } from '../utils/format';

export default function Category() {
  const { slug } = useParams();
  const { categories, loading } = useProducts();
  const known = categories.find((c) => c.slug === slug)?.name;
  const name = known || (loading ? 'Category' : unslug(slug));

  usePageMeta(name, `Shop ${name} online in Pakistan at Bazaar Retail. Affordable prices, Cash on Delivery and delivery across Pakistan.`, {
    path: `/category/${slug}`,
    jsonLd: breadcrumbLd([{ label: 'Home', to: '/' }, { label: 'Shop', to: '/shop' }, { label: name }], `/category/${slug}`),
  });

  return (
    <CatalogView
      breadcrumbs={[{ label: 'Home', to: '/' }, { label: 'Shop', to: '/shop' }, { label: name }]}
      eyebrow="Category"
      title={name}
      filterFn={(p) => slugify(p.category) === slug}
      filterKey={`cat:${slug}`}
      serverCategory={slug}
      activeSlug={slug}
      emptyTitle="No products in this category"
      emptyText="This category has no products right now. Browse the full collection instead."
    />
  );
}
