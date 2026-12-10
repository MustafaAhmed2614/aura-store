export const SORTS = {
  featured: { label: 'Default order', fn: null },
  'price-asc': { label: 'Price: low to high', fn: (a, b) => a.price - b.price },
  'price-desc': { label: 'Price: high to low', fn: (a, b) => b.price - a.price },
  'name-asc': { label: 'Name: A to Z', fn: (a, b) => String(a.name).localeCompare(String(b.name)) },
};
