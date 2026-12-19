import { redirect } from "next/navigation";
import AdminPageFrame from "@/components/admin/AdminPageFrame";
import AdminGiftVouchers from "@/components/admin/finance/AdminGiftVouchers";
import { getAdminAuthorization } from "@/lib/admin-permission";

export default async function GiftVouchersPage() {
  const auth = await getAdminAuthorization("view_finance");
  if (!auth.user) redirect("/admin/login");
  if (!auth.allowed) return <p className="p-8">Your role cannot view gift vouchers.</p>;
  return <AdminPageFrame eyebrow="Finance" title="Gift vouchers" description="Gift requests from the website. When the buyer has paid, mark it paid to issue the code and email the gift card. The payment is booked as a deposit on the trip when the code is used."><AdminGiftVouchers /></AdminPageFrame>;
}
