import { useTranslation } from 'react-i18next';
import type { ToolComponentProps } from '@tools/defineTool';
import DocumentSource from '../../../../features/documents/DocumentSource';
import StudyEditor from './StudyEditor';

export default function DocumentStudy({ title }: ToolComponentProps) {
  const { i18n } = useTranslation();
  const zh = (i18n.resolvedLanguage ?? i18n.language).startsWith('zh');
  const mode = window.location.hash === '#desk-study-v1?mode=outline' ? 'outline' : 'summary';
  return <DocumentSource title={title} zh={zh}>{doc => <StudyEditor doc={doc} zh={zh} initial={mode} />}</DocumentSource>;
}
