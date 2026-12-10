import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useProducts } from '../hooks/useStore';

const field = 'w-full rounded-xl border border-forest/20 bg-white px-3.5 py-3 text-sm text-forest outline-none transition focus:border-gold focus:ring-2 focus:ring-gold/25';
const LABELS = ['Home', 'Office', 'Other'];

/** Add / edit form for a saved address. City uses the existing HHC city list. */
export default function AddressForm({ initial, isFirst, busy, error, onSubmit, onCancel }) {
  const { cities, citiesLoading, loadCities } = useProducts();
  const [v, setV] = useState({
    label: initial?.label || 'Home',
    full_name: initial?.full_name || '',
    phone: initial?.phone || '',
    city_id: initial?.city_id || '',
    address: initial?.address || '',
    makeDefault: Boolean(initial?.is_default)
  });

  useEffect(() => { loadCities(); }, [loadCities]);

  const set = (k) => (e) => setV({ ...v, [k]: e.target.value });
  const cityKnown = cities.some((c) => String(c.id) === String(v.city_id));

  const submit = (e) => {
    e.preventDefault();
    const city = cities.find((c) => String(c.id) === String(v.city_id));
    if (!city) return;
    onSubmit({ label: v.label, full_name: v.full_name, phone: v.phone, city_id: String(city.id), city_name: city.cityName, address: v.address }, v.makeDefault);
  };

  return (
    <form onSubmit={submit} className="space-y-5">
      <fieldset>
        <legend className="mb-1.5 text-xs font-semibold">Label</legend>
        <div className="flex gap-2">
          {LABELS.map((l) => (
            <label key={l} className={`cursor-pointer rounded-full border px-4 py-2 text-sm font-semibold transition has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-gold ${v.label === l ? 'border-forest bg-forest text-cream' : 'border-forest/20 bg-white hover:border-gold'}`}>
              <input type="radio" name="label" value={l} checked={v.label === l} onChange={set('label')} className="sr-only" />
              {l}
            </label>
          ))}
        </div>
      </fieldset>

      <div>
        <label htmlFor="ad-name" className="mb-1.5 block text-xs font-semibold">Full name</label>
        <input id="ad-name" required maxLength={120} autoComplete="name" value={v.full_name} onChange={set('full_name')} className={field} />
      </div>
      <div>
        <label htmlFor="ad-phone" className="mb-1.5 block text-xs font-semibold">WhatsApp / phone number</label>
        <input id="ad-phone" type="tel" required minLength={5} maxLength={30} autoComplete="tel" inputMode="tel" placeholder="0300 1234567" value={v.phone} onChange={set('phone')} className={field} />
      </div>
      <div>
        <label htmlFor="ad-city" className="mb-1.5 block text-xs font-semibold">City (service area)</label>
        <select id="ad-city" required value={cityKnown ? v.city_id : ''} onChange={set('city_id')} disabled={cities.length === 0} className={`${field} cursor-pointer`}>
          <option value="" disabled>{cities.length === 0 ? (citiesLoading ? 'Loading cities...' : 'Cities unavailable') : 'Select city...'}</option>
          {cities.map((c) => <option key={c.id} value={c.id}>{c.cityName}</option>)}
        </select>
        {initial && cities.length > 0 && !cityKnown && (
          <p className="mt-1.5 text-xs text-amber-800">The saved city ({initial.city_name}) is no longer in the service list. Please choose a city.</p>
        )}
        {cities.length === 0 && !citiesLoading && (
          <button type="button" onClick={loadCities} className="mt-1.5 text-xs font-semibold underline">Retry loading cities</button>
        )}
      </div>
      <div>
        <label htmlFor="ad-address" className="mb-1.5 block text-xs font-semibold">Full delivery address</label>
        <textarea id="ad-address" required rows={3} maxLength={500} autoComplete="street-address" placeholder="House #, Street #, Sector / Area..." value={v.address} onChange={set('address')} className={field} />
      </div>

      {isFirst ? (
        <p className="text-xs text-forest/70">Your first address becomes your default delivery address.</p>
      ) : (
        <label className="flex items-center gap-2.5 text-sm font-medium">
          <input type="checkbox" checked={v.makeDefault} disabled={Boolean(initial?.is_default)} onChange={(e) => setV({ ...v, makeDefault: e.target.checked })} className="h-4 w-4 accent-[#173D2E]" />
          Make this my default address
        </label>
      )}

      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}

      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <button type="button" onClick={onCancel} className="rounded-full border border-forest/25 px-6 py-3 text-sm font-bold hover:bg-cream-deep">Cancel</button>
        <button type="submit" disabled={busy || !cityKnown} className="inline-flex items-center justify-center gap-2 rounded-full bg-forest px-6 py-3 text-sm font-bold text-cream transition hover:bg-forest-soft disabled:opacity-60">
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} {initial ? 'Save changes' : 'Save address'}
        </button>
      </div>
    </form>
  );
}
