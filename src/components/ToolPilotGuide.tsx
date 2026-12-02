import { Box, Button, Link as MuiLink, Stack, TextField, Typography } from '@mui/material';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

const pilotGuides = {
  'office/excel-merge': {
    id: 'excel',
    related: [
      { path: 'office/excel-formulas', href: 'https://pingxingxian.space/tools/excel-formulas', label: 'toolPilot.excel.formulas' },
      { path: 'csv/csv-to-json', label: 'toolPilot.excel.csv' }
    ]
  },
  'image-generic/compress': {
    id: 'compress',
    related: [
      { path: 'image-generic/resize', label: 'toolPilot.compress.resize' },
      { path: 'image-generic/crop', label: 'toolPilot.compress.crop' }
    ]
  }
} as const;

export type PilotGuide = (typeof pilotGuides)[keyof typeof pilotGuides];
export function toolPilotGuide(path: string): PilotGuide | undefined {
  return pilotGuides[path as keyof typeof pilotGuides];
}

export function publicToolUrl(path: string) {
  return `https://tools.pingxingxian.space/${path}`;
}

export function ToolPilotShare({ path }: { path: string }) {
  const { t } = useTranslation();
  const [state, setState] = useState<'idle' | 'copied' | 'manual'>('idle');
  const url = publicToolUrl(path);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setState('copied');
    } catch {
      setState('manual');
    }
  }

  return (
    <Stack gap={1} alignItems="flex-start" sx={{ mt: 1.25 }}>
      <Stack direction="row" alignItems="center" gap={1.25} flexWrap="wrap">
        <Button type="button" size="small" variant="text" onClick={() => void copy()}
          sx={{ minHeight: 44, px: 1 }}>
          {t('toolPilot.copyLink')}
        </Button>
        {state === 'copied' && (
          <Typography component="span" variant="body2" role="status">
            {t('toolPilot.copied')}
          </Typography>
        )}
      </Stack>
      {state === 'manual' && (
        <TextField
          label={t('toolPilot.manualCopy')}
          value={url}
          size="small"
          fullWidth
          autoFocus
          inputProps={{ readOnly: true, onFocus: (event: React.FocusEvent<HTMLInputElement>) => event.currentTarget.select() }}
        />
      )}
    </Stack>
  );
}

export default function ToolPilotGuide({ guide }: { guide: PilotGuide }) {
  const { t } = useTranslation();
  const key = guide.id === 'excel' ? 'toolPilot.excel' : 'toolPilot.compress';
  return (
    <Box component="section" aria-labelledby="tool-pilot-example" sx={{
      my: { xs: 3, md: 5 }, mx: 'auto', maxWidth: 980, borderTop: 1,
      borderColor: 'divider', p: { xs: 2, sm: 3 }
    }}>
      <Stack spacing={1.5}>
        <Typography variant="h6" component="h2" id="tool-pilot-example">
          {t('toolPilot.example')}
        </Typography>
        <Typography variant="subtitle1" component="h3" fontWeight={650}>{t(`${key}.exampleTitle`)}</Typography>
        <Typography variant="body2" color="text.secondary">{t(`${key}.exampleText`)}</Typography>
        <Typography variant="subtitle2" component="h3" sx={{ pt: 1 }}>
          {t('toolPilot.related')}
        </Typography>
        <Stack direction="row" spacing={2} useFlexGap flexWrap="wrap">
          {guide.related.map((item) => 'href' in item ? (
            <MuiLink key={item.path} href={item.href} rel="noopener noreferrer">
              {t(item.label)}
            </MuiLink>
          ) : (
            <MuiLink key={item.path} component={Link} to={`/${item.path}`}>
              {t(item.label)}
            </MuiLink>
          ))}
        </Stack>
      </Stack>
    </Box>
  );
}
