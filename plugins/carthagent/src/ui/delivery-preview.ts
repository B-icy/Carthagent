import type { WorkspaceDelivery } from "../workspace-rpc.js";

type DeliveryPreview = Omit<WorkspaceDelivery, "plan"> & {
  plan?: Pick<NonNullable<WorkspaceDelivery["plan"]>, "goal" | "steps">;
};

function valueOrUnknown(value: string | undefined): string {
  return value ?? "unknown";
}

function isCompleted(status: string | undefined): boolean {
  return status === "done" || status === "completed";
}

function progressCount(done: number, shown: number, total: number, label: string): string {
  if (total === shown) return `${done}/${total} ${label}`;
  return `${done}/${shown} shown ${label} (${total} total)`;
}

function detailLines(delivery: DeliveryPreview): string[] {
  const steps = delivery.plan?.steps ?? [];
  const checks = delivery.evidence ?? [];
  const doneSteps = steps.filter((step) => isCompleted(step.status)).length;
  const freshChecks = checks.filter((check) => check.status === "fresh").length;
  const stepTotal = delivery.truncation?.steps?.total ?? steps.length;
  const checkTotal = delivery.truncation?.checks?.total ?? checks.length;
  const lines: string[] = [];
  if (delivery.plan?.goal) lines.push(`Goal: ${delivery.plan.goal}`);
  if (stepTotal) lines.push(`Steps: ${progressCount(doneSteps, steps.length, stepTotal, "completed")}`);
  if (checkTotal) lines.push(`Checks: ${progressCount(freshChecks, checks.length, checkTotal, "fresh")}`);
  return lines;
}

export function deliveryPreviewText(delivery: DeliveryPreview): string {
  return [
    `Status: ${valueOrUnknown(delivery.status)}`,
    `Freshness: ${valueOrUnknown(delivery.freshness)}`,
    `Completion: ${valueOrUnknown(delivery.completion)}`,
    `Gate: ${valueOrUnknown(delivery.gate)}`,
    ...detailLines(delivery),
  ].join("\n");
}
