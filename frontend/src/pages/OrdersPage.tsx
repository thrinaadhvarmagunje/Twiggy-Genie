import React from "react";
import { AccountPage } from "./AccountPage";

/**
 * Keeps `/orders` deep links, push notification taps, and nav routes working seamlessly
 * inside the authentic Swiggy "MY ACCOUNT" shell with Orders active.
 */
export const OrdersPage: React.FC = () => {
  return <AccountPage defaultTab="orders" />;
};
