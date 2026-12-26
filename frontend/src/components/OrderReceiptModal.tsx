import React from "react";
import { Printer, X } from "lucide-react";
import type { Order } from "../lib/types";

interface OrderReceiptModalProps {
  order: Order;
  onClose: () => void;
}

export const OrderReceiptModal: React.FC<OrderReceiptModalProps> = ({ order, onClose }) => {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm print:hidden" onClick={onClose} />

      <div className="relative z-10 bg-white rounded-3xl shadow-2xl w-full max-w-md overflow-hidden receipt-printable">
        {/* Header */}
        <div className="px-6 py-4 bg-[#02060C] text-white flex items-center justify-between">
          <div>
            <div className="font-extrabold text-base tracking-tight">
              Twiggy <span className="text-[#FC8019]">Genie</span> — Tax Invoice
            </div>
            <div className="text-[11px] text-gray-300 mt-0.5">Order ID: {order.order_id}</div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-white/10 transition print:hidden"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Receipt Body */}
        <div className="p-6 space-y-4 text-sm">
          <div className="flex justify-between text-xs text-gray-500 border-b border-dashed border-gray-300 pb-3">
            <div>
              <div className="font-bold text-[#02060C]">{order.restaurant_name}</div>
              <div>Restaurant ID: {order.restaurant_id}</div>
            </div>
            <div className="text-right">
              <div>{new Date(order.placed_at).toLocaleDateString("en-IN")}</div>
              <div className="font-bold uppercase text-[#1BA672]">{order.payment_status}</div>
            </div>
          </div>

          <div className="text-xs text-gray-600">
            <span className="font-bold text-[#02060C]">Deliver To:</span> {order.delivery_address}
          </div>

          <div className="border-t border-b border-gray-200 py-3 space-y-2 text-xs">
            {order.items.map((it) => (
              <div key={it.dish_id} className="flex justify-between gap-2">
                <span className="text-gray-800 font-medium">
                  {it.quantity}× {it.dish_name}
                </span>
                <span className="font-bold shrink-0">₹{it.line_total}</span>
              </div>
            ))}
          </div>

          <div className="space-y-1.5 text-xs text-gray-600">
            <div className="flex justify-between">
              <span>Item Subtotal</span>
              <span>₹{order.subtotal}</span>
            </div>
            <div className="flex justify-between">
              <span>Delivery Fee</span>
              <span>{order.delivery_fee === 0 ? "FREE" : `₹${order.delivery_fee}`}</span>
            </div>
            <div className="flex justify-between">
              <span>Platform Fee</span>
              <span>₹{order.platform_fee}</span>
            </div>
            <div className="flex justify-between">
              <span>GST (5%)</span>
              <span>₹{order.tax}</span>
            </div>
            {Boolean(order.discount && order.discount > 0) && (
              <div className="flex justify-between text-[#1BA672] font-bold">
                <span>Coupon Discount ({order.coupon_code})</span>
                <span>− ₹{order.discount}</span>
              </div>
            )}
            <div className="pt-2 border-t border-gray-200 flex justify-between font-extrabold text-base text-[#02060C]">
              <span>Grand Total</span>
              <span>₹{order.total}</span>
            </div>
          </div>

          <div className="text-[11px] text-gray-400 flex justify-between">
            <span>Mode: {order.payment_method}</span>
            {order.razorpay_payment_id && (
              <span className="font-mono truncate max-w-[180px]">
                Txn: {order.razorpay_payment_id}
              </span>
            )}
          </div>

          <div className="pt-2 flex gap-2 print:hidden">
            <button
              onClick={() => window.print()}
              className="flex-1 py-2.5 rounded-xl bg-[#FC8019] hover:bg-[#E06600] text-white font-extrabold text-xs flex items-center justify-center gap-1.5 transition"
            >
              <Printer className="w-4 h-4" /> Print / Save PDF
            </button>
            <button
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold text-xs transition"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
