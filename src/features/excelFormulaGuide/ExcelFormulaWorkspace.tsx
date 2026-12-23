import {
  Alert,
  Box,
  Button,
  Chip,
  Divider,
  Paper,
  Stack,
  Tab,
  Tabs,
  TextField,
  Typography
} from '@mui/material';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import ListCompareOperator from '../listCompare/ListCompareOperator';
import { formulaLessons, formulaTaskGroups, practiceSheets } from './content';
import ExcelLocalProcessor from './ExcelLocalProcessor';
import type { OperationOptions } from './localProcessingModel';
import { PRACTICE_WORKBOOK_URL } from './model';
import type { OnlineOperationId } from './onlineOperations';
import { searchFormulaLessons, searchOnlineOperations } from './search';

const FormulaTrialPanel = lazy(() => import('./FormulaTrialPanel'));

const LESSON_OPERATIONS: Partial<Record<string, OperationOptions['kind']>> = {
  'trim-name': 'clean',
  'unique-employees': 'dedupe',
  'person-total': 'sum',
  'condition-count': 'count'
};

export default function ExcelFormulaWorkspace() {
  const { i18n } = useTranslation('translation');
  const zh = (i18n.resolvedLanguage ?? i18n.language ?? 'zh').startsWith('zh');
  const msg = (cn: string, en: string) => (zh ? cn : en);

  const [searchParams, setSearchParams] = useSearchParams();
  const [localOpen, setLocalOpen] = useState(false);
  const [activeOperationTab, setActiveOperationTab] = useState<'compare' | 'workbook'>('compare');
  const [localOperation, setLocalOperation] = useState<OperationOptions['kind']>('clean');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [taskId, setTaskId] = useState('');
  const [copyState, setCopyState] = useState<'idle' | 'copying' | 'copied' | 'failed'>('idle');

  const lessonHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const operationsPanelRef = useRef<HTMLDivElement | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const requestedLesson = searchParams.get('lesson') ?? '';
  const selectedLesson = useMemo(
    () =>
      formulaLessons.find((lesson) => lesson.id === requestedLesson) ??
      formulaLessons[0]!,
    [requestedLesson]
  );

  const relatedLocalOperation = LESSON_OPERATIONS[selectedLesson.id];
  const isCompareRelatedLesson = [
    'missing-submissions',
    'duplicate-id',
    'unique-employees'
  ].includes(selectedLesson.id);

  // Respect ?op=compare|clean|dedupe|sum|count deep links (including old main-site links).
  const opParam = searchParams.get('op');
  useEffect(() => {
    if (opParam === 'compare') {
      setLocalOpen(true);
      setActiveOperationTab('compare');
    } else if (
      opParam === 'clean' ||
      opParam === 'dedupe' ||
      opParam === 'sum' ||
      opParam === 'count'
    ) {
      setLocalOpen(true);
      setActiveOperationTab('workbook');
      setLocalOperation(opParam);
    }
  }, [opParam]);

  useEffect(() => {
    if (relatedLocalOperation) setLocalOperation(relatedLocalOperation);
  }, [relatedLocalOperation]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const hasSearch = search.trim() !== '';
  const matchedOperations = useMemo(() => searchOnlineOperations(search), [search]);
  const categories = useMemo(
    () => [...new Set(formulaLessons.map((lesson) => lesson.category))],
    []
  );
  const selectedTask = useMemo(
    () => formulaTaskGroups.find((task) => task.id === taskId),
    [taskId]
  );
  const filteredLessons = useMemo(
    () =>
      searchFormulaLessons(formulaLessons, search, {
        category,
        taskLessonIds: selectedTask?.lessonIds
      }),
    [category, search, selectedTask?.lessonIds]
  );

  const availablePracticeSheets = useMemo(
    () =>
      practiceSheets.filter((sheet) =>
        (selectedLesson.exampleSheets ?? ['数据', '名单', '练习']).includes(
          sheet.name
        )
      ),
    [selectedLesson]
  );

  function openCompareOperator() {
    setLocalOpen(true);
    setActiveOperationTab('compare');
    setTimeout(() => {
      operationsPanelRef.current?.scrollIntoView({ block: 'start', behavior: 'auto' });
    }, 0);
  }

  function openWorkbookProcessor(operation?: OperationOptions['kind']) {
    setLocalOpen(true);
    setActiveOperationTab('workbook');
    if (operation) setLocalOperation(operation);
    setTimeout(() => {
      operationsPanelRef.current?.scrollIntoView({ block: 'start', behavior: 'auto' });
    }, 0);
  }

  function openOnlineOperation(id: OnlineOperationId) {
    if (id === 'compare') openCompareOperator();
    else openWorkbookProcessor(id);
  }

  function selectLesson(lessonId: string) {
    setCopyState('idle');
    const next = new URLSearchParams(searchParams);
    next.set('lesson', lessonId);
    setSearchParams(next);
    setTimeout(() => {
      lessonHeadingRef.current?.focus({ preventScroll: true });
      lessonHeadingRef.current?.scrollIntoView({ block: 'start', behavior: 'auto' });
    }, 0);
  }

  function resetFilters() {
    setSearch('');
    setCategory('');
    setTaskId('');
  }

  async function copyFormula() {
    if (copyState === 'copying') return;
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    setCopyState('copying');
    try {
      if (!navigator.clipboard?.writeText) {
        setCopyState('failed');
        return;
      }
      await navigator.clipboard.writeText(selectedLesson.formula);
      setCopyState('copied');
      copyTimerRef.current = setTimeout(() => setCopyState('idle'), 2500);
    } catch {
      setCopyState('failed');
    }
  }

  return (
    <Stack spacing={3} sx={{ pb: 4 }}>
      {/* Intro & practice download */}
      <Paper variant="outlined" sx={{ p: 2.5, borderRadius: 2 }}>
        <Stack
          direction={{ xs: 'column', md: 'row' }}
          justifyContent="space-between"
          alignItems={{ xs: 'flex-start', md: 'center' }}
          spacing={2}
        >
          <Box>
            <Typography variant="body1">
              {msg(
                '搜索你要解决的问题或公式名，直接在线处理两列比对或 .xlsx 表格，或在网页中试算可复制的 Excel 公式。',
                'Search Excel tasks or functions, run local list comparisons or .xlsx processing, or test formulas directly in your browser.'
              )}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {msg(
                `${formulaLessons.length} 篇教程共用一份练习表，示例数据已填好，公式留给你练习。`,
                `${formulaLessons.length} lessons share one practice workbook with sample data ready.`
              )}
            </Typography>
          </Box>
          <Button
            variant="outlined"
            component="a"
            href={PRACTICE_WORKBOOK_URL}
            download="excel-formula-practice.xlsx"
            sx={{ flexShrink: 0 }}
          >
            {msg('下载练习表 (.xlsx)', 'Download practice workbook')}
          </Button>
        </Stack>
      </Paper>

      {/* Search & online operations hub */}
      <Paper id="formula-discovery" variant="outlined" sx={{ p: 2.5, borderRadius: 2 }}>
        <Stack spacing={2}>
          <Typography component="h2" variant="h6">
            {msg('查功能、找公式', 'Search tools & formulas')}
          </Typography>
          <TextField
            id="formula-search"
            fullWidth
            size="small"
            type="search"
            value={search}
            label={msg('输入工作需求或公式名', 'Search task or function')}
            placeholder={msg('按人员汇总、查找重复项、核对提交名单', 'SUMIF, duplicate check, compare two lists')}
            onChange={(event) => {
              const value = event.target.value;
              setSearch(value);
              if (value.trim()) {
                setCategory('');
                setTaskId('');
              }
            }}
          />
          <Stack direction="row" justifyContent="space-between" alignItems="center">
            <Typography variant="caption" color="text.secondary" aria-live="polite">
              {matchedOperations.length} {msg('个在线功能', 'online operations')} ·{' '}
              {hasSearch ? filteredLessons.length : formulaLessons.length}{' '}
              {msg('篇公式教程', 'formula lessons')}
            </Typography>
            {hasSearch && (
              <Button size="small" onClick={resetFilters}>
                {msg('清空搜索', 'Clear search')}
              </Button>
            )}
          </Stack>

          {matchedOperations.length > 0 && (
            <Box>
              <Typography variant="subtitle2" gutterBottom>
                {msg('直接在线处理', 'Run directly in browser')}
              </Typography>
              <Box
                sx={{
                  display: 'grid',
                  gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)', lg: 'repeat(3, 1fr)' },
                  gap: 1.5
                }}
              >
                {matchedOperations.map((operation) => (
                  <Button
                    key={operation.id}
                    variant="outlined"
                    onClick={() => openOnlineOperation(operation.id)}
                    sx={{
                      justifyContent: 'flex-start',
                      textAlign: 'left',
                      flexDirection: 'column',
                      alignItems: 'flex-start',
                      p: 1.5,
                      textTransform: 'none'
                    }}
                  >
                    <Typography variant="subtitle2" fontWeight={700}>
                      {operation.title} →
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      {operation.description}
                    </Typography>
                  </Button>
                ))}
              </Box>
            </Box>
          )}
        </Stack>
      </Paper>

      {/* Online operations panel (List Compare + Workbook Processor) */}
      {localOpen && (
        <Paper
          ref={operationsPanelRef}
          id="excel-local-processor"
          tabIndex={-1}
          variant="outlined"
          sx={{ p: 2.5, borderRadius: 2, borderColor: 'primary.main' }}
        >
          <Stack spacing={2}>
            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              justifyContent="space-between"
              alignItems={{ xs: 'flex-start', sm: 'center' }}
              spacing={1}
            >
              <Tabs
                value={activeOperationTab}
                onChange={(_, value) => setActiveOperationTab(value)}
                aria-label={msg('操作工具类型', 'Operation mode')}
              >
                <Tab value="compare" label={msg('两列名单查重比对', 'Compare two lists')} />
                <Tab value="workbook" label={msg('表格文件处理 (.xlsx)', 'Workbook processor (.xlsx)')} />
              </Tabs>
              <Button size="small" variant="outlined" onClick={() => setLocalOpen(false)}>
                {msg('收起操作', 'Collapse panel')}
              </Button>
            </Stack>
            <Divider />
            {activeOperationTab === 'compare' ? (
              <ListCompareOperator />
            ) : (
              <ExcelLocalProcessor suggestedOperation={localOperation} />
            )}
          </Stack>
        </Paper>
      )}

      {/* Main lesson directory + article */}
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: { xs: '1fr', lg: '320px minmax(0, 1fr)' },
          gap: 3,
          alignItems: 'start'
        }}
      >
        {/* Directory sidebar */}
        <Paper variant="outlined" sx={{ p: 2, borderRadius: 2 }}>
          <Stack spacing={1.5}>
            <Typography component="h2" variant="subtitle1" fontWeight={700}>
              {msg('你想完成什么？', 'Formula lessons')}
            </Typography>
            <Stack direction="row" flexWrap="wrap" gap={0.75} role="group" aria-label={msg('教程分类', 'Categories')}>
              <Chip
                size="small"
                label={msg('全部', 'All')}
                color={category === '' && taskId === '' ? 'primary' : 'default'}
                onClick={() => {
                  setSearch('');
                  setCategory('');
                  setTaskId('');
                }}
              />
              {categories.map((item) => (
                <Chip
                  key={item}
                  size="small"
                  label={item}
                  color={category === item ? 'primary' : 'default'}
                  onClick={() => {
                    setSearch('');
                    setCategory(item);
                    setTaskId('');
                  }}
                />
              ))}
            </Stack>
            <Typography variant="caption" color="text.secondary">
              {filteredLessons.length} {msg('篇教程', 'lessons')}
            </Typography>
            <Stack spacing={0.75} sx={{ maxHeight: 620, overflow: 'auto', pr: 0.5 }}>
              {filteredLessons.map((lesson) => {
                const selected = lesson.id === selectedLesson.id;
                return (
                  <Button
                    key={lesson.id}
                    variant={selected ? 'contained' : 'outlined'}
                    onClick={() => selectLesson(lesson.id)}
                    sx={{
                      justifyContent: 'flex-start',
                      textAlign: 'left',
                      flexDirection: 'column',
                      alignItems: 'flex-start',
                      p: 1.25,
                      textTransform: 'none'
                    }}
                  >
                    <Typography variant="body2" fontWeight={700}>
                      {lesson.title}
                    </Typography>
                    <Typography
                      variant="caption"
                      sx={{ opacity: selected ? 0.9 : 0.75 }}
                    >
                      {lesson.functions.join(' + ')} · {lesson.version}
                    </Typography>
                  </Button>
                );
              })}
              {filteredLessons.length === 0 && (
                <Stack spacing={1}>
                  <Typography variant="body2" color="text.secondary">
                    {msg('没有找到相关教程，换个说法试试。', 'No matching lessons.')}
                  </Typography>
                  <Button size="small" onClick={resetFilters}>
                    {msg('清空搜索和分类', 'Reset filters')}
                  </Button>
                </Stack>
              )}
            </Stack>
          </Stack>
        </Paper>

        {/* Lesson article */}
        <Paper
          component="article"
          data-testid="lesson-content"
          variant="outlined"
          sx={{ p: 3, borderRadius: 2, minWidth: 0 }}
        >
          <Stack spacing={3}>
            <Box>
              <Chip size="small" label={selectedLesson.category} sx={{ mb: 1 }} />
              <Typography
                id="lesson-title"
                ref={lessonHeadingRef}
                tabIndex={-1}
                component="h2"
                variant="h5"
                fontWeight={700}
              >
                {selectedLesson.title}
              </Typography>
              <Typography color="text.secondary" sx={{ mt: 0.5 }}>
                {selectedLesson.summary}
              </Typography>
              <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 0.75 }}>
                {msg('适用范围：', 'Applies to: ')}
                {selectedLesson.version}
              </Typography>
              {selectedLesson.selectionTip && (
                <Alert severity="info" sx={{ mt: 1.5 }}>
                  {selectedLesson.selectionTip}
                  {selectedLesson.relatedLesson && (
                    <Button
                      size="small"
                      sx={{ ml: 1 }}
                      onClick={() => {
                        resetFilters();
                        selectLesson(selectedLesson.relatedLesson!.id);
                      }}
                    >
                      {selectedLesson.relatedLesson.label} →
                    </Button>
                  )}
                </Alert>
              )}
            </Box>

            <Box>
              <Typography component="h3" variant="subtitle1" fontWeight={700} gutterBottom>
                {msg('什么时候用', 'When to use')}
              </Typography>
              <Typography variant="body2">{selectedLesson.scenario}</Typography>
              {!localOpen && (isCompareRelatedLesson || relatedLocalOperation) && (
                <Stack direction="row" spacing={1} sx={{ mt: 1.5 }} flexWrap="wrap">
                  {isCompareRelatedLesson && (
                    <Button size="small" variant="outlined" onClick={openCompareOperator}>
                      {msg('直接在线查重比对两列', 'Open list compare')}
                    </Button>
                  )}
                  {relatedLocalOperation && (
                    <Button
                      size="small"
                      variant="outlined"
                      onClick={() => openWorkbookProcessor(relatedLocalOperation)}
                    >
                      {msg('跟着教程处理自己的表格文件', 'Process your own .xlsx')}
                    </Button>
                  )}
                </Stack>
              )}
            </Box>

            {/* Formula recipe */}
            <Paper variant="outlined" sx={{ p: 2, borderRadius: 2, bgcolor: 'action.hover' }}>
              <Stack spacing={1.25}>
                <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={1}>
                  <Typography component="h3" variant="subtitle1" fontWeight={700}>
                    {msg('复制这条公式', 'Copy this formula')}
                  </Typography>
                  <Typography variant="caption" color="text.secondary" data-testid="paste-target">
                    {msg(
                      `粘贴位置：${selectedLesson.sheetName}表 ${selectedLesson.targetCell}`,
                      `Paste into: ${selectedLesson.sheetName}!${selectedLesson.targetCell}`
                    )}
                  </Typography>
                </Stack>
                <Box
                  component="pre"
                  tabIndex={0}
                  sx={{
                    m: 0,
                    p: 1.5,
                    borderRadius: 1,
                    bgcolor: 'background.paper',
                    border: 1,
                    borderColor: 'divider',
                    overflowX: 'auto',
                    fontFamily: 'monospace'
                  }}
                >
                  <code data-testid="lesson-formula">{selectedLesson.formula}</code>
                </Box>
                <Stack direction="row" spacing={1.5} alignItems="center">
                  <Button
                    size="small"
                    variant="contained"
                    disabled={copyState === 'copying'}
                    onClick={() => void copyFormula()}
                  >
                    {copyState === 'copied'
                      ? msg('已复制', 'Copied')
                      : copyState === 'failed'
                        ? msg('复制失败', 'Copy failed')
                        : msg('复制公式', 'Copy formula')}
                  </Button>
                  <Typography variant="body2">
                    {msg('原始示例参考答案：', 'Reference answer: ')}
                    <strong data-testid="expected-result">{selectedLesson.expected}</strong>
                  </Typography>
                </Stack>
              </Stack>
            </Paper>

            {/* Interactive formula trial panel */}
            <Suspense
              fallback={
                <Typography variant="body2" color="text.secondary">
                  {msg('正在加载本地试算面板…', 'Loading formula trial panel…')}
                </Typography>
              }
            >
              <FormulaTrialPanel
                key={selectedLesson.id}
                lesson={selectedLesson}
                sourceSheets={availablePracticeSheets}
              />
            </Suspense>

            {/* Steps */}
            <Box>
              <Typography component="h3" variant="subtitle1" fontWeight={700} gutterBottom>
                {msg('跟着做', 'Step by step')}
              </Typography>
              <Box component="ol" sx={{ pl: 2.5, m: 0 }}>
                {selectedLesson.steps.map((step, index) => (
                  <Box component="li" key={index} sx={{ mb: 1 }}>
                    <Typography variant="body2" fontWeight={700}>
                      {step.title}
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                      {step.detail}
                    </Typography>
                  </Box>
                ))}
              </Box>
            </Box>

            {/* Formula parts */}
            <Box>
              <Typography component="h3" variant="subtitle1" fontWeight={700} gutterBottom>
                {msg('公式里每一部分是什么意思', 'Formula breakdown')}
              </Typography>
              <Stack spacing={1}>
                {selectedLesson.parts.map((part, index) => (
                  <Box key={index}>
                    <Box component="code" sx={{ fontWeight: 700, mr: 1 }}>
                      {part.fragment}
                    </Box>
                    <Typography component="span" variant="body2" color="text.secondary">
                      {part.meaning}
                    </Typography>
                  </Box>
                ))}
              </Stack>
            </Box>

            {/* Checks & extension & pitfalls */}
            <Box>
              <Typography component="h3" variant="subtitle1" fontWeight={700} gutterBottom>
                {msg('算完再核对一下', 'Verification checks')}
              </Typography>
              <Box component="ul" sx={{ pl: 2.5, m: 0 }}>
                {selectedLesson.checks.map((check, index) => (
                  <li key={index}>
                    <Typography variant="body2">{check}</Typography>
                  </li>
                ))}
              </Box>
            </Box>

            <Box id="lesson-own-data-title">
              <Typography component="h3" variant="subtitle1" fontWeight={700} gutterBottom>
                {msg('换成你自己的表格', 'Adapt to your own sheet')}
              </Typography>
              <Typography variant="body2">{selectedLesson.extension}</Typography>
            </Box>

            <Box>
              <Typography component="h3" variant="subtitle1" fontWeight={700} gutterBottom>
                {msg('结果不对，先查这里', 'Common pitfalls')}
              </Typography>
              <Stack spacing={1}>
                {selectedLesson.pitfalls.map((pitfall, index) => (
                  <Box key={index}>
                    <Typography variant="body2" fontWeight={700}>
                      {pitfall.problem}
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                      {pitfall.solution}
                    </Typography>
                  </Box>
                ))}
              </Stack>
            </Box>

            <Divider />
            <Box>
              <Typography variant="caption" color="text.secondary" display="block" gutterBottom>
                {msg('继续了解函数用法', 'Further reading')}
              </Typography>
              <Stack direction="row" spacing={2} flexWrap="wrap">
                {selectedLesson.sources.map((source) => (
                  <a
                    key={source.url}
                    href={source.url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {source.title} ↗
                  </a>
                ))}
              </Stack>
            </Box>
          </Stack>
        </Paper>
      </Box>
    </Stack>
  );
}
