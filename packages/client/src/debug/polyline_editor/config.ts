export function isPolylineDebugEnabled(): boolean {
  return import.meta.env.VITE_DEBUGGING_CREATE_POLYLINES === 'true';
}
