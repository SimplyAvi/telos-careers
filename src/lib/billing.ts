import type { FeeTerms, Invoice, PaymentPlan, Placement } from "@/types/domain";

export function calculatePlacementFee(salary: number, terms: FeeTerms): number {
  if (!Number.isFinite(salary) || salary < 0) throw new Error("Salary must be a non-negative number");
  if (terms.basis === "flat-fee") {
    if (terms.flatAmount === undefined || terms.flatAmount < 0) throw new Error("Flat fee terms require a non-negative amount");
    return Math.round(terms.flatAmount * 100) / 100;
  }
  if (terms.percent === undefined || terms.percent < 0 || terms.percent > 100) throw new Error("Salary percentage must be between 0 and 100");
  return Math.round(salary * (terms.percent / 100) * 100) / 100;
}

export function createPlacementInvoice(placement: Placement, terms: FeeTerms, dueDate: string, issuedAt: string): Invoice {
  return { id: `invoice-${placement.id}`, placementId: placement.id, amount: calculatePlacementFee(placement.salary, terms), currency: terms.currency, issuedAt, dueDate, status: "pending", feeTermsId: terms.id };
}

export function createPaymentPlan(invoice: Invoice, installments: number, nextDueDate: string): PaymentPlan {
  if (!Number.isInteger(installments) || installments < 2) throw new Error("Payment plans require at least two installments");
  return { id: `plan-${invoice.id}`, invoiceId: invoice.id, installments, installmentAmount: Math.round((invoice.amount / installments) * 100) / 100, nextDueDate, status: invoice.status };
}

export function legalReviewLabel(attorneyReviewRequired: boolean): string {
  return attorneyReviewRequired ? "Attorney review required before production use" : "Internal workflow status only";
}
