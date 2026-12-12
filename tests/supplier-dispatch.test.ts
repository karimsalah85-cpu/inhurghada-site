import {afterAll,beforeAll,describe,expect,it} from "vitest";
import {buildSupplierEmail,buildSupplierMessage,detailRows,supplierTransition,whatsappDigits} from "@/lib/supplier-dispatch";
import {hashSupplierRequestToken,supplierRequestUrl} from "@/lib/supplier-request-token";
import {readSupplierBookingView} from "@/lib/supplier-booking-view";
import {createBooking,createFinanceDatabase,createSupplier,type FinanceDb} from "./support/finance-db";
import {supplierView} from "./support/supplier-view";

describe("supplier outputs",()=>{
  it("renders only the SQL-projected contract",()=>{
    const input={kind:"request" as const,supplierName:"Synthetic Supplier",details:supplierView,link:"https://example.test/supplier/request"};
    expect(buildSupplierMessage(input)).toContain("Example P.");
    expect(buildSupplierEmail(input).html).toContain("Synthetic Hotel");
    expect(detailRows(supplierView)).toContainEqual(["Non-swimmers","1"]);
  });
  it("rejects legacy snapshots and any extra fields before rendering",()=>{
    for(const field of ["phone","email","customer_name","notes","guestPayment","payment_method"]) {
      expect(()=>readSupplierBookingView({...supplierView,[field]:"SENSITIVE"})).toThrow();
      expect(()=>buildSupplierMessage({kind:"request",supplierName:"Supplier",details:{...supplierView,[field]:"SENSITIVE"},link:"https://example.test"})).toThrow();
    }
    expect(()=>readSupplierBookingView({version:1,guestName:"Full Guest Name"})).toThrow();
  });
  it("escapes supplier output HTML",()=>{
    expect(buildSupplierEmail({kind:"request",supplierName:"Supplier",details:{...supplierView,ops_note_for_supplier:"<script>alert(1)</script>"},link:"https://example.test"}).html).not.toContain("<script>");
  });
  it("accepts new opaque credentials and rejects every old format",()=>{
    const token="ss1_"+"A".repeat(43);
    expect(hashSupplierRequestToken(token)).toMatch(/^[a-f0-9]{64}$/);
    expect(supplierRequestUrl(token)).toContain("/supplier/ss1_");
    for(const old of ["0".repeat(32)+"."+"A".repeat(27),"","%E0%A4%A","ticket.token"]) expect(hashSupplierRequestToken(old)).toBeNull();
  });
  it("normalizes supplier destination numbers",()=>expect(whatsappDigits("+1 202 555 0123")).toBe("12025550123"));
});

