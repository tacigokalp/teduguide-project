/**
 * API contract types (Project.md §10.4, base path /api/v1).
 * Written by hand from the draft contract. When Area A publishes docs/openapi.json, replace this
 * file with generated types:  npx openapi-typescript ../docs/openapi.json -o src/api/schema.d.ts
 * Coordinates: metres per floor, origin bottom-left, y up.
 */

export type FloorLevel = number; // -2 ... 4, roof = 5 (decision K6)

export interface Position {
  buildingCode: string;
  floor: FloorLevel;
  x: number;
  y: number;
}

export type LocationType =
  | 'classroom'
  | 'office'
  | 'lab'
  | 'amphitheatre'
  | 'studio'
  | 'meeting'
  | 'library'
  | 'study'
  | 'wc'
  | 'prayer'
  | 'kitchenette'
  | 'cafe'
  | 'technical'
  | 'storage'
  | 'reserved'
  | 'terrace'
  | 'info'
  | 'other';

export interface Occupant {
  personId: number;
  name: string;
  title?: string | null;
}

export interface Location {
  locationId: number;
  code: string;
  name: string;
  nameTr?: string;
  type: LocationType;
  building: string;
  floor: FloorLevel;
  x: number;
  y: number;
  accessible: boolean | null;
  openingHours?: Record<string, string> | null;
  score?: number;
  occupants?: Occupant[];
}

export interface Person {
  personId: number;
  name: string;
  title?: string | null;
  role?: string | null;
  department?: string | null;
  room?: string | null;
  locationId: number | null;
}

export type Intent = 'navigate' | 'locate' | 'query_hours' | 'find_person' | 'general_info' | 'unknown';

export interface QueryRequest {
  text: string;
  lang: 'auto' | 'en' | 'tr';
  accessible: boolean;
  position: Position | null;
  rssi: { bssid: string; rssi: number }[] | null;
}

export interface QueryResponse {
  intent: Intent;
  entities: { room: string | null; person: string | null; facilityType: string | null; floor: number | null };
  parsedBy: 'fastpath' | 'llm' | 'rules';
  verified: boolean;
  results: Location[];
  people?: Person[];
  clarification: { question: string; options: string[] } | null;
  route: Route | null;
  latencyMs: number;
  /** The backend's answer sentence in both languages (S-11). The mock has none. */
  answer?: { text: string; textTr: string };
}

export type StepType = 'walk' | 'stairs' | 'elevator' | 'turn' | 'arrive';

export interface RouteStep {
  index: number;
  type: StepType;
  text: string;
  textTr: string;
  distanceM: number;
  floor: FloorLevel;
  turn: 'left' | 'right' | 'straight' | null;
  polyline: [number, number][]; // [x, y] metres on `floor`
}

export interface Route {
  distanceM: number;
  etaSec: number;
  floorsInvolved: FloorLevel[];
  accessible: boolean;
  steps: RouteStep[];
  geojson?: unknown;
}

export interface RouteRequest {
  from: Position | { locationId: number };
  to: { locationId: number };
  accessible: boolean;
}

export interface PositionRequest {
  method: 'wifi' | 'qr' | 'manual';
  rssi: { bssid: string; rssi: number }[] | null;
  qrPayload: string | null;
  manual: Position | { locationId: number } | null;
}

export interface PositionResponse {
  position: Position;
  confidence: number;
  method: 'wifi' | 'qr' | 'manual';
  errorEstimateM: number;
  fallbackRequired: boolean;
}

export interface Floor {
  floor: FloorLevel;
  label: string;
  svgUrl: string; // picture of the floor (webp; name kept from the contract)
  widthM: number;
  heightM: number;
  bounds: [[number, number], [number, number]]; // [[yMin, xMin], [yMax, xMax]] metres
  aligned: boolean;
}

export interface Building {
  code: string;
  name: string;
}

export interface Health {
  status: 'ok';
  version: string;
  db: string;
  model: 'loaded' | 'missing';
}

export interface ApiErrorBody {
  error: { code: string; message: string; details?: Record<string, unknown> };
}

// ---- admin ----
export interface AdminTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

export interface AuditEntry {
  id: number;
  adminId: string;
  action: 'create' | 'update' | 'delete' | 'import' | 'recalibrate';
  table: string;
  recordId: number | null;
  performedAt: string;
  diff?: Record<string, unknown>;
}

// ---- navigation graph (data/nav/<block>.json, made with the graph editor) ----
export type NodeKind = 'corridor' | 'junction' | 'door' | 'stairs' | 'elevator' | 'entrance';
export type EdgeKind = 'walk' | 'stairs' | 'elevator' | 'outdoor';

export interface NavNode {
  id: string;
  floor: FloorLevel;
  x: number;
  y: number;
  kind: NodeKind;
  accessible: boolean;
  room?: string | null; // location code for door nodes
  refCode?: string | null; // QR sticker / shaft id for stairs, lifts, junctions
}

export interface NavEdge {
  from: string;
  to: string;
  kind: EdgeKind;
  weightM: number;
  accessible: boolean;
}

export interface NavGraph {
  block: string;
  version: number;
  draft?: boolean;
  nodes: NavNode[];
  edges: NavEdge[];
}
