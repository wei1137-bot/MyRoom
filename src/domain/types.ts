export type Vec3 = [number, number, number];
export type Quaternion = [number, number, number, number];
export type Pose = { positionM: Vec3; quaternionXyzw: Quaternion };
export type EvidenceStatus = 'unknown' | 'estimated' | 'observed' | 'measured' | 'confirmed';
export interface Fact<T> {
  value: T | null;
  status: EvidenceStatus;
  sourceIds: string[];
  uncertainty: { absolute: number; unit: string } | null;
  method: string;
  notes: string;
}
export interface Reference {
  id: string;
  kind: 'photo' | 'document' | 'product' | 'measurement' | 'video';
  path: string;
  sha256: string;
  bytes: number;
  mimeType: string;
  widthPx: number | null;
  heightPx: number | null;
  orientation: number | null;
  thumbnailPath: string | null;
  ingestedAt: string;
  capturedAt: string | null;
  batchId: string | null;
  lightingState: string | null;
  reviewStatus: 'unreviewed' | 'reviewed' | 'excluded';
  notes: string;
}
export interface ReferenceCatalog { schemaVersion: '1.0.0'; sources: Reference[] }
export interface Asset {
  id: string;
  label: string;
  kind: 'mesh' | 'texture' | 'ies' | 'editable-model' | 'point-cloud' | 'splat';
  path: string;
  sha256: string;
  sourceIds: string[];
  derivedFrom: string[];
  license: string;
  notes: string;
}
export interface Material {
  id: string;
  label: string;
  baseColorLinear: Fact<Vec3>;
  roughness: Fact<number>;
  metalness: Fact<number>;
  transmission: Fact<number>;
  ior: Fact<number>;
  textureAssetIds: string[];
  notes: string;
}
export interface RoomObject {
  id: string;
  label: string;
  category: string;
  pose: Fact<Pose>;
  dimensionsM: Fact<Vec3>;
  assetId: string | null;
  materialIds: string[];
  modelingStatus: 'unmodeled' | 'blocked' | 'proxy' | 'draft' | 'review' | 'accepted';
  notes: string;
}
export interface RoomLight {
  id: string;
  label: string;
  kind: 'point' | 'spot' | 'area' | 'directional' | 'environment' | 'screen';
  pose: Fact<Pose>;
  enabled: Fact<boolean>;
  output: Fact<{value: number; unit: 'lm' | 'cd' | 'cd/m2' | 'lx'}>;
  colorTemperatureK: Fact<number>;
  distribution: Fact<{kind: 'isotropic' | 'cone' | 'lambertian' | 'ies' | 'environment'; coneAngleRad: number | null; iesAssetId: string | null}>;
  sizeM: Fact<Vec3>;
  castsShadow: Fact<boolean>;
  notes: string;
}
/** Virtual edits are scenarios, not new assertions about the physical room. */
export interface WorkspaceState {
  objectPoses: {objectId:string;pose:Pose}[];
  lightOverrides: {lightId:string;enabled:boolean;multiplier:number;colorTemperatureK:number|null}[];
  objectGroups?: {id:string;label:string;objectIds:string[]}[];
}
export interface Scene {
  schemaVersion: '1.0.0';
  id: string;
  label: string;
  revision: number;
  updatedAt: string;
  units: 'm';
  referenceCatalog: 'data/references/index.json';
  coordinateSystem: { handedness: 'right'; up: '+Y'; rotation: 'quaternion-xyzw'; origin: Fact<string>; xDirection: string; zDirection: string };
  room: { id: string; label: string; widthM: Fact<number>; depthM: Fact<number>; heightM: Fact<number>; outlineXZ?:Fact<[number,number][]>; notes: string };
  assets: Asset[];
  materials: Material[];
  objects: RoomObject[];
  lights: RoomLight[];
  measurements: {id: string; targetId: string; property: string; reading: Fact<number>; unit: 'm'|'rad'|'K'|'lm'|'lx'|'cd'|'cd/m2'}[];
  relationships: {id: string; subjectId: string; predicate: 'supported-by'|'attached-to'|'inside'|'aligned-with'|'distance-to'; objectId: string; distanceM: Fact<number>; sourceIds: string[]; notes: string}[];
  cameras: {id: string; label: string; pose: Fact<Pose>; verticalFovRad: Fact<number>; referenceSourceId: string; lightingPresetId: string|null; exposure: {iso:number|null; shutterSeconds:number|null; fNumber:number|null; whiteBalanceK:number|null}}[];
  presets: {id: string; label: string; kind: 'lighting'|'layout'; sourceIds: string[]; objectPoses: {objectId:string; pose:Pose}[]; lightOverrides: {lightId:string; enabled:boolean; multiplier:number; colorTemperatureK:number|null}[]}[];
  issues: {id:string; title:string; priority:'P0'|'P1'|'P2'; status:'open'|'resolved'; targetIds:string[]; sourceIds:string[]; acceptance:string}[];
  workspace?: WorkspaceState;
}
