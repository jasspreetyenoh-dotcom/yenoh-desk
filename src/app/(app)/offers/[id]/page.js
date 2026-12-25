import PaperPage from "@/components/PaperPage";

export const metadata = { title: "Offer letter · Yenoh Desk" };
export const maxDuration = 60; // drawing the preview and the PDF can take a few seconds

export default async function Page({ params, searchParams }) {
  return <PaperPage id={(await params).id} search={await searchParams} base="/offers" />;
}
