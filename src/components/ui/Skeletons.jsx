export function ProductCardSkeleton() {
  return (
    <div className="overflow-hidden rounded-2xl border border-forest/10 bg-white" aria-hidden="true">
      <div className="skeleton aspect-square w-full" />
      <div className="space-y-3 p-4">
        <div className="skeleton h-3 w-1/3 rounded" />
        <div className="skeleton h-4 w-full rounded" />
        <div className="skeleton h-4 w-2/3 rounded" />
        <div className="skeleton mt-4 h-10 w-full rounded-full" />
      </div>
    </div>
  );
}

export function ProductGridSkeleton({ count = 8 }) {
  return (
    <div role="status" aria-label="Loading products" className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-3 xl:grid-cols-4">
      {Array.from({ length: count }, (_, i) => <ProductCardSkeleton key={i} />)}
    </div>
  );
}

export function PageSkeleton() {
  return (
    <div className="page-container py-10" role="status" aria-label="Loading page">
      <div className="skeleton mb-4 h-4 w-40 rounded" />
      <div className="skeleton mb-8 h-10 w-2/3 max-w-lg rounded" />
      <div className="skeleton h-64 w-full rounded-3xl" />
    </div>
  );
}
