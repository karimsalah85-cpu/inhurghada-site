import HomePage from "@/components/home/HomePage";
import { getLiveTours } from "@/lib/live-content";

// Served from the CDN and refreshed in the background. Saving in the admin area calls
// revalidatePath("/", "layout"), so edits still appear immediately.
export const revalidate = 300;

export default async function Home() {
  return <HomePage initialTours={await getLiveTours()} />;
}
