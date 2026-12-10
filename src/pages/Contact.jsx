import { Link } from 'react-router-dom';
import { AtSign, Mail, MessageCircle, Phone } from 'lucide-react';
import InfoPage from './InfoPage';
import { useUI } from '../hooks/useStore';
import { CONTACT, SOCIAL } from '../utils/siteInfo';

const card = 'flex h-full flex-col rounded-2xl border border-forest/10 bg-white p-5 shadow-card';

export default function Contact() {
  const { setIsChatOpen } = useUI();
  return (
    <InfoPage
      title="Contact us"
      eyebrow="We're here to help"
      meta="Contact us"
      description="Get help with delivery, Cash on Delivery, returns and your Bazaar Retail orders."
      intro="The quickest way to get an answer is our on-site support assistant, available 24/7."
    >
      <ul className="grid gap-4 sm:grid-cols-2">
        <li>
          <div className={card}>
            <MessageCircle className="h-6 w-6 text-gold-ink" aria-hidden="true" />
            <h2 className="mt-3 font-bold">Support assistant</h2>
            <p className="mt-1 flex-1 text-sm text-forest/75">Ask about delivery, Cash on Delivery and returns at any time.</p>
            <button type="button" onClick={() => setIsChatOpen(true)} className="mt-4 w-fit rounded-full bg-forest px-5 py-2.5 text-sm font-bold text-cream hover:bg-forest-soft">Start a chat</button>
          </div>
        </li>
        <li>
          <div className={card}>
            <Mail className="h-6 w-6 text-gold-ink" aria-hidden="true" />
            <h2 className="mt-3 font-bold">Help articles</h2>
            <p className="mt-1 flex-1 text-sm text-forest/75">Find answers on delivery, order confirmation and returns.</p>
            <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-sm font-bold">
              <Link to="/faq" className="underline underline-offset-4">FAQ</Link>
              <Link to="/shipping" className="underline underline-offset-4">Shipping</Link>
              <Link to="/returns" className="underline underline-offset-4">Returns</Link>
              <Link to="/cancellation" className="underline underline-offset-4">Cancellation</Link>
            </div>
          </div>
        </li>
        {CONTACT.email && (
          <li><div className={card}><Mail className="h-6 w-6 text-gold-ink" aria-hidden="true" /><h2 className="mt-3 font-bold">Email</h2><a href={`mailto:${CONTACT.email}`} className="mt-1 text-sm underline">{CONTACT.email}</a></div></li>
        )}
        {CONTACT.phone && (
          <li><div className={card}><Phone className="h-6 w-6 text-gold-ink" aria-hidden="true" /><h2 className="mt-3 font-bold">Phone</h2><a href={`tel:${CONTACT.phone}`} className="mt-1 text-sm underline">{CONTACT.phone}</a></div></li>
        )}
        {CONTACT.whatsapp && CONTACT.whatsappUrl && (
          <li><div className={card}><MessageCircle className="h-6 w-6 text-gold-ink" aria-hidden="true" /><h2 className="mt-3 font-bold">WhatsApp</h2><a href={CONTACT.whatsappUrl} target="_blank" rel="noopener noreferrer" className="mt-1 text-sm underline">{CONTACT.whatsapp}</a></div></li>
        )}
        {SOCIAL.instagram && (
          <li><div className={card}><AtSign className="h-6 w-6 text-gold-ink" aria-hidden="true" /><h2 className="mt-3 font-bold">Instagram</h2><a href={SOCIAL.instagram} target="_blank" rel="noopener noreferrer" className="mt-1 text-sm underline">@bazaarretailpk</a></div></li>
        )}
      </ul>
      <p className="text-sm text-forest/75">
        Already placed an order? Every order is confirmed by phone call or SMS before dispatch. Signed-in customers can review their orders in <Link to="/account/orders" className="font-semibold underline underline-offset-2">My orders</Link>.
      </p>
    </InfoPage>
  );
}
