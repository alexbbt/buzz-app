// Self-contained external plugin. No runtime imports, assets or host grants.
export const inject = ["react", "relay", "notifications", "settingsCards"];

export function apply(ctx) {
  const React = ctx.react;
  const h = React.createElement;
  const ui = ctx.reflect.get("ui");
  const notifications = ctx.notifications;
  if (
    typeof notifications.soundSelector !== "function" ||
    typeof notifications.soundNames !== "function" ||
    typeof notifications.previewSound !== "function" ||
    !ui?.Select ||
    !ui.SettingsGroup ||
    !ui.Button
  ) {
    throw new Error(
      "Conversation sounds needs a Buzz build with the notification sound-selector API and shared settings controls.",
    );
  }
  const names = notifications.soundNames();
  const prefix = "local.conversation-sounds.v1:";
  const unsaved = new Map();
  const problems = new Map();
  const listeners = new Set();
  let revision = 0;
  let running = true;
  const changed = () => {
    revision++;
    for (const listener of listeners) listener();
  };
  const subscribe = (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  const keyFor = (viewer, origin, channelId) =>
    prefix + JSON.stringify([viewer, origin, channelId]);
  function read(key) {
    if (unsaved.has(key))
      return { value: unsaved.get(key), error: problems.get(key) };
    try {
      const stored = localStorage.getItem(key);
      return {
        value: names.includes(stored) ? stored : "default",
        error: null,
      };
    } catch {
      return {
        value: "default",
        error:
          "Could not read saved choices on this device. Try reloading saved choices.",
      };
    }
  }
  function save(key, value) {
    unsaved.set(key, value);
    try {
      if (value === "default") localStorage.removeItem(key);
      else localStorage.setItem(key, value);
      unsaved.delete(key);
      problems.delete(key);
    } catch {
      problems.set(
        key,
        "This choice is active for this session, but could not be saved on this device.",
      );
    }
    changed();
  }
  notifications.soundSelector({
    id: "conversation",
    select({ target }) {
      if (!running || target.kind !== "conversation" || !target.scope)
        return undefined;
      const { viewer, communityOrigin } = target.scope;
      // Host delivery owns access, eligibility, mute, Sound and OS permission.
      const value = read(
        keyFor(viewer, communityOrigin, target.channelId),
      ).value;
      return names.includes(value) ? value : undefined;
    },
  });
  ctx.effect(() => {
    const storage = (event) => {
      if (
        event.storageArea === localStorage &&
        (event.key === null || event.key.startsWith(prefix))
      )
        changed();
    };
    window.addEventListener("storage", storage);
    return () => {
      running = false;
      window.removeEventListener("storage", storage);
      listeners.clear();
      unsaved.clear();
      problems.clear();
    };
  });

  function Choices({ owner, active }) {
    React.useSyncExternalStore(subscribe, () => revision);
    const channels = owner.session.channels;
    const list = React.useSyncExternalStore(
      channels.subscribeList,
      channels.list,
    );
    const [selected, setSelected] = React.useState("");
    const stopPreview = React.useRef(() => {});
    const activeNow = active();
    const rows = list.channels.filter(
      (row) =>
        !row.archived &&
        !row.huddle &&
        row.members?.includes(owner.viewer) &&
        row.channelType !== "system",
    );
    const channelId = rows.some((row) => row.id === selected) ? selected : "";
    const key = keyFor(owner.viewer, owner.origin, channelId);
    const choice = read(key);
    const isCurrent = () => {
      const latest = ctx.relay.snapshot();
      return (
        running &&
        active() &&
        latest.viewer === owner.viewer &&
        latest.origin === owner.origin &&
        latest.session === owner.session &&
        !!channelId &&
        latest.session.channels
          .list()
          .channels.some(
            (row) =>
              row.id === channelId &&
              !row.archived &&
              row.members?.includes(owner.viewer),
          )
      );
    };
    React.useEffect(() => {
      stopPreview.current();
      return () => stopPreview.current();
    }, [channelId, activeNow]);
    const preview = (value) => {
      stopPreview.current();
      if (isCurrent() && names.includes(value))
        stopPreview.current = notifications.previewSound(value);
    };
    return h(
      "section",
      { "aria-label": "Conversation sound choices" },
      h("h2", null, "Conversation sounds"),
      h(
        "p",
        null,
        "Choose a conversation in the selected community. Choices are personal to this account on this device; they do not enable additional alerts. Use Buzz’s existing Mute control to mute a conversation.",
      ),
      h(
        ui.SettingsGroup,
        { layout: "rows" },
        h(ui.Select, {
          label: "Conversation",
          variant: "preference",
          value: channelId,
          disabled: !activeNow,
          options: [
            { value: "", label: "Choose a conversation" },
            ...rows
              .map((row) => ({
                value: row.id,
                label:
                  row.name ||
                  (row.channelType === "dm"
                    ? "Direct message"
                    : "Unnamed conversation"),
                description:
                  row.channelType === "dm"
                    ? "Direct message"
                    : row.channelType === "solo"
                      ? "Chat"
                      : "Channel",
              }))
              .sort((a, b) => a.label.localeCompare(b.label)),
          ],
          onValueChange: (value) => {
            stopPreview.current();
            setSelected(value);
          },
        }),
        h(ui.Select, {
          label: "Notification sound",
          variant: "preference",
          value: choice.value,
          disabled: !channelId || !activeNow,
          description:
            "Choose a sound to preview it. Previews respect Buzz’s master notifications and Sound switches.",
          options: [
            { value: "default", label: "Use default" },
            ...names.map((name) => ({ value: name, label: name })),
          ],
          onValueChange: (value) => {
            if (!isCurrent() || (value !== "default" && !names.includes(value)))
              return;
            save(key, value);
            preview(value);
          },
        }),
      ),
      channelId && choice.error
        ? h(
            "div",
            null,
            h("p", { role: "alert" }, choice.error),
            unsaved.has(key) &&
              h(
                ui.Button,
                {
                  onClick: () => {
                    if (isCurrent()) save(key, choice.value);
                  },
                },
                "Retry saving",
              ),
            h(
              ui.Button,
              {
                onClick: () => {
                  if (!isCurrent()) return;
                  stopPreview.current();
                  unsaved.delete(key);
                  problems.delete(key);
                  changed();
                },
              },
              "Reload saved choices",
            ),
          )
        : null,
      !rows.length &&
        h(
          "p",
          { role: "status" },
          "No conversations are available yet. Choose a community with a loaded conversation list.",
        ),
    );
  }
  ctx.settingsCards.register({
    id: "sounds",
    title: "Conversation sounds",
    component: function ConversationSounds({ active = () => true }) {
      const owner = React.useSyncExternalStore(
        ctx.relay.subscribe,
        ctx.relay.snapshot,
      );
      return owner.viewer && owner.origin
        ? h(Choices, {
            key: JSON.stringify([owner.viewer, owner.origin]),
            owner,
            active,
          })
        : h("p", null, "Choose a community to set conversation sounds.");
    },
  });
}
