import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import {
  APILoadingStatus,
  APIProvider,
  AdvancedMarker,
  ColorScheme,
  InfoWindow,
  Map as GoogleMap,
  useAdvancedMarkerRef,
  useApiLoadingStatus,
  useMap,
} from '@vis.gl/react-google-maps';
import type { GeoPoint, TripPlan } from '../types/travel';
import { formatDistance, formatDuration } from '../utils/tripUtils';

interface TripMapProps {
  trip: TripPlan;
  selectedDayNumber: number | 'all';
  onSelectDay: (day: number | 'all') => void;
  theme: 'light' | 'dark';
  distanceUnit: 'km' | 'mi';
}

interface LiveRouteState {
  key: string;
  points: GeoPoint[];
  distanceKm: number;
  durationMinutes: number;
  provider: 'openrouteservice' | 'osrm';
  sourceLabel: string;
}

interface MapPinItem {
  id: string;
  position: { lat: number; lng: number };
  color: string;
  label: string;
  title: string;
  subtitle: string;
  zIndex?: number;
}

const AIR_OR_WATER_MODES = new Set(['flight', 'ferry', 'boat_cruise']);

function getConfiguredGoogleMapsKey(): string {
  const raw = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();
  if (!raw || raw === 'MY_GOOGLE_MAPS_API_KEY' || raw === 'YOUR_GOOGLE_MAPS_API_KEY') {
    return '';
  }
  return raw;
}

function TripAdvancedMarker({
  pin,
  isOpen,
  onSelect,
  onClose,
}: {
  pin: MapPinItem;
  isOpen: boolean;
  onSelect: (id: string) => void;
  onClose: () => void;
}) {
  const [markerRef, marker] = useAdvancedMarkerRef();

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={pin.position}
        title={pin.title}
        zIndex={pin.zIndex}
        onClick={() => onSelect(pin.id)}
      >
        <div
          className="w-7 h-7 rounded-full text-white font-bold text-[11px] flex items-center justify-center border-2 border-white shadow-md cursor-pointer transition-transform hover:scale-110"
          style={{ backgroundColor: pin.color }}
        >
          {pin.label}
        </div>
      </AdvancedMarker>
      {isOpen && marker && (
        <InfoWindow anchor={marker} maxWidth={240} onCloseClick={onClose}>
          <div className="p-0.5 text-slate-900">
            <p className="text-xs font-bold leading-snug">{pin.title}</p>
            {pin.subtitle && (
              <p className="mt-0.5 text-[11px] text-slate-600 leading-snug">{pin.subtitle}</p>
            )}
          </div>
        </InfoWindow>
      )}
    </>
  );
}

function GoogleRoutePolyline({
  pathKey,
  path,
  color,
  weight,
  dashed,
  geodesic,
}: {
  pathKey: string;
  path: Array<{ lat: number; lng: number }>;
  color: string;
  weight: number;
  dashed: boolean;
  geodesic: boolean;
}) {
  const map = useMap();
  const polylineRef = useRef<google.maps.Polyline | null>(null);
  const pathRef = useRef(path);
  pathRef.current = path;

  useEffect(() => {
    if (!map) return;
    if (polylineRef.current) {
      polylineRef.current.setMap(null);
      polylineRef.current = null;
    }

    const currentPath = pathRef.current;
    if (currentPath.length < 2) return;

    const line = new google.maps.Polyline({
      map,
      path: currentPath,
      geodesic,
      strokeColor: color,
      strokeWeight: weight,
      strokeOpacity: dashed ? 0 : 0.9,
      icons: dashed
        ? [
            {
              icon: {
                path: 'M 0,-1 0,1',
                strokeOpacity: 0.9,
                strokeColor: color,
                scale: 3,
              },
              offset: '0',
              repeat: '14px',
            },
          ]
        : undefined,
    });
    polylineRef.current = line;

    return () => {
      line.setMap(null);
      if (polylineRef.current === line) {
        polylineRef.current = null;
      }
    };
  }, [map, pathKey, color, weight, dashed, geodesic]);

  return null;
}

