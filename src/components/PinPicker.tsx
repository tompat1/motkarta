import { useEffect, useRef } from "react";
import L from "../lib/leafletSetup";
import type { Language } from "../app/shared";

const CARTO_API_KEY = "cb1_3lj2_1_a3e8aa97d669a225931f55fe";
const STOCKHOLM: [number, number] = [59.3293, 18.0686];

export type Pin = { latitude: number; longitude: number };

/**
 * Small map for placing a new venue: drag the pin or tap where it should be.
 * Starts on the looked-up address; without one, on central Stockholm.
 */
export function PinPicker({ pin, onChange, lang }: { pin: Pin | null; onChange: (pin: Pin) => void; lang: Language }) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    if (!hostRef.current || mapRef.current) return;
    const map = L.map(hostRef.current, { zoomControl: true, attributionControl: true }).setView(STOCKHOLM, 12);
    L.tileLayer(`https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png?key=${CARTO_API_KEY}`, {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions" target="_blank" rel="noopener">CARTO</a>',
      subdomains: "abcd",
      maxZoom: 20,
    }).addTo(map);
    map.on("click", (event: L.LeafletMouseEvent) => {
      onChangeRef.current({ latitude: event.latlng.lat, longitude: event.latlng.lng });
    });
    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !pin) return;
    const at: [number, number] = [pin.latitude, pin.longitude];
    if (!markerRef.current) {
      const icon = L.divIcon({ className: "pin-picker-marker", html: "<span></span>", iconSize: [22, 22], iconAnchor: [11, 22] });
      const marker = L.marker(at, { icon, draggable: true, keyboard: true, title: lang === "sv" ? "Dra för att flytta" : "Drag to move" });
      marker.on("dragend", () => {
        const next = marker.getLatLng();
        onChangeRef.current({ latitude: next.lat, longitude: next.lng });
      });
      marker.addTo(map);
      markerRef.current = marker;
      map.setView(at, 17);
    } else {
      markerRef.current.setLatLng(at);
      if (!map.getBounds().pad(-0.2).contains(at)) map.panTo(at);
    }
  }, [pin, lang]);

  return (
    <div className="pin-picker">
      <div ref={hostRef} className="pin-picker-map" data-testid="pin-picker-map" />
      <p className="pin-picker-hint">
        {pin
          ? lang === "sv" ? "Dra nålen eller tryck på kartan för att justera." : "Drag the pin or tap the map to adjust."
          : lang === "sv" ? "Sök adressen, eller tryck på kartan där stället ligger." : "Look up the address, or tap the map where the place is."}
      </p>
    </div>
  );
}
