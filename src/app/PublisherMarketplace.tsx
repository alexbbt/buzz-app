import { PuzzleIcon } from "../shared/design-system/icons";
import { PluginDetailHeader } from "./PluginDetailHeader";
import settingsStyles from "./Settings.module.css";
import { useEffect, useId, useState, type ReactNode } from "react";
import {
  loadPublisherCatalog,
  publisherCatalogName,
  type PublisherMarketplaceListing,
} from "../features/marketplace/publisher-catalog";
import type { UrlPluginSource } from "../features/navigation/targets";
import type { Catalog } from "../plugins/types";
import { Button } from "../shared/design-system/ui/Button";
import { InlineHeader } from "../shared/design-system/ui/Header";
import { PreferenceRow } from "../shared/design-system/ui/PreferenceRow";
import { SettingsGroup } from "../shared/design-system/ui/SettingsGroup";
import { MarketplaceDemo } from "./MarketplaceDemo";
import { PluginReadme } from "./PluginReadme";

type Listings = Awaited<ReturnType<typeof loadPublisherCatalog>>;
const CATALOG_TIMEOUT_MS = 8_000;
let lastListings: Listings | null = null;
let catalogRequest: Promise<Listings> | undefined;

function requestPublisherCatalog() {
  if (catalogRequest) return catalogRequest;
  let deadline: number;
  const timedOut = new Promise<never>((_, reject) => {
    deadline = window.setTimeout(
      () => reject(new Error("Marketplace catalog timed out")),
      CATALOG_TIMEOUT_MS,
    );
  });
  catalogRequest = Promise.race([loadPublisherCatalog(), timedOut])
    .then((listings) => {
      lastListings = listings;
      return listings;
    })
    .finally(() => {
      window.clearTimeout(deadline);
      catalogRequest = undefined;
    });
  return catalogRequest;
}

function PublisherPluginIcon({
  logo,
}: Pick<PublisherMarketplaceListing, "logo">) {
  return (
    <span className={settingsStyles.publisherPluginIcon} aria-hidden="true">
      <PuzzleIcon size={20} />
      {logo && (
        <img
          key={logo}
          src={logo}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={(event) => {
            event.currentTarget.hidden = true;
          }}
        />
      )}
    </span>
  );
}

export function usePublisherCatalog(enabled: boolean) {
  const [listings, setListings] = useState<Listings | null>(() =>
    enabled ? lastListings : null,
  );
  const [unavailable, setUnavailable] = useState(false);
  const [retry, setRetry] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: Retry starts a new catalog request.
  useEffect(() => {
    if (!enabled) return;
    if (lastListings) setListings(lastListings);
    let live = true;
    let pending = false;
    const refresh = async () => {
      if (pending) return;
      pending = true;
      try {
        const result = await requestPublisherCatalog();
        if (live) {
          setListings(result);
          setUnavailable(false);
        }
      } catch {
        if (live) {
          setUnavailable(true);
        }
      } finally {
        pending = false;
      }
    };
    void refresh();
    const onReturn = () => {
      if (!document.hidden) void refresh();
    };
    const timer = window.setInterval(onReturn, 15 * 60_000);
    document.addEventListener("visibilitychange", onReturn);
    window.addEventListener("focus", onReturn);
    return () => {
      live = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onReturn);
      window.removeEventListener("focus", onReturn);
    };
  }, [enabled, retry]);

  return {
    listings,
    unavailable,
    retryCatalog: () => {
      setUnavailable(false);
      setRetry((key) => key + 1);
    },
  };
}

