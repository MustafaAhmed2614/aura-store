import { useEffect, useState } from 'react';
import { MapPin, Plus } from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta';
import Breadcrumbs from '../components/ui/Breadcrumbs';
import PageHeader from '../components/ui/PageHeader';
import EmptyState from '../components/ui/EmptyState';
import Overlay from '../components/ui/Overlay';
import AddressForm from '../components/AddressForm';
import { useAddresses, useToast } from '../hooks/useStore';

export default function Addresses() {
  usePageMeta('My addresses', undefined, { noindex: true });
  const { addresses, loaded, loading, error, loadAddresses, saveAddress, setDefaultAddress, deleteAddress } = useAddresses();
  const { toast } = useToast();
  const [editing, setEditing] = useState(null); // null | 'new' | address
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(null);

  useEffect(() => { loadAddresses(true); }, [loadAddresses]);

  const run = async (fn, okMessage) => {
    setBusy(true);
    setFormError('');
    try {
      await fn();
      toast(okMessage);
      return true;
    } catch (e) {
      setFormError(e.message);
      toast(e.message, { type: 'error' });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const onSubmit = async (values, makeDefault) => {
    const isNew = editing === 'new';
    const ok = await run(() => saveAddress(values, { id: isNew ? null : editing.id, makeDefault }), isNew ? 'Address saved' : 'Address updated');
    if (ok) setEditing(null);
  };

  return (
    <div className="page-container max-w-4xl py-8 sm:py-10">
      <Breadcrumbs items={[{ label: 'Home', to: '/' }, { label: 'My account', to: '/account' }, { label: 'My addresses' }]} />
      <PageHeader eyebrow="Delivery" title="My addresses" text="Saved addresses are used to fill in checkout for you. Changing them never affects past orders." />

      {error && (
        <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-red-50 p-4 text-sm text-red-800">
          {error}
          <button type="button" onClick={() => loadAddresses(true)} className="rounded-full border border-red-300 px-4 py-1.5 font-bold hover:bg-red-100">Try again</button>
        </div>
      )}

      {editing ? (
        <section className="rounded-3xl border border-forest/10 bg-white p-5 shadow-card sm:p-7" aria-label={editing === 'new' ? 'Add address' : 'Edit address'}>
          <h2 className="mb-5 font-serif text-xl font-semibold">{editing === 'new' ? 'Add a new address' : 'Edit address'}</h2>
          <AddressForm
            key={editing === 'new' ? 'new' : editing.id}
            initial={editing === 'new' ? null : editing}
            isFirst={editing === 'new' && addresses.length === 0}
            busy={busy}
            error={formError}
            onSubmit={onSubmit}
            onCancel={() => { setEditing(null); setFormError(''); }}
          />
        </section>
      ) : loading && !loaded ? (
        <div className="space-y-3" role="status" aria-label="Loading addresses">{[0, 1].map((i) => <div key={i} className="skeleton h-36 rounded-2xl" />)}</div>
      ) : loaded && addresses.length === 0 ? (
        <EmptyState icon={MapPin} title="No saved addresses" text="Add an address to speed up checkout next time.">
          <button type="button" onClick={() => setEditing('new')} className="mt-6 rounded-full bg-forest px-6 py-3 text-sm font-bold text-cream hover:bg-forest-soft">Add address</button>
        </EmptyState>
      ) : (
        <>
          <ul className="grid gap-4 sm:grid-cols-2">
            {addresses.map((a) => (
              <li key={a.id} className="flex flex-col rounded-2xl border border-forest/10 bg-white p-5 shadow-card">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-forest/10 px-3 py-1 text-xs font-bold">{a.label}</span>
                  {a.is_default && <span className="rounded-full bg-gold/25 px-3 py-1 text-xs font-bold text-gold-ink">Default</span>}
                </div>
                <p className="mt-3 font-semibold">{a.full_name}</p>
                <p className="text-sm text-forest/75">{a.phone}</p>
                <p className="mt-2 flex-1 break-words text-sm leading-6 text-forest/85">{a.address}, {a.city_name}</p>
                <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2 border-t border-forest/10 pt-3 text-sm font-bold">
                  <button type="button" onClick={() => { setFormError(''); setEditing(a); }} className="underline underline-offset-4">Edit</button>
                  {!a.is_default && <button type="button" disabled={busy} onClick={() => run(() => setDefaultAddress(a.id), 'Default address updated')} className="underline underline-offset-4 disabled:opacity-50">Set as default</button>}
                  <button type="button" onClick={() => setConfirmDelete(a)} className="text-red-700 underline underline-offset-4">Delete</button>
                </div>
              </li>
            ))}
          </ul>
          <button type="button" onClick={() => { setFormError(''); setEditing('new'); }} className="mt-6 inline-flex items-center gap-2 rounded-full bg-forest px-6 py-3 text-sm font-bold text-cream hover:bg-forest-soft">
            <Plus className="h-4 w-4" aria-hidden="true" /> Add new address
          </button>
        </>
      )}

      {confirmDelete && (
        <Overlay label="Delete address" onClose={() => setConfirmDelete(null)} maxWidth="max-w-md" panelClassName="rounded-3xl p-6">
          <h2 className="font-serif text-xl font-semibold">Delete this address?</h2>
          <p className="mt-2 text-sm text-forest/80">{confirmDelete.label}: {confirmDelete.address}, {confirmDelete.city_name}. Your previous orders are not affected.</p>
          <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <button type="button" onClick={() => setConfirmDelete(null)} className="rounded-full border border-forest/25 px-6 py-3 text-sm font-bold hover:bg-cream-deep">Cancel</button>
            <button type="button" disabled={busy} onClick={async () => { const ok = await run(() => deleteAddress(confirmDelete.id), 'Address deleted'); if (ok) setConfirmDelete(null); }} className="rounded-full bg-red-700 px-6 py-3 text-sm font-bold text-white hover:bg-red-800 disabled:opacity-60">Delete address</button>
          </div>
        </Overlay>
      )}
    </div>
  );
}
