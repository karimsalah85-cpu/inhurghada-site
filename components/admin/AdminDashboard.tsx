"use client";

import { type FormEvent, type ReactNode, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Archive,
  ArchiveRestore,
  Ban,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  ClipboardList,
  Download,
  ExternalLink,
  FileText,
  ListChecks,
  LogOut,
  Mail,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Send,
  Trash2,
  UsersRound,
  WalletCards,
} from "lucide-react";
import ReadOnlyBookings from "@/components/admin/ReadOnlyBookings";
import { bookingSearchHref } from "@/lib/admin-search";
import AdminOverview from "@/components/admin/AdminOverview";
import type { OverviewSetup } from "@/lib/admin-overview";
import type { AdminAttention } from "@/lib/admin-attention";
import SituationReports from "@/components/admin/SituationReports";
import AdminControlCenter from "@/components/admin/AdminControlCenter";
import AdminOperationsCenter from "@/components/admin/AdminOperationsCenter";
import { notifyAdminBookingsChanged, subscribeToAdminBookingChanges } from "@/lib/admin-booking-events";
import GoogleAdsPanel from "@/components/admin/GoogleAdsPanel";
import GoogleAnalyticsPanel from "@/components/admin/GoogleAnalyticsPanel";
import ServerHitsPanel from "@/components/admin/ServerHitsPanel";
import TopServicesPanel from "@/components/admin/TopServicesPanel";
import { countDistinctCustomers } from "@/lib/customer-count";
import {
  adminRoles,
  permissionsForAdminRole,
  type AdminPermission,
  type AdminRole,
} from "@/lib/admin-auth";
import BookingDetailPanel from "@/components/admin/BookingDetailPanel";
import ExpenseInvoiceInbox from "@/components/admin/ExpenseInvoiceInbox";
import { money, sumByCurrency, moneyBreakdown } from "@/lib/admin-money";
import TaxRateSelect, { ratesFor, useTaxRates } from "@/components/admin/finance/TaxRateSelect";
import { PARTNER_PAYMENT_METHODS, PARTNER_TYPES, partnerTypeLabels, paymentMethodLabels, type PartnerKind, type PartnerPaymentMethod } from "@/lib/partner-record";

type Status = "new" | "confirmed" | "completed" | "cancelled";
type PaymentStatus = "unpaid" | "paid" | "refunded";
type Booking = {
  id: string;
  reference: string;
  customer_name: string;
  customer_email: string | null;
  phone: string;
  tour_name: string | null;
  date: string | null;
  guests: number | null;
  hotel: string | null;
  notes: string | null;
  amount: number | string;
  currency: string;
  status: Status;
  payment_status: PaymentStatus;
  created_at: string;
  type: "tour" | "transfer";
  booking_source?: "website" | "manual";
  locale?: "en" | "ar" | "de" | "ru" | "pl" | "zh" | "it";
  sales_person_id?: string | null;
  sales_commission_percent?: number | string | null;
  expense_total?: number;
  expense_by_currency?: Record<string, number>;
  supplier_name?: string | null;
  archived_at?: string | null;
};
type BookingView = {
  month: string;
  status: string;
  payment: string;
  type: string;
  service: string;
  search: string;
  supplier: string;
  expense_sort: string;
  archive: string;
};
type Expense = {
  id: string;
  description: string;
  amount: number | string;
  currency: string;
  expense_date: string;
  category: string | null;
  expense_type?: string;
  supplier_id?: string | null;
  sales_person_id?: string | null;
  booking_id?: string | null;
  tour_slug?: string | null;
  voided_at?: string | null;
  void_reason?: string | null;
  tax_rate_id?: string | null;
  tax_amount?: number | string | null;
  bookings?: { status?: string | null; reference?: string | null } | null;
};
type Supplier = {
  id: string;
  name: string;
  type?: string | null;
  contact_name: string | null;
  phone: string | null;
  email: string | null;
  notes: string | null;
  whatsapp?: string | null;
  payment_method?: string | null;
  payment_details?: string | null;
  active?: boolean | null;
};
type SalesPerson = {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  commission_percent: number | string | null;
  notes: string | null;
  active?: boolean | null;
};
type PartnerType = "supplier" | "sales_person";

const ADD_EXPENSE_TYPE = "__add_expense_type__";

type ExpenseType = { key: string; label: string; is_system?: boolean };

const today = () =>
  new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" });
const statusColors: Record<Status | PaymentStatus, string> = {
  new: "bg-blue-50 text-blue-700",
  confirmed: "bg-violet-50 text-violet-700",
  completed: "bg-emerald-50 text-emerald-700",
  cancelled: "bg-rose-50 text-rose-700",
  unpaid: "bg-amber-50 text-amber-700",
  paid: "bg-emerald-50 text-emerald-700",
  refunded: "bg-slate-100 text-slate-600",
};

async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...options,
    headers: { "Content-Type": "application/json", ...options?.headers },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "The admin request failed.");
  return data as T;
}

