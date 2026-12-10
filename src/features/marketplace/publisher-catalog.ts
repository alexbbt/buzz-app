import { invoke } from "@tauri-apps/api/core";
import {
  type OpenTarget,
  type UrlPluginSource,
  parsePluginLinkSource,
} from "../navigation/targets";

export const publisherCatalogEnabled =
  import.meta.env.VITE_BUZZ_PLUGIN_CATALOG_ENABLED === "1";
const slugPattern = /^[a-z0-9-]{1,120}$/;
export const publisherCatalogName =
  import.meta.env.VITE_BUZZ_PLUGIN_CATALOG_NAME?.trim() || "Publisher Plugins";
const legacyPluginId = import.meta.env.VITE_BUZZ_PLUGIN_CATALOG_LEGACY_ID;

export function marketplaceRoute(slug: string | null) {
  return {
    version: 1,
    params: { marketplace: true, ...(slug && { slug }) },
  } as const;
}

export function marketplaceSlug(
  target: OpenTarget | undefined,
): string | null | undefined {
  if (
    target?.kind !== "settings" ||
    target.section !== "plugins" ||
    target.route?.version !== 1
  )
    return undefined;
  const params = target.route.params;
  if (
    !params ||
    typeof params !== "object" ||
    !("marketplace" in params) ||
    params.marketplace !== true
  )
    return undefined;
  return "slug" in params &&
    typeof params.slug === "string" &&
    slugPattern.test(params.slug)
    ? params.slug
    : null;
}

export function legacyPublisherMarketplaceTarget(
  target: OpenTarget,
): OpenTarget | undefined {
  if (
    !publisherCatalogEnabled ||
    !legacyPluginId ||
    target.kind !== "plugin" ||
    target.pluginId !== legacyPluginId ||
    (target.pageId !== undefined && target.pageId !== "marketplace")
  )
    return undefined;
  const params = target.params;
  const slug =
    params && typeof params === "object" && "slug" in params
      ? params.slug
      : null;
  if (slug !== null && (typeof slug !== "string" || !slugPattern.test(slug)))
    return undefined;
  return {
    version: 1,
    kind: "settings",
    section: "plugins",
    route: marketplaceRoute(slug),
    ...(target.scope !== undefined && { scope: target.scope }),
  };
}

export function communityMarketplaceSlug(target: OpenTarget | undefined) {
  if (target?.kind !== "settings" || target.section !== "plugins") return;
  const params = target.route?.version === 1 ? target.route.params : undefined;
  if (
    params &&
    typeof params === "object" &&
    "communityListing" in params &&
    typeof params.communityListing === "string" &&
    slugPattern.test(params.communityListing)
  )
    return params.communityListing;
}

export function communityMarketplaceTarget(
  target: OpenTarget,
): OpenTarget | undefined {
  if (
    target.kind !== "plugin" ||
    target.pluginId !== "buzz.community-marketplace" ||
    target.pageId !== "marketplace"
  )
    return;
  const slug = target.params?.slug;
  if (typeof slug !== "string" || !slugPattern.test(slug)) return;
  return {
    version: 1,
    kind: "settings",
    section: "plugins",
    route: { version: 1, params: { communityListing: slug } },
    ...(target.scope !== undefined ? { scope: target.scope } : {}),
  };
}

export type PublisherMarketplaceListing = {
  slug: string;
  name: string;
  tagline: string;
  description: string;
  category: string;
  owner: string;
  artifact: UrlPluginSource;
  logo?: string | undefined;
  demo: string | undefined;
  artwork: string | undefined;
  screenshots?: readonly { url: string; caption: string }[];
};

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

const string = (value: unknown) => (typeof value === "string" ? value : "");

function https(value: unknown) {
  try {
    const url = new URL(string(value));
    return url.protocol === "https:" && !url.username && !url.password
      ? url.href
      : undefined;
  } catch {
    return undefined;
  }
}

export async function loadPublisherCatalog(): Promise<
  PublisherMarketplaceListing[]
> {
  const raw = record(
    JSON.parse(await invoke<string>("plugin_marketplace_catalog")),
  );
  if (raw.schemaVersion !== 1 || !Array.isArray(raw.plugins))
    throw new Error("Invalid plugin catalog");
  const listings = new Map<string, PublisherMarketplaceListing>();
  for (const value of raw.plugins) {
    const item = record(value);
    const slug = string(item.slug);
    const name = string(item.name);
    if (!slugPattern.test(slug) || !name || listings.has(slug)) continue;
    try {
      const { url, sha256 } = record(item.artifact);
      const artifact = parsePluginLinkSource({ id: item.id, url, sha256 });
      if (!("url" in artifact)) continue;
      const demo = record(item.demo);
      const artwork =
        https(record(demo.poster).url) ?? https(record(demo.preview).url);
      const screenshots = new Map<string, { url: string; caption: string }>();
      if (Array.isArray(demo.screenshots)) {
        for (const value of demo.screenshots) {
          const shot = record(value);
          const url = https(shot.url);
          if (url && url !== artwork && !screenshots.has(url)) {
            screenshots.set(url, { url, caption: string(shot.caption) });
          }
        }
      }
      listings.set(slug, {
        slug,
        name,
        tagline: string(item.tagline),
        description: string(item.description),
        category: string(item.category),
        owner: string(record(item.owners).team),
        artifact,
        logo: https(item.logo) ?? https(record(item.logo).url),
        demo: https(record(demo.video).url),
        artwork,
        screenshots: [...screenshots.values()],
      });
    } catch {
      // Only listings with a published, pinned install source are actionable.
    }
  }
  if (raw.plugins.length && !listings.size)
    throw new Error("The catalog has no installable listings");
  return [...listings.values()];
}
