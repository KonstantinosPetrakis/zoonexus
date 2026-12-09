export interface PolylinePoint {
  x: number;
  y: number;
  z: number;
}

export interface Polyline {
  id: string;
  name: string;
  color: string; // Hex color e.g. '#3b82f6'
  points: PolylinePoint[];
  visible: boolean;
}

export interface PolylineExportPoint {
  x: number;
  z: number;
  y?: number;
}

export interface PolylineExportData {
  name: string;
  color: string;
  points: PolylineExportPoint[];
}

export interface PolylineExportBundle {
  generatedAt: string;
  polylines: PolylineExportData[];
}
