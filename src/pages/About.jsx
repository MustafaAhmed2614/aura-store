import { Link } from 'react-router-dom';
import InfoPage, { Block } from './InfoPage';

export default function About() {
  return (
    <InfoPage
      title="About us"
      eyebrow="About Bazaar Retail"
      meta="About us"
      description="Bazaar Retail is a Pakistan-based online store built around simple, honest and safe shopping with Cash on Delivery."
      intro="Simple, honest and safe shopping in Pakistan."
    >
      <p>
        <strong>Bazaar Retail</strong> is a Pakistan-based online store built around one core idea: shopping online should be simple, honest, and completely safe. We bring useful everyday products from trusted suppliers directly to your doorstep, and you pay only when you receive your order.
      </p>
      <Block title="What we sell">
        <p>We focus on practical categories designed for modern Pakistani homes: kitchen tools and gadgets, grooming and personal care, mobile and car accessories, kids' educational items, home decor, and fitness essentials. Each product is carefully chosen for usefulness, fair pricing, and daily reliability.</p>
      </Block>
      <Block title="How orders work">
        <p>Products are sourced and fulfilled with the help of third-party partners and delivered by courier. We confirm your order, share only the delivery details needed to fulfil it, and you pay in cash on delivery. Read our <Link to="/shipping" className="font-semibold underline underline-offset-2">Shipping &amp; Delivery</Link>, <Link to="/returns" className="font-semibold underline underline-offset-2">Return &amp; Refund</Link> and <Link to="/privacy" className="font-semibold underline underline-offset-2">Privacy</Link> policies for details.</p>
      </Block>
      <Block title="Our promise">
        <ul className="list-disc space-y-2 pl-5">
          <li>Clear product information and honest item descriptions.</li>
          <li>Reliable Cash on Delivery across Karachi, Lahore, Islamabad, and all major Pakistani cities.</li>
          <li>Instant 24/7 support right on the website.</li>
          <li>A straightforward, hassle-free 7-day return process if an item arrives damaged or incorrect.</li>
        </ul>
      </Block>
      <div className="flex flex-wrap gap-3 pt-2">
        <Link to="/shop" className="rounded-full bg-forest px-6 py-3 text-sm font-bold text-cream hover:bg-forest-soft">Start shopping</Link>
        <Link to="/contact" className="rounded-full border border-forest/25 px-6 py-3 text-sm font-bold hover:bg-cream-deep">Contact us</Link>
      </div>
    </InfoPage>
  );
}
