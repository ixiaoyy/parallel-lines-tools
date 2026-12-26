import { useTranslation } from 'react-i18next';
import type { ToolComponentProps } from '@tools/defineTool';
import DocumentSource from '../../../../features/documents/DocumentSource';
import { languages, type Language } from './model';
import TranslationEditor from './TranslationEditor';

export default function DocumentTranslate({ title }: ToolComponentProps) {
  const { i18n } = useTranslation();
  const zh = (i18n.resolvedLanguage ?? i18n.language).startsWith('zh');
  const targetCode = /^#desk-translation-v1\?target=([a-z]{2})$/.exec(window.location.hash)?.[1];
  const target = targetCode && Object.hasOwn(languages, targetCode) ? targetCode as Language : zh ? 'en' : 'zh';
  return <DocumentSource title={title} zh={zh}>{doc => <TranslationEditor doc={doc} target={target} zh={zh} />}</DocumentSource>;
}
