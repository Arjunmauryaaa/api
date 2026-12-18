// Trustworthy alerts (check locations, flakiness), third-party dependencies and workspace API keys.

export type CheckLocations = {
  /** Check locations that actually checked this API in the last 24 hours. */
  count: number;
  regions: string[];
  /** Locations with a healthy check worker right now. */
  available: string[];
};

export type FlakySummary = {
  flaky: boolean;
  recent_count: number;
  days: number;
  total_count: number;
  last_flaky_at: string | null;
};

export type DependencyRef = { key: string; name: string; category: string; status_page: string | null; note: string | null };

export type DependencyEntry = DependencyRef & {
  url: string;
  format: "statuspage" | "slack" | "gcp_incidents";
  verified: boolean;
  verified_at: string;
  description: string;
  watched_by: { client_id: string; monitor_id: string }[];
};

export type ApiKey = {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  project_id: string | null;
  project_name: string | null;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
  active: boolean;
  /** Present only in the create response: shown once. */
  key?: string;
};

export type Confirmation = "pending" | "confirmed" | "flaky" | "recovered" | null;

export function locationsLabel(l?: CheckLocations | null): string {
  const n = l?.count ?? 1;
  return `Checked from ${n} location${n === 1 ? "" : "s"}`;
}

export function confirmationLabel(c: Confirmation | undefined, region?: string | null): string | null {
  if (c === "pending") return "Re-checking before alerting";
  if (c === "confirmed") return region ? `Confirmed from ${region}` : "Confirmed";
  if (c === "flaky") return "Failed once, then worked on retry (flaky)";
  if (c === "recovered") return "Worked on retry";
  return null;
}
