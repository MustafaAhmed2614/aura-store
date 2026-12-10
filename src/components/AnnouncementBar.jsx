export default function AnnouncementBar() {
  return (
    <div className="on-dark bg-forest-deep text-cream">
      <div className="page-container flex items-center justify-center gap-x-6 gap-y-1 py-2 text-center text-[11px] font-medium tracking-wide sm:text-xs">
        <span>Cash on Delivery</span>
        <span aria-hidden="true" className="hidden text-gold sm:inline">•</span>
        <span className="hidden sm:inline">Delivery across Pakistan in 3–7 working days</span>
        <span aria-hidden="true" className="hidden text-gold md:inline">•</span>
        <span className="hidden md:inline">7-day returns</span>
        <span className="sm:hidden">3–7 day delivery</span>
      </div>
    </div>
  );
}
