import { useTranslation } from 'react-i18next';
import type { ToolComponentProps } from '@tools/defineTool';
import DocumentSource from '../../../../features/documents/DocumentSource';
import FitReview from './Review';

export default function ResumeFit({ title }: ToolComponentProps) {
  const { i18n } = useTranslation();
  const zh = (i18n.resolvedLanguage ?? i18n.language).startsWith('zh');
  return <DocumentSource title={title} zh={zh}>{doc => <FitReview doc={doc} zh={zh} />}</DocumentSource>;
}