describe("supplier response state machine", () => {
  const at = (status: string, payment_status = "none") => ({ status, payment_status }) as Parameters<typeof supplierTransition>[0];

  it("confirms open requests and treats a repeat as a no-op", () => {
    expect(supplierTransition(at("sent"), "confirm")).toMatchObject({ ok: true, noop: false, status: "confirmed" });
    expect(supplierTransition(at("change_requested"), "confirm")).toMatchObject({ ok: true, status: "confirmed" });
    expect(supplierTransition(at("confirmed"), "confirm")).toMatchObject({ ok: true, noop: true });
    expect(supplierTransition(at("declined"), "confirm")).toEqual({ ok: false, reason: "not_allowed" });
  });

  it("lets a supplier back out after confirming, but nothing works on cancelled requests", () => {
    expect(supplierTransition(at("confirmed"), "decline")).toMatchObject({ ok: true, status: "declined" });
    expect(supplierTransition(at("cancelled"), "confirm")).toEqual({ ok: false, reason: "cancelled" });
    expect(supplierTransition(at("cancelled"), "decline")).toEqual({ ok: false, reason: "cancelled" });
  });

  it("requires a note to ask for a change", () => {
    expect(supplierTransition(at("sent"), "change", " ")).toEqual({ ok: false, reason: "note_required" });
    expect(supplierTransition(at("sent"), "change", "08:30 pickup please")).toMatchObject({ ok: true, status: "change_requested" });
    expect(supplierTransition(at("declined"), "change", "actually yes")).toEqual({ ok: false, reason: "not_allowed" });
  });

  it("handles payment acknowledgement only after a payment was sent", () => {
    expect(supplierTransition(at("confirmed", "none"), "payment_received")).toEqual({ ok: false, reason: "no_payment" });
    expect(supplierTransition(at("confirmed", "sent"), "payment_received")).toMatchObject({ ok: true, paymentStatus: "received" });
    expect(supplierTransition(at("confirmed", "sent"), "payment_disputed")).toEqual({ ok: false, reason: "note_required" });
    expect(supplierTransition(at("confirmed", "sent"), "payment_disputed", "only half arrived")).toMatchObject({ ok: true, paymentStatus: "disputed" });
    expect(supplierTransition(at("confirmed", "disputed"), "payment_received")).toMatchObject({ ok: true, paymentStatus: "received" });
    expect(supplierTransition(at("confirmed", "received"), "payment_disputed", "oops")).toEqual({ ok: false, reason: "not_allowed" });
    // A payment can still be acknowledged on a request cancelled after the supplier was paid a fee.
    expect(supplierTransition(at("cancelled", "sent"), "payment_received")).toMatchObject({ ok: true });
  });
});

describe("supplier_booking_requests schema", () => {
  let db: FinanceDb;
  beforeAll(async () => { db = await createFinanceDatabase(); }, 120_000);
  afterAll(async () => { await db?.close(); });

  const insert = (bookingId: string, supplierId: string, extra = "") =>
    db.query<{ id: string }>(`insert into public.supplier_booking_requests (booking_id, supplier_id, details${extra ? ", " + extra.split("=")[0] : ""}) values ($1, $2, '{}'::jsonb${extra ? ", " + extra.split("=")[1] : ""}) returning id`, [bookingId, supplierId]);

  it("allows one live request per supplier per booking and keeps closed ones as history", async () => {
    const bookingId = await createBooking(db, { amount: 100 });
    const supplierId = await createSupplier(db);
    const first = await insert(bookingId, supplierId);
    await expect(insert(bookingId, supplierId)).rejects.toThrow(/supplier_booking_requests_live_unique/);
    await db.query("update public.supplier_booking_requests set status = 'declined' where id = $1", [first.rows[0].id]);
    await expect(insert(bookingId, supplierId)).resolves.toBeTruthy();
  });

  it("rejects invalid statuses, currencies and half-recorded payments", async () => {
    const bookingId = await createBooking(db, { amount: 100 });
    const supplierId = await createSupplier(db);
    await expect(insert(bookingId, supplierId, "status='maybe'")).rejects.toThrow();
    await expect(insert(bookingId, supplierId, "amount_due=10")).rejects.toThrow(); // currency missing
    await expect(insert(bookingId, supplierId, "payment_status='sent'")).rejects.toThrow(); // amount missing
    const { rows } = await insert(bookingId, supplierId);
    await expect(db.query("insert into public.supplier_booking_request_events (request_id, event_type, actor) values ($1, 'teleported', 'x')", [rows[0].id])).rejects.toThrow();
    await db.query("insert into public.supplier_booking_request_events (request_id, event_type, actor) values ($1, 'viewed', 'Supplier: Test')", [rows[0].id]);
  });

  it("is not readable by signed-in or anonymous database roles", async () => {
    const { rows } = await db.query<{ anon: boolean; authed: boolean; service: boolean }>(`select
      has_table_privilege('anon', 'public.supplier_booking_requests', 'select') as anon,
      has_table_privilege('authenticated', 'public.supplier_booking_requests', 'select') as authed,
      has_table_privilege('service_role', 'public.supplier_booking_requests', 'update') as service`);
    expect(rows[0]).toEqual({ anon: false, authed: false, service: true });
  });
});
