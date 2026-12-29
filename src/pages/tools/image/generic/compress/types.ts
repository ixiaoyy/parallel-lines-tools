export interface InitialValuesType {
  maxFileSizeInMB: number;
  quality: number;
  format?: 'keep' | 'image/jpeg' | 'image/png' | 'image/webp';
  maxWidthOrHeight?: number;
}

export interface CompressionExecution {
  signal?: AbortSignal;
  /** 中间图像留在处理链，不预先打包；独立下载默认仍生成 ZIP。 */
  archive?: boolean;
  /** 文件对话按上限交付，不对已经达标的同格式图片重复编码。 */
  keepIfFits?: boolean;
  /** 无硬目标时不将更大的同格式文件当作压缩成果。 */
  preferSmaller?: boolean;
  /** 已指定精确尺寸的前置结果只调质量，不再缩小。 */
  keepResolution?: boolean;
  onProgress?: (percent: number) => void;
}
