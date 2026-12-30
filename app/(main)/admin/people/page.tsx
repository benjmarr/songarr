import { PeopleTable } from "@/components/people-table";
import { requireCurrentAdmin } from "@/lib/auth/server";

export default async function AdminPeoplePage() {
  const user = await requireCurrentAdmin();
  return <PeopleTable currentUserId={user.id} />;
}
