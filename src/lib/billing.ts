import type { FeeTerms, Invoice, PaymentPlan, Placement } from "@/types/domain";
import { assertValidDate, assertValidDateTime } from "@/lib/validation";

export function calculatePlacementFee(salary: number, terms: FeeTerms): number {
  if (!Number.isFinite(salary) || salary < 0) throw new Error("Salary must be a non-negative number");
  if (terms.basis === "flat-fee") {
    if (terms.flatAmount === undefined || terms.flatAmount < 0) throw new Error("Flat fee terms require a non-negative amount");
    assertCurrencyAmount(terms.flatAmount, "Flat fee amount");
    return Math.round(terms.flatAmount * 100) / 100;
  }
  if (terms.percent === undefined || terms.percent < 0 || terms.percent > 100) throw new Error("Salary percentage must be between 0 and 100");
  return Math.round(salary * (terms.percent / 100) * 100) / 100;
}

function assertCurrencyAmount(amount: number, label: string): void {
  const rounded = Math.round(amount * 100);
  if (!Number.isFinite(amount) || Math.abs(amount * 100 - rounded) > Number.EPSILON * Math.max(1, Math.abs(amount * 100))) throw new Error(`${label} must use at most two decimal places`);
}

export function createPlacementInvoice(placement: Placement, terms: FeeTerms, dueDate: string, issuedAt: string): Invoice {
  assertValidDate(dueDate, "Invoice due date");
  assertValidDateTime(issuedAt, "Invoice issuedAt");
  return { id: `invoice-${placement.id}`, placementId: placement.id, amount: calculatePlacementFee(placement.salary, terms), currency: terms.currency, issuedAt, dueDate, status: "pending", feeTermsId: terms.id };
}

export function createPaymentPlan(invoice: Invoice, installments: number, nextDueDate: string): PaymentPlan {
  if (!Number.isInteger(installments) || installments < 2) throw new Error("Payment plans require at least two installments");
  if (!Number.isFinite(invoice.amount) || invoice.amount < 0) throw new Error("Invoice amount must be a non-negative number");
  assertValidDate(nextDueDate, "Payment plan due date");
  const roundedAmount = Math.round(invoice.amount * 100) / 100;
  if (Math.abs(invoice.amount - roundedAmount) > Number.EPSILON * Math.max(1, Math.abs(invoice.amount))) throw new Error("Invoice amount must use at most two decimal places");
  const totalCents = Math.round(invoice.amount * 100);
  const baseCents = Math.floor(totalCents / installments);
  const remainderCents = totalCents % installments;
  const installmentAmounts = Array.from({ length: installments }, (_, index) => (baseCents + (index === installments - 1 ? remainderCents : 0)) / 100);
  const id = `plan-${invoice.id}`;
  const installmentSchedule = installmentAmounts.map((amount, index) => ({
    id: `${id}-${index + 1}`,
    paymentPlanId: id,
    installmentNumber: index + 1,
    amount,
    dueDate: addMonths(nextDueDate, index),
    status: invoice.status,
  }));
  return { id, invoiceId: invoice.id, installments, installmentAmount: installmentAmounts[0], installmentAmounts, installmentSchedule, nextDueDate, status: invoice.status };
}

function addMonths(date: string, months: number): string {
  const [year, month, day] = date.split("-").map(Number);
  const targetMonth = month - 1 + months;
  const targetYear = year + Math.floor(targetMonth / 12);
  const targetMonthIndex = targetMonth % 12;
  const lastDay = new Date(Date.UTC(targetYear, targetMonthIndex + 1, 0)).getUTCDate();
  return `${targetYear}-${String(targetMonthIndex + 1).padStart(2, "0")}-${String(Math.min(day, lastDay)).padStart(2, "0")}`;
}

export function legalReviewLabel(attorneyReviewRequired: boolean): string {
  return attorneyReviewRequired ? "Attorney review required before production use" : "Internal workflow status only";
}
