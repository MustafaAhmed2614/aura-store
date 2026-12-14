import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, Building, CheckCircle2, Loader2, MapPin, Phone, ShoppingBag } from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta';
import Breadcrumbs from '../components/ui/Breadcrumbs';
import PageHeader from '../components/ui/PageHeader';
import EmptyState from '../components/ui/EmptyState';
import SafeImage from '../components/ui/SafeImage';
import CartSummary from '../components/CartSummary';
import { useAddresses, useAuth, useCart, useCheckout, useProducts } from '../hooks/useStore';
import { formatPKR } from '../utils/format';
import { isLive } from '../utils/sale';

const field = 'w-full rounded-xl border border-forest/20 bg-white px-3.5 py-3 text-sm text-forest outline-none transition focus:border-gold focus:ring-2 focus:ring-gold/25';

export default function Checkout() {
  usePageMeta('Checkout', undefined, { noindex: true });
  const { cart, cartReady, shippingFee, grandTotal } = useCart();
  const { authUser } = useAuth();
  const { cities, citiesLoading, loadCities } = useProducts();
  const co = useCheckout();
  const { formData, setFormData } = co;
  const { addresses, loaded, loadAddresses, saveAddress, setDefaultAddress } = useAddresses();

  // Saved addresses (logged-in customers only; guests are unaffected).
  const [selectedId, setSelectedId] = useState(undefined); // undefined = untouched, 'new' = new address
  const [saveIt, setSaveIt] = useState(false);
  const [makeDefault, setMakeDefault] = useState(false);
  const [saveNote, setSaveNote] = useState('');
  const autofilled = useRef(false);
  const saveStarted = useRef(false);
  const userId = authUser?.id || null;

  useEffect(() => { if (userId) loadAddresses(); }, [userId, loadAddresses]);

  const fillFrom = (a) => setFormData({ name: a.full_name, phone: a.phone, city: String(a.city_id), address: a.address });
  const defaultAddress = addresses.find((a) => a.is_default) || null;
  const activeId = !userId || !loaded || addresses.length === 0 ? 'new' : (selectedId ?? defaultAddress?.id ?? 'new');
  const activeAddress = addresses.find((a) => a.id === activeId) || null;

  // Auto-select and auto-fill the default address once, without overwriting typed input.
  useEffect(() => {
    if (!userId || !loaded || !defaultAddress || autofilled.current || selectedId !== undefined) return;
    autofilled.current = true;
    if (formData.name || formData.address) return;
    queueMicrotask(() => fillFrom(defaultAddress));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, loaded, defaultAddress, selectedId]);

  const chooseAddress = (id) => {
    setSelectedId(id);
    setSaveIt(false);
    if (id === 'new') setFormData({ name: '', phone: '', city: '', address: '' });
    else fillFrom(addresses.find((a) => a.id === id));
  };

  const norm = (x) => String(x || '').trim().toLowerCase();
  const edited = Boolean(activeAddress) && (
    norm(formData.name) !== norm(activeAddress.full_name) || norm(formData.phone) !== norm(activeAddress.phone) ||
    String(formData.city) !== String(activeAddress.city_id) || norm(formData.address) !== norm(activeAddress.address));
  const showSaveOption = Boolean(userId) && loaded && (activeId === 'new' || edited);
  const cityMissing = Boolean(activeAddress) && cities.length > 0 && !cities.some((c) => String(c.id) === String(activeAddress.city_id));

  // After a successful order, save the address only if the customer asked and it is not already saved.
  useEffect(() => {
    if (!co.orderSubmitted || !saveIt || !showSaveOption || saveStarted.current) return;
    saveStarted.current = true;
    const city = cities.find((c) => String(c.id) === String(formData.city));
    if (!city) return;
    const values = { label: 'Home', full_name: formData.name, phone: formData.phone, city_id: String(city.id), city_name: city.cityName, address: formData.address };
    const same = addresses.find((a) => norm(a.full_name) === norm(values.full_name) && norm(a.phone) === norm(values.phone) &&
      String(a.city_id) === values.city_id && norm(a.address) === norm(values.address));
    (async () => {
      try {
        if (same) { if (makeDefault && !same.is_default) await setDefaultAddress(same.id); }
        else await saveAddress(values, { makeDefault });
        setSaveNote('Your address was saved for future orders.');
      } catch {
        setSaveNote('Your order was placed, but we could not save the address.');
      }
    })();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [co.orderSubmitted]);

  useEffect(() => { loadCities(); }, [loadCities]);

  // Leaving the page clears the "order placed" screen, like closing the old modal.
  const resetRef = useRef(co.resetResult);
  useEffect(() => { resetRef.current = co.resetResult; });
  useEffect(() => () => resetRef.current(), []);

  const set = (key) => (e) => setFormData({ ...formData, [key]: e.target.value });

  if (co.orderSubmitted) {
    return (
      <div className="page-container py-12">
        <div className="mx-auto max-w-xl rounded-3xl border border-forest/10 bg-white p-8 text-center shadow-card sm:p-10" role="status">
          <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-full bg-forest/10 text-forest"><CheckCircle2 className="h-9 w-9" aria-hidden="true" /></div>
          <h1 className="font-serif text-2xl font-semibold sm:text-3xl">{co.isTestOrder ? 'Test order successful' : 'Order confirmed'}</h1>
          <p className="mx-auto mt-3 max-w-sm text-sm leading-6 text-forest/80">
            {co.isTestOrder
              ? 'Test order validated and saved in Supabase. No real HHC supplier order was placed. No delivery will occur.'
              : 'Your order has been successfully placed. Our representative will contact you shortly.'}
          </p>
          {saveNote && <p role="status" className="mt-4 rounded-xl bg-cream-deep p-3 text-sm">{saveNote}</p>}
          {co.cartWarning && <p role="alert" className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{co.cartWarning}</p>}
          <div className="mt-7 flex flex-col justify-center gap-3 sm:flex-row">
            <Link to="/shop" className="rounded-full bg-forest px-6 py-3 text-sm font-bold text-cream hover:bg-forest-soft">Continue shopping</Link>
            {authUser && <Link to="/account/orders" className="rounded-full border border-forest/25 px-6 py-3 text-sm font-bold hover:bg-cream-deep">View my orders</Link>}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="page-container py-8 sm:py-10">
      <Breadcrumbs items={[{ label: 'Home', to: '/' }, { label: 'Cart', to: '/cart' }, { label: 'Checkout' }]} />
      <PageHeader eyebrow="Secure checkout" title="Cash on Delivery checkout" text="Provide complete delivery details. You pay the courier when your parcel arrives." />

      {!cartReady ? (
        <div className="skeleton h-72 rounded-3xl" role="status" aria-label="Loading cart" />
      ) : cart.length === 0 ? (
        <EmptyState icon={ShoppingBag} title="Your cart is empty" text="Add products to your cart before checking out." action={{ to: '/shop', label: 'Start shopping' }} />
      ) : (
        <div className="grid items-start gap-8 lg:grid-cols-[1fr_24rem]">
          <form onSubmit={co.handlePlaceOrder} className="space-y-5 rounded-3xl border border-forest/10 bg-white p-5 shadow-card sm:p-7">
            <h2 className="font-serif text-xl font-semibold">Delivery details</h2>

            {userId && loaded && addresses.length > 0 && (
              <fieldset className="space-y-2">
                <legend className="mb-1.5 text-xs font-semibold">Deliver to</legend>
                {addresses.map((a) => (
                  <label key={a.id} className={`flex cursor-pointer items-start gap-3 rounded-2xl border p-3.5 text-sm transition has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-gold ${activeId === a.id ? 'border-forest bg-cream' : 'border-forest/15 hover:border-gold'}`}>
                    <input type="radio" name="saved-address" checked={activeId === a.id} onChange={() => chooseAddress(a.id)} className="mt-1 accent-[#173D2E]" />
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-center gap-2 font-bold">{a.label}{a.is_default && <span className="rounded-full bg-gold/25 px-2 py-0.5 text-[11px] text-gold-ink">Default</span>}</span>
                      <span className="block break-words text-forest/80">{a.full_name} · {a.phone}</span>
                      <span className="block break-words text-forest/80">{a.address}, {a.city_name}</span>
                    </span>
                  </label>
                ))}
                <label className={`flex cursor-pointer items-center gap-3 rounded-2xl border p-3.5 text-sm font-bold transition has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-gold ${activeId === 'new' ? 'border-forest bg-cream' : 'border-forest/15 hover:border-gold'}`}>
                  <input type="radio" name="saved-address" checked={activeId === 'new'} onChange={() => chooseAddress('new')} className="accent-[#173D2E]" />
                  Use a new address
                </label>
                {cityMissing && <p className="text-xs text-amber-800">The saved city ({activeAddress.city_name}) is no longer in the service list. Please select a city below.</p>}
              </fieldset>
            )}

            <div>
              <label htmlFor="co-name" className="mb-1.5 block text-xs font-semibold">Full name</label>
              <input id="co-name" type="text" required autoComplete="name" placeholder="e.g. Ali Ahmed" value={formData.name} onChange={set('name')} className={field} />
            </div>

            <div>
              <label htmlFor="co-phone" className="mb-1.5 block text-xs font-semibold">WhatsApp / phone number</label>
              <div className="relative">
                <Phone className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-forest/55" aria-hidden="true" />
                <input id="co-phone" type="tel" required autoComplete="tel" inputMode="tel" placeholder="0300 1234567" value={formData.phone} onChange={set('phone')} className={`${field} pl-10`} />
              </div>
            </div>

            <div className="grid gap-5 sm:grid-cols-2">
              <div>
                <label htmlFor="co-city" className="mb-1.5 block text-xs font-semibold">City (service area)</label>
                <div className="relative">
                  <Building className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-forest/55" aria-hidden="true" />
                  {cities.length === 0 && citiesLoading ? (
                    <select id="co-city" disabled aria-busy="true" className={`${field} appearance-none pl-10 opacity-70`}>
                      <option>Loading cities...</option>
                    </select>
                  ) : cities.length > 0 ? (
                    <select id="co-city" required value={formData.city} onChange={set('city')} className={`${field} cursor-pointer appearance-none pl-10`}>
                      <option value="" disabled>Select city...</option>
                      {cities.map((c) => <option key={c.id} value={c.id}>{c.cityName}</option>)}
                    </select>
                  ) : (
                    <input id="co-city" type="text" required placeholder="City name" value={formData.city} onChange={set('city')} className={`${field} pl-10`} />
                  )}
                </div>
              </div>
              <div>
                <span className="mb-1.5 block text-xs font-semibold">Shipping fee</span>
                <div className="rounded-xl border border-forest/15 bg-cream px-3.5 py-3 text-sm font-bold">{formatPKR(shippingFee)}</div>
              </div>
            </div>

            <div>
              <label htmlFor="co-address" className="mb-1.5 block text-xs font-semibold">Full delivery address</label>
              <div className="relative">
                <MapPin className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-forest/55" aria-hidden="true" />
                <textarea id="co-address" required rows={3} autoComplete="street-address" placeholder="House #, Street #, Sector / Area..." value={formData.address} onChange={set('address')} className={`${field} pl-10`} />
              </div>
            </div>

            {showSaveOption && (
              <div className="space-y-2.5 rounded-2xl bg-cream p-4 text-sm">
                <label className="flex items-center gap-2.5 font-medium">
                  <input type="checkbox" checked={saveIt} onChange={(e) => setSaveIt(e.target.checked)} className="h-4 w-4 accent-[#173D2E]" />
                  Save this address for future orders
                </label>
                {saveIt && (
                  <label className="flex items-center gap-2.5 pl-6 text-forest/85">
                    <input type="checkbox" checked={makeDefault} onChange={(e) => setMakeDefault(e.target.checked)} className="h-4 w-4 accent-[#173D2E]" />
                    Make it my default address
                  </label>
                )}
              </div>
            )}

            {co.priceChange && (
              <div role="alert" className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <p>
                  Prices changed since you last viewed your cart (a sale started or ended, or a price was updated). Your total was{' '}
                  <strong>{formatPKR(co.priceChange.oldTotal)}</strong> and is now <strong>{formatPKR(co.priceChange.newTotal)}</strong>.
                  Review your order summary, then press <strong>Confirm order (COD)</strong> again to confirm. Nothing has been ordered yet.
                </p>
              </div>
            )}

            {co.checkoutError && (
              <p role="alert" className="flex items-start gap-2 rounded-xl bg-red-50 p-3 text-sm text-red-800">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> {co.checkoutError}
              </p>
            )}

            <div className="rounded-2xl bg-cream p-4 text-sm">
              <label className="flex items-start gap-2.5 font-medium">
                <input type="checkbox" required checked={co.termsAccepted} onChange={(e) => co.setTermsAccepted(e.target.checked)} className="mt-1 h-4 w-4 shrink-0 accent-[#173D2E]" aria-describedby="co-terms-note" />
                <span>
                  I agree to the <Link to="/terms" target="_blank" rel="noopener" className="font-bold underline underline-offset-2">Terms &amp; Conditions</Link> and acknowledge the <Link to="/privacy" target="_blank" rel="noopener" className="font-bold underline underline-offset-2">Privacy Policy</Link> and <Link to="/returns" target="_blank" rel="noopener" className="font-bold underline underline-offset-2">Return &amp; Refund Policy</Link>.
                </span>
              </label>
              <p id="co-terms-note" className="mt-1.5 pl-[1.625rem] text-xs text-forest/65">Links open in a new tab, so your details here are kept.</p>
            </div>

            <div className="flex flex-col gap-4 border-t border-forest/10 pt-5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <span className="block text-xs text-forest/70">Total payable</span>
                <span className="text-2xl font-extrabold">{formatPKR(grandTotal)}</span>
              </div>
              <button type="submit" disabled={co.isSubmitting || !co.termsAccepted} className="flex w-full items-center justify-center gap-2 rounded-full bg-forest px-8 py-3.5 text-sm font-bold text-cream transition hover:bg-forest-soft active:scale-[0.98] disabled:opacity-60 sm:w-auto">
                {co.isSubmitting ? <><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Placing order...</> : 'Confirm order (COD)'}
              </button>
            </div>
          </form>

          <aside className="space-y-5 rounded-3xl border border-forest/10 bg-white p-5 shadow-card lg:sticky lg:top-[calc(var(--header-h)+1rem)]">
            <h2 className="font-serif text-xl font-semibold">Order summary</h2>
            <ul className="divide-y divide-forest/10">
              {cart.map((item) => (
                <li key={item.id} className="flex items-center gap-3 py-3 first:pt-0">
                  <div className="h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-[#faf8f2]"><SafeImage src={item.image} alt="" className="h-full w-full p-1" /></div>
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-2 text-sm font-medium leading-snug">{item.name}</p>
                    <p className="text-xs text-forest/70">Qty {item.quantity}{isLive(item) && <span className="ml-1.5 font-bold text-emerald-800">Saving {formatPKR((item.originalPrice - item.price) * item.quantity)}</span>}</p>
                  </div>
                  <span className="text-right text-sm font-bold">
                    {isLive(item) && <s className="mr-1.5 text-xs font-medium text-forest/50">{formatPKR(item.originalPrice * item.quantity)}</s>}
                    {formatPKR(item.price * item.quantity)}
                  </span>
                </li>
              ))}
            </ul>
            <CartSummary />
            <Link to="/cart" className="block text-center text-sm font-semibold underline-offset-4 hover:underline">Edit cart</Link>
          </aside>
        </div>
      )}
    </div>
  );
}
