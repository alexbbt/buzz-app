// FOUNDATION: One dispatcher; plugin readiness/lifetime remain owned by Cordis.
import { TERMINAL_KEY_EVENT } from "./terminal-key-event";
import { Service, type Context } from "@deepseek-ai/cordis";
import {
  activeModal,
  behindActiveOverlay,
} from "../../shared/design-system/overlayLayer";
import {
  createContributions,
  type Contribution,
} from "../../plugins/contributions";
import {
  foldedEventKey,
  inEditable,
  isBindingList,
  matches,
  mayMatchKey,
  normalizeShortcut,
  type KeyBinding,
  type NormalizedShortcut,
  type Shortcut,
} from "./bindings";
export type { KeyBinding, NormalizedShortcut, Shortcut } from "./bindings";
type HostShortcutDefinition = Shortcut & {
  /** Keyboard-only eligibility; programmatic host actions still use when(). */
  whenKeyboard?: ((event: KeyboardEvent) => boolean) | undefined;
};
export type RegisteredShortcut = Contribution<NormalizedShortcut>;
/** Host-only: a field matches it itself, so it is listed in Settings but never reserved or run. */
export type HostShortcut = NormalizedShortcut &
  Pick<HostShortcutDefinition, "whenKeyboard"> &
  Readonly<{ local: boolean }>;
export type Shortcuts = {
  register(shortcut: Shortcut): void;
  snapshot(): readonly RegisteredShortcut[];
  subscribe(listener: () => void): () => void;
};
/** Device-local user rebinds, keyed by host id or namespaced contribution key. */
export type BindingOverrides = {
  /** A stored override is a nonempty alias list; anything else means the default. */
  resolve(key: string): readonly KeyBinding[] | undefined;
};
declare module "@deepseek-ai/cordis" {
  interface Context {
    shortcuts: Shortcuts;
  }
}

