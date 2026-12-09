import { PlayFilledIcon } from "../shared/design-system/icons";
import { PluginDetailHeader } from "./PluginDetailHeader";
import settingsStyles from "./Settings.module.css";
import { usePanelTabTitle } from "../features/panels/PanelWorkspace";
import { useEffect, useId, useState } from "react";
import {
  loadPublisherCatalog,
  publisherCatalogName,
} from "../features/marketplace/publisher-catalog";
import type { UrlPluginSource } from "../features/navigation/targets";
import type { Catalog } from "../plugins/types";
import { Button } from "../shared/design-system/ui/Button";
import { InlineHeader } from "../shared/design-system/ui/Header";
import { styles } from "../bundled/community-marketplace/styles";
import { MarketplaceDemo } from "./MarketplaceDemo";
import { PluginReadme } from "./PluginReadme";

type Listings = Awaited<ReturnType<typeof loadPublisherCatalog>>;

export function usePublisherCatalog(enabled: boolean) {
  const [listings, setListings] = useState<Listings | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [retry, setRetry] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: Retry starts a new catalog request.
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    let pending = false;
    const refresh = async () => {
      if (pending) return;
      pending = true;
      try {
        const result = await loadPublisherCatalog();
        if (live) {
          setListings(result);
          setUnavailable(false);
        }
      } catch {
        if (live) {
          setListings(null);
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
  tabbed = false,
}: {
  data: ReturnType<typeof usePublisherCatalog>;
  slug: string | null;
  catalog: Catalog;
  query?: string;
  onOpen(slug: string | null, label?: string): void;
  onInstall(slug: string, source: UrlPluginSource): void;
  onManage(id: string): void;
  tabbed?: boolean;
}) {
  const { listings, unavailable, retryCatalog } = data;
  const item = slug
    ? listings?.find((listing) => listing.slug === slug)
    : undefined;
  usePanelTabTitle(item?.name ?? publisherCatalogName);
  const titleId = useId();

  if (unavailable || !listings)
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
    const installed =
      item &&
      catalog.plugins.some(({ manifest }) => manifest.id === item.artifact.id);
    return (
      <section aria-labelledby={titleId} className="flex flex-col gap-4">
        {!tabbed && (
          <Button variant="subtle" onClick={() => onOpen(null)}>
            Back to {publisherCatalogName}
          </Button>
        )}
        <PluginDetailHeader
          id={titleId}
          name={item?.name ?? "Plugin unavailable"}
          description={item?.tagline}
          provenance={
            item && (
              <span className={settingsStyles.pluginInstallBadge}>
                {item.owner || publisherCatalogName}
              </span>
            )
          }
        />
        {item ? (
          <>
            <div className="flex flex-col gap-2">
              {installed ? (
                <Button size="sm" onClick={() => onManage(item.artifact.id)}>
                  Manage
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="prominent"
                  onClick={() => onInstall(item.slug, item.artifact)}
                >
                  Install
                </Button>
              )}
            </div>
            <MarketplaceDemo key={item.slug} listing={item} />
            {item.description && <PluginReadme text={item.description} />}
          </>
        ) : (
          <p role="status">This listing is absent from the current catalog.</p>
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
        <div className="bm-grid">
          <style>{styles}</style>
          {results.map((item) => (
            <div className="bm-card" key={item.slug}>
              <div className="bm-media relative" aria-hidden="true">
                <div
                  className="bm-art"
                  style={{
                    background:
                      "var(--art-plugin-productivity-gradient, var(--surface-inverse))",
                  }}
                >
                  <span>{item.name.slice(0, 2).toUpperCase()}</span>
                </div>
                {item.artwork && (
                  <img
                    key={item.artwork}
                    src={item.artwork}
                    alt=""
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    onError={(event) => {
                      event.currentTarget.hidden = true;
                    }}
                  />
                )}
                {item.demo && (
                  <span
                    className={`absolute bottom-2 right-2 z-10 rounded-full p-2 ${settingsStyles.pluginDemoPlay}`}
                  >
                    <PlayFilledIcon size={14} />
                  </span>
                )}
              </div>
              <div className="bm-card-body">
                <button
                  type="button"
                  className="bm-card-open"
                  aria-label={`View ${item.name} listing`}
                  aria-description={item.demo ? "Video demo" : undefined}
                  onClick={() => onOpen(item.slug, item.name)}
                >
                  <span className="bm-card-name">{item.name}</span>
                </button>
                <span className="bm-card-tagline">{item.tagline}</span>
                {item.owner && (
                  <span className="bm-card-installs">by {item.owner}</span>
                )}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p role="status">No plugins match in this catalog.</p>
      )}
    </section>
  );
}
