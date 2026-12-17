import { CheckCircle2, ShieldCheck, Webhook } from "lucide-react";
import { SampleLabel } from "../section";
import { RequestFlow } from "./request-flow";

/**
 * Static illustration of one webhook delivery: request line, headers and JSON body.
 * Values are sample data; rendered as text.
 */
export function WebhookPreview({
  signatureHeader,
  payload,
}: {
  signatureHeader: string;
  payload: Record<string, string>;
}) {
  const entries = Object.entries(payload);
  return (
    <figure className="not-prose my-8 overflow-hidden rounded-[12px] border border-line-strong bg-surface shadow-[0_1px_2px_rgb(23_26_34/0.04),0_24px_48px_-28px_rgb(23_26_34/0.25)]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-[#fbfbfc] px-4 py-2.5">
        <figcaption className="flex items-center gap-2 text-[12.5px] font-medium text-ink">
          <Webhook className="size-4 text-accent" aria-hidden />
          Webhook delivery
        </figcaption>
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-full bg-ok-soft px-2 py-0.5 text-[11.5px] font-medium text-ok">
            <CheckCircle2 className="size-3.5" aria-hidden />
            204 No Content · 182 ms
          </span>
          <SampleLabel />
        </div>
      </div>

      <div className="border-b border-line bg-surface">
        <RequestFlow endpointLabel="Your endpoint" />
      </div>

      <div className="border-b border-line px-4 py-3 font-mono text-[12.5px]">
        <span className="font-semibold text-ok">POST</span>{" "}
        <span className="text-ink">https://hooks.your-agency.example/webhooks/monitoring</span>
      </div>

      <dl className="divide-y divide-line border-b border-line font-mono text-[12px]">
        {[
          ["Content-Type", "application/json"],
          [signatureHeader, "t=1797503400,v1=5f2b8c0e9a4d…c6d8e0f"],
        ].map(([k, v]) => (
          <div key={k} className="grid grid-cols-[minmax(0,190px)_minmax(0,1fr)] gap-3 px-4 py-2">
            <dt className="truncate text-muted">{k}</dt>
            <dd className="flex min-w-0 items-center gap-1.5 text-ink">
              {k === signatureHeader && <ShieldCheck className="size-3.5 shrink-0 text-teal" aria-hidden />}
              <span className="truncate">{v}</span>
            </dd>
          </div>
        ))}
      </dl>

      <pre className="overflow-x-auto bg-[#141821] px-4 py-3 font-mono text-[12.5px] leading-[1.7] text-[#e3e7ef]" tabIndex={0}>
        <code>
          {"{\n"}
          {entries.map(([k, v], i) => (
            <span key={k}>
              {"  "}
              <span className="text-[#9db4ff]">&quot;{k}&quot;</span>
              {": "}
              <span className="text-[#8fd6bf]">&quot;{v}&quot;</span>
              {i < entries.length - 1 ? ",\n" : "\n"}
            </span>
          ))}
          {"}"}
        </code>
      </pre>
    </figure>
  );
}
