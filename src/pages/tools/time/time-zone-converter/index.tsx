import {
  Alert,
  Autocomplete,
  Box,
  Chip,
  FormControl,
  FormControlLabel,
  FormLabel,
  Paper,
  Radio,
  RadioGroup,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
  createFilterOptions
} from '@mui/material';
import { useEffect, useMemo, useState } from 'react';
import { Helmet } from 'react-helmet';
import { useTranslation } from 'react-i18next';
import { TIME_ZONE_PATH, TOOLBOX_ORIGIN } from '@tools/publicSearchPages';
import {
  currentMinute,
  dayDifference,
  displayDate,
  localTimeZone,
  resolveZonedTime,
  timeZoneOptions,
  zonedTime,
  type TimeZoneOption
} from './service';

const filterZones = createFilterOptions<TimeZoneOption>({
  stringify: (option) => option.search
});

export default function TimeZoneConverter() {
  const { t, i18n } = useTranslation('time', {
    keyPrefix: 'timeZoneConverter'
  });
  const language = i18n.resolvedLanguage || 'zh';
  const [local] = useState(localTimeZone);
  const zones = useMemo(
    () => timeZoneOptions(language, local),
    [language, local]
  );
  const [source, setSource] = useState(local);
  const [target, setTarget] = useState('UTC');
  const [mode, setMode] = useState<'now' | 'custom'>('now');
  const [now, setNow] = useState(() => currentMinute());
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [selected, setSelected] = useState<number | null>(null);

  useEffect(() => {
    if (mode !== 'now') return;
    let timer: number;
    // 数字只显示到分钟；只在分钟切换时更新，离开即时模式即停止。
    const schedule = () => {
      timer = window.setTimeout(
        () => {
          setNow(currentMinute());
          schedule();
        },
        60_000 - (Date.now() % 60_000)
      );
    };
    schedule();
    return () => window.clearTimeout(timer);
  }, [mode]);

  const selectMode = (next: 'now' | 'custom' | null) => {
    if (next === null || next === mode) return;
    if (next === 'now') {
      setNow(currentMinute());
    } else if (date === '' && time === '') {
      // 第一次指定时刻，用来源城市的当前日期和时间预填。
      const draft = zonedTime(currentMinute(), source);
      setDate(draft.date);
      setTime(draft.time);
    }
    setMode(next);
  };

  const resolved =
    mode === 'custom' ? resolveZonedTime(date, time, source) : null;
  const choices = resolved?.kind === 'valid' ? resolved.instants : [];
  const instant =
    mode === 'now' ? now : choices.length === 1 ? choices[0] : selected;
  const from = instant === null ? null : zonedTime(instant, source);
  const to = instant === null ? null : zonedTime(instant, target);
  const days = from && to ? dayDifference(from.date, to.date) : 0;
  const dayLabel =
    days === 1
      ? t('nextDay')
      : days === -1
        ? t('previousDay')
        : days > 1
          ? t('daysLater', { count: days })
          : t('daysEarlier', { count: -days });
  const zone = (id: string) => zones.find((option) => option.id === id)!;

  return (
    <Paper id="tool" variant="outlined" sx={{ p: { xs: 2, sm: 3 } }}>
      <Helmet>
        <link rel="canonical" href={TOOLBOX_ORIGIN + TIME_ZONE_PATH} />
      </Helmet>
      <Stack spacing={2.5}>
        <Box>
          <ToggleButtonGroup
            exclusive
            size="small"
            color="primary"
            value={mode}
            onChange={(_, value: 'now' | 'custom' | null) => selectMode(value)}
            aria-label={t('mode')}
          >
            <ToggleButton value="now">{t('now')}</ToggleButton>
            <ToggleButton value="custom">{t('custom')}</ToggleButton>
          </ToggleButtonGroup>
        </Box>

        <Box
          sx={{
            display: 'grid',
            gap: 2,
            gridTemplateColumns: {
              xs: 'minmax(0, 1fr)',
              sm: 'repeat(2, minmax(0, 1fr))'
            }
          }}
        >
          <Autocomplete
            disableClearable
            options={zones}
            value={zone(source)}
            onChange={(_, option) => {
              setSource(option.id);
              setSelected(null);
            }}
            isOptionEqualToValue={(option, value) => option.id === value.id}
            filterOptions={filterZones}
            noOptionsText={t('noOptions')}
            renderInput={(params) => (
              <TextField {...params} label={t('source')} />
            )}
          />
          <Autocomplete
            disableClearable
            options={zones}
            value={zone(target)}
            onChange={(_, option) => setTarget(option.id)}
            isOptionEqualToValue={(option, value) => option.id === value.id}
            filterOptions={filterZones}
            noOptionsText={t('noOptions')}
            renderInput={(params) => (
              <TextField {...params} label={t('target')} />
            )}
          />
          {mode === 'custom' && (
            <>
              <TextField
                type="date"
                value={date}
                label={t('date')}
                InputLabelProps={{ shrink: true }}
                onChange={(event) => {
                  setDate(event.target.value);
                  setSelected(null);
                }}
              />
              <TextField
                type="time"
                value={time}
                label={t('time')}
                InputLabelProps={{ shrink: true }}
                inputProps={{ step: 60 }}
                onChange={(event) => {
                  setTime(event.target.value);
                  setSelected(null);
                }}
              />
            </>
          )}
        </Box>

        {resolved?.kind === 'invalid' && (
          <Alert severity="warning">{t('invalid')}</Alert>
        )}
        {resolved?.kind === 'missing' && (
          <Alert severity="warning">{t('missing')}</Alert>
        )}
        {choices.length > 1 && (
          <FormControl component="fieldset">
            <FormLabel component="legend">{t('ambiguous')}</FormLabel>
            <RadioGroup
              value={selected ?? ''}
              onChange={(_, value) => setSelected(Number(value))}
            >
              {choices.map((value, index) => (
                <FormControlLabel
                  key={value}
                  value={value}
                  control={<Radio />}
                  label={t(index === 0 ? 'first' : 'second', {
                    offset: zonedTime(value, source).offset
                  })}
                />
              ))}
            </RadioGroup>
          </FormControl>
        )}

        {from && to && (
          <Box
            aria-live={mode === 'custom' ? 'polite' : 'off'}
            sx={{
              bgcolor: 'action.hover',
              borderRadius: 1,
              display: 'grid',
              gap: 2,
              px: { xs: 2, sm: 3 },
              py: 2.5,
              gridTemplateColumns: {
                xs: 'minmax(0, 1fr)',
                sm: 'repeat(2, minmax(0, 1fr))'
              }
            }}
          >
            <Box>
              <Typography component="h2" variant="subtitle2">
                {zone(source).label}
                {source === local && <> · {t('local')}</>}
              </Typography>
              <Typography
                variant="h3"
                component="p"
                sx={{ fontVariantNumeric: 'tabular-nums' }}
              >
                {from.time}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                {displayDate(from.date, language, true)} · {from.offset}
              </Typography>
            </Box>
            <Box
              sx={{
                borderColor: 'divider',
                borderStyle: 'solid',
                borderWidth: { xs: '1px 0 0', sm: '0 0 0 1px' },
                pt: { xs: 2, sm: 0 },
                pl: { sm: 2 }
              }}
            >
              <Typography component="h2" variant="subtitle2">
                {zone(target).label}
              </Typography>
              <Stack direction="row" spacing={1} alignItems="center">
                <Typography
                  variant="h3"
                  component="p"
                  color="primary"
                  sx={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}
                >
                  {to.time}
                </Typography>
                {days !== 0 && (
                  <Chip color="primary" label={dayLabel} size="small" />
                )}
              </Stack>
              <Typography variant="body2" color="text.secondary">
                {displayDate(to.date, language, true)} · {to.offset}
              </Typography>
            </Box>
          </Box>
        )}

        <Typography variant="body2" color="text.secondary">
          {t('privacy')}
        </Typography>
        <Box component="section" aria-labelledby="time-zone-example">
          <Typography id="time-zone-example" component="h2" variant="subtitle1">
            {t('exampleTitle')}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {t('exampleText')}
          </Typography>
        </Box>
      </Stack>
    </Paper>
  );
}
