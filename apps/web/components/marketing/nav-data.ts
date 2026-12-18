import { Briefcase, ClipboardList, Rocket, User } from "lucide-react";

/** Shared (server + client) navigation data. */
export const SOLUTIONS = [
  {
    href: "/solutions/software-agencies",
    label: "Agencies",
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
    label: "SaaS teams",
    desc: "Catch failing endpoints and contract changes before customers do.",
    Icon: Rocket,
  },
  {
    href: "/solutions/project-managers",
    label: "Project managers & BAs",
    desc: "Know which client API is broken and why, without reading code.",
    Icon: ClipboardList,
  },
] as const;
