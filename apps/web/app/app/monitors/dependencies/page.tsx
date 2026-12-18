import type { Metadata } from "next";
import { DependencyPicker } from "@/components/app/monitoring/dependency-picker";

export const metadata: Metadata = { title: "Add a service your app depends on" };

export default function Page() {
  return <DependencyPicker />;
}
