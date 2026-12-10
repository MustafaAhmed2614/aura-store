import { NavLink } from 'react-router-dom';
import { useProducts } from '../hooks/useStore';

const item = ({ isActive }) =>
  `block rounded-lg px-3 py-2 text-sm font-medium transition-colors ${isActive ? 'bg-forest text-cream' : 'text-forest hover:bg-cream-deep'}`;

/** Vertical category list used in the sidebar and the mobile filter drawer. */
export default function CategoryList({ onNavigate }) {
  const { categories } = useProducts();
  return (
    <nav aria-label="Product categories">
      <h2 className="eyebrow mb-3 px-3">Categories</h2>
      <ul className="space-y-0.5">
        <li><NavLink to="/shop" end onClick={onNavigate} className={item}>All products</NavLink></li>
        {categories.map((c) => (
          <li key={c.slug}><NavLink to={`/category/${c.slug}`} onClick={onNavigate} className={item}>{c.name}</NavLink></li>
        ))}
      </ul>
    </nav>
  );
}
