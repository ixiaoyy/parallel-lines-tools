import ToolLayout from '@components/ToolLayout';
import BeadPatternWorkspace from 'features/beadPattern/BeadPatternWorkspace';

export default function BeadPatternPage() {
  return (
    <ToolLayout
      icon="material-symbols-light:image-outline-rounded"
      type="image-generic"
      fullPath="image-generic/bead-pattern"
      i18n={{
        name: 'translation:mainSiteTools.bead.title',
        description: 'translation:mainSiteTools.bead.description',
        shortDescription: 'translation:mainSiteTools.bead.shortDescription'
      }}
    >
      <BeadPatternWorkspace />
    </ToolLayout>
  );
}
