import { useDocumentReview } from '../../../../features/documents/useDocumentReview';
import { parseReply, type Draft, type packet } from './model';

/** 保留翻译的输入与逐段校验，仅复用一次性工作台确认通道。 */
export function useTranslationReview(receive: (items: Map<number, Draft>) => void) {
  return useDocumentReview('translation',
    (text, data: NonNullable<ReturnType<typeof packet>>) => parseReply(text, data.items.map(item => item.id)), receive);
}
