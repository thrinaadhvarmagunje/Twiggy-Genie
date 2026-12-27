import React, { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

interface LiveRiderMapProps {
  restaurantName: string;
  restaurantLat: number;
  restaurantLng: number;
  userLat: number;
  userLng: number;
  status: "PLACED" | "ACCEPTED" | "PREPARING" | "OUT_FOR_DELIVERY";
  riderName?: string | null;
}

/**
 * 100% Free-Tier Live Delivery Map powered by Leaflet + CartoDB Voyager (OSM data, zero API key).
 * - PLACED: shows restaurant & delivery pins + route (rider NOT assigned yet)
 * - ACCEPTED / PREPARING: shows rider waiting at the restaurant
 * - OUT_FOR_DELIVERY: smoothly animates rider scooter along the route to the customer
 */
export const LiveRiderMap: React.FC<LiveRiderMapProps> = ({
  restaurantName,
  restaurantLat,
  restaurantLng,
  userLat,
  userLng,
  status,
  riderName,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const riderRef = useRef<L.Marker | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!containerRef.current) return;

    const restPos: [number, number] = [Number(restaurantLat), Number(restaurantLng)];
    let uLat = Number(userLat);
    let uLng = Number(userLng);

    // Ensure distinct visible pins even if restaurant & user share identical coords
    if (
      !Number.isFinite(uLat) ||
      !Number.isFinite(uLng) ||
      (Math.abs(uLat - restPos[0]) < 0.001 && Math.abs(uLng - restPos[1]) < 0.001)
    ) {
      uLat = restPos[0] + 0.012;
      uLng = restPos[1] + 0.014;
    }
    const userPos: [number, number] = [uLat, uLng];

    if (mapRef.current) {
      mapRef.current.remove();
      mapRef.current = null;
    }

    const map = L.map(containerRef.current, {
      zoomControl: false,
      attributionControl: true,
      scrollWheelZoom: false,
    });
    mapRef.current = map;

    // Clean, fast Swiggy-style pastel map tiles (100% free, zero API key, reliable on Vercel)
    L.tileLayer("https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png", {
      attribution: "&copy; OpenStreetMap &copy; CARTO",
      subdomains: "abcd",
      maxZoom: 19,
    }).addTo(map);

    const restIcon = L.divIcon({
      className: "",
      html: `<div style="background:#FC8019;color:#fff;width:30px;height:30px;border-radius:9999px;display:flex;align-items:center;justify-content:center;font-size:15px;box-shadow:0 3px 10px rgba(0,0,0,0.28);border:2px solid #fff;">🍽️</div>`,
      iconSize: [30, 30],
      iconAnchor: [15, 15],
    });
    const homeIcon = L.divIcon({
      className: "",
      html: `<div style="background:#1BA672;color:#fff;width:30px;height:30px;border-radius:9999px;display:flex;align-items:center;justify-content:center;font-size:15px;box-shadow:0 3px 10px rgba(0,0,0,0.28);border:2px solid #fff;">🏠</div>`,
      iconSize: [30, 30],
      iconAnchor: [15, 15],
    });

    L.marker(restPos, { icon: restIcon }).addTo(map).bindTooltip(restaurantName);
    L.marker(userPos, { icon: homeIcon }).addTo(map).bindTooltip("Delivery Location");

    // Dashed route line
    L.polyline([restPos, userPos], {
      color: "#FC8019",
      weight: 3.5,
      dashArray: "7, 7",
      opacity: 0.9,
    }).addTo(map);

    // Show rider marker ONLY once restaurant has accepted the order
    if (status !== "PLACED") {
      const riderIcon = L.divIcon({
        className: "",
        html: `<div style="background:#02060C;color:#fff;width:34px;height:34px;border-radius:9999px;display:flex;align-items:center;justify-content:center;font-size:17px;box-shadow:0 4px 12px rgba(0,0,0,0.35);border:2.5px solid #FC8019;">🛵</div>`,
        iconSize: [34, 34],
        iconAnchor: [17, 17],
      });

      const riderStart: [number, number] =
        status === "OUT_FOR_DELIVERY"
          ? [
              restPos[0] + (userPos[0] - restPos[0]) * 0.28,
              restPos[1] + (userPos[1] - restPos[1]) * 0.28,
            ]
          : restPos;

      const riderMarker = L.marker(riderStart, { icon: riderIcon, zIndexOffset: 500 })
        .addTo(map)
        .bindTooltip(riderName ? `${riderName} (Rider)` : "Delivery Partner");
      riderRef.current = riderMarker;

      if (status === "OUT_FOR_DELIVERY") {
        let t = 0.28;
        timerRef.current = window.setInterval(() => {
          t = t >= 0.92 ? 0.28 : t + 0.015;
          const lat = restPos[0] + (userPos[0] - restPos[0]) * t;
          const lng = restPos[1] + (userPos[1] - restPos[1]) * t;
          riderRef.current?.setLatLng([lat, lng]);
        }, 650);
      }
    }

    const bounds = L.latLngBounds([restPos, userPos]);
    map.fitBounds(bounds.pad(0.3), { maxZoom: 15 });

    // Force Leaflet to re-measure after React mounts / WS layout updates (prevents blank gray tiles)
    const resizeTimer = window.setTimeout(() => {
      map.invalidateSize();
      map.fitBounds(bounds.pad(0.3), { maxZoom: 15 });
    }, 180);

    return () => {
      window.clearTimeout(resizeTimer);
      if (timerRef.current) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      map.remove();
      mapRef.current = null;
    };
  }, [restaurantLat, restaurantLng, userLat, userLng, status, restaurantName, riderName]);

  const statusLabel =
    status === "OUT_FOR_DELIVERY"
      ? "Rider heading to you live"
      : status === "PREPARING"
        ? "Preparing at kitchen"
        : status === "ACCEPTED"
          ? "Rider assigned at restaurant"
          : "Order placed • awaiting kitchen confirmation";

  return (
    <div className="mb-4 rounded-xl overflow-hidden border border-gray-200 relative bg-gray-100">
      <div ref={containerRef} className="w-full h-44 sm:h-48 z-0 bg-[#EBF0F5]" />
      <div className="absolute top-2.5 left-2.5 z-[400] px-2.5 py-1 rounded-full bg-white/95 backdrop-blur shadow text-[10px] font-extrabold text-[#02060C] flex items-center gap-1.5">
        <span
          className={`w-2 h-2 rounded-full ${
            status === "OUT_FOR_DELIVERY"
              ? "bg-[#1BA672] pulse-dot"
              : status === "PLACED"
                ? "bg-amber-500 pulse-dot"
                : "bg-[#FC8019]"
          }`}
        />
        <span>{statusLabel}</span>
      </div>
    </div>
  );
};
