import { Box, Link, Stack, Typography, useTheme } from '@mui/material';
import { Link as RouterLink, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { RESUME_OVERVIEW_PATH, TIME_ZONE_PATH } from '@tools/publicSearchPages';

/** 与主站保持一致的四个产品入口，跨站链接均在当前标签打开。 */
export default function SiteFooter() {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const isHome = useLocation().pathname === '/';
  const chinese = (i18n.resolvedLanguage ?? 'zh').startsWith('zh');
  return (
    <Box
      component="footer"
      sx={{
        px: 2,
        py: 2.5,
        textAlign: 'center',
        ...(isHome && {
          display:'flex', alignItems:'center', flexWrap:'wrap', justifyContent:'space-between',
          columnGap:2, px:'max(5%, calc((100% - 1152px) / 2))',
          borderTop:'1px solid', borderTopColor:'divider', '& a':{color:'text.secondary', textDecoration:'none'},
          '@media (max-width: 900px)': { flexDirection: 'column' }
        }),
        bgcolor:
          isHome ? (theme.palette.mode === 'light' ? '#fafbfd' : '#10141d') : 'transparent',
        // 窄屏为已有的固定返回顶部按钮留出空间，避免遮住聊天入口。
        '@media (max-width: 359px)': { pr: 9 }
      }}
    >
      <Stack
        component="nav"
        aria-label={t('footer.navigation')}
        direction="row"
        spacing={{ xs: 0, sm: 1.5 }}
        alignItems="center"
        justifyContent="center"
        sx={{
          color: 'text.secondary',
          fontSize: 14,
          '& a': {
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            minWidth: 44,
            minHeight: 44
          }
        }}
      >
        <Link
          href="https://pingxingxian.space/"
          color="inherit"
          underline="hover"
        >
          {t('footer.games')}
        </Link>
        <Typography component="span" aria-hidden="true">
          |
        </Typography>
        <Link
          href="https://forum.pingxingxian.space/"
          color="inherit"
          underline="hover"
        >
          {t('footer.community')}
        </Link>
        <Typography component="span" aria-hidden="true">
          |
        </Typography>
        <Link
          component={RouterLink}
          to="/"
          aria-current="page"
          color="inherit"
          underline="hover"
          fontWeight={700}
        >
          {t('footer.tools')}
        </Link>
        <Typography component="span" aria-hidden="true">
          |
        </Typography>
        <Link
          href="https://chat.pingxingxian.space/"
          color="inherit"
          underline="hover"
        >
          {t('footer.chat')}
        </Link>
      </Stack>
      {isHome && (
        <Stack
          direction="row"
          justifyContent="center"
          spacing={2}
          useFlexGap
          sx={{ fontSize: 13, flexWrap:'wrap', rowGap:1 }}
        >
          <Link href="https://pingxingxian.space/desk/" target="_blank" rel="noopener noreferrer">{chinese ? '工作台 ↗' : 'Desk ↗'}</Link>
          <Link href="https://pingxingxian.space/feedback.html#tools" target="_blank" rel="noopener noreferrer">{t('navbar.feedback')}</Link>
          <Link href="https://pingxingxian.space/christmas-tree/index.html" target="_blank" rel="noopener noreferrer">{t('navbar.wishTree')}</Link>
          <Link href={TIME_ZONE_PATH}>
            {chinese ? '时区换算' : 'Time Zone Converter'}
          </Link>
          {import.meta.env.VITE_RESUME_ENTRY_ENABLED === 'true' && (
            <Link href={RESUME_OVERVIEW_PATH}>
              {t('externalApps.resume.title')}
            </Link>
          )}
        </Stack>
      )}
    </Box>
  );
}