function GoogleBoundsFitter({
  boundsKey,
  points,
}: {
  boundsKey: string;
  points: Array<{ lat: number; lng: number }>;
}) {
  const map = useMap();
  const pointsRef = useRef(points);
  pointsRef.current = points;

  useEffect(() => {
    if (!map) return;
    const pts = pointsRef.current;
    if (pts.length >= 2) {
      const bounds = new google.maps.LatLngBounds();
      for (const pt of pts) {
        bounds.extend(pt);
      }
      map.fitBounds(bounds, { top: 48, right: 48, bottom: 48, left: 48 });
      const idleListener = google.maps.event.addListenerOnce(map, 'idle', () => {
        const z = map.getZoom();
        if (typeof z === 'number' && z > 13) {
          map.setZoom(13);
        }
      });
      return () => google.maps.event.removeListener(idleListener);
    } else if (pts.length === 1) {
      map.setCenter(pts[0]);
      map.setZoom(12);
    }
    return undefined;
  }, [map, boundsKey]);

  return null;
}

function GoogleMapsStatusWatcher({ onFailure }: { onFailure: () => void }) {
  const status = useApiLoadingStatus();
  const notifiedRef = useRef(false);
  const onFailureRef = useRef(onFailure);
  onFailureRef.current = onFailure;

  useEffect(() => {
    if (
      (status === APILoadingStatus.AUTH_FAILURE || status === APILoadingStatus.FAILED) &&
      !notifiedRef.current
    ) {
      notifiedRef.current = true;
      window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      onFailureRef.current();
    }
  }, [status]);

  return null;
}

