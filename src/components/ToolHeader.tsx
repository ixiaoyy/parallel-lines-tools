import { Box, Button, Stack, styled, useTheme } from '@mui/material';
import Typography from '@mui/material/Typography';
import ToolBreadcrumb from './ToolBreadcrumb';
import Grid from '@mui/material/Grid';
import { Icon, IconifyIcon } from '@iconify/react';
import { categoriesColors } from '../config/uiConfig';
import { getToolsByCategory } from '@tools/index';
import type { ToolPageActions } from '@tools/defineTool';
import { useEffect, useState } from 'react';
import { isBookmarked, toggleBookmarked } from '@utils/bookmark';
import IconButton from '@mui/material/IconButton';
import { useTranslation } from 'react-i18next';
import useMediaQuery from '@mui/material/useMediaQuery';
import { ToolPilotShare, toolPilotGuide } from './ToolPilotGuide';

const StyledButton = styled(Button)(({ theme }) => ({
  backgroundColor: 'white',
  '&:hover': {
    backgroundColor: theme.palette.primary.main,
    color: 'white'
  }
}));

interface ToolHeaderProps {
  title: string;
  description: string;
  icon?: IconifyIcon | string;
  type: string;
  path: string;
  pageActions?: ToolPageActions;
}

function ToolLinks() {
  const { t } = useTranslation();
  const [examplesVisible, setExamplesVisible] = useState(false);
  const theme = useTheme();
  const isMd = useMediaQuery(theme.breakpoints.down('md'));

  useEffect(() => {
    const timeout = setTimeout(() => {
      const element = document.getElementById('examples');
      if (element && isVisible(element)) {
        setExamplesVisible(true);
      }
    }, 500);

    return () => clearTimeout(timeout);
  }, []);

  const scrollToElement = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
  };
  function isVisible(elm: HTMLElement | null) {
    return !!elm;
  }
  return (
    <Grid container spacing={2} mt={1}>
      {isMd && (
        <Grid item md={12} lg={6}>
          <StyledButton
            sx={{ backgroundColor: 'background.paper' }}
            fullWidth
            variant="outlined"
            onClick={() => scrollToElement('tool')}
          >
            {t('toolHeader.useTool')}
          </StyledButton>
        </Grid>
      )}
      {examplesVisible && (
        <Grid item md={12} lg={6}>
          <StyledButton
            fullWidth
            variant="outlined"
            sx={{ backgroundColor: 'background.paper' }}
            onClick={() => scrollToElement('examples')}
          >
            {t('toolHeader.seeExamples')}
          </StyledButton>
        </Grid>
      )}
      {/*<Grid item md={12} lg={4}>*/}
      {/*  <StyledButton fullWidth variant="outlined" href="#tour">*/}
      {/*    Learn How to Use*/}
      {/*  </StyledButton>*/}
      {/*</Grid>*/}
    </Grid>
  );
}

export default function ToolHeader({
  icon,
  title,
  description,
  type,
  path,
  pageActions
}: ToolHeaderProps) {
  const theme = useTheme();
  const { t } = useTranslation();
  const [bookmarked, setBookmarked] = useState<boolean>(isBookmarked(path));
  return (
    <Box my={4}>
      <ToolBreadcrumb
        items={[
          { title: t('toolHeader.allTools'), link: '/' },
          {
            title: getToolsByCategory([], t).find(
              (category) => category.type === type
            )!.rawTitle,
            link: '/categories/' + type
          },
          { title }
        ]}
      />
      <Grid mt={1} container spacing={2}>
        <Grid item xs={12} md={8}>
          <Stack direction={'row'} spacing={2} alignItems={'center'}>
            <Typography component="h1" mb={2} fontSize={30} color={'primary'}>
              {title}
            </Typography>
            <IconButton
              aria-label={t(
                bookmarked ? 'toolHeader.unbookmark' : 'toolHeader.bookmark'
              )}
              aria-pressed={bookmarked}
              onClick={() => {
                toggleBookmarked(path);
                setBookmarked(!bookmarked);
              }}
            >
              <Icon
                fontSize={30}
                color={
                  bookmarked
                    ? theme.palette.primary.main
                    : theme.palette.grey[500]
                }
                icon={bookmarked ? 'mdi:bookmark' : 'mdi:bookmark-plus-outline'}
              />
            </IconButton>
            {!pageActions && (
              <IconButton
                component="a"
                href={`https://pingxingxian.space/desk/?${new URLSearchParams({
                  pin_title: title.slice(0, 24),
                  pin_url: `${window.location.origin}${
                    path.startsWith('/') ? path : `/${path}`
                  }`,
                  pin_icon: title.slice(0, 1) || '工',
                  pin_color: '#d97706'
                }).toString()}`}
                target="_blank"
                rel="noopener noreferrer"
                title="固定到平行线工作台"
                aria-label="固定到平行线工作台"
              >
                <Icon
                  fontSize={26}
                  color={theme.palette.grey[600]}
                  icon="mdi:pin-outline"
                />
              </IconButton>
            )}
          </Stack>
          <Typography fontSize={20}>{description}</Typography>
          {pageActions ? (
            <>
              <Stack
                direction={{ xs: 'column', sm: 'row' }}
                spacing={1}
                sx={{ mt: 2 }}
              >
                <Button
                  variant="contained"
                  onClick={() => {
                    const target = document.getElementById(
                      pageActions.useTargetId
                    );
                    if (!target) return;
                    target.scrollIntoView({ block: 'start' });
                    target.focus({ preventScroll: true });
                  }}
                >
                  {t('toolHeader.useNow')}
                </Button>
                <Button
                  variant="outlined"
                  href={pageActions.pinHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-describedby="tool-pin-confirmation"
                >
                  {t('toolHeader.pinToDesk')}
                </Button>
              </Stack>
              <Typography
                id="tool-pin-confirmation"
                variant="body2"
                color="text.secondary"
                sx={{ mt: 1 }}
              >
                {t('toolHeader.pinConfirmation')}
              </Typography>
            </>
          ) : (
            <ToolLinks />
          )}
          {toolPilotGuide(path) && <ToolPilotShare key={path} path={path} />}
        </Grid>

        {/* 手机优先展示操作区，装饰图标不占据首屏；桌面保持原有标题布局。 */}
        {icon && (
          <Grid
            item
            xs={12}
            md={4}
            sx={{ display: { xs: 'none', md: 'block' } }}
          >
            <Box sx={{ display: 'flex', justifyContent: 'center' }}>
              <Icon
                icon={icon}
                fontSize={'140'}
                color={
                  categoriesColors[
                    Math.floor(Math.random() * categoriesColors.length)
                  ]
                }
              />
            </Box>
          </Grid>
        )}
      </Grid>
    </Box>
  );
}
