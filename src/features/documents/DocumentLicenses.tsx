import { Box } from '@mui/material';
import cmapLicense from 'pdfjs-dist/cmaps/LICENSE?raw';
import foxitLicense from 'pdfjs-dist/standard_fonts/LICENSE_FOXIT?raw';
import liberationLicense from 'pdfjs-dist/standard_fonts/LICENSE_LIBERATION?raw';

/** 随所有使用文档读取器的页面提供字体及字符映射的原始许可。 */
export default function DocumentLicenses({ zh }: { zh: boolean }) {
  return (
    <Box component="details" sx={{ color: 'text.secondary', fontSize: 13 }}>
      <summary style={{ cursor: 'pointer' }}>{zh ? 'PDF 字体和字符映射许可' : 'PDF font and character mapping licenses'}</summary>
      <Box component="pre" sx={{ maxHeight: 240, overflow: 'auto', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
        {[cmapLicense, foxitLicense, liberationLicense].join('\n\n')}
      </Box>
    </Box>
  );
}
