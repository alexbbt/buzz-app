import { useEffect, useState } from "react";
import type { WebhookGatewayHost } from "../../features/host/service";

export type GatewayHost = Readonly<{
  webhookGateway?: Pick<WebhookGatewayHost, "discover"> | undefined;
}>;

export function httpsOrigin(origin: string) {
  const url = new URL(origin);
  if (url.protocol === "wss:") url.protocol = "https:";
  return url.origin;
}

const advertised = new WeakMap<object, Map<string, Promise<boolean>>>();

export function gatewayAdvertised(host: GatewayHost, relay: string) {
  const gateway = host.webhookGateway;
  if (!gateway) return Promise.resolve(false);
  let known = advertised.get(host);
  if (!known) {
    known = new Map();
    advertised.set(host, known);
  }
  let found = known.get(relay);
  if (!found) {
    found = gateway.discover(relay).then((origin) => !!origin);
    found.catch(() => known.delete(relay));
    known.set(relay, found);
  }
  return found;
}

export function useGateway(host: GatewayHost, community: string | undefined) {
  const relay = community && httpsOrigin(community);
  const [known, setKnown] =
    useState<Readonly<{ relay: string; available: boolean }>>();
  useEffect(() => {
    if (!relay) return;
    let live = true;
    const settle = (available: boolean) =>
      live && setKnown({ relay, available });
    gatewayAdvertised(host, relay).then(settle, () => settle(false));
    return () => {
      live = false;
    };
  }, [host, relay]);
  return relay && known?.relay === relay ? known.available : undefined;
}
