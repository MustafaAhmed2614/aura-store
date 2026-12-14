import { lazy, Suspense } from 'react';
import PriceSync from './components/PriceSync';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { ToastProvider } from './context/ToastContext';
import { UIProvider } from './context/UIContext';
import { AuthProvider } from './context/AuthContext';
import { ProductsProvider } from './context/ProductsContext';
import { WishlistProvider } from './context/WishlistContext';
import { CartProvider } from './context/CartContext';
import { OrdersProvider } from './context/OrdersContext';
import { AddressesProvider } from './context/AddressesContext';
import { CheckoutProvider } from './context/CheckoutContext';
import MainLayout from './layouts/MainLayout';
import RequireAuth from './components/RequireAuth';
import { PageSkeleton } from './components/ui/Skeletons';
import Home from './pages/Home';

// Route-based code splitting: only the home page ships in the entry bundle.
const Shop = lazy(() => import('./pages/Shop'));
const Category = lazy(() => import('./pages/Category'));
const ProductDetail = lazy(() => import('./pages/ProductDetail'));
const Search = lazy(() => import('./pages/Search'));
const Wishlist = lazy(() => import('./pages/Wishlist'));
const Cart = lazy(() => import('./pages/Cart'));
const Checkout = lazy(() => import('./pages/Checkout'));
const Account = lazy(() => import('./pages/Account'));
const Orders = lazy(() => import('./pages/Orders'));
const Addresses = lazy(() => import('./pages/Addresses'));
const OrderDetail = lazy(() => import('./pages/OrderDetail'));
const About = lazy(() => import('./pages/About'));
const Contact = lazy(() => import('./pages/Contact'));
const FAQ = lazy(() => import('./pages/FAQ'));
const Policy = lazy(() => import('./pages/Policy'));
const NotFound = lazy(() => import('./pages/NotFound'));

// Admin area: its own layout; every API call is authorized server-side.
const AdminGuard = lazy(() => import('./admin/AdminGuard'));
const AdminLayout = lazy(() => import('./admin/AdminLayout'));
const AdminDashboard = lazy(() => import('./admin/pages/Dashboard'));
const AdminOrders = lazy(() => import('./admin/pages/Orders'));
const AdminOrderDetail = lazy(() => import('./admin/pages/OrderDetail'));
const AdminUncertain = lazy(() => import('./admin/pages/Uncertain'));
const AdminCancellations = lazy(() => import('./admin/pages/Cancellations'));
const AdminProducts = lazy(() => import('./admin/pages/Products'));
const AdminCustomers = lazy(() => import('./admin/pages/Customers').then((m) => ({ default: m.Customers })));
const AdminCustomerDetail = lazy(() => import('./admin/pages/Customers').then((m) => ({ default: m.CustomerDetail })));
const AdminReports = lazy(() => import('./admin/pages/Reports'));
const AdminSettings = lazy(() => import('./admin/pages/Settings'));
const AdminSmartPricing = lazy(() => import('./admin/pages/SmartPricing'));
const AdminPromotions = lazy(() => import('./admin/pages/Promotions'));
const Sale = lazy(() => import('./pages/Sale'));

const guard = (element) => <RequireAuth>{element}</RequireAuth>;

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <UIProvider>
          <AuthProvider>
            <ProductsProvider>
              <WishlistProvider>
                <CartProvider>
                  <OrdersProvider>
                    <AddressesProvider>
                    <CheckoutProvider>
                      <PriceSync />
                      <Suspense fallback={<PageSkeleton />}>
                        <Routes>
                          <Route path="admin" element={<AdminGuard><AdminLayout /></AdminGuard>}>
                            <Route index element={<AdminDashboard />} />
                            <Route path="orders" element={<AdminOrders />} />
                            <Route path="orders/:id" element={<AdminOrderDetail />} />
                            <Route path="uncertain" element={<AdminUncertain />} />
                            <Route path="cancellations" element={<AdminCancellations />} />
                            <Route path="products" element={<AdminProducts />} />
                            <Route path="customers" element={<AdminCustomers />} />
                            <Route path="customers/:key" element={<AdminCustomerDetail />} />
                            <Route path="reports" element={<AdminReports />} />
                            <Route path="settings" element={<AdminSettings />} />
                            <Route path="promotions" element={<AdminPromotions />} />
                            <Route path="smart-pricing" element={<AdminSmartPricing />} />
                            <Route path="*" element={<AdminDashboard />} />
                          </Route>
                          <Route element={<MainLayout />}>
                            <Route index element={<Home />} />
                            <Route path="shop" element={<Shop />} />
                            <Route path="sale" element={<Sale />} />
                            <Route path="category/:slug" element={<Category />} />
                            <Route path="product/:id" element={<ProductDetail />} />
                            <Route path="search" element={<Search />} />
                            <Route path="wishlist" element={<Wishlist />} />
                            <Route path="cart" element={<Cart />} />
                            <Route path="checkout" element={<Checkout />} />
                            <Route path="account" element={guard(<Account />)} />
                            <Route path="account/addresses" element={guard(<Addresses />)} />
                            <Route path="account/orders" element={guard(<Orders />)} />
                            <Route path="account/orders/:id" element={guard(<OrderDetail />)} />
                            <Route path="about" element={<About />} />
                            <Route path="contact" element={<Contact />} />
                            <Route path="faq" element={<FAQ />} />
                            <Route path="shipping" element={<Policy id="shipping" />} />
                            <Route path="returns" element={<Policy id="returns" />} />
                            <Route path="terms" element={<Policy id="terms" />} />
                            <Route path="privacy" element={<Policy id="privacy" />} />
                            <Route path="cancellation" element={<Policy id="cancellation" />} />
                            <Route path="payment" element={<Policy id="payment" />} />
                            <Route path="cookies" element={<Policy id="cookies" />} />
                            <Route path="disclaimer" element={<Policy id="disclaimer" />} />
                            <Route path="*" element={<NotFound />} />
                          </Route>
                        </Routes>
                      </Suspense>
                    </CheckoutProvider>
                    </AddressesProvider>
                  </OrdersProvider>
                </CartProvider>
              </WishlistProvider>
            </ProductsProvider>
          </AuthProvider>
        </UIProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}
