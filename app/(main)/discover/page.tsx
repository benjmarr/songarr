import { DiscoverClient } from "@/components/discover-client";
import { WelcomeTour } from "@/components/onboarding/welcome-tour";
import { requireCurrentUser } from "@/lib/auth/server";
import { getDiscoverHomeData, getOnTheWayRequests } from "@/lib/discover/home";

export default async function DiscoverPage() {
  const user = await requireCurrentUser();
  const [homeData, onTheWay] = await Promise.all([getDiscoverHomeData(), getOnTheWayRequests(user.id)]);

  return (
    <>
      <WelcomeTour />
      <DiscoverClient homeData={homeData} onTheWay={onTheWay} />
    </>
  );
}