function GoogleTripMapView({
  apiKey,
  trip,
  selectedDayNumber,
  selectedTransport,
  selectedStay,
  visibleActivities,
  theme,
}: {
  apiKey: string;
  trip: TripPlan;
  selectedDayNumber: number | 'all';
  selectedTransport: TripPlan['transportOptions'][number] | undefined;
  selectedStay: TripPlan['accommodationOptions'][number] | undefined;
  visibleActivities: Array<TripPlan['itinerary'][number]['activities'][number] & { dayNumber: number }>;
  theme: 'light' | 'dark';
}) {
  const [activePinId, setActivePinId] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  const pins = useMemo<MapPinItem[]>(() => {
    const items: MapPinItem[] = [];
    const isFinitePt = (pt?: { lat?: number; lng?: number }): pt is { lat: number; lng: number } =>
      Boolean(pt && Number.isFinite(pt.lat) && Number.isFinite(pt.lng));

    if (selectedDayNumber === 'all') {
      if (isFinitePt(trip.originCoords)) {
        items.push({
          id: 'origin',
          position: { lat: trip.originCoords.lat, lng: trip.originCoords.lng },
          color: '#0F172A',
          label: 'A',
          title: `Origin: ${trip.origin}`,
          subtitle: selectedTransport?.title || '',
          zIndex: 30,
        });
      }

      const stopCoords = trip.intermediateStopCoords || [];
      const stopNames = trip.intermediateStops || [];
      stopCoords.forEach((pt, idx) => {
        const stopLabel = stopNames[idx] || pt.label || `Stop ${idx + 1}`;
        items.push({
          id: `stop-${idx}`,
          position: { lat: pt.lat, lng: pt.lng },
          color: '#7C3AED',
          label: `S${idx + 1}`,
          title: `Intermediate Stop ${idx + 1}: ${stopLabel}`,
          subtitle: `En route between ${trip.origin} and ${trip.destination}`,
          zIndex: 20,
        });
      });

      if (isFinitePt(trip.destinationCoords)) {
        items.push({
          id: 'destination',
          position: { lat: trip.destinationCoords.lat, lng: trip.destinationCoords.lng },
          color: '#0B5FFF',
          label: 'B',
          title: `Destination: ${trip.destination}`,
          subtitle: `${trip.daysCount} days · select a Day tab to inspect stops`,
          zIndex: 30,
        });
      }
    } else {
      if (selectedStay && isFinitePt(selectedStay.coords) && (selectedStay.coords.lat !== 0 || selectedStay.coords.lng !== 0)) {
        items.push({
          id: `stay-${selectedStay.id}`,
          position: { lat: selectedStay.coords.lat, lng: selectedStay.coords.lng },
          color: '#059669',
          label: 'H',
          title: `Stay: ${selectedStay.name}`,
          subtitle: selectedStay.neighborhood,
          zIndex: 30,
        });
      }

      visibleActivities.forEach((act, idx) => {
        if (!isFinitePt(act.coords)) return;
        items.push({
          id: `act-${act.dayNumber}-${act.id || idx}`,
          position: { lat: act.coords.lat, lng: act.coords.lng },
          color: '#D97706',
          label: `${idx + 1}`,
          title: `Day ${act.dayNumber}: ${act.title}`,
          subtitle: `${act.startTime}–${act.endTime} · ${act.neighborhood}`,
          zIndex: 10 + idx,
        });
      });
    }
    return items;
  }, [trip, selectedDayNumber, selectedTransport, selectedStay, visibleActivities]);

  const polylineConfig = useMemo(() => {
    if (selectedDayNumber === 'all') {
      const stopCoords = trip.intermediateStopCoords || [];
      const corridor: GeoPoint[] =
        stopCoords.length > 0
          ? [trip.originCoords, ...stopCoords, trip.destinationCoords]
          : selectedTransport?.routePoints && selectedTransport.routePoints.length >= 2
          ? selectedTransport.routePoints
          : [trip.originCoords, trip.destinationCoords];

      return {
        path: corridor.map((p) => ({ lat: p.lat, lng: p.lng })),
        color: '#0B5FFF',
        weight: 3.5,
        dashed: selectedTransport?.mode === 'flight' && stopCoords.length === 0,
        geodesic: true,
      };
    }

    return {
      path: visibleActivities.map((a) => ({ lat: a.coords.lat, lng: a.coords.lng })),
      color: '#D97706',
      weight: 2.5,
      dashed: false,
      geodesic: false,
    };
  }, [selectedDayNumber, trip.originCoords, trip.destinationCoords, trip.intermediateStopCoords, selectedTransport, visibleActivities]);

  const boundsPoints = useMemo(() => pins.map((p) => p.position), [pins]);
  const boundsKey = useMemo(
    () => `${trip.id}:${selectedDayNumber}:${boundsPoints.map((p) => `${p.lat.toFixed(3)},${p.lng.toFixed(3)}`).join('|')}`,
    [trip.id, selectedDayNumber, boundsPoints]
  );
  const pathKey = useMemo(
    () => `${trip.id}:${selectedDayNumber}:${selectedTransport?.mode || 'road'}:${polylineConfig.path.map((p) => `${p.lat.toFixed(3)},${p.lng.toFixed(3)}`).join('|')}`,
    [trip.id, selectedDayNumber, selectedTransport?.mode, polylineConfig.path]
  );

  // Close open InfoWindow when switching trip or day view
  useEffect(() => {
    setActivePinId(null);
  }, [trip.id, selectedDayNumber]);

  if (loadFailed) {
    return (
      <div
        data-testid="trip-google-map-fallback"
        className="w-full h-full flex flex-col items-center justify-center px-6 text-center bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300"
      >
        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Google Maps could not be loaded right now
        </p>
        <p className="mt-1 text-xs max-w-md">
          {trip.origin} → {trip.destination} ({pins.length} mapped stop{pins.length === 1 ? '' : 's'}). Check your Google Maps Platform quota or API key restrictions and refresh to retry.
        </p>
      </div>
    );
  }

  return (
    <APIProvider apiKey={apiKey} libraries={['marker']} language="en">
      <GoogleMapsStatusWatcher onFailure={() => setLoadFailed(true)} />
      <div data-testid="trip-google-map" className="w-full h-full">
        <GoogleMap
          mapId="DEMO_MAP_ID"
          internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
          defaultCenter={{ lat: trip.destinationCoords.lat, lng: trip.destinationCoords.lng }}
          defaultZoom={11}
          gestureHandling="greedy"
          colorScheme={theme === 'dark' ? ColorScheme.DARK : ColorScheme.LIGHT}
          mapTypeControl={false}
          streetViewControl={false}
          style={{ width: '100%', height: '100%' }}
        >
          <GoogleBoundsFitter boundsKey={boundsKey} points={boundsPoints} />
          <GoogleRoutePolyline
            pathKey={pathKey}
            path={polylineConfig.path}
            color={polylineConfig.color}
            weight={polylineConfig.weight}
            dashed={polylineConfig.dashed}
            geodesic={polylineConfig.geodesic}
          />
          {pins.map((pin) => (
            <TripAdvancedMarker
              key={pin.id}
              pin={pin}
              isOpen={activePinId === pin.id}
              onSelect={setActivePinId}
              onClose={() => setActivePinId(null)}
            />
          ))}
        </GoogleMap>
      </div>
    </APIProvider>
  );
}

