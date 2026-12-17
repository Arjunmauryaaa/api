import type { Metadata } from "next";
import { TeamPage } from "@/components/app/ops/team";

export const metadata: Metadata = { title: "Team" };

export default function Page() {
  return <TeamPage />;
}
