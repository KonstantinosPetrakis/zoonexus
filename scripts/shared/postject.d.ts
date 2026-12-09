declare module 'postject' {
  export interface PostjectOptions {
    machoSegmentName?: string;
    sentinelFuse?: string;
    overwrite?: boolean;
  }

  export function inject(
    filename: string,
    resourceName: string,
    resourceData: Buffer,
    options?: PostjectOptions
  ): Promise<void>;
}
