import { Briefcase, Rocket, User } from "lucide-react";

/** Shared (server + client) navigation data. */
export const SOLUTIONS = [
  {
    href: "/solutions/software-agencies",
    label: "Software agencies",
    desc: "Every client's APIs in one workspace, with reports you can share.",
    Icon: Briefcase,
  },
  {
    href: "/solutions/freelancers",
    label: "Freelancers",
    desc: "Keep an eye on the APIs you built after the project is handed over.",
    Icon: User,
  },
  {
    href: "/solutions/saas-startups",
    label: "SaaS startups",
    desc: "Catch failing endpoints and contract changes before customers do.",
    Icon: Rocket,
  },
] as const;
