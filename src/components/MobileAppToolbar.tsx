import React from "react";
import { Compass, MapTrifold, ListBullets, BookmarkSimple } from "@phosphor-icons/react";
import { GemIcon } from "./GemIcon";
import type { Language } from "../app/shared";

export type MobileTab = "discover" | "map" | "gems" | "saved";

interface MobileAppToolbarProps {
  activeTab: MobileTab;
  onSelectTab: (tab: MobileTab) => void;
  savedCount?: number;
  /** True while the map tab shows the map: the tab then offers the list instead. */
  mapShowsList?: boolean;
  lang: Language;
}

export function MobileAppToolbar({
  activeTab,
  onSelectTab,
  savedCount = 0,
  mapShowsList = false,
  lang,
}: MobileAppToolbarProps) {
  // One monoline weight for every state; the active tab is marked by colour and the bar.
  const tabs: Array<{ id: MobileTab; label: string; icon: React.ReactNode }> = [
    {
      id: "discover",
      label: lang === "sv" ? "Upptäck" : "Discover",
      icon: <Compass size={24} />,
    },
    {
      id: "map",
      label: mapShowsList ? (lang === "sv" ? "Lista" : "List") : lang === "sv" ? "Kartan" : "Map",
      icon: mapShowsList ? <ListBullets size={24} /> : <MapTrifold size={24} />,
    },
    {
      id: "gems",
      label: lang === "sv" ? "Pärlor" : "Gems",
      icon: <GemIcon size={24} />,
    },
    {
      id: "saved",
      label: lang === "sv" ? "Sparade" : "Saved",
      icon: <BookmarkSimple size={24} />,
    },
  ];

  return (
    <nav className="mobile-app-toolbar" role="tablist" aria-label={lang === "sv" ? "Huvudnavigering" : "Main Navigation"}>
      {tabs.map((tab) => {
        const isActive = activeTab === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            className={`mobile-toolbar-tab ${isActive ? "is-active" : ""}`}
            data-tab={tab.id}
            data-shows={tab.id === "map" ? (mapShowsList ? "list" : "map") : undefined}
            onClick={() => onSelectTab(tab.id)}
          >
            <div className="mobile-toolbar-icon-wrap" aria-hidden="true">
              {tab.icon}
              {tab.id === "saved" && savedCount > 0 ? (
                <span className="mobile-toolbar-badge">{savedCount}</span>
              ) : null}
            </div>
            <span className="mobile-toolbar-label">{tab.label}</span>
            {isActive ? <div className="mobile-toolbar-active-indicator" /> : null}
          </button>
        );
      })}
    </nav>
  );
}