export default function AdminDashboard({
  mode = "overview",
  initialTripStatusChanges = [],
  attention = null,
  overviewSetup = null,
  initialBookings,
  initialVisibleBookings,
  bookingView,
  initialExpenses,
  initialExpenseTypes = [],
  initialSuppliers,
  initialSalesPeople,
  migrationPending = false,
  rowsMayBeTruncated = false,
  permissions,
  currentRole,
  isOwner,
  analyticsRange,
  initialControlPanel,
  renderedAt,
  tourOptions = [],
}: {
  mode?:
    | "overview"
    | "bookings"
    | "analytics"
    | "finance"
    | "trips"
    | "content"
    | "policies"
    | "currency"
    | "customers"
    | "suppliers"
    | "operations"
    | "reports";
  initialTripStatusChanges?: {
    id: string;
    title: string;
    slug: string;
    listing_status: string;
    updated_at: string;
  }[];
  /** Overview "needs attention" items; null when not loaded for this user or workspace. */
  attention?: AdminAttention | null;
  overviewSetup?: OverviewSetup | null;
  initialBookings: Booking[];
  initialVisibleBookings: Booking[];
  bookingView: BookingView;
  initialExpenses: Expense[];
  /** Catalog tours an expense can be linked to. */
  tourOptions?: { slug: string; title: string }[];
  initialExpenseTypes?: ExpenseType[];
  initialSuppliers: Supplier[];
  initialSalesPeople: SalesPerson[];
  migrationPending?: boolean;
  rowsMayBeTruncated?: boolean;
  permissions: AdminPermission[];
  currentRole: AdminRole;
  isOwner: boolean;
  analyticsRange: 7 | 30 | 90;
  initialControlPanel:
    | "content"
    | "media"
    | "availability"
    | "staff"
    | "assignments"
    | "notes"
    | "templates"
    | "queue"
    | "settings"
    | "redirects";
  renderedAt?: number;
}) {
  const router = useRouter();
  const [bookings, setBookings] = useState(initialBookings);
  const [previousServerBookings, setPreviousServerBookings] = useState(initialBookings);
  const [visibleBookings, setVisibleBookings] = useState(
    initialVisibleBookings,
  );
  if (previousServerBookings !== initialBookings) {
    setPreviousServerBookings(initialBookings);
    setBookings(initialBookings);
    setVisibleBookings(initialVisibleBookings);
  }
  const [expenses, setExpenses] = useState(initialExpenses);
  const [expenseTypes, setExpenseTypes] = useState<ExpenseType[]>(
    initialExpenseTypes.length
      ? initialExpenseTypes
      : [
          { key: "google_ads", label: "Google Ads", is_system: true },
          { key: "subscriptions", label: "Subscriptions", is_system: true },
          { key: "supplier_per_trip", label: "Supplier per trip", is_system: true },
          { key: "sales_commission", label: "Sales person commission", is_system: true },
          { key: "fuel", label: "Fuel", is_system: true },
          { key: "guide_fees", label: "Guide fees", is_system: true },
          { key: "boat_costs", label: "Boat costs", is_system: true },
          { key: "other", label: "Other", is_system: true },
        ],
  );
  const [editingType, setEditingType] = useState<{ key: string; label: string } | null>(null);
  const [suppliers, setSuppliers] = useState(initialSuppliers);
  const [salesPeople, setSalesPeople] = useState(initialSalesPeople);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkStatus, setBulkStatus] = useState("");
  const [bulkPayment, setBulkPayment] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [moreFilters, setMoreFilters] = useState(bookingView.service !== "all" || bookingView.archive !== "active" || bookingView.expense_sort !== "none");
  const [showManualBooking, setShowManualBooking] = useState(false);
  const [expense, setExpense] = useState<{
    description: string; amount: string; currency: string; category: string; date: string; expense_type: string;
    supplier_id: string; sales_person_id: string; booking_id: string; tour_slug: string;
    /** undefined = the default purchases VAT rate; null = no VAT. */
    tax_rate_id?: string | null;
  }>({
    description: "",
    amount: "",
    currency: "USD",
    category: "",
    date: today(),
    expense_type: "other",
    supplier_id: "",
    sales_person_id: "",
    booking_id: "",
    tour_slug: "",
  });
  const taxRates = useTaxRates();
  const [editingExpenseId, setEditingExpenseId] = useState<string | null>(null);
  const [partnerType, setPartnerType] = useState<PartnerType>("supplier");
  const [editingPartnerId, setEditingPartnerId] = useState<string | null>(null);
  const [partner, setPartner] = useState({
    name: "",
    contact_name: "",
    phone: "",
    email: "",
    commission_percent: "",
    notes: "",
    supplier_type: "other",
    whatsapp: "",
    payment_method: "",
    payment_details: "",
  });
  const [previewRole, setPreviewRole] = useState<AdminRole | "">("");
  const effectivePermissions = previewRole
    ? permissionsForAdminRole(previewRole)
    : permissions;
  const can = (permission: AdminPermission) =>
    effectivePermissions.includes(permission);

  const metrics = useMemo(() => {
    const active = bookings.filter(
      (booking) =>
        booking.status !== "cancelled" && booking.payment_status !== "refunded",
    );
    const projectedByCurrency = sumByCurrency(active);
    const collectedByCurrency = sumByCurrency(
      bookings.filter((booking) => booking.payment_status === "paid"),
    );
    const expenseByCurrency = sumByCurrency(initialExpenses);
    const currenciesInPlay = new Set([
      ...Object.keys(projectedByCurrency),
      ...Object.keys(collectedByCurrency),
      ...Object.keys(expenseByCurrency),
    ]);
    const profitByCurrency: Record<string, number> = {};
    for (const currency of currenciesInPlay) {
      profitByCurrency[currency] = (collectedByCurrency[currency] || 0) - (expenseByCurrency[currency] || 0);
    }
    return {
      projectedByCurrency,
      collectedByCurrency,
      expenseByCurrency,
      profitByCurrency,
    };
  }, [bookings, initialExpenses]);

  const financeMetrics = useMemo(() => {
    const monthStart = `${bookingView.month}-01`;
    const nextMonthDate = new Date(`${bookingView.month}-01T00:00:00Z`);
    nextMonthDate.setUTCMonth(nextMonthDate.getUTCMonth() + 1);
    const nextMonthStart = nextMonthDate.toISOString().slice(0, 10);
    const monthBookings = bookings.filter(
      (booking) => booking.date && booking.date >= monthStart && booking.date < nextMonthStart,
    );
    const monthExpenses = expenses.filter(
      (expense) => !expense.voided_at && expense.expense_date && expense.expense_date >= monthStart && expense.expense_date < nextMonthStart,
    );
    const active = monthBookings.filter(
      (booking) => booking.status !== "cancelled" && booking.payment_status !== "refunded",
    );
    const projectedByCurrency = sumByCurrency(active);
    const collectedByCurrency = sumByCurrency(
      monthBookings.filter((booking) => booking.payment_status === "paid"),
    );
    const expenseByCurrency = sumByCurrency(monthExpenses);
    const currenciesInPlay = new Set([
      ...Object.keys(projectedByCurrency),
      ...Object.keys(collectedByCurrency),
      ...Object.keys(expenseByCurrency),
    ]);
    const outstandingByCurrency = sumByCurrency(active.filter((booking) => booking.payment_status === "unpaid"));
    const profitByCurrency: Record<string, number> = {};
    for (const currency of currenciesInPlay) {
      profitByCurrency[currency] = (collectedByCurrency[currency] || 0) - (expenseByCurrency[currency] || 0);
    }
    return {
      projectedByCurrency,
      collectedByCurrency,
      outstandingByCurrency,
      expenseByCurrency,
      profitByCurrency,
      customers: countDistinctCustomers(monthBookings),
    };
  }, [bookings, expenses, bookingView.month]);

  const services = useMemo(
    () =>
      [
        ...new Set(bookings.map((booking) => booking.tour_name || "Transfer")),
      ].sort(),
    [bookings],
  );
  const selectedIds = [...selected];
  const allVisibleSelected =
    Boolean(visibleBookings.length) &&
    visibleBookings.every((booking) => selected.has(booking.id));

  function feedback(message: string) {
    setNotice(message);
    setError("");
    window.setTimeout(() => setNotice(""), 3500);
  }

  useEffect(
    () => subscribeToAdminBookingChanges(() => router.refresh(), renderedAt),
    [router, renderedAt],
  );

  const expenseOptions = expenseTypes.map((type) => [type.key, type.label] as const);
  const typeLabel = (key: string | undefined | null) =>
    expenseTypes.find((type) => type.key === key)?.label || key || "Other";

  /** Prompts for a label, creates the expense type, and returns its new key. */
  async function addExpenseType(): Promise<string | null> {
    const label = window.prompt("Name the new expense type")?.trim();
    if (!label || label.length < 2) return null;
    try {
      const result = await api<{ type: ExpenseType }>("/api/admin/expense-types", {
        method: "POST",
        body: JSON.stringify({ label }),
      });
      setExpenseTypes((items) =>
        items.some((item) => item.key === result.type.key) ? items : [...items, result.type],
      );
      feedback(`Added expense type “${result.type.label}”.`);
      return result.type.key;
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not add the expense type.");
      return null;
    }
  }

  async function renameExpenseType(key: string, label: string) {
    if (label.trim().length < 2) return;
    try {
      const result = await api<{ type: ExpenseType }>(`/api/admin/expense-types/${key}`, {
        method: "PATCH",
        body: JSON.stringify({ label: label.trim() }),
      });
      setExpenseTypes((items) => items.map((item) => (item.key === key ? result.type : item)));
      setEditingType(null);
      feedback("Expense type renamed.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not rename the expense type.");
    }
  }

  async function deleteExpenseType(type: ExpenseType) {
    if (!window.confirm(`Remove expense type “${type.label}”? Past expenses keep their label.`)) return;
    try {
      await api(`/api/admin/expense-types/${type.key}`, { method: "DELETE" });
      setExpenseTypes((items) => items.filter((item) => item.key !== type.key));
      feedback("Expense type removed.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not remove the expense type.");
    }
  }

  function matchesBookingView(booking: Booking) {
    const nextMonthDate = new Date(`${bookingView.month}-01T00:00:00Z`);
    nextMonthDate.setUTCMonth(nextMonthDate.getUTCMonth() + 1);
    const nextMonth = nextMonthDate.toISOString().slice(0, 7);
    const matchesMonth = Boolean(
      booking.date &&
        booking.date >= `${bookingView.month}-01` &&
        booking.date < `${nextMonth}-01`,
    );
    const matchesStatus =
      bookingView.status === "all" || booking.status === bookingView.status;
    const matchesPayment =
      bookingView.payment === "all" ||
      booking.payment_status === bookingView.payment;
    const matchesType =
      bookingView.type === "all" || booking.type === bookingView.type;
    const matchesService =
      bookingView.service === "all" ||
      (booking.tour_name || "Transfer") === bookingView.service;
    const matchesArchive =
      bookingView.archive === "all" ||
      (bookingView.archive === "archived"
        ? Boolean(booking.archived_at)
        : !booking.archived_at);
    const searchable = [
      booking.reference,
      booking.customer_name,
      booking.customer_email,
      booking.phone,
      booking.tour_name,
      booking.hotel,
      booking.date,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return (
      matchesMonth &&
      matchesStatus &&
      matchesPayment &&
      matchesType &&
      matchesService &&
      matchesArchive &&
      (!bookingView.search ||
        searchable.includes(bookingView.search.toLowerCase()))
    );
  }

  async function updateBooking(
    id: string,
    patch: Partial<
      Pick<Booking, "status" | "payment_status" | "sales_person_id">
    >,
  ) {
    setBusyId(id);
    setError("");
    try {
      const result = await api<{
        booking: Booking;
        notification: { attempted: boolean; sent: boolean };
      }>(`/api/admin/bookings/${id}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
      setBookings((items) =>
        items.map((item) => (item.id === id ? result.booking : item)),
      );
      setVisibleBookings((items) =>
        matchesBookingView(result.booking)
          ? items.map((item) => (item.id === id ? result.booking : item))
          : items.filter((item) => item.id !== id),
      );
      notifyAdminBookingsChanged();
      // Open the booking so the cancellation reason (and any refund) is recorded right away.
      const cancelled = patch.status === "cancelled";
      // Marked paid/refunded by hand: open it so the actual payment can be recorded (amount, method, date).
      const moneyMarked = can("finance") && (patch.payment_status === "paid" || patch.payment_status === "refunded");
      if (cancelled || moneyMarked) setExpandedId(id);
      feedback(
        (result.notification.attempted
          ? result.notification.sent
            ? "Booking updated and customer automatically emailed with the PDF."
            : "Booking updated, but the customer email could not be sent."
          : "Booking updated.") + (cancelled ? " Record why it was cancelled below." : moneyMarked ? " Record the payment in the booking details so cash in stays complete." : ""),
      );
      router.refresh();
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Could not update the booking.",
      );
    } finally {
      setBusyId(null);
    }
  }

  // The detail panel moved a booking to another date: keep the list in step.
  function applyRescheduledBooking(changed: { id: string; date: string | null; notes: string | null } & Record<string, unknown>) {
    const merge = (items: Booking[]) =>
      items.map((item) => (item.id === changed.id ? { ...item, ...changed } : item));
    setBookings(merge);
    setVisibleBookings(merge);
    notifyAdminBookingsChanged();
    router.refresh();
  }

  async function sendStatusEmail(booking: Booking) {
    if (!booking.customer_email) return;
    if (
      !window.confirm(
        `Resend ${booking.customer_email} the current booking and payment status email?\n\nBooking: ${booking.status}\nPayment: ${booking.payment_status}`,
      )
    )
      return;
    setBusyId(`email-${booking.id}`);
    setError("");
    try {
      await api<{ sent: true }>(`/api/admin/bookings/${booking.id}/email`, {
        method: "POST",
      });
      feedback(
        `Status email and customer PDF sent to ${booking.customer_email} from info@dailyredsea.com.`,
      );
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Could not send the status email.",
      );
    } finally {
      setBusyId(null);
    }
  }

  async function createManualBooking(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusyId("manual-booking");
    setError("");
    try {
      const form = event.currentTarget;
      const result = await api<{ booking: Booking }>("/api/admin/bookings", {
        method: "POST",
        body: JSON.stringify(Object.fromEntries(new FormData(form))),
      });
      setBookings((items) => [result.booking, ...items]);
      if (matchesBookingView(result.booking)) setVisibleBookings((items) => [result.booking, ...items]);
      notifyAdminBookingsChanged();
      form.reset();
      setShowManualBooking(false);
      feedback(`Manual booking ${result.booking.reference} created.`);
      router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not create the manual booking.");
    } finally {
      setBusyId(null);
    }
  }

  async function sendThankYouEmail(booking: Booking) {
    if (!booking.customer_email || booking.status !== "completed") return;
    if (!window.confirm(`Send a thank-you email to ${booking.customer_email}?`)) return;
    setBusyId(`thank-you-${booking.id}`);
    setError("");
    try {
      await api(`/api/admin/bookings/${booking.id}/thank-you`, { method: "POST" });
      feedback(`Thank-you email sent to ${booking.customer_email}.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not send the thank-you email.");
    } finally {
      setBusyId(null);
    }
  }

  async function setBookingArchived(booking: Booking, archived: boolean) {
    setBusyId(booking.id);
    setError("");
    try {
      const result = await api<{ booking: Booking }>(
        `/api/admin/bookings/${booking.id}`,
        { method: "PATCH", body: JSON.stringify({ archived }) },
      );
      setBookings((items) =>
        items.map((item) =>
          item.id === booking.id ? result.booking : item,
        ),
      );
      setVisibleBookings((items) =>
        matchesBookingView(result.booking)
          ? items.map((item) =>
              item.id === booking.id ? result.booking : item,
            )
          : items.filter((item) => item.id !== booking.id),
      );
      notifyAdminBookingsChanged();
      feedback(`${booking.reference} ${archived ? "archived" : "restored"}.`);
      router.refresh();
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : `Could not ${archived ? "archive" : "restore"} the booking.`,
      );
    } finally {
      setBusyId(null);
    }
  }

  function toggleBooking(id: string) {
    setSelected((items) => {
      const next = new Set(items);
      if (next.has(id)) next.delete(id);
      else if (next.size < 100) next.add(id);
      return next;
    });
  }
  function toggleVisible() {
    setSelected((items) => {
      const next = new Set(items);
      visibleBookings.forEach((booking) => {
        if (allVisibleSelected) next.delete(booking.id);
        else if (next.size < 100) next.add(booking.id);
      });
      return next;
    });
  }
  function bookingUrl(updates: Partial<BookingView>) {
    const next = { ...bookingView, ...updates };
    const params = new URLSearchParams();
    params.set("month", next.month);
    if (next.status !== "all") params.set("status", next.status);
    if (next.payment !== "all") params.set("payment", next.payment);
    if (next.type !== "all") params.set("type", next.type);
    if (next.service !== "all") params.set("service", next.service);
    if (next.search) params.set("search", next.search);
    if (analyticsRange !== 30) params.set("range", String(analyticsRange));
    if (next.supplier !== "all") params.set("supplier", next.supplier);
    if (next.expense_sort !== "none")
      params.set("expense_sort", next.expense_sort);
    if (next.archive !== "active") params.set("archive", next.archive);
    return `/admin/bookings?${params.toString()}`;
  }

  function moveMonth(offset: number) {
    const [year, month] = bookingView.month.split("-").map(Number);
    const target = new Date(Date.UTC(year, month - 1 + offset, 1));
    router.push(
      bookingUrl({
        month: `${target.getUTCFullYear()}-${String(target.getUTCMonth() + 1).padStart(2, "0")}`,
      }),
    );
  }

  async function applyBulkAction() {
    if (!selectedIds.length || (!bulkStatus && !bulkPayment)) return;
    setBusyId("bulk");
    setError("");
    try {
      const patch = {
        ...(bulkStatus ? { status: bulkStatus } : {}),
        ...(bulkPayment ? { payment_status: bulkPayment } : {}),
      };
      const result = await api<{
        bookings: Booking[];
        updated: number;
        notifications: { attempted: number; sent: number };
      }>("/api/admin/bookings/bulk", {
        method: "PATCH",
        body: JSON.stringify({ ids: selectedIds, ...patch }),
      });
      const changed = new Map(
        result.bookings.map((booking) => [booking.id, booking]),
      );
      setBookings((items) =>
        items.map((booking) => changed.get(booking.id) || booking),
      );
      setVisibleBookings((items) =>
        items
          .map((booking) => changed.get(booking.id) || booking)
          .filter(matchesBookingView),
      );
      notifyAdminBookingsChanged();
      const emailNote = result.notifications.attempted
        ? ` ${result.notifications.sent} of ${result.notifications.attempted} customer emails sent automatically.`
        : " No customer status changed.";
      setSelected(new Set());
      setBulkStatus("");
      setBulkPayment("");
      feedback(
        `${result.updated} booking${result.updated === 1 ? "" : "s"} updated.${emailNote}`,
      );
      router.refresh();
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Could not update the selected bookings.",
      );
    } finally {
      setBusyId(null);
    }
  }

  function selectedReport(format: "pdf" | "xlsx") {
    return `/api/admin/reports?format=${format}&from=1900-01-01&to=2999-12-31&trip=all&status=all&payment=all&ids=${encodeURIComponent(selectedIds.join(","))}`;
  }
  function singleReport(id: string, format: "pdf" | "xlsx") {
    return `/api/admin/reports?format=${format}&from=1900-01-01&to=2999-12-31&trip=all&status=all&payment=all&ids=${id}`;
  }

  function resetExpenseForm() {
    setExpense({
      description: "",
      amount: "",
      currency: "USD",
      category: "",
      date: today(),
      expense_type: "other",
      supplier_id: "",
      sales_person_id: "",
      booking_id: "",
      tour_slug: "",
      tax_rate_id: undefined,
    });
    setEditingExpenseId(null);
  }

  function startEditExpense(item: Expense) {
    setEditingExpenseId(item.id);
    setExpense({
      description: item.description,
      amount: String(item.amount),
      currency: item.currency || "USD",
      category: item.category || "",
      date: item.expense_date,
      expense_type: item.expense_type || "other",
      supplier_id: item.supplier_id || "",
      sales_person_id: item.sales_person_id || "",
      booking_id: item.booking_id || "",
      tour_slug: item.tour_slug || "",
      tax_rate_id: item.tax_rate_id ?? null,
    });
    document.getElementById("expenses")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function addExpense(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusyId("expense");
    setError("");
    try {
      if (editingExpenseId) {
        const result = await api<{ expense: Expense }>(
          `/api/admin/expenses/${editingExpenseId}`,
          { method: "PATCH", body: JSON.stringify(expense) },
        );
        setExpenses((items) =>
          items.map((item) => (item.id === editingExpenseId ? result.expense : item)),
        );
        feedback("Expense updated.");
      } else {
        const result = await api<{ expense: Expense; warning?: string }>(
          "/api/admin/expenses",
          { method: "POST", body: JSON.stringify(expense) },
        );
        setExpenses((items) => [result.expense, ...items]);
        feedback(result.warning || "Expense saved.");
      }
      resetExpenseForm();
      router.refresh();
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Could not save the expense.",
      );
    } finally {
      setBusyId(null);
    }
  }

  async function voidExpense(item: Expense) {
    const reason = window.prompt(
      `Void expense “${item.description}”? It stays on record but no longer counts in any total. Reason:`,
    );
    if (reason === null) return;
    if (reason.trim().length < 3) {
      setError("Enter a reason (at least 3 characters) to void an expense.");
      return;
    }
    setBusyId(`expense-${item.id}`);
    setError("");
    try {
      const result = await api<{ expense: Expense }>(`/api/admin/expenses/${item.id}/void`, {
        method: "POST",
        body: JSON.stringify({ reason: reason.trim() }),
      });
      setExpenses((items) =>
        items.map((expenseItem) => (expenseItem.id === item.id ? { ...expenseItem, ...result.expense } : expenseItem)),
      );
      if (editingExpenseId === item.id) resetExpenseForm();
      feedback("Expense voided.");
      router.refresh();
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Could not void the expense.",
      );
    } finally {
      setBusyId(null);
    }
  }

  function resetPartnerForm() {
    setPartner({
      name: "",
      contact_name: "",
      phone: "",
      email: "",
      commission_percent: "",
      notes: "",
      supplier_type: "other",
      whatsapp: "",
      payment_method: "",
      payment_details: "",
    });
    setEditingPartnerId(null);
  }

  function startEditPartner(type: PartnerType, item: Supplier | SalesPerson) {
    setPartnerType(type);
    setEditingPartnerId(item.id);
    setPartner({
      name: item.name,
      contact_name: (item as Supplier).contact_name || "",
      phone: item.phone || "",
      email: item.email || "",
      commission_percent:
        (item as SalesPerson).commission_percent != null
          ? String((item as SalesPerson).commission_percent)
          : "",
      notes: item.notes || "",
      supplier_type: (item as Supplier).type || "other",
      whatsapp: (item as Supplier).whatsapp || "",
      payment_method: (item as Supplier).payment_method || "",
      payment_details: (item as Supplier).payment_details || "",
    });
  }

  async function addPartner(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusyId("partner");
    setError("");
    try {
      const result = editingPartnerId
        ? await api<{ partner: Supplier | SalesPerson; type: PartnerType }>(
            `/api/admin/partners/${partnerType}/${editingPartnerId}`,
            { method: "PATCH", body: JSON.stringify(partner) },
          )
        : await api<{ partner: Supplier | SalesPerson; type: PartnerType }>(
            "/api/admin/partners",
            {
              method: "POST",
              body: JSON.stringify({ ...partner, type: partnerType }),
            },
          );
      if (result.type === "supplier")
        setSuppliers((items) =>
          [
            ...items.filter((item) => item.id !== result.partner.id),
            result.partner as Supplier,
          ].sort((a, b) => a.name.localeCompare(b.name)),
        );
      else
        setSalesPeople((items) =>
          [
            ...items.filter((item) => item.id !== result.partner.id),
            result.partner as SalesPerson,
          ].sort((a, b) => a.name.localeCompare(b.name)),
        );
      const wasEditing = Boolean(editingPartnerId);
      resetPartnerForm();
      feedback(
        `${partnerType === "supplier" ? "Partner" : "Sales person"} ${wasEditing ? "updated" : "created"}.`,
      );
      router.refresh();
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Could not save this record.",
      );
    } finally {
      setBusyId(null);
    }
  }

  async function setPartnerActive(type: PartnerType, id: string, name: string, active: boolean) {
    if (
      !active &&
      !window.confirm(`Deactivate ${name}? Their history and balances are kept; you can reactivate them later.`)
    )
      return;
    setBusyId(`partner-${id}`);
    setError("");
    try {
      const result = await api<{ partner: Supplier | SalesPerson }>(`/api/admin/partners/${type}/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ active }),
      });
      if (type === "supplier")
        setSuppliers((items) => items.map((item) => (item.id === id ? (result.partner as Supplier) : item)));
      else
        setSalesPeople((items) => items.map((item) => (item.id === id ? (result.partner as SalesPerson) : item)));
      feedback(`${name} ${active ? "reactivated" : "deactivated"}.`);
      router.refresh();
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Could not update this record.",
      );
    } finally {
      setBusyId(null);
    }
  }

  async function signOut() {
    setBusyId("logout");
    try {
      await api("/api/admin/logout", { method: "POST" });
    } catch {
      /* A local redirect still clears access to the dashboard UI. */
    } finally {
      window.location.assign("/admin/login");
    }
  }

  if (mode === "overview") {
    return <>
      <AdminOverview
        bookings={bookings}
        permissions={permissions}
        role={currentRole}
        day={today()}
        metrics={metrics}
        rowsMayBeTruncated={rowsMayBeTruncated}
        tripChanges={initialTripStatusChanges}
        attention={attention}
        setup={overviewSetup}
        onOpenBooking={(id) => {
          if (can("bookings")) setExpandedId(id);
          else {
            const booking = bookings.find((item) => item.id === id);
            if (booking) router.push(bookingSearchHref(booking.reference, booking.date, Boolean(booking.archived_at)));
          }
        }}
      />
      {expandedId && bookings.find((item) => item.id === expandedId) ? (
        <BookingDetailPanel
          key={expandedId}
          booking={bookings.find((item) => item.id === expandedId)!}
          onClose={() => setExpandedId(null)}
          onBookingChanged={applyRescheduledBooking}
        />
      ) : null}
    </>;
  }

  return (
    <>
      <div className={mode === "bookings" ? "mt-2 flex flex-wrap items-center justify-end gap-3 border-b border-slate-200 pb-3" : "mt-7 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm"}>
        {mode !== "bookings" ? <span className="text-sm font-bold capitalize text-slate-600">{mode}</span> : null}
        <div className="flex flex-wrap items-center gap-2">
          {isOwner ? (
            <label className="text-xs font-bold text-slate-600">
              Preview staff access
              <select
                aria-label="Preview staff role access"
                value={previewRole}
                onChange={(event) =>
                  setPreviewRole(event.target.value as AdminRole | "")
                }
                className="ml-2 rounded-lg border border-slate-300 bg-white px-2 py-2 text-sm"
              >
                <option value="">Owner (live)</option>
                {adminRoles
                  .filter((role) => role !== "owner")
                  .map((role) => (
                    <option key={role} value={role}>
                      {role.replace("_", " ")}
                    </option>
                  ))}
              </select>
            </label>
          ) : (
            <span className="rounded-full bg-slate-100 px-3 py-2 text-xs font-bold capitalize">
              {currentRole.replace("_", " ")}
            </span>
          )}
          <button
            type="button"
            onClick={signOut}
            disabled={busyId === "logout"}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-300 px-4 py-2 text-sm font-bold text-slate-700 hover:border-slate-500 disabled:opacity-50"
          >
            <LogOut size={16} />
            {busyId === "logout" ? "Signing out…" : "Sign out"}
          </button>
        </div>
      </div>

      {previewRole ? (
        <div className="mt-4 rounded-2xl border border-cyan-200 bg-cyan-50 p-4 text-sm text-cyan-950">
          <strong>Preview only:</strong> this is what a{" "}
          {previewRole.replace("_", " ")} can see. Your owner session and data
          are unchanged.
        </div>
      ) : null}

      {mode === "analytics" && can("finance") ? (
        <section id="analytics" className="mt-8 scroll-mt-6">
          <div className="rounded-3xl bg-slate-950 p-6 text-white shadow-sm sm:p-8">
            <p className="text-sm font-bold uppercase tracking-[0.22em] text-cyan-300">
              Marketing intelligence
            </p>
            <h2 className="mt-2 text-3xl font-black sm:text-4xl">
              Analytics & advertising
            </h2>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-300">
              Website audiences, booking demand, and Google Ads performance in
              the same admin workspace.
            </p>
          </div>
          <TopServicesPanel range={analyticsRange} />
          <GoogleAnalyticsPanel />
          <ServerHitsPanel />
          <GoogleAdsPanel range={analyticsRange} />
        </section>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="mt-6 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm font-medium text-rose-800"
        >
          {error}
        </div>
      ) : null}
      {notice ? (
        <div
          role="status"
          className="mt-6 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-medium text-emerald-800"
        >
          {notice}
        </div>
      ) : null}
      {migrationPending ? (
        <div
          role="alert"
          className="mt-6 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950"
        >
          <p className="font-black">Admin database upgrade pending</p>
          <p className="mt-1 leading-6">
            Basic expenses can still be saved. Supplier expenses, sales
            commissions, supplier records, and sales people will work after
            migration{" "}
            <code className="font-mono">
              202607260001_admin_partners_and_expenses.sql
            </code>{" "}
            is applied in Supabase.
          </p>
        </div>
      ) : null}
      {rowsMayBeTruncated ? (
        <div
          role="alert"
          className="mt-6 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950"
        >
          <p className="font-black">Some records may be missing from this view</p>
          <p className="mt-1 leading-6">
            One or more record lists hit their safety row limit. Totals,
            counts, and exports on this page may be incomplete. Narrow your
            filters (a smaller date range or month) to see all matching
            records, or ask for pagination to be added.
          </p>
        </div>
      ) : null}

      {mode === "finance" && can("finance") ? (
        <div className="mt-8">
          <Link href="/admin/finance/cash-flow" className="mb-5 flex min-h-11 flex-wrap items-center justify-between gap-2 rounded-2xl border border-cyan-200 bg-cyan-50 p-4 font-bold text-cyan-950"><span>Cash flow · received, paid out & net movement</span><span className="text-sm text-cyan-800">Open graph & report →</span></Link>
          <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
            {new Intl.DateTimeFormat("en", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${bookingView.month}-01T00:00:00Z`))} · scoped to the month selected below
          </p>
          <div className="mt-3 grid gap-5 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
            <Metric
              icon={<UsersRound size={18} />}
              label="Customers"
              value={String(financeMetrics.customers)}
              note="Distinct booking contacts"
              tone="blue"
            />
            <Metric
              icon={<CircleDollarSign size={18} />}
              label="Booked revenue"
              value={moneyBreakdown(financeMetrics.projectedByCurrency)}
              note="Active bookings"
              tone="emerald"
            />
            <Metric
              icon={<WalletCards size={18} />}
              label="Cash collected"
              value={moneyBreakdown(financeMetrics.collectedByCurrency)}
              note="Marked paid"
              tone="emerald"
            />
            <Metric
              icon={<CalendarDays size={18} />}
              label="Outstanding"
              value={moneyBreakdown(financeMetrics.outstandingByCurrency)}
              note="Expected cash"
              tone="amber"
            />
            <Metric
              icon={<ClipboardList size={18} />}
              label="Expenses"
              value={moneyBreakdown(financeMetrics.expenseByCurrency)}
              note="Recorded costs"
              tone="rose"
            />
            <Metric
              icon={<CheckCircle2 size={18} />}
              label="Cash profit"
              value={moneyBreakdown(financeMetrics.profitByCurrency)}
              note="Collected minus expenses"
              tone="slate"
            />
          </div>
        </div>
      ) : null}

      <div
        className={
          mode === "bookings" ? "mt-4 min-w-0" : mode === "finance"
            ? "mt-10 space-y-8"
            : "mt-10 grid gap-8 xl:grid-cols-[1.7fr_0.8fr]"
        }
      >
        {mode === "finance" && can("finance") ? (
          <ExpenseInvoiceInbox
            suppliers={suppliers}
            salesPeople={salesPeople}
            bookings={bookings}
            expenseTypes={expenseTypes}
            onAddType={addExpenseType}
            onPosted={(expense) =>
              setExpenses((items) => [expense as unknown as Expense, ...items])
            }
            onFeedback={feedback}
          />
        ) : null}
        {mode === "bookings" && !can("bookings") && can("reports") ? <ReadOnlyBookings bookings={visibleBookings} month={bookingView.month} search={bookingView.search} /> : null}
        {mode === "bookings" && can("bookings") ? (
          <section
            id="bookings"
            className="min-w-0 scroll-mt-6 rounded-xl bg-white p-3 sm:p-4"
          >
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h2 className="text-base font-bold">Scheduled bookings</h2>
                <p className="text-xs text-slate-600">Open a reference for booking details.</p>
              </div>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => setShowManualBooking((value) => !value)} className="inline-flex items-center gap-2 rounded-xl bg-cyan-700 px-4 py-2 text-sm font-bold text-white hover:bg-cyan-800">
                  <Plus size={17} /> Manual booking
                </button>
                <p className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-600">{visibleBookings.length} shown</p>
              </div>
            </div>
            {showManualBooking ? (
              <form onSubmit={createManualBooking} className="mt-5 grid gap-3 rounded-2xl border border-cyan-200 bg-cyan-50 p-4 md:grid-cols-2 xl:grid-cols-4">
                <h3 className="text-lg font-black text-slate-900 md:col-span-2 xl:col-span-4">Add a booking received outside the website</h3>
                <input name="customer_name" required maxLength={120} placeholder="Customer name" className="rounded-xl border border-slate-200 px-3 py-2.5" />
                <input name="phone" required maxLength={40} placeholder="Phone / WhatsApp" className="rounded-xl border border-slate-200 px-3 py-2.5" />
                <input name="customer_email" type="email" maxLength={180} placeholder="Email (optional)" className="rounded-xl border border-slate-200 px-3 py-2.5" />
                <select name="locale" aria-label="Booking language" defaultValue="en" className="rounded-xl border border-slate-200 bg-white px-3 py-2.5"><option value="en">English</option><option value="ar">Arabic</option><option value="de">German</option><option value="ru">Russian</option><option value="pl">Polish</option><option value="zh">Chinese</option></select>
                <select name="type" aria-label="Booking type" defaultValue="tour" className="rounded-xl border border-slate-200 bg-white px-3 py-2.5"><option value="tour">Tour</option><option value="transfer">Transfer</option></select>
                <select name="tour_slug" aria-label="Trip for capacity checks" defaultValue="" className="min-h-11 rounded-xl border border-slate-200 bg-white px-3 py-2.5"><option value="">Select trip (required for marketplace tours)</option>{tourOptions.map(t=><option key={t.slug} value={t.slug}>{t.title}</option>)}</select>
                <input name="tour_name" required maxLength={180} placeholder="Trip or transfer name" className="rounded-xl border border-slate-200 px-3 py-2.5" />
                <input name="date" required type="date" defaultValue={today()} className="rounded-xl border border-slate-200 px-3 py-2.5" />
                <input name="guests" required type="number" min="1" max="99" defaultValue="1" placeholder="Guests" className="rounded-xl border border-slate-200 px-3 py-2.5" />
                <input name="hotel" maxLength={180} placeholder="Hotel / pickup" className="rounded-xl border border-slate-200 px-3 py-2.5" />
                <input name="amount" required type="number" min="0" step="0.01" placeholder="Total amount" className="rounded-xl border border-slate-200 px-3 py-2.5" />
                <select name="currency" aria-label="Currency" defaultValue="USD" className="rounded-xl border border-slate-200 bg-white px-3 py-2.5"><option>USD</option><option>EUR</option><option>GBP</option><option>EGP</option><option>SAR</option></select>
                <select name="payment_status" aria-label="Payment status" defaultValue="unpaid" className="rounded-xl border border-slate-200 bg-white px-3 py-2.5"><option value="unpaid">Unpaid</option><option value="paid">Paid</option><option value="refunded">Refunded</option></select>
                <textarea name="notes" maxLength={2000} placeholder="Internal booking notes" className="min-h-24 rounded-xl border border-slate-200 px-3 py-2.5 md:col-span-2 xl:col-span-4" />
                <div className="flex gap-2 md:col-span-2 xl:col-span-4"><button disabled={busyId === "manual-booking"} className="rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50">{busyId === "manual-booking" ? "Saving…" : "Save manual booking"}</button><button type="button" onClick={() => setShowManualBooking(false)} className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-bold">Cancel</button></div>
              </form>
            ) : null}
            <div className="mt-3 flex flex-wrap items-center gap-2 border-y border-slate-200 py-2">
              <button
                type="button"
                onClick={() => moveMonth(-1)}
                aria-label="View previous month"
                className="grid h-10 w-10 place-items-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:border-slate-400"
              >
                <ChevronLeft size={19} />
              </button>
              <div className="min-w-44 text-center">
                <p className="inline-flex items-center gap-2 text-lg font-black text-slate-900">
                  <CalendarDays size={19} className="text-cyan-700" />
                  {new Intl.DateTimeFormat("en", {
                    month: "long",
                    year: "numeric",
                    timeZone: "UTC",
                  }).format(new Date(`${bookingView.month}-01T00:00:00Z`))}
                </p>

              </div>
              <button
                type="button"
                onClick={() => moveMonth(1)}
                aria-label="View next month"
                className="grid h-10 w-10 place-items-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:border-slate-400"
              >
                <ChevronRight size={19} />
              </button>
              <button type="button" onClick={() => router.push(bookingUrl({ month: today().slice(0, 7) }))} className="rounded-lg px-3 py-2 text-sm font-semibold text-cyan-800 hover:bg-cyan-50">Current month</button>
              <label className="ml-auto text-xs font-bold text-slate-600">
                Jump to month
                <input
                  type="month"
                  value={bookingView.month}
                  onChange={(event) =>
                    event.target.value &&
                    router.push(bookingUrl({ month: event.target.value }))
                  }
                  className="ml-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-900"
                />
              </label>
            </div>
            <form
              action="/admin/bookings"
              className="mt-3 flex flex-wrap items-center gap-2 [&_select]:min-w-0 [&_select]:max-w-full"
            >
              <input type="hidden" name="month" value={bookingView.month} />
              <label className="relative min-w-60 flex-[2_1_240px]">
                <span className="sr-only">Search bookings</span>
                <Search aria-hidden="true"
                  className="absolute left-3 top-3 text-slate-400"
                  size={18}
                />
                <input
                  type="search"
                  enterKeyHint="search"
                  name="search"
                  defaultValue={bookingView.search}
                  placeholder="Search reference, guest, phone, trip, hotel…"
                  className="w-full rounded-xl border border-slate-200 py-2.5 pl-10 pr-3 outline-none focus:border-cyan-500"
                />
              </label>
              <select
                aria-label="Booking status filter"
                name="status"
                defaultValue={bookingView.status}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-medium"
              >
                <option value="all">All statuses</option>
                <option value="new">Pending</option>
                <option value="confirmed">Confirmed</option>
                <option value="completed">Completed</option>
                <option value="cancelled">Cancelled</option>
              </select>
              <select
                aria-label="Payment status filter"
                name="payment"
                defaultValue={bookingView.payment}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-medium"
              >
                <option value="all">All payments</option>
                <option value="unpaid">Unpaid</option>
                <option value="paid">Paid</option>
                <option value="refunded">Refunded</option>
              </select>
              <select
                aria-label="Booking type filter"
                name="type"
                defaultValue={bookingView.type}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-medium"
              >
                <option value="all">Tours & transfers</option>
                <option value="tour">Tours</option>
                <option value="transfer">Transfers</option>
              </select>
              {can("finance") ? (
                <>
                  <select
                    aria-label="Supplier filter"
                    name="supplier"
                    defaultValue={bookingView.supplier}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-medium"
                  >
                    <option value="all">All suppliers</option>
                    {suppliers.map((item) => (
                      <option key={item.id}>{item.name}</option>
                    ))}
                  </select>

                </>
              ) : null}
              <button type="button" aria-expanded={moreFilters} aria-controls="booking-more-filters" onClick={() => setMoreFilters((value) => !value)} className="rounded-lg border border-slate-300 px-3 py-2.5 text-sm font-semibold">More filters</button>
              <button type="submit" className="rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-bold text-white">Apply filters</button>
              <div id="booking-more-filters" hidden={!moreFilters} className="w-full">
                <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-2">
              <select
                aria-label="Service filter"
                name="service"
                defaultValue={bookingView.service}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-medium"
              >
                <option value="all">All services</option>
                {services.map((service) => (
                  <option key={service}>{service}</option>
                ))}
              </select>
              <select
                aria-label="Booking archive filter"
                name="archive"
                defaultValue={bookingView.archive}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-medium"
              >
                <option value="active">Active bookings</option>
                <option value="archived">Archived bookings</option>
                <option value="all">Active and archived</option>
              </select>
{can("finance") ? (                  <select
                    aria-label="Expense sorting"
                    name="expense_sort"
                    defaultValue={bookingView.expense_sort}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-medium"
                  >
                    <option value="none">Default order</option>
                    <option value="highest">Highest cost first</option>
                    <option value="lowest">Lowest cost first</option>
                  </select>) : null}
                </div>
              </div>
            </form>

            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs" role="group" aria-label="Active booking filters">
              {([
                ["search", "Search", ""], ["status", "Booking", "all"], ["payment", "Payment", "all"],
                ["type", "Type", "all"], ["service", "Service", "all"], ["supplier", "Supplier", "all"],
                ["archive", "Archive", "active"], ["expense_sort", "Cost order", "none"],
              ] as const).filter(([key, , fallback]) => bookingView[key] !== fallback).map(([key, label, fallback]) => (
                <Link key={key} href={bookingUrl({ [key]: fallback })} aria-label={`Remove ${label.toLowerCase()} filter`} className="inline-flex max-w-full items-center gap-2 break-words rounded-lg bg-cyan-50 px-2.5 py-1.5 font-semibold text-cyan-900">
                  {label}: {bookingView[key] === "new" ? "Pending" : bookingView[key]} <span aria-hidden="true">×</span>
                </Link>
              ))}
              <Link href={bookingUrl({status:"all", payment:"all", type:"all", service:"all", search:"", supplier:"all", expense_sort:"none", archive:"active"})} className="rounded px-2 py-1.5 font-semibold text-slate-600 underline">Clear all filters</Link>
              <span role="status" className="ml-auto text-slate-600">{visibleBookings.length} results in this month</span>
            </div>

            {selectedIds.length ? <div
              className="sticky top-0 z-20 mt-3 rounded-xl border border-cyan-200 bg-cyan-50 p-3 shadow-sm"
            >
              <div className="flex flex-wrap items-center gap-3">
                <span role="status" className="inline-flex items-center gap-2 text-sm font-black">
                  <ListChecks size={17} />
                  {selectedIds.length} selected
                </span>
                <select
                  aria-label="Group booking status"
                  value={bulkStatus}
                  onChange={(event) => setBulkStatus(event.target.value)}
                  disabled={!selectedIds.length}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm capitalize disabled:opacity-50"
                >
                  <option value="">Keep booking status</option>
                  {["new", "confirmed", "completed", "cancelled"].map(
                    (item) => (
                      <option key={item}>{item}</option>
                    ),
                  )}
                </select>
                <select
                  aria-label="Group payment status"
                  value={bulkPayment}
                  onChange={(event) => setBulkPayment(event.target.value)}
                  disabled={!selectedIds.length}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm capitalize disabled:opacity-50"
                >
                  <option value="">Keep payment status</option>
                  {["unpaid", "paid", "refunded"].map((item) => (
                    <option key={item}>{item}</option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={applyBulkAction}
                  disabled={
                    !selectedIds.length ||
                    (!bulkStatus && !bulkPayment) ||
                    busyId === "bulk"
                  }
                  className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-40"
                >
                  {busyId === "bulk" ? "Updating…" : "Apply to selected"}
                </button>
                <a
                  aria-disabled={!selectedIds.length}
                  href={selectedIds.length ? selectedReport("pdf") : undefined}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-bold aria-disabled:pointer-events-none aria-disabled:opacity-40"
                >
                  <Download size={15} /> PDF
                </a>
                <a
                  aria-disabled={!selectedIds.length}
                  href={selectedIds.length ? selectedReport("xlsx") : undefined}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-bold aria-disabled:pointer-events-none aria-disabled:opacity-40"
                >
                  <Download size={15} /> Excel
                </a>
                {selectedIds.length ? (
                  <button
                    type="button"
                    onClick={() => setSelected(new Set())}
                    className="text-sm font-bold text-slate-600"
                  >
                    Clear selection
                  </button>
                ) : null}
              </div>
              <p className="mt-2 text-xs text-slate-500">
                Select up to 100 bookings, then update them together or download
                only those records.
              </p>
            </div> : <p className="mt-3 text-xs text-slate-600">Select bookings to update statuses or export PDF / Excel (up to 100).</p>}

            <div className="mt-3 hidden overflow-x-auto rounded-lg focus-visible:outline-2 focus-visible:outline-cyan-700 lg:block" tabIndex={0} role="region" aria-label="Bookings table — scroll horizontally for more columns">
              <table className="w-full min-w-[850px] table-fixed text-left text-sm">
                <caption className="sr-only">Scheduled bookings, customer contacts, service, booking and payment statuses</caption>
                <colgroup><col className="w-10"/><col className="w-[24%]"/><col/><col className="w-24"/><col className="w-32"/><col className="w-28"/><col className="w-28"/></colgroup>
                <thead className="border-b border-slate-200 text-slate-600">
                  <tr>
                    <th scope="col" className="px-2 py-3">
                      <input
                        type="checkbox"
                        aria-label="Select all filtered bookings"
                        checked={allVisibleSelected}
                        onChange={toggleVisible}
                      />
                    </th>
                    <th scope="col" className="px-2 py-3">Reference & customer</th>
                    <th scope="col" className="px-2 py-3">Trip, pickup & sales</th>
                    <th scope="col" className="px-2 py-3">Amount</th>
                    <th scope="col" className="px-2 py-3">Booking</th>
                    <th scope="col" className="px-2 py-3">Payment</th>
                    <th scope="col" className="px-2 py-3">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleBookings.map((booking) => (
                    <tr
                      key={booking.id}
                      className={`border-b border-slate-200 align-top ${selected.has(booking.id) ? "bg-blue-50/60" : ""}`}
                    >
                      <td className="px-2 py-3">
                        <input
                          type="checkbox"
                          aria-label={`Select ${booking.reference}`}
                          checked={selected.has(booking.id)}
                          onChange={() => toggleBooking(booking.id)}
                        />
                      </td>
                      <td className="px-2 py-3">
                        <button
                          type="button"
                          onClick={() => setExpandedId(booking.id)}
                          aria-haspopup="dialog"
                          aria-label={`Open booking ${booking.reference}`}
                          className="break-all text-left font-mono font-bold text-cyan-800 hover:underline"
                        >
                          {booking.reference}
                        </button>
                        <p className="mt-1 break-words font-semibold">
                          {booking.customer_name}
                        </p>
                        <p className="mt-1 text-[11px] font-bold uppercase tracking-wide text-slate-600">{booking.booking_source === "manual" ? "Manual booking" : "Website booking"} · {(booking.locale || "en").toUpperCase()}</p>
                        <ContactLinks booking={booking} />
                      </td>
                      <td className="px-2 py-3">
                        <p className="break-words font-semibold">
                          {booking.tour_name || "Transfer"}
                        </p>
                        <p className="mt-1 text-slate-500">
                          {booking.date || "Date to confirm"} ·{" "}
                          {booking.guests || 0} people
                        </p>
                        {booking.hotel ? (
                          <p className="mt-1 break-words text-xs text-slate-600">
                            Pickup: {booking.hotel}
                          </p>
                        ) : null}
                        <select
                          aria-label={`Sales person for ${booking.reference}`}
                          value={booking.sales_person_id || ""}
                          disabled={busyId === booking.id}
                          onChange={(event) =>
                            updateBooking(booking.id, {
                              sales_person_id: event.target.value || null,
                            })
                          }
                          className="mt-2 w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs"
                        >
                          <option value="">No sales person</option>
                          {salesPeople.map((item) => (
                            <option key={item.id} value={item.id}>
                              {item.name} ·{" "}
                              {Number(item.commission_percent || 0)}%
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-2 py-3 font-semibold tabular-nums">
                        {money(Number(booking.amount), booking.currency)}
                      </td>
                      <td className="px-2 py-3">
                        <StatusSelect
                          value={booking.status}
                          disabled={busyId === booking.id}
                          onChange={(value) =>
                            updateBooking(booking.id, {
                              status: value as Status,
                            })
                          }
                          options={[
                            "new",
                            "confirmed",
                            "completed",
                            "cancelled",
                          ]}
                        />
                      </td>
                      <td className="px-2 py-3">
                        <StatusSelect
                          value={booking.payment_status}
                          disabled={busyId === booking.id}
                          onChange={(value) =>
                            updateBooking(booking.id, {
                              payment_status: value as PaymentStatus,
                            })
                          }
                          options={["unpaid", "paid", "refunded"]}
                        />
                      </td>
                      <td className="px-2 py-3">
                        <button type="button" aria-haspopup="dialog" aria-label={`Open booking ${booking.reference}`} onClick={() => setExpandedId(booking.id)} className="rounded-lg px-2 py-2 text-sm font-bold text-cyan-800 hover:bg-cyan-50">Quick view</button>
                        <details className="group mt-1"><summary className="cursor-pointer rounded-lg px-2 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100">Actions</summary><div className="flex flex-wrap items-center gap-1 py-2">
                          <button
                            type="button"
                            aria-label={`Resend email status for ${booking.reference}`}
                            title={
                              booking.customer_email
                                ? "Resend status email with customer PDF"
                                : "Customer email unavailable"
                            }
                            disabled={
                              !booking.customer_email ||
                              busyId === `email-${booking.id}`
                            }
                            onClick={() => sendStatusEmail(booking)}
                            className="inline-flex flex-wrap rounded-lg px-2 py-2 text-xs font-bold text-emerald-700 hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-30"
                          >
                            <Send size={16} className="mr-1.5" /> Resend + PDF
                          </button>
                          <button
                            type="button"
                            aria-label={`Send thank-you email for ${booking.reference}`}
                            title={booking.status === "completed" ? "Send post-trip thank-you email" : "Available after trip completion"}
                            disabled={!booking.customer_email || booking.status !== "completed" || busyId === `thank-you-${booking.id}`}
                            onClick={() => sendThankYouEmail(booking)}
                            className="inline-flex flex-wrap rounded-lg px-2 py-2 text-xs font-bold text-cyan-700 hover:bg-cyan-50 disabled:cursor-not-allowed disabled:opacity-30"
                          >
                            <Mail size={16} className="mr-1.5" /> Thank you
                          </button>
                          <a
                            href={`/api/admin/bookings/${booking.id}/status-pdf`}
                            aria-label={`Download customer status PDF ${booking.reference}`}
                            title="Guest-only PDF — do not forward to suppliers"
                            className="rounded-lg p-2 text-slate-500 hover:bg-cyan-50 hover:text-cyan-700"
                          >
                            <FileText size={17} />
                          </a>
                          <a
                            href={singleReport(booking.id, "pdf")}
                            aria-label={`Download report ${booking.reference}`}
                            title="Download internal PDF report"
                            className="rounded-lg p-2 text-slate-500 hover:bg-blue-50 hover:text-blue-700"
                          >
                            <Download size={17} />
                          </a>
                          <button
                            type="button"
                            onClick={() => setExpandedId(booking.id)}
                            className="inline-flex flex-wrap rounded-lg bg-amber-50 px-2 py-2 text-xs font-bold text-amber-800 hover:bg-amber-100"
                          >
                            Details
                          </button>
                          <button
                            type="button"
                            aria-label={`${booking.archived_at ? "Restore" : "Archive"} ${booking.reference}`}
                            title={booking.archived_at ? "Restore booking" : "Archive booking"}
                            disabled={busyId === booking.id}
                            onClick={() =>
                              setBookingArchived(booking, !booking.archived_at)
                            }
                            className="rounded-lg p-2 text-slate-400 hover:bg-amber-50 hover:text-amber-700 disabled:opacity-40"
                          >
                            {booking.archived_at ? (
                              <ArchiveRestore size={17} />
                            ) : (
                              <Archive size={17} />
                            )}
                          </button>
                        </div></details>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mt-5 space-y-4 lg:hidden">
              <label className="flex items-center gap-2 text-sm font-bold text-slate-600">
                <input
                  type="checkbox"
                  checked={allVisibleSelected}
                  onChange={toggleVisible}
                />{" "}
                Select all filtered bookings
              </label>
              {visibleBookings.map((booking) => (
                <article
                  key={booking.id}
                  className={`rounded-2xl border p-4 ${selected.has(booking.id) ? "border-blue-300 bg-blue-50" : "border-slate-200"}`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <input
                        type="checkbox"
                        aria-label={`Select ${booking.reference}`}
                        checked={selected.has(booking.id)}
                        onChange={() => toggleBooking(booking.id)}
                        className="mt-1"
                      />
                      <div>
                        <button
                          type="button"
                          onClick={() => setExpandedId(booking.id)}
                          aria-haspopup="dialog"
                          aria-label={`Open booking ${booking.reference}`}
                          className="break-all text-left font-mono text-sm font-bold text-cyan-800 hover:underline"
                        >
                          {booking.reference}
                        </button>
                        <h3 className="mt-1 font-bold">
                          {booking.customer_name}
                        </h3>
                        <p className="mt-1 text-[11px] font-bold uppercase tracking-wide text-slate-400">{booking.booking_source === "manual" ? "Manual" : "Website"} · {(booking.locale || "en").toUpperCase()}</p>
                      </div>
                    </div>
                    <p className="font-black">
                      {money(Number(booking.amount), booking.currency)}
                    </p>
                  </div>
                  <p className="mt-3 font-medium">
                    {booking.tour_name || "Transfer"}
                  </p>
                  <p className="mt-1 text-sm text-slate-500">
                    {booking.date || "Date to confirm"} · {booking.guests || 0}{" "}
                    people
                  </p>
                  {booking.hotel ? (
                    <p className="mt-1 text-xs text-slate-500">
                      Pickup: {booking.hotel}
                    </p>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => setExpandedId(booking.id)}
                    className="mt-3 w-full rounded-xl bg-amber-50 px-3 py-2 text-sm font-bold text-amber-800"
                  >
                    Details, supplier & expenses
                  </button>
                  <select
                    aria-label={`Sales person for ${booking.reference}`}
                    value={booking.sales_person_id || ""}
                    disabled={busyId === booking.id}
                    onChange={(event) =>
                      updateBooking(booking.id, {
                        sales_person_id: event.target.value || null,
                      })
                    }
                    className="mt-3 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
                  >
                    <option value="">No sales person</option>
                    {salesPeople.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name} · {Number(item.commission_percent || 0)}%
                      </option>
                    ))}
                  </select>
                  <ContactLinks booking={booking} />
                  {booking.notes ? (
                    <details className="mt-3 text-sm">
                      <summary className="cursor-pointer font-semibold text-slate-600">
                        Customer notes
                      </summary>
                      <p className="mt-2 whitespace-pre-line rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
                        {booking.notes}
                      </p>
                    </details>
                  ) : null}
                  <div className="mt-4 grid grid-cols-2 gap-3">
                    <StatusSelect
                      value={booking.status}
                      disabled={busyId === booking.id}
                      onChange={(value) =>
                        updateBooking(booking.id, { status: value as Status })
                      }
                      options={["new", "confirmed", "completed", "cancelled"]}
                    />
                    <StatusSelect
                      value={booking.payment_status}
                      disabled={busyId === booking.id}
                      onChange={(value) =>
                        updateBooking(booking.id, {
                          payment_status: value as PaymentStatus,
                        })
                      }
                      options={["unpaid", "paid", "refunded"]}
                    />
                  </div>
                  <div className="mt-4 flex flex-wrap items-center gap-4">
                    <button
                      type="button"
                      onClick={() => sendStatusEmail(booking)}
                      disabled={
                        !booking.customer_email ||
                        busyId === `email-${booking.id}`
                      }
                      className="inline-flex items-center gap-2 text-xs font-bold text-emerald-700 disabled:opacity-40"
                    >
                      <Send size={14} /> Resend email + PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => sendThankYouEmail(booking)}
                      disabled={!booking.customer_email || booking.status !== "completed" || busyId === `thank-you-${booking.id}`}
                      className="inline-flex items-center gap-2 text-xs font-bold text-cyan-700 disabled:opacity-40"
                    >
                      <Mail size={14} /> Send thank you
                    </button>
                    <a
                      href={`/api/admin/bookings/${booking.id}/status-pdf`}
                      className="inline-flex items-center gap-2 text-xs font-bold text-cyan-700"
                    >
                      <FileText size={14} /> Guest-only PDF
                    </a>
                    <a
                      href={singleReport(booking.id, "pdf")}
                      className="inline-flex items-center gap-2 text-xs font-bold text-blue-700"
                    >
                      <Download size={14} /> Internal report
                    </a>
                    <button
                      type="button"
                      onClick={() =>
                        setBookingArchived(booking, !booking.archived_at)
                      }
                      disabled={busyId === booking.id}
                      className="inline-flex items-center gap-2 text-xs font-bold text-amber-700 disabled:opacity-40"
                    >
                      {booking.archived_at ? (
                        <ArchiveRestore size={14} />
                      ) : (
                        <Archive size={14} />
                      )}
                      {booking.archived_at ? "Restore booking" : "Archive booking"}
                    </button>
                  </div>
                </article>
              ))}
            </div>
            {!visibleBookings.length ? (
              <div className="py-12 text-center">
                <Search className="mx-auto text-slate-300" />
                <p className="mt-3 text-sm font-semibold text-slate-600">
                  No bookings match this search and filter.
                </p>
              </div>
            ) : null}
          </section>
        ) : null}

        {mode === "finance" && can("finance") ? (
          <aside
            id="expenses"
            className="h-fit scroll-mt-6 rounded-3xl bg-white p-6 shadow-sm"
          >
            <h2 className="text-2xl font-bold">Expenses</h2>
            <p className="mt-1 text-sm leading-6 text-slate-500">
              Use a predefined cost type, then connect trip costs to a supplier,
              sales person, or booking.
            </p>
            <form className="mt-6 space-y-4" onSubmit={addExpense}>
              {editingExpenseId ? (
                <div className="flex items-center justify-between rounded-xl bg-cyan-50 p-3 text-xs font-bold text-cyan-950">
                  <span>Editing an existing expense. Type, supplier/sales person, and booking link can&apos;t be changed here — delete and re-add to change those.</span>
                  <button type="button" onClick={resetExpenseForm} className="ml-3 shrink-0 underline">Cancel</button>
                </div>
              ) : null}
              <label className="block text-sm font-semibold">
                Expense type
                <select
                  disabled={Boolean(editingExpenseId)}
                  value={expense.expense_type}
                  onChange={async (event) => {
                    const value = event.target.value;
                    if (value === ADD_EXPENSE_TYPE) {
                      const created = await addExpenseType();
                      if (created)
                        setExpense((current) => ({
                          ...current,
                          expense_type: created,
                          description: typeLabel(created),
                        }));
                      return;
                    }
                    setExpense({
                      ...expense,
                      expense_type: value,
                      description:
                        expenseOptions.find(([key]) => key === value)?.[1] || expense.description,
                    });
                  }}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-3 font-normal disabled:bg-slate-100 disabled:text-slate-400"
                >
                  {expenseOptions.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                  <option value={ADD_EXPENSE_TYPE}>＋ Add expense type…</option>
                </select>
              </label>
              <label className="block text-sm font-semibold">
                Description
                <input
                  required
                  maxLength={200}
                  value={expense.description}
                  onChange={(event) =>
                    setExpense({ ...expense, description: event.target.value })
                  }
                  className="mt-1 w-full rounded-xl border border-slate-200 p-3 font-normal"
                  placeholder="What was paid for?"
                />
              </label>
              <div className="grid grid-cols-[1fr_auto] gap-3">
                <label className="block text-sm font-semibold">
                  Amount
                  <input
                    required
                    type="number"
                    min="0.01"
                    max="1000000"
                    step="0.01"
                    value={expense.amount}
                    onChange={(event) =>
                      setExpense({ ...expense, amount: event.target.value })
                    }
                    className="mt-1 w-full rounded-xl border border-slate-200 p-3 font-normal"
                    placeholder="0.00"
                  />
                </label>
                <label className="block text-sm font-semibold">
                  Currency
                  <select
                    value={expense.currency}
                    onChange={(event) => setExpense({ ...expense, currency: event.target.value })}
                    className="mt-1 rounded-xl border border-slate-200 bg-white p-3 font-normal"
                  >
                    {["USD", "EUR", "GBP", "EGP", "SAR"].map((code) => (
                      <option key={code}>{code}</option>
                    ))}
                  </select>
                </label>
              </div>
              {!editingExpenseId && expense.expense_type === "supplier_per_trip" ? (
                <label className="block text-sm font-semibold">
                  Supplier
                  <select
                    required
                    value={expense.supplier_id}
                    onChange={(event) =>
                      setExpense({
                        ...expense,
                        supplier_id: event.target.value,
                      })
                    }
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-3 font-normal"
                  >
                    <option value="">Choose supplier</option>
                    {suppliers.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              {!editingExpenseId && expense.expense_type === "sales_commission" ? (
                <label className="block text-sm font-semibold">
                  Sales person
                  <select
                    required
                    value={expense.sales_person_id}
                    onChange={(event) =>
                      setExpense({
                        ...expense,
                        sales_person_id: event.target.value,
                      })
                    }
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-3 font-normal"
                  >
                    <option value="">Choose sales person</option>
                    {salesPeople.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              <label className="block text-sm font-semibold">
                For a booking{" "}
                <span className="font-normal text-slate-400">optional, counts against its profit</span>
                <select
                  value={expense.booking_id}
                  onChange={(event) =>
                    setExpense({ ...expense, booking_id: event.target.value, tour_slug: event.target.value ? "" : expense.tour_slug })
                  }
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-3 font-normal"
                >
                  <option value="">No booking</option>
                  {bookings
                    .filter((item) => item.status !== "cancelled" || item.id === expense.booking_id)
                    .map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.reference} · {item.tour_name || "Transfer"}
                      </option>
                    ))}
                </select>
              </label>
              {!expense.booking_id && tourOptions.length ? (
                <label className="block text-sm font-semibold">
                  Or for a tour{" "}
                  <span className="font-normal text-slate-400">optional, e.g. gear for one trip</span>
                  <select
                    value={expense.tour_slug}
                    onChange={(event) => setExpense({ ...expense, tour_slug: event.target.value })}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-3 font-normal"
                  >
                    <option value="">No tour</option>
                    {tourOptions.map((tour) => (
                      <option key={tour.slug} value={tour.slug}>{tour.title}</option>
                    ))}
                  </select>
                </label>
              ) : null}
              <label className="block text-sm font-semibold">
                Category{" "}
                <span className="font-normal text-slate-400">optional</span>
                <input
                  maxLength={80}
                  value={expense.category}
                  onChange={(event) =>
                    setExpense({ ...expense, category: event.target.value })
                  }
                  className="mt-1 w-full rounded-xl border border-slate-200 p-3 font-normal"
                  placeholder="Internal label"
                />
              </label>
              <label className="block text-sm font-semibold">
                Date
                <input
                  required
                  type="date"
                  value={expense.date}
                  onChange={(event) =>
                    setExpense({ ...expense, date: event.target.value })
                  }
                  className="mt-1 w-full rounded-xl border border-slate-200 p-3 font-normal"
                />
              </label>
              {taxRates?.length ? (
                <TaxRateSelect
                  rates={taxRates}
                  kind="purchases"
                  date={expense.date}
                  value={expense.tax_rate_id === undefined
                    ? ratesFor(taxRates, "purchases", expense.date).find((rate) => rate.default_for_purchases)?.id ?? null
                    : expense.tax_rate_id}
                  onChange={(id) => setExpense({ ...expense, tax_rate_id: id })}
                  label="VAT included in this amount"
                  className="block text-sm font-semibold"
                />
              ) : null}
              <button
                disabled={busyId === "expense"}
                className="w-full rounded-xl bg-slate-900 py-3 font-bold text-white hover:bg-slate-700 disabled:opacity-60"
              >
                {busyId === "expense" ? "Saving…" : editingExpenseId ? "Update expense" : "Save expense"}
              </button>
            </form>
            {expenses.length ? (
              <div className="mt-7 border-t pt-5">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-bold">Recent expenses</p>
                  <p className="text-xs text-slate-500">
                    {expenses.length} total
                  </p>
                </div>
                <div className="mt-3 space-y-3">
                  {expenses.slice(0, 8).map((item) => (
                    <button
                      type="button"
                      key={item.id}
                      disabled={Boolean(item.voided_at)}
                      onClick={() => startEditExpense(item)}
                      className={`flex w-full items-start justify-between gap-3 rounded-xl p-3 text-left text-sm transition enabled:hover:bg-cyan-50 disabled:opacity-60 ${editingExpenseId === item.id ? "bg-cyan-50 ring-1 ring-cyan-300" : "bg-slate-50"}`}
                    >
                      <div>
                        <p className="font-medium">{item.description}</p>
                        <p className="text-xs text-slate-500">
                          {typeLabel(item.expense_type) || item.category || "Other"} ·{" "}
                          {item.expense_date}
                        </p>
                        {item.voided_at ? (
                          <p className="mt-1 inline-block rounded bg-slate-200 px-1.5 py-0.5 text-[11px] font-semibold text-slate-700">
                            Voided{item.void_reason ? ` — ${item.void_reason}` : ""}
                          </p>
                        ) : item.bookings?.status === "cancelled" ? (
                          <p className="mt-1 inline-block rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800">
                            Review — booking {item.bookings.reference || ""} cancelled
                          </p>
                        ) : null}
                      </div>
                      <div className="flex items-center gap-2">
                        <p className={`font-semibold ${item.voided_at ? "line-through" : ""}`}>
                          {money(Number(item.amount), item.currency)}
                        </p>
                        {item.voided_at ? null : (
                          <span
                            role="button"
                            tabIndex={0}
                            aria-label={`Void expense ${item.description}`}
                            title="Void expense"
                            onClick={(event) => {
                              event.stopPropagation();
                              voidExpense(item);
                            }}
                            onKeyDown={(event) => {
                              if (event.key === "Enter" || event.key === " ") {
                                event.preventDefault();
                                event.stopPropagation();
                                voidExpense(item);
                              }
                            }}
                            className={`rounded p-2 text-slate-400 hover:bg-rose-100 hover:text-rose-700 ${busyId === `expense-${item.id}` ? "pointer-events-none opacity-40" : ""}`}
                          >
                            <Ban size={16} />
                          </span>
                        )}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <p className="mt-7 border-t pt-5 text-sm text-slate-500">
                No expenses recorded yet.
              </p>
            )}
          </aside>
        ) : null}
        {mode === "finance" && can("finance") ? (
          <section className="rounded-3xl bg-white p-6 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-xl font-black">Expense types</h2>
                <p className="mt-1 text-sm text-slate-500">
                  Categories offered in every expense dropdown. Built-in types cannot be changed.
                </p>
              </div>
              <button
                type="button"
                onClick={addExpenseType}
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold hover:bg-slate-50"
              >
                ＋ Add type
              </button>
            </div>
            <ul className="mt-4 divide-y">
              {expenseTypes.map((type) => (
                <li
                  key={type.key}
                  className="flex items-center justify-between gap-3 py-2.5 text-sm"
                >
                  {editingType?.key === type.key ? (
                    <form
                      className="flex flex-1 items-center gap-2"
                      onSubmit={(event) => {
                        event.preventDefault();
                        renameExpenseType(type.key, editingType.label);
                      }}
                    >
                      <input
                        autoFocus
                        maxLength={80}
                        value={editingType.label}
                        onChange={(event) =>
                          setEditingType({ key: type.key, label: event.target.value })
                        }
                        className="flex-1 rounded-lg border border-slate-200 p-2 font-normal"
                      />
                      <button className="rounded-lg bg-slate-900 px-3 py-1.5 font-semibold text-white">
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingType(null)}
                        className="text-xs font-semibold text-slate-500"
                      >
                        Cancel
                      </button>
                    </form>
                  ) : (
                    <>
                      <span className="font-medium">
                        {type.label}
                        {type.is_system ? (
                          <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-500">
                            built-in
                          </span>
                        ) : null}
                      </span>
                      {!type.is_system ? (
                        <span className="flex items-center gap-1">
                          <button
                            type="button"
                            aria-label={`Rename ${type.label}`}
                            onClick={() => setEditingType({ key: type.key, label: type.label })}
                            className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                          >
                            <Pencil size={14} />
                          </button>
                          <button
                            type="button"
                            aria-label={`Remove ${type.label}`}
                            onClick={() => deleteExpenseType(type)}
                            className="rounded p-1 text-slate-400 hover:bg-rose-100 hover:text-rose-700"
                          >
                            <Trash2 size={14} />
                          </button>
                        </span>
                      ) : null}
                    </>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>

      {mode === "finance" && can("finance") && visibleBookings.length ? (
        <div className="mt-8 rounded-3xl bg-white p-5 shadow-sm sm:p-6">
          <h2 className="text-xl font-black">Booking costs and margins</h2>
          <p className="mt-1 text-sm text-slate-500">
            Linked expenses and supplier fulfillment for the filtered booking
            view. Change a status here and every figure on this page updates.
          </p>
          <div className="mt-5 hidden overflow-x-auto lg:block">
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="p-3">Booking</th>
                  <th className="p-3">Status</th>
                  <th className="p-3">Supplier</th>
                  <th className="p-3">Revenue</th>
                  <th className="p-3">Expenses</th>
                  <th className="p-3">Margin</th>
                </tr>
              </thead>
              <tbody>
                {visibleBookings.map((booking) => (
                  <tr key={`finance-${booking.id}`} className="border-t align-top">
                    <td className="p-3 font-mono font-bold text-blue-700">
                      {booking.reference}
                    </td>
                    <td className="w-44 p-3">
                      <div className="grid gap-2">
                        <StatusSelect
                          value={booking.status}
                          disabled={busyId === booking.id}
                          onChange={(value) =>
                            updateBooking(booking.id, { status: value as Status })
                          }
                          options={["new", "confirmed", "completed", "cancelled"]}
                        />
                        <StatusSelect
                          value={booking.payment_status}
                          disabled={busyId === booking.id}
                          onChange={(value) =>
                            updateBooking(booking.id, {
                              payment_status: value as PaymentStatus,
                            })
                          }
                          options={["unpaid", "paid", "refunded"]}
                        />
                      </div>
                    </td>
                    <td className="p-3">
                      {booking.supplier_name || "Unassigned"}
                    </td>
                    <td className="p-3">
                      {money(Number(booking.amount), booking.currency)}
                    </td>
                    <td className="p-3">
                      {moneyBreakdown(booking.expense_by_currency || {})}
                      {booking.status === "cancelled" &&
                      Object.keys(booking.expense_by_currency || {}).length ? (
                        <span className="mt-1 block rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800">
                          Review — booking cancelled
                        </span>
                      ) : null}
                    </td>
                    <td className="p-3 font-bold text-emerald-700">
                      {moneyBreakdown({
                        ...Object.fromEntries(
                          Object.keys(booking.expense_by_currency || {}).map((currency) => [currency, -(booking.expense_by_currency?.[currency] || 0)]),
                        ),
                        [booking.currency]: Number(booking.amount) - (booking.expense_by_currency?.[booking.currency] || 0),
                      })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-5 space-y-4 lg:hidden">
            {visibleBookings.map((booking) => {
              const margin = moneyBreakdown({
                ...Object.fromEntries(
                  Object.keys(booking.expense_by_currency || {}).map((currency) => [currency, -(booking.expense_by_currency?.[currency] || 0)]),
                ),
                [booking.currency]: Number(booking.amount) - (booking.expense_by_currency?.[booking.currency] || 0),
              });
              return (
                <article key={`finance-${booking.id}`} className="rounded-2xl border border-slate-200 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-mono text-sm font-bold text-blue-700">{booking.reference}</p>
                      <p className="mt-1 text-sm text-slate-600">{booking.supplier_name || "Unassigned supplier"}</p>
                    </div>
                    <p className="font-black">{money(Number(booking.amount), booking.currency)}</p>
                  </div>
                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    <StatusSelect
                      value={booking.status}
                      disabled={busyId === booking.id}
                      onChange={(value) => updateBooking(booking.id, { status: value as Status })}
                      options={["new", "confirmed", "completed", "cancelled"]}
                    />
                    <StatusSelect
                      value={booking.payment_status}
                      disabled={busyId === booking.id}
                      onChange={(value) => updateBooking(booking.id, { payment_status: value as PaymentStatus })}
                      options={["unpaid", "paid", "refunded"]}
                    />
                  </div>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm">
                    <span className="text-slate-500">
                      Expenses: {moneyBreakdown(booking.expense_by_currency || {})}
                      {booking.status === "cancelled" && Object.keys(booking.expense_by_currency || {}).length ? (
                        <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800">Review — cancelled</span>
                      ) : null}
                    </span>
                    <span className="font-bold text-emerald-700">Margin: {margin}</span>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      ) : null}

      {mode === "trips" && can("content") ? (
        <AdminControlCenter initialTab="content" variant="trips" />
      ) : null}
      {mode === "content" &&
      (can("content") || can("settings") || can("operations")) ? (
        <AdminControlCenter
          initialTab={initialControlPanel}
          variant="content"
        />
      ) : null}
      {mode === "policies" && can("settings") ? (
        <AdminControlCenter initialTab="settings" variant="content" settingsCategory="legal" />
      ) : null}
      {mode === "currency" && (can("finance") || can("settings")) ? (
        <AdminControlCenter initialTab="settings" variant="content" settingsCategory="currency" />
      ) : null}
      {mode === "customers" &&
      (can("bookings") || can("operations")) ? (
        <AdminControlCenter initialTab="notes" variant="content" />
      ) : null}
      {mode === "operations" &&
      (can("operations") || can("staff") || can("settings")) ? (
        <AdminOperationsCenter />
      ) : null}
      {mode === "suppliers" && (can("suppliers") || can("finance")) ? (
        <section
          id="partners"
          className="mt-8 scroll-mt-6 rounded-3xl bg-white p-5 shadow-sm sm:p-6"
        >
          <div className="flex items-start gap-3">
            <UsersRound className="mt-1 text-cyan-700" size={24} />
            <div>
              <h2 className="text-2xl font-bold">Partners & sales people</h2>
              <p className="mt-1 text-sm text-slate-500">
                Boats, guides, drivers, hotels and companies that deliver trips, and how you pay them.
              </p>
            </div>
          </div>
          <div className="mt-6 grid gap-8 lg:grid-cols-[0.8fr_1.2fr]">
            <form
              onSubmit={addPartner}
              className="space-y-4 rounded-2xl bg-slate-50 p-4"
            >
              <label className="block text-sm font-semibold">
                Record type
                <select
                  value={partnerType}
                  disabled={Boolean(editingPartnerId)}
                  onChange={(event) =>
                    setPartnerType(event.target.value as PartnerType)
                  }
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-3 font-normal disabled:bg-slate-100 disabled:text-slate-400"
                >
                  <option value="supplier">Partner</option>
                  <option value="sales_person">Sales person</option>
                </select>
              </label>
              <label className="block text-sm font-semibold">
                Name
                <input
                  required
                  maxLength={120}
                  value={partner.name}
                  onChange={(event) =>
                    setPartner({ ...partner, name: event.target.value })
                  }
                  className="mt-1 w-full rounded-xl border border-slate-200 p-3 font-normal"
                />
              </label>
              {partnerType === "supplier" ? (
                <label className="block text-sm font-semibold">
                  Partner type
                  <select
                    value={partner.supplier_type}
                    onChange={(event) =>
                      setPartner({ ...partner, supplier_type: event.target.value })
                    }
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-3 font-normal"
                  >
                    {PARTNER_TYPES.map((kind) => (
                      <option key={kind} value={kind}>
                        {partnerTypeLabels[kind]}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              {partnerType === "supplier" ? (
                <label className="block text-sm font-semibold">
                  Contact person
                  <input
                    maxLength={120}
                    value={partner.contact_name}
                    onChange={(event) =>
                      setPartner({
                        ...partner,
                        contact_name: event.target.value,
                      })
                    }
                    className="mt-1 w-full rounded-xl border border-slate-200 p-3 font-normal"
                  />
                </label>
              ) : (
                <label className="block text-sm font-semibold">
                  Commission %{" "}
                  <span className="font-normal text-slate-400">optional</span>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.01"
                    value={partner.commission_percent}
                    onChange={(event) =>
                      setPartner({
                        ...partner,
                        commission_percent: event.target.value,
                      })
                    }
                    className="mt-1 w-full rounded-xl border border-slate-200 p-3 font-normal"
                  />
                </label>
              )}
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block text-sm font-semibold">
                  Phone
                  <input
                    maxLength={40}
                    value={partner.phone}
                    onChange={(event) =>
                      setPartner({ ...partner, phone: event.target.value })
                    }
                    className="mt-1 w-full rounded-xl border border-slate-200 p-3 font-normal"
                  />
                </label>
                <label className="block text-sm font-semibold">
                  Email
                  <input
                    type="email"
                    maxLength={160}
                    value={partner.email}
                    onChange={(event) =>
                      setPartner({ ...partner, email: event.target.value })
                    }
                    className="mt-1 w-full rounded-xl border border-slate-200 p-3 font-normal"
                  />
                </label>
              </div>
              {partnerType === "supplier" ? (
                <>
                  <label className="block text-sm font-semibold">
                    WhatsApp
                    <input
                      type="tel"
                      inputMode="tel"
                      maxLength={40}
                      placeholder="+20…"
                      value={partner.whatsapp}
                      onChange={(event) =>
                        setPartner({ ...partner, whatsapp: event.target.value })
                      }
                      className="mt-1 w-full rounded-xl border border-slate-200 p-3 font-normal"
                    />
                  </label>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className="block text-sm font-semibold">
                      Payment method
                      <select
                        value={partner.payment_method}
                        onChange={(event) =>
                          setPartner({ ...partner, payment_method: event.target.value })
                        }
                        className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-3 font-normal"
                      >
                        <option value="">Not set</option>
                        {PARTNER_PAYMENT_METHODS.map((method) => (
                          <option key={method} value={method}>
                            {paymentMethodLabels[method]}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block text-sm font-semibold">
                      Payment details{" "}
                      <span className="font-normal text-slate-400">optional</span>
                      <input
                        maxLength={500}
                        placeholder="Account, wallet or IBAN"
                        value={partner.payment_details}
                        onChange={(event) =>
                          setPartner({ ...partner, payment_details: event.target.value })
                        }
                        className="mt-1 w-full rounded-xl border border-slate-200 p-3 font-normal"
                      />
                    </label>
                  </div>
                </>
              ) : null}
              <label className="block text-sm font-semibold">
                Notes{" "}
                <span className="font-normal text-slate-400">optional</span>
                <textarea
                  maxLength={500}
                  value={partner.notes}
                  onChange={(event) =>
                    setPartner({ ...partner, notes: event.target.value })
                  }
                  className="mt-1 min-h-24 w-full rounded-xl border border-slate-200 p-3 font-normal"
                />
              </label>
              <div className="flex gap-2">
                <button
                  disabled={busyId === "partner"}
                  className="w-full rounded-xl bg-cyan-700 py-3 font-bold text-white hover:bg-cyan-800 disabled:opacity-60"
                >
                  {busyId === "partner"
                    ? "Saving…"
                    : editingPartnerId
                      ? `Update ${partnerType === "supplier" ? "partner" : "sales person"}`
                      : `Create ${partnerType === "supplier" ? "partner" : "sales person"}`}
                </button>
                {editingPartnerId ? (
                  <button
                    type="button"
                    onClick={resetPartnerForm}
                    className="rounded-xl border border-slate-300 px-4 py-3 text-sm font-bold text-slate-600"
                  >
                    Cancel
                  </button>
                ) : null}
              </div>
            </form>
            <div className="grid gap-6 md:grid-cols-2">
              <PartnerList
                title="Partners"
                empty="No partners yet."
                items={suppliers.map((item) => ({
                  id: item.id,
                  name: item.name,
                  active: item.active !== false,
                  detail: [
                    partnerTypeLabels[item.type as PartnerKind] || "Other",
                    item.whatsapp ? `WhatsApp ${item.whatsapp}` : item.contact_name || item.phone || item.email,
                    item.payment_method ? `paid by ${paymentMethodLabels[item.payment_method as PartnerPaymentMethod] || item.payment_method}` : null,
                  ].filter(Boolean).join(" · "),
                }))}
                busyId={busyId}
                onEdit={(id) => {
                  const item = suppliers.find((entry) => entry.id === id);
                  if (item) startEditPartner("supplier", item);
                }}
                onToggleActive={(id, name, active) => setPartnerActive("supplier", id, name, active)}
              />
              <PartnerList
                title="Sales people"
                empty="No sales people yet."
                items={salesPeople.map((item) => ({
                  id: item.id,
                  name: item.name,
                  active: item.active !== false,
                  detail:
                    item.commission_percent != null
                      ? `${item.commission_percent}% commission`
                      : item.phone || item.email || "No commission set",
                }))}
                busyId={busyId}
                onEdit={(id) => {
                  const item = salesPeople.find((entry) => entry.id === id);
                  if (item) startEditPartner("sales_person", item);
                }}
                onToggleActive={(id, name, active) => setPartnerActive("sales_person", id, name, active)}
              />
            </div>
          </div>
          <SalesPerformancePanel
            salesPeople={salesPeople}
            bookings={bookings}
            expenses={expenses}
          />
        </section>
      ) : null}
      {mode === "suppliers" && can("operations") ? (
        <div id="supplier-prices" className="scroll-mt-6">
          <AdminOperationsCenter lockedTab="suppliers" heading="Supplier cost prices & contracts" />
        </div>
      ) : null}
      {mode === "reports" && can("reports") ? (
        <div id="reports" className="scroll-mt-6">
          <SituationReports bookings={bookings} />
        </div>
      ) : null}
      {mode === "bookings" && expandedId && (visibleBookings.find((item) => item.id === expandedId) || bookings.find((item) => item.id === expandedId)) ? (
        <BookingDetailPanel
          key={expandedId}
          booking={(visibleBookings.find((item) => item.id === expandedId) || bookings.find((item) => item.id === expandedId))!}
          onClose={() => setExpandedId(null)}
          onBookingChanged={applyRescheduledBooking}
        />
      ) : null}
    </>
  );
}

function SalesPerformancePanel({
  salesPeople,
  bookings,
  expenses,
}: {
  salesPeople: SalesPerson[];
  bookings: Booking[];
  expenses: Expense[];
}) {
  const rows = salesPeople.map((person) => {
    const sales = bookings.filter(
      (booking) =>
        booking.sales_person_id === person.id &&
        booking.status !== "cancelled" &&
        booking.payment_status !== "refunded",
    );
    const totalByCurrency = sumByCurrency(sales);
    const earnedByCurrency: Record<string, number> = {};
    for (const booking of sales) {
      const percent = Number(
        booking.sales_commission_percent ?? person.commission_percent ?? 0,
      );
      earnedByCurrency[booking.currency] =
        (earnedByCurrency[booking.currency] || 0) +
        (Number(booking.amount || 0) * percent) / 100;
    }
    const paidByCurrency = sumByCurrency(
      expenses.filter(
        (item) =>
          !item.voided_at &&
          item.expense_type === "sales_commission" &&
          item.sales_person_id === person.id,
      ),
    );
    const outstandingByCurrency: Record<string, number> = {};
    for (const currency of new Set([...Object.keys(earnedByCurrency), ...Object.keys(paidByCurrency)])) {
      outstandingByCurrency[currency] = Math.max(0, (earnedByCurrency[currency] || 0) - (paidByCurrency[currency] || 0));
    }
    return {
      person,
      sales,
      totalByCurrency,
      earnedByCurrency,
      paidByCurrency,
      outstandingByCurrency,
    };
  });
  return (
    <div className="mt-8 border-t pt-6">
      <div>
        <h3 className="text-xl font-black">Sales performance</h3>
        <p className="mt-1 text-sm text-slate-500">
          Active assigned bookings and commission based on the rate saved when
          each booking is assigned. Record commission payments in Expenses.
          All figures below are all-time (not scoped to the month filter
          above) so Outstanding always reflects the full unpaid balance.
        </p>
      </div>
      <div className="mt-4 overflow-x-auto rounded-2xl border border-slate-200">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase text-slate-500">
            <tr>
              <th className="p-3">Sales person</th>
              <th className="p-3">Sales</th>
              <th className="p-3">Bookings</th>
              <th className="p-3">Commission earned</th>
              <th className="p-3">Paid</th>
              <th className="p-3">Outstanding</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ person, sales, totalByCurrency, earnedByCurrency, paidByCurrency, outstandingByCurrency }) => (
              <tr key={person.id} className="border-t">
                <td className="p-3">
                  <strong>{person.name}</strong>
                  <br />
                  <span className="text-xs text-slate-500">
                    Default {Number(person.commission_percent || 0)}%
                  </span>
                </td>
                <td className="p-3 font-bold">{moneyBreakdown(totalByCurrency)}</td>
                <td className="p-3">{sales.length}</td>
                <td className="p-3">{moneyBreakdown(earnedByCurrency)}</td>
                <td className="p-3 text-emerald-700">{moneyBreakdown(paidByCurrency)}</td>
                <td className="p-3 font-bold text-amber-700">
                  {moneyBreakdown(outstandingByCurrency)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length ? (
          <p className="p-6 text-center text-slate-500">
            Create a sales person to begin tracking performance.
          </p>
        ) : null}
      </div>
    </div>
  );
}

function ContactLinks({ booking }: { booking: Booking }) {
  const phone = booking.phone.replace(/\D/g, "");
  return (
    <div className="mt-2 flex flex-wrap gap-3 text-xs font-semibold">
      <a
        className="inline-flex items-center gap-1 text-emerald-700 hover:underline"
        href={`https://wa.me/${phone}`}
        target="_blank"
        rel="noreferrer"
      >
        WhatsApp <ExternalLink size={12} />
      </a>
      {booking.customer_email ? (
        <a
          className="inline-flex min-w-0 items-center gap-1 break-all text-blue-700 hover:underline"
          href={`mailto:${booking.customer_email}`}
        >
          <Mail size={12} />
          {booking.customer_email}
        </a>
      ) : null}
    </div>
  );
}

function StatusSelect({
  value,
  disabled,
  onChange,
  options,
}: {
  value: Status | PaymentStatus;
  disabled: boolean;
  onChange: (value: string) => void;
  options: string[];
}) {
  return (
    <select
      aria-label={`Change ${options.includes("new") ? "booking" : "payment"} status: ${value === "new" ? "pending" : value}`}
      disabled={disabled}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className={`w-full rounded-lg border-0 px-2 py-1.5 text-xs font-bold capitalize outline-none ring-1 ring-inset ring-black/5 focus-visible:ring-2 focus-visible:ring-cyan-700 ${statusColors[value]}`}
    >
      {options.map((option) => (
        <option key={option} value={option}>
          {option === "new" ? "Pending" : option}
        </option>
      ))}
    </select>
  );
}

function PartnerList({
  title,
  empty,
  items,
  busyId,
  onEdit,
  onToggleActive,
}: {
  title: string;
  empty: string;
  items: { id: string; name: string; detail: string; active: boolean }[];
  busyId: string | null;
  onEdit: (id: string) => void;
  onToggleActive: (id: string, name: string, active: boolean) => void;
}) {
  return (
    <div>
      <div className="flex items-center justify-between">
        <h3 className="font-black text-slate-900">{title}</h3>
        <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-500">
          {items.length}
        </span>
      </div>
      {items.length ? (
        <div className="mt-3 space-y-3">
          {items.map((item) => (
            <article
              key={item.id}
              className={`flex items-start justify-between gap-3 rounded-xl border border-slate-200 p-3 ${item.active ? "" : "bg-slate-50 opacity-70"}`}
            >
              <div className="min-w-0">
                <p className="font-bold text-slate-900">
                  {item.name}
                  {item.active ? null : (
                    <span className="ml-2 rounded bg-slate-200 px-1.5 py-0.5 text-[11px] font-semibold text-slate-600">
                      Inactive
                    </span>
                  )}
                </p>
                <p className="mt-1 text-xs text-slate-500">{item.detail}</p>
              </div>
              <div className="flex shrink-0">
                <button
                  type="button"
                  aria-label={`Edit ${item.name}`}
                  onClick={() => onEdit(item.id)}
                  className="rounded-lg p-2 text-slate-500 hover:bg-cyan-50 hover:text-cyan-700"
                >
                  <Pencil size={16} />
                </button>
                <button
                  type="button"
                  aria-label={`${item.active ? "Deactivate" : "Reactivate"} ${item.name}`}
                  title={item.active ? "Deactivate" : "Reactivate"}
                  onClick={() => onToggleActive(item.id, item.name, !item.active)}
                  disabled={busyId === `partner-${item.id}`}
                  className="rounded-lg p-2 text-slate-400 hover:bg-amber-50 hover:text-amber-700 disabled:opacity-40"
                >
                  {item.active ? <Ban size={16} /> : <RotateCcw size={16} />}
                </button>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <p className="mt-3 rounded-xl bg-slate-50 p-4 text-sm text-slate-500">
          {empty}
        </p>
      )}
    </div>
  );
}

function Metric({
  icon,
  label,
  value,
  note,
  tone,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  note: string;
  tone: "blue" | "emerald" | "amber" | "rose" | "slate";
}) {
  const colors = {
    blue: "border-blue-100 bg-blue-50 text-blue-700",
    emerald: "border-emerald-100 bg-emerald-50 text-emerald-700",
    amber: "border-amber-100 bg-amber-50 text-amber-700",
    rose: "border-rose-100 bg-rose-50 text-rose-700",
    slate: "border-slate-200 bg-slate-100 text-slate-700",
  };
  return (
    <div className={`rounded-3xl border p-5 ${colors[tone]}`}>
      <div className="flex items-center gap-2 text-sm font-semibold">
        {icon}
        {label}
      </div>
      <p className="mt-4 text-3xl font-black text-slate-950">{value}</p>
      <p className="mt-1 text-xs text-slate-600">{note}</p>
    </div>
  );
}
