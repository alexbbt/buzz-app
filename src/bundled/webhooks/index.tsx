import type { Context } from "@deepseek-ai/cordis";
import { parseCardLayout } from "./card-layout";
import { channelSubscriptions } from "./ChannelSubscriptions";
import { DatadogMessage, LayoutMessage, PagerDutyMessage } from "./Cards";
import { parseMonitorMessage } from "./datadog";
import { fromIntegrationSource } from "./message-data";
import { parseIncidentMessage } from "./pagerduty";

export const inject = ["conversation", "relay", "panels", "host"];
export function apply(ctx: Context) {
  const trusted = fromIntegrationSource(ctx.relay);
  ctx.conversation.registerMessage({
    id: "pagerduty-incident",
    title: "PagerDuty incident",
    matches: (message) => !!parseIncidentMessage(message) && trusted(message),
    component: PagerDutyMessage,
  });
  ctx.conversation.registerMessage({
    id: "datadog-monitor",
    title: "Datadog monitor",
    matches: (message) => !!parseMonitorMessage(message) && trusted(message),
    component: DatadogMessage,
  });
  ctx.conversation.registerMessage({
    id: "card-layout",
    title: "Integration card",
    matches: (message) => !!parseCardLayout(message) && trusted(message),
    component: LayoutMessage,
  });
  const subscriptions = channelSubscriptions({
    relay: ctx.relay,
    host: ctx.host,
  });
  ctx.panels.register({
    id: "webhook-subscriptions",
    title: "Webhooks",
    matches: () => false,
    channelLauncher: subscriptions.Launcher,
    channelPlacement: "side",
    component: subscriptions.Panel,
  });
}
