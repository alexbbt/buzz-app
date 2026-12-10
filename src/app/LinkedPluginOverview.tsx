import { useRef, useState } from "react";
import {
  publisherCatalogEnabled,
  publisherCatalogName,
} from "../features/marketplace/publisher-catalog";
import type { UrlPluginSource } from "../features/navigation/targets";
import type { PluginManager } from "../plugins/manager";
import type { ConfigurationState } from "../plugins/types";
import { PuzzleIcon } from "../shared/design-system/icons";
import { behindModal } from "../shared/design-system/overlayLayer";
import { Button } from "../shared/design-system/ui/Button";
import { Dialog } from "../shared/design-system/ui/Dialog";
import { LoadingRegion } from "../shared/design-system/ui/LoadingRegion";
import { UrlPluginInstallReview } from "./ManagedPlugins";
import { PluginDetailHeader } from "./PluginDetailHeader";
import {
  PublisherMarketplace,
  usePublisherCatalog,
} from "./PublisherMarketplace";
import styles from "./Settings.module.css";

export function LinkedPluginOverview({
  source,
  plugins,
  configuration,
  container,
  holdReview,
  onClose,
  onManage,
}: {
  source: UrlPluginSource;
  plugins: PluginManager;
  configuration: ConfigurationState;
  container: HTMLElement;
  holdReview: () => () => void;
  onClose: () => void;
  onManage: (id: string) => void;
}) {
  const data = usePublisherCatalog(publisherCatalogEnabled);
  const [review, setReview] = useState(false);
  const content = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const catalog =
    configuration.status === "ready" ? configuration.catalog : undefined;
  const loading =
    configuration.status === "loading" ||
    (publisherCatalogEnabled && !data.listings && !data.unavailable);
  const installed = catalog?.plugins.find(
    ({ manifest }) => manifest.id === source.id,
  );
  const installedSource = installed?.updateSource;
  const current =
    installedSource &&
    "url" in installedSource &&
    installedSource.url === source.url &&
    installedSource.sha256 === source.sha256;
  // A publisher can describe an older release at the same content-addressed
  // location. Checkout still uses the link's original URL and digest.
  const listing = data.listings?.find(
    ({ artifact }) =>
      artifact.id === source.id &&
      (artifact.sha256 === source.sha256
        ? artifact.url === source.url
        : artifact.url.includes(artifact.sha256) &&
          artifact.url.replace(artifact.sha256, source.sha256) === source.url),
  );
  const action = (
    <Button
      variant="prominent"
      size="sm"
      disabled={!catalog || (!current && !plugins.imports)}
      onClick={(event) => {
        if (current) {
          onManage(source.id);
          return;
        }
        opener.current = event.currentTarget;
        setReview(true);
      }}
    >
      {current ? "Manage" : installed ? "Update" : "Install"}
    </Button>
  );
  return (
    <Dialog
      open
      title="Plugin details"
      placement="inline"
      size="wide"
      chromeSpacing="padded"
      container={container}
      visit
      initialFocus={content}
      onEscape={() => behindModal(content.current)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <div
        ref={content}
        className={`grid gap-4 outline-none ${styles.linkedPluginOverview}`}
        tabIndex={-1}
      >
        {loading ? (
          <LoadingRegion
            pending
            label="Loading plugin details…"
            statusVisibility="screen-reader"
          >
            <div className="grid gap-4" aria-hidden="true">
              <div className={styles.publisherProductHero} data-media="">
                <div className="grid content-start gap-4">
                  <div className={styles.pluginAsideIdentity}>
                    <span className={styles.publisherPluginIcon} />
                    <span
                      className={`${styles.publisherSkeletonBlock} h-5 w-3/4`}
                    />
                    <span
                      className={`${styles.publisherSkeletonBlock} h-4 w-5/6`}
                    />
                  </div>
                  <span
                    className={`${styles.publisherSkeletonBlock} h-8 w-20`}
                    data-action=""
                  />
                </div>
                <span
                  className={`${styles.publisherSkeletonBlock} aspect-video`}
                />
              </div>
              <div className="grid gap-2">
                <span
                  className={`${styles.publisherSkeletonBlock} h-4 w-1/3`}
                />
                <span
                  className={`${styles.publisherSkeletonBlock} h-4 w-full`}
                />
                <span
                  className={`${styles.publisherSkeletonBlock} h-4 w-5/6`}
                />
              </div>
            </div>
          </LoadingRegion>
        ) : listing && catalog ? (
          <PublisherMarketplace
            data={data}
            slug={listing.slug}
            catalog={catalog}
            product
            productAction={action}
            onOpen={() => onClose()}
            onInstall={() => setReview(true)}
            onManage={onManage}
          />
        ) : (
          <>
            <PluginDetailHeader
              name={installed?.manifest.name ?? source.id}
              icon={<PuzzleIcon size={24} />}
            />
            <p className="m-0 break-all text-body-sm text-secondary">
              {source.url}
            </p>
            {data.unavailable && (
              <div className="flex flex-wrap items-center gap-2">
                <p className="m-0 text-body-sm text-secondary" role="status">
                  Couldn’t load the Marketplace catalog.
                </p>
                <Button variant="subtle" size="sm" onClick={data.retryCatalog}>
                  Retry
                </Button>
              </div>
            )}
            {!plugins.imports && (
              <p role="status">
                Plugin installation is available in the Buzz app.
              </p>
            )}
            <div>{action}</div>
          </>
        )}
      </div>
      {review && catalog && (
        <UrlPluginInstallReview
          plugins={plugins}
          catalog={catalog}
          busy={plugins.snapshot().busy}
          source={source}
          requester={listing ? publisherCatalogName : "A link"}
          holdReview={holdReview}
          productDialog={container}
          returnFocus={() =>
            opener.current?.isConnected ? opener.current : content.current
          }
          onOpenInstalled={onManage}
          onClose={() => setReview(false)}
        />
      )}
    </Dialog>
  );
}
