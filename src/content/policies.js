// Policy text uses only information already published on the site (COD, Rs. 250 flat delivery,
// 3-7 working day delivery, 7-day return window, JazzCash/EasyPaisa/bank refunds in 5-7 working days).
// Anything else is deliberately generic and is flagged in the owner-review report.
// Bump POLICY_VERSION whenever policy text changes; the backend records the accepted version.
export const POLICY_VERSION = '2026-12-10';
export const POLICY_UPDATED = '10 December 2026';

// Policy pages stay out of search results and the sitemap until the owner approves the wording.
export const POLICIES_APPROVED = false;

const consumerNote = 'Nothing in this policy limits any right you have under the consumer protection laws that apply in Pakistan. If this policy and a mandatory legal right conflict, the legal right applies.';

export const POLICIES = {
  terms: {
    path: '/terms', title: 'Terms & Conditions', short: 'Terms & Conditions',
    description: 'The terms that apply when you browse and order from Bazaar Retail in Pakistan, including Cash on Delivery orders.',
    intro: 'Please read these terms before placing an order. By using this website or placing an order you agree to them.',
    sections: [
      { h: 'About Bazaar Retail', p: ['Bazaar Retail is an online store serving customers in Pakistan. Products are sourced and fulfilled with the help of third-party dropshipping and fulfilment partners and delivered by courier.'] },
      { h: 'Orders and confirmation', ul: ['An order is a request to buy. It is accepted once we confirm it, which may be by phone call, WhatsApp or message.', 'We may contact you to verify your name, phone number and address. This helps prevent fake or accidental orders.', 'We may decline or cancel an order if an item is unavailable, a price or listing error is found, or the order details cannot be verified. If we cancel a prepaid or paid order we will refund what you paid.'] },
      { h: 'Products, availability and pricing', ul: ['Prices are shown in Pakistani Rupees (PKR). The price shown at checkout is the price for your order.', 'Availability depends on our fulfilment partners and can change without notice, so an item shown as available may later turn out to be out of stock.', 'Product images and descriptions are provided as accurately as possible; colours and packaging may vary slightly.', 'If a price is clearly wrong, we may correct it and ask you to confirm the order again before it is dispatched.'] },
      { h: 'Delivery charges and payment', p: ['Delivery charges are shown in your cart and at checkout before you place the order. Payment is by Cash on Delivery. See our Shipping & Delivery Policy and Payment Policy for details.'] },
      { h: 'Your responsibilities', ul: ['Give accurate, complete delivery details and a phone number on which you can be reached.', 'Be available to receive the parcel and check it when it arrives.', 'Keep your account login details private and tell us if you suspect unauthorised use.', 'Do not misuse the website, place fraudulent orders or attempt to disrupt the service.'] },
      { h: 'Returns, refunds and cancellations', p: ['These are covered by our Return & Refund Policy and Cancellation Policy, which form part of these terms.'] },
      { h: 'Liability', p: ['To the extent permitted by law we are not liable for indirect or consequential loss, or for delays caused by couriers, weather, strikes or other events outside our control. ' + consumerNote] },
      { h: 'Complaints and disputes', p: ['Please contact us first so we can try to resolve your complaint. If it is not resolved, you may use any remedies available to you under the laws of Pakistan, including approaching the relevant consumer protection authority or court. These terms are governed by the laws of Pakistan.'] },
      { h: 'Changes to these terms', p: ['We may update these terms. The version and date at the top of this page show when they last changed. The version accepted at checkout is recorded with your order.'] },
    ],
  },
  privacy: {
    path: '/privacy', title: 'Privacy Policy', short: 'Privacy Policy',
    description: 'How Bazaar Retail collects, uses, stores and protects your personal information, and who we share delivery details with.',
    intro: 'This policy explains what personal information we collect, why, and how it is handled.',
    sections: [
      { h: 'Information we collect', ul: ['Order and delivery details: name, phone number, delivery address, city and the products ordered.', 'Account details if you create an account: name, email address and sign-in information handled by our authentication provider.', 'Saved addresses, wishlist and cart contents linked to your account.', 'Optional newsletter email address, only if you choose to subscribe.', 'Basic technical data such as browser type and pages visited, if analytics are enabled.'] },
      { h: 'How we use it', ul: ['To confirm, process, deliver and support your orders.', 'To show your order history and saved addresses when you are signed in.', 'To prevent fraud and fake orders, and to meet legal obligations.', 'To send marketing messages only where you have separately agreed. Marketing consent is optional and never required to place an order.'] },
      { h: 'Sharing', p: ['We share only the information needed to fulfil your order — your name, phone number, delivery address and order items — with our dropshipping and fulfilment partners and with couriers who deliver it. Our service providers (for example hosting and database providers) process data on our behalf. We do not sell your personal information.'] },
      { h: 'Storage and protection', p: ['Order and account data is stored with our database and hosting providers. We restrict access to it and use secure connections. No online system is completely risk-free, so we cannot guarantee absolute security.'] },
      { h: 'Cookies and local storage', p: ['We use cookies and your browser’s local storage to keep you signed in, remember your cart and speed up the site. See our Cookie Policy.'] },
      { h: 'Your choices', ul: ['You can ask us to access, correct or delete your personal information, subject to records we must keep for legal or order reasons.', 'You can unsubscribe from marketing at any time.', 'You can delete saved addresses from My Addresses.'] },
      { h: 'Retention', p: ['We keep order records for as long as needed to provide service, handle returns and complaints, and meet legal obligations.'] },
      { h: 'Children', p: ['Our services are not directed to children under 18.'] },
      { h: 'Changes and complaints', p: ['We may update this policy; the version and date above show the current one. To raise a privacy concern, contact us through the Contact page.'] },
    ],
  },
  returns: {
    path: '/returns', title: 'Return & Refund Policy', short: 'Return & Refund Policy',
    description: 'How to request a return, replacement or refund from Bazaar Retail if an item arrives damaged, defective, incorrect or missing.',
    intro: 'If something is wrong with your order, we will make it right under the steps below.',
    sections: [
      { h: 'Return window', p: ['You can request a return, replacement or refund within 7 days of receiving your order.'] },
      { h: 'When you can request one', ul: ['The item arrived damaged, broken or defective.', 'You received the wrong product.', 'The item is significantly different from its description.', 'An item or part of your order is missing.'] },
      { h: 'Check your parcel', p: ['Please open and check your parcel when it is delivered. We strongly recommend recording an unboxing video; it helps us resolve damaged, incorrect or missing-item claims quickly.'] },
      { h: 'How to request', ol: ['Contact customer support within 7 days of delivery.', 'Give your order number and clear photos or video of the issue.', 'We review the request and tell you the outcome, which may be a replacement or a refund.'] },
      { h: 'Refunds', p: ['Approved refunds are paid by JazzCash, EasyPaisa or bank transfer within 5 to 7 working days of approval. Delivery charges are handled as described when we confirm the outcome.'] },
      { h: 'Items we may not accept', p: ['Items that are used, damaged by the customer or missing original parts may not qualify, unless the issue is a defect or error on our side.'] },
      { h: 'Your legal rights', p: [consumerNote] },
    ],
  },
  shipping: {
    path: '/shipping', title: 'Shipping & Delivery Policy', short: 'Shipping & Delivery',
    description: 'Delivery areas, delivery charges and estimated delivery times for Bazaar Retail orders across Pakistan.',
    intro: 'We deliver across Pakistan by courier with Cash on Delivery.',
    sections: [
      { h: 'Delivery area', p: ['We deliver to cities in our service list, which you choose at checkout, including Karachi, Lahore, Islamabad, Rawalpindi and Faisalabad.'] },
      { h: 'Estimated delivery time', p: ['Delivery usually takes 3 to 7 working days after order confirmation. This is an estimate, not a guarantee. Delays can occur because of couriers, weather, public holidays, remote areas or incorrect address details.'] },
      { h: 'Delivery charges', p: ['A flat delivery charge of Rs. 250 applies per order. The charge is shown in your cart and at checkout before you confirm.'] },
      { h: 'Order confirmation', p: ['We may call or message you on the phone number you provide to confirm your order and address before dispatch.'] },
      { h: 'Third-party fulfilment', p: ['Orders are prepared and dispatched through third-party fulfilment partners and delivered by courier. We share your name, phone number and delivery address with them for this purpose only.'] },
      { h: 'On delivery', p: ['Check your parcel when it arrives, then pay the courier in cash. If it is damaged, incorrect or incomplete, see the Return & Refund Policy.'] },
      { h: 'Failed delivery', p: ['If the courier cannot reach you or the address is wrong, delivery may be reattempted or the order may be cancelled.'] },
    ],
  },
  cancellation: {
    path: '/cancellation', title: 'Cancellation Policy', short: 'Cancellation Policy',
    description: 'How orders can be cancelled at Bazaar Retail, and when we may cancel an order.',
    intro: 'Please contact us as early as possible if you want to cancel an order.',
    sections: [
      { h: 'Cancelling an order', ul: ['Contact customer support with your order number and ask to cancel.', 'Because orders are processed quickly with fulfilment partners, we can only cancel if the order has not yet been handed to the courier. We will tell you whether cancellation is possible.', 'You may also decline an order when the courier arrives; however, repeated refusals of confirmed orders may lead us to decline future orders.'] },
      { h: 'When we may cancel', ul: ['The item is out of stock or no longer available.', 'A price or listing error is found.', 'We cannot verify your details or reach you.'] },
      { h: 'Payment', p: ['Orders are Cash on Delivery, so no payment is taken before delivery for a cancelled order.'] },
      { h: 'After delivery', p: ['Once delivered, the Return & Refund Policy applies instead.'] },
      { h: 'Your legal rights', p: [consumerNote] },
    ],
  },
  payment: {
    path: '/payment', title: 'Payment Policy', short: 'Payment Policy',
    description: 'Payment methods at Bazaar Retail: Cash on Delivery in PKR, price display and refund payment methods.',
    intro: 'Bazaar Retail currently accepts Cash on Delivery only.',
    sections: [
      { h: 'Cash on Delivery', p: ['Pay the courier in cash, in Pakistani Rupees, when your parcel is delivered. Please keep the exact amount ready where possible.'] },
      { h: 'Prices', p: ['All prices are in PKR. The total shown at checkout includes the product price and the delivery charge shown there.'] },
      { h: 'Online payments', p: ['We do not currently take card or online payments on this website. We will never ask you to send card numbers or passwords by phone, WhatsApp or message.'] },
      { h: 'Refunds', p: ['Approved refunds are paid by JazzCash, EasyPaisa or bank transfer. See the Return & Refund Policy.'] },
    ],
  },
  cookies: {
    path: '/cookies', title: 'Cookie Policy', short: 'Cookie Policy',
    description: 'How Bazaar Retail uses cookies, local storage and similar technologies for sign-in, your cart and site performance.',
    intro: 'This page explains the cookies and browser storage this website uses.',
    sections: [
      { h: 'What we use', ul: ['Authentication: keeps you signed in to your account.', 'Local storage: remembers your cart, wishlist and a cached product list so pages load faster.', 'Preferences: remembers choices such as dismissing a pop-up.', 'Analytics: if we enable analytics, it is used to understand how the site is used. We do not use it to identify you personally.'] },
      { h: 'Managing cookies', p: ['You can clear or block cookies and local storage in your browser settings. If you do, you may be signed out and your cart may be emptied, and some features may not work.'] },
      { h: 'Third parties', p: ['Fonts and similar assets may be loaded from third-party providers, which may receive your IP address when they are requested.'] },
      { h: 'More information', p: ['See our Privacy Policy for how personal information is handled.'] },
    ],
  },
  disclaimer: {
    path: '/disclaimer', title: 'Disclaimer', short: 'Disclaimer',
    description: 'Important notices about product information, availability, third-party fulfilment and website use at Bazaar Retail.',
    intro: 'Please note the following about the information on this website.',
    sections: [
      { h: 'Product information', p: ['We aim to keep product descriptions, images, prices and availability accurate, but details come from suppliers and may change or contain errors. Colours and packaging can differ slightly from images.'] },
      { h: 'Third-party fulfilment', p: ['Products are sourced and fulfilled through third-party partners and delivered by couriers. Delivery times are estimates and depend on them.'] },
      { h: 'Brand names', p: ['Brand and product names shown belong to their owners and are used only to describe products. Their use does not imply endorsement.'] },
      { h: 'External links', p: ['We are not responsible for the content of websites we link to.'] },
      { h: 'Your legal rights', p: [consumerNote] },
    ],
  },
};

export const POLICY_LIST = Object.values(POLICIES);
