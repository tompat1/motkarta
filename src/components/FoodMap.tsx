import L from "../lib/leafletSetup";
import "leaflet.markercluster/dist/MarkerCluster.css";
import "leaflet.markercluster/dist/MarkerCluster.Default.css";
import { useCallback, useEffect, useRef, useState } from "react";
import type { EstablishmentType, ScoredPlace } from "../../lib/scoring";
import type { Language } from "../app/shared";
import { cuisineLabel, cuisineParts, hasCoordinates, translations } from "../app/shared";
import {
  MAP_AUTO_FIT_MAX_PLACES,
  boundsFromLeaflet,
  fitAllMapPadding,
  filterPlacesByBounds,
  type MapBounds,
} from "../app/map-bounds";
import { requestPosition, locationFailureMessage, type LocationResult } from '../app/geolocation';
import { ArrowsIn, ArrowsOut, Check, Crosshair, FrameCorners, Minus, Plus, Stack } from "@phosphor-icons/react";
import { SPECIALTY_COFFEE_SVG_CONTENT } from "./SpecialtyCoffeeIcon";
import { BAR_MARTINI_SVG_CONTENT, PUB_BEER_STEIN_SVG_CONTENT, getPlaceDrinkCategory } from "./BarAndPubIcons";
import { formatTransitModesLabel, primaryTransitModeStyle, type SelectedTransitStation } from "../app/transit-format";
import { buildSlTransitLineGeometries } from "../app/sl-transit-lines";
import slTransitData from "../../data/stockholm-transit-stations.json";

export type MapLayerMode = "default" | "satellite" | "hybrid";

const MAP_LAYER_STORAGE_KEY = "motkarta_map_layer";
const SL_STATIONS_STORAGE_KEY = "motkarta_sl_stations_layer";
const CARTO_API_KEY = "cb1_3lj2_1_a3e8aa97d669a225931f55fe";

