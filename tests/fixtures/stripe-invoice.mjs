export function stripeInvoiceFixture(binding) {
  const { account, customer, invoice: id, subscription, price, periodStart, periodEnd } = binding;
  const amount = Number(binding.amount);
  const currency = binding.currency.toLowerCase();
  const intent = "pi_PaymentFixture";
  const charge = "ch_ChargeFixture";
  return { account, invoice: {
    object: "invoice", id, billing_reason: "subscription_cycle", livemode: false, status: "paid", collection_method: "charge_automatically",
    customer, currency, amount_paid: amount, total: amount, amount_overpaid: 0, amount_paid_off_stripe: 0,
    amount_remaining: 0, starting_balance: 0, pre_payment_credit_notes_amount: 0, post_payment_credit_notes_amount: 0,
    total_discount_amounts: [], total_taxes: [], parent: { type: "subscription_details", subscription_details: { subscription } },
    lines: { object: "list", has_more: false, data: [{ object: "line_item", livemode: false, amount, currency,
      quantity: 1, discount_amounts: [], taxes: [], period: { start: periodStart, end: periodEnd },
      pricing: { type: "price_details", price_details: { price } },
      parent: { type: "subscription_item_details", subscription_item_details: { subscription, proration: false } } }] },
    payments: { object: "list", has_more: false, data: [{ object: "invoice_payment", invoice: id, livemode: false, status: "paid",
      amount_paid: amount, currency, payment: { type: "payment_intent", payment_intent: intent } }] },
  }, paymentIntent: { object: "payment_intent", livemode: false, id: intent, customer,
    currency, status: "succeeded", amount_received: amount, latest_charge: charge },
  charge: { object: "charge", livemode: false, status: "succeeded", id: charge, paid: true, captured: true,
    disputed: false, refunded: false, amount_refunded: 0, amount_captured: amount, currency,
    payment_intent: intent, customer, transfer_data: null } };
}
