import { Heart } from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta';
import Breadcrumbs from '../components/ui/Breadcrumbs';
import PageHeader from '../components/ui/PageHeader';
import EmptyState from '../components/ui/EmptyState';
import ProductGrid from '../components/ProductGrid';
import { useProducts, useWishlist } from '../hooks/useStore';

export default function Wishlist() {
  usePageMeta('Wishlist', 'Products you saved at Bazaar Retail.', { noindex: true });
  const { wishlist } = useWishlist();
  const { products } = useProducts();

  // Prefer fresh catalog data (price/stock); fall back to the saved snapshot.
  const items = wishlist.map((saved) => products.find((p) => String(p.id) === String(saved.id)) || saved);

  return (
    <div className="page-container py-8 sm:py-10">
      <Breadcrumbs items={[{ label: 'Home', to: '/' }, { label: 'Wishlist' }]} />
      <PageHeader eyebrow="Saved for later" title="Your wishlist" text="Your saved products are kept on this device." />
      {items.length === 0 ? (
        <EmptyState icon={Heart} title="Your wishlist is empty" text="Tap the heart on any product to save it here." action={{ to: '/shop', label: 'Browse products' }} />
      ) : (
        <ProductGrid products={items} />
      )}
    </div>
  );
}
