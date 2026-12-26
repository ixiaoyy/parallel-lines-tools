export const resizeModes = ['width','height','fit','exact','percent'] as const;
export type Mode = typeof resizeModes[number];
export interface Options {
  mode: Mode;
  width: string;
  height: string;
  percent: string;
  upscale: boolean;
}

export const defaults: Options = { mode: 'width', width: '800', height: '600', percent: '50', upscale: true };
export const bounds = { files: 20, fileBytes: 20 * 1024 * 1024, batchBytes: 100 * 1024 * 1024,
  pixels: 24_000_000, edge: 16384, gifPixels: 100_000_000, resultBytes: 120 * 1024 * 1024 } as const;
export const formats = ['image/jpeg','image/png','image/webp','image/svg+xml','image/gif'];

export type Issue = 'count' | 'batchBytes' | 'size' | 'type' | 'invalid' | 'pixels' | 'animation' | 'vector' | 'format' | 'failed' | 'outputLimit';
export type Dimensions = readonly [width: number, height: number];
export type Entry = { input: File; issue: Issue } | { input: File; output: File; before: Dimensions; after: Dimensions };

export class ResizeError extends Error {
  constructor(readonly issue: Issue) { super(issue); }
}
