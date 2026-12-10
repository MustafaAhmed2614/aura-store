import { useContext } from 'react';
import {
  AuthContext, CartContext, ProductsContext, WishlistContext,
  ToastContext, UIContext, OrdersContext, CheckoutContext, AddressesContext
} from '../context/contexts';

const need = (value, name) => {
  if (!value) throw new Error(`${name} must be used inside its provider`);
  return value;
};

export const useAuth = () => need(useContext(AuthContext), 'useAuth');
export const useCart = () => need(useContext(CartContext), 'useCart');
export const useProducts = () => need(useContext(ProductsContext), 'useProducts');
export const useWishlist = () => need(useContext(WishlistContext), 'useWishlist');
export const useToast = () => need(useContext(ToastContext), 'useToast');
export const useUI = () => need(useContext(UIContext), 'useUI');
export const useOrders = () => need(useContext(OrdersContext), 'useOrders');
export const useCheckout = () => need(useContext(CheckoutContext), 'useCheckout');
export const useAddresses = () => need(useContext(AddressesContext), 'useAddresses');
