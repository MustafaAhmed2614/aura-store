// Availability is derived only from the real stock quantity returned by the API.
export function stockState(product) {
  const qty = Number(product?.stockQuantity) || 0;
  if (qty <= 0) return { inStock: false, low: false, short: 'Out of stock', long: 'Out of stock' };
  if (qty <= 5) return { inStock: true, low: true, short: `Only ${qty} left`, long: `Only ${qty} left in stock` };
  return { inStock: true, low: false, short: 'In stock', long: 'In stock' };
}

// Supplier descriptions can contain HTML entities such as &nbsp;. Decode them
// for display only; the stored product data is not changed.
export function cleanDescription(text) {
  if (!text) return '';
  const el = document.createElement('textarea');
  el.innerHTML = String(text);
  return el.value.replace(/[^\S\n]+/g, ' ').trim();
}