function LeafletFallbackMapView({
  trip,
  selectedDayNumber,
  selectedTransport,
  selectedStay,
  visibleActivities,
  onLiveRouteChange,
}: {
  trip: TripPlan;
  selectedDayNumber: number | 'all';
  selectedTransport: TripPlan['transportOptions'][number] | undefined;
  selectedStay: TripPlan['accommodationOptions'][number] | undefined;
  visibleActivities: Array<TripPlan['itinerary'][number]['activities'][number] & { dayNumber: number }>;
  onLiveRouteChange: (route: LiveRouteState | null) => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const [tileErrorCount, setTileErrorCount] = useState(0);
  const [liveRoute, setLiveRoute] = useState<LiveRouteState | null>(null);
  const onLiveRouteChangeRef = useRef(onLiveRouteChange);
  onLiveRouteChangeRef.current = onLiveRouteChange;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      zoomControl: true,
      scrollWheelZoom: true,
    }).setView([trip.destinationCoords.lat, trip.destinationCoords.lng], 11);

    const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 18,
    });
    tiles.on('tileerror', () => {
      setTileErrorCount((c) => Math.min(c + 1, 20));
    });
    tiles.addTo(map);

    layerGroupRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
    // Mount map once; updates handled in subsequent effect
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const routeKey = useMemo(() => {
    const stopSig = (trip.intermediateStopCoords || [])
      .map((p) => `${p.lat.toFixed(3)},${p.lng.toFixed(3)}`)
      .join('|');
    return `${trip.id}:${selectedTransport?.mode || 'road'}:${trip.originCoords.lat.toFixed(3)},${trip.originCoords.lng.toFixed(3)}:${stopSig}:${trip.destinationCoords.lat.toFixed(3)},${trip.destinationCoords.lng.toFixed(3)}`;
  }, [trip.id, trip.originCoords, trip.destinationCoords, trip.intermediateStopCoords, selectedTransport?.mode]);

  const activeLiveRoute = liveRoute && liveRoute.key === routeKey ? liveRoute : null;

  useEffect(() => {
    onLiveRouteChangeRef.current(activeLiveRoute);
  }, [activeLiveRoute]);

  // Fetch live multi-stop road geometry via server proxy (OpenRouteService primary, OSRM fallback)
  useEffect(() => {
    if (selectedDayNumber !== 'all') return;
    const mode = selectedTransport?.mode || 'personal_vehicle';
    const hasStops = (trip.intermediateStopCoords || []).length > 0;
    if (AIR_OR_WATER_MODES.has(mode) && !hasStops) return;

    const controller = new AbortController();
    fetch('/api/route', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        from: trip.originCoords,
        to: trip.destinationCoords,
        waypoints: trip.intermediateStopCoords || [],
        mode,
      }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            status?: string;
            distanceKm?: number;
            durationMinutes?: number;
            points?: GeoPoint[];
            provider?: 'openrouteservice' | 'osrm';
            sourceLabel?: string;
          } | null
        ) => {
          if (!data || data.status === 'unavailable' || !Array.isArray(data.points) || data.points.length < 2) return;
          setLiveRoute({
            key: routeKey,
            points: data.points,
            distanceKm: data.distanceKm ?? 0,
            durationMinutes: data.durationMinutes ?? 0,
            provider: data.provider || 'osrm',
            sourceLabel: data.sourceLabel || 'Live Road Routing',
          });
        }
      )
      .catch(() => {
        // Silently keep built-in corridor fallback when offline or rate-limited
      });

    return () => controller.abort();
  }, [routeKey, selectedDayNumber, selectedTransport?.mode, trip.originCoords, trip.destinationCoords, trip.intermediateStopCoords]);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;
    group.clearLayers();

    const boundsPoints: Array<[number, number]> = [];

    const addMarker = (pt: GeoPoint, color: string, label: string, html: string) => {
      const icon = L.divIcon({
        className: 'custom-tm-pin',
        html: `<div style="width:26px;height:26px;border-radius:9999px;background:${color};color:#fff;font-weight:700;font-size:11px;display:flex;align-items:center;justify-content:center;border:2px solid #fff;box-shadow:0 4px 12px rgba(15,23,42,0.3);">${label}</div>`,
        iconSize: [26, 26],
        iconAnchor: [13, 13],
      });
      L.marker([pt.lat, pt.lng], { icon }).bindPopup(html).addTo(group);
      boundsPoints.push([pt.lat, pt.lng]);
    };

    if (selectedDayNumber === 'all') {
      const stopCoords = trip.intermediateStopCoords || [];
      const stopNames = trip.intermediateStops || [];
      const corridor: GeoPoint[] =
        activeLiveRoute && activeLiveRoute.points.length >= 2
          ? activeLiveRoute.points
          : stopCoords.length > 0
          ? [trip.originCoords, ...stopCoords, trip.destinationCoords]
          : selectedTransport?.routePoints && selectedTransport.routePoints.length >= 2
          ? selectedTransport.routePoints
          : [trip.originCoords, trip.destinationCoords];

      L.polyline(
        corridor.map((p) => [p.lat, p.lng] as [number, number]),
        {
          color: '#0B5FFF',
          weight: 3.5,
          dashArray: selectedTransport?.mode === 'flight' && stopCoords.length === 0 ? '6 6' : undefined,
          opacity: 0.9,
        }
      ).addTo(group);

      addMarker(
        trip.originCoords,
        '#0F172A',
        'A',
        `<strong>Origin: ${trip.origin}</strong><br/><span style="font-size:11px">${selectedTransport?.title || ''}</span>`
      );
      stopCoords.forEach((pt, idx) => {
        const stopLabel = stopNames[idx] || pt.label || `Stop ${idx + 1}`;
        addMarker(
          pt,
          '#7C3AED',
          `S${idx + 1}`,
          `<strong>Intermediate Stop ${idx + 1}: ${stopLabel}</strong><br/><span style="font-size:11px">En route between ${trip.origin} and ${trip.destination}</span>`
        );
      });
      addMarker(
        trip.destinationCoords,
        '#0B5FFF',
        'B',
        `<strong>Destination: ${trip.destination}</strong><br/><span style="font-size:11px">${trip.daysCount} days · select a Day tab to inspect stops</span>`
      );
    } else {
      // Do not plot Google Places coordinates/names onto non-Google OpenStreetMap tiles
      if (selectedStay && selectedStay.sourceProvider !== 'google_places' && selectedStay.sourceProvider !== 'combined') {
        addMarker(
          selectedStay.coords,
          '#059669',
          'H',
          `<strong>Stay: ${selectedStay.name}</strong><br/><span style="font-size:11px">${selectedStay.neighborhood}</span>`
        );
      }

      const actCoords: Array<[number, number]> = visibleActivities.map((a) => [a.coords.lat, a.coords.lng]);
      if (actCoords.length >= 2) {
        L.polyline(actCoords, { color: '#D97706', weight: 2.5, opacity: 0.85 }).addTo(group);
      }

      visibleActivities.forEach((act, idx) => {
        addMarker(
          act.coords,
          '#D97706',
          `${idx + 1}`,
          `<strong>Day ${act.dayNumber}: ${act.title}</strong><br/><span style="font-size:11px">${act.startTime}–${act.endTime} · ${act.neighborhood}</span>`
        );
      });
    }

    if (boundsPoints.length >= 2) {
      map.fitBounds(boundsPoints, { padding: [48, 48], maxZoom: 13 });
    } else if (boundsPoints.length === 1) {
      map.setView(boundsPoints[0], 12);
    }
    const resizeTimer = window.setTimeout(() => map.invalidateSize(), 60);
    return () => window.clearTimeout(resizeTimer);
  }, [trip, selectedDayNumber, selectedTransport, selectedStay, visibleActivities, activeLiveRoute]);

  return (
    <>
      <div ref={containerRef} data-testid="trip-leaflet-map" className="w-full h-full z-0" />
      {tileErrorCount >= 4 && (
        <div className="absolute bottom-3 left-3 right-3 z-[400] bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-600 dark:text-slate-300">
          Map background tiles could not be loaded offline — route polylines and numbered coordinates remain interactive.
        </div>
      )}
    </>
  );
}

