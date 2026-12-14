// Pure catalog formatting (no browser/Supabase imports) so the SEO serverless functions
// apply exactly the same filtering, exclusions and selling prices as the storefront.
// Filtering, custom prices/categories and price calculation are unchanged
// from the original App.jsx.
export function formatHhcProducts(allProducts) {
  const customPrices = { 186: 1450, 996: 1890 };
  const customCategories = {
    186: 'Health & Personal Care',
    996: 'Electronics & Gadgets'
  };

  const excludedProductIds = new Set([
    3771851, 3771885, 3771871, 3771721
  ]);

  return allProducts
    .filter(item =>
      Number(item.quantity) > 0 &&
      Number(item.stockStatus) === 1 &&
      String(item.product_status).toLowerCase() === 'publish' &&
      // `bz` is attached by the backend (admin overrides + legacy defaults) and is authoritative.
      // The hard-coded lists below remain only as the fallback for a backend that does not send it.
      (item.bz ? true : !excludedProductIds.has(Number(item.id)))
    )
    .map(item => {
      let categories = item.categories;

      if (typeof categories === 'string') {
        try {
          categories = JSON.parse(categories);
        } catch {
          categories = [];
        }
      }

      const category =
        (item.bz ? item.bz.category : customCategories[item.id]) ||
        (Array.isArray(categories) && categories.length
          ? categories[0]?.name || 'General'
          : 'General');

      const wholesaleCost = Number(
        item.salePrice || item.wholesalePrice || item.price || 0
      );

      const price = item.bz && Number(item.bz.price) > 0
        ? Number(item.bz.price)
        : customPrices[item.id] !== undefined
          ? customPrices[item.id]
          : wholesaleCost > 0 ? wholesaleCost + 1000 : 999;

      // Genuine sale data from the backend resolver (only present while a safe promotion is live).
      const onSale = Boolean(item.bz && Number(item.bz.original) > price && item.bz.ends_at !== undefined);
      const sale = onSale
        ? { originalPrice: Number(item.bz.original), discountPercent: Number(item.bz.percent) || 0, saleEndsAt: item.bz.ends_at || null }
        : { originalPrice: null, discountPercent: 0, saleEndsAt: null };

      const galleries = Array.isArray(item.product_galleries)
        ? item.product_galleries
            .map(g => (typeof g === 'string' ? g : g?.url || g?.image || g?.src || g?.original_url))
            .filter(Boolean)
        : [];

      const image =
        item.product_thumbnail ||
        item.featured_image ||
        item.main_image ||
        item.image ||
        item.image_url ||
        galleries[0] ||
        '';

      return {
        id: item.id,
        name: item.name || item.title || 'Product',
        price,
        ...sale,
        image,
        category,
        description: item.description
          ? item.description.replace(/<[^>]*>?/gm, '')
          : 'Premium quality guaranteed by Bazaar Retail.',
        stockQuantity: item.quantity || 0,
        // Display-only; stripped before the product is stored in the cart.
        gallery: [...new Set([image, ...galleries].filter(Boolean))]
      };
    });
}
