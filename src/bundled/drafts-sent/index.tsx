import type { PluginModule } from "../../plugins/api";
import type { SidebarSections } from "../../features/channel-navigation/sidebar-sections-service";
import { DraftsCard } from "../../features/drafts-sent/DraftsCard";
import { DraftsSentBadge } from "../../features/drafts-sent/DraftsSentBadge";
import { DraftsSentPage } from "../../features/drafts-sent/DraftsSentPage";
import { FileTextIcon } from "../../shared/design-system/icons";

const page = {
  version: 1,
  kind: "page",
  pluginId: "buzz.drafts-and-sent",
  pageId: "drafts-sent",
} as const;

export const inject = [
  "pages",
  "relay",
  "panels",
  "conversation",
  "navigation",
];

/** Opt-in Drafts & sent page, listed in the Messages sidebar. */
export const apply: PluginModule["apply"] = (ctx) => {
  const { relay, panels, navigation: navigator } = ctx;
  ctx.pages.register({
    id: page.pageId,
    title: "Drafts & sent",
    layout: "workspace",
    primary: true,
    companion: true,
    handlesNavigation: true,
    badge: () => <DraftsSentBadge relay={relay} />,
    component: ({ companion, navigation }) => (
      <DraftsSentPage
        relay={relay}
        navigator={navigator}
        navigation={navigation}
        companion={companion}
        panels={panels}
        extensions={ctx.conversation}
      />
    ),
  });
  const sidebarSections: SidebarSections | undefined =
    ctx.reflect.get("sidebarSections");
  sidebarSections?.registerCard?.({
    id: "drafts",
    title: "Drafts",
    icon: <FileTextIcon size={16} />,
    component: ({ Row, open }) => (
      <DraftsCard relay={relay} page={page} Row={Row} open={open} />
    ),
  });
};
