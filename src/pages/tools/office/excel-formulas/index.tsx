import ToolLayout from '@components/ToolLayout';
import ExcelFormulaWorkspace from 'features/excelFormulaGuide/ExcelFormulaWorkspace';

export default function ExcelFormulasPage() {
  return (
    <ToolLayout
      icon="fluent:document-landscape-data-24-filled"
      type="office"
      fullPath="office/excel-formulas"
      i18n={{
        name: 'translation:mainSiteTools.excel.title',
        description: 'translation:mainSiteTools.excel.description',
        shortDescription: 'translation:mainSiteTools.excel.shortDescription'
      }}
    >
      <ExcelFormulaWorkspace />
    </ToolLayout>
  );
}
