import { Link } from 'react-router-dom';

export default function EmptyState({ icon: Icon, title, text, action, children }) {
  return (
    <div className="rounded-3xl border border-forest/10 bg-white px-6 py-14 text-center shadow-card">
      {Icon && (
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-cream-deep text-forest/60">
          <Icon className="h-7 w-7" aria-hidden="true" />
        </div>
      )}
      <h2 className="font-serif text-xl font-semibold text-forest">{title}</h2>
      {text && <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-forest/70">{text}</p>}
      {action && (
        <Link to={action.to} className="mt-6 inline-flex rounded-full bg-forest px-6 py-3 text-sm font-bold text-cream transition hover:bg-forest-soft">
          {action.label}
        </Link>
      )}
      {children}
    </div>
  );
}
