import { z } from "zod";

/** Exact contract of mask_supplier_booking; never accept a legacy snapshot. */
export const supplierBookingViewSchema = z.object({
  version: z.literal(2), reference: z.string().max(120), guestName: z.string().max(45),
  adults: z.number().int().nonnegative(), children: z.number().int().nonnegative(),
  pickup: z.string().nullable(), zone: z.string().nullable(), pickupTime: z.string().nullable(),
  specialNeeds: z.object({ nonSwimmers: z.number().int().min(0).max(50), certification: z.enum(["none","open_water","advanced","rescue","divemaster_plus"]).nullable(), medicalAssistance: z.boolean(), dietaryAssistance: z.boolean() }).strict(),
  trip: z.string(), date: z.string().nullable(), status: z.string(), ops_note_for_supplier: z.string().max(1000).nullable(),
}).strict();
export type SupplierBookingView = z.infer<typeof supplierBookingViewSchema>;
export function readSupplierBookingView(value: unknown): SupplierBookingView {
  return supplierBookingViewSchema.parse(value);
}
