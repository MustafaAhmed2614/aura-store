export const formatPKR = (value) =>
  `Rs. ${Number(value || 0).toLocaleString('en-PK')}`;

export const slugify = (value) =>
  String(value || '')
    .toLowerCase()
    .replace(/&/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '') || 'other';

export const unslug = (slug) =>
  String(slug || '')
    .split('-')
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');

export const formatDate = (value) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-PK', { day: 'numeric', month: 'long', year: 'numeric' });
};

export const orderStatusLabel = (status) =>
  status === 'validated_test'
    ? 'Test order'
    : String(status || 'Pending').replace(/_/g, ' ');

export const orderTotal = (order) =>
  order.total_amount == null
    ? 'Not yet calculated'
    : 'Rs. ' + Number(order.total_amount).toLocaleString('en-PK');

export const orderItems = (order) => (Array.isArray(order.items) ? order.items : []);
