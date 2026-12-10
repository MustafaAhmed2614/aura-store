import { Heart } from 'lucide-react';
import { useToast, useWishlist } from '../../hooks/useStore';

export default function WishlistButton({ product, className = '', withLabel = false }) {
  const { isWishlisted, toggleWishlist } = useWishlist();
  const { toast } = useToast();
  const active = isWishlisted(product.id);

  const onClick = (event) => {
    event.preventDefault();
    event.stopPropagation();
    const added = toggleWishlist(product);
    toast(added ? 'Saved to your wishlist' : 'Removed from your wishlist', added ? { action: { label: 'View', to: '/wishlist' } } : {});
  };

  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      aria-label={active ? `Remove ${product.name} from wishlist` : `Add ${product.name} to wishlist`}
      className={`inline-flex items-center justify-center gap-2 transition active:scale-90 ${className}`}
    >
      <Heart className={`h-5 w-5 transition ${active ? 'fill-red-600 text-red-600' : 'text-forest'}`} />
      {withLabel && <span className="text-sm font-semibold">{active ? 'Saved' : 'Save'}</span>}
    </button>
  );
}
