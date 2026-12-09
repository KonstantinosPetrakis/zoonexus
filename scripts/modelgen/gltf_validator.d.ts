declare module 'gltf-validator' {
  export function validateBytes(
    data: Uint8Array,
    options: { uri: string },
  ): Promise<{
    issues: {
      numErrors: number;
      messages: Array<{ code: string; message: string; severity: number }>;
    };
    info: { totalTriangleCount?: number };
  }>;
}
