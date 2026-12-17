"use client";
import Link from "next/link";
import { fmtDate } from "@/lib/format";
import type { Project } from "@/lib/types";
import { Tag } from "@/components/ui/status";
import { TableWrap, Td, Th } from "@/components/app/ui";
import { envLabel } from "../common";
import { HealthBadge } from "../controls";

export function ProjectsTable({ rows, hideClient }: { rows: Project[]; hideClient?: boolean }) {
  return (
    <TableWrap>
      <thead className="border-b border-line bg-[#fbfbfc]">
        <tr>
          <Th>Project</Th>
          {!hideClient && <Th>Client</Th>}
          <Th>Environment</Th>
          <Th>Status</Th>
          <Th className="text-right">Monitors</Th>
          <Th className="text-right">Active incidents</Th>
          <Th>Created</Th>
        </tr>
      </thead>
      <tbody className="divide-y divide-line">
        {rows.map((p) => (
          <tr key={p.id} className="row-hover">
            <Td className="max-w-[320px]">
              <Link href={`/app/projects/${p.id}`} className="block truncate font-medium text-ink hover:text-accent hover:underline">
                {p.name}
              </Link>
              {p.base_url && <p className="mt-0.5 truncate font-mono text-[12px] text-muted">{p.base_url}</p>}
            </Td>
            {!hideClient && (
              <Td className="whitespace-nowrap">
                <Link href={`/app/clients/${p.client_id}`} className="hover:underline">
                  {p.client_name ?? "—"}
                </Link>
              </Td>
            )}
            <Td>
              <Tag>{envLabel(p.environment)}</Tag>
            </Td>
            <Td>
              <span className="flex items-center gap-2">
                <HealthBadge health={p.health} />
                {p.status === "archived" && <Tag>Archived</Tag>}
              </span>
            </Td>
            <Td className="text-right font-mono tabular-nums">{p.monitors_count}</Td>
            <Td className={`text-right font-mono tabular-nums ${p.active_incidents ? "font-semibold text-bad" : "text-muted"}`}>{p.active_incidents}</Td>
            <Td className="whitespace-nowrap text-muted">{fmtDate(p.created_at)}</Td>
          </tr>
        ))}
      </tbody>
    </TableWrap>
  );
}