export function TripMap({ trip, selectedDayNumber, onSelectDay, theme, distanceUnit }: TripMapProps) {
  const googleMapsApiKey = getConfiguredGoogleMapsKey();
  const [fallbackLiveRoute, setFallbackLiveRoute] = useState<LiveRouteState | null>(null);

  const selectedTransport = useMemo(
    () => trip.transportOptions.find((t) => t.id === trip.selectedTransportId) || trip.transportOptions[0],
    [trip]
  );

  const selectedStay = useMemo(
    () => trip.accommodationOptions.find((s) => s.id === trip.selectedAccommodationId) || trip.accommodationOptions[0],
    [trip]
  );

  const visibleActivities = useMemo(() => {
    const days =
      selectedDayNumber === 'all'
        ? trip.itinerary
        : trip.itinerary.filter((d) => d.dayNumber === selectedDayNumber);
    return days.flatMap((d) => d.activities.map((a) => ({ ...a, dayNumber: d.dayNumber })));
  }, [trip.itinerary, selectedDayNumber]);

  const activeLiveRoute = googleMapsApiKey ? null : fallbackLiveRoute;

  return (
    <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col">
      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            Interactive Route & Itinerary Map
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {selectedTransport
              ? `${selectedTransport.title} · ${formatDistance(
                  activeLiveRoute && selectedDayNumber === 'all' && activeLiveRoute.distanceKm > 0
                    ? activeLiveRoute.distanceKm
                    : selectedTransport.distanceKm,
                  distanceUnit
                )} · ${formatDuration(
                  activeLiveRoute && selectedDayNumber === 'all' && activeLiveRoute.durationMinutes > 0
                    ? activeLiveRoute.durationMinutes
                    : selectedTransport.durationMinutes
                )}`
              : `${trip.origin} → ${trip.destination}`}
            {activeLiveRoute && selectedDayNumber === 'all'
              ? ` · ${activeLiveRoute.provider === 'openrouteservice' ? 'OpenRouteService' : 'OSRM'} road route`
              : ''}
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg overflow-x-auto max-w-full">
          <button
            type="button"
            onClick={() => onSelectDay('all')}
            className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
              selectedDayNumber === 'all'
                ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
            }`}
          >
            Full Route
          </button>
          {trip.itinerary.slice(0, 6).map((d) => (
            <button
              key={d.dayNumber}
              type="button"
              onClick={() => onSelectDay(d.dayNumber)}
              className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
                selectedDayNumber === d.dayNumber
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
              }`}
            >
              Day {d.dayNumber}
            </button>
          ))}
        </div>
      </div>

      <div className="relative h-[380px] sm:h-[420px] w-full">
        {googleMapsApiKey ? (
          <GoogleTripMapView
            apiKey={googleMapsApiKey}
            trip={trip}
            selectedDayNumber={selectedDayNumber}
            selectedTransport={selectedTransport}
            selectedStay={selectedStay}
            visibleActivities={visibleActivities}
            theme={theme}
          />
        ) : (
          <LeafletFallbackMapView
            trip={trip}
            selectedDayNumber={selectedDayNumber}
            selectedTransport={selectedTransport}
            selectedStay={selectedStay}
            visibleActivities={visibleActivities}
            onLiveRouteChange={setFallbackLiveRoute}
          />
        )}
      </div>

      <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
        <span><strong className="text-slate-900 dark:text-slate-100">A</strong> Origin</span>
        {trip.intermediateStops && trip.intermediateStops.length > 0 && (
          <span><strong className="text-violet-700 dark:text-violet-400">S1..</strong> Intermediate Stop</span>
        )}
        <span><strong className="text-[#0B5FFF] dark:text-[#60A5FA]">B</strong> Destination</span>
        <span><strong className="text-emerald-600 dark:text-emerald-400">H</strong> Selected Stay</span>
        <span><strong className="text-amber-600 dark:text-amber-400">1..N</strong> Daily Stops</span>
        {googleMapsApiKey ? (
          <span className="ml-auto text-[11px] text-slate-500 dark:text-slate-400">
            Interactive map powered by Google Maps
          </span>
        ) : (
          activeLiveRoute &&
          selectedDayNumber === 'all' && (
            <span className="ml-auto text-[11px] text-slate-500 dark:text-slate-400">
              Routed via {activeLiveRoute.sourceLabel}
            </span>
          )
        )}
      </div>
    </div>
  );
}