const MODAL = 'dialog[open], [aria-modal="true"]';
/** No modal, an addressable dialog that is its own navigation visit, or any other modal. */
type Modal = false | "visit" | true;
function eligibleIn(
  shortcut: Shortcut,
  editable: boolean,
  modal: Modal,
  keyboardEligible?: () => boolean,
) {
  try {
    return (
      (!editable || shortcut.allowInEditable) &&
      (!modal ||
        shortcut.allowInModal ||
        (modal === "visit" && shortcut.allowInVisit)) &&
      (!shortcut.when || shortcut.when()) &&
      (!keyboardEligible || keyboardEligible())
    );
  } catch (error) {
    console.error(`Shortcut predicate failed: ${shortcut.id}`, error);
    return false;
  }
}
function runShortcut(shortcut: Shortcut) {
  try {
    void Promise.resolve(shortcut.run()).catch((error) =>
      console.error(`Shortcut failed: ${shortcut.id}`, error),
    );
  } catch (error) {
    console.error(`Shortcut failed: ${shortcut.id}`, error);
  }
}
export class ShortcutsService extends Service implements Shortcuts {
  private readonly contributions;
  private readonly hostBindings = new Map<string, HostShortcut>();
  private readonly hostListeners = new Set<() => void>();
  private hostReady: readonly HostShortcut[] = Object.freeze([]);
  constructor(
    ctx: Context,
    host: Window | undefined = typeof window === "undefined"
      ? undefined
      : window,
    overrides?: BindingOverrides,
  ) {
    super(ctx, "shortcuts");
    this.contributions = createContributions<NormalizedShortcut>(ctx);
    const apple = /Mac|iPhone|iPad/.test(host?.navigator.platform ?? "");
    // The effective chord is resolved at match time, so a rebind never requires
    // re-registration and survives plugin disable/enable. Anything that is not
    // a binding list (a malformed store entry, an inherited property under a
    // key such as "constructor") means the default, so dispatch cannot throw.
    const overrideFor = (id: string) => {
      const override = overrides?.resolve(id);
      return isBindingList(override) ? override : undefined;
    };
    // The snapshot is a frozen array, which JavaScriptCore reads slowly by
    // index. Copy it once per change instead of on every keystroke.
    let snapshotSource: readonly RegisteredShortcut[] | undefined;
    let snapshotCopy: readonly RegisteredShortcut[] = [];
    const contributionsNow = () => {
      const source = this.contributions.snapshot();
      if (source !== snapshotSource) {
        snapshotSource = source;
        snapshotCopy = source.slice();
      }
      return snapshotCopy;
    };
    const dispatch = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.keyCode === 229 ||
        event.getModifierState("AltGraph")
      )
        return;
      // Match registered bindings before inspecting the DOM: ordinary typing
      // rarely matches a chord, so avoid full-document modal queries,
      // composedPath scans and contribution sorting on every keystroke.
      const key = foldedEventKey(event);
      const hits = (
        shortcut: NormalizedShortcut,
        override: readonly KeyBinding[] | undefined,
      ) =>
        override
          ? matches(override, event, apple, key)
          : mayMatchKey(shortcut.binding, key) &&
            matches(shortcut.binding, event, apple, key);
      let reserved: HostShortcut | undefined;
      for (const shortcut of this.hostBindings.values()) {
        if (shortcut.local) continue;
        const override = overrideFor(shortcut.id);
        if (!hits(shortcut, override)) continue;
        if (!reserved || override) reserved = shortcut;
        if (override) break;
      }
      let matchingContributions: RegisteredShortcut[] | undefined;
      if (!reserved) {
        for (const shortcut of contributionsNow()) {
          if (hits(shortcut, overrideFor(shortcut.key))) {
            if (!matchingContributions) matchingContributions = [shortcut];
            else matchingContributions.push(shortcut);
          }
        }
        if (!matchingContributions) return;
      }
      const editable = inEditable(event);
      const modal =
        modalOpen() ||
        event
          .composedPath()
          .some((target) => (target as Element).matches?.(MODAL));
      const shortcut = reserved
        ? eligibleIn(
            reserved,
            editable,
            modal,
            () => !reserved.whenKeyboard || reserved.whenKeyboard(event),
          )
          ? reserved
          : undefined
        : matchingContributions
            ?.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
            .find((candidate) => eligibleIn(candidate, editable, modal));
      if (!shortcut) return;
      event.preventDefault();
      if (event.repeat && !shortcut.repeat) return;
      runShortcut(shortcut);
    };
    const modalOpen = (): Modal => {
      if (!host?.document.querySelector(MODAL)) return false;
      // Only the topmost modal can be the current navigation visit, and
      // not while a menu or popover over it holds the interaction.
      const modal = activeModal(host.document);
      return modal?.matches("[data-navigation-visit]") &&
        !behindActiveOverlay(modal)
        ? "visit"
        : true;
    };
    // A non-keyboard request for a host shortcut, such as macOS mouse
    // back/forward: the chord's own eligibility, outside any editable.
    this.runHost = (id: string) => {
      const shortcut = this.hostBindings.get(id);
      if (
        !shortcut ||
        shortcut.local ||
        !eligibleIn(shortcut, false, modalOpen())
      )
        return false;
      runShortcut(shortcut);
      return true;
    };
    // Only xterm needs an early handoff: ordinary editors still handle keys first.
    const terminalKey = (event: Event) =>
      dispatch((event as CustomEvent<KeyboardEvent>).detail);
    ctx.effect(() => {
      host?.addEventListener(TERMINAL_KEY_EVENT, terminalKey);
      host?.addEventListener("keydown", dispatch);
      return () => {
        host?.removeEventListener("keydown", dispatch);
        host?.removeEventListener(TERMINAL_KEY_EVENT, terminalKey);
        this.hostBindings.clear();
        this.publishHost();
      };
    });
  }
  /** Host composition only: runs a host shortcut if it is eligible now. */
  readonly runHost: (id: string) => boolean;
  snapshot = () => this.contributions.snapshot();
  subscribe = (listener: () => void) => this.contributions.subscribe(listener);
  register(shortcut: Shortcut) {
    this.contributions.register(this.ctx, normalizeShortcut(shortcut));
  }
  /** Host composition only; not part of the injected plugin contract. */
  registerHost(shortcut: HostShortcutDefinition, { local = false } = {}) {
    const entry: HostShortcut = Object.freeze({
      ...normalizeShortcut(shortcut),
      local,
      whenKeyboard: shortcut.whenKeyboard,
    });
    if (this.hostBindings.has(entry.id))
      throw new Error(`Host shortcut already registered: ${entry.id}`);
    this.hostBindings.set(entry.id, entry);
    this.publishHost();
    return () => {
      if (this.hostBindings.get(entry.id) !== entry) return;
      this.hostBindings.delete(entry.id);
      this.publishHost();
    };
  }
  /** Host-only read path for Settings; plugins keep seeing only contributions. */
  hostSnapshot = () => this.hostReady;
  hostSubscribe = (listener: () => void) => {
    this.hostListeners.add(listener);
    return () => {
      this.hostListeners.delete(listener);
    };
  };
  private publishHost() {
    this.hostReady = Object.freeze([...this.hostBindings.values()]);
    for (const listener of this.hostListeners) listener();
  }
}
