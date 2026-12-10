import type { ReactNode } from "react";
import styles from "./Settings.module.css";

export function PluginCheckout({
  name,
  id,
  source,
  release,
  children,
}: {
  name: string;
  id: string;
  source: string;
  release?: { label: string; value: string } | undefined;
  children: ReactNode;
}) {
  return (
    <div className={styles.pluginCheckout}>
      <div className="min-w-0">{children}</div>
      <aside
        aria-label="Plugin summary"
        className={styles.pluginCheckoutSummary}
      >
        <h3 className="m-0 text-body font-medium">{name}</h3>
        <dl className={styles.pluginCheckoutMetadata}>
          <div>
            <dt className="text-metadata">Plugin ID</dt>
            <dd>{id}</dd>
          </div>
          <div>
            <dt className="text-metadata">Source</dt>
            <dd>{source}</dd>
          </div>
          {release && (
            <div>
              <dt className="text-metadata">{release.label}</dt>
              <dd>
                <code>{release.value}</code>
              </dd>
            </div>
          )}
        </dl>
      </aside>
    </div>
  );
}
