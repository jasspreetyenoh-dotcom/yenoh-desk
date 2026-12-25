import { requireCan } from "@/lib/auth";
import { services } from "@/lib/queries";
import { taskFormData } from "@/lib/tasks";
import { addDays, today } from "@/lib/time";
import { PageHead } from "@/components/ui";
import ClientForm from "@/components/ClientForm";

export const metadata = { title: "New client · Yenoh Desk" };

export default async function NewClient() {
  const me = await requireCan("clients");
  const [svc, data] = await Promise.all([services(), taskFormData(me)]);
  return (
    <>
      <PageHead title="New" mark="client" sub="Add who they are, and the first work for the team if you like." />
      <div style={{ maxWidth: 720 }}>
        <ClientForm services={svc.map((s) => ({ id: s.id, name: s.name }))} work={data?.people ?? null} due={addDays(today(), 1)} />
      </div>
    </>
  );
}
