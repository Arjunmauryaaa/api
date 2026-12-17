"use client";
import { useState } from "react";
import { ChevronRight, FlaskConical, Inbox, RefreshCw } from "lucide-react";
import { cn } from "@/lib/cn";
import { fmtDateTime, timeAgo } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Tag } from "@/components/ui/status";
import { useSession } from "@/components/app/session";
import { Card, EmptyState, ErrorState, PageHeader, SkeletonRows } from "@/components/app/ui";
import { useDevMailbox } from "./hooks";
import { Linkified, Switch } from "./shared";

export function DevMailbox() {
  const { user } = useSession();
  const [mine, setMine] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const box = useDevMailbox(mine ? user.email : null, 5000);

  return (
    <div>
      <PageHeader
        title="Dev mailbox"
        eyebrow={
          <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-muted">
            <FlaskConical className="size-3.5" aria-hidden /> Local development only
          </span>
        }
        description="Emails the app would have sent. Nothing here is delivered; it exists so you can test sign-up, invites and alerts without SMTP."
        actions={
          box.available ? (
            <Button variant="secondary" size="sm" onClick={box.reload}>
              <RefreshCw className="size-3.5" aria-hidden /> Refresh
            </Button>
          ) : undefined
        }
      />
      <Card pad={false}>
        {box.loading ? (
          <SkeletonRows rows={5} cols={4} />
        ) : box.error ? (
          <ErrorState error={box.error} onRetry={box.reload} />
        ) : !box.available ? (
          <EmptyState icon={FlaskConical} title="Only available in local development" description="The mailbox endpoint is disabled in this environment. Real emails are sent through SMTP." />
        ) : (
          <>
            <div className="border-b border-line px-4 py-3">
              <Switch checked={mine} onChange={setMine} label="Only emails to me" description={user.email} />
            </div>
            {!box.items.length ? (
              <EmptyState icon={Inbox} title="Mailbox is empty" description="Emails appear here as soon as the app sends them. Showing the latest 50." />
            ) : (
              <ul className="divide-y divide-line">
                {box.items.map((m) => {
                  const expanded = open === m.id;
                  return (
                    <li key={m.id}>
                      <button
                        onClick={() => setOpen(expanded ? null : m.id)}
                        aria-expanded={expanded}
                        aria-controls={`mail-${m.id}`}
                        className="flex w-full items-center gap-3 px-4 py-3 text-left row-hover"
                      >
                        <ChevronRight className={cn("size-4 shrink-0 text-muted transition-transform", expanded && "rotate-90")} aria-hidden />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[13.5px] font-medium text-ink">{m.subject}</p>
                          <p className="truncate font-mono text-[12px] text-muted">to {m.to}</p>
                        </div>
                        <Tag className="hidden sm:inline-flex">{m.category}</Tag>
                        <time dateTime={m.created_at} title={fmtDateTime(m.created_at, { year: "numeric", second: "2-digit" })} className="w-16 shrink-0 text-right text-[12px] text-muted">
                          {timeAgo(m.created_at)}
                        </time>
                      </button>
                      {expanded && (
                        <div id={`mail-${m.id}`} className="border-t border-line bg-bg px-4 py-3 pl-11">
                          <p className="mb-2 font-mono text-[11.5px] text-muted">
                            {fmtDateTime(m.created_at, { year: "numeric", second: "2-digit" })} · status {m.status}
                          </p>
                          <Linkified text={m.body_text} className="text-[13px] leading-relaxed text-ink" />
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}
      </Card>
    </div>
  );
}
