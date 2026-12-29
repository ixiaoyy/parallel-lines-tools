import { Button, Stack, TextField, Typography } from '@mui/material'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { publicCenterUrl } from './paths'

/** 仅复制中心地址，不包含文件、对话或旧入口的预填参数。 */
export default function FileCenterShare() {
  const { t } = useTranslation();
  const [state, setState] = useState<'idle' | 'copied' | 'manual'>('idle');
  const url = publicCenterUrl;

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
