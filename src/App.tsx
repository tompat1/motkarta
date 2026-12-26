"use client";

import { firstAvailablePhoto } from "../lib/photo-loading";

import {
  Fragment,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { OnboardingModal } from "./components/OnboardingModal";
import { AdminReviewPanel, isAdminRoutePath, readStoredAdminToken, type AdminSessionStatus } from "./admin/AdminReviewPanel";
import { ConciergeAnswerView } from "./components/ConciergeAnswerView";
import { ConciergeDockPositionIcon } from "./components/ConciergeDockIcons";
import { ConciergeProgressIndicator, useConciergeProgressStep } from "./components/ConciergeProgressIndicator";
import { ConciergeSuperpowerModal } from "./components/ConciergeSuperpowerModal";
import { CuratedSourcesPanel } from "./components/CuratedSourcesPanel";
import { ExternalMapLinks } from "./components/ExternalMapLinks";
import { FoodMap } from "./components/FoodMap";
import { PlaceResultList } from "./components/PlaceResultList";
import { filterRankedPlacesByBounds, type MapBounds } from "./app/map-bounds";
import { buildConciergeQuerySuccess, conciergeModeLabel } from "./app/concierge-client";
import {
  DEFAULT_CONCIERGE_DOCK_SIZES,
  isConciergeDockPosition,
  readConciergeDockSizes,
  resizeConciergeDockFromKeyboard,
  resizeConciergeDockFromPointer,
  type ConciergeDockPosition,
} from "./app/concierge-dock";
import {
  getActiveFilterLabels,
  shouldPromptFilterReset,
  type ActiveFilterSnapshot,
} from "./app/concierge-filter-guard";
import { SyncDevicesModal } from "./components/SyncDevicesModal";
import { SiteUtilities } from "./components/SiteUtilities";
import { parseSyncDirectPlaces } from "./app/sync-utils";
import { LazyPlaceMediaDrawer } from "./components/LazyPlaceMediaDrawer";
import { VerificationBar } from "./components/VerificationBar";
import { CmsProvider, useCms, CmsEditFlag, CmsImageEditFlag, CmsFooterControls } from "./app/cms";
import { matchesEstablishmentFilter, matchesSearchQuery, findDuplicatePlace } from "./app/place-filtering";
import { compareFreshNewest, freshPickKey, freshReasonLabel, rankFreshPicks } from "../lib/fresh-picks";
import { sanitizeAndAugmentPlaces } from "./app/place-sanitization";
import { requestPosition, locationFailureMessage } from "./app/geolocation";
import {
  DISTANCE_INTENT_REGEX,
  INITIAL_CURATED_SOURCES,
  getPopularConciergePrompts,
  SEARCH_CUISINE_SUGGESTIONS,
  STOCKHOLM_REGION_OPTIONS,
  allCuisines,
  comparePlaces,
  cuisineLabel,
  cuisineOptionsFromPlaces,
  cuisineParts,
  distanceFromPoint,
  filterPlacesByRankingMode,
  formatDistance,
  formatUpdatedDate,
  hasCoordinates,
  kindFilterLabel,
  listContextLabel,
  logConciergeQuery,
  modeLabel,
  modeScore,
  preferencesFromQuery,
  recommendationImpressionLimit,
  rounded,
  sortModeLabel,
  sortModesForKind,
  stockholmCenter,
  translations,
  visibleModes,
  visibleEstablishmentTypes,
  type CuratedSource,
  type CuisineFilter,
  type EstablishmentFilter,
  type Language,
  type Mode,
  type SortMode,
  type SuperpowerMode,
} from "./app/shared";
import {
  getRecommendationAnonymousUserId,
  getRecommendationSessionId,
  recommendationKindContext,
  recommendationRankingModeContext,
  recommendationSortModeContext,
  safeRandomId,
  MAX_RECOMMENDATION_EVENTS_PER_BATCH,
  RECOMMENDATION_SCORER_VERSION,
  queryLengthBucket,
  recommendationResultSetSignature,
  buildRecommendationEventIdempotencyKey,
  recommendationCuisineContext,
  recommendationModeForContext,
  type QueryContext,
  type RecommendationEventDraft,
} from "./ml/recommendationInstrumentation";
import { MerchPanel } from "./components/MerchPanel";
import { PreloaderModal } from "./components/PreloaderModal";
import {
  Bread,
  BookmarkSimple,
  Camera,
  Certificate,
  Check,
  Clock,
  CaretUp,
  ChatTeardropText,
  CaretDown,
  CircleNotch,
  Coffee,
  Compass,
  ForkKnife,
  Image,
  MapTrifold,
  MagnifyingGlass,
  Plus,
  PlusCircle,
  Scales,
  Scroll,
  ShieldCheck,
  SignOut,
  ShoppingBag,
  ShoppingCart,
  Shuffle,
  Sliders,
  Sparkle,
  Star,
  Faders,
  ListDashes,
  X,
  PawPrint,
  WifiHigh,
  Lightning,
  Wine,
  Martini,
  BeerStein,
  DeviceMobile,
  QrCode,
  ArrowRight,
  ArrowSquareOut,
  ArrowUp,
  Globe,
  Info,
  CurrencyCircleDollar,
  ThumbsUp,
  ThumbsDown,
} from "@phosphor-icons/react";
import { parseConciergeAnswer } from "../lib/concierge-parser";
import { retrieveAndSynthesize } from "../lib/concierge/response";
import type { ConciergeCard, ConciergeResponse } from "../lib/concierge/contracts";
import { resolveConciergeMapPlace } from "../lib/concierge/map-identity";
import { normalize } from "../lib/concierge/facts";
import { CartDrawer } from "./components/CartDrawer";
import {
  MobileFilterBottomSheet,
} from "./components/MobileFilterBottomSheet";
import { MobileRankControlSheet, type RankSheetType } from "./components/MobileRankControlSheet";
import { PlaceDetailSheet } from "./components/PlaceDetailSheet";
import { FreshPicksPanel } from "./components/FreshPicks";
import { PlaceFeedbackModal } from "./components/PlaceFeedbackModal";
import { getStoredLikedPlaceIds } from "../lib/place-feedback";
import { UserPhotoUploadModal } from "./components/UserPhotoUploadModal";
import { MobilePlaceCardList } from "./components/MobilePlaceCardList";
import { MobileAppToolbar, type MobileTab } from "./components/MobileAppToolbar";
import { MobilePlaceSlideUp } from "./components/MobilePlaceSlideUp";
import { MotkartaScoreWidget } from "./components/MotkartaScoreWidget";
import { SpecialtyCoffeeIcon } from "./components/SpecialtyCoffeeIcon";
import { heroImageStyle } from "../lib/photo-hero-frame";
import {
  addUserReview,
  addUserPhoto,
  fetchPlacePhotos,
  type PlacePhoto,
  DUMMY_PLACE_IMAGE_URL,
} from "../lib/lazy-media";
import {
  type PlaceInput,
  type ScoredPlace,
  scorePlace,
} from "../lib/scoring";
import { catalogDebugLoading, catalogDebugUnavailable } from "../lib/catalog-debug.ts";
import type { CatalogDebug } from "../lib/catalog-debug.ts";
import { fetchPlacesPayload, type DataSource } from "../lib/place-payload";
import { CatalogDebugChip } from "./components/CatalogDebugChip";
import { filterPublishedPlaces } from "../lib/place-visibility";
import { curatedAttributeTags, openingHoursFact, priceFact, wifiFact } from "./app/place-card-facts";
import {
  formatTransitDistance,
  formatTransitModesLabel,
  getNearestTransit,
  primaryTransitModeStyle,
  type SelectedTransitStation,
} from "./app/transit-format";
import slTransitData from "../data/stockholm-transit-stations.json";
import { barFeatureFor, matchesBarFeature } from "./app/bar-filters";
import { getPlaceVerifiedSources, type VerifiedSourceInfo } from "./app/verified-sources";
import { VerifiedSourceBadgeList } from "./components/VerifiedSourceBadge";
import {
  getSeasonalHeroImage,
  getSeasonalTheme,
  getStockholmSeason,
  isEditorialFeaturePhotoUrl,
  selectHeroFeaturePhotos,
  selectSeasonalVenues,
} from "../lib/seasonal-editorial.ts";

const DESKTOP_HERO_STORIES = [
  {
    id: 39957690,
    kind: "Specialty coffee",
    area: "Kungsholmen",
    name: "Gast",
    imageUrl:
      "https://images.squarespace-cdn.com/content/v1/5faed46a7a45fa2d872db5ae/512f5511-3b0f-492b-b7fd-b2c1f7771ff1/Gast-Marta-Vargas-6938-VSCO.jpeg",
    credit: "Official Website (gastcafe.se)",
  },
  {
    id: 337511044,
    kind: "Bakery",
    area: "Södermalm",
    name: "Söderbergs bageri",
    imageUrl:
      "https://www.soderbergsbageri.se/assets/soderbergsbageri/img/Butiken/bakverk-soderbergs-bageri-cedergrensvagen.webp",
    credit: "Official Website (soderbergsbageri.se)",
  },
  {
    id: 1053351911,
    kind: "Restaurant",
    area: "Norrort",
    name: "Gamla Orangeriet",
    imageUrl: "https://gamlaorangeriet.se/wp-content/uploads/2025/09/IMG_6017-scaled.jpg",
    credit: "Official Website (gamlaorangeriet.se)",
  },
] as const;

function AppContent({
  lang,
  handleSetLang,
}: {
  lang: Language;
  handleSetLang: (newLang: Language) => void;
}) {
  const [places, setPlaces] = useState<PlaceInput[]>([]);
  const [dataSource, setDataSource] = useState<DataSource>("loading");
  const [catalogDebug, setCatalogDebug] = useState<CatalogDebug>(catalogDebugLoading());
  const [mode, setMode] = useState<Mode>("All recommendations");
  const [sortMode, setSortMode] = useState<SortMode>("Motkarta score");
  const [randomSeed, setRandomSeed] = useState(1);
  const [kind, setKind] = useState<EstablishmentFilter>("All places");
  const [cuisine, setCuisine] = useState<CuisineFilter>(allCuisines);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<number | null>(null);
  const [isMapCardMinimized, setIsMapCardMinimized] = useState(false);
  const [isMapCardClosed, setIsMapCardClosed] = useState(false);
  const [isUserPhotoUploadOpen, setIsUserPhotoUploadOpen] = useState(false);
  const [mapFocusRequest, setMapFocusRequest] = useState<{ id: number; timestamp: number } | null>(null);
  const [mapViewportCount, setMapViewportCount] = useState<number | null>(null);
  const [mapViewportBounds, setMapViewportBounds] = useState<MapBounds | null>(null);
  const [placeAddedToast, setPlaceAddedToast] = useState<{
    placeName: string;
    area: string;
  } | null>(null);
  const placeAddedToastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(placeAddedToastTimer.current), []);

  const [mobileViewMode, setMobileViewMode] = useState<"map" | "list">("map");
  const pendingScrollToMapOnUnlockRef = useRef(false);
  const [isMobileBottomSheetHidden, setIsMobileBottomSheetHidden] = useState(false);
  const [isContributeFabOpen, setIsContributeFabOpen] = useState(false);
  const sheetTouchStartY = useRef<number | null>(null);
  const sheetTouchStartX = useRef<number | null>(null);
  const workspaceRef = useRef<HTMLElement | null>(null);
  // Mobile: the search + pills bar floats over the map and stays pinned under the top bar.
  // Once the map has scrolled out from under it, give the bar a solid background.
  const [controlsOverContent, setControlsOverContent] = useState(false);
  useEffect(() => {
    const workspace = workspaceRef.current;
    if (!workspace || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      ([entry]) => setControlsOverContent(!entry.isIntersecting && entry.boundingClientRect.top < 0),
      { rootMargin: "-152px 0px 0px 0px", threshold: 0 },
    );
    observer.observe(workspace);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const mobileViewport = window.matchMedia("(max-width: 768px)");
    const resetDesktopView = () => {
      if (!mobileViewport.matches) setMobileViewMode("map");
    };
    mobileViewport.addEventListener("change", resetDesktopView);
    return () => mobileViewport.removeEventListener("change", resetDesktopView);
  }, []);

  useEffect(() => {
    if (mobileViewMode !== "list" || !window.matchMedia("(max-width: 768px)").matches) return;

    const root = document.documentElement;
    const body = document.body;
    const scrollY = window.scrollY;
    const previousRootOverflow = root.style.overflow;
    const previousBodyStyles = {
      overflow: body.style.overflow,
      position: body.style.position,
      top: body.style.top,
      left: body.style.left,
      right: body.style.right,
      width: body.style.width,
    };

    root.classList.add("is-mobile-list-open");
    body.classList.add("is-mobile-list-open");
    root.style.overflow = "hidden";
    body.style.overflow = "hidden";
    body.style.position = "fixed";
    body.style.top = `-${scrollY}px`;
    body.style.left = "0";
    body.style.right = "0";
    body.style.width = "100%";

    return () => {
      root.classList.remove("is-mobile-list-open");
      body.classList.remove("is-mobile-list-open");
      root.style.overflow = previousRootOverflow;
      body.style.overflow = previousBodyStyles.overflow;
      body.style.position = previousBodyStyles.position;
      body.style.top = previousBodyStyles.top;
      body.style.left = previousBodyStyles.left;
      body.style.right = previousBodyStyles.right;
      body.style.width = previousBodyStyles.width;
      if (pendingScrollToMapOnUnlockRef.current) {
        pendingScrollToMapOnUnlockRef.current = false;
        window.scrollTo({ top: 0, behavior: "auto" });
        window.requestAnimationFrame(() => {
          window.dispatchEvent(new Event("resize"));
        });
      } else {
        window.scrollTo({ top: scrollY, behavior: "auto" });
      }
    };
  }, [mobileViewMode]);

  const toggleMobileView = () => {
    setIsMobileBottomSheetHidden(false);
    if (mobileViewMode === "list") {
      pendingScrollToMapOnUnlockRef.current = true;
      setMobileTab("map");
      setMobileViewMode("map");
    } else {
      setConciergeAnswerCollapsed(true);
      setMobileViewMode("list");
    }
  };
  const [isFilterSheetOpen, setIsFilterSheetOpen] = useState(false);
  const [contactRequest, setContactRequest] = useState(0);
  const [mobileRankSheet, setMobileRankSheet] = useState<RankSheetType>(null);
  const [isPlaceDetailOpen, setIsPlaceDetailOpen] = useState(false);
  const [mapCardFeedbackType, setMapCardFeedbackType] = useState<"up" | "down" | null>(null);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [seasonalFilterActive, setSeasonalFilterActive] = useState(false);
  const [selectedSourceFilter, setSelectedSourceFilter] = useState<VerifiedSourceInfo | null>(null);
  const [listScope, setListScope] = useState<"map" | "all">("map");
  // Bumped when the visitor picks "All matches", so the map shows the same set as the list.
  const [mapFitAllRequest, setMapFitAllRequest] = useState(0);
  const chooseListScope = useCallback((scope: "map" | "all") => {
    setListScope(scope);
    if (scope === "all") setMapFitAllRequest(Date.now());
  }, []);
  const [activeDesktopNav, setActiveDesktopNav] = useState<"discover" | "map" | "saved" | "sources">("discover");

  useEffect(() => {
    const handleScroll = () => {
      if (kind === "Saved") return;
      const sourcesElement = document.getElementById("sources");
      if (sourcesElement) {
        const sourcesRect = sourcesElement.getBoundingClientRect();
        if (sourcesRect.top <= 220 && sourcesRect.bottom >= 100) {
          setActiveDesktopNav("sources");
          return;
        }
      }
      const mapElement = document.getElementById("map");
      if (!mapElement) return;
      const rect = mapElement.getBoundingClientRect();
      if (rect.top <= 140) {
        setActiveDesktopNav("map");
      } else {
        setActiveDesktopNav("discover");
      }
    };
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, [kind]);

  const currentDesktopNav = kind === "Saved" ? "saved" : activeDesktopNav;
  const activeFilterCount = Number(kind !== "All places") +
    Number(cuisine !== allCuisines) + selectedTags.length + Number(seasonalFilterActive) + Number(Boolean(selectedSourceFilter));

  useEffect(() => {
    setIsMapCardMinimized(false);
  }, [selected]);

  const [superpowerMode, setSuperpowerMode] = useState<SuperpowerMode | null>(null);
  const [superpowerInitialPlaceName, setSuperpowerInitialPlaceName] = useState<string | undefined>(undefined);
  const { t, images: cmsImages, freshPicks, isCmsAdmin } = useCms();
  const isAdminRoute = isAdminRoutePath();

  const [userRatings, setUserRatings] = useState<Record<number, number>>(() => {
    if (typeof window !== "undefined") {
      try {
        const saved = localStorage.getItem("motkarta_ratings");
        if (saved) return JSON.parse(saved);
      } catch {}
    }
    return {};
  });

  const [savedPlaceIds, setSavedPlaceIds] = useState<number[]>(() => {
    if (typeof window !== "undefined") {
      try {
        const saved = localStorage.getItem("motkarta_saved_places");
        if (saved) return JSON.parse(saved);
      } catch {}
    }
    return [];
  });

  const [likedPlaceIds, setLikedPlaceIds] = useState<number[]>(() => {
    if (typeof window !== "undefined") {
      return getStoredLikedPlaceIds();
    }
    return [];
  });

  useEffect(() => {
    const handleStorageChange = () => {
      if (typeof window !== "undefined") {
        setLikedPlaceIds(getStoredLikedPlaceIds());
        try {
          const saved = localStorage.getItem("motkarta_saved_places");
          if (saved) setSavedPlaceIds(JSON.parse(saved));
        } catch {}
      }
    };
    window.addEventListener("storage", handleStorageChange);
    return () => window.removeEventListener("storage", handleStorageChange);
  }, []);

  const [isSyncModalOpen, setIsSyncModalOpen] = useState(false);

  const handleImportSavedPlaces = useCallback((newIds: number[]) => {
    setSavedPlaceIds((prev) => {
      const merged = Array.from(new Set([...prev, ...newIds]));
      if (typeof window !== "undefined") {
        localStorage.setItem("motkarta_saved_places", JSON.stringify(merged));
      }
      return merged;
    });
  }, []);

  const [syncToast, setSyncToast] = useState<{ count: number; code?: string } | null>(null);

  useEffect(() => {
    if (!syncToast) return;
    const timer = setTimeout(() => {
      setSyncToast(null);
    }, 7000);
    return () => clearTimeout(timer);
  }, [syncToast]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const syncCode = params.get("sync");
    const directParam = params.get("places") || params.get("favs");

    let directCount = 0;
    if (directParam) {
      const parsedIds = parseSyncDirectPlaces(directParam);
      if (parsedIds.length > 0) {
        handleImportSavedPlaces(parsedIds);
        directCount = parsedIds.length;
      }
    }

    if (syncCode) {
      const cleanCode = syncCode.trim().toUpperCase();
      void fetch(`/api/sync?code=${encodeURIComponent(cleanCode)}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { savedPlaceIds?: number[]; syncCode?: string } | null) => {
          if (data?.savedPlaceIds && data.savedPlaceIds.length > 0) {
            handleImportSavedPlaces(data.savedPlaceIds);
            setSyncToast({
              count: data.savedPlaceIds.length,
              code: data.syncCode || cleanCode,
            });
          } else if (directCount > 0) {
            setSyncToast({ count: directCount, code: cleanCode });
          }
        })
        .catch(() => {
          if (directCount > 0) {
            setSyncToast({ count: directCount, code: cleanCode });
          }
        });
    } else if (directCount > 0) {
      setSyncToast({ count: directCount });
    }

    if (syncCode || directParam) {
      const newUrl = new URL(window.location.href);
      newUrl.searchParams.delete("sync");
      newUrl.searchParams.delete("places");
      newUrl.searchParams.delete("favs");
      window.history.replaceState({}, "", newUrl.toString());
    }
  }, [handleImportSavedPlaces]);

  const [cart, setCart] = useState<Record<string, number>>(() => {
    if (typeof window !== "undefined") {
      try {
        const saved = localStorage.getItem("motkarta_cart");
        if (saved) return JSON.parse(saved);
      } catch {}
    }
    return {};
  });
  const [isCartOpen, setIsCartOpen] = useState(false);

  const handleAddToCart = (itemId: string) => {
    setCart((prev) => {
      const current = prev[itemId] || 0;
      const next = { ...prev, [itemId]: current + 1 };
      if (typeof window !== "undefined") {
        localStorage.setItem("motkarta_cart", JSON.stringify(next));
      }
      return next;
    });
  };

  const handleUpdateCartQty = (itemId: string, delta: number) => {
    setCart((prev) => {
      const current = prev[itemId] || 0;
      const updated = current + delta;
      let next: Record<string, number>;
      if (updated <= 0) {
        next = { ...prev };
        delete next[itemId];
      } else {
        next = { ...prev, [itemId]: updated };
      }
      if (typeof window !== "undefined") {
        localStorage.setItem("motkarta_cart", JSON.stringify(next));
      }
      return next;
    });
  };

  const handleRemoveCartItem = (itemId: string) => {
    setCart((prev) => {
      const next = { ...prev };
      delete next[itemId];
      if (typeof window !== "undefined") {
        localStorage.setItem("motkarta_cart", JSON.stringify(next));
      }
      return next;
    });
  };

  const totalCartCount = Object.values(cart).reduce((sum, count) => sum + count, 0);

  const [showPreloader, setShowPreloader] = useState<boolean>(() => {
    if (typeof window !== "undefined") {
      return localStorage.getItem("motkarta_preloader_seen") !== "true";
    }
    return false;
  });

  const handleClosePreloader = () => {
    setShowPreloader(false);
    if (typeof window !== "undefined") {
      localStorage.setItem("motkarta_preloader_seen", "true");
    }
  };

  const [showOnboarding, setShowOnboarding] = useState<boolean>(() => {
    if (typeof window !== "undefined") {
      return localStorage.getItem("motkarta_onboarded") !== "true";
    }
    return false;
  });

  const handleCloseOnboarding = () => {
    setShowOnboarding(false);
    if (typeof window !== "undefined") {
      localStorage.setItem("motkarta_onboarded", "true");
    }
  };

  const handleRatePlace = (id: number, rating: number) => {
    const updated = { ...userRatings, [id]: rating };
    setUserRatings(updated);
    if (typeof window !== "undefined") {
      localStorage.setItem("motkarta_ratings", JSON.stringify(updated));
    }
  };

  const handleToggleSavePlace = (id: number) => {
    const wasSaved = savedPlaceIds.includes(id);
    const updated = savedPlaceIds.includes(id)
      ? savedPlaceIds.filter((pId) => pId !== id)
      : [...savedPlaceIds, id];
    setSavedPlaceIds(updated);
    if (typeof window !== "undefined") {
      localStorage.setItem("motkarta_saved_places", JSON.stringify(updated));
    }
    if (!wasSaved) {
      recordRecommendationEvents([{ establishmentId: id, eventType: "save", queryContext: { surface: "place_detail" } }]);
    }
  };

  const [concierge, setConcierge] = useState(
    lang === "sv"
      ? "specialty coffee och kardemummabulle, bortom de mest turistiga gatorna"
      : "specialty coffee and a cardamom bun, away from the busiest tourist streets",
  );
  const [curatedSources, setCuratedSources] = useState<CuratedSource[]>(() => {
    if (typeof window !== "undefined") {
      try {
        const stored = localStorage.getItem("motkarta_user_sources");
        if (stored) {
          const userSources: CuratedSource[] = JSON.parse(stored);
          return [...INITIAL_CURATED_SOURCES, ...userSources];
        }
      } catch {}
    }
    return INITIAL_CURATED_SOURCES;
  });

  const handleAddSourceSuperpower = (newSource: CuratedSource) => {
    setCuratedSources((prev) => [...prev, newSource]);
    if (typeof window !== "undefined") {
      try {
        const stored = localStorage.getItem("motkarta_user_sources");
        const list: CuratedSource[] = stored ? JSON.parse(stored) : [];
        localStorage.setItem("motkarta_user_sources", JSON.stringify([...list, newSource]));
      } catch {}
    }
    void fetch("/api/sources", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(newSource),
    }).catch(() => {});
    setAnswer(
      lang === "sv"
        ? `Källan '${newSource.name}' har lagts till i registret och sparats i databasen.`
        : `The source '${newSource.name}' has been added to the registry and saved to the database.`,
    );
  };
  const [answer, setAnswer] = useState<string | null>(null);
  const [conciergeAnswerCollapsed, setConciergeAnswerCollapsed] = useState(false);
  const [conciergeDockPosition, setConciergeDockPosition] = useState<ConciergeDockPosition>(() => {
    if (typeof window === "undefined") return "bottom";
    const stored = localStorage.getItem("motkarta_concierge_dock_position");
    return isConciergeDockPosition(stored) ? stored : "bottom";
  });
  const [conciergeDockSizes, setConciergeDockSizes] = useState(() => {
    if (typeof window === "undefined") return DEFAULT_CONCIERGE_DOCK_SIZES;
    return readConciergeDockSizes(localStorage.getItem("motkarta_concierge_dock_sizes"));
  });
  const conciergeDockResizeSession = useRef<{
    pointerId: number;
    position: ConciergeDockPosition;
    startSize: number;
    startX: number;
    startY: number;
  } | null>(null);
  const [conciergeResponse, setConciergeResponse] = useState<ConciergeResponse | null>(null);
  const [conciergeMainListIds, setConciergeMainListIds] = useState<number[]>([]);
  const [pendingFilterResetQuery, setPendingFilterResetQuery] = useState<string | null>(null);
  const conciergeRequest = useRef<AbortController | null>(null);
  useEffect(() => () => conciergeRequest.current?.abort(), []);
  const [asking, setAsking] = useState(false);
  const [activeConciergeQuery, setActiveConciergeQuery] = useState("");
  const conciergeProgress = useConciergeProgressStep(asking, activeConciergeQuery, lang);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  useEffect(() => {
    localStorage.setItem("motkarta_concierge_dock_position", conciergeDockPosition);
  }, [conciergeDockPosition]);

  useEffect(() => {
    localStorage.setItem("motkarta_concierge_dock_sizes", JSON.stringify(conciergeDockSizes));
  }, [conciergeDockSizes]);

  useEffect(() => () => {
    document.body.classList.remove("is-resizing-concierge-dock");
  }, []);

  const updateConciergeDockSize = useCallback((position: ConciergeDockPosition, size: number) => {
    setConciergeDockSizes((current) => ({ ...current, [position]: size }));
  }, []);

  const handleConciergeDockResizeStart = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (conciergeAnswerCollapsed || event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    conciergeDockResizeSession.current = {
      pointerId: event.pointerId,
      position: conciergeDockPosition,
      startSize: conciergeDockSizes[conciergeDockPosition],
      startX: event.clientX,
      startY: event.clientY,
    };
    document.body.classList.add("is-resizing-concierge-dock");
  }, [conciergeAnswerCollapsed, conciergeDockPosition, conciergeDockSizes]);

  const handleConciergeDockResizeMove = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const session = conciergeDockResizeSession.current;
    if (!session || session.pointerId !== event.pointerId) return;
    const size = resizeConciergeDockFromPointer(
      session.position,
      session.startSize,
      event.clientX - session.startX,
      event.clientY - session.startY,
      { width: window.innerWidth, height: window.innerHeight },
    );
    updateConciergeDockSize(session.position, size);
  }, [updateConciergeDockSize]);

  const handleConciergeDockResizeEnd = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (conciergeDockResizeSession.current?.pointerId !== event.pointerId) return;
    conciergeDockResizeSession.current = null;
    document.body.classList.remove("is-resizing-concierge-dock");
  }, []);

  const handleConciergeDockResizeKeyDown = useCallback((event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!event.key.startsWith("Arrow")) return;
    const nextSize = resizeConciergeDockFromKeyboard(
      conciergeDockPosition,
      conciergeDockSizes[conciergeDockPosition],
      event.key,
      { width: window.innerWidth, height: window.innerHeight },
    );
    if (nextSize === conciergeDockSizes[conciergeDockPosition]) return;
    event.preventDefault();
    updateConciergeDockSize(conciergeDockPosition, nextSize);
  }, [conciergeDockPosition, conciergeDockSizes, updateConciergeDockSize]);

  const cancelConciergeRequest = useCallback(() => {
    conciergeRequest.current?.abort();
    conciergeRequest.current = null;
    setAsking(false);
  }, []);

  const searchInputRef = useRef<HTMLInputElement>(null);

  const focusSearchInput = useCallback(() => {
    setMobileTab((prev) => (prev === "discover" ? "map" : prev));
    window.requestAnimationFrame(() => {
      if (searchInputRef.current) {
        searchInputRef.current.focus();
        searchInputRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    });
  }, []);

  const clearConciergeState = useCallback(() => {
    conciergeRequest.current?.abort();
    setAnswer(null);
    setConciergeAnswerCollapsed(false);
    setConciergeResponse(null);
    setConciergeMainListIds([]);
    setConciergeChatMessages([]);
    setPendingFilterResetQuery(null);
    setConcierge("");
    setQuery("");
  }, []);

  const dismissConciergeAnswer = useCallback(() => {
    conciergeRequest.current?.abort();
    setAsking(false);
    setAnswer(null);
    setConciergeAnswerCollapsed(false);
    setConciergeResponse(null);
    setConciergeMainListIds([]);
    setConciergeChatMessages([]);
    setPendingFilterResetQuery(null);
  }, []);

  const scrollToConciergeAnswer = useCallback(() => {
    const isMobile = window.matchMedia("(max-width: 768px)").matches;
    if (!isMobile) {
      setActiveDesktopNav("map");
    }
    workspaceRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  const selectKindFilter = useCallback(
    (newKind: EstablishmentFilter) => {
      clearConciergeState();
      setSeasonalFilterActive(false);
      setSelectedSourceFilter(null);
      setKind(newKind);
      if (newKind === "Saved") {
        setListScope("all");
      }
    },
    [clearConciergeState],
  );

  const selectCuisineFilter = useCallback(
    (newCuisine: CuisineFilter) => {
      clearConciergeState();
      setSeasonalFilterActive(false);
      setSelectedSourceFilter(null);
      setCuisine((prev) => (prev === newCuisine ? allCuisines : newCuisine));
    },
    [clearConciergeState],
  );

  const handleResetMobileFilters = useCallback(() => {
    clearConciergeState();
    setSeasonalFilterActive(false);
    setSelectedSourceFilter(null);
    setSelectedTransitStation(null);
    setSelectedTags([]);
    setKind("All places");
    setCuisine(allCuisines);
    setQuery("");
  }, [clearConciergeState]);

  const toggleFeatureFilter = useCallback((feature: "Dog friendly" | "Wi-Fi" | "Hidden gems" | "Wine bar" | "Cocktail bar" | "Pub & beer") => {
    clearConciergeState();
    setSeasonalFilterActive(false);
    setSelectedSourceFilter(null);
    setSelectedTags((previous) => previous.includes(feature)
      ? previous.filter((tag) => tag !== feature)
      : [...previous, feature]);
  }, [clearConciergeState]);

  const handleToggleAttributeTag = useCallback((tag: string) => {
    clearConciergeState();
    setSeasonalFilterActive(false);
    setSelectedSourceFilter(null);
    setSelectedTags((previous) =>
      previous.some((t) => t.toLowerCase() === tag.toLowerCase())
        ? previous.filter((t) => t.toLowerCase() !== tag.toLowerCase())
        : [...previous, tag],
    );
  }, [clearConciergeState]);

  const handleFilterByVerifiedSource = useCallback((source: VerifiedSourceInfo) => {
    clearConciergeState();
    setSeasonalFilterActive(false);
    setKind("All places");
    setCuisine(allCuisines);
    setSelectedTags([]);
    setQuery("");
    setSelectedSourceFilter(source);
    setListScope("all");
  }, [clearConciergeState]);

  const handleShowFreshPicksFromDetail = useCallback(() => {
    clearConciergeState();
    setSeasonalFilterActive(false);
    setSelectedSourceFilter(null);
    setSelectedTags([]);
    setQuery("");
    setCuisine(allCuisines);
    setKind("Fresh");
    setListScope("all");
    setIsPlaceDetailOpen(false);
    if (typeof window !== "undefined") {
      if (window.innerWidth <= 1024) {
        setMobileTab("map");
        setMobileViewMode("list");
      } else {
        const listContainer = document.querySelector<HTMLElement>(".results");
        listContainer?.scrollTo({ top: 0, behavior: "smooth" });
      }
    }
  }, [clearConciergeState]);

  const handleFilterByCuisineFromDetail = useCallback(
    (targetCuisine: string) => {
      const normalized = targetCuisine.trim().toLowerCase();
      if (!normalized) return;
      clearConciergeState();
      setSeasonalFilterActive(false);
      setSelectedSourceFilter(null);
      setKind("All places");
      setSelectedTags([]);
      setQuery("");
      setCuisine(normalized);
      setListScope("all");
      setIsPlaceDetailOpen(false);
      if (typeof window !== "undefined") {
        if (window.innerWidth <= 1024) {
          setMobileTab("map");
          setMobileViewMode("list");
        } else {
          const listContainer = document.querySelector<HTMLElement>(".results");
          listContainer?.scrollTo({ top: 0, behavior: "smooth" });
        }
      }
    },
    [clearConciergeState],
  );

  const [mobileTab, setMobileTab] = useState<MobileTab>(() => {
    if (typeof window !== "undefined") {
      if (window.location.hash === "#upptack" || window.location.hash === "#discover") {
        return "discover";
      }
    }
    return "map";
  });

  useEffect(() => {
    if (kind === "Saved") {
      setMobileTab("saved");
    } else if (mobileTab === "saved") {
      setMobileTab("map");
    }
  }, [kind]);

  useEffect(() => {
    setIsContributeFabOpen(false);
  }, [mobileTab]);

  const scrollToMapWorkspace = useCallback(() => {
    if (typeof window === "undefined") return;
    const isMobile = window.matchMedia("(max-width: 768px)").matches;
    if (isMobile) {
      const mapPanel = document.querySelector(".map-panel") as HTMLElement | null;
      const target = mapPanel || document.getElementById("place-workspace") || document.getElementById("map");
      target?.scrollIntoView({ behavior: "smooth", block: "start" });
    } else {
      const workspace = document.getElementById("place-workspace");
      if (workspace) {
        const topbar = document.querySelector(".topbar");
        const controls = document.querySelector(".countermap-controls");
        const topbarH = topbar?.getBoundingClientRect().height || 74;
        const controlsH = controls?.getBoundingClientRect().height || 91;
        const offset = topbarH + controlsH;
        const targetY = workspace.getBoundingClientRect().top + window.scrollY - offset;
        window.scrollTo({ top: Math.max(0, Math.round(targetY)), behavior: "smooth" });
      } else {
        document.getElementById("map")?.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    }
  }, []);

  const isMobileMapClear = mobileTab === "map" && mobileViewMode === "map" && selected === null && !isPlaceDetailOpen;
  const handleSelectMobileTab = useCallback(
    (tab: MobileTab) => {
      setMobileTab(tab);
      if (tab === "discover") {
        setActiveDesktopNav("discover");
        setIsMobileBottomSheetHidden(false);
        if (typeof window !== "undefined") {
          window.scrollTo({ top: 0, behavior: "smooth" });
        }
      } else if (tab === "map" && isMobileMapClear && isMapScrolledAway()) {
        // Scrolled down the page: bring the map back into view before acting as a list switch.
        setActiveDesktopNav("map");
        window.scrollTo({ top: 0, behavior: "smooth" });
      } else if (tab === "map" && isMobileMapClear) {
        // The map tab is the map/list switch: on a clear map it opens the list.
        // With a place preview or detail open, it first clears them (branch below).
        setIsMobileBottomSheetHidden(false);
        setConciergeAnswerCollapsed(true);
        setSelected(null);
        setMobileViewMode("list");
      } else if (tab === "map") {
        setActiveDesktopNav("map");
        // Leaving the list unlocks the page scroll; return to the map, not the old offset.
        if (mobileViewMode === "list") pendingScrollToMapOnUnlockRef.current = true;
        setMobileViewMode("map");
        setSelected(null);
        setIsPlaceDetailOpen(false);
        setMobileRankSheet(null);
        setIsFilterSheetOpen(false);
        setIsMobileMenuOpen(false);
        setIsContributeFabOpen(false);
        setSuperpowerMode(null);
        setIsUserPhotoUploadOpen(false);
        setMapCardFeedbackType(null);
        setIsSyncModalOpen(false);
        setConciergeAnswerCollapsed(true);
        // Keep the collapsed count bar visible: it is the only list entry on Pärlor/Sparade
        // and the result count matters most on the map.
        setIsMobileBottomSheetHidden(false);

        if (kind === "Saved") {
          selectKindFilter("All places");
        }
        if (mode === "Hidden gems") {
          setMode("All recommendations");
        }
        scrollToMapWorkspace();
      } else if (tab === "gems") {
        setActiveDesktopNav("map");
        setMobileViewMode("map");
        setSelected(null);
        setIsPlaceDetailOpen(false);
        setMobileRankSheet(null);
        setIsFilterSheetOpen(false);
        setIsMobileMenuOpen(false);
        setIsContributeFabOpen(false);
        setConciergeAnswerCollapsed(true);
        setIsMobileBottomSheetHidden(false);
        if (kind === "Saved") {
          selectKindFilter("All places");
        }
        setMode("Hidden gems");
        scrollToMapWorkspace();
      } else if (tab === "saved") {
        setActiveDesktopNav("saved");
        setIsMobileBottomSheetHidden(false);
        if (mode === "Hidden gems") {
          setMode("All recommendations");
        }
        selectKindFilter("Saved");
        scrollToMapWorkspace();
      }
    },
    [isMobileMapClear, kind, mobileViewMode, mode, scrollToMapWorkspace, selectKindFilter]
  );

  const [isSourcesLoading, setIsSourcesLoading] = useState(false);
  const [isPromptsLoading, setIsPromptsLoading] = useState(false);
  const [adminSession, setAdminSession] = useState<AdminSessionStatus | null>(null);

  const checkGlobalAdminSession = useCallback(async (tokenOverride?: string) => {
    const token = (tokenOverride ?? readStoredAdminToken()).trim();
    try {
      const res = await fetch("/api/admin/session", {
        headers: {
          Accept: "application/json",
          ...(token ? { "x-motkarta-admin-token": token } : {}),
        },
        redirect: "manual",
      });
      if (!res.ok || res.type === "opaqueredirect" || res.status === 0) {
        setAdminSession(null);
        return;
      }
      const data = (await res.json().catch(() => null)) as AdminSessionStatus | null;
      if (res.ok && data?.admin) {
        setAdminSession(data);
      } else {
        setAdminSession(null);
      }
    } catch {
      setAdminSession(null);
    }
  }, []);

  useEffect(() => {
    const refresh = () => { void checkGlobalAdminSession(); };
    window.addEventListener("motkarta:admin-session-changed", refresh);
    return () => window.removeEventListener("motkarta:admin-session-changed", refresh);
  }, [checkGlobalAdminSession]);

  const handleGlobalAdminLogout = () => {
    if (typeof window !== "undefined") {
      window.sessionStorage.removeItem("motkarta_admin_token");
    }
    const mode = adminSession?.authMode;
    setAdminSession(null);
    if (mode === "token") {
      window.location.assign("/");
      return;
    }
    if (typeof window !== "undefined") {
      window.location.assign("/cdn-cgi/access/logout");
    }
  };

  useEffect(() => {
    void checkGlobalAdminSession();
  }, [checkGlobalAdminSession]);

  const applyPlacesPayload = useCallback((payload: import("../lib/place-payload").PlacesPayloadResult) => {
    let initialPlaces = payload.places;
    if (typeof window !== "undefined") {
      try {
        const stored = localStorage.getItem("motkarta_user_places");
        if (stored) {
          const userPlaces: PlaceInput[] = JSON.parse(stored);
          if (Array.isArray(userPlaces) && userPlaces.length > 0) {
            initialPlaces = [...userPlaces, ...initialPlaces];
          }
        }
      } catch {}
    }
    const augmentedPlaces = sanitizeAndAugmentPlaces(filterPublishedPlaces(initialPlaces, payload.blocked));
    setPlaces(augmentedPlaces);
    setDataSource(payload.source);
    setCatalogDebug({ ...payload.catalogDebug, placeCount: augmentedPlaces.length });
  }, []);

  const [placesReloadTick, setPlacesReloadTick] = useState(0);
  const retryLoadPlaces = useCallback(() => {
    setDataSource("loading");
    setPlacesReloadTick((prev) => prev + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;

    async function loadPlaces(attempt = 0) {
      let renderedStaticSnapshot = false;
      try {
        const payload = await fetchPlacesPayload({
          onStaticPlacesReady: (snapshot) => {
            if (!cancelled) {
              renderedStaticSnapshot = true;
              applyPlacesPayload(snapshot);
            }
          },
        });

        if (!cancelled) {
          applyPlacesPayload(payload);
        }
      } catch {
        if (cancelled || renderedStaticSnapshot) return;
        if (attempt < 2) {
          retryTimer = setTimeout(() => {
            if (!cancelled) void loadPlaces(attempt + 1);
          }, 1200 * (attempt + 1));
          return;
        }
        setPlaces([]);
        setDataSource("unavailable");
        setCatalogDebug(catalogDebugUnavailable());
      }
    }

    async function loadDbSources() {
      setIsSourcesLoading(true);
      try {
        const [apiResp, statusResp] = await Promise.all([
          fetch("/api/sources").catch(() => null),
          fetch("/data/curated_sources_status.json").catch(() => null),
        ]);
        let nextSources: CuratedSource[] = INITIAL_CURATED_SOURCES;
        if (apiResp?.ok) {
          const payload = (await apiResp.json()) as { sources?: CuratedSource[] };
          if (payload.sources?.length) {
            nextSources = payload.sources;
          }
        }
        if (statusResp?.ok) {
          const statusPayload = (await statusResp.json()) as {
            sources?: Array<{
              id: string;
              lastScrapedAt?: string;
              scrapedPoints?: number;
              verifiedCount?: number;
              importedCount?: number;
              coveragePercent?: number;
            }>;
          };
          if (statusPayload.sources?.length) {
            const byId = new Map(statusPayload.sources.map((entry) => [entry.id, entry]));
            nextSources = nextSources.map((src) => {
              const fresh = byId.get(src.id);
              if (!fresh) return src;
              return {
                ...src,
                lastScrapedAt: fresh.lastScrapedAt ?? src.lastScrapedAt,
                scrapedPoints: typeof fresh.scrapedPoints === "number" ? fresh.scrapedPoints : src.scrapedPoints,
                verifiedCount: typeof fresh.verifiedCount === "number" ? fresh.verifiedCount : src.verifiedCount,
                importedCount: typeof fresh.importedCount === "number" ? fresh.importedCount : src.importedCount,
                coveragePercent: typeof fresh.coveragePercent === "number" ? fresh.coveragePercent : src.coveragePercent,
              };
            });
          }
        }
        if (!cancelled) {
          setCuratedSources(nextSources);
        }
      } catch {}
      if (!cancelled) setIsSourcesLoading(false);
    }

    async function loadDbPrompts() {
      setIsPromptsLoading(true);
      try {
        const resp = await fetch("/api/prompts");
        if (resp.ok) {
          const payload = (await resp.json()) as { prompts?: string[] };
          if (!cancelled && payload.prompts?.length) {
            setConciergeHistory((prev) => Array.from(new Set([...payload.prompts!, ...prev])));
          }
        }
      } catch {}
      if (!cancelled) setIsPromptsLoading(false);
    }

    void loadPlaces();
    if (placesReloadTick === 0) {
      void loadDbSources();
      void loadDbPrompts();
    }

    return () => {
      cancelled = true;
      if (retryTimer) clearTimeout(retryTimer);
    };
  }, [applyPlacesPayload, placesReloadTick]);

  const preferences = useMemo(() => preferencesFromQuery(query, kind), [kind, query]);
  const scoredPlaces = useMemo(
    () => places.map((place) => scorePlace(place, preferences)),
    [places, preferences],
  );
  const cuisineOptions = useMemo(() => cuisineOptionsFromPlaces(places), [places]);
  const allAvailableCuisines = useMemo(() => {
    const set = new Set<string>();
    places.forEach((place) => {
      cuisineParts(place).forEach((item) => set.add(item));
    });
    return set;
  }, [places]);
  const visibleCuisineOptions = useMemo(
    () => (cuisine !== allCuisines && !cuisineOptions.includes(cuisine) ? [cuisine, ...cuisineOptions] : cuisineOptions),
    [cuisine, cuisineOptions],
  );

  useEffect(() => {
    if (cuisine !== allCuisines && !allAvailableCuisines.has(cuisine)) {
      setCuisine(allCuisines);
    }
  }, [cuisine, allAvailableCuisines]);

  const [userLocation, setUserLocation] = useState<{ latitude: number; longitude: number } | null>(null);
  const [selectedTransitStation, setSelectedTransitStation] = useState<SelectedTransitStation | null>(null);
  const [transitFocusRequest, setTransitFocusRequest] = useState<{ station: SelectedTransitStation; timestamp: number } | null>(null);
  const [locationToast, setLocationToast] = useState<string | null>(null);
  const locationToastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(locationToastTimer.current), []);

  const requestUserLocation = useCallback(
    async (): Promise<{ latitude: number; longitude: number } | null> => {
      const result = await requestPosition();
      clearTimeout(locationToastTimer.current);
      if (result.status === 'acquired') {
        setUserLocation(result.location);
        setLocationToast(null);
        return result.location;
      }
      setLocationToast(locationFailureMessage(result.status, lang));
      locationToastTimer.current = setTimeout(() => setLocationToast(null), 6000);
      return null;
    },
    [lang],
  );

  const conciergeCards = useMemo<Array<ConciergeCard | import("../lib/concierge-parser").ParsedConciergeCard>>(() => {
    if (!answer) return [];
    if (conciergeResponse && Array.isArray(conciergeResponse.cards) && conciergeResponse.cards.length > 0) {
      return conciergeResponse.cards;
    }
    const parsed = parseConciergeAnswer(answer);
    return parsed.cards || [];
  }, [answer, conciergeResponse]);

  const conciergePlaces = useMemo<ScoredPlace[]>(() => {
    if (!conciergeCards.length) return [];

    const resolved: ScoredPlace[] = [];
    for (let idx = 0; idx < conciergeCards.length; idx++) {
      const card = conciergeCards[idx];
      let match: ScoredPlace | undefined;

      const cardOsmIdentity = "osmIdentity" in card ? card.osmIdentity : undefined;
      const cardLat = "latitude" in card ? card.latitude : undefined;
      const cardLon = "longitude" in card ? card.longitude : undefined;

      // 1. Strict reconciliation bridge if response is available
      if (conciergeResponse) {
        match = resolveConciergeMapPlace(card as ConciergeCard, scoredPlaces) as ScoredPlace | undefined;
      }

      // 2. Direct ID match
      if (!match && card.id !== undefined) {
        match = scoredPlaces.find((p) => p.id === card.id);
      }

      // 3. OSM identity / alias match
      if (!match && cardOsmIdentity) {
        match = scoredPlaces.find(
          (p) => p.osmIdentity === cardOsmIdentity || p.osmAliases?.includes(cardOsmIdentity)
        );
      }

      // 4. Normalized name match
      if (!match) {
        const normCardName = normalize(card.name);
        match = scoredPlaces.find((p) => normalize(p.name) === normCardName);
      }

      // 5. Cleaned name match (stripping parentheses)
      const cardNameClean = card.name.replace(/\s*\([^)]*\)/g, "").trim().toLowerCase();
      if (!match) {
        match = scoredPlaces.find(
          (p) => p.name.replace(/\s*\([^)]*\)/g, "").trim().toLowerCase() === cardNameClean
        );
      }

      // 6. Substring / prefix match
      if (!match) {
        match =
          scoredPlaces.find((p) => {
            const pClean = p.name.replace(/\s*\([^)]*\)/g, "").trim().toLowerCase();
            return pClean.startsWith(cardNameClean) || cardNameClean.startsWith(pClean);
          }) ||
          scoredPlaces.find((p) =>
            p.name.replace(/\s*\([^)]*\)/g, "").trim().toLowerCase().includes(cardNameClean)
          ) ||
          scoredPlaces.find((p) => {
            const pClean = p.name.replace(/\s*\([^)]*\)/g, "").trim().toLowerCase();
            return cardNameClean.includes(pClean) && pClean.length > 4;
          });
      }

      // 7. If card has valid coordinates, synthesize a ScoredPlace so it is guaranteed to show on the map!
      if (
        !match &&
        typeof cardLat === "number" &&
        typeof cardLon === "number" &&
        cardLat !== 0 &&
        cardLon !== 0
      ) {
        const cardKind = ("kind" in card && typeof card.kind === "string" ? card.kind : "Restaurant") as import("../lib/scoring").EstablishmentType;
        const template = scoredPlaces[0];
        const syntheticPlace: PlaceInput = template
          ? {
              ...template,
              id: typeof card.id === "number" ? card.id : 980000 + idx,
              name: card.name,
              kind: cardKind,
              area: card.area || "Stockholm",
              latitude: cardLat,
              longitude: cardLon,
              tags: [],
              website: card.website,
              osmIdentity: cardOsmIdentity,
            }
          : {
              id: typeof card.id === "number" ? card.id : 980000 + idx,
              name: card.name,
              kind: cardKind,
              area: card.area || "Stockholm",
              note: "",
              tags: [],
              evidenceLabel: "Concierge",
              ratingAverage: 4.3,
              reliableRatingCount: 8,
              reviewCount: 8,
              categoryMeanRating: 4.1,
              categoryPopularityRaw: 10,
              localPopularityPercentile: 0.5,
              priceLevel: 2,
              mainstreamExposure: 10,
              ageDays: 365,
              daysSinceFreshEvidence: 14,
              evidence: {
                specialistGuide: 60,
                independentEditorial: 60,
                verifiedUserRating: 60,
                repeatVisits: 50,
                recentReviews: 50,
                credibleReviewers: 60,
                inspectionStatus: 70,
                verifiedAttributes: 60,
                dataFreshness: 85,
                confidence: "Medium",
              },
              engagement: {
                searchImpressions: 1,
                profileViews: 1,
                mapMarkerClicks: 1,
                saves: 1,
                directionRequests: 0,
                confirmedVisits: 1,
                repeatVisits: 0,
                recommendations: 1,
                recentSaves: 0,
              },
              x: 50,
              y: 50,
              latitude: cardLat,
              longitude: cardLon,
              website: card.website,
              osmIdentity: cardOsmIdentity,
            };
        match = scorePlace(syntheticPlace, preferences);
      }

      if (match && !resolved.some((r) => r.id === match!.id)) {
        resolved.push(match);
      }
    }

    return resolved;
  }, [conciergeCards, conciergeResponse, preferences, scoredPlaces]);

  const currentSeason = useMemo(() => getStockholmSeason(), []);
  const seasonalHeroImage = getSeasonalHeroImage(currentSeason);
  const seasonalTheme = useMemo(() => getSeasonalTheme(), []);
  const activeListTitle = listContextLabel({
    lang,
    kind,
    cuisine,
    seasonalLabel: seasonalFilterActive ? seasonalTheme.themeLabel[lang] : undefined,
    sourceLabel: selectedSourceFilter?.shortLabel,
    selectedTags,
    hasQuery: Boolean(query.trim()),
  });
  const seasonalPlaces = useMemo(
    () => selectSeasonalVenues(places, seasonalTheme, 20),
    [places, seasonalTheme],
  );
  const seasonalPlaceIds = useMemo(
    () => new Set(seasonalPlaces.map((place) => place.id)),
    [seasonalPlaces],
  );
  const [seasonalPhotos, setSeasonalPhotos] = useState<Record<number, string[]>>({});

  useEffect(() => {
    const featured = seasonalPlaces.slice(0, 3);
    if (!featured.length) return;
    let cancelled = false;
    void Promise.all(
      featured.map(async (place) => {
        try {
          const photos = await fetchPlacePhotos(place);
          const validUrls = photos
            .map((p) => p.url)
            .filter((url): url is string => isEditorialFeaturePhotoUrl(url))
            .slice(0, 3);
          return [place.id, validUrls] as const;
        } catch {
          return [place.id, [] as string[]] as const;
        }
      }),
    ).then((entries) => {
      if (cancelled) return;
      const next: Record<number, string[]> = {};
      for (const [id, urls] of entries) {
        if (urls.length > 0) next[id] = urls;
      }
      if (Object.keys(next).length > 0) {
        setSeasonalPhotos((prev) => ({ ...prev, ...next }));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [seasonalPlaces]);

  const verifiedSourceCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const place of scoredPlaces) {
      for (const source of getPlaceVerifiedSources(place)) {
        counts[source.id] = (counts[source.id] ?? 0) + 1;
      }
    }
    return counts;
  }, [scoredPlaces]);

  const { conciergeGeoById, conciergeDistanceById } = useMemo(() => {
    const geoMap = new Map<number, string>();
    const distMap = new Map<number, number>();
    if (!conciergeResponse) return { conciergeGeoById: geoMap, conciergeDistanceById: distMap };
    for (const rec of conciergeResponse.recommendedPlaces ?? []) {
      if (rec.geoSummary) geoMap.set(rec.id, rec.geoSummary);
      if (typeof rec.distanceKm === "number" && Number.isFinite(rec.distanceKm)) {
        distMap.set(rec.id, rec.distanceKm);
      }
    }
    for (const card of conciergeResponse.cards ?? []) {
      if (typeof card.distanceKm === "number" && Number.isFinite(card.distanceKm) && !distMap.has(card.id)) {
        distMap.set(card.id, card.distanceKm);
      }
      if (!geoMap.has(card.id) && card.whyItMatches) {
        const match = card.whyItMatches.match(/^(\d+(?:[.,]\d+)?\s*(?:m|km)\s+(?:från|from)\s+[^.]+)/i);
        if (match) {
          geoMap.set(card.id, match[1]);
        }
      }
    }
    return { conciergeGeoById: geoMap, conciergeDistanceById: distMap };
  }, [conciergeResponse]);

  // "Newest first" only exists for Fresh picks; fall back when leaving that list.
  useEffect(() => {
    if (kind !== "Fresh" && sortMode === "Newest") setSortMode("Motkarta score");
  }, [kind, sortMode]);

  // Fresh picks: admin fast-tracks first, then the newest curated-guide mentions.
  const freshRanking = useMemo(
    () => rankFreshPicks(scoredPlaces, freshPicks, Date.now()),
    [scoredPlaces, freshPicks],
  );

  const freshReasonFor = useMemo(
    () =>
      kind === "Fresh"
        ? (place: ScoredPlace) => freshReasonLabel(freshRanking.get(freshPickKey(place)), lang)
        : undefined,
    [freshRanking, kind, lang],
  );

  // Outside the Fresh view a pinned or freshly listed place still carries the pill.
  const isFreshPick = useCallback((place: { id: number; idNamespace?: string }) => freshRanking.has(freshPickKey(place)), [freshRanking]);

  const ranked = useMemo(() => {
    const applyConciergeSort = (list: ScoredPlace[]) => {
      if (sortMode === "Motkarta score") return list;
      return [...list].sort((a, b) => {
        if (sortMode === "Distance") {
          const dA = conciergeDistanceById.get(a.id);
          const dB = conciergeDistanceById.get(b.id);
          if (dA !== undefined && dB !== undefined && dA !== dB) return dA - dB;
        }
        return comparePlaces(a, b, mode, sortMode, randomSeed, userLocation ?? stockholmCenter);
      });
    };

    if (conciergeMainListIds.length > 0) {
      const byId = new Map(scoredPlaces.map((place) => [place.id, place]));
      const conciergeList = conciergeMainListIds.flatMap((id) => {
        const place = byId.get(id);
        return place ? [place] : [];
      });
      const filtered =
        cuisine === allCuisines
          ? conciergeList
          : conciergeList.filter((place) => cuisineParts(place).includes(cuisine));
      return applyConciergeSort(filtered);
    }
    if (conciergeResponse?.cards.length && conciergePlaces.length > 0) {
      return applyConciergeSort(conciergePlaces);
    }
    if (conciergePlaces.length > 0) {
      return applyConciergeSort(conciergePlaces);
    }
    const baseFilteredPlaces = scoredPlaces
      .filter((place) => !seasonalFilterActive || seasonalPlaceIds.has(place.id))
      .filter((place) => !selectedSourceFilter || getPlaceVerifiedSources(place).some((s) => s.id === selectedSourceFilter.id))
      .filter((place) => matchesEstablishmentFilter(place, kind, savedPlaceIds, freshRanking))
      .filter((place) => cuisine === allCuisines || cuisineParts(place).includes(cuisine))
      .filter((place) => {
        if (selectedTags.length === 0) return true;
        const searchStr = [
          ...place.tags,
          place.kind,
          place.cuisine || "",
          place.specialty?.ownRoastery ? "Own roastery" : "",
          place.specialty?.singleOrigin ? "Single origin" : "",
          place.specialty?.filterCoffee ? "Filter" : "",
          ...(place.specialty?.manualBrewMethods || []),
        ]
          .join(" ")
          .toLowerCase();

        return selectedTags.every((t) => {
          const tLower = t.toLowerCase();
          const noteLower = (place.note ?? "").toLowerCase();
          const nameLower = (place.name ?? "").toLowerCase();
          const evLabelLower = (place.evidenceLabel ?? "").toLowerCase();
          const placeTags = (place.tags ?? []).map((pt) => pt.toLowerCase());

          if (tLower === "hidden gems" || tLower === "dolda pärlor" || tLower === "hidden gem" || tLower === "dold pärla") {
            return place.hiddenGem?.eligible === true;
          }

          if (tLower === "dog friendly" || tLower === "hundvänligt") {
            return (
              searchStr.includes("dog friendly") ||
              searchStr.includes("hundvänligt") ||
              searchStr.includes("hundvänlig") ||
              searchStr.includes("tasstipset") ||
              evLabelLower.includes("tasstipset") ||
              nameLower.includes("dog") ||
              nameLower.includes("hund") ||
              noteLower.includes("hund") ||
              noteLower.includes("dog") ||
              placeTags.some((pt) =>
                [
                  "dog friendly",
                  "hundvänligt",
                  "tasstipset",
                  "hundar välkomna",
                  "verifierad hundpolicy",
                  "hundar inne & ute",
                  "endast uteservering",
                ].includes(pt) ||
                pt.includes("dog") ||
                pt.includes("hund")
              )
            );
          }
          if (tLower === "wi-fi" || tLower === "wifi") {
            return ["wifi", "wi-fi", "wi fi", "wireless internet", "free internet", "free wifi", "trådlöst internet", "trådlöst nätverk"]
              .some((term) => searchStr.includes(term) || noteLower.includes(term) || placeTags.some((pt) => pt.includes(term)));
          }
          const barFeature = barFeatureFor(t);
          if (barFeature) return matchesBarFeature(place, barFeature);
          return (
            searchStr.includes(tLower) ||
            nameLower.includes(tLower) ||
            noteLower.includes(tLower) ||
            placeTags.some((pt) => pt.includes(tLower))
          );
        });
      })
      .filter((place) => matchesSearchQuery(place, query));

    const distanceOrigin = selectedTransitStation ?? userLocation ?? stockholmCenter;
    const modeFilteredPlaces = filterPlacesByRankingMode(
      baseFilteredPlaces,
      mode,
      randomSeed,
      distanceOrigin,
    );

    return modeFilteredPlaces.sort((a, b) => {
      if (kind === "Fresh" && sortMode === "Newest") {
        const byDate = compareFreshNewest(freshRanking.get(freshPickKey(a)), freshRanking.get(freshPickKey(b)));
        if (byDate !== 0) return byDate;
      }
      if (kind === "Fresh" && sortMode === "Motkarta score") {
        const rankA = freshRanking.get(freshPickKey(a))?.rank ?? Number.MAX_SAFE_INTEGER;
        const rankB = freshRanking.get(freshPickKey(b))?.rank ?? Number.MAX_SAFE_INTEGER;
        if (rankA !== rankB) return rankA - rankB;
      }
      return comparePlaces(a, b, mode, sortMode, randomSeed, distanceOrigin);
    });
  },
    [
      allCuisines,
      conciergePlaces,
      conciergeMainListIds,
      conciergeDistanceById,
      conciergeResponse,
      cuisine,
      freshRanking,
      kind,
      selectedTags,
      mode,
      query,
      randomSeed,
      savedPlaceIds,
      scoredPlaces,
      seasonalFilterActive,
      seasonalPlaceIds,
      selectedSourceFilter,
      selectedTransitStation,
      sortMode,
      userLocation,
    ],
  );

  const listPlaces = useMemo(() => {
    if (conciergeMainListIds.length === 0 && conciergePlaces.length > 0) {
      return conciergePlaces;
    }

    if (listScope === "all") {
      return ranked;
    }

    return filterRankedPlacesByBounds(ranked, mapViewportBounds, selected);
  }, [conciergeMainListIds.length, conciergePlaces, listScope, mapViewportBounds, ranked, selected]);

  const handleMapViewportChange = useCallback((payload: { count: number; bounds: MapBounds }) => {
    setMapViewportCount(payload.count);
    setMapViewportBounds(payload.bounds);
  }, []);

  const countLocale = lang === "sv" ? "sv-SE" : "en-US";
  const formatPlaceCount = useCallback(
    (count: number) => count.toLocaleString(countLocale),
    [countLocale],
  );
  const mapDisplayCount = mapViewportCount ?? ranked.length;
  const listDisplayCount = listPlaces.length;
  const matchingCount = ranked.length;
  const hasSearchQuery = Boolean(query.trim());
  const isInitialPlacesLoading = dataSource === "loading";
  const placesLoadingCopy = lang === "sv"
    ? {
        title: "Laddar ställen",
        body: "Hämtar och ritar ut alla POI på kartan.",
        short: "Laddar...",
      }
    : {
        title: "Loading places",
        body: "Fetching and drawing every POI on the map.",
        short: "Loading...",
      };
  const activeHeroStoryId =
    kind === "Restaurant"
      ? 1053351911
      : kind === "Bakery"
        ? 337511044
        : kind === "Café" || kind === "Specialty coffee"
          ? 39957690
          : DESKTOP_HERO_STORIES[0].id;

  const recommendationQueryContext = useMemo<QueryContext>(
    () => ({
      hasQuery: Boolean(query.trim()),
      queryLengthBucket: queryLengthBucket(query),
      kind: recommendationKindContext(kind),
      cuisine: recommendationCuisineContext(cuisine),
      mode: recommendationRankingModeContext(mode),
      sortMode: recommendationSortModeContext(sortMode),
      resultCount: listPlaces.length,
      surface: "results",
    }),
    [cuisine, kind, mode, query, sortMode, listPlaces.length],
  );
  const resultSetSignature = useMemo(
    () => recommendationResultSetSignature(recommendationQueryContext, listPlaces.map((place) => place.id)),
    [recommendationQueryContext, listPlaces],
  );
  const resultSetStateRef = useRef({ signature: "", sequence: 0, id: "" });
  if (resultSetStateRef.current.signature !== resultSetSignature) {
    const sequence = resultSetStateRef.current.sequence + 1;
    resultSetStateRef.current = {
      signature: resultSetSignature,
      sequence,
      id: `rs_${Date.now().toString(36)}_${sequence}_${safeRandomId().slice(0, 12)}`,
    };
  }
  const recommendationResultSetId = resultSetStateRef.current.id;
  const attemptedRecommendationEventKeysRef = useRef<Set<string>>(new Set());
  const recommendationEventFlushRef = useRef<Promise<void>>(Promise.resolve());

  const recordRecommendationEvents = useCallback(
    (drafts: RecommendationEventDraft[]) => {
      if (typeof window === "undefined" || !drafts.length) return;
      if (dataSource !== "d1") return;

      const anonymousUserId = getRecommendationAnonymousUserId();
      const sessionId = getRecommendationSessionId();
      const occurredAt = new Date().toISOString();
      const events = drafts.map((draft) => {
        const queryContext = { ...recommendationQueryContext, ...(draft.queryContext ?? {}) };
        const resultSetId = draft.resultSetId ?? (draft.eventType === "impression" ? recommendationResultSetId : null);
        return {
          establishmentId: draft.establishmentId,
          anonymousUserId,
          sessionId,
          eventType: draft.eventType,
          resultPosition: draft.resultPosition ?? null,
          recommendationMode: draft.recommendationMode ?? recommendationModeForContext(queryContext),
          queryContext,
          modelVersion: RECOMMENDATION_SCORER_VERSION,
          occurredAt,
          idempotencyKey: buildRecommendationEventIdempotencyKey({
            sessionId,
            eventType: draft.eventType,
            establishmentId: draft.establishmentId,
            resultPosition: draft.resultPosition,
            modelVersion: RECOMMENDATION_SCORER_VERSION,
            queryContext,
            resultSetId,
          }),
        };
      });

      const attemptedKeys = attemptedRecommendationEventKeysRef.current;
      const unsentEvents = events.filter((event) => {
        if (attemptedKeys.has(event.idempotencyKey)) return false;
        attemptedKeys.add(event.idempotencyKey);
        return true;
      });

      if (!unsentEvents.length) return;

      if (attemptedKeys.size > 2_000) {
        for (const key of attemptedKeys) {
          attemptedKeys.delete(key);
          if (attemptedKeys.size <= 1_500) break;
        }
      }

      recommendationEventFlushRef.current = recommendationEventFlushRef.current
        .catch(() => {})
        .then(async () => {
          for (let index = 0; index < unsentEvents.length; index += MAX_RECOMMENDATION_EVENTS_PER_BATCH) {
            const chunk = unsentEvents.slice(index, index + MAX_RECOMMENDATION_EVENTS_PER_BATCH);
            await fetch("/api/recommendation-events", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ events: chunk }),
              keepalive: chunk.length <= 20,
            }).catch(() => undefined);
          }
        });
      void recommendationEventFlushRef.current;
    },
    [dataSource, recommendationQueryContext, recommendationResultSetId],
  );

  useEffect(() => {
    if (!listPlaces.length) return;
    recordRecommendationEvents(
      listPlaces
        .slice(0, recommendationImpressionLimit)
        .map((place, index) => ({
          establishmentId: place.id,
          eventType: "impression",
          resultPosition: index,
          resultSetId: recommendationResultSetId,
        })),
    );
  }, [recordRecommendationEvents, recommendationResultSetId, listPlaces]);

  const active = selected !== null ? (ranked.find((place) => place.id === selected) ?? scoredPlaces.find((place) => place.id === selected) ?? null) : null;
  const [activeCardPhoto, setActiveCardPhoto] = useState<PlacePhoto | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const refreshActiveCardPhoto = () => {
      if (!active) {
        setActiveCardPhoto(null);
        return;
      }
      void fetchPlacePhotos(active)
        .then((photos) => firstAvailablePhoto(photos, controller.signal))
        .then((photo) => {
          if (!controller.signal.aborted) setActiveCardPhoto(photo);
        });
    };

    setActiveCardPhoto(null);
    refreshActiveCardPhoto();
    const handlePhotoAdded = (event: Event) => {
      const detail = (event as CustomEvent<{ placeId?: number }>).detail;
      if (active && detail?.placeId === active.id) refreshActiveCardPhoto();
    };
    window.addEventListener("motkarta:photo_added", handlePhotoAdded);

    return () => {
      controller.abort();
      window.removeEventListener("motkarta:photo_added", handlePhotoAdded);
    };
  }, [active?.id]);

  useEffect(() => {
    if (selected !== null && !ranked.some((place) => place.id === selected)) {
      setSelected(null);
    }
  }, [ranked, selected]);

  const previousRankingControlsRef = useRef({ mode, randomSeed, sortMode });
  useEffect(() => {
    const previousControls = previousRankingControlsRef.current;
    const rankingControlsChanged =
      previousControls.mode !== mode ||
      previousControls.sortMode !== sortMode ||
      previousControls.randomSeed !== randomSeed;

    previousRankingControlsRef.current = { mode, randomSeed, sortMode };

    if (rankingControlsChanged) {
      setSelected(null);
    }
  }, [mode, randomSeed, sortMode, listPlaces]);

  const handleSelectPlace = useCallback(
    (id: number) => {
      setSelected(id);
      setMapFocusRequest({ id, timestamp: Date.now() });
      setMobileViewMode("map");
      setMobileTab("map");
      setIsMapCardMinimized(false);
      setIsMapCardClosed(false);
      recordRecommendationEvents([{ establishmentId: id, eventType: "profile_view", queryContext: { surface: "map" } }]);
      const isVisibleInRanked = ranked.some((p) => p.id === id);
      if (!isVisibleInRanked) {
        setKind("All places");
        setCuisine(allCuisines);
        setQuery("");
      }
    },
    [allCuisines, ranked, recordRecommendationEvents],
  );

  useEffect(() => {
    if (typeof document === "undefined") return;
    const isAnyDrawerOpen = Boolean(
      isPlaceDetailOpen ||
        isFilterSheetOpen ||
        mobileRankSheet ||
        isMobileMenuOpen ||
        isCartOpen ||
        isSyncModalOpen ||
        superpowerMode ||
        isUserPhotoUploadOpen ||
        mapCardFeedbackType,
    );
    const hasMobileSlideUp = Boolean(active && mobileTab !== "discover" && mobileViewMode === "map");
    document.body.classList.toggle("is-drawer-open", isAnyDrawerOpen);
    document.body.classList.toggle("has-mobile-slide-up", hasMobileSlideUp);
    return () => {
      document.body.classList.remove("is-drawer-open");
      document.body.classList.remove("has-mobile-slide-up");
    };
  }, [
    active,
    isCartOpen,
    isFilterSheetOpen,
    isMobileMenuOpen,
    isPlaceDetailOpen,
    isSyncModalOpen,
    isUserPhotoUploadOpen,
    mapCardFeedbackType,
    mobileRankSheet,
    mobileTab,
    mobileViewMode,
    superpowerMode,
  ]);

  const handleSelectTransitStation = useCallback(
    (station: SelectedTransitStation) => {
      clearConciergeState();
      setSelected(null);
      setIsPlaceDetailOpen(false);
      setIsMapCardClosed(true);
      setSelectedTransitStation(station);
      setSortMode("Distance");
      setListScope("map");
    },
    [clearConciergeState],
  );

  const handleOpenPlaceDetails = useCallback((id: number) => {
    setSelected(id);
    setIsPlaceDetailOpen(true);
  }, []);

  const handleViewPlaceOnMap = useCallback(
    (place: ScoredPlace) => {
      setSelected(place.id);
      setMapFocusRequest({ id: place.id, timestamp: Date.now() });
      setMobileTab("map");
      setActiveDesktopNav("map");
      setMobileViewMode("map");
      setIsPlaceDetailOpen(false);
      setIsMapCardMinimized(false);
      setIsMapCardClosed(false);
      const isVisibleInRanked = ranked.some((p) => p.id === place.id);
      if (!isVisibleInRanked) {
        setKind("All places");
        setCuisine(allCuisines);
        setSelectedTags([]);
        setConciergeMainListIds([]);
        setQuery("");
      }
      window.requestAnimationFrame(() => {
        window.setTimeout(() => {
          scrollToMapWorkspace();
        }, 0);
      });
    },
    [allCuisines, ranked, scrollToMapWorkspace],
  );

  const mapPlaces = useMemo(
    () => {
      if (conciergeMainListIds.length === 0 && conciergePlaces.length > 0) {
        return active && !conciergePlaces.some((p) => p.id === active.id)
          ? [active, ...conciergePlaces]
          : conciergePlaces;
      }
      return active && !ranked.some((p) => p.id === active.id) ? [active, ...ranked] : ranked;
    },
    [active, conciergeMainListIds.length, conciergePlaces, ranked],
  );

  const [isConciergeFocused, setIsConciergeFocused] = useState(false);
  const [conciergeHistory, setConciergeHistory] = useState<string[]>(() => {
    if (typeof window !== "undefined") {
      try {
        const stored = localStorage.getItem("motkarta_concierge_history");
        if (stored) {
          const list: Array<{ query: string }> = JSON.parse(stored);
          return list.map((item) => item.query);
        }
      } catch {}
    }
    return [];
  });

  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const [isHeroSearchFocused, setIsHeroSearchFocused] = useState(false);
  const [autocompleteIndex, setAutocompleteIndex] = useState<number>(-1);
  const [isTypingSearch, setIsTypingSearch] = useState(false);
  const typingSearchTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const deferredQuery = useDeferredValue(query);
  const isSearchLoading = asking || query !== deferredQuery || isTypingSearch;

  useEffect(() => () => clearTimeout(typingSearchTimerRef.current), []);

  const triggerSearchTypingIndicator = useCallback((nextValue: string) => {
    clearTimeout(typingSearchTimerRef.current);
    if (!nextValue.trim()) {
      setIsTypingSearch(false);
      return;
    }
    setIsTypingSearch(true);
    typingSearchTimerRef.current = setTimeout(() => {
      setIsTypingSearch(false);
    }, 180);
  }, []);

  const matchingSuggestions = useMemo(() => {
    const inputClean = deferredQuery.trim().toLowerCase();
    const allCandidates = Array.from(new Set([...conciergeHistory, ...getPopularConciergePrompts(lang)]));
    if (!inputClean) {
      return allCandidates.slice(0, 5);
    }
    return allCandidates
      .filter((prompt) => prompt.toLowerCase().includes(inputClean))
      .slice(0, 4);
  }, [deferredQuery, conciergeHistory, lang]);

  const catalogCuisineEntries = useMemo(() => {
    const counts = new Map<string, number>();
    places.forEach((p) => {
      cuisineParts(p).forEach((c) => {
        counts.set(c, (counts.get(c) ?? 0) + 1);
      });
    });

    const curatedByValue = new Map<string, { label: string; badge: string }>();
    SEARCH_CUISINE_SUGGESTIONS.forEach((entry) => {
      curatedByValue.set(entry.value.trim().toLowerCase(), { label: entry.label, badge: entry.badge });
    });

    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([value, count]) => {
        const svLabel = cuisineLabel(value, "sv");
        const enLabel = cuisineLabel(value, "en");
        const curated = curatedByValue.get(value);
        const displayLabel = lang === "sv" ? svLabel : enLabel;
        const searchTerms = [
          value,
          svLabel.toLowerCase(),
          enLabel.toLowerCase(),
          curated?.label.toLowerCase() ?? "",
        ].filter(Boolean);
        return {
          value,
          count,
          displayLabel,
          searchTerms,
        };
      });
  }, [places, lang]);

  const searchAutocompleteSuggestions = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();

    const matchedRegions = STOCKHOLM_REGION_OPTIONS.filter(
      (r) => !q || r.label.toLowerCase().includes(q) || r.aliases.some((a) => a.includes(q))
    )
      .slice(0, q ? 3 : 4)
      .map((r) => ({
        id: `region-${r.value}`,
        label: r.label,
        value: r.value,
        badge: lang === "sv" ? "Stadsdel" : "Area",
        kind: "region" as const,
        placeId: undefined as number | undefined,
        cuisineValue: undefined as string | undefined,
        station: undefined as SelectedTransitStation | undefined,
      }));

    const matchedCuisines = catalogCuisineEntries
      .map((c) => {
        let score = 0;
        if (!q) {
          score = 10;
        } else if (c.searchTerms.some((term) => term === q)) {
          score = 100;
        } else if (c.searchTerms.some((term) => term.startsWith(q))) {
          score = 85;
        } else if (c.searchTerms.some((term) => term.includes(q))) {
          score = 55;
        }
        return { ...c, score };
      })
      .filter((c) => c.score > 0)
      .sort((a, b) => b.score - a.score || b.count - a.count)
      .slice(0, 4)
      .map((c) => ({
        id: `cuisine-${c.value}`,
        label: `${c.displayLabel} (${c.count})`,
        value: c.displayLabel,
        badge: lang === "sv" ? "Kök" : "Cuisine",
        kind: "cuisine" as const,
        placeId: undefined as number | undefined,
        cuisineValue: c.value,
        station: undefined as SelectedTransitStation | undefined,
        score: c.score,
      }));

    if (!q) {
      const defaultPlaces = places.slice(0, 4).map((p) => ({
        id: `place-${p.id}`,
        label: `${p.name} (${p.area})`,
        value: p.name,
        badge: kindFilterLabel(p.kind, lang),
        kind: "place" as const,
        placeId: p.id,
        cuisineValue: undefined as string | undefined,
        station: undefined as SelectedTransitStation | undefined,
      }));
      return [...matchedCuisines, ...matchedRegions, ...defaultPlaces];
    }

    const qClean = q.replace(/[,\s]+/g, " ").trim();
    const qTokens = qClean.split(" ").filter(Boolean);

    const matchedStations = slTransitData.stations
      .map((st) => {
        const nameLower = st.name.toLowerCase();
        const modeText = formatTransitModesLabel(st.modes, lang).toLowerCase();
        let score = 0;
        if (nameLower === q || nameLower === qClean) score = 100;
        else if (nameLower.startsWith(q) || nameLower.startsWith(qClean)) score = 90;
        else if (nameLower.includes(` ${qClean}`)) score = 75;
        else if (nameLower.includes(qClean)) score = 60;
        else if (qTokens.length > 1 && qTokens.every((token) => `${nameLower} ${modeText}`.includes(token))) score = 55;
        return { st, score };
      })
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score || a.st.name.localeCompare(b.st.name))
      .slice(0, 4)
      .map(({ st, score }) => ({
        id: `station-${st.id}`,
        label: st.name,
        value: st.name,
        badge: formatTransitModesLabel(st.modes, lang),
        kind: "station" as const,
        placeId: undefined as number | undefined,
        cuisineValue: undefined as string | undefined,
        station: {
          id: st.id,
          name: st.name,
          latitude: st.latitude,
          longitude: st.longitude,
          modes: st.modes,
        } as SelectedTransitStation,
        score,
      }));

    const matchedPlaces = places
      .map((p) => {
        const nameLower = p.name.toLowerCase();
        const areaLower = p.area.toLowerCase();
        const addressLower = (p.address || "").toLowerCase();
        const kindLower = p.kind.toLowerCase();
        const cuisineLower = (p.cuisine || "").toLowerCase();
        const tagsStr = (p.tags || []).join(" ").toLowerCase();
        const fullPlaceText = `${nameLower} ${areaLower} ${addressLower} ${kindLower} ${cuisineLower} ${tagsStr}`;

        let score = 0;
        if (nameLower === q || nameLower === qClean) score = 100;
        else if (nameLower.startsWith(q) || nameLower.startsWith(qClean)) score = 85;
        else if (qTokens.length > 1 && qTokens.every((token) => fullPlaceText.includes(token))) score = 75;
        else if (nameLower.includes(` ${qClean}`)) score = 65;
        else if (nameLower.includes(qClean)) score = 50;
        else if (cuisineLower.includes(qClean)) score = 35;
        else if (areaLower.includes(qClean)) score = 30;
        else if (kindLower.includes(qClean) || tagsStr.includes(qClean)) score = 15;

        return { place: p, score };
      })
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score || a.place.name.localeCompare(b.place.name))
      .slice(0, 6)
      .map(({ place: p }) => ({
        id: `place-${p.id}`,
        label: `${p.name} (${p.area})`,
        value: p.name,
        badge: kindFilterLabel(p.kind, lang),
        kind: "place" as const,
        placeId: p.id,
        cuisineValue: undefined as string | undefined,
        station: undefined as SelectedTransitStation | undefined,
      }));

    const hasPrefixCuisineMatch = matchedCuisines.some((c) => c.score >= 85);
    const hasStrongStationMatch = matchedStations.some((s) => s.score >= 90);
    if (hasStrongStationMatch) {
      return [...matchedStations, ...matchedPlaces, ...matchedCuisines, ...matchedRegions];
    }
    if (hasPrefixCuisineMatch) {
      return [...matchedCuisines, ...matchedStations, ...matchedPlaces, ...matchedRegions];
    }
    return [...matchedPlaces, ...matchedStations, ...matchedCuisines, ...matchedRegions];
  }, [places, deferredQuery, catalogCuisineEntries, lang]);

  const flatAutocompleteItems = useMemo(() => {
    const list: Array<{
      id: string;
      label: string;
      value: string;
      badge: string;
      kind?: "place" | "cuisine" | "region" | "station" | "prompt";
      placeId?: number;
      cuisineValue?: string;
      station?: SelectedTransitStation;
      isPrompt?: boolean;
    }> = [];
    for (const item of searchAutocompleteSuggestions) {
      list.push(item);
    }
    for (const prompt of matchingSuggestions) {
      list.push({
        id: `prompt-${prompt}`,
        label: prompt,
        value: prompt,
        badge: lang === "sv" ? "Fråga" : "Ask",
        kind: "prompt",
        isPrompt: true,
      });
    }
    return list;
  }, [searchAutocompleteSuggestions, matchingSuggestions, lang]);

  const handleSelectAutocompleteItem = (item: {
    value: string;
    placeId?: number;
    cuisineValue?: string;
    station?: SelectedTransitStation;
    isPrompt?: boolean;
  }) => {
    clearTimeout(typingSearchTimerRef.current);
    setIsTypingSearch(false);
    setIsSearchFocused(false);
    setIsHeroSearchFocused(false);
    setAutocompleteIndex(-1);
    searchInputRef.current?.blur();
    if (typeof document !== "undefined" && document.activeElement instanceof HTMLElement && document.activeElement.tagName === "INPUT") {
      document.activeElement.blur();
    }

    const scrollToMap = () => {
      if (typeof window === "undefined") return;
      window.requestAnimationFrame(() => scrollToMapWorkspace());
    };

    if (item.station) {
      setQuery("");
      setConcierge("");
      if (kind === "Saved") {
        setKind("All places");
      }
      handleSelectTransitStation(item.station);
      setTransitFocusRequest({ station: item.station, timestamp: Date.now() });
      if (typeof window !== "undefined" && window.innerWidth <= 1024) {
        setMobileTab("map");
        setMobileViewMode("map");
      } else {
        scrollToMap();
      }
      return;
    }

    if (item.cuisineValue) {
      handleFilterByCuisineFromDetail(item.cuisineValue);
      if (typeof window !== "undefined" && window.innerWidth > 1024) {
        scrollToMap();
      }
      return;
    }

    if (kind === "Saved") {
      setKind("All places");
    }
    setQuery(item.value);
    setConcierge(item.value);

    if (item.placeId) {
      setSelected(item.placeId);
      setIsMapCardClosed(false);
      if (typeof window !== "undefined" && window.innerWidth <= 1024) {
        setMobileTab("map");
        setMobileViewMode("map");
      } else {
        scrollToMap();
      }
    } else if (item.isPrompt) {
      void askWithQuery(item.value);
      if (typeof window !== "undefined" && window.innerWidth > 1024) {
        scrollToMap();
      }
    } else {
      setListScope("all");
      if (typeof window !== "undefined" && window.innerWidth <= 1024) {
        setMobileTab("map");
        setMobileViewMode("list");
      } else {
        scrollToMap();
      }
    }
  };

  const handleSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    const isDropdownOpen = isSearchFocused || isHeroSearchFocused;
    if (!isDropdownOpen || flatAutocompleteItems.length === 0) {
      if (event.key === "Enter") {
        event.preventDefault();
        void askFromSearch();
      }
      return;
    }

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setAutocompleteIndex((prev) => (prev < flatAutocompleteItems.length - 1 ? prev + 1 : 0));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setAutocompleteIndex((prev) => (prev > 0 ? prev - 1 : flatAutocompleteItems.length - 1));
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (autocompleteIndex >= 0 && autocompleteIndex < flatAutocompleteItems.length) {
        handleSelectAutocompleteItem(flatAutocompleteItems[autocompleteIndex]);
      } else {
        setIsSearchFocused(false);
        setIsHeroSearchFocused(false);
        void askFromSearch();
      }
    } else if (event.key === "Tab") {
      if (autocompleteIndex >= 0 && autocompleteIndex < flatAutocompleteItems.length) {
        event.preventDefault();
        const item = flatAutocompleteItems[autocompleteIndex];
        setQuery(item.value);
        setConcierge(item.value);
      }
    } else if (event.key === "Escape") {
      setIsSearchFocused(false);
      setIsHeroSearchFocused(false);
      setAutocompleteIndex(-1);
    }
  };

  const [conciergeChatMessages, setConciergeChatMessages] = useState<import("../lib/concierge/contracts").ChatMessage[]>([]);

  const resolveConciergeMainListIds = useCallback(
    (response: ConciergeResponse) => {
      const ids = response.recommendedPlaces.flatMap((recommended) => {
        const match =
          scoredPlaces.find((place) => place.id === recommended.id) ||
          scoredPlaces.find(
            (place) => place.id === recommended.id || normalize(place.name) === normalize(recommended.name),
          );
        return match ? [match.id] : [];
      });
      return [...new Set(ids)];
    },
    [scoredPlaces],
  );

  const activeFilterSnapshot = useMemo<ActiveFilterSnapshot>(
    () => ({
      kind,
      cuisine,
      selectedTags,
      seasonalFilterActive,
      seasonalLabel: seasonalTheme.themeLabel[lang],
      selectedSourceLabel: selectedSourceFilter?.shortLabel ?? null,
    }),
    [kind, cuisine, selectedTags, seasonalFilterActive, seasonalTheme, lang, selectedSourceFilter],
  );

  const activeFilterLabels = useMemo(
    () => getActiveFilterLabels(activeFilterSnapshot, lang),
    [activeFilterSnapshot, lang],
  );

  const showTypingFilterResetHint = useMemo(
    () => !pendingFilterResetQuery && !asking && shouldPromptFilterReset(query, activeFilterSnapshot),
    [pendingFilterResetQuery, asking, query, activeFilterSnapshot],
  );

  const resetLimitingFilters = useCallback(() => {
    setSeasonalFilterActive(false);
    setSelectedSourceFilter(null);
    setSelectedTags([]);
    setKind("All places");
    setCuisine(allCuisines);
  }, []);

  async function askWithQuery(queryText: string, options?: { bypassFilterPrompt?: boolean }) {
    if (!queryText.trim()) return;
    if (kind === "Saved") {
      setKind("All places");
    }

    if (!options?.bypassFilterPrompt && shouldPromptFilterReset(queryText, activeFilterSnapshot)) {
      setPendingFilterResetQuery(queryText.trim());
      setConciergeAnswerCollapsed(false);
      if (typeof window !== "undefined" && window.matchMedia("(max-width: 768px)").matches) {
        setMobileViewMode("list");
      } else if (typeof window !== "undefined") {
        setActiveDesktopNav("map");
      }
      window.requestAnimationFrame(() => window.requestAnimationFrame(scrollToConciergeAnswer));
      return;
    }

    setPendingFilterResetQuery(null);
    conciergeRequest.current?.abort();
    const controller = new AbortController();
    conciergeRequest.current = controller;
    setActiveConciergeQuery(queryText.trim());
    setConciergeAnswerCollapsed(false);
    setAsking(true);
    setAnswer(null);
    setConciergeResponse(null);
    setConciergeMainListIds([]);
    if (typeof window !== "undefined" && window.matchMedia("(max-width: 768px)").matches) {
      setMobileViewMode("list");
    } else if (typeof window !== "undefined") {
      setActiveDesktopNav("map");
    }
    window.requestAnimationFrame(() => window.requestAnimationFrame(scrollToConciergeAnswer));
    let queryLocation = userLocation;
    if (DISTANCE_INTENT_REGEX.test(queryText)) {
      if (!queryLocation) queryLocation = await requestUserLocation();
      if (conciergeRequest.current === controller && !controller.signal.aborted && queryLocation) {
        setSortMode("Distance");
      }
    }
    if (conciergeRequest.current !== controller || controller.signal.aborted) return;

    logConciergeQuery(queryText, lang);
    setConciergeHistory((prev) => {
      const filtered = prev.filter((q) => q.toLowerCase() !== queryText.trim().toLowerCase());
      return [queryText.trim(), ...filtered].slice(0, 100);
    });

    const userMessageTimestamp = Date.now();
    const currentMessages = conciergeChatMessages;
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const resp = await fetch("/api/concierge", {
        method: "POST", signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: queryText, language: lang, messages: currentMessages, ...(queryLocation ? { location: queryLocation } : {}) }),
      });
      if (!resp.ok) throw new Error(`HTTP error ${resp.status}`);
      const payload = await resp.json() as ConciergeResponse;
      if (payload.status === 'unavailable') throw new Error('catalog_unavailable');
      if (payload.schemaVersion !== 'concierge-response-v1' || typeof payload.answer !== 'string' || !Array.isArray(payload.cards)) throw new Error('invalid_response');
      if (conciergeRequest.current !== controller || controller.signal.aborted) return;
      const applied = buildConciergeQuerySuccess(currentMessages, queryText, payload, userMessageTimestamp);
      setConciergeMainListIds(resolveConciergeMainListIds(payload));
      setConciergeResponse(applied.response);
      setAnswer(applied.answer);
      setConciergeChatMessages(applied.chatMessages);
      if (payload.action) {
        const placeNameArg = queryText.replace(/^(add place|lagg till stalle|skapa stalle|nytt stalle|tipsa om stalle|tipsa om|tipsa)\s+/i, '').trim();
        if (placeNameArg) setSuperpowerInitialPlaceName(placeNameArg);
        setSuperpowerMode(payload.action);
      }
      if (window.matchMedia("(max-width: 768px)").matches) {
        setMobileViewMode("list");
      }
      window.requestAnimationFrame(() => window.requestAnimationFrame(scrollToConciergeAnswer));
    } catch {
      if (conciergeRequest.current !== controller) return;
      if (!controller.signal.aborted) {
        try {
          // Use loaded places or fetch published places snapshot
          let catalog = places;
          if (!catalog.length) {
            const snapshot = await fetch('/data/places.json', { signal: controller.signal }).then((res) => res.json());
            catalog = Array.isArray(snapshot) ? snapshot : (snapshot.places ?? []);
          }
          if (conciergeRequest.current !== controller || controller.signal.aborted) return;
          const result = retrieveAndSynthesize(queryText, catalog, { language: lang, messages: currentMessages, ...(queryLocation ? { location: queryLocation } : {}) });
          const applied = buildConciergeQuerySuccess(currentMessages, queryText, result, userMessageTimestamp);
          setConciergeMainListIds(resolveConciergeMainListIds(result));
          setConciergeResponse(applied.response);
          setAnswer(applied.answer);
          setConciergeChatMessages(applied.chatMessages);
          if (result.action) {
            const placeNameArg = queryText.replace(/^(add place|lagg till stalle|skapa stalle|nytt stalle|tipsa om stalle|tipsa om|tipsa)\s+/i, '').trim();
            if (placeNameArg) setSuperpowerInitialPlaceName(placeNameArg);
            setSuperpowerMode(result.action);
          }
          if (window.matchMedia("(max-width: 768px)").matches) {
            setMobileViewMode("list");
          }
          window.requestAnimationFrame(() => window.requestAnimationFrame(scrollToConciergeAnswer));
        } catch {
          if (conciergeRequest.current === controller) setAnswer(lang === 'sv' ? 'Katalogen är inte tillgänglig just nu.' : 'The catalog is currently unavailable.');
        }
      } else {
        setAnswer(lang === 'sv' ? 'Conciergen är inte tillgänglig just nu. Försök igen.' : 'The concierge is currently unavailable. Please try again.');
      }
    } finally {
      clearTimeout(timer);
      if (conciergeRequest.current === controller) setAsking(false);
    }
  }

  // Admin fast-track: the venue is already saved in D1; show it now (and pinned)
  // without waiting for the next catalog load, which returns the same d1 id.
  const handleAdminPlaceCreated = (newPlace: PlaceInput) => {
    const [sanitizedPlace] = sanitizeAndAugmentPlaces([newPlace]);
    const placeToAdd = sanitizedPlace ?? newPlace;
    setPlaces((prev) => [placeToAdd, ...prev.filter((place) => !(place.id === placeToAdd.id && place.idNamespace === placeToAdd.idNamespace))]);
    setSelected(placeToAdd.id);
    setMapFocusRequest({ id: placeToAdd.id, timestamp: Date.now() });
  };

  const handleAddPlaceSuperpower = (
    newPlace: PlaceInput,
    initialPhoto?: { url: string; thumbnailUrl: string; caption: string; credit?: string },
  ) => {
    // 1. Check if the new place already exists in the place list
    const duplicate = findDuplicatePlace(newPlace.name, newPlace.area, places);
    if (duplicate) {
      setSelected(duplicate.id);
      setMapFocusRequest({ id: duplicate.id, timestamp: Date.now() });
      setMobileViewMode("map");
      setIsPlaceDetailOpen(false);
      setIsMapCardMinimized(false);
      setIsMapCardClosed(false);
      setKind("All places");
      setCuisine(allCuisines);
      setQuery("");
      setMode("All recommendations");
      setSelectedTags([]);
      setConciergeResponse(null);

      window.requestAnimationFrame(() => {
        window.setTimeout(() => {
          const mapPanel = document.querySelector(".map-panel");
          if (mapPanel && window.matchMedia("(max-width: 768px)").matches) {
            mapPanel.scrollIntoView({ behavior: "smooth", block: "start" });
          } else {
            workspaceRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
          }
        }, 80);
      });

      setAnswer(
        lang === "sv"
          ? `Stället '${duplicate.name}' finns redan i ${duplicate.area}. Vi har markerat och zoomat in på stället i kartan åt dig.`
          : `The venue '${duplicate.name}' is already registered in ${duplicate.area}. We have selected and zoomed to it on the map for you.`,
      );
      return;
    }

    // 2. Not a duplicate: sanitize and add new place
    const [sanitizedPlace] = sanitizeAndAugmentPlaces([newPlace]);
    const placeToAdd = sanitizedPlace ?? newPlace;

    setPlaces((prev) => [placeToAdd, ...prev]);
    setSelected(placeToAdd.id);
    setMapFocusRequest({ id: placeToAdd.id, timestamp: Date.now() });
    setMobileViewMode("map");
    setIsPlaceDetailOpen(false);
    setIsMapCardMinimized(false);

    // Reset conflicting filters so the candidate venue is guaranteed visible in ranked and on map
    setKind("All places");
    setCuisine(allCuisines);
    setQuery("");
    setMode("All recommendations");
    setSelectedTags([]);
    setConciergeResponse(null);

    if (typeof window !== "undefined") {
      try {
        const stored = localStorage.getItem("motkarta_user_places");
        const list: PlaceInput[] = stored ? JSON.parse(stored) : [];
        localStorage.setItem("motkarta_user_places", JSON.stringify([placeToAdd, ...list]));
      } catch {}

      // Keep the local-first experience, but also persist the submission in D1
      // so editors can review it from the admin Candidates page.
      void fetch("/api/submissions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: placeToAdd.name,
          kind: placeToAdd.kind,
          cuisine: placeToAdd.cuisine,
          area: placeToAdd.area,
          address: placeToAdd.address,
          website: placeToAdd.website,
          note: placeToAdd.note,
          latitude: placeToAdd.latitude,
          longitude: placeToAdd.longitude,
        }),
      }).catch(() => {
        // The place remains available locally when the network is unavailable.
      });
    }

    if (initialPhoto) {
      addUserPhoto(placeToAdd.id, initialPhoto);
    }

    window.requestAnimationFrame(() => {
      window.setTimeout(() => {
        const mapPanel = document.querySelector(".map-panel");
        if (mapPanel && window.matchMedia("(max-width: 768px)").matches) {
          mapPanel.scrollIntoView({ behavior: "smooth", block: "start" });
        } else {
          workspaceRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      }, 80);
    });

    setAnswer(
      lang === "sv"
        ? `Superpower aktiverad. Ditt nya oberoende ställe '${placeToAdd.name}' i ${placeToAdd.area} visas nu på kartan för dig och inväntar redaktionell verifiering.`
        : `Superpower activated. Your new independent venue '${placeToAdd.name}' in ${placeToAdd.area} is now shown on the map for you and is pending verification.`,
    );

    // 3. Trigger confirmation toast with thank-you star and admin review notice
    if (placeAddedToastTimer.current) {
      clearTimeout(placeAddedToastTimer.current);
    }
    setPlaceAddedToast({
      placeName: placeToAdd.name,
      area: placeToAdd.area,
    });
    placeAddedToastTimer.current = setTimeout(() => {
      setPlaceAddedToast(null);
    }, 8000);
  };

  const handleAddReviewSuperpower = (placeId: number, rev: { author: string; rating: number; content: string; source: "Community Submission" }) => {
    addUserReview(placeId, rev);
    const targetPlace = places.find((p) => p.id === placeId);
    setSelected(placeId);
    setAnswer(`Superpower aktiverad. Din recension för '${targetPlace?.name ?? "Stället"}' har sparats och inväntar verifiering.`);
  };

  const handleAddPhotoSuperpower = (placeId: number, ph: { url: string; thumbnailUrl: string; caption: string; credit?: string }) => {
    addUserPhoto(placeId, ph);
    const targetPlace = places.find((p) => p.id === placeId);
    setSelected(placeId);
    setAnswer(`📷 Superpower Aktiverad! Ditt foto för '${targetPlace?.name ?? "Stället"}' har lagts till i bildgalleriet!`);
  };

  const handleRatePlaceSuperpower = (placeId: number, rating: number) => {
    handleRatePlace(placeId, rating);
    const targetPlace = places.find((p) => p.id === placeId);
    setSelected(placeId);
    setAnswer(`⭐ Superpower Aktiverad! Ditt betyg (${rating}/5 stjärnor) för '${targetPlace?.name ?? "Stället"}' har sparats!`);
  };

  async function ask() {
    await askWithQuery(concierge);
  }

  async function askFromSearch() {
    const typedQuery = query.trim();
    const searchText = typedQuery || concierge.trim();
    if (!searchText) return;

    if (kind === "Saved") {
      setKind("All places");
    }
    setConcierge(searchText);
    if (typedQuery) {
      setQuery(typedQuery);
    }

    if (typeof window !== "undefined") {
      const isMobile = window.matchMedia("(max-width: 768px)").matches;
      if (isMobile) {
        setMobileTab("map");
        setMobileViewMode("list");
      } else {
        setMobileViewMode("map");
      }
      setActiveDesktopNav("map");
      const scrollToPlaces = () => {
        const target = isMobile
          ? document.getElementById("place-workspace") || document.getElementById("map")
          : document.getElementById("places") || document.getElementById("map");
        if (target) {
          target.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      };
      window.requestAnimationFrame(scrollToPlaces);
      setTimeout(scrollToPlaces, 80);
    }

    await askWithQuery(searchText);

    if (typeof window !== "undefined") {
      setTimeout(() => {
        const isMobile = window.matchMedia("(max-width: 768px)").matches;
        const target = isMobile
          ? document.getElementById("place-workspace") || document.getElementById("map")
          : document.getElementById("places") || document.getElementById("map");
        if (target) {
          target.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      }, 150);
    }
  }

  const handleRefineQuery = (extra: string) => {
    const updated = extra.trim();
    setConcierge(updated);
    setQuery(updated);
    void askWithQuery(updated);
  };

  if (isAdminRoute) {
    return (
      <div className="admin-app-shell admin-concourse-root">
        <AdminReviewPanel
          lang={lang}
          onSetLang={handleSetLang}
          publishedCount={places.length}
          adminSession={adminSession}
          onSessionChange={setAdminSession}
          onLogout={handleGlobalAdminLogout}
          sourcesPanel={
            <CuratedSourcesPanel
              sources={curatedSources}
              isLoading={isSourcesLoading}
              lang={lang}
              onAddSource={() => setSuperpowerMode("add_source")}
            />
          }
        />
        {superpowerMode === "add_source" ? (
          <ConciergeSuperpowerModal
            mode={superpowerMode}
            places={places}
            activePlace={active}
            onClose={() => setSuperpowerMode(null)}
            onAddPlace={handleAddPlaceSuperpower}
          onAdminPlaceCreated={handleAdminPlaceCreated}
            onAddReview={handleAddReviewSuperpower}
            onAddPhoto={handleAddPhotoSuperpower}
            onRatePlace={handleRatePlaceSuperpower}
            onAddSource={handleAddSourceSuperpower}
            lang={lang}
          />
        ) : null}
      </div>
    );
  }

  const renderFloatingConciergeDock = () => {
    if (!asking && !answer && !pendingFilterResetQuery) return null;
    const displayQuery = (pendingFilterResetQuery || activeConciergeQuery || conciergeResponse?.query || "").trim();
    const modeLabel = pendingFilterResetQuery
      ? (lang === "sv" ? "Aktiva filter" : "Active filters")
      : asking
        ? (lang === "sv" ? `Arbetar · ${conciergeProgress.stepCount} steg` : `Working · ${conciergeProgress.stepCount} ${conciergeProgress.stepCount === 1 ? "step" : "steps"}`)
        : conciergeResponse
          ? conciergeModeLabel(conciergeResponse, lang)
          : (lang === "sv" ? "Concierge-svar klart" : "Concierge answer ready");
    const dockSize = conciergeDockSizes[conciergeDockPosition];
    const dockStyle = conciergeAnswerCollapsed
      ? undefined
      : conciergeDockPosition === "bottom"
        ? ({ "--concierge-dock-height": `${dockSize}px` } as CSSProperties)
        : ({ "--concierge-dock-width": `${dockSize}px` } as CSSProperties);
    const resizeLabel = conciergeDockPosition === "bottom"
      ? (lang === "sv" ? "Ändra Concierge-panelens höjd" : "Resize Concierge panel height")
      : (lang === "sv" ? "Ändra Concierge-panelens bredd" : "Resize Concierge panel width");

    return (
      <aside
        className={`concierge-floating-dock${conciergeAnswerCollapsed ? " is-minimized" : ""}${asking ? " is-loading" : ""}`}
        id="concierge-answer"
        aria-label={lang === "sv" ? "Concierge-session" : "Concierge session"}
        data-testid="concierge-floating-dock"
        data-dock-position={conciergeDockPosition}
        style={dockStyle}
      >
        {!conciergeAnswerCollapsed ? (
          <div
            className="concierge-floating-dock-resize-handle"
            role="separator"
            tabIndex={0}
            aria-label={resizeLabel}
            aria-orientation={conciergeDockPosition === "bottom" ? "horizontal" : "vertical"}
            aria-valuenow={dockSize}
            onPointerDown={handleConciergeDockResizeStart}
            onPointerMove={handleConciergeDockResizeMove}
            onPointerUp={handleConciergeDockResizeEnd}
            onPointerCancel={handleConciergeDockResizeEnd}
            onLostPointerCapture={handleConciergeDockResizeEnd}
            onKeyDown={handleConciergeDockResizeKeyDown}
            data-testid="concierge-dock-resize-handle"
          />
        ) : null}
        <div
          className="concierge-floating-dock-header"
          onClick={() => {
            if (conciergeAnswerCollapsed) {
              setConciergeAnswerCollapsed(false);
            }
          }}
        >
          <div className="concierge-floating-dock-meta">
            <span className="concierge-floating-dock-brand">
              <Sparkle size={14} weight="fill" aria-hidden="true" />
              <span>Concierge</span>
            </span>
            <span className="concierge-floating-dock-mode">{modeLabel}</span>
          </div>

          <div className="concierge-floating-dock-controls">
            {displayQuery ? (
              <span className="concierge-floating-dock-query" title={displayQuery}>
                {displayQuery}
              </span>
            ) : null}
            <div
              className="concierge-floating-dock-position-controls"
              role="group"
              aria-label={lang === "sv" ? "Placera Concierge-panel" : "Dock Concierge panel"}
            >
              {([
                ["left", lang === "sv" ? "Fäst till vänster" : "Dock left"],
                ["bottom", lang === "sv" ? "Fäst nedtill" : "Dock bottom"],
                ["right", lang === "sv" ? "Fäst till höger" : "Dock right"],
              ] as const).map(([position, label]) => (
                <button
                  key={position}
                  type="button"
                  className="concierge-floating-dock-position-btn"
                  onClick={() => setConciergeDockPosition(position)}
                  aria-label={label}
                  aria-pressed={conciergeDockPosition === position}
                  title={label}
                  data-testid={`concierge-dock-${position}`}
                >
                  <ConciergeDockPositionIcon position={position} size={16} />
                </button>
              ))}
            </div>
            <button
              type="button"
              className="concierge-floating-dock-btn"
              onClick={(event) => {
                event.stopPropagation();
                setConciergeAnswerCollapsed((prev) => !prev);
              }}
              aria-expanded={!conciergeAnswerCollapsed}
              aria-label={
                conciergeAnswerCollapsed
                  ? (lang === "sv" ? "Expandera Concierge-panel" : "Expand Concierge panel")
                  : (lang === "sv" ? "Minimera Concierge-panel" : "Minimize Concierge panel")
              }
              title={
                conciergeAnswerCollapsed
                  ? (lang === "sv" ? "Expandera" : "Expand")
                  : (lang === "sv" ? "Minimera" : "Minimize")
              }
            >
              {conciergeAnswerCollapsed ? <CaretUp size={14} weight="bold" /> : <CaretDown size={14} weight="bold" />}
            </button>
            <button
              type="button"
              className="concierge-floating-dock-close"
              onClick={(event) => {
                event.stopPropagation();
                dismissConciergeAnswer();
              }}
              aria-label={lang === "sv" ? "Stäng Concierge-session" : "Close Concierge session"}
              title={lang === "sv" ? "Stäng" : "Close"}
              data-testid="concierge-session-close-btn"
            >
              <X size={14} weight="bold" />
              <span>{lang === "sv" ? "Stäng" : "Close"}</span>
            </button>
          </div>
        </div>

        {!conciergeAnswerCollapsed ? (
          <div className="concierge-floating-dock-body">
            {pendingFilterResetQuery ? (
              <div
                className="concierge-filter-prompt concierge-filter-prompt-dark"
                role="alertdialog"
                aria-label={lang === "sv" ? "Nollställ aktiva filter?" : "Reset active filters?"}
              >
                <p className="concierge-filter-prompt-body">
                  {lang === "sv"
                    ? `Du har aktiva filter (${activeFilterLabels.join(", ")}). Vill du nollställa dem för att visa all data för ”${pendingFilterResetQuery}”, annars blir svaren begränsade?`
                    : `You have active filters (${activeFilterLabels.join(", ")}). Reset them to show all data for “${pendingFilterResetQuery}”, otherwise the answers will be limited?`}
                </p>
                <div className="concierge-filter-prompt-actions">
                  <button
                    type="button"
                    className="concierge-filter-prompt-btn-primary"
                    onClick={() => {
                      const nextQuery = pendingFilterResetQuery;
                      resetLimitingFilters();
                      setPendingFilterResetQuery(null);
                      void askWithQuery(nextQuery, { bypassFilterPrompt: true });
                    }}
                  >
                    {lang === "sv" ? "Nollställ filter & visa alla" : "Reset filters & show all"}
                  </button>
                  <button
                    type="button"
                    className="concierge-filter-prompt-btn-secondary"
                    onClick={() => {
                      const nextQuery = pendingFilterResetQuery;
                      setPendingFilterResetQuery(null);
                      void askWithQuery(nextQuery, { bypassFilterPrompt: true });
                    }}
                  >
                    {lang === "sv" ? "Behåll filter" : "Keep current filter"}
                  </button>
                </div>
              </div>
            ) : asking ? (
              <ConciergeProgressIndicator
                queryText=""
                lang={lang}
                stepIndex={conciergeProgress.stepIndex}
                steps={conciergeProgress.steps}
                onCancel={cancelConciergeRequest}
              />
            ) : answer ? (
              <ConciergeAnswerView
                answer={answer}
                response={conciergeResponse ?? undefined}
                places={places}
                onSelectPlace={(id) => {
                  handleSelectPlace(id);
                  if (typeof window !== "undefined" && window.matchMedia("(max-width: 768px)").matches) {
                    setConciergeAnswerCollapsed(true);
                  }
                }}
                onShowList={() => {
                  setConciergeAnswerCollapsed(true);
                  setMobileViewMode("list");
                  setIsMobileBottomSheetHidden(false);
                }}
                onRefineQuery={handleRefineQuery}
                onTriggerAction={(action, prefillName) => {
                  setSuperpowerInitialPlaceName(prefillName);
                  setSuperpowerMode(action);
                }}
                lang={lang}
                messages={conciergeChatMessages}
                hidePlaceCards
                floatingDark
              />
            ) : null}
          </div>
        ) : null}
      </aside>
    );
  };

  const renderConciergePanel = () => (
    <div className="countermap-concierge-panel">
      <div className="countermap-panel-heading">
        <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
          <span className="countermap-panel-icon"><Sparkle size={16} weight="fill" aria-hidden="true" /></span>
          <div>
            <strong>Concierge</strong>
            <small>{lang === "sv" ? "Söker först i verifierade signaler" : "Searches verified signals first"}</small>
          </div>
        </div>
      </div>

      <div className="search-container-relative">
        <label className="countermap-search-label" htmlFor="desktop-discovery-search">
          {lang === "sv" ? "Plats, kök, stadsdel eller fråga" : "Place, cuisine, neighborhood or question"}
        </label>
        <div className="unified-search-input-wrapper">
          {isSearchLoading ? (
            <CircleNotch
              size={18}
              weight="bold"
              className="animate-spin search-loading-spinner"
              aria-hidden="true"
            />
          ) : (
            <MagnifyingGlass size={18} weight="bold" style={{ color: "var(--color-ink)", flexShrink: 0 }} aria-hidden="true" />
          )}
          <input
            id="desktop-discovery-search"
            ref={searchInputRef}
            role="combobox"
            aria-expanded={isSearchFocused && (searchAutocompleteSuggestions.length > 0 || matchingSuggestions.length > 0)}
            aria-autocomplete="list"
            aria-label={lang === "sv" ? "Sök ställe, kök, område eller fråga" : "Search place, cuisine, region or ask"}
            value={query}
            onChange={(event) => {
              const val = event.target.value;
              if (val.trim() && kind === "Saved") {
                setKind("All places");
              }
              setQuery(val);
              setConcierge(val);
              setAutocompleteIndex(-1);
              triggerSearchTypingIndicator(val);
              if (userLocation && DISTANCE_INTENT_REGEX.test(val)) setSortMode('Distance');
            }}
            onKeyDown={handleSearchKeyDown}
            onFocus={() => setIsSearchFocused(true)}
            onBlur={() => setTimeout(() => setIsSearchFocused(false), 250)}
            placeholder={lang === "sv" ? "Sök ställe, kök, stadsdel eller ställ en fråga till concierge..." : "Search place, cuisine, region or ask concierge..."}
          />
          {asking ? (
            <span className="search-loading-pill" role="status" aria-live="polite">
              <CircleNotch size={12} weight="bold" className="animate-spin" aria-hidden="true" />
              <span>{conciergeProgress.currentStep.shortLabel}</span>
            </span>
          ) : null}
          {query.trim() ? (
            <button
              type="button"
              className="search-clear-btn"
              onClick={() => {
                clearTimeout(typingSearchTimerRef.current);
                setIsTypingSearch(false);
                clearConciergeState();
                setAutocompleteIndex(-1);
              }}
              aria-label="Clear search field"
              title={lang === "sv" ? "Rensa fält" : "Clear field"}
            >
              <X size={15} weight="bold" aria-hidden="true" />
            </button>
          ) : null}
          <button
            type="button"
            className="unified-search-ai-btn"
            onClick={() => void askFromSearch()}
            disabled={asking || !(query.trim() || concierge.trim())}
            aria-label={lang === "sv" ? "Fråga concierge" : "Ask concierge"}
            title={lang === "sv" ? "Ställ fråga till AI-Concierge" : "Ask AI Concierge"}
          >
            {asking ? (
              <CircleNotch size={15} className="animate-spin" />
            ) : (
              <Sparkle size={15} weight="bold" />
            )}
            <span>{lang === "sv" ? "Fråga concierge" : "Ask concierge"}</span>
          </button>
          <button
            type="button"
            className={`quick-filter-pill is-action-filter mobile-search-filter-btn ${activeFilterCount > 0 ? "is-primary-active" : ""}`}
            onClick={() => setIsFilterSheetOpen(true)}
            aria-haspopup="dialog"
            aria-expanded={isFilterSheetOpen}
            aria-label={lang === "sv" ? "Filter" : "Filters"}
            title={lang === "sv" ? "Filter" : "Filters"}
          >
            <Faders size={16} weight="bold" />
            <span className="mobile-search-filter-label">{lang === "sv" ? "Filter" : "Filters"}</span>
            {activeFilterCount > 0 ? <span className="quick-filter-badge">{activeFilterCount}</span> : null}
          </button>
        </div>

        {isSearchFocused && (searchAutocompleteSuggestions.length > 0 || matchingSuggestions.length > 0) ? (
          <div className="search-autocomplete-box" role="listbox">
            {searchAutocompleteSuggestions.length > 0 ? (
              <>
                <div className="autocomplete-category-header">
                  {isSearchLoading ? <CircleNotch size={12} weight="bold" className="animate-spin" aria-hidden="true" /> : <Compass size={12} weight="bold" aria-hidden="true" />}
                  <span>
                    {query.trim()
                      ? lang === "sv"
                        ? `MATCHANDE STÄLLEN, KÖK & STADSDELAR (${searchAutocompleteSuggestions.length})`
                        : `MATCHING PLACES, CUISINES & AREAS (${searchAutocompleteSuggestions.length})`
                      : lang === "sv"
                      ? "KÖK, STADSDELAR & STÄLLEN"
                      : "CUISINES, AREAS & PLACES"}
                  </span>
                </div>
                {searchAutocompleteSuggestions.map((item) => {
                  const itemIdx = flatAutocompleteItems.findIndex((f) => f.id === item.id);
                  const isActive = itemIdx === autocompleteIndex;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="option"
                      aria-selected={isActive}
                      className={`autocomplete-item ${isActive ? "active" : ""}`}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        handleSelectAutocompleteItem(item);
                      }}
                      onMouseMove={() => { if (autocompleteIndex !== itemIdx) setAutocompleteIndex(itemIdx); }}
                    >
                      <span style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                        {item.kind === "station" && item.station ? (() => {
                          const stStyle = primaryTransitModeStyle(item.station.modes);
                          return (
                            <span
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                justifyContent: "center",
                                width: "16px",
                                height: "16px",
                                borderRadius: "50%",
                                background: stStyle.color,
                                color: "#fff",
                                fontFamily: "var(--font-mono, monospace)",
                                fontSize: "10px",
                                fontWeight: 800,
                                lineHeight: 1,
                                flexShrink: 0,
                              }}
                              aria-hidden="true"
                            >
                              {stStyle.code}
                            </span>
                          );
                        })() : item.kind === "cuisine" ? (
                          <ForkKnife size={14} weight="bold" aria-hidden="true" style={{ color: "var(--color-water)" }} />
                        ) : item.placeId ? (
                          <MapTrifold size={14} weight="bold" aria-hidden="true" />
                        ) : (
                          <Compass size={14} weight="bold" aria-hidden="true" />
                        )}
                        <span style={{ fontWeight: 600 }}>{item.label}</span>
                      </span>
                      <span className={`autocomplete-type-badge ${item.kind === "cuisine" ? "is-cuisine" : ""}`}>
                        {item.badge}
                      </span>
                    </button>
                  );
                })}
              </>
            ) : null}

            {matchingSuggestions.length > 0 ? (
              <>
                <div
                  className="autocomplete-category-header"
                  style={{
                    marginTop: searchAutocompleteSuggestions.length > 0 ? "8px" : "0",
                    borderTop: searchAutocompleteSuggestions.length > 0 ? "1px solid var(--color-mist)" : "none",
                    paddingTop: "8px",
                  }}
                >
                  <Sparkle size={12} weight="bold" />
                  <span>{lang === "sv" ? "FRÅGA AI-CONCIERGE" : "ASK AI CONCIERGE"}</span>
                </div>
                {matchingSuggestions.map((prompt) => {
                  const promptId = `prompt-${prompt}`;
                  const itemIdx = flatAutocompleteItems.findIndex((f) => f.id === promptId);
                  const isActive = itemIdx === autocompleteIndex;
                  return (
                    <button
                      key={promptId}
                      type="button"
                      role="option"
                      aria-selected={isActive}
                      className={`autocomplete-item ${isActive ? "active" : ""}`}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        handleSelectAutocompleteItem({ value: prompt, isPrompt: true });
                      }}
                      onMouseMove={() => { if (autocompleteIndex !== itemIdx) setAutocompleteIndex(itemIdx); }}
                    >
                      <span style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                        <Sparkle size={13} style={{ color: "var(--color-water)" }} />
                        <span>{prompt}</span>
                      </span>
                      <span
                        className="autocomplete-type-badge"
                        style={{ background: "rgba(37, 99, 235, 0.1)", color: "var(--color-water)" }}
                      >
                        {lang === "sv" ? "Fråga" : "Ask"}
                      </span>
                    </button>
                  );
                })}
              </>
            ) : null}
          </div>
        ) : null}
      </div>

      {showTypingFilterResetHint ? (
        <div className="concierge-filter-hint" role="status" aria-live="polite">
          <span>
            {lang === "sv"
              ? `Aktivt filter (${activeFilterLabels.join(", ")}) kan begränsa svaren. Nollställ för att visa all data?`
              : `Active filter (${activeFilterLabels.join(", ")}) may limit results. Reset to show all data?`}
          </span>
          <button
            type="button"
            className="concierge-filter-hint-btn"
            onClick={resetLimitingFilters}
          >
            {lang === "sv" ? "Nollställ filter" : "Reset filters"}
          </button>
        </div>
      ) : null}

      {!answer ? (
        <>
          <div className="countermap-starter-row" aria-label={lang === "sv" ? "Förslag till concierge" : "Concierge starters"}>
            <span>{lang === "sv" ? "Prova" : "Try"}</span>
            <div>
              {getPopularConciergePrompts(lang).slice(0, 3).map((promptText) => (
                <button
                  key={promptText}
                  type="button"
                  onClick={() => {
                    setQuery(promptText);
                    setConcierge(promptText);
                    if (!window.matchMedia("(max-width: 768px)").matches) {
                      setActiveDesktopNav("map");
                    }
                    void askWithQuery(promptText);
                  }}
                >
                  {promptText}
                  <ArrowRight size={13} weight="bold" aria-hidden="true" />
                </button>
              ))}
            </div>
          </div>

          <div className="unified-superpower-row" aria-label="Concierge superpowers">
            <button type="button" className="superpower-chip-btn" onClick={() => setSuperpowerMode("add_place")}>
              <PlusCircle size={13} weight="bold" /> {lang === "sv" ? "Nytt ställe" : "Add place"}
            </button>
            <button type="button" className="superpower-chip-btn" onClick={() => setSuperpowerMode("add_review")}>
              <Sparkle size={13} weight="bold" /> {lang === "sv" ? "Recension" : "Review"}
            </button>
            <button type="button" className="superpower-chip-btn" onClick={() => setSuperpowerMode("add_photo")}>
              <Image size={13} weight="bold" /> {lang === "sv" ? "Foto" : "Photo"}
            </button>
            <button type="button" className="superpower-chip-btn" onClick={() => setSuperpowerMode("rate_place")}>
              <Star size={13} weight="bold" /> {lang === "sv" ? "Betygsätt" : "Rate"}
            </button>
            {isCmsAdmin ? (
              <button type="button" className="superpower-chip-btn is-admin" onClick={() => setSuperpowerMode("fresh_pick")}>
                <Lightning size={13} weight="bold" /> {lang === "sv" ? "Färskt tips" : "Fresh pick"}
              </button>
            ) : null}
          </div>
        </>
      ) : null}
    </div>
  );

  return (
    <main className={mobileTab === "discover" ? "mobile-tab-discover-active" : ""}>
      {/* Unified Motkarta Top Header */}
      <header className="topbar">
        <a
          className="brand"
          href="#"
          aria-label="MOTKARTA"
          onClick={(e) => {
            e.preventDefault();
            handleResetMobileFilters();
            setActiveDesktopNav("discover");
            window.scrollTo({ top: 0, behavior: "smooth" });
          }}
        >
          <img src="/logo.webp?v=2" alt="MATKARTA STHLM" className="brand-logo" />
          <span className="brand-descriptor">{t.brandDescriptor}</span>
        </a>
        <nav className="editorial-desktop-nav">
          <a
            className={currentDesktopNav === "discover" ? "is-active" : ""}
            href="#"
            onClick={(event) => {
              event.preventDefault();
              setActiveDesktopNav("discover");
              if (kind === "Saved") selectKindFilter("All places");
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
          >
            <Compass size={18} weight={currentDesktopNav === "discover" ? "fill" : "bold"} /> {lang === "sv" ? "Upptäck" : "Discover"}
          </a>
          <a
            className={currentDesktopNav === "map" ? "is-active" : ""}
            href="#map"
            onClick={(e) => {
              e.preventDefault();
              setActiveDesktopNav("map");
              if (kind === "Saved") selectKindFilter("All places");
              scrollToMapWorkspace();
            }}
          >
            <MapTrifold size={18} weight={currentDesktopNav === "map" ? "fill" : "bold"} /> {lang === "sv" ? "Kartan" : "Map"}
          </a>
          <a
            className={currentDesktopNav === "saved" ? "is-active" : ""}
            href="#map"
            onClick={(e) => {
              e.preventDefault();
              setActiveDesktopNav("saved");
              selectKindFilter("Saved");
              scrollToMapWorkspace();
            }}
          >
            <BookmarkSimple size={18} weight={currentDesktopNav === "saved" ? "fill" : "bold"} /> {lang === "sv" ? "Sparade" : "Saved"}
          </a>
          <a
            className={currentDesktopNav === "sources" ? "is-active" : ""}
            href="#sources"
            onClick={(e) => {
              e.preventDefault();
              setActiveDesktopNav("sources");
              if (kind === "Saved") selectKindFilter("All places");
              const el = document.getElementById("sources");
              if (el) el.scrollIntoView({ behavior: "smooth" });
            }}
          >
            <Scroll size={18} weight={currentDesktopNav === "sources" ? "fill" : "bold"} /> {lang === "sv" ? "Källor" : "Sources"}
          </a>
        </nav>
        <div className="topbar-actions">
          <p className="editorial-desktop-nav-note">
            <span>{lang === "sv" ? "Ingen betald placering." : "No paid placement."}</span>
            <strong>
              {t.topbarSlogan}
              <CmsEditFlag cmsKey="topbarSlogan" label="Toppbar: Slogan" />
            </strong>
          </p>
          {adminSession?.admin ? (
            <div className="admin-session-auth topbar-session-auth" aria-live="polite">
              <ShieldCheck size={14} weight="bold" />
              <span>
                {adminSession.email || "Admin"}
              </span>
              <button
                type="button"
                className="admin-review-ghost-btn admin-logout-btn"
                onClick={handleGlobalAdminLogout}
                title={lang === "sv" ? "Logga ut från adminsession" : "Log out of admin session"}
              >
                <SignOut size={14} weight="bold" />
                {adminSession.authMode === "token"
                  ? lang === "sv"
                    ? "Glöm"
                    : "Forget"
                  : lang === "sv"
                    ? "Logga ut"
                    : "Log out"}
              </button>
            </div>
          ) : null}

          {/* Shopping Cart Button */}
          <button
            type="button"
            className={`topbar-cart-btn ${totalCartCount > 0 ? "has-items" : ""}`}
            onClick={() => setIsCartOpen(true)}
            aria-label={lang === "sv" ? "Öppna varukorg" : "Open shopping cart"}
            title={lang === "sv" ? `Varukorg (${totalCartCount})` : `Shopping Cart (${totalCartCount})`}
          >
            <ShoppingCart size={16} weight="bold" />
            <span className="topbar-cart-badge">{totalCartCount}</span>
          </button>

          {/* Sync Devices Icon Button */}
          <button
            type="button"
            className="topbar-sync-btn"
            onClick={() => setIsSyncModalOpen(true)}
            title={lang === "sv" ? "Synka sparade ställen mellan enheter" : "Sync saved places across devices"}
            aria-label={lang === "sv" ? "Synka sparade ställen mellan enheter" : "Sync saved places across devices"}
          >
            <QrCode size={18} weight="bold" />
          </button>

          {/* Compact Single Language Toggle Button */}
          <button
            type="button"
            className="lang-toggle-btn"
            onClick={() => handleSetLang(lang === "sv" ? "en" : "sv")}
            title={lang === "sv" ? "Switch to English" : "Byt till svenska"}
            aria-label={lang === "sv" ? "Switch to English" : "Byt till svenska"}
          >
            <span className={`lang-opt ${lang === "sv" ? "is-active" : ""}`}>SV</span>
            <span className="lang-sep">/</span>
            <span className={`lang-opt ${lang === "en" ? "is-active" : ""}`}>EN</span>
          </button>

          {/* Mobile Hamburger Menu Button at Far Right */}
          <button
            type="button"
            className="mobile-hamburger-btn"
            onClick={() => setIsMobileMenuOpen(true)}
            aria-label={lang === "sv" ? "Öppna meny" : "Open menu"}
            title={lang === "sv" ? "Huvudmeny" : "Main menu"}
          >
            <ListDashes size={20} weight="bold" />
          </button>

          <a
            className="about"
            href="#sources"
            onClick={(e) => {
              e.preventDefault();
              setActiveDesktopNav("sources");
              const el = document.getElementById("sources");
              if (el) el.scrollIntoView({ behavior: "smooth" });
            }}
          >
            <span className={`status-dot status-dot-${dataSource}`} />
            {dataSource === "osm"
              ? t.dataSourceLiveOsm
              : dataSource === "d1"
                ? t.dataSourceLiveD1
                : dataSource === "loading"
                  ? t.dataSourceLoading
                  : t.dataSourceUnavailable}
          </a>
        </div>
      </header>

      <section
        className="editorial-desktop-home"
        aria-labelledby="editorial-home-title"
        data-season={currentSeason}
        style={{ "--editorial-hero-image": `url('${cmsImages.heroImage || seasonalHeroImage}')` } as React.CSSProperties}
      >
        <div className="editorial-hero-media" aria-hidden="true" />
        <CmsImageEditFlag
          imageKey="heroImage"
          label={lang === "sv" ? "Redaktionell Hero-bild" : "Editorial Hero Image"}
          defaultSrc={seasonalHeroImage}
          className="cms-hero-image-flag"
        />
        <div className="editorial-hero-copy">
          <p className="editorial-kicker">
            <span aria-hidden="true" />
            {t.heroKicker}
            <CmsEditFlag cmsKey="heroKicker" label="Redaktionell Hero: Kicker" />
          </p>
          <h1 id="editorial-home-title">
            {t.heroTitle.includes("\n")
              ? t.heroTitle.split("\n").map((part: string, i: number) => (
                  <Fragment key={i}>
                    {i > 0 && <br />}
                    {part}
                  </Fragment>
                ))
              : t.heroTitle}
            <CmsEditFlag cmsKey="heroTitle" label="Redaktionell Hero: Huvudrubrik" />
          </h1>
          <p className="editorial-hero-deck">
            {t.heroDeck}
            <CmsEditFlag cmsKey="heroDeck" label="Redaktionell Hero: Ingress / Deck" />
          </p>
          <div className="editorial-hero-search-wrap">
            <form
              className="editorial-hero-search"
              onSubmit={(event) => {
                event.preventDefault();
                setIsHeroSearchFocused(false);
                void askFromSearch();
              }}
            >
              {isSearchLoading ? (
                <CircleNotch size={22} weight="bold" className="animate-spin search-loading-spinner" aria-hidden="true" />
              ) : (
                <MagnifyingGlass size={22} weight="regular" aria-hidden="true" />
              )}
              <input
                role="combobox"
                aria-expanded={isHeroSearchFocused && (searchAutocompleteSuggestions.length > 0 || matchingSuggestions.length > 0)}
                aria-autocomplete="list"
                aria-label={lang === "sv" ? "Fråga concierge om mat och platser" : "Ask concierge about food and places"}
                value={query}
                onChange={(event) => {
                  const val = event.target.value;
                  setQuery(val);
                  setConcierge(val);
                  setAutocompleteIndex(-1);
                  triggerSearchTypingIndicator(val);
                }}
                onKeyDown={handleSearchKeyDown}
                onFocus={() => setIsHeroSearchFocused(true)}
                onBlur={() => setTimeout(() => setIsHeroSearchFocused(false), 250)}
                placeholder={t.heroSearchPlaceholder}
              />
              {asking ? (
                <span className="search-loading-pill" role="status" aria-live="polite">
                  <CircleNotch size={12} weight="bold" className="animate-spin" aria-hidden="true" />
                  <span>{conciergeProgress.currentStep.shortLabel}</span>
                </span>
              ) : null}
              {query.trim() ? (
                <button
                  type="button"
                  className="editorial-hero-search-clear"
                  onClick={() => {
                    clearTimeout(typingSearchTimerRef.current);
                    setIsTypingSearch(false);
                    setQuery("");
                    clearConciergeState();
                    setAutocompleteIndex(-1);
                  }}
                  aria-label={lang === "sv" ? "Rensa sökning" : "Clear search"}
                  title={lang === "sv" ? "Rensa" : "Clear"}
                >
                  <X size={16} weight="bold" />
                </button>
              ) : null}
              <button
                type="submit"
                className="editorial-hero-concierge-btn"
                disabled={asking || !query.trim()}
                title={lang === "sv" ? "Ställ fråga till AI-Concierge" : "Ask AI Concierge"}
              >
                {asking ? (
                  <CircleNotch size={15} className="animate-spin" />
                ) : (
                  <Sparkle size={15} weight="bold" />
                )}
                <span>{t.heroSearchBtn}</span>
              </button>
              <CmsEditFlag cmsKey="heroSearchBtn" label="Hero Sök: Concierge-knapp" />
            </form>
            {isHeroSearchFocused && (searchAutocompleteSuggestions.length > 0 || matchingSuggestions.length > 0) ? (
              <div className="search-autocomplete-box editorial-hero-autocomplete" role="listbox">
                {searchAutocompleteSuggestions.length > 0 ? (
                  <>
                    <div className="autocomplete-category-header">
                      {isSearchLoading ? <CircleNotch size={12} weight="bold" className="animate-spin" aria-hidden="true" /> : <Compass size={12} weight="bold" aria-hidden="true" />}
                      <span>
                        {query.trim()
                          ? lang === "sv"
                            ? `MATCHANDE STÄLLEN, STATIONER, KÖK & STADSDELAR (${searchAutocompleteSuggestions.length})`
                            : `MATCHING PLACES, STATIONS, CUISINES & AREAS (${searchAutocompleteSuggestions.length})`
                          : lang === "sv"
                          ? "KÖK, STADSDELAR & STÄLLEN"
                          : "CUISINES, AREAS & PLACES"}
                      </span>
                    </div>
                    {searchAutocompleteSuggestions.map((item) => {
                      const itemIdx = flatAutocompleteItems.findIndex((f) => f.id === item.id);
                      const isActive = itemIdx === autocompleteIndex;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          role="option"
                          aria-selected={isActive}
                          className={`autocomplete-item ${isActive ? "active" : ""}`}
                          onMouseDown={(e) => {
                            e.preventDefault();
                            handleSelectAutocompleteItem(item);
                          }}
                          onMouseMove={() => { if (autocompleteIndex !== itemIdx) setAutocompleteIndex(itemIdx); }}
                        >
                          <span style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                            {item.kind === "station" && item.station ? (() => {
                              const stStyle = primaryTransitModeStyle(item.station.modes);
                              return (
                                <span
                                  style={{
                                    display: "inline-flex",
                                    alignItems: "center",
                                    justifyContent: "center",
                                    width: "16px",
                                    height: "16px",
                                    borderRadius: "50%",
                                    background: stStyle.color,
                                    color: "#fff",
                                    fontFamily: "var(--font-mono, monospace)",
                                    fontSize: "10px",
                                    fontWeight: 800,
                                    lineHeight: 1,
                                    flexShrink: 0,
                                  }}
                                  aria-hidden="true"
                                >
                                  {stStyle.code}
                                </span>
                              );
                            })() : item.kind === "cuisine" ? (
                              <ForkKnife size={14} weight="bold" aria-hidden="true" style={{ color: "var(--color-water)" }} />
                            ) : item.placeId ? (
                              <MapTrifold size={14} weight="bold" aria-hidden="true" />
                            ) : (
                              <Compass size={14} weight="bold" aria-hidden="true" />
                            )}
                            <span style={{ fontWeight: 600 }}>{item.label}</span>
                          </span>
                          <span className={`autocomplete-type-badge ${item.kind === "cuisine" ? "is-cuisine" : ""}`}>
                            {item.badge}
                          </span>
                        </button>
                      );
                    })}
                  </>
                ) : null}

                {matchingSuggestions.length > 0 ? (
                  <>
                    <div
                      className="autocomplete-category-header"
                      style={{
                        marginTop: searchAutocompleteSuggestions.length > 0 ? "8px" : "0",
                        borderTop: searchAutocompleteSuggestions.length > 0 ? "1px solid var(--color-mist)" : "none",
                        paddingTop: "8px",
                      }}
                    >
                      <Sparkle size={12} weight="bold" />
                      <span>{lang === "sv" ? "FRÅGA AI-CONCIERGE" : "ASK AI CONCIERGE"}</span>
                    </div>
                    {matchingSuggestions.map((prompt) => {
                      const promptId = `prompt-${prompt}`;
                      const itemIdx = flatAutocompleteItems.findIndex((f) => f.id === promptId);
                      const isActive = itemIdx === autocompleteIndex;
                      return (
                        <button
                          key={promptId}
                          type="button"
                          role="option"
                          aria-selected={isActive}
                          className={`autocomplete-item ${isActive ? "active" : ""}`}
                          onMouseDown={(e) => {
                            e.preventDefault();
                            handleSelectAutocompleteItem({ value: prompt, isPrompt: true });
                          }}
                          onMouseMove={() => { if (autocompleteIndex !== itemIdx) setAutocompleteIndex(itemIdx); }}
                        >
                          <span style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                            <Sparkle size={13} style={{ color: "var(--color-water)" }} />
                            <span>{prompt}</span>
                          </span>
                          <span
                            className="autocomplete-type-badge"
                            style={{ background: "rgba(37, 99, 235, 0.1)", color: "var(--color-water)" }}
                          >
                            {lang === "sv" ? "Fråga" : "Ask"}
                          </span>
                        </button>
                      );
                    })}
                  </>
                ) : null}
              </div>
            ) : null}
          </div>
          <div className="editorial-category-row" aria-label={t.typeFilterLabel}>
            {visibleEstablishmentTypes.filter((item) => ["Restaurant", "Bakery", "Café", "Specialty coffee"].includes(item)).map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => {
                  selectKindFilter(item);
                  setSelectedTags((prev) => prev.filter((tag) => !["Wine bar", "Cocktail bar", "Pub & beer"].includes(tag)));
                  setMobileTab("map");
                  document.getElementById("map")?.scrollIntoView({ behavior: "smooth" });
                }}
              >
                {item === "Restaurant" ? <ForkKnife size={20} weight="bold" /> : null}
                {item === "Bakery" ? <Bread size={20} weight="bold" /> : null}
                {item === "Café" ? <Coffee size={20} weight="bold" /> : null}
                {item === "Specialty coffee" ? <SpecialtyCoffeeIcon size={20} weight="bold" /> : null}
                {kindFilterLabel(item, lang)}
              </button>
            ))}
            {(
              [
                { key: "Wine bar", labelSv: "Vinbar", labelEn: "Wine bar", icon: <Wine size={20} weight="bold" /> },
                { key: "Cocktail bar", labelSv: "Cocktailbar", labelEn: "Cocktail bar", icon: <Martini size={20} weight="bold" /> },
                { key: "Pub & beer", labelSv: "Pub & öl", labelEn: "Pub & beer", icon: <BeerStein size={20} weight="bold" /> },
              ] as const
            ).map((drink) => (
              <button
                key={drink.key}
                type="button"
                onClick={() => {
                  selectKindFilter("All places");
                  setSelectedTags([drink.key]);
                  setMobileTab("map");
                  document.getElementById("map")?.scrollIntoView({ behavior: "smooth" });
                }}
              >
                {drink.icon}
                {lang === "sv" ? drink.labelSv : drink.labelEn}
              </button>
            ))}
          </div>
        </div>
        <div className="editorial-hero-note">
          <span>
            {t.heroNoteLine1}
            <CmsEditFlag cmsKey="heroNoteLine1" label="Hero Notis: Rad 1" />
          </span>
          <strong>
            {t.heroNoteLine2}
            <CmsEditFlag cmsKey="heroNoteLine2" label="Hero Notis: Rad 2" />
          </strong>
          <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <button
              type="button"
              className="countermap-sync-button editorial-hero-sync-btn"
              onClick={() => setIsSyncModalOpen(true)}
              title={lang === "sv" ? "Synka dina enheter utan konto eller inloggning" : "Sync devices without account or login"}
            >
              <QrCode size={18} weight="bold" aria-hidden="true" />
              <span>{t.heroSyncBtn}</span>
              <ArrowRight size={15} weight="bold" aria-hidden="true" />
            </button>
            <CmsEditFlag cmsKey="heroSyncBtn" label="Hero Synk: Knappetikett" />
          </div>
        </div>
      </section>

      <section className="editorial-desktop-feature" aria-label={t.featureHeading}>
        <div className="editorial-feature-copy">
          <p className="editorial-kicker">
            <span aria-hidden="true" />
            {seasonalTheme.kicker[lang]}
            <CmsEditFlag cmsKey="featureKicker" label="Utvalda Omvägar: Kicker" />
          </p>
          <h2>
            {t.featureHeading}
            <CmsEditFlag cmsKey="featureHeading" label="Stockholms Bästa: Rubrik" />
          </h2>
          <div className="editorial-feature-theme" data-theme={seasonalTheme.id}>
            <span className="editorial-feature-theme-badge">{seasonalTheme.themeLabel[lang]}</span>
            {seasonalPlaces.length > 0 ? (
              <span className="editorial-feature-theme-count">
                {seasonalPlaces.length} {lang === "sv" ? "ställen i katalogen" : "live venues"}
              </span>
            ) : null}
          </div>
          <p>
            {seasonalTheme.description[lang]}
            <CmsEditFlag cmsKey="featureDesc" label="Utvalda Omvägar: Beskrivning" />
          </p>
          <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <a
              href="#map"
              onClick={(event) => {
                event.preventDefault();
                clearConciergeState();
                setKind("All places");
                setCuisine(allCuisines);
                setSelectedTags([]);
                setQuery("");
                setSeasonalFilterActive(true);
                setListScope("all");
                setSelected(null);
                setIsPlaceDetailOpen(false);
                setIsMapCardClosed(false);
                setMobileTab("map");
                const isMobile = window.matchMedia("(max-width: 768px)").matches;
                setMobileViewMode(isMobile ? "list" : "map");
                if (!isMobile) {
                  window.requestAnimationFrame(() => {
                    document.getElementById("map")?.scrollIntoView({ behavior: "smooth" });
                  });
                }
              }}
            >
              {seasonalTheme.ctaLabel[lang]}
              <ArrowRight size={16} weight="bold" />
            </a>
            <CmsEditFlag cmsKey="featureLink" label="Utvalda Omvägar: Länk" />
          </div>
        </div>
        <div className="editorial-feature-showcase">
          <div className="editorial-feature-grid">
            {seasonalPlaces.slice(0, 3).map((place, index) => {
              const photoUrls = seasonalPhotos[place.id] ?? [];
              const primarySelection = index === 0 ? selectHeroFeaturePhotos(photoUrls) : { mode: "single" as const, photos: photoUrls.slice(0, 1) };
              const cardVerifiedSources = getPlaceVerifiedSources(place);
              return (
                <button
                  key={place.id}
                  type="button"
                  className={`editorial-feature-card editorial-feature-card-${index + 1}${primarySelection.mode === "landscape-stack" ? " is-stacked" : ""}`}
                  onClick={() => {
                    handleSelectPlace(place.id);
                    setIsMapCardClosed(false);
                    setIsPlaceDetailOpen(false);
                    setMobileTab("map");
                    setMobileViewMode("map");
                    window.requestAnimationFrame(() => scrollToMapWorkspace());
                  }}
                >
                  {cardVerifiedSources.length > 0 ? (
                    <div className="editorial-feature-card-badges">
                      <VerifiedSourceBadgeList sources={cardVerifiedSources} lang={lang} maxVisible={2} variant="pill" interactive={false} countChip />
                    </div>
                  ) : null}
                  {primarySelection.mode === "landscape-stack" ? (
                    <div className="editorial-feature-card-stack">
                      <img src={primarySelection.photos[0]} alt={place.name} referrerPolicy="no-referrer" />
                      <img src={primarySelection.photos[1]} alt={`${place.name} — 2`} referrerPolicy="no-referrer" />
                    </div>
                  ) : primarySelection.photos[0] ? (
                    <img src={primarySelection.photos[0]} alt={place.name} referrerPolicy="no-referrer" />
                  ) : (
                    <div className="editorial-feature-card-placeholder" aria-hidden="true">
                      <span>{place.name}</span>
                    </div>
                  )}
                  <span>
                    <strong>{place.name}</strong>
                    <small>{place.area}</small>
                  </span>
                </button>
              );
            })}
          </div>
          {seasonalPlaces.length > 3 ? (
            <div
              className="editorial-feature-more-list"
              aria-label={lang === "sv" ? `Fler ${seasonalTheme.themeLabel.sv}` : `More ${seasonalTheme.themeLabel.en}`}
            >
              <span className="editorial-feature-more-label">
                {lang === "sv" ? "Fler utvalda:" : "Also featured:"}
              </span>
              {seasonalPlaces.slice(3).map((place) => (
                <button
                  key={place.id}
                  type="button"
                  className="editorial-feature-more-chip"
                  onClick={() => {
                    handleSelectPlace(place.id);
                    setIsMapCardClosed(false);
                    setIsPlaceDetailOpen(false);
                    setMobileTab("map");
                    setMobileViewMode("map");
                    window.requestAnimationFrame(() => scrollToMapWorkspace());
                  }}
                >
                  <span>{place.name}</span>
                  <small>{place.area}</small>
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </section>

      <section
        className="intro countermap-hero"
        aria-labelledby="countermap-hero-heading"
        data-story={activeHeroStoryId}
      >
        <div className="countermap-hero-copy">
          <div className="countermap-hero-eyebrow">
            <span className="countermap-hero-badge-square" aria-hidden="true" />
            <span className="countermap-hero-badge-text">{t.heroBadge}</span>
            <CmsEditFlag cmsKey="heroBadge" label="Hero: Badge" />
          </div>
          <h1 id="countermap-hero-heading">
            <span className="countermap-hero-line">
              {t.titleMain}
              <CmsEditFlag cmsKey="titleMain" label="Hero: Huvudrubrik" />
            </span>
            <span className="countermap-hero-line">
              {t.titleSubPrefix ? <span>{t.titleSubPrefix}</span> : null}
              <span className="countermap-hero-highlight">{t.titleSubHighlight}</span>
            </span>
            <span className="countermap-hero-line countermap-hero-highlight">
              {t.titleSubEnd}
              <CmsEditFlag cmsKey="titleSub" label="Hero: Underrubrik" />
            </span>
          </h1>
          <div className="countermap-hero-copy-foot">
            <div
              className="countermap-hero-manifest"
              role="region"
              aria-label={t.heroManifestBadge}
              data-manifest-en={t.heroManifestEn}
            >
              <div className="countermap-hero-manifest-eyebrow">
                <span className="countermap-hero-manifest-pip" aria-hidden="true" />
                <span className="countermap-hero-manifest-badge">{t.heroManifestBadge}</span>
                <CmsEditFlag cmsKey="heroManifestBadge" label="Manifest: Badge" />
              </div>
              <div className="countermap-hero-manifest-body">
                <p className="countermap-hero-manifest-primary">
                  {t.heroManifestPrimary}
                  <CmsEditFlag cmsKey="heroManifestPrimary" label="Manifest: Primär" />
                </p>
                <p className="countermap-hero-manifest-secondary">
                  {t.heroManifestSecondary}
                  <CmsEditFlag cmsKey="heroManifestSecondary" label="Manifest: Sekundär" />
                </p>
              </div>
            </div>
            <p className="lede">
              {t.ledeLines ? (
                t.ledeLines.map((line, idx) => (
                  <span key={idx} className="lede-line">
                    {line}
                    {idx < t.ledeLines.length - 1 ? <br className="lede-desktop-br" /> : null}
                  </span>
                ))
              ) : (
                t.lede
              )}
              <CmsEditFlag cmsKey="lede" label="Hero: Ingress (Lede)" />
            </p>
            <a className="countermap-hero-jump" href="#map">
              <span>{lang === "sv" ? "Börja upptäcka" : "Start discovering"}</span>
              <ArrowRight size={18} weight="bold" aria-hidden="true" />
            </a>
          </div>
        </div>

        <div className="countermap-stage" aria-label={lang === "sv" ? "Levande motkarta med katalogbilder" : "Living counter-map with catalog photography"}>
          <div className="countermap-stage-head">
            <span>{lang === "sv" ? "Illustrativ kartvy · livekatalog nedan" : "Illustrative map view · live catalog below"}</span>
            <span>{places.length.toLocaleString(lang === "sv" ? "sv-SE" : "en-US")} {lang === "sv" ? "platser" : "places"}</span>
          </div>

          <svg key={activeHeroStoryId} className="countermap-linework" viewBox="0 0 720 500" aria-hidden="true" focusable="false">
            <path d="M-20 82 C92 74 151 111 246 92 S422 31 744 70" />
            <path d="M38 -10 C75 118 84 211 52 515" />
            <path d="M127 -12 C151 115 182 231 148 518" />
            <path d="M246 -14 C223 105 238 226 271 515" />
            <path d="M352 -18 C323 118 351 264 326 520" />
            <path d="M480 -20 C444 123 455 306 508 524" />
            <path d="M614 -22 C576 132 618 300 590 522" />
            <path d="M-18 174 C145 149 273 187 402 148 S608 112 742 155" />
            <path d="M-15 284 C129 255 224 302 360 273 S584 220 742 254" />
            <path d="M-18 410 C116 364 249 418 386 387 S612 335 746 374" />
            <path className="countermap-water-line" d="M-28 348 C93 311 175 332 243 373 S409 456 754 424" />
            <path className="countermap-active-route" pathLength="1" d="M102 404 C154 329 236 327 294 271 S398 160 519 177 S612 207 650 133" />
          </svg>

          <div className="countermap-evidence-markers" aria-hidden="true">
            <span className="countermap-marker countermap-marker-a" />
            <span className="countermap-marker countermap-marker-b" />
            <span className="countermap-marker countermap-marker-c" />
            <span className="countermap-marker countermap-marker-d" />
            <span className="countermap-crosshair"><i /></span>
          </div>

          <div className="countermap-photo-index">
            {DESKTOP_HERO_STORIES.map((story, index) => {
              const isActiveStory = story.id === activeHeroStoryId;
              const isAvailable = places.some((place) => place.id === story.id);
              return (
                <button
                  key={story.id}
                  type="button"
                  className={`countermap-photo-card countermap-photo-card-${index + 1} ${isActiveStory ? "is-active" : ""}`}
                  onClick={() => {
                    if (!isAvailable) return;
                    handleSelectPlace(story.id);
                    document.getElementById("place-workspace")?.scrollIntoView({ behavior: "smooth", block: "start" });
                  }}
                  disabled={!isAvailable}
                  aria-label={lang === "sv" ? `Visa ${story.name} på kartan` : `Show ${story.name} on the map`}
                  title={`${story.name} · ${story.credit}`}
                >
                  <span className="countermap-photo-fallback" aria-hidden="true">{story.name}</span>
                  <img
                    src={story.imageUrl}
                    alt=""
                    loading={index === 0 ? "eager" : "lazy"}
                    referrerPolicy="no-referrer"
                    onError={(event) => event.currentTarget.classList.add("is-missing")}
                  />
                  <span className="countermap-photo-caption">
                    <span>{story.name}</span>
                    <small>{story.area} · {kindFilterLabel(story.kind, lang)}</small>
                  </span>
                </button>
              );
            })}
          </div>

          <div className="countermap-stage-foot">
            <p>{t.subLede}</p>
            <button
              type="button"
              className="countermap-sync-button"
              onClick={() => setIsSyncModalOpen(true)}
              title={lang === "sv" ? "Synka dina enheter utan konto eller inloggning" : "Sync devices without account or login"}
            >
              <QrCode size={18} weight="bold" aria-hidden="true" />
              <span>{lang === "sv" ? "Synka sparade ställen" : "Sync saved places"}</span>
              <ArrowRight size={15} weight="bold" aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>

      <section className={`controls countermap-controls ${controlsOverContent ? "is-over-content" : ""}`} id="map" aria-labelledby="countermap-controls-title">
        <header className="countermap-controls-head">
          <div className="countermap-controls-head-title-row">
            <h2 id="countermap-controls-title">
              {t.controlsHeading}
              <CmsEditFlag cmsKey="controlsHeading" label="Vad låter gott? (Rubrik)" />
            </h2>
            <div className="countermap-selection-readout" aria-live="polite">
              <strong>{ranked.length.toLocaleString(lang === "sv" ? "sv-SE" : "en-US")}</strong>
              <span>
                {t.selectionReadoutPlaces}
                <CmsEditFlag cmsKey="selectionReadoutPlaces" label="Listrubrik: 'ställen i urvalet'" />
              </span>
              <CatalogDebugChip debug={catalogDebug} lang={lang} />
            </div>
          </div>
          <p data-subparagraph-en="Tell us what you're in the mood for. Ask freely or use a few preferences – we'll find great places based on transparent signals.">
            {t.controlsSubparagraph}
            <CmsEditFlag cmsKey="controlsSubparagraph" label="Vad låter gott? (Underrubrik)" />
          </p>
        </header>

        {mobileTab !== "discover" ? (
          <>
            {renderConciergePanel()}
            <div className="mobile-controls-bar">
              <div className="mobile-controls-scroll" role="toolbar" aria-label={lang === "sv" ? "Filter och snabbval" : "Filters and quick selections"}>
                <div className="mobile-type-filters" role="group" aria-label={t.typeFilterLabel}>
                  {(["All places", "Fresh"] as const)
                    .filter((item) => visibleEstablishmentTypes.includes(item))
                    .map((item) => {
                      const isActive = item === "All places" ? activeFilterCount === 0 : kind === item;
                      return (
                        <button
                          key={item}
                          type="button"
                          className={`quick-filter-pill is-editorial-cat ${isActive ? "is-active" : ""}`}
                          aria-pressed={isActive}
                          onClick={() => {
                            if (item === "All places") {
                              handleResetMobileFilters();
                            } else {
                              selectKindFilter(item);
                              setSelectedTags((prev) => prev.filter((tag) => !["Wine bar", "Cocktail bar", "Pub & beer"].includes(tag)));
                            }
                          }}
                        >
                          {item === "Fresh" ? <Lightning size={14} weight="bold" aria-hidden="true" /> : null}
                          {kindFilterLabel(item, lang)}
                        </button>
                      );
                    })}
                  {visibleEstablishmentTypes
                    .filter((item) => ["Restaurant", "Bakery", "Café", "Specialty coffee"].includes(item))
                    .map((item) => (
                      <button
                        key={item}
                        type="button"
                        className={`quick-filter-pill is-editorial-cat ${kind === item ? "is-active" : ""}`}
                        aria-pressed={kind === item}
                        onClick={() => {
                          selectKindFilter(item);
                          setSelectedTags((prev) => prev.filter((tag) => !["Wine bar", "Cocktail bar", "Pub & beer"].includes(tag)));
                        }}
                      >
                        {item === "Restaurant" ? <ForkKnife size={15} weight="bold" aria-hidden="true" /> : null}
                        {item === "Bakery" ? <Bread size={15} weight="bold" aria-hidden="true" /> : null}
                        {item === "Café" ? <Coffee size={15} weight="bold" aria-hidden="true" /> : null}
                        {item === "Specialty coffee" ? <SpecialtyCoffeeIcon size={15} weight="bold" aria-hidden="true" /> : null}
                        <span>{kindFilterLabel(item, lang)}</span>
                      </button>
                    ))}
                  {(
                    [
                      { key: "Wine bar", labelSv: "Vinbar", labelEn: "Wine bar", icon: <Wine size={15} weight="bold" aria-hidden="true" /> },
                      { key: "Cocktail bar", labelSv: "Cocktailbar", labelEn: "Cocktail bar", icon: <Martini size={15} weight="bold" aria-hidden="true" /> },
                      { key: "Pub & beer", labelSv: "Pub & öl", labelEn: "Pub & beer", icon: <BeerStein size={15} weight="bold" aria-hidden="true" /> },
                    ] as const
                  ).map((drink) => {
                    const isDrinkActive = selectedTags.includes(drink.key);
                    return (
                      <button
                        key={drink.key}
                        type="button"
                        className={`quick-filter-pill is-editorial-cat ${isDrinkActive ? "is-active" : ""}`}
                        aria-pressed={isDrinkActive}
                        onClick={() => {
                          if (isDrinkActive) {
                            setSelectedTags((prev) => prev.filter((tag) => tag !== drink.key));
                          } else {
                            selectKindFilter("All places");
                            setSelectedTags([drink.key]);
                          }
                        }}
                      >
                        {drink.icon}
                        <span>{lang === "sv" ? drink.labelSv : drink.labelEn}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </>
        ) : null}

        <button
          type="button"
          className="editorial-desktop-filter-button"
          onClick={() => setIsFilterSheetOpen(true)}
          aria-haspopup="dialog"
          aria-expanded={isFilterSheetOpen}
        >
          <Faders size={22} weight="bold" aria-hidden="true" />
          <span>{lang === "sv" ? "Filter" : "Filters"}</span>
          {activeFilterCount > 0 ? <strong>{activeFilterCount}</strong> : null}
        </button>

        <div className="countermap-filter-panel">
          <div className="countermap-filter-head">
            <div>
              <strong>{lang === "sv" ? "Smakindex" : "Taste index"}</strong>
              <small>{lang === "sv" ? "Urvalet uppdateras direkt" : "Selection updates instantly"}</small>
            </div>
            {(query.trim() || kind !== "All places" || cuisine !== allCuisines || selectedTags.length > 0 || seasonalFilterActive || selectedSourceFilter) ? (
              <div className="countermap-filter-active-actions">
                {seasonalFilterActive ? (
                  <button
                    type="button"
                    className="seasonal-active-filter-pill"
                    onClick={() => setSeasonalFilterActive(false)}
                    title={lang === "sv" ? `Visa alla platser igen` : `Show all places again`}
                  >
                    <span>{seasonalTheme.themeLabel[lang]} ({seasonalPlaces.length})</span>
                    <X size={13} weight="bold" aria-hidden="true" />
                  </button>
                ) : null}
                {selectedSourceFilter ? (
                  <button
                    type="button"
                    className="seasonal-active-filter-pill"
                    onClick={() => setSelectedSourceFilter(null)}
                    title={lang === "sv" ? "Rensa källfilter" : "Clear source filter"}
                  >
                    <span>
                      {selectedSourceFilter.shortLabel} ({verifiedSourceCounts[selectedSourceFilter.id] ?? ranked.length})
                    </span>
                    <X size={13} weight="bold" aria-hidden="true" />
                  </button>
                ) : null}
                {selectedTags.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    className="seasonal-active-filter-pill"
                    onClick={() => handleToggleAttributeTag(tag)}
                    title={lang === "sv" ? `Ta bort filter: ${tag}` : `Remove filter: ${tag}`}
                  >
                    <span>{tag}</span>
                    <X size={13} weight="bold" aria-hidden="true" />
                  </button>
                ))}
                <button
                  type="button"
                  className="countermap-reset-button"
                  onClick={handleResetMobileFilters}
                  title={lang === "sv" ? "Återställ alla filter och sökning" : "Reset all filters"}
                >
                  <X size={14} weight="bold" aria-hidden="true" />
                  {lang === "sv" ? "Rensa allt" : "Reset all"}
                </button>
              </div>
            ) : (
              <span className="countermap-filter-status">{lang === "sv" ? "OFILTRERAT" : "UNFILTERED"}</span>
            )}
          </div>

        <div className="chips countermap-type-chips" aria-label="Filter typ">
          <span className="filter-label">{t.typeFilterLabel}</span>
          <div className="chip-row">
            {visibleEstablishmentTypes.map((item) => {
              const isSelected = item === "All places" ? activeFilterCount === 0 : kind === item;
              return (
              <button
                key={item}
                aria-pressed={isSelected}
                className={isSelected ? "active" : ""}
                onClick={() => (item === "All places" ? handleResetMobileFilters() : selectKindFilter(item))}
                type="button"
              >
                {item === "Restaurant" ? <ForkKnife size={18} weight="bold" aria-hidden="true" /> : null}
                {item === "Bakery" ? <Bread size={18} weight="bold" aria-hidden="true" /> : null}
                {item === "Specialty coffee" ? <SpecialtyCoffeeIcon size={18} weight="bold" aria-hidden="true" /> : null}
                {item === "Café" ? <Coffee size={18} weight="bold" aria-hidden="true" /> : null}
                {item === "All places" ? <MapTrifold size={18} weight="bold" aria-hidden="true" /> : null}
                {item === "Saved" ? <Star size={18} weight="bold" aria-hidden="true" /> : null}
                {item === "Fresh" ? <Lightning size={18} weight="bold" aria-hidden="true" /> : null}
                {kindFilterLabel(item, lang)}
              </button>
              );
            })}
          </div>
        </div>
        <div className="chips cuisine-chips" aria-label="Filter kök">
          <span className="filter-label">{t.cuisineFilterLabel}</span>
          <div className="chip-row">
            {visibleCuisineOptions.map((item) => (
              <button
                key={item}
                aria-pressed={cuisine === item}
                className={cuisine === item ? "active" : ""}
                onClick={() => selectCuisineFilter(item)}
                type="button"
              >
                {cuisineLabel(item, lang)}
              </button>
            ))}
          </div>
        </div>
        <div className="chips feature-chips" aria-label="Filter egenskaper">
          <span className="filter-label">{lang === "sv" ? "Egenskaper" : "Features"}</span>
          <div className="chip-row">
            <button
              className={selectedTags.includes("Hidden gems") ? "active" : ""}
              onClick={() => toggleFeatureFilter("Hidden gems")}
              type="button"
            >
              <Sparkle size={18} weight={selectedTags.includes("Hidden gems") ? "fill" : "bold"} />
              <span>{lang === "sv" ? "Dolda pärlor" : "Hidden gems"}</span>
            </button>
            <button
              className={selectedTags.includes("Dog friendly") ? "active" : ""}
              onClick={() => toggleFeatureFilter("Dog friendly")}
              type="button"
            >
              <PawPrint size={18} weight={selectedTags.includes("Dog friendly") ? "fill" : "bold"} />
              <span>{lang === "sv" ? "Hundvänligt" : "Dog Friendly"}</span>
            </button>
            <button
              className={selectedTags.includes("Wi-Fi") ? "active" : ""}
              onClick={() => toggleFeatureFilter("Wi-Fi")}
              type="button"
            >
              <WifiHigh size={18} weight={selectedTags.includes("Wi-Fi") ? "fill" : "bold"} />
              <span>Wi-Fi</span>
            </button>
            <button
              className={selectedTags.includes("Wine bar") ? "active" : ""}
              onClick={() => toggleFeatureFilter("Wine bar")}
              type="button"
            >
              <Wine size={18} weight={selectedTags.includes("Wine bar") ? "fill" : "bold"} />
              <span>{lang === "sv" ? "Vinbar" : "Wine bar"}</span>
            </button>
            <button
              className={selectedTags.includes("Cocktail bar") ? "active" : ""}
              onClick={() => toggleFeatureFilter("Cocktail bar")}
              type="button"
            >
              <Martini size={18} weight={selectedTags.includes("Cocktail bar") ? "fill" : "bold"} />
              <span>{lang === "sv" ? "Cocktailbar" : "Cocktail bar"}</span>
            </button>
            <button
              className={selectedTags.includes("Pub & beer") ? "active" : ""}
              onClick={() => toggleFeatureFilter("Pub & beer")}
              type="button"
            >
              <BeerStein size={18} weight={selectedTags.includes("Pub & beer") ? "fill" : "bold"} />
              <span>{lang === "sv" ? "Öl & Pub" : "Pub & Beer"}</span>
            </button>
          </div>
        </div>
        </div>
      </section>

      <section className="workspace" id="place-workspace" ref={workspaceRef}>
        <div className={`mobile-bottom-sheet ${mobileViewMode === "list" ? "is-expanded" : ""} ${isMobileBottomSheetHidden ? "is-hidden" : ""}`}>
          <div
            className="mobile-results-header-bar"
            onTouchStart={(e) => {
              const target = e.target as HTMLElement | null;
              if (target && target.closest(".mobile-bottom-sheet-body")) return;
              sheetTouchStartY.current = e.touches[0]?.clientY ?? null;
              sheetTouchStartX.current = e.touches[0]?.clientX ?? null;
            }}
            onTouchEnd={(e) => {
              if (sheetTouchStartY.current === null) return;
              const endY = e.changedTouches[0]?.clientY ?? sheetTouchStartY.current;
              const endX = e.changedTouches[0]?.clientX ?? (sheetTouchStartX.current ?? 0);
              const deltaY = sheetTouchStartY.current - endY;
              const deltaX = (sheetTouchStartX.current ?? endX) - endX;
              sheetTouchStartY.current = null;
              sheetTouchStartX.current = null;
              if (Math.abs(deltaY) > Math.abs(deltaX)) {
                if (deltaY > 45 && mobileViewMode === "map") {
                  setMobileViewMode("list");
                } else if (deltaY < -45 && mobileViewMode === "list") {
                  const listEl = document.querySelector(".mobile-bottom-sheet-body");
                  if (!listEl || listEl.scrollTop <= 5) {
                    pendingScrollToMapOnUnlockRef.current = true;
                    setMobileTab("map");
                    setMobileViewMode("map");
                  }
                }
              }
            }}
          >
            <button
              type="button"
              className={`mobile-bottom-sheet-peek floating-view-toggle-btn ${mobileViewMode === "list" ? "is-active" : ""}`}
              onClick={toggleMobileView}
              aria-controls="place-workspace"
              aria-expanded={mobileViewMode === "list"}
              aria-label={
                mobileViewMode === "map"
                  ? lang === "sv"
                    ? "Växla till lista"
                    : "Switch to list"
                  : lang === "sv"
                    ? "Växla till karta"
                    : "Switch to map"
              }
            >
              <span className="mobile-bottom-sheet-handle" aria-hidden="true" />
              <div className="mobile-bottom-sheet-peek-row">
                <h2 className="mobile-results-count" aria-live="polite">
                  {isInitialPlacesLoading ? (
                    // Spinner sits on the count line, not in a row of its own: the bar must keep
                    // its height when places arrive, or a tap in flight lands on the map instead.
                    <span className="mobile-results-count-loading">
                      <CircleNotch size={16} className="animate-spin" aria-hidden="true" />
                      <span>{placesLoadingCopy.title}</span>
                    </span>
                  ) : mobileViewMode === "list" ? (
                    <>
                      <span>{formatPlaceCount(listScope === "all" ? matchingCount : listDisplayCount)}</span>{" "}
                      <span>- {activeListTitle}</span>
                    </>
                  ) : (
                    <>
                      <span>{formatPlaceCount(hasSearchQuery || conciergePlaces.length > 0 || conciergeResponse || listScope === "all" ? matchingCount : mapDisplayCount)}</span>{" "}
                      <span>{lang === "sv" ? "ställen" : "places"}</span>
                    </>
                  )}
                </h2>
                <span className={`mobile-bottom-sheet-toggle-badge ${mobileViewMode === "map" ? "is-icon-only" : ""}`}>
                  {mobileViewMode === "map" ? (
                    // The Map tab says "Lista"; the bar only hints that it opens upward.
                    <CaretUp size={16} weight="bold" aria-hidden="true" />
                  ) : (
                    <>
                      <MapTrifold size={14} weight="bold" />
                      <span>{lang === "sv" ? "Visa karta" : "Show map"}</span>
                    </>
                  )}
                </span>
              </div>
            </button>

            {isInitialPlacesLoading ? null : matchingCount === 0 && dataSource === "unavailable" ? (
              <p className="mobile-results-count-meta">
                <button
                  type="button"
                  className="mobile-empty-reset-inline-btn"
                  onClick={retryLoadPlaces}
                >
                  {lang === "sv" ? "Kunde inte ladda platser · Försök igen" : "Could not load places · Try again"}
                </button>
              </p>
            ) : matchingCount === 0 && (kind !== "All places" || cuisine !== allCuisines || selectedTags.length > 0 || Boolean(query.trim())) ? (
              <p className="mobile-results-count-meta">
                <button
                  type="button"
                  className="mobile-empty-reset-inline-btn"
                  onClick={handleResetMobileFilters}
                >
                  <X size={12} weight="bold" aria-hidden="true" />
                  <span>
                    {kind === "Saved" && savedPlaceIds.length === 0
                      ? lang === "sv"
                        ? "Inga sparade ställen ännu · Visa alla ställen"
                        : "No saved places yet · Show all places"
                      : lang === "sv"
                        ? "Inga träffar med aktiva filter · Visa alla ställen"
                        : "No matches with active filters · Show all places"}
                  </span>
                </button>
              </p>
            ) : null}

            {mobileViewMode === "list" && !isInitialPlacesLoading ? (
              <div
                className="results-scope-toggle mobile-results-scope-toggle"
                role="group"
                aria-label={lang === "sv" ? "Listomfattning" : "List scope"}
              >
                <button
                  type="button"
                  className={listScope === "map" ? "is-active" : ""}
                  aria-pressed={listScope === "map"}
                  onClick={() => chooseListScope("map")}
                >
                  <span>{lang === "sv" ? "På kartan" : "In map view"}</span>
                  <b>{formatPlaceCount(mapDisplayCount)}</b>
                </button>
                <button
                  type="button"
                  className={listScope === "all" ? "is-active" : ""}
                  aria-pressed={listScope === "all"}
                  onClick={() => chooseListScope("all")}
                >
                  <span>{lang === "sv" ? "Alla träffar" : "All matches"}</span>
                  <b>{formatPlaceCount(matchingCount)}</b>
                </button>
              </div>
            ) : null}

            {mobileViewMode === "list" ? (
              <div className="mobile-rank-ddl-row">
                <button
                  type="button"
                  className={`mobile-ddl-pill ${mode !== "All recommendations" ? "is-active" : ""}`}
                  onClick={() => setMobileRankSheet("visa")}
                >
                  <div className="mobile-ddl-text">
                    <span className="mobile-ddl-label">VISA</span>
                    <span className="mobile-ddl-value">{modeLabel(mode, lang)}</span>
                  </div>
                  <CaretDown size={14} weight="bold" className="mobile-ddl-caret" />
                </button>

                <button
                  type="button"
                  className={`mobile-ddl-pill ${sortMode !== "Motkarta score" ? "is-active" : ""}`}
                  onClick={() => setMobileRankSheet("sortera")}
                >
                  <div className="mobile-ddl-text">
                    <span className="mobile-ddl-label">SORTERA</span>
                    <span className="mobile-ddl-value">{sortModeLabel(sortMode, lang, kind)}</span>
                  </div>
                  <CaretDown size={14} weight="bold" className="mobile-ddl-caret" />
                </button>

                {sortMode === "Surprise me" ? (
                  <button
                    type="button"
                    className="mobile-shuffle-icon-btn"
                    onClick={() => setRandomSeed((value) => value + 1)}
                    title={t.shuffle}
                  >
                    <Shuffle size={15} weight="bold" />
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>

          {mobileViewMode === "list" ? (
            <div className="mobile-bottom-sheet-body">
              {isInitialPlacesLoading ? (
                <div className="mobile-list-loading-state" role="status" aria-live="polite">
                  <CircleNotch size={30} className="animate-spin" aria-hidden="true" />
                  <h3>{placesLoadingCopy.title}</h3>
                  <p>{placesLoadingCopy.body}</p>
                </div>
              ) : (
                <>
                {kind === "Fresh" ? <FreshPicksPanel lang={lang} /> : null}
                <MobilePlaceCardList
                  places={listPlaces}
                  reasonFor={freshReasonFor}
                  isFreshPick={isFreshPick}
                  activePlace={active}
                  savedPlaceIds={savedPlaceIds}
                  likedPlaceIds={likedPlaceIds}
                  userLocation={userLocation}
                  selectedTransitStation={selectedTransitStation}
                  lang={lang}
                  onSelectPlace={(place) => {
                    setSelected(place.id);
                    setIsPlaceDetailOpen(true);
                  }}
                  onToggleSave={handleToggleSavePlace}
                  onResetFilters={handleResetMobileFilters}
                />
                </>
              )}
            </div>
          ) : null}
        </div>

        <div className={`map-panel ${mobileViewMode === "list" ? "mobile-view-hidden" : ""}`}>
          <FoodMap
              places={mapPlaces}
              activePlace={active}
              focusRequest={mapFocusRequest}
              fitAllRequest={mapFitAllRequest}
              transitFocusRequest={transitFocusRequest}
              userLocation={userLocation}
              selectedTransitStation={selectedTransitStation}
              isVisible={mobileTab !== "discover" && !isPlaceDetailOpen}
              onSelect={handleSelectPlace}
              onOpenPlaceDetails={handleOpenPlaceDetails}
              onSelectTransitStation={handleSelectTransitStation}
              onViewportChange={handleMapViewportChange}
              onUserLocated={(loc) => {
                setSelectedTransitStation(null);
                setUserLocation(loc);
                setSortMode("Distance");
              }}
              lang={lang}
            />
          {isInitialPlacesLoading ? (
            <div className="places-loading-overlay" role="status" aria-live="polite">
              <div className="places-loading-card">
                <span className="places-loading-spinner" aria-hidden="true">
                  <img
                    src="/motkarta_drop_divided_black_red.svg"
                    alt=""
                    className="motkarta-axis-spin"
                  />
                </span>
                <div className="places-loading-copy">
                  <strong>{placesLoadingCopy.title}</strong>
                  <span>{placesLoadingCopy.body}</span>
                </div>
              </div>
            </div>
          ) : null}

          {locationToast ? (
            <div className="location-toast" role="status">
              <span>{locationToast}</span>
              <button type="button" onClick={() => setLocationToast(null)}>✕</button>
            </div>
          ) : null}
          <div className="legend map-legend" role="toolbar" aria-label={lang === "sv" ? "Platsfilter på kartan" : "Place filters on map"}>
            <button
              type="button"
              className={`map-legend-btn ${kind === "Specialty coffee" ? "is-active" : ""}`}
              aria-pressed={kind === "Specialty coffee"}
              onClick={() => selectKindFilter(kind === "Specialty coffee" ? "All places" : "Specialty coffee")}
              title={lang === "sv" ? "Filtrera specialkaffe (klicka för att växla)" : "Filter specialty coffee (click to toggle)"}
            >
              <SpecialtyCoffeeIcon size={14} weight="bold" style={{ color: kind === "Specialty coffee" ? "currentColor" : "var(--color-water)" }} />
              <span>{t.legendSpecialty}</span>
            </button>
            <button
              type="button"
              className={`map-legend-btn ${kind === "Bakery" ? "is-active" : ""}`}
              aria-pressed={kind === "Bakery"}
              onClick={() => selectKindFilter(kind === "Bakery" ? "All places" : "Bakery")}
              title={lang === "sv" ? "Filtrera bagerier (klicka för att växla)" : "Filter bakeries (click to toggle)"}
            >
              <Bread size={14} weight="bold" style={{ color: kind === "Bakery" ? "currentColor" : "var(--color-water)" }} />
              <span>{t.legendBakery}</span>
            </button>
            <button
              type="button"
              className={`map-legend-btn ${kind === "Restaurant" ? "is-active" : ""}`}
              aria-pressed={kind === "Restaurant"}
              onClick={() => selectKindFilter(kind === "Restaurant" ? "All places" : "Restaurant")}
              title={lang === "sv" ? "Filtrera restauranger (klicka för att växla)" : "Filter restaurants (click to toggle)"}
            >
              <ForkKnife size={14} weight="bold" style={{ color: kind === "Restaurant" ? "currentColor" : "var(--color-water)" }} />
              <span>{t.legendRestaurant}</span>
            </button>
            {kind !== "All places" && (kind === "Specialty coffee" || kind === "Bakery" || kind === "Restaurant") ? (
              <button
                type="button"
                className="map-legend-clear-btn"
                onClick={() => selectKindFilter("All places")}
                title={lang === "sv" ? "Rensa filter (visa alla)" : "Clear filter (show all)"}
                aria-label={lang === "sv" ? "Rensa filter" : "Clear filter"}
              >
                <X size={12} weight="bold" />
              </button>
            ) : null}
          </div>

          {active && !isMapCardClosed ? (
          <article className={`map-card ${isMapCardMinimized ? "is-minimized" : ""}`}>
            <div className="map-card-header">
              <div className="map-card-header-actions">
                <div className="map-card-action-controls">
                  <button
                    type="button"
                    className="map-card-reaction-btn map-card-reaction-btn-up"
                    onClick={() => setMapCardFeedbackType("up")}
                    title={lang === "sv" ? "Hjälpsam / Bra ställe" : "Helpful / Good place"}
                  >
                    <ThumbsUp size={18} weight="bold" />
                  </button>
                  <button
                    type="button"
                    className="map-card-reaction-btn map-card-reaction-btn-down"
                    onClick={() => setMapCardFeedbackType("down")}
                    title={lang === "sv" ? "Inte bra / Felaktig info" : "Not good / Wrong info"}
                  >
                    <ThumbsDown size={18} weight="bold" />
                  </button>
                  <button
                    type="button"
                    className={`map-card-bookmark-btn ${savedPlaceIds.includes(active.id) ? "is-saved" : ""}`}
                    onClick={() => handleToggleSavePlace(active.id)}
                    aria-label={
                      savedPlaceIds.includes(active.id)
                        ? lang === "sv"
                          ? "Ta bort bokmärke"
                          : "Remove bookmark"
                        : lang === "sv"
                          ? "Spara ställe"
                          : "Save place"
                    }
                  >
                    <BookmarkSimple
                      size={22}
                      weight={savedPlaceIds.includes(active.id) ? "fill" : "bold"}
                    />
                  </button>
                </div>
                <div className="map-card-window-controls">
                  <button
                    type="button"
                    className="map-card-toggle-btn"
                    onClick={() => setIsMapCardMinimized(!isMapCardMinimized)}
                    title={
                      isMapCardMinimized
                        ? lang === "sv"
                          ? "Visa alla detaljer"
                          : "Expand details"
                        : lang === "sv"
                          ? "Minimera kort"
                          : "Minimize card"
                    }
                  >
                    {isMapCardMinimized ? (
                      <>
                        <CaretDown size={14} weight="bold" />
                        <span>{lang === "sv" ? "Visa" : "Expand"}</span>
                      </>
                    ) : (
                      <>
                        <CaretUp size={14} weight="bold" />
                        <span>{lang === "sv" ? "Dölj" : "Minimize"}</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    className="map-card-close-btn"
                    onClick={() => setIsMapCardClosed(true)}
                    title={lang === "sv" ? "Stäng platspanel" : "Close place panel"}
                    aria-label={lang === "sv" ? "Stäng platspanel" : "Close place panel"}
                  >
                    <X size={16} weight="bold" aria-hidden="true" />
                  </button>
                </div>
              </div>
              <div className="map-card-title-meta">
                <span className="map-card-kind-badge">
                  {kindFilterLabel(active.kind, lang)} · {active.area}
                  {userLocation && hasCoordinates(active) ? ` · 📍 ${formatDistance(distanceFromPoint(active, userLocation), lang)}` : ""}
                </span>
                <h3 className="map-card-header-title">{active.name}</h3>
              </div>
            </div>

            {!isMapCardMinimized && (
              <div className="map-card-body">
                {cuisineParts(active).length ? (
                  <div className="cuisine-line" role="group" aria-label={t.cuisineFilterLabel}>
                    {cuisineParts(active).map((c, index) => {
                      const label = cuisineLabel(c, lang);
                      const isActiveCuisine = cuisine === c;
                      return (
                        <Fragment key={c}>
                          {index > 0 ? <span className="cuisine-line-sep" aria-hidden="true">·</span> : null}
                          <button
                            type="button"
                            className={`cuisine-line-btn ${isActiveCuisine ? "is-active" : ""}`}
                            aria-pressed={isActiveCuisine}
                            onClick={() => handleFilterByCuisineFromDetail(c)}
                            title={lang === "sv" ? `Filtrera listan på ${label}` : `Filter list by ${label}`}
                          >
                            {label}
                          </button>
                        </Fragment>
                      );
                    })}
                  </div>
                ) : null}
                {active.website && /^https?:\/\//i.test(active.website) ? (
                  <div className="map-card-top-website" style={{ marginBottom: "8px" }}>
                    <a
                      href={active.website}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="external-map-btn"
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "6px",
                        padding: "5px 10px",
                        border: "1px solid var(--color-mist)",
                        background: "var(--color-white)",
                        color: "#2563EB",
                        fontFamily: "var(--font-mono)",
                        fontSize: "12px",
                        fontWeight: 600,
                        textDecoration: "none",
                      }}
                    >
                      <Globe size={14} weight="bold" aria-hidden="true" />
                      <span>{lang === "sv" ? "Hemsida" : "Website"}</span>
                      <ArrowSquareOut size={13} weight="bold" aria-hidden="true" />
                    </a>
                  </div>
                ) : null}
                <div
                  className={`map-card-photo-container ${!activeCardPhoto ? "map-card-photo-container-dummy" : ""}`}
                >
                  <img
                    src={activeCardPhoto?.url ?? DUMMY_PLACE_IMAGE_URL}
                    alt={activeCardPhoto?.caption || active.name}
                    className={`map-card-hero-photo ${!activeCardPhoto ? "map-card-hero-photo-dummy" : ""}`}
                    style={activeCardPhoto ? heroImageStyle(activeCardPhoto) : undefined}
                    loading="eager"
                    onError={(event) => {
                      event.currentTarget.src = DUMMY_PLACE_IMAGE_URL;
                      event.currentTarget.classList.add("map-card-hero-photo-dummy");
                    }}
                  />
                </div>
                {(() => {
                  const activeVerifiedSources = getPlaceVerifiedSources(active);
                  if (activeVerifiedSources.length === 0) return null;
                  return (
                    <div className="map-card-verified-badges" style={{ marginBottom: "8px" }}>
                      <VerifiedSourceBadgeList
                        sources={activeVerifiedSources}
                        lang={lang}
                        maxVisible={3}
                        variant="pill"
                        countChip
                        onFilterBySource={handleFilterByVerifiedSource}
                        sourceCounts={verifiedSourceCounts}
                      />
                    </div>
                  );
                })()}
                <div className="tag-row">
                  {(() => {
                    const hours = openingHoursFact(active, lang);
                    const price = priceFact(active, lang);
                    const wifi = wifiFact(active, lang);
                    const nearestStations = getNearestTransit(active, 2);
                    return (
                      <>
                        <span className={`place-fact-chip ${hours.isPlaceholder ? "is-placeholder" : ""}`} title={hours.title}>
                          <Clock size={13} weight="bold" aria-hidden="true" />
                          <span>{hours.label}</span>
                        </span>
                        <span className={`place-fact-chip ${price.isPlaceholder ? "is-placeholder" : ""}`} title={price.title}>
                          <CurrencyCircleDollar size={13} weight="bold" aria-hidden="true" />
                          <span>{price.label}</span>
                        </span>
                        <span className={`place-fact-chip ${wifi.isPlaceholder ? "is-placeholder" : ""}`} title={wifi.title}>
                          <WifiHigh size={13} weight="bold" aria-hidden="true" />
                          <span>{wifi.label}</span>
                        </span>
                        {nearestStations.map((st) => {
                          const style = primaryTransitModeStyle(st.modes);
                          const modeLabel = formatTransitModesLabel(st.modes, lang);
                          return (
                            <span
                              key={`transit-${st.name}`}
                              className="place-fact-chip place-transit-chip"
                              title={`${lang === "sv" ? "Närmaste SL-station" : "Nearest SL station"}: ${st.name} (${modeLabel}, ${formatTransitDistance(st.distanceM)})`}
                            >
                              <span
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  justifyContent: "center",
                                  width: "15px",
                                  height: "15px",
                                  borderRadius: "3px",
                                  background: style.color,
                                  color: "#fff",
                                  fontSize: "10px",
                                  fontWeight: 800,
                                  lineHeight: 1,
                                  flexShrink: 0,
                                }}
                                aria-hidden="true"
                              >
                                {style.code}
                              </span>
                              <span>{st.name} · {formatTransitDistance(st.distanceM)}</span>
                            </span>
                          );
                        })}
                      </>
                    );
                  })()}
                  {curatedAttributeTags(active.tags, lang).map((tag: string) => {
                    const isTagActive = selectedTags.some((t) => t.toLowerCase() === tag.toLowerCase());
                    return (
                      <button
                        key={tag}
                        type="button"
                        className={`map-card-tag-btn${isTagActive ? " is-active" : ""}`}
                        aria-pressed={isTagActive}
                        onClick={() => handleToggleAttributeTag(tag)}
                        title={
                          isTagActive
                            ? lang === "sv"
                              ? `Ta bort filter: ${tag}`
                              : `Remove filter: ${tag}`
                            : lang === "sv"
                              ? `Filtrera kartan på ${tag}`
                              : `Filter map by ${tag}`
                        }
                      >
                        <span>{tag}</span>
                        {isTagActive ? <X size={11} weight="bold" aria-hidden="true" /> : null}
                      </button>
                    );
                  })}
                </div>
                <div className="map-card-action-row">
                  <button
                    type="button"
                    className="map-card-add-photo-btn"
                    onClick={() => setIsUserPhotoUploadOpen(true)}
                  >
                    <Camera size={15} weight="bold" />
                    {lang === "sv" ? "Lägg till bild" : "Add a photo"}
                  </button>
                  <button
                    type="button"
                    className={`map-card-view-on-map-btn ${selected === active.id && !isMapCardClosed ? "is-already-on-map" : ""}`}
                    disabled={selected === active.id && !isMapCardClosed}
                    title={
                      selected === active.id && !isMapCardClosed
                        ? lang === "sv"
                          ? "Redan vald i kartvyn"
                          : "Already selected in map view"
                        : lang === "sv"
                          ? "Visa stället på kartan"
                          : "View place on map"
                    }
                    onClick={() => handleViewPlaceOnMap(active)}
                  >
                    {lang === "sv" ? "Visa på kartan" : "View on map"}
                  </button>
                </div>
                <MotkartaScoreWidget
                  scores={active.scores}
                  overallScore={modeScore(active, mode)}
                  lang={lang}
                />
                <div
                  className="user-rating-bar"
                  style={{
                    marginTop: "12px",
                    paddingTop: "12px",
                    borderTop: "1px solid var(--color-mist)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    flexWrap: "wrap",
                    gap: "10px",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                    <span
                      style={{
                        fontFamily: "var(--font-mono)",
                        fontSize: "11px",
                        fontWeight: 600,
                        textTransform: "uppercase",
                        letterSpacing: "0.06em",
                        color: "var(--color-ink)",
                      }}
                    >
                      {lang === "sv" ? "Ditt betyg:" : "Your rating:"}
                    </span>
                    <div style={{ display: "flex", gap: "3px" }}>
                      {[1, 2, 3, 4, 5].map((star) => {
                        const currentRating = userRatings[active.id] ?? 0;
                        const isFilled = currentRating >= star;
                        return (
                          <button
                            key={star}
                            type="button"
                            onClick={() => handleRatePlace(active.id, star)}
                            style={{
                              background: "none",
                              border: "none",
                              padding: "2px",
                              cursor: "pointer",
                              display: "inline-flex",
                            }}
                            title={lang === "sv" ? `Ge ${star} av 5 stjärnor` : `Rate ${star} out of 5 stars`}
                          >
                            <Star
                              size={18}
                              weight={isFilled ? "fill" : "regular"}
                              style={{ color: isFilled ? "#F59E0B" : "var(--color-mist)" }}
                            />
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleToggleSavePlace(active.id)}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "6px",
                      padding: "6px 12px",
                      background: savedPlaceIds.includes(active.id) ? "var(--color-ink)" : "var(--color-white)",
                      color: savedPlaceIds.includes(active.id) ? "var(--color-paper)" : "var(--color-ink)",
                      border: "1px solid var(--color-mist)",
                      fontFamily: "var(--font-mono)",
                      fontSize: "11px",
                      fontWeight: 600,
                      cursor: "pointer",
                      transition: "all var(--motion-fast)",
                    }}
                  >
                    <Star
                      size={14}
                      weight={savedPlaceIds.includes(active.id) ? "fill" : "bold"}
                      style={{ color: savedPlaceIds.includes(active.id) ? "#F59E0B" : "currentColor" }}
                    />
                    {savedPlaceIds.includes(active.id)
                      ? lang === "sv"
                        ? "Sparad"
                        : "Saved"
                      : lang === "sv"
                        ? "Spara ställe"
                        : "Save place"}
                  </button>
                </div>

                <VerificationBar place={active} lang={lang} />
                <div className="curated-attribution-box">
                  <div className="curated-attribution-title">
                    <ShieldCheck size={14} style={{ color: "var(--color-water)" }} />
                    {t.attributionTitle}
                    <CmsEditFlag cmsKey="attributionTitle" label="Källtillskrivning: Rubrik" />
                  </div>
                  <div className="curated-attribution-body">
                    {t.attributionBody}
                    <CmsEditFlag cmsKey="attributionBody" label="Källtillskrivning: Text" />
                  </div>
                </div>
                <ExternalMapLinks
                  place={active}
                  lang={lang}
                  onDirectionRequest={() =>
                    recordRecommendationEvents([
                      { establishmentId: active.id, eventType: "direction_request", queryContext: { surface: "place_detail" } },
                    ])
                  }
                />
                {active.discoveryReasons?.length ? (
                  <ul className="reason-list" aria-label="Discovery score reasons">
                    {active.discoveryReasons.slice(0, 3).map((reason: string) => (
                      <li key={reason} style={{ display: "flex", alignItems: "flex-start", gap: "6px" }}>
                        <PlusCircle size={14} weight="fill" style={{ color: "var(--orange)", flexShrink: 0, marginTop: "2px" }} />
                        <span>{reason}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
                <small>
                  {active.evidence.confidence === "High" ? t.confidenceHigh : active.evidence.confidence === "Medium" ? t.confidenceMed : t.confidenceLow} · {active.evidenceLabel}
                </small>
                <p className="source-line">
                  {t.sourceLabel}: {active.sourceName ?? "OpenStreetMap"} · {t.lastUpdatedLabel}: {formatUpdatedDate(active.lastUpdated)}
                </p>
                <LazyPlaceMediaDrawer
                  place={active}
                  lang={lang}
                  excludePhotoId={activeCardPhoto?.id}
                  excludePhotoUrl={activeCardPhoto?.url}
                  excludeFirstPhoto={false}
                />
              </div>
            )}
          </article>
          ) : null}
        </div>

        <aside className="results" id="places">

          <div className="results-head">
            <div className="results-summary">
              <p className="eyebrow results-eyebrow">{t.eyebrow}</p>
              <div className="results-count-row">
                <h2>
                  {isInitialPlacesLoading ? (
                    <span>{placesLoadingCopy.title}</span>
                  ) : listScope === "all" ? (
                    <>
                      <span>{formatPlaceCount(matchingCount)}</span>{" "}
                      <span>- {activeListTitle}</span>
                    </>
                  ) : (
                    <>
                      <span>{formatPlaceCount(mapDisplayCount)}</span> <span>{t.placesOnMap}</span>
                    </>
                  )}
                </h2>
                {isInitialPlacesLoading ? (
                  <small className="results-loading-inline">
                    <CircleNotch size={13} className="animate-spin" aria-hidden="true" />
                    <span>{placesLoadingCopy.short}</span>
                  </small>
                ) : null}
              </div>
              {!isInitialPlacesLoading ? (
                <div
                  className="results-scope-toggle"
                  role="group"
                  aria-label={lang === "sv" ? "Listomfattning" : "List scope"}
                >
                  <button
                    type="button"
                    className={listScope === "map" ? "is-active" : ""}
                    aria-pressed={listScope === "map"}
                    onClick={() => chooseListScope("map")}
                  >
                    <span>{lang === "sv" ? "På kartan" : "In map view"}</span>
                    <b>{formatPlaceCount(mapDisplayCount)}</b>
                  </button>
                  <button
                    type="button"
                    className={listScope === "all" ? "is-active" : ""}
                    aria-pressed={listScope === "all"}
                    onClick={() => chooseListScope("all")}
                  >
                    <span>{lang === "sv" ? "Alla träffar" : "All matches"}</span>
                    <b>{formatPlaceCount(matchingCount)}</b>
                  </button>
                </div>
              ) : null}
              {selectedTransitStation ? (() => {
                const stationStyle = primaryTransitModeStyle(selectedTransitStation.modes);
                return (
                  <div className="transit-station-anchor-pill" role="status" aria-live="polite">
                    <span
                      className="transit-station-anchor-badge"
                      style={{ background: stationStyle.color }}
                      aria-hidden="true"
                    >
                      {stationStyle.code}
                    </span>
                    <span className="transit-station-anchor-label">
                      <strong>{selectedTransitStation.name}</strong>
                      <span> · {lang === "sv" ? "Närmaste ställen" : "Closest places"}</span>
                    </span>
                    <button
                      type="button"
                      className="transit-station-anchor-clear"
                      onClick={() => setSelectedTransitStation(null)}
                      aria-label={lang === "sv" ? "Rensa vald station" : "Clear selected station"}
                      title={lang === "sv" ? "Rensa vald station" : "Clear selected station"}
                    >
                      <X size={13} weight="bold" aria-hidden="true" />
                    </button>
                  </div>
                );
              })() : null}
            </div>
            <div className="rank-controls">
              <label className="rank-control">
                <span>{t.resultModeControlLabel}</span>
                <select value={mode} onChange={(event) => setMode(event.target.value as Mode)}>
                  {visibleModes.map((item) => (
                    <option key={item} value={item}>{modeLabel(item, lang)}</option>
                  ))}
                </select>
                <small>{t.resultModeControlHint}</small>
              </label>
              <label className="rank-control">
                <span>{t.resultSortControlLabel}</span>
                <select value={sortMode} onChange={(event) => setSortMode(event.target.value as SortMode)}>
                  {sortModesForKind(kind).map((item) => (
                    <option key={item} value={item}>{sortModeLabel(item, lang, kind)}</option>
                  ))}
                </select>
                <small>{t.resultSortControlHint}</small>
              </label>
              {sortMode === "Surprise me" ? (
                <button
                  type="button"
                  onClick={() => setRandomSeed((value) => value + 1)}
                  className="rank-shuffle-button"
                >
                  <Shuffle size={13} weight="bold" /> {t.shuffle}
                </button>
              ) : null}
            </div>
          </div>
          <p className="formula">
            {mode === "Hidden gems"
              ? t.formulaHiddenGems
              : mode === "Popular now"
                ? t.formulaPopularNow
                : mode === "Quality first"
                  ? t.formulaQualityFirst
                  : mode === "Expert selected"
                    ? t.formulaExpertSelected
                    : mode === "Most verified"
                      ? t.formulaMostVerified
                  : t.formulaDefault}
          </p>
          <div className="principles" id="principles" aria-label="Ranking principles">
            <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
              <Check size={13} weight="bold" style={{ color: "var(--color-water)" }} /> {t.principle1}
              <CmsEditFlag cmsKey="principle1" label="Princip 1: Ingen betald ranking" />
            </span>
            <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
              <Check size={13} weight="bold" style={{ color: "var(--color-water)" }} /> {t.principle2}
              <CmsEditFlag cmsKey="principle2" label="Princip 2: Recensionsvolym" />
            </span>
            <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
              <Check size={13} weight="bold" style={{ color: "var(--color-water)" }} /> {t.principle3}
              <CmsEditFlag cmsKey="principle3" label="Princip 3: Klickpopularitet" />
            </span>
          </div>
          {isInitialPlacesLoading ? (
            <div className="results-list-loading" role="status" aria-live="polite">
              <div className="results-list-loading-copy">
                <CircleNotch size={18} className="animate-spin" aria-hidden="true" />
                <div>
                  <strong>{placesLoadingCopy.title}</strong>
                  <span>{placesLoadingCopy.body}</span>
                </div>
              </div>
              {[0, 1, 2, 3, 4].map((item) => (
                <div className="results-loading-row" key={item}>
                  <span />
                  <div>
                    <i />
                    <b />
                    <em />
                  </div>
                  <strong />
                </div>
              ))}
            </div>
          ) : (
            <>
            {kind === "Fresh" ? <FreshPicksPanel lang={lang} /> : null}
            <PlaceResultList
              places={listPlaces}
              reasonFor={freshReasonFor}
                  isFreshPick={isFreshPick}
              activePlace={active}
              savedPlaceIds={savedPlaceIds}
              userLocation={userLocation}
              selectedTransitStation={selectedTransitStation}
              conciergeGeoById={conciergeGeoById}
              mode={mode}
              lang={lang}
              hasSearchQuery={hasSearchQuery}
              searchQuery={query}
              noResultsTitle={t.noSearchResultsTitle}
              noResultsText={t.noSearchResultsText}
              totalScoreLabel={t.totalScoreLabel}
              onSelectPlace={(place, index) => {
                setSelected(place.id);
                setIsMapCardClosed(false);
                setIsMapCardMinimized(false);
      setIsMapCardClosed(false);
                recordRecommendationEvents([
                  {
                    establishmentId: place.id,
                    eventType: "profile_view",
                    resultPosition: index,
                    queryContext: { surface: "results" },
                  },
                ]);
              }}
              onToggleSave={handleToggleSavePlace}
            />
            </>
          )}
        </aside>
      </section>

      <section className="concierge" id="concierge">
        <div>
          <p className="eyebrow">
            {t.conciergeEyebrow}
            <CmsEditFlag cmsKey="conciergeEyebrow" label="Concierge: Ögonbryn" />
          </p>
          <h2>
            {t.conciergeHeadingMain} <i>{t.conciergeHeadingItalic}</i>
            <br />
            {t.conciergeHeadingSub}
            <CmsEditFlag cmsKey="conciergeHeadingMain" label="Concierge: Rubrik" />
          </h2>
          <p>
            {t.conciergeDesc}
            <CmsEditFlag cmsKey="conciergeDesc" label="Concierge: Beskrivning" />
          </p>
          <div className="superpower-chips" aria-label="Concierge superpowers">
            <button type="button" className="superpower-chip-btn" onClick={() => setSuperpowerMode("add_place")}>
              <PlusCircle size={14} weight="bold" /> {lang === "sv" ? "➕ Lägg till nytt ställe" : "➕ Add new place"}
            </button>
            <button type="button" className="superpower-chip-btn" onClick={() => setSuperpowerMode("add_review")}>
              <Sparkle size={14} weight="bold" /> {lang === "sv" ? "✍️ Skriv recension" : "✍️ Write review"}
            </button>
            <button type="button" className="superpower-chip-btn" onClick={() => setSuperpowerMode("add_photo")}>
              <Image size={14} weight="bold" /> {lang === "sv" ? "📷 Lägg till foto" : "📷 Add photo"}
            </button>
            <button type="button" className="superpower-chip-btn" onClick={() => setSuperpowerMode("rate_place")}>
              <Star size={14} weight="bold" /> {lang === "sv" ? "⭐ Betygsätt ställe" : "⭐ Rate place"}
            </button>
            {isCmsAdmin ? (
              <button type="button" className="superpower-chip-btn is-admin" onClick={() => setSuperpowerMode("fresh_pick")}>
                <Lightning size={14} weight="bold" /> {lang === "sv" ? "Färskt tips" : "Fresh pick"}
              </button>
            ) : null}
          </div>
        </div>
        <div className="concierge-showcase-box">
          <div className="concierge-showcase-header">
            <Sparkle size={14} weight="bold" style={{ color: "var(--color-water)" }} />
            <span>{t.conciergeShowcaseHeader || (lang === "sv" ? "Populära frågor att ställa i sökfältet" : "Popular questions to ask in the search bar")}</span>
            <CmsEditFlag cmsKey="conciergeShowcaseHeader" label="Concierge: Frågemoln Rubrik" />
          </div>
          <div className="concierge-prompt-cloud">
            {getPopularConciergePrompts(lang).slice(0, 6).map((promptText) => (
              <button
                key={promptText}
                type="button"
                className="concierge-prompt-pill"
                onClick={() => {
                  setQuery(promptText);
                  setConcierge(promptText);
                  if (!window.matchMedia("(max-width: 768px)").matches) {
                    setActiveDesktopNav("map");
                  }
                  workspaceRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
                  void askWithQuery(promptText);
                }}
              >
                <MagnifyingGlass size={13} style={{ color: "var(--color-water)", flexShrink: 0 }} />
                <span>{promptText}</span>
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="method" id="method">
        <div>
          <p className="eyebrow">
            {t.methodEyebrow}
            <CmsEditFlag cmsKey="methodEyebrow" label="Metod: Ögonbryn" />
          </p>
          <h2>
            {t.methodHeadingMain}
            <br />
            {t.methodHeadingSub}
            <CmsEditFlag cmsKey="methodHeadingMain" label="Metod: Huvudrubrik" />
          </h2>
        </div>
        <div className="method-grid">
          <article>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
              <b>01</b>
              <Sliders size={20} weight="bold" style={{ color: "var(--color-water)" }} />
            </div>
            <h3>
              {t.method01Title}
              <CmsEditFlag cmsKey="method01Title" label="Metod 01: Rubrik" />
            </h3>
            <p>
              {t.method01Desc}
              <CmsEditFlag cmsKey="method01Desc" label="Metod 01: Beskrivning" />
            </p>
          </article>
          <article>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
              <b>02</b>
              <Scales size={20} weight="bold" style={{ color: "var(--color-water)" }} />
            </div>
            <h3>
              {t.method02Title}
              <CmsEditFlag cmsKey="method02Title" label="Metod 02: Rubrik" />
            </h3>
            <p>
              {t.method02Desc}
              <CmsEditFlag cmsKey="method02Desc" label="Metod 02: Beskrivning" />
            </p>
          </article>
          <article>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
              <b>03</b>
              <Certificate size={20} weight="bold" style={{ color: "var(--color-water)" }} />
            </div>
            <h3>
              {t.method03Title}
              <CmsEditFlag cmsKey="method03Title" label="Metod 03: Rubrik" />
            </h3>
            <p>
              {t.method03Desc}
              <CmsEditFlag cmsKey="method03Desc" label="Metod 03: Beskrivning" />
            </p>
          </article>
          <article>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
              <b>04</b>
              <Sparkle size={20} weight="bold" style={{ color: "var(--color-water)" }} />
            </div>
            <h3>
              {t.method04Title}
              <CmsEditFlag cmsKey="method04Title" label="Metod 04: Rubrik" />
            </h3>
            <p>
              {t.method04Desc}
              <CmsEditFlag cmsKey="method04Desc" label="Metod 04: Beskrivning" />
            </p>
          </article>
        </div>
        <div className="disclaimer">
          {t.dataNoteLabel}
          <span>{t.dataNoteText}</span>
          <CmsEditFlag cmsKey="dataNoteText" label="Källnotering: Text" />
        </div>
      </section>

      <div style={{ padding: "0 6vw 40px", background: "var(--color-paper)" }}>
        <CuratedSourcesPanel
          sources={curatedSources}
          isLoading={isSourcesLoading}
          lang={lang}
        />
      </div>

      <MerchPanel
        lang={lang}
        cart={cart}
        onAddToCart={handleAddToCart}
        onOpenCart={() => setIsCartOpen(true)}
      />

      {superpowerMode && superpowerMode !== "add_source" ? (
        <ConciergeSuperpowerModal
          mode={superpowerMode}
          places={places}
          activePlace={active}
          initialPlaceName={superpowerInitialPlaceName}
          onClose={() => {
            setSuperpowerMode(null);
            setSuperpowerInitialPlaceName(undefined);
          }}
          onAddPlace={handleAddPlaceSuperpower}
          onAdminPlaceCreated={handleAdminPlaceCreated}
          onAddReview={handleAddReviewSuperpower}
          onAddPhoto={handleAddPhotoSuperpower}
          onRatePlace={handleRatePlaceSuperpower}
          onAddSource={handleAddSourceSuperpower}
          lang={lang}
        />
      ) : null}

      <PreloaderModal
        isOpen={showPreloader}
        onClose={handleClosePreloader}
        lang={lang}
      />

      <OnboardingModal
        isOpen={showOnboarding}
        onClose={handleCloseOnboarding}
        onOpenConcierge={focusSearchInput}
        onOpenSyncModal={() => setIsSyncModalOpen(true)}
        lang={lang}
      />

      <CartDrawer
        isOpen={isCartOpen}
        onClose={() => setIsCartOpen(false)}
        cart={cart}
        onUpdateQuantity={handleUpdateCartQty}
        onRemoveItem={handleRemoveCartItem}
        lang={lang}
      />

      <MobileFilterBottomSheet
        isOpen={isFilterSheetOpen}
        onClose={() => setIsFilterSheetOpen(false)}
        kind={kind}
        establishmentTypes={visibleEstablishmentTypes}
        onSelectKind={selectKindFilter}
        cuisine={cuisine}
        cuisineOptions={visibleCuisineOptions}
        onSelectCuisine={selectCuisineFilter}
        selectedTags={selectedTags}
        onToggleFeature={toggleFeatureFilter}
        hasActiveFilters={activeFilterCount > 0 || Boolean(query.trim())}
        onResetFilters={handleResetMobileFilters}
        matchingCount={ranked.length}
        lang={lang}
      />

      <MobileRankControlSheet
        sheetType={mobileRankSheet}
        onClose={() => setMobileRankSheet(null)}
        mode={mode}
        onSelectMode={setMode}
        sortMode={sortMode}
        sortOptions={sortModesForKind(kind)}
        kind={kind}
        onSelectSortMode={setSortMode}
        onShuffle={() => setRandomSeed((val) => val + 1)}
        lang={lang}
      />

      {active ? (
        <PlaceDetailSheet
          place={active}
          isFreshPick={isFreshPick(active)}
          isOpen={isPlaceDetailOpen}
          isSaved={savedPlaceIds.includes(active.id)}
          isLiked={likedPlaceIds.includes(active.id)}
          userRating={userRatings[active.id] ?? 0}
          userLocation={userLocation}
          lang={lang}
          onClose={() => setIsPlaceDetailOpen(false)}
          onToggleSave={handleToggleSavePlace}
          onRatePlace={handleRatePlace}
          onViewOnMap={handleViewPlaceOnMap}
          activeCuisine={cuisine}
          onFilterByCuisine={handleFilterByCuisineFromDetail}
          onShowFreshPicks={handleShowFreshPicksFromDetail}
          onGetDirections={(place) =>
            recordRecommendationEvents([
              { establishmentId: place.id, eventType: "direction_request", queryContext: { surface: "place_detail" } },
            ])
          }
        />
      ) : null}

      {active && mobileTab !== "discover" && mobileViewMode === "map" ? (
        <MobilePlaceSlideUp
          place={active}
          isSaved={savedPlaceIds.includes(active.id)}
          photoUrl={activeCardPhoto?.url ?? null}
          lang={lang}
          onOpenDetails={() => setIsPlaceDetailOpen(true)}
          onToggleSave={handleToggleSavePlace}
          onClose={() => setSelected(null)}
        />
      ) : null}

      {active && isUserPhotoUploadOpen ? (
        <UserPhotoUploadModal
          placeId={active.id}
          osmIdentity={active.osmIdentity}
          placeName={active.name}
          lang={lang}
          onClose={() => setIsUserPhotoUploadOpen(false)}
        />
      ) : null}

      {active ? (
        <PlaceFeedbackModal
          isOpen={Boolean(mapCardFeedbackType)}
          targetId={active.id}
          targetName={active.name}
          initialType={mapCardFeedbackType ?? "up"}
          lang={lang}
          onClose={() => setMapCardFeedbackType(null)}
          onSubmitFeedback={() => setLikedPlaceIds(getStoredLikedPlaceIds())}
        />
      ) : null}

      <SyncDevicesModal
        isOpen={isSyncModalOpen}
        onClose={() => setIsSyncModalOpen(false)}
        savedPlaceIds={savedPlaceIds}
        onImportSavedPlaces={handleImportSavedPlaces}
        lang={lang}
      />

      {syncToast ? (
        <div className="sync-toast-banner" role="status" aria-live="polite">
          <div className="sync-toast-header">
            <div className="sync-toast-main">
              <span className="sync-toast-sparkle">✨</span>
              <div className="sync-toast-copy">
                <strong>
                  {lang === "sv"
                    ? `${syncToast.count} sparade favoritställen synkade!`
                    : `${syncToast.count} saved favorites synced!`}
                </strong>
                <small>
                  {lang === "sv"
                    ? "Dina favoritställen är nu redo på denna enhet."
                    : "Your favorites are now ready on this device."}
                </small>
              </div>
            </div>
            <button
              type="button"
              className="sync-toast-close-btn"
              onClick={() => setSyncToast(null)}
              aria-label={lang === "sv" ? "Stäng" : "Close"}
            >
              <X size={18} weight="bold" />
            </button>
          </div>
          <div className="sync-toast-actions">
            <button
              type="button"
              className="sync-toast-action-btn"
              onClick={() => {
                selectKindFilter("Saved");
                setMobileTab("saved");
                setMobileViewMode("list");
                setSyncToast(null);
              }}
            >
              {lang === "sv" ? "Visa sparade favoritställen ★" : "View saved favorites ★"}
            </button>
          </div>
        </div>
      ) : null}

      {placeAddedToast ? (
        <aside
          className="place-added-toast-banner"
          role="status"
          aria-live="polite"
          data-testid="place-added-toast"
        >
          <span className="place-added-toast-star" aria-hidden="true">⭐</span>
          <div className="place-added-toast-content">
            <div className="place-added-toast-title">
              {lang === "sv"
                ? `Tack för ditt bidrag! ⭐`
                : `Thank you for your contribution! ⭐`}
            </div>
            <div className="place-added-toast-desc">
              {lang === "sv"
                ? `"${placeAddedToast.placeName}" i ${placeAddedToast.area} visas nu på kartan för dig. Platsen granskas och verifieras av administratör innan den publiceras officiellt för alla användare.`
                : `"${placeAddedToast.placeName}" in ${placeAddedToast.area} is now shown on the map for you. It will next be reviewed and verified by an admin before being available publicly.`}
            </div>
            <span className="place-added-toast-badge">
              {lang === "sv" ? "🔍 Granskas & verifieras före publicering" : "🔍 Pending admin review & verification"}
            </span>
          </div>
          <button
            type="button"
            className="place-added-toast-close"
            onClick={() => {
              if (placeAddedToastTimer.current) clearTimeout(placeAddedToastTimer.current);
              setPlaceAddedToast(null);
            }}
            aria-label={lang === "sv" ? "Stäng bekräftelse" : "Dismiss confirmation"}
          >
            ✕
          </button>
        </aside>
      ) : null}

      {/* Mobile Navigation Drawer (Hamburger Menu) */}
      {isMobileMenuOpen ? (
        <div className="mobile-menu-overlay" onClick={() => setIsMobileMenuOpen(false)} role="dialog" aria-modal="true" aria-label="Meny">
          <div className="mobile-menu-drawer" onClick={(e) => e.stopPropagation()}>
            <div className="mobile-menu-header">
              <div className="mobile-menu-brand">
                <img src="/logo.webp?v=2" alt="MATKARTA STHLM" className="brand-logo" style={{ height: "22px", width: "auto", maxWidth: "185px" }} />
              </div>
              <button
                type="button"
                className="mobile-menu-close"
                onClick={() => setIsMobileMenuOpen(false)}
                aria-label={lang === "sv" ? "Stäng meny" : "Close menu"}
              >
                <X size={20} weight="bold" />
              </button>
            </div>

            <nav className="mobile-menu-links">
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%" }}>
                <a
                  href="#map"
                  onClick={() => {
                    setMobileTab("map");
                    setIsMobileMenuOpen(false);
                  }}
                  style={{ flex: 1 }}
                >
                  <Compass size={18} weight="bold" />
                  <span>{t.navMap}</span>
                </a>
                <CmsEditFlag cmsKey="navMap" label="Nav: Karta" />
              </div>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%" }}>
                <a href="#method" onClick={() => setIsMobileMenuOpen(false)} style={{ flex: 1 }}>
                  <ShieldCheck size={18} weight="bold" />
                  <span>{t.navMethod}</span>
                </a>
                <CmsEditFlag cmsKey="navMethod" label="Nav: Metod" />
              </div>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%" }}>
                <a
                  href="#sources"
                  onClick={() => {
                    setIsMobileMenuOpen(false);
                    const el = document.getElementById("sources");
                    if (el) el.scrollIntoView({ behavior: "smooth" });
                  }}
                  style={{ flex: 1 }}
                >
                  <Scroll size={18} weight="bold" />
                  <span>{lang === "sv" ? "Verifierade källor" : "Verified Sources"}</span>
                </a>
                <CmsEditFlag cmsKey="navSources" label="Nav: Källor" />
              </div>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%" }}>
                <a
                  href="#concierge"
                  onClick={(e) => {
                    e.preventDefault();
                    setIsMobileMenuOpen(false);
                    focusSearchInput();
                  }}
                  style={{ flex: 1 }}
                >
                  <MagnifyingGlass size={18} weight="bold" />
                  <span>{t.navConcierge}</span>
                </a>
                <CmsEditFlag cmsKey="navConcierge" label="Nav: Concierge" />
              </div>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%" }}>
                <a href="#merch" onClick={() => setIsMobileMenuOpen(false)} style={{ flex: 1 }}>
                  <ShoppingBag size={18} weight="bold" />
                  <span>{t.navMerch || "Merch & Store"}</span>
                </a>
                <CmsEditFlag cmsKey="navMerch" label="Nav: Merch" />
              </div>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%" }}>
                <button
                  type="button"
                  className="mobile-menu-action-btn"
                  style={{ flex: 1 }}
                  onClick={() => {
                    setIsMobileMenuOpen(false);
                    setShowOnboarding(true);
                  }}
                >
                  <Sparkle size={18} weight="bold" />
                  <span>{t.navPrinciples || (lang === "sv" ? "Principer & Charters" : "Principles & Charters")}</span>
                </button>
                <CmsEditFlag cmsKey="navPrinciples" label="Nav: Principer" />
              </div>
              <button
                type="button"
                className="mobile-menu-action-btn mobile-formula-trigger-btn"
                onClick={() => {
                  setIsMobileMenuOpen(false);
                  setMobileRankSheet("formula");
                }}
              >
                <Info size={18} weight="bold" />
                <span>{lang === "sv" ? "Formel & Ranking" : "Formula & Ranking"}</span>
              </button>
              <button
                type="button"
                className="mobile-menu-action-btn mobile-menu-contact-btn"
                onClick={() => {
                  setIsMobileMenuOpen(false);
                  setContactRequest((count) => count + 1);
                }}
              >
                <ChatTeardropText size={18} weight="bold" />
                <span>{lang === "sv" ? "Prata med oss" : "Talk to us"}</span>
              </button>
              <button
                type="button"
                className="mobile-menu-action-btn"
                onClick={() => {
                  setIsMobileMenuOpen(false);
                  setIsSyncModalOpen(true);
                }}
              >
                <DeviceMobile size={18} weight="bold" />
                <span>{lang === "sv" ? "Synka dina enheter" : "Sync Across Devices"}</span>
              </button>
              {adminSession?.admin || isAdminRoute ? (
                <a href="/admin" onClick={() => setIsMobileMenuOpen(false)}>
                  <ShieldCheck size={18} weight="bold" />
                  <span>{lang === "sv" ? "Admin Operationskö" : "Admin Operations"}</span>
                </a>
              ) : null}
            </nav>

            <div className="mobile-menu-footer">
              <div className="mobile-menu-lang-row">
                <span>{lang === "sv" ? "Språk:" : "Language:"}</span>
                <button
                  type="button"
                  className="lang-toggle-btn"
                  onClick={() => handleSetLang(lang === "sv" ? "en" : "sv")}
                  title={lang === "sv" ? "Switch to English" : "Byt till svenska"}
                >
                  <span className={`lang-opt ${lang === "sv" ? "is-active" : ""}`}>SV</span>
                  <span className="lang-sep">/</span>
                  <span className={`lang-opt ${lang === "en" ? "is-active" : ""}`}>EN</span>
                </button>
              </div>
              <div className="mobile-menu-status">
                <span className={`status-dot status-dot-${dataSource}`} />
                <span>
                  {dataSource === "osm"
                    ? t.dataSourceLiveOsm
                    : dataSource === "d1"
                      ? t.dataSourceLiveD1
                      : t.dataSourceLoading}
                </span>
                <CatalogDebugChip debug={catalogDebug} lang={lang} />
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {mobileTab !== "discover" ? (
        <div className={`mobile-contribute-fab-wrap ${isContributeFabOpen ? "is-open" : ""}`}>
          {isContributeFabOpen ? (
            <div className="mobile-contribute-fab-menu" role="group" aria-label={lang === "sv" ? "Bidra till kartan" : "Contribute options"}>
              <button
                type="button"
                className="superpower-chip-btn"
                onClick={() => {
                  setIsContributeFabOpen(false);
                  setSuperpowerMode("add_place");
                }}
              >
                <PlusCircle size={15} weight="bold" />
                <span>{lang === "sv" ? "Nytt ställe" : "Add place"}</span>
              </button>
              <button
                type="button"
                className="superpower-chip-btn"
                onClick={() => {
                  setIsContributeFabOpen(false);
                  setSuperpowerMode("add_review");
                }}
              >
                <Sparkle size={15} weight="bold" />
                <span>{lang === "sv" ? "Recension" : "Review"}</span>
              </button>
              <button
                type="button"
                className="superpower-chip-btn"
                onClick={() => {
                  setIsContributeFabOpen(false);
                  setSuperpowerMode("add_photo");
                }}
              >
                <Image size={15} weight="bold" />
                <span>{lang === "sv" ? "Foto" : "Photo"}</span>
              </button>
              <button
                type="button"
                className="superpower-chip-btn"
                onClick={() => {
                  setIsContributeFabOpen(false);
                  setSuperpowerMode("rate_place");
                }}
              >
                <Star size={15} weight="bold" />
                <span>{lang === "sv" ? "Betygsätt" : "Rate"}</span>
              </button>
              {isCmsAdmin ? (
                <button
                  type="button"
                  className="superpower-chip-btn is-admin"
                  onClick={() => {
                    setIsContributeFabOpen(false);
                    setSuperpowerMode("fresh_pick");
                  }}
                >
                  <Lightning size={15} weight="bold" />
                  <span>{lang === "sv" ? "Färskt tips" : "Fresh pick"}</span>
                </button>
              ) : null}
            </div>
          ) : null}
          <button
            type="button"
            className={`mobile-contribute-fab ${isContributeFabOpen ? "is-active" : ""}`}
            onClick={() => setIsContributeFabOpen((prev) => !prev)}
            aria-expanded={isContributeFabOpen}
            aria-label={
              isContributeFabOpen
                ? lang === "sv"
                  ? "Stäng bidragsmeny"
                  : "Close contribute menu"
                : lang === "sv"
                  ? "Bidra till kartan (+)"
                  : "Contribute to map (+)"
            }
            title={lang === "sv" ? "Lägg till ställe, recension, foto eller betyg" : "Add place, review, photo, or rating"}
          >
            <Plus size={26} weight="bold" className="mobile-contribute-fab-icon" aria-hidden="true" />
          </button>
        </div>
      ) : null}

      <SiteUtilities
        lang={lang}
        contactRequest={contactRequest}
        isDrawerOpen={isPlaceDetailOpen || isFilterSheetOpen || Boolean(mobileRankSheet) || isMobileMenuOpen}
        onAskConcierge={(promptText) => {
          setQuery(promptText);
          setConcierge(promptText);
          setMobileTab("map");
          if (typeof window !== "undefined" && window.matchMedia("(max-width: 768px)").matches) {
            setMobileViewMode("list");
            window.requestAnimationFrame(() => {
              workspaceRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
            });
          }
          void askWithQuery(promptText);
        }}
        popularPrompts={getPopularConciergePrompts(lang).slice(0, 3)}
        asking={asking}
        askingLabel={conciergeProgress.currentStep.label}
      />


      {renderFloatingConciergeDock()}

      <MobileAppToolbar
        activeTab={mobileTab}
        onSelectTab={handleSelectMobileTab}
        savedCount={savedPlaceIds.length}
        mapShowsList={isMobileMapClear}
        lang={lang}
      />

      <footer>
        <div style={{ display: "inline-flex", alignItems: "center", gap: "10px" }}>
          <img src="/logo.webp?v=2" alt="MATKARTA STHLM" className="footer-logo" />
          <span>/ {t.footerLeft.replace(/^MOTKARTA \/ /, "")}</span>
          <CmsEditFlag cmsKey="footerLeft" label="Footer: Vänstertext" />
        </div>
        <div className="footer-cms-anchor">
          <CmsFooterControls />
        </div>
        <span>
          {lang === "sv" ? "Av" : "By"}{" "}
          <a className="footer-studio-link" href="https://studio.rynell.org/" target="_blank" rel="noopener">
            Rynell Studio
          </a>
        </span>
        <span>
          {t.footerRight}
          <CmsEditFlag cmsKey="footerRight" label="Footer: Högertext" />
        </span>
      </footer>
    </main>
  );
}


/** True when the page is scrolled so far down that the map's top is out of view. */
function isMapScrolledAway() {
  if (typeof window === "undefined") return false;
  const mapPanel = document.querySelector<HTMLElement>(".map-panel");
  return mapPanel ? mapPanel.getBoundingClientRect().top < -80 : window.scrollY > 80;
}

export default function App() {
  const [lang, setLang] = useState<Language>(() => {
    if (typeof window !== "undefined") {
      const saved = localStorage.getItem("motkarta_lang");
      if (saved === "sv" || saved === "en") return saved;
    }
    return "sv";
  });

  const handleSetLang = useCallback((newLang: Language) => {
    setLang(newLang);
    if (typeof window !== "undefined") {
      localStorage.setItem("motkarta_lang", newLang);
    }
  }, []);

  return (
    <CmsProvider lang={lang}>
      <AppContent lang={lang} handleSetLang={handleSetLang} />
    </CmsProvider>
  );
}
