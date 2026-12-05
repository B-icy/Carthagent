import type { WorkspaceDelivery } from "../workspace-rpc.js";

type DeliveryPreview = Omit<WorkspaceDelivery, "plan"> & {
  plan?: Pick<NonNullable<WorkspaceDelivery["plan"]>, "goal" | "steps">;
};

export function deliveryPreviewText(delivery: DeliveryPreview): string {
  const steps = delivery.plan?.steps ?? [];
  const checks = delivery.evidence ?? [];
  const doneSteps = steps.filter((step) => step.status === "done" || step.status === "completed").length;
  const freshChecks = checks.filter((check) => check.status === "fresh").length;
  const stepTotal = delivery.truncation?.steps?.total ?? steps.length;
  const checkTotal = delivery.truncation?.checks?.total ?? checks.length;
  const stepCount = stepTotal === steps.length ? `${doneSteps}/${stepTotal} completed` : `${doneSteps}/${steps.length} shown completed (${stepTotal} total)`;
  const checkCount = checkTotal === checks.length ? `${freshChecks}/${checkTotal} fresh` : `${freshChecks}/${checks.length} shown fresh (${checkTotal} total)`;
  return [
    `Status: ${delivery.status ?? "unknown"}`,
    `Freshness: ${delivery.freshness ?? "unknown"}`,
    `Completion: ${delivery.completion ?? "unknown"}`,
    `Gate: ${delivery.gate ?? "unknown"}`,
    ...(delivery.plan?.goal ? [`Goal: ${delivery.plan.goal}`] : []),
    ...(stepTotal ? [`Steps: ${stepCount}`] : []),
    ...(checkTotal ? [`Checks: ${checkCount}`] : []),
  ].join("\n");
}
