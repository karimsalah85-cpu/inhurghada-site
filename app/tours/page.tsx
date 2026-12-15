import { ToursPage, metadata } from "@/components/pages/ToursPage";

export { metadata };

// Served from the CDN and refreshed in the background. Saving in the admin area calls
// revalidatePath("/", "layout"), so edits still appear immediately.
export const revalidate = 300;

export default function Page() {
  return <ToursPage />;
}