function readInitialSlStations(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(SL_STATIONS_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function readInitialMapLayer(): MapLayerMode {
  if (typeof window === "undefined") return "default";
  try {
    const stored = window.localStorage.getItem(MAP_LAYER_STORAGE_KEY);
    if (stored === "default" || stored === "satellite" || stored === "hybrid") {
      return stored;
    }
  } catch {
    // ignore storage errors
  }
  return "default";
}

export function FoodMap({
  places,
  activePlace,
  focusRequest,
  fitAllRequest,
  transitFocusRequest,
  userLocation,
  selectedTransitStation,
  isVisible = true,
  onSelect,
  onSelectTransitStation,
  onUserLocated,
  onViewportChange,
  lang,
}: {
  places: ScoredPlace[];
  activePlace: ScoredPlace | null;
  focusRequest?: { id: number; timestamp: number } | null;
  /** Changes when the list switches to "All matches": zoom out to show every place, like the list. */
  fitAllRequest?: number;
  transitFocusRequest?: { station: SelectedTransitStation; timestamp: number } | null;
  userLocation?: { latitude: number; longitude: number } | null;
  selectedTransitStation?: SelectedTransitStation | null;
  isVisible?: boolean;
  onSelect: (id: number) => void;
  onOpenPlaceDetails?: (id: number) => void;
  onSelectTransitStation?: (station: SelectedTransitStation) => void;
  onUserLocated?: (loc: { latitude: number; longitude: number }) => void;
  onViewportChange?: (payload: { count: number; bounds: MapBounds }) => void;
  lang: Language;
}) {
  const t = translations[lang];
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const baseLayerRef = useRef<L.TileLayer | null>(null);
  const overlayLayersRef = useRef<L.TileLayer[]>([]);
  const clusterGroupRef = useRef<L.MarkerClusterGroup | null>(null);
  const markersRef = useRef<Map<number, L.Marker>>(new Map());
  const slLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const userMarkerRef = useRef<L.Marker | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [locating, setLocating] = useState(false);
  const [locationFailure, setLocationFailure] = useState<Exclude<LocationResult['status'], 'acquired'> | null>(null);
  const [mapLayer, setMapLayer] = useState<MapLayerMode>(readInitialMapLayer);
  const [showSlStations, setShowSlStations] = useState<boolean>(readInitialSlStations);
  const [isLayerMenuOpen, setIsLayerMenuOpen] = useState(false);
  const lastFitKeyRef = useRef<string>("");
  const fitBoundsTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevActivePlaceIdRef = useRef<number | null>(null);
  const prevFocusKeyRef = useRef<string>("");
  const prevTransitFocusTsRef = useRef<number>(0);
  const activePlaceIdRef = useRef<number | null>(activePlace?.id ?? null);
  const placesRef = useRef(places);
  const onSelectRef = useRef(onSelect);
  const onSelectTransitStationRef = useRef(onSelectTransitStation);
  const onViewportChangeRef = useRef(onViewportChange);
  const [mapReady, setMapReady] = useState(false);

  placesRef.current = places;
  onSelectRef.current = onSelect;
  onSelectTransitStationRef.current = onSelectTransitStation;
  onViewportChangeRef.current = onViewportChange;

  const syncViewportMarkers = useCallback(() => {
    const map = mapRef.current;
    const clusterGroup = clusterGroupRef.current;
    if (!map || !clusterGroup) {
      return;
    }

    const allPlaces = placesRef.current.filter(hasCoordinates);
    const catalogIds = new Set(allPlaces.map((place) => place.id));
    const staleMarkers: L.Marker[] = [];

    for (const [id, marker] of markersRef.current.entries()) {
      if (!catalogIds.has(id)) {
        staleMarkers.push(marker);
        markersRef.current.delete(id);
      }
    }

    try {
      map.invalidateSize({ pan: false, animate: false });
    } catch {
      // ignore if container is not ready
    }

    const rawBounds = boundsFromLeaflet(map.getBounds());
    const isCollapsedBounds =
      Math.abs(rawBounds.north - rawBounds.south) < 0.0001 ||
      Math.abs(rawBounds.east - rawBounds.west) < 0.0001;
    const center = map.getCenter();
    const effectiveBounds: MapBounds = isCollapsedBounds
      ? {
          south: center.lat - 0.06,
          north: center.lat + 0.06,
          west: center.lng - 0.12,
          east: center.lng + 0.12,
        }
      : rawBounds;

    const inBounds = filterPlacesByBounds(allPlaces, effectiveBounds);
    const inBoundsIds = new Set(inBounds.map((place) => place.id));
    const activeId = activePlaceIdRef.current;

    let renderPlaces = inBounds;
    if (activeId !== null && !inBoundsIds.has(activeId)) {
      const active = allPlaces.find((place) => place.id === activeId);
      if (active) {
        renderPlaces = [active, ...inBounds];
      }
    }

    const renderIds = new Set(renderPlaces.map((place) => place.id));

    for (const [id, marker] of markersRef.current.entries()) {
      if (!renderIds.has(id)) {
        staleMarkers.push(marker);
        markersRef.current.delete(id);
      }
    }

    if (staleMarkers.length > 0) {
      clusterGroup.removeLayers(staleMarkers);
    }

    const newMarkers: L.Marker[] = [];
    for (const place of renderPlaces) {
      const isActive = place.id === activeId;
      const existing = markersRef.current.get(place.id);
      if (existing) {
        existing.setIcon(placeIcon(place, isActive));
        existing.setZIndexOffset(isActive ? 1000 : 0);
        if (isMobileMapViewport()) {
          existing.unbindPopup();
        }
        continue;
      }

      const marker = L.marker([place.latitude, place.longitude], {
        icon: placeIcon(place, isActive),
        title: place.name,
      })
        .on("click", () => {
          if (isMobileMapViewport()) {
            map.closePopup();
          }
          onSelectRef.current(place.id);
        })
        .on("dblclick", (event) => {
          L.DomEvent.stopPropagation(event);
          onSelectRef.current(place.id);
          const nextZoom = Math.min(18, Math.max(map.getZoom() + 2, 16));
          map.flyTo([place.latitude, place.longitude], nextZoom, { duration: 0.45 });
        });

      if (isActive) {
        marker.setZIndexOffset(1000);
      }

      newMarkers.push(marker);
      markersRef.current.set(place.id, marker);
    }

    if (newMarkers.length > 0) {
      clusterGroup.addLayers(newMarkers);
    }

    onViewportChangeRef.current?.({
      count: inBounds.length,
      bounds: effectiveBounds,
    });
  }, [lang]);

  const handleLocateUser = async () => {
    if (locating) return;
    setLocating(true);
    setLocationFailure(null);
    const result = await requestPosition();
    setLocating(false);
    if (result.status !== 'acquired') { setLocationFailure(result.status); return; }
    const coords = result.location;
    const map = mapRef.current;
    if (map) {
      map.flyTo([coords.latitude, coords.longitude], 14, { duration: 1.2 });

      if (userMarkerRef.current) {
        userMarkerRef.current.remove();
      }

      const pulseIcon = L.divIcon({
        className: "user-pulse-container",
        html: '<div class="user-pulse-marker" title="Din position">📍</div>',
        iconSize: [24, 24],
        iconAnchor: [12, 12],
      });

      userMarkerRef.current = L.marker([coords.latitude, coords.longitude], { icon: pulseIcon }).addTo(map);
      if (isMobileMapViewport()) {
        userMarkerRef.current
          .bindPopup(`<b>${lang === "sv" ? "Din position" : "Your location"}</b>`)
          .openPopup();
      } else {
        map.closePopup();
      }
    }
    onUserLocated?.(coords);
  };

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !userLocation) return;
    if (userMarkerRef.current) {
      userMarkerRef.current.remove();
    }
    const pulseIcon = L.divIcon({
      className: "user-pulse-container",
      html: '<div class="user-pulse-marker" title="Din position">📍</div>',
      iconSize: [24, 24],
      iconAnchor: [12, 12],
    });
    userMarkerRef.current = L.marker([userLocation.latitude, userLocation.longitude], { icon: pulseIcon }).addTo(map);
  }, [userLocation]);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) {
      return;
    }

    const map = L.map(containerRef.current, {
      center: [59.3293, 18.0686],
      zoom: 12,
      maxZoom: 19,
      zoomControl: false,
      scrollWheelZoom: true,
      doubleClickZoom: true,
    });

    const clusterGroup = L.markerClusterGroup({
      showCoverageOnHover: false,
      zoomToBoundsOnClick: true,
      spiderfyOnMaxZoom: true,
      maxClusterRadius: 45,
      disableClusteringAtZoom: 15,
      iconCreateFunction: (cluster) => {
        const count = cluster.getChildCount();
        let size = 34;
        let sizeClass = "cluster-small";
        if (count >= 25) {
          size = 46;
          sizeClass = "cluster-large";
        } else if (count >= 10) {
          size = 40;
          sizeClass = "cluster-medium";
        }
        return L.divIcon({
          html: `<div class="motkarta-cluster-blob ${sizeClass}"><span>${count}</span></div>`,
          className: "motkarta-cluster-container",
          iconSize: [size, size],
          iconAnchor: [size / 2, size / 2],
        });
      },
    });

    map.addLayer(clusterGroup);
    clusterGroupRef.current = clusterGroup;

    mapRef.current = map;
    setMapReady(true);
    window.setTimeout(() => {
      try {
        map.invalidateSize();
      } catch {
        // ignore if container is transitioning
      }
    }, 0);

    const handleFsChange = () => {
      const isFs = Boolean(document.fullscreenElement);
      setIsFullscreen(isFs);
      window.setTimeout(() => {
        try {
          map.invalidateSize();
        } catch {
          // ignore if container is transitioning
        }
      }, 100);
    };

    document.addEventListener("fullscreenchange", handleFsChange);

    return () => {
      if (fitBoundsTimeoutRef.current) {
        clearTimeout(fitBoundsTimeoutRef.current);
        fitBoundsTimeoutRef.current = null;
      }
      document.removeEventListener("fullscreenchange", handleFsChange);
      markersRef.current.clear();
      clusterGroup.clearLayers();
      map.remove();
      mapRef.current = null;
      baseLayerRef.current = null;
      overlayLayersRef.current = [];
      clusterGroupRef.current = null;
      setMapReady(false);
    };
  }, []);

  const focusTransitStationOnMap = useCallback((station: SelectedTransitStation) => {
    const map = mapRef.current;
    if (!map) return;
    map.closePopup();

    const stationLatLng: [number, number] = [station.latitude, station.longitude];
    const nearby = placesRef.current
      .filter(hasCoordinates)
      .map((place) => ({
        place,
        distanceM: map.distance(stationLatLng, [place.latitude, place.longitude]),
      }))
      .sort((a, b) => a.distanceM - b.distanceM);

    const closestWithin4km = nearby.filter((entry) => entry.distanceM <= 4000).slice(0, 5);
    if (closestWithin4km.length > 0 && closestWithin4km[0].distanceM > 600) {
      const bounds = L.latLngBounds([stationLatLng]);
      for (const entry of closestWithin4km) {
        bounds.extend([entry.place.latitude, entry.place.longitude]);
      }
      map.fitBounds(bounds, { padding: [56, 56], maxZoom: 16 });
    } else {
      map.flyTo(stationLatLng, Math.max(map.getZoom(), 16), { duration: 0.45 });
    }
  }, []);

  useEffect(() => {
    if (!mapReady || !transitFocusRequest) return;
    if (prevTransitFocusTsRef.current === transitFocusRequest.timestamp) return;
    prevTransitFocusTsRef.current = transitFocusRequest.timestamp;

    setShowSlStations(true);
    try {
      window.localStorage.setItem(SL_STATIONS_STORAGE_KEY, "1");
    } catch {
      // ignore storage errors
    }

    const timerId = window.setTimeout(() => {
      focusTransitStationOnMap(transitFocusRequest.station);
    }, 60);
    return () => window.clearTimeout(timerId);
  }, [focusTransitStationOnMap, mapReady, transitFocusRequest]);

  useEffect(() => {
    const map = mapRef.current;
    if (!mapReady || !map) return;

    if (baseLayerRef.current) {
      map.removeLayer(baseLayerRef.current);
      baseLayerRef.current = null;
    }
    if (overlayLayersRef.current.length > 0) {
      overlayLayersRef.current.forEach((layer) => map.removeLayer(layer));
      overlayLayersRef.current = [];
    }

    if (mapLayer === "satellite" || mapLayer === "hybrid") {
      const imageryLayer = L.tileLayer(
        "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
        {
          attribution:
            'Tiles &copy; <a href="https://www.esri.com/" target="_blank" rel="noopener">Esri</a> &mdash; Esri, Maxar, Earthstar Geographics',
          maxZoom: 19,
        },
      );
      imageryLayer.addTo(map);
      baseLayerRef.current = imageryLayer;

      if (mapLayer === "hybrid") {
        // Esri official Hybrid pair: road network + street names & place/district labels in white with dark halos
        const roadsLayer = L.tileLayer(
          "https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}",
          {
            maxZoom: 19,
            zIndex: 400,
            className: "map-hybrid-roads-layer",
          },
        );
        const placesLayer = L.tileLayer(
          "https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}",
          {
            maxZoom: 19,
            zIndex: 410,
            className: "map-hybrid-labels-layer",
          },
        );
        roadsLayer.addTo(map);
        placesLayer.addTo(map);
        overlayLayersRef.current = [roadsLayer, placesLayer];
      }
    } else {
      const tileUrl = `https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png?key=${CARTO_API_KEY}`;
      const tileLayer = L.tileLayer(tileUrl, {
        attribution:
          '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions" target="_blank" rel="noopener">CARTO</a>',
        subdomains: "abcd",
        maxZoom: 20,
      });
      let tileErrorCount = 0;
      let hasFallenBack = false;
      const handleTileError = () => {
        if (hasFallenBack) return;
        tileErrorCount += 1;
        // Avoid wiping all tiles on a single transient cellular/aborted tile error;
        // switch once to the OSM fallback only after repeated failures.
        if (tileErrorCount >= 3) {
          hasFallenBack = true;
          tileLayer.off("tileerror", handleTileError);
          tileLayer.setUrl("https://{s}.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png");
        }
      };
      tileLayer.on("tileerror", handleTileError);
      tileLayer.addTo(map);
      baseLayerRef.current = tileLayer;
    }
  }, [mapReady, mapLayer]);

  useEffect(() => {
    if (!isLayerMenuOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsLayerMenuOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isLayerMenuOpen]);

  useEffect(() => {
    const map = mapRef.current;
    if (!mapReady || !map) return;

    if (slLayerGroupRef.current) {
      map.removeLayer(slLayerGroupRef.current);
      slLayerGroupRef.current = null;
    }
    if (!showSlStations) return;

    const group = L.layerGroup();

    // Render official SL rail track lines in the overlay pane (underneath clickable station & place markers)
    const lineGeometries = buildSlTransitLineGeometries(slTransitData.stations);
    for (const line of lineGeometries) {
      const strokeWeight = line.mode === "lokalbana" ? 2.75 : 3.75;
      const casing = L.polyline(line.coordinates, {
        color: "#ffffff",
        weight: strokeWeight + 2.5,
        opacity: 0.8,
        lineCap: "round",
        lineJoin: "round",
        interactive: false,
        className: `sl-track-line-casing sl-track-mode-${line.mode}`,
      });
      const track = L.polyline(line.coordinates, {
        color: line.color,
        weight: strokeWeight,
        opacity: 0.88,
        lineCap: "round",
        lineJoin: "round",
        interactive: false,
        className: `sl-track-line sl-track-mode-${line.mode}`,
      });
      group.addLayer(casing);
      group.addLayer(track);
    }

    for (const station of slTransitData.stations) {
      if (typeof station.latitude !== "number" || typeof station.longitude !== "number") continue;
      const isSelected = selectedTransitStation?.id === station.id;
      const style = primaryTransitModeStyle(station.modes);
      const modeText = formatTransitModesLabel(station.modes, lang);
      const size = isSelected ? 24 : 20;
      const halo = isSelected
        ? `0 0 0 4px rgba(17,17,17,0.24),0 2px 8px rgba(0,0,0,0.45)`
        : `0 1px 4px rgba(0,0,0,0.35)`;
      const icon = L.divIcon({
        className: isSelected ? "sl-station-marker is-selected" : "sl-station-marker",
        html: `<span data-sl-station-id="${station.id}" data-sl-station-name="${escapeHtml(station.name)}" style="display:inline-flex;align-items:center;justify-content:center;width:${size}px;height:${size}px;border-radius:50%;background:${style.color};color:#fff;font-family:var(--font-mono,monospace);font-size:${isSelected ? 12 : 11}px;font-weight:800;border:2px solid #fff;box-shadow:${halo};line-height:1;cursor:pointer;">${style.code}</span>`,
        iconSize: [size, size],
        iconAnchor: [size / 2, size / 2],
      });
      const marker = L.marker([station.latitude, station.longitude], {
        icon,
        zIndexOffset: isSelected ? 900 : 200,
        title: `${station.name} (${modeText}) — ${lang === "sv" ? "Klicka för närmaste ställen" : "Click for closest places"}`,
      });
      marker.on("click", (event) => {
        L.DomEvent.stopPropagation(event);
        const clickedStation: SelectedTransitStation = {
          id: station.id,
          name: station.name,
          latitude: station.latitude,
          longitude: station.longitude,
          modes: station.modes,
        };
        focusTransitStationOnMap(clickedStation);
        onSelectTransitStationRef.current?.(clickedStation);
      });
      group.addLayer(marker);
    }
    group.addTo(map);
    slLayerGroupRef.current = group;

    return () => {
      if (slLayerGroupRef.current && mapRef.current) {
        mapRef.current.removeLayer(slLayerGroupRef.current);
        slLayerGroupRef.current = null;
      }
    };
  }, [mapReady, showSlStations, selectedTransitStation?.id, lang]);

  const handleToggleSlStations = () => {
    setShowSlStations((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SL_STATIONS_STORAGE_KEY, next ? "1" : "0");
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const handleSelectMapLayer = (nextLayer: MapLayerMode) => {
    setMapLayer(nextLayer);
    setIsLayerMenuOpen(false);
    try {
      window.localStorage.setItem(MAP_LAYER_STORAGE_KEY, nextLayer);
    } catch {
      // ignore storage errors
    }
  };

  const handleFitAllPlaces = () => {
    const map = mapRef.current;
    if (!map) return;

    const bounds = L.latLngBounds([]);
    placesRef.current.filter(hasCoordinates).forEach((place) => {
      bounds.extend([place.latitude, place.longitude]);
    });

    if (bounds.isValid()) {
      const mapRect = containerRef.current?.getBoundingClientRect();
      const sheetRect = document.querySelector<HTMLElement>(".mobile-bottom-sheet")?.getBoundingClientRect();
      const padding = fitAllMapPadding(
        isMobileMapViewport(),
        mapRect?.bottom,
        sheetRect?.top,
      );

      map.closePopup();
      map.fitBounds(bounds, {
        ...padding,
        maxZoom: 13,
      });
    } else {
      map.setView([59.3293, 18.0686], 12);
    }
  };

  const handleZoomIn = () => {
    mapRef.current?.zoomIn();
  };

  const handleZoomOut = () => {
    mapRef.current?.zoomOut();
  };

  const handleToggleFullscreen = () => {
    const panel = containerRef.current?.closest(".map-panel");
    if (!panel) return;

    if (!document.fullscreenElement) {
      if (panel.requestFullscreen) {
        void panel.requestFullscreen();
      } else {
        panel.classList.toggle("is-fullscreen");
        setIsFullscreen(panel.classList.contains("is-fullscreen"));
      }
    } else {
      if (document.exitFullscreen) {
        void document.exitFullscreen();
      } else {
        panel.classList.remove("is-fullscreen");
        setIsFullscreen(false);
      }
    }
  };

  const refreshMapLayout = useCallback((redrawTiles = false) => {
    const map = mapRef.current;
    const container = containerRef.current;
    if (!map || !container || container.clientWidth === 0 || container.clientHeight === 0) {
      return;
    }
    try {
      map.invalidateSize({ pan: false, animate: false });
      if (redrawTiles) {
        baseLayerRef.current?.redraw();
        overlayLayersRef.current.forEach((layer) => layer.redraw());
      }
    } catch {
      // ignore layout transition race
    }
    syncViewportMarkers();
  }, [syncViewportMarkers]);

  useEffect(() => {
    if (!mapReady) {
      return;
    }

    const onViewportChange = () => {
      syncViewportMarkers();
    };

    const map = mapRef.current;
    if (!map) {
      return;
    }

    map.on("moveend", onViewportChange);
    map.on("zoomend", onViewportChange);
    syncViewportMarkers();

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined" && containerRef.current) {
      resizeObserver = new ResizeObserver(() => {
        refreshMapLayout(false);
      });
      resizeObserver.observe(containerRef.current);
    }

    let resumeTimer: number | null = null;
    const scheduleResumeRedraw = () => {
      if (resumeTimer !== null) {
        window.clearTimeout(resumeTimer);
      }
      window.requestAnimationFrame(() => {
        refreshMapLayout(true);
      });
      resumeTimer = window.setTimeout(() => {
        resumeTimer = null;
        refreshMapLayout(true);
      }, 180);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        scheduleResumeRedraw();
      }
    };
    const handlePageShow = () => {
      scheduleResumeRedraw();
    };
    const handleOrientationChange = () => {
      scheduleResumeRedraw();
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("pageshow", handlePageShow);
    window.addEventListener("orientationchange", handleOrientationChange);

    return () => {
      if (resumeTimer !== null) {
        window.clearTimeout(resumeTimer);
      }
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("pageshow", handlePageShow);
      window.removeEventListener("orientationchange", handleOrientationChange);
      resizeObserver?.disconnect();
      map.off("moveend", onViewportChange);
      map.off("zoomend", onViewportChange);
    };
  }, [mapReady, refreshMapLayout, syncViewportMarkers]);

  useEffect(() => {
    if (!mapReady || !isVisible) {
      return;
    }
    const rafId = window.requestAnimationFrame(() => {
      refreshMapLayout(true);
    });
    const timerId = window.setTimeout(() => {
      refreshMapLayout(true);
    }, 180);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(timerId);
    };
  }, [isVisible, mapReady, refreshMapLayout]);

  useEffect(() => {
    if (!mapReady) {
      return;
    }

    const validPlaces = places.filter(hasCoordinates);
    const currentKey = validPlaces
      .map((place) => place.id)
      .sort((a, b) => a - b)
      .join(",");

    try {
      mapRef.current?.invalidateSize({ pan: false, animate: false });
    } catch {
      // ignore layout transition race
    }
    syncViewportMarkers();

    if (lastFitKeyRef.current === currentKey) {
      return;
    }

    lastFitKeyRef.current = currentKey;

    if (fitBoundsTimeoutRef.current) {
      clearTimeout(fitBoundsTimeoutRef.current);
      fitBoundsTimeoutRef.current = null;
    }

    if (
      validPlaces.length === 0 ||
      validPlaces.length > MAP_AUTO_FIT_MAX_PLACES ||
      activePlaceIdRef.current ||
      focusRequest?.id
    ) {
      return;
    }

    const bounds = L.latLngBounds([]);
    validPlaces.forEach((place) => {
      bounds.extend([place.latitude, place.longitude]);
    });

    if (!bounds.isValid()) {
      return;
    }

    const maxZoom = validPlaces.length <= 10 ? 15 : 13;
    fitBoundsTimeoutRef.current = setTimeout(() => {
      if (mapRef.current && !activePlaceIdRef.current && !focusRequest?.id) {
        mapRef.current.fitBounds(bounds, { padding: [42, 42], maxZoom });
      }
    }, 100);

    return () => {
      if (fitBoundsTimeoutRef.current) {
        clearTimeout(fitBoundsTimeoutRef.current);
        fitBoundsTimeoutRef.current = null;
      }
    };
  }, [focusRequest?.id, mapReady, places, syncViewportMarkers]);

  // "All matches" in the list: show the same set on the map. Unlike the auto-fit
  // above this runs on request, even with a place open and above the auto-fit cap.
  useEffect(() => {
    const map = mapRef.current;
    if (!fitAllRequest || !mapReady || !map) return;
    const bounds = L.latLngBounds([]);
    let count = 0;
    for (const place of places) {
      if (!hasCoordinates(place)) continue;
      bounds.extend([place.latitude, place.longitude]);
      count += 1;
    }
    if (!bounds.isValid()) return;
    if (fitBoundsTimeoutRef.current) {
      clearTimeout(fitBoundsTimeoutRef.current);
      fitBoundsTimeoutRef.current = null;
    }
    map.fitBounds(bounds, { padding: [42, 42], maxZoom: count <= 10 ? 15 : 13 });
    // Only a new request refits; later changes to the set use the auto-fit above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitAllRequest, mapReady]);

  useEffect(() => {
    const map = mapRef.current;
    const currentActiveId = activePlace?.id ?? null;
    const activeChanged = prevActivePlaceIdRef.current !== currentActiveId;
    activePlaceIdRef.current = currentActiveId;

    const focusKey = `${currentActiveId ?? ""}_${focusRequest?.timestamp ?? ""}`;
    const shouldFocus =
      activeChanged ||
      (focusRequest && prevFocusKeyRef.current !== focusKey);

    if (activeChanged || shouldFocus) {
      syncViewportMarkers();
    }

    if (shouldFocus) {
      const prevId = prevActivePlaceIdRef.current;
      prevActivePlaceIdRef.current = currentActiveId;
      prevFocusKeyRef.current = focusKey;

      // Always cancel any pending fitBounds when an active place is selected or focused
      if (fitBoundsTimeoutRef.current) {
        clearTimeout(fitBoundsTimeoutRef.current);
        fitBoundsTimeoutRef.current = null;
      }

      if (prevId !== null && prevId !== currentActiveId) {
        const prevPlace = places.find((p) => p.id === prevId);
        const prevMarker = markersRef.current.get(prevId);
        if (prevPlace && prevMarker) {
          prevMarker.setIcon(placeIcon(prevPlace, false));
          prevMarker.setZIndexOffset(0);
        }
      }

      if (!activePlace || !map || !hasCoordinates(activePlace)) {
        if (!activePlace && map) {
          map.closePopup();
        }
        return;
      }

      let cancelled = false;
      let focusRafId: number | null = null;
      let focusTimerId: number | null = null;
      let focusAttempts = 0;

      const scheduleFocusRetry = () => {
        if (cancelled || focusAttempts >= 25) return;
        focusAttempts += 1;
        focusRafId = window.requestAnimationFrame(() => {
          if (cancelled) return;
          focusTimerId = window.setTimeout(runFocusSequence, 50);
        });
      };

      const runFocusSequence = () => {
        if (cancelled) return;
        const currentMap = mapRef.current;
        const container = containerRef.current;
        if (!currentMap || !container || !(currentMap as any)._loaded) {
          scheduleFocusRetry();
          return;
        }

        if (container.clientHeight === 0 || container.clientWidth === 0) {
          scheduleFocusRetry();
          return;
        }

        try {
          currentMap.invalidateSize({ pan: false, animate: false });
        } catch {
          // ignore layout transition race
        }

        if (!activePlace) return;

        let activeMarker = markersRef.current.get(activePlace.id);
        if (!activeMarker) {
          syncViewportMarkers();
          activeMarker = markersRef.current.get(activePlace.id);
        }
        if (!activeMarker) {
          scheduleFocusRetry();
          return;
        }

        activeMarker.setIcon(placeIcon(activePlace, true));
        activeMarker.setZIndexOffset(1000);

        const targetLat = activePlace.latitude;
        const targetLng = activePlace.longitude;
        const targetZoom = Math.max(currentMap.getZoom(), 15);

        // On mobile, offset the center downwards (southwards) so the marker appears in the visible top half above the slide-up sheet
        let flyCenter: L.LatLngExpression = [targetLat, targetLng];
        if (isMobileMapViewport()) {
          // At zoom 15+, calculate precise latitude delta for ~130px upward visual shift on screen
          const latShift = 130 * (180 / (256 * Math.pow(2, targetZoom)));
          flyCenter = [targetLat - latShift, targetLng];
        }

        // Mobile uses the slide-up preview card; keep Leaflet popups closed.
        activeMarker.unbindPopup();
        currentMap.closePopup();

        currentMap.flyTo(flyCenter, targetZoom, {
          duration: 0.35,
          easeLinearity: 0.25,
        });

        // If at max zoom multiple places share exact coordinates, spiderfy cluster if needed
        currentMap.once("moveend", () => {
          if (cancelled) return;
          if (typeof (clusterGroupRef.current as any)?.zoomToShowLayer === "function") {
            try {
              (clusterGroupRef.current as any).zoomToShowLayer(activeMarker);
            } catch {}
          }
        });
      };

      runFocusSequence();

      return () => {
        cancelled = true;
        if (focusRafId !== null) window.cancelAnimationFrame(focusRafId);
        if (focusTimerId !== null) window.clearTimeout(focusTimerId);
      };
    }
  }, [activePlace, focusRequest, places, syncViewportMarkers, lang]);

  const layerOptions: Array<{ id: MapLayerMode; label: string }> = [
    { id: "default", label: lang === "sv" ? "Standard" : "Default" },
    { id: "satellite", label: lang === "sv" ? "Satellit" : "Satellite" },
    { id: "hybrid", label: "Hybrid" },
  ];

  return (
    <div className="leaflet-shell" data-map-layer={mapLayer} data-sl-stations={showSlStations ? "on" : "off"}>
      {locationFailure ? <div className="location-toast" role="status">
        <span>{locationFailureMessage(locationFailure, lang)}</span>
        <button type="button" onClick={() => setLocationFailure(null)} aria-label={lang === 'sv' ? 'Stäng' : 'Close'}>×</button>
      </div> : null}
      <div className="map-toolbar" role="toolbar" aria-label={lang === "sv" ? "Kartkontroller" : "Map controls"}>
        <button
          type="button"
          className={`map-control-btn map-layers-btn ${mapLayer !== "default" || showSlStations || isLayerMenuOpen ? "is-active" : ""}`}
          onClick={() => setIsLayerMenuOpen((open) => !open)}
          aria-expanded={isLayerMenuOpen}
          aria-haspopup="dialog"
          title={lang === "sv" ? "Byt kartlager (Standard, Satellit, Hybrid)" : "Switch map layer (Default, Satellite, Hybrid)"}
          data-tooltip={lang === "sv" ? "Kartlager" : "Map layers"}
          aria-label={lang === "sv" ? "Kartlager" : "Map layers"}
        >
          <Stack size={16} weight="bold" aria-hidden="true" />
          <span className="map-btn-label">{lang === "sv" ? "Lager" : "Layers"}</span>
        </button>
        <button
          type="button"
          className={`map-control-btn map-locate-btn ${locating ? "is-active" : ""}`}
          onClick={handleLocateUser}
          disabled={locating}
          aria-busy={locating}
          title={lang === "sv" ? "Visa min position & ställen nära mig" : "Show my location & places near me"}
          data-tooltip={lang === "sv" ? "Nära mig" : "Near me"}
          aria-label={lang === "sv" ? "Nära mig" : "Near me"}
        >
          <Crosshair size={16} weight="bold" />
          <span className="map-btn-label">
            {locating
              ? (lang === "sv" ? "Söker..." : "Locating...")
              : (lang === "sv" ? "Nära mig" : "Near me")}
          </span>
        </button>
        <button
          type="button"
          className="map-control-btn map-fit-all-btn"
          onClick={handleFitAllPlaces}
          title={t.centerMap}
          data-tooltip={t.centerMap}
          aria-label={t.centerMap}
        >
          <FrameCorners size={16} weight="bold" aria-hidden="true" />
          <span className="map-btn-label">{t.centerMap}</span>
        </button>
        <button
          type="button"
          className={`map-control-btn ${isFullscreen ? "is-active" : ""}`}
          onClick={handleToggleFullscreen}
          title={isFullscreen ? t.exitFullscreen : t.fullscreen}
          data-tooltip={isFullscreen ? t.exitFullscreen : t.fullscreen}
          aria-label={isFullscreen ? t.exitFullscreen : t.fullscreen}
        >
          {isFullscreen ? <ArrowsIn size={16} weight="bold" /> : <ArrowsOut size={16} weight="bold" />}
          <span className="map-btn-label">{isFullscreen ? t.exitFullscreen : t.fullscreen}</span>
        </button>
        <button
          type="button"
          className="map-control-btn map-zoom-btn"
          onClick={handleZoomIn}
          title={lang === "sv" ? "Zooma in" : "Zoom in"}
          data-tooltip={lang === "sv" ? "Zooma in" : "Zoom in"}
          aria-label={lang === "sv" ? "Zooma in" : "Zoom in"}
        >
          <Plus size={16} weight="bold" />
          <span className="map-btn-label">{lang === "sv" ? "Zooma in" : "Zoom in"}</span>
        </button>
        <button
          type="button"
          className="map-control-btn map-zoom-btn"
          onClick={handleZoomOut}
          title={lang === "sv" ? "Zooma ut" : "Zoom out"}
          data-tooltip={lang === "sv" ? "Zooma ut" : "Zoom out"}
          aria-label={lang === "sv" ? "Zooma ut" : "Zoom out"}
        >
          <Minus size={16} weight="bold" />
          <span className="map-btn-label">{lang === "sv" ? "Zooma ut" : "Zoom out"}</span>
        </button>
      </div>

      {isLayerMenuOpen ? (
        <div
          className="map-layer-menu-backdrop"
          onClick={() => setIsLayerMenuOpen(false)}
          role="presentation"
        >
          <div
            className="map-layer-menu"
            role="dialog"
            aria-modal="true"
            aria-label={lang === "sv" ? "Välj kartlager" : "Choose map layer"}
            onClick={(event) => event.stopPropagation()}
          >
            {layerOptions.map((option) => {
              const isSelected = mapLayer === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  className={`map-layer-option ${isSelected ? "is-selected" : ""}`}
                  aria-pressed={isSelected}
                  onClick={() => handleSelectMapLayer(option.id)}
                >
                  <span>{option.label}</span>
                  {isSelected ? <Check size={16} weight="bold" aria-hidden="true" /> : null}
                </button>
              );
            })}
            <button
              type="button"
              className={`map-layer-option map-layer-transit-toggle ${showSlStations ? "is-selected" : ""}`}
              aria-pressed={showSlStations}
              onClick={handleToggleSlStations}
              style={{ borderTop: "1px solid var(--color-mist, #e2e8f0)", marginTop: "4px", paddingTop: "10px" }}
            >
              <span>{lang === "sv" ? "SL-linjer & stationer (T / Pendeltåg / Lokalbana)" : "SL lines & stations (Subway / Commuter / Rail)"}</span>
              {showSlStations ? <Check size={16} weight="bold" aria-hidden="true" /> : null}
            </button>
            <button
              type="button"
              className="map-layer-option map-layer-cancel"
              onClick={() => setIsLayerMenuOpen(false)}
            >
              <span>{lang === "sv" ? "Avbryt" : "Cancel"}</span>
            </button>
          </div>
        </div>
      ) : null}

      <div ref={containerRef} className="leaflet-map" aria-label="Interactive Stockholm food map" />
    </div>
  );
}

function isMobileMapViewport() {
  return typeof window !== "undefined" && window.matchMedia("(max-width: 768px)").matches;
}

function placeIcon(place: ScoredPlace, active: boolean) {
  const kind = place.kind;
  const drinkCategory = getPlaceDrinkCategory(place);
  let iconSvg = "";
  if (kind === "Restaurant") {
    if (drinkCategory === "pub") {
      // Frothing Beer Stein SVG for pubs and beer halls
      iconSvg = `<svg width="15" height="15" viewBox="0 0 256 256" fill="currentColor">${PUB_BEER_STEIN_SVG_CONTENT}</svg>`;
    } else if (drinkCategory === "bar") {
      // Martini Cocktail Glass SVG for cocktail bars, wine bars, and lounges
      iconSvg = `<svg width="14" height="14" viewBox="0 0 256 256" fill="currentColor">${BAR_MARTINI_SVG_CONTENT}</svg>`;
    } else {
      // Fork & Knife SVG
      iconSvg = `<svg width="14" height="14" viewBox="0 0 256 256" fill="currentColor"><path d="M200,32a8,8,0,0,0-8,8V104a24,24,0,0,1-24,24H160a8,8,0,0,0-8,8v80a8,8,0,0,0,16,0V144h8a40,40,0,0,0,40-40V40A8,8,0,0,0,200,32ZM96,32a8,8,0,0,0-8,8V88H72V40a8,8,0,0,0-16,0V88H40V40a8,8,0,0,0-16,0V96a40,40,0,0,0,40,40v80a8,8,0,0,0,16,0V136a40,40,0,0,0,40-40V40A8,8,0,0,0,96,32Z"/></svg>`;
    }
  } else if (kind === "Bakery") {
    // Bread SVG (Phosphor Bread bold - matching filter label icon)
    iconSvg = `<svg width="14" height="14" viewBox="0 0 256 256" fill="currentColor"><path d="M244,80a44.05,44.05,0,0,0-44-44H48a44,44,0,0,0-20,83.17V200a20,20,0,0,0,20,20H200a20,20,0,0,0,20-20V119.17A44,44,0,0,0,244,80ZM52,123.3A12,12,0,0,0,48,100a20,20,0,0,1,0-40h92a20,20,0,0,1,0,40,12,12,0,0,0-4,23.3V196H52ZM200,100a12,12,0,0,0-4,23.3V196H160V119.17A43.92,43.92,0,0,0,179.17,60H200a20,20,0,0,1,0,40Z"/></svg>`;
  } else if (kind === "Specialty coffee") {
    // Specialty Coffee Takeaway Cup with Steam & Coffee Bean SVG
    iconSvg = `<svg width="18" height="18" viewBox="0 0 256 256" fill="currentColor">${SPECIALTY_COFFEE_SVG_CONTENT}</svg>`;
  } else {
    // Café: Coffee Cup SVG
    iconSvg = `<svg width="14" height="14" viewBox="0 0 256 256" fill="currentColor"><path d="M224,80H208V64a16,16,0,0,0-16-16H48A16,16,0,0,0,32,64V152a48.05,48.05,0,0,0,48,48h80a48.05,48.05,0,0,0,48-48V136h16a32.03,32.03,0,0,0,32-32V112A32.03,32.03,0,0,0,224,80Zm0,40H208V96h16a16,16,0,0,1,16,16V104A16,16,0,0,1,224,120Z"/></svg>`;
  }

  const iconSize: [number, number] = active ? [36, 36] : [28, 28];
  const iconAnchor: [number, number] = active ? [18, 18] : [14, 14];
  const popupAnchor: [number, number] = active ? [0, -20] : [0, -14];
  const subKindClass = drinkCategory ? `kind-${drinkCategory}` : "";

  return L.divIcon({
    className: "motkarta-map-marker-container",
    html: `<div class="motkarta-map-marker ${kindClass(kind)} ${subKindClass} ${active ? "active" : ""}">
      <div class="marker-badge">
        ${iconSvg}
      </div>
    </div>`,
    iconSize,
    iconAnchor,
    popupAnchor,
  });
}

function placePopupHtml(place: ScoredPlace, rank: number, lang: Language = "sv") {
  const cuisines = cuisineParts(place).map((c) => cuisineLabel(c, lang)).join(" · ");
  const queryText = encodeURIComponent(`${place.name} ${place.address || place.area || ""} Stockholm`);
  const gmapsUrl = place.latitude && place.longitude
    ? `https://www.google.com/maps/search/?api=1&query=${queryText}&query_place_id=${place.latitude},${place.longitude}`
    : `https://www.google.com/maps/search/?api=1&query=${queryText}`;
  const appleMapsUrl = place.latitude && place.longitude
    ? `https://maps.apple.com/?q=${encodeURIComponent(place.name)}&ll=${place.latitude},${place.longitude}`
    : `https://maps.apple.com/?q=${queryText}`;
  const osmUrl = place.latitude && place.longitude
    ? `https://www.openstreetmap.org/?mlat=${place.latitude}&mlon=${place.longitude}#map=17/${place.latitude}/${place.longitude}`
    : `https://www.openstreetmap.org/search?query=${queryText}`;

  return `
    <strong>${rank}. ${escapeHtml(place.name)}</strong>
    <span>${escapeHtml(place.kind)} · ${escapeHtml(place.area)}</span>
    ${cuisines ? `<span>${escapeHtml(cuisines)}</span>` : ""}
    <em>${Math.round(place.scores.recommendation)} match · ${escapeHtml(place.evidence.confidence)} confidence</em>
    <div style="margin-top: 8px; padding-top: 6px; border-top: 1px solid #eee; display: flex; gap: 8px; font-size: 11px;">
      <a href="${gmapsUrl}" target="_blank" rel="noopener noreferrer" style="color: #ea4335; font-weight: 600; text-decoration: none;">📍 Google Maps ↗</a>
      <a href="${appleMapsUrl}" target="_blank" rel="noopener noreferrer" style="color: #0071e3; font-weight: 600; text-decoration: none;">🧭 Apple Maps ↗</a>
      <a href="${osmUrl}" target="_blank" rel="noopener noreferrer" style="color: #7ebc6f; font-weight: 600; text-decoration: none;">🗺️ OSM ↗</a>
    </div>
  `;
}

function kindClass(kind: EstablishmentType) {
  return `kind-${kind.replaceAll(" ", "-").toLowerCase()}`;
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#039;",
    };
    return entities[character];
  });
}
