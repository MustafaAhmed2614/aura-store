export default function PageHeader({ eyebrow, title, text, children }) {
  return (
    <header className="mb-8 border-b border-forest/10 pb-6 sm:mb-10">
      {eyebrow && <p className="eyebrow">{eyebrow}</p>}
      <h1 className="mt-2 font-serif text-3xl font-semibold leading-tight tracking-tight text-forest sm:text-4xl">{title}</h1>
      {text && <p className="mt-3 max-w-2xl text-sm leading-7 text-forest/75 sm:text-base">{text}</p>}
      {children}
    </header>
  );
}
