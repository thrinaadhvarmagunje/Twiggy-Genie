import React from "react";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { CartDrawer } from "./components/CartDrawer";
import { CheckoutModal } from "./components/CheckoutModal";
import { GenieDrawer } from "./components/GenieDrawer";
import { MobileBottomNav } from "./components/MobileBottomNav";
import { ProfileModal } from "./components/ProfileModal";
import { AuthProvider } from "./context/AuthContext";
import { CartProvider } from "./context/CartContext";
import { OrderNotificationProvider } from "./context/OrderNotificationContext";
import { WakeWordProvider } from "./context/WakeWordContext";
import { AccountPage } from "./pages/AccountPage";
import { GeniePage } from "./pages/GeniePage";
import { GroupOrderPage } from "./pages/GroupOrderPage";
import { HomePage } from "./pages/HomePage";
import { OrderDeepLinkPage } from "./pages/OrderDeepLinkPage";
import { OrdersPage } from "./pages/OrdersPage";
import { PartnerPage } from "./pages/PartnerPage";
import { RestaurantPage } from "./pages/RestaurantPage";

export function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <OrderNotificationProvider>
          <CartProvider>
            <WakeWordProvider>
              <Routes>
                <Route path="/" element={<HomePage />} />
                <Route path="/restaurant/:id" element={<RestaurantPage />} />
                <Route path="/genie" element={<GeniePage />} />
                <Route path="/order" element={<OrderDeepLinkPage />} />
                <Route path="/orders" element={<OrdersPage />} />
                <Route path="/account" element={<AccountPage />} />
                <Route path="/partner" element={<PartnerPage />} />
                <Route path="/group/:code" element={<GroupOrderPage />} />
              </Routes>
              <MobileBottomNav />
              <GenieDrawer />
              <CartDrawer />
              <CheckoutModal />
              <ProfileModal />
            </WakeWordProvider>
          </CartProvider>
        </OrderNotificationProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;
