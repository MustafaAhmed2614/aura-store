import ProductCard from './ProductCard';

const COLS = {
  default: 'grid-cols-1 min-[340px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4',
  sidebar: 'grid-cols-1 min-[340px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4',
  wide: 'grid-cols-1 min-[340px]:grid-cols-2 md:grid-cols-3 lg:grid-cols-4',
};

export default function ProductGrid({ products, cols = 'default', className = '' }) {
  return (
    <div className={`grid gap-3 sm:gap-5 ${COLS[cols]} ${className}`}>
      {products.map((product) => <ProductCard key={product.id} product={product} />)}
    </div>
  );
}
