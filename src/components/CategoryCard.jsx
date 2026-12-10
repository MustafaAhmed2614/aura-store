import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import SafeImage from './ui/SafeImage';

export default function CategoryCard({ category }) {
  return (
    <Link
      to={`/category/${category.slug}`}
      className="group relative flex aspect-[4/3] flex-col justify-end overflow-hidden rounded-2xl border border-forest/10 bg-white shadow-card transition duration-300 hover:-translate-y-1 hover:shadow-lift"
    >
      <SafeImage src={category.image} alt="" className="absolute inset-0 h-full w-full p-4 transition-transform duration-500 group-hover:scale-105" />
      <div className="relative bg-gradient-to-t from-forest-deep/95 via-forest-deep/70 to-transparent px-4 pb-3.5 pt-10 text-cream">
        <div className="flex items-end justify-between gap-2">
          <div className="min-w-0">
            <h3 className="truncate font-serif text-base font-semibold sm:text-lg">{category.name}</h3>
            <p className="text-xs text-cream/80">Shop now</p>
          </div>
          <ArrowUpRight className="h-5 w-5 shrink-0 text-gold-light transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5" aria-hidden="true" />
        </div>
      </div>
    </Link>
  );
}
