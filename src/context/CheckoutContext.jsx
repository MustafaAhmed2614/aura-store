import { useEffect, useRef, useState } from 'react';
import { CheckoutContext } from './contexts';
import { supabase } from '../services/supabase';
import { useAuth, useCart } from '../hooks/useStore';
import { POLICY_VERSION } from '../content/policies';

// Order placement logic is unchanged from App.jsx: same payload, same
// idempotency request id, same test-order handling. It lives in a provider so
// the form and the request id survive navigation between pages.
export function CheckoutProvider({ children }) {
  const { authUser } = useAuth();
  const { cart, grandTotal, syncPrices, getCheckoutState, clearCartAfterOrder } = useCart();

  const [formData, setFormData] = useState({ name: '', phone: '', city: '', address: '' });
  const [orderSubmitted, setOrderSubmitted] = useState(false);
  const [isTestOrder, setIsTestOrder] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  // Mandatory, never pre-ticked. Kept here so it survives a visit to a policy page and back.
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [checkoutError, setCheckoutError] = useState('');
  const [cartWarning, setCartWarning] = useState('');
  // Set when the server re-priced the order (sale started/ended, price or availability change).
  const [priceChange, setPriceChange] = useState(null);
  const orderRequestIdRef = useRef(null);
  const submittingRef = useRef(false); // blocks double-clicks before React re-renders

  const checkoutPayloadKey = JSON.stringify({
    checkout_owner: authUser?.id || 'guest',
    products: cart.map(item => ({ product_id: item.id, quantity: item.quantity })),
    full_name: formData.name,
    phone: formData.phone,
    address: formData.address,
    destination_city: formData.city
  });

  const previousCheckoutPayloadKeyRef = useRef(checkoutPayloadKey);

  useEffect(() => {
    if (previousCheckoutPayloadKeyRef.current !== checkoutPayloadKey) {
      orderRequestIdRef.current = null;
      previousCheckoutPayloadKeyRef.current = checkoutPayloadKey;
    }
  }, [checkoutPayloadKey]);

  const resetResult = () => {
    setOrderSubmitted(false);
    setIsTestOrder(false);
    setCheckoutError('');
    setCartWarning('');
    setPriceChange(null);
  };

  const handlePlaceOrder = async (e) => {
    e.preventDefault();

    if (isSubmitting || submittingRef.current) return;
    setCheckoutError('');
    setPriceChange(null);

    if (!formData.name || !formData.phone || !formData.city || !formData.address) {
      setCheckoutError('Please complete all delivery fields.');
      return;
    }

    if (!termsAccepted) {
      setCheckoutError('Please accept the Terms & Conditions to place your order.');
      return;
    }

    const checkoutOwner = authUser?.id || 'guest';
    const { cartReady, owner, revision: checkoutRevision } = getCheckoutState();

    if (!cartReady || owner !== checkoutOwner) {
      setCheckoutError('Cart is loading. Please try again.');
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);

    try {
      const baseUrl = import.meta.env.VITE_API_URL;

      if (!baseUrl) {
        throw new Error('Backend API URL is not configured.');
      }

      // One unique ID per checkout attempt; reused if the request is retried.
      if (!orderRequestIdRef.current) {
        orderRequestIdRef.current = crypto.randomUUID();
      }

      const checkoutHeaders = { 'Content-Type': 'application/json' };

      if (authUser?.id) {
        if (!supabase) {
          throw new Error('Authentication is unavailable.');
        }

        const { data, error } = await supabase.auth.getSession();
        const session = data?.session;

        if (error || !session?.access_token || session.user?.id !== checkoutOwner) {
          throw new Error('Your session has expired. Please log in again.');
        }

        checkoutHeaders.Authorization = `Bearer ${session.access_token}`;
      }

      const orderPayload = {
        request_id: orderRequestIdRef.current,
        products: cart.map(item => ({
          product_id: item.id,
          quantity: item.quantity
        })),
        full_name: formData.name,
        address: formData.address,
        destination_city: formData.city,
        phone: formData.phone,
        shp_type: 1,
        payment_method: 'cod',
        terms_accepted: true,
        terms_version: POLICY_VERSION,
        // What the customer is looking at. If the server's total differs, nothing is submitted.
        expected_total: grandTotal
      };

      const response = await fetch(
        `${baseUrl.replace(/\/$/, '')}/api/orders`,
        {
          method: 'POST',
          headers: checkoutHeaders,
          body: JSON.stringify(orderPayload)
        }
      );

      const result = await response.json().catch(() => ({}));

      const validatedTestOrder =
        response.ok &&
        result.test_mode === true &&
        result.status === 'validated_test' &&
        result.success === false;

      if (response.status === 409 && result.detail?.code === 'price_changed') {
        // Adopt the server's prices and make the customer confirm the new total (a second press of Place order).
        const updates = {};
        for (const line of result.detail.items || []) {
          const regular = Number(line.regular_price);
          const unit = Number(line.unit_price);
          updates[String(line.product_id)] = { price: unit, originalPrice: regular > unit ? regular : null, discountPercent: regular > unit ? Math.round(((regular - unit) / regular) * 1000) / 10 : 0, saleEndsAt: null };
        }
        syncPrices(updates);
        setPriceChange({ oldTotal: Number(result.detail.expected_total), newTotal: Number(result.detail.actual_total) });
        return;
      }

      if (!validatedTestOrder && (!response.ok || result.success !== true)) {
        const detail =
          typeof result.detail === 'string'
            ? result.detail
            : typeof result.message === 'string'
              ? result.message
              : 'Failed to place order.';

        // 503/409 can mean the supplier outcome is uncertain: never invite a second attempt.
        throw new Error(
          response.status === 503 || response.status === 409
            ? `${detail} Please check My Orders before trying again.`
            : detail
        );
      }

      // Backend has confirmed a real order or a validated test order.
      setIsTestOrder(validatedTestOrder);
      setOrderSubmitted(true);
      setTermsAccepted(false);
      orderRequestIdRef.current = null;

      try {
        await clearCartAfterOrder(checkoutOwner, checkoutRevision);
      } catch (cartError) {
        console.error('Order saved but cart cleanup failed:', cartError);
        setCartWarning(
          'Your order was placed successfully, but we could not clear your cart. ' +
          'Please do not place the same order again.'
        );
      }
    } catch (err) {
      console.error('Order placement failed:', err);
      setCheckoutError(err.message || 'Failed to place order. Please try again.');
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <CheckoutContext.Provider
      value={{
        formData, setFormData, termsAccepted, setTermsAccepted, orderSubmitted, isTestOrder, isSubmitting,
        checkoutError, cartWarning, priceChange, handlePlaceOrder, resetResult
      }}
    >
      {children}
    </CheckoutContext.Provider>
  );
}
