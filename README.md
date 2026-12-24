# TripMate AI — Intelligent Multi-Agent Travel Planner

A full-stack travel planning platform built with React 19, TypeScript, Tailwind CSS v4, Express, Leaflet, Recharts, and a 10-agent travel orchestration pipeline powered by the `@google/genai` Interactions API (`gemini-helium`) alongside keyless live APIs (Open-Meteo, Frankfurter FX, OpenStreetMap Nominatim & OSRM) and a clearly labeled deterministic Demo Mode.

## Features
- **Natural-Language Trip Planner**: Extracts origin, destination, dates, travelers, budget, currency, tier, pace, dietary needs, accessibility preferences, and transport modes, and prompts for missing information in a conversational sidebar.
- **10 Coordinated AI Agents (SSE Streaming)**:
  1. Trip Understanding Agent
  2. Transport Agent (flights, buses, trains, metro, local transit, taxis, rentals, road trips, scooters, cycling, walking, ferries, cruises, airport transfers, multimodal combos)
  3. Accommodation Agent
  4. Local Intelligence Agent
  5. Weather Agent
  6. International Travel Agent (visa/passport guidance with official government links)
  7. Itinerary Agent
  8. Budget Agent (zero double-counting engine with per-person/group totals, taxes, fees, contingency)
  9. Validation Agent
  10. Recommendation Agent
- **Interactive Map**: Leaflet map with light/dark basemap switching, origin/destination corridors, hotel pin, numbered daily activity markers, and day filters.
- **Editable Trip Dashboard**: Swap transport modes or stays (live budget recalculation), optimize sightseeing routes (nearest-neighbor), regenerate individual days, toggle rainy-day alternatives, save version snapshots, export ICS calendars, print/PDF itineraries, and copy read-only share links.
- **4 Preloaded Demo Scenarios**: Bangalore → Goa (affordable domestic), Mumbai → Delhi (transport comparison), India → Japan (international), Paris → Rome (cross-border rail vs flight).

## Setup & Development
```bash
npm install
npm run dev       # Starts Express + Vite middleware on http://localhost:3000
npm test          # Runs node:test unit tests for budget, NL parser, routing & ICS
npm run build     # Builds client bundle + server.js
npm start         # Runs production server
```

## Provider Configuration
Copy `.env.example` to `.env`. Without any keys, the platform runs cleanly in **Demo Mode** (clearly labeled as Demo Estimates).
- `GEMINI_API_KEY`: Enables live Gemini multi-agent enrichment and conversational chat.
- **Keyless Live APIs** (enabled automatically in Hybrid Mode): Open-Meteo Weather, Frankfurter FX (ECB rates), OpenStreetMap Nominatim geocoding, and OSRM routing.
- **Optional Paid APIs**: `VITE_GOOGLE_MAPS_API_KEY` (Google Places API (New) for live stays & reviews), `AVIATIONSTACK_API_KEY`, `OPENROUTESERVICE_API_KEY`, `TAVILY_API_KEY`.
