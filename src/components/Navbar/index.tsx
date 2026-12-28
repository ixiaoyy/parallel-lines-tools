import HomeBar from './HomeBar';
import LanguageRounded from '@mui/icons-material/LanguageRounded';
import React from 'react';
import {
  AppBar,
  Box,
  FormControl,
  IconButton,
  MenuItem,
  Select,
  SelectChangeEvent,
  Stack,
  Toolbar,
  Typography,
  useTheme
} from '@mui/material';
import WbSunnyOutlinedIcon from '@mui/icons-material/WbSunnyOutlined';
import DarkModeOutlinedIcon from '@mui/icons-material/DarkModeOutlined';
import { Link, useLocation } from 'react-router-dom';
import { Mode } from 'components/App';
import { useTranslation } from 'react-i18next';

interface NavbarProps {
  mode: Mode;
  onChangeMode: () => void;
}

const languages = [
  { code: 'zh', label: '简体中文' },
  { code: 'en', label: 'English' },
  { code: 'de', label: 'Deutsch' },
  { code: 'es', label: 'Español' },
  { code: 'fr', label: 'Français' },
  { code: 'pt', label: 'Português' },
  { code: 'ja', label: '日本語' },
  { code: 'hi', label: 'हिंदी' },
  { code: 'nl', label: 'Nederlands' },
  { code: 'ru', label: 'Русский' },
  { code: 'uk', label: 'Українська' }
];

/** 提供工具箱品牌、语言及主题入口；不在使用界面展示项目源码或版本信息。 */
const Navbar: React.FC<NavbarProps> = ({ mode, onChangeMode }) => {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const isHome = useLocation().pathname === '/';
  const isDark = theme.palette.mode === 'dark';
  const modeLabel = t(
    mode === 'light'
      ? 'navbar.themeLight'
      : mode === 'dark'
        ? 'navbar.themeDark'
        : 'navbar.themeSystem'
  );

  // i18next 的本地语言缓存只保存语言代码，不保存工具输入。
  const handleLanguageChange = (event: SelectChangeEvent) => {
    void i18n.changeLanguage(event.target.value);
  };

  const controls = (
    <>
      {/* 工具输入和当前文件均保留在本页，反馈只使用固定来源。 */}
      {!isHome && (
        <IconButton
          component="a"
          href="https://pingxingxian.space/feedback.html#tools"
          target="_blank"
          rel="noopener noreferrer"
          aria-label={t('navbar.feedback')}
          title={t('navbar.feedback')}
          sx={{
            minWidth: 44,
            minHeight: 44,
            gap: 0.75,
            color: 'text.primary',
            fontSize: 14,
            borderRadius: 2
          }}
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M6 4h12a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3h-7l-5 3v-3a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3ZM8 9h8m-8 4h5" />
          </svg>
          <Box component="span" sx={{ display: { xs: 'none', sm: 'inline' } }}>
            {t('navbar.feedback')}
          </Box>
        </IconButton>
      )}
      <FormControl
        size="small"
        sx={{ minWidth: isHome ? 34 : { xs: 96, md: 108 } }}
      >
        <Select
          value={i18n.resolvedLanguage || 'zh'}
          onChange={handleLanguageChange}
          renderValue={
            isHome ? () => <LanguageRounded fontSize="small" /> : undefined
          }
          title={t('navbar.language')}
          inputProps={{ 'aria-label': t('navbar.language') }}
          sx={{
            height: 34,
            fontSize: 13.5,
            borderRadius: '6px',
            bgcolor: 'transparent',
            '& .MuiOutlinedInput-notchedOutline': {
              borderColor: isDark ? 'rgba(255,255,255,0.2)' : '#dad3c8'
            },
            '&:hover .MuiOutlinedInput-notchedOutline': {
              borderColor: isDark ? 'rgba(255,255,255,0.38)' : '#bfb6a8'
            },
            '& .MuiSelect-select': {
              py: 0.5,
              pl: 1.5,
              pr: '28px !important'
            },
            ...(isHome && {
              '& .MuiSelect-select.MuiInputBase-input': {
                p: '7px !important',
                display: 'grid',
                placeItems: 'center'
              },
              '& .MuiSelect-icon, & fieldset': { display: 'none' }
            })
          }}
        >
          {languages.map((language) => (
            <MenuItem key={language.code} value={language.code}>
              {language.label}
            </MenuItem>
          ))}
        </Select>
      </FormControl>
      <IconButton
        aria-label={t('navbar.theme', { mode: modeLabel })}
        title={t('navbar.theme', { mode: modeLabel })}
        onClick={onChangeMode}
        sx={{
          width: 38,
          height: 38,
          color: isDark ? '#e6dfd5' : '#3a3d42'
        }}
      >
        {isDark ? (
          <DarkModeOutlinedIcon sx={{ fontSize: 21 }} />
        ) : (
          <WbSunnyOutlinedIcon sx={{ fontSize: 21 }} />
        )}
      </IconButton>
    </>
  );

  if (isHome) return <HomeBar>{controls}</HomeBar>;
  return (
    <AppBar
      position="static"
      sx={{
        background: 'transparent',
        boxShadow: 'none',
        color: 'text.primary',
        borderBottom: '1px solid',
        borderColor: 'divider'
      }}
    >
      <Toolbar
        sx={{
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: { xs: 1, md: 2 },
          px: { xs: 1.5, sm: 3 },
          '@media (max-width: 365px)': { py: 1, rowGap: 0 },
          width: '100%',
          maxWidth: 1280,
          mx: 'auto'
        }}
      >
        <Box sx={{ minWidth: 0 }}>
          <Typography
            component={Link}
            to="/"
            sx={{
              color: isDark ? '#f3ece1' : '#23262b',
              display: 'inline-flex',
              alignItems: 'center',
              fontSize: { xs: 18, md: 21 },
              fontWeight: 700,
              letterSpacing: '0.01em',
              textDecoration: 'none',
              '&:hover': {
                color: isDark ? '#ffffff' : '#111317'
              }
            }}
          >
            {t('hero.brand')}
          </Typography>
        </Box>
        {/* 手机也常驻语言入口；切换不刷新页面，不丢弃当前工具输入。 */}
        <Stack
          direction="row"
          spacing={{ xs: 0, sm: 0.75, md: 1.25 }}
          alignItems="center"
          sx={{ flexShrink: 0, ml: 'auto' }}
        >
          {controls}
        </Stack>
      </Toolbar>
    </AppBar>
  );
};

export default Navbar;
