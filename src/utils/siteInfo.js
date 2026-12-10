// Business information that already existed on the website.
// Nothing here is new: it is moved out of App.jsx so pages can share it.

// Contact channels are intentionally empty: none existed in the original site.
// Fill these in (e.g. email: 'support@...') and the Contact page and footer show them.
export const CONTACT = {
  email: 'bazaarretailpk@gmail.com',
  phone: '',
  whatsapp: '+923428171733',
  whatsappUrl: 'https://wa.me/923428171733',
};

export const BENEFITS = [
  { icon: 'cod', title: 'Cash on Delivery', text: 'Inspect your order and pay cash when it reaches your doorstep.' },
  { icon: 'truck', title: 'Delivery Across Pakistan', text: 'Delivery to Karachi, Lahore, Islamabad, Rawalpindi, Faisalabad and across Pakistan.' },
  { icon: 'returns', title: 'Easy 7-Day Returns', text: 'Request a return within 7 days if an item arrives damaged or incorrect.' },
  { icon: 'support', title: '24/7 AI Support', text: 'Use the on-site support assistant for delivery, COD and return questions.' },
];

export const FAQS = [
  { q: 'Do you offer Cash on Delivery across Pakistan?', a: 'Yes! You pay cash to the courier representative when your parcel is delivered to your house.' },
  { q: 'How long does delivery take?', a: 'Delivery typically takes 3 to 7 working days after phone or order confirmation.' },
  { q: 'What are the delivery charges?', a: 'Flat delivery charges are Rs. 250 per order.' },
  { q: 'Why do you call or message to confirm orders?', a: 'Order confirmation helps verify your exact address and prevents fake or accidental orders.' },
  { q: 'What payment methods do you accept?', a: 'We currently accept Cash on Delivery only. You pay the courier in cash, in PKR, when your parcel arrives.' },
  { q: 'Can I cancel my order?', a: 'Contact customer support with your order number as early as possible. Cancellation is possible only if the order has not yet been handed to the courier. See our Cancellation Policy.' },
  { q: 'Who fulfils and delivers my order?', a: 'Orders are prepared by third-party fulfilment partners and delivered by courier. We share only the delivery details needed for this. See our Privacy Policy.' },
  { q: 'What if my item arrives damaged?', a: 'Contact us within 7 days with pictures/video, and we will send a free replacement.' },
  { q: 'How do I request a return or refund?', a: 'Contact our customer support team with your order number and photos/video of the issue within 7 days. Once verified, we will issue a replacement or refund via JazzCash, EasyPaisa, or Bank Transfer within 5 to 7 working days.' },
];

export const CHAT_ANSWERS = {
  delivery: 'Bazaar Retail ki delivery poore Pakistan mein 3 se 7 working days ke andar ho jaati hai. Delivery charges flat Rs. 250 hain.',
  cod: 'Ji bilkul! 100% Cash on Delivery (COD) available hai. Parcel receive karne par doorstep par cash payment karein.',
  returns: '7-Day Return Policy hai. Agar parcel damaged ya wrong aaye toh hum direct replacement ya refund issue karte hain.',
  tracking: 'Order confirm hote hi hum phone/WhatsApp par tracking link provide karte hain taakay aap courier status dekh sakein.',
};

export const SITE_URL = 'https://bazaarretail.com';

// Legal entity details are intentionally empty: no verified registration data exists in the project.
// Fill in once confirmed; policy pages and the footer show only non-empty values.
export const BUSINESS = { tradingName: 'Bazaar Retail', legalName: '', registrationNo: '', ntn: '', address: '' };

// Verified social profiles only. Empty = not shown anywhere (footer, JSON-LD).
export const SOCIAL = { facebook: '', instagram: 'https://www.instagram.com/bazaarretailpk/', tiktok: '', youtube: '' };
