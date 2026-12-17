import type { Metadata } from "next";
import { DevMailbox } from "@/components/app/ops/dev-mailbox";

export const metadata: Metadata = { title: "Dev mailbox" };

export default function Page() {
  return <DevMailbox />;
}