export function PublisherMarketplace({
  data,
  slug,
  catalog,
  query = "",
  onOpen,
  onInstall,
  onManage,
  product = false,
  productAction,
}: {
  data: ReturnType<typeof usePublisherCatalog>;
  slug: string | null;
  catalog: Catalog;
  query?: string;
  onOpen(slug: string | null, trigger?: HTMLElement): void;
  onInstall(slug: string, source: UrlPluginSource): void;
  onManage(id: string): void;
  product?: boolean;
  productAction?: ReactNode;
}) {
  const { listings, unavailable, retryCatalog } = data;
  const item = slug
    ? listings?.find((listing) => listing.slug === slug)
    : undefined;
  const titleId = useId();
  const installedIds = new Set(
    catalog.plugins.map(({ manifest }) => manifest.id),
  );
  const pluginAction = (
    listing: PublisherMarketplaceListing,
    inline = false,
  ) => {
    const installed = installedIds.has(listing.artifact.id);
    const label = installed ? "Manage" : "Install";
    return (
      <Button
        size="sm"
        variant={inline || installed ? "subtle" : "prominent"}
        aria-label={inline ? `${label} ${listing.name}` : undefined}
        onClick={(event) => {
          if (installed) onManage(listing.artifact.id);
          else if (inline) onOpen(listing.slug, event.currentTarget);
          else onInstall(listing.slug, listing.artifact);
        }}
      >
        {label}
      </Button>
    );
  };

  if (!listings)
    return (
      <section aria-labelledby={titleId} className="flex flex-col gap-3">
        <InlineHeader id={titleId} level={2} title={publisherCatalogName} />
        <p role="status">
          {unavailable
            ? "Couldn’t load this catalog. Check your connection and try again."
            : "Loading plugins…"}
        </p>
        {unavailable && <Button onClick={retryCatalog}>Retry</Button>}
      </section>
    );

  if (slug) {
    return (
      <section aria-labelledby={titleId} className="flex flex-col gap-4">
        {!product && (
          <Button variant="subtle" onClick={() => onOpen(null)}>
            Back to {publisherCatalogName}
          </Button>
        )}
        {item ? (
          <>
            <div
              className={settingsStyles.publisherProductHero}
              data-media={item.artwork || item.demo ? "" : undefined}
            >
              <div className="grid content-start gap-4">
                <PluginDetailHeader
                  id={titleId}
                  name={item.name}
                  description={item.tagline}
                  icon={<PublisherPluginIcon logo={item.logo} />}
                  provenance={
                    <span className={settingsStyles.pluginInstallBadge}>
                      {item.owner || publisherCatalogName}
                    </span>
                  }
                />
                <div>{productAction ?? pluginAction(item)}</div>
              </div>
              <MarketplaceDemo key={item.slug} listing={item} />
            </div>
            {item.description && <PluginReadme text={item.description} />}
            {!!item.screenshots?.length && (
              <section aria-label="Screenshots" className="grid gap-3">
                <InlineHeader level={3} title="Screenshots" />
                <div className={settingsStyles.publisherScreenshots}>
                  {item.screenshots.map(({ url, caption }, index) => (
                    <figure key={url} className="m-0 grid gap-1 content-start">
                      <MarketplaceDemo
                        listing={{ ...item, artwork: url, demo: undefined }}
                        title={
                          caption || `${item.name} screenshot ${index + 1}`
                        }
                      />
                      {caption && (
                        <figcaption className="text-caption text-secondary">
                          {caption}
                        </figcaption>
                      )}
                    </figure>
                  ))}
                </div>
              </section>
            )}
          </>
        ) : (
          <p id={titleId} role="status">
            This listing is absent from the current catalog.
          </p>
        )}
      </section>
    );
  }

  const words = query.trim().toLowerCase().split(/\s+/);
  const results = listings.filter((item) => {
    const text = [item.name, item.tagline, item.owner, item.category]
      .join(" ")
      .toLowerCase();
    return words.every((word) => text.includes(word));
  });
  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-3">
      <InlineHeader id={titleId} level={2} title={publisherCatalogName} />
      {results.length ? (
        <SettingsGroup>
          {results.map((item) => (
            <div className={settingsStyles.publisherPluginRow} key={item.slug}>
              <PreferenceRow
                title={item.name}
                subtitle={
                  item.tagline && (
                    <span className="line-clamp-2">{item.tagline}</span>
                  )
                }
                trailing={
                  item.owner ? (
                    <span className={settingsStyles.publisherPluginOwner}>
                      {item.owner}
                    </span>
                  ) : undefined
                }
                aria-label={`View ${item.name} listing`}
                aria-description={
                  [item.tagline, item.owner].filter(Boolean).join(". ") ||
                  undefined
                }
                icon={<PublisherPluginIcon logo={item.logo} />}
                onClick={(event) => onOpen(item.slug, event.currentTarget)}
              />
              <div className={settingsStyles.publisherPluginActions}>
                {item.demo && <MarketplaceDemo listing={item} compact />}
                {pluginAction(item, true)}
              </div>
            </div>
          ))}
        </SettingsGroup>
      ) : (
        <p role="status">No plugins match in this catalog.</p>
      )}
    </section>
  );
}
