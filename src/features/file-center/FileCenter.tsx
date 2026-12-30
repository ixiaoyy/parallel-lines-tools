import { documentRequest, needDocuments, readable, wholeBody } from './documentIntent';
import { translationRequest, type TranslationIntent } from './translationIntent';
import { limits as documentLimits } from '../documents/source';
import { nextListTask, newSession, receiveList, type FollowUp } from './fileSession';
import { repeatContext } from './workspaceRepeat';
import { feedback } from './feedback';
import type { Delivery } from './workspaceReview';
import ReviewList from './ReviewList';
import { importDeskTask, useDeskTask } from './deskTask';
import { useFileDraft } from './useFileDraft';
import FileCenterShare from './FileCenterShare';
import FileName from './FileName';
import FolderButton from './FolderButton';
import {WebClip,WebReceiver} from './WebReceiver'
import {webLabel} from './webCapture'
import {webInput,blankInput,attachments,type MaterialInput,excerptInput,linksIn,refreshInput,lastWebBatch} from './webInput'
import {useHomeView} from '../../pages/home/views'
import {sourceName, verifySources,batchLimit,folderText} from './folderSource';
import { imageRepair } from './imageRepair';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { fileVersions, type VersionLink } from './fileVersions';
import { useRecipeReplay } from './useRecipeReplay';
import { confirmsExport, decisionFor } from './mergeDecision';
import RuleNotice from './RuleNotice';
import { usePdfTask } from '../../pages/tools/pdf/usePdfTask';
import { PdfAttachments, draftSelection, pageGoal, saveDraft } from './PdfAttachments';
import { useTranslation } from 'react-i18next';
import { executeTask, type FileTask, type Result } from './execute';
import { continuesPdf, repeatRequest, type Plan } from './intent';
import PlayCircleOutline from '@mui/icons-material/PlayCircleOutline';
import questionMark from '../../assets/workbench/question.svg';
import { PaperStack } from './PaperStack';
import './file-center.css';

import type { SheetCheckError, SheetInspection } from './checkSheets';
import { issueLabel } from '../../pages/tools/office/sheet-reconcile/wording';

import RecipeSave, {type RecipeAction} from '../../pages/tools/office/excel-merge/RecipeSave';
import { MergeError } from '../../pages/tools/office/excel-merge/table';
import PhotoProof from './PhotoProof';
import MonthlyDetails from './MonthlyDetails';
const WebMaterialDialog=lazy(()=>import('./web-input/WebMaterialDialog'))
const WorkbookDetails = lazy(() => import('./WorkbookDetails'));
const DocumentDetails = lazy(() => import('../../pages/tools/office/document-compare'));
const TranslationWorkspace = lazy(() => import('./TranslationWorkspace'));
const SheetDetails = lazy(() => import('./SheetDetails'));

type Turn = {
  delivery?: Delivery;
  monthly?: Parameters<NonNullable<FileTask['monthly']>>[0];
  workbook?: File;
  recipe?: Result['recipe'];
  alert?: boolean;
  inspection?: SheetInspection;
  comparison?: Parameters<NonNullable<FileTask['comparison']>>[0];
  translation?: { file: File; request: TranslationIntent };
  text: string;
  mine?: boolean;
  files?: File[];
  details?: string[];
  attachment?: VersionLink;
};
/** 一次任务里的原件、上一份成品和下载地址都只保留在本页；切换导航不重建任务。 */
export default function FileCenter({ onActivity }: { onActivity: (active: boolean) => void }) {
  const { i18n, t } = useTranslation(['translation', 'pdf']);
  const english = i18n.resolvedLanguage !== 'zh';
  const say = (zh: string, en: string) => english ? en : zh;
  const [comparison, showComparison] = useState<Turn['comparison']>();
  const [inspection, inspect] = useState<SheetInspection>();
  const [workbook, showWorkbook] = useState<File>();
  const [turns, setTurns] = useState<Turn[]>([]);
  const pdf = usePdfTask();
  const replay = useRecipeReplay();
  const saveAction=useRef<RecipeAction>(null);
  const [others, setOthers] = useState<File[]>([]);
  const [rule,setRule]=useState('')
  const [folderNotice,setFolderNotice]=useState('')
  const [checking,setChecking]=useState(false)
  const generation=useRef(0)
  const {view}=useHomeView()
  const [webEpoch,setWebEpoch]=useState(0)
  const [material,inspectWeb]=useState<MaterialInput>()
  const sortable = replay.active || others.some(file=>sourceName(file)!==file.name) || others.every(file => /\.(?:xlsx|csv)$/i.test(file.name));
  const uploads = pdf.sources.length ? pdf.sources.map(source => source.file) : others;
  const {draft,setDraft,checkType,inCenter,badPreset,setBadPreset,invalidImage,suggested,focus} =
    useFileDraft(uploads,replay.active,english);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [review, setReview] = useState<{ task: FileTask; context: NonNullable<Result['review']>; action?:FollowUp }>();
  const session = useRef(newSession());
  const controller = useRef<AbortController | undefined>(undefined);
  const [versions] = useState(() => fileVersions<Plan, NonNullable<Result['recipe']>>());
  const input = useRef<HTMLInputElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const append = (turn: Turn) => setTurns(items => [...items, turn]);
  const handoff=useDeskTask(task=>{
    if ('translation' in task) {
      // 交接只装入草稿，文件读取等发送，发送模型仍要从译文卡单独确认。
      setDraft(task.translation);
      setOthers(task.files);
      onActivity(true);
      return;
    }
    const history=importDeskTask(task,item=>versions.record({
      files:task.files,last:item.last,plan:item.plan,recipe:item.recipe,messages:item.messages
    },item.pages,false,item.photos,item.version));
    const {last,plan,recipe,messages}=task.chain.at(-1)!;
    session.current={...newSession(),files:task.files,last,previous:plan,recipe,messages:messages.slice()};
    setTurns(history);
    onActivity(true);
  },()=>{
    versions.clear();
    append({alert:true,text:feedback(new Error('file_review_unavailable'),english)});
    onActivity(true);
  },clear);
  const active = replay.active || turns.length > 0;
  const canRepeat = uploads.length > 0 && !draft.trim() && (session.current.joint
    ? !!session.current.joint.upcoming || !!repeatContext(session.current.joint.repeat,uploads,'')
    : !!session.current.upcoming || !!session.current.previous && !session.current.previous.steps.some(step => step.op === 'unique' || (step.op === 'tidy' && step.key)));
  const translating=translationRequest(draft || session.current.pendingGoal,uploads);
  const invalidRange = !translating && pdf.ready && pdf.sources.length === 1 && !session.current.pendingGoal &&
    typeof draftSelection(draft, pdf.total) === 'string';
  const canSend = !busy && (!replay.active || !!replay.incoming) && !invalidRange && (!pdf.sources.length || pdf.ready || !!translating) &&
    (!!draft.trim() || canRepeat || (replay.active && uploads.length > 0) || (uploads.length > 0 && (!!session.current.pendingGoal || session.current.pending?.imageFailure?.action==='wait')));

  function cleanup() {
    generation.current++;
    controller.current?.abort();
    controller.current = undefined;
    versions.clear();
  }
  function clear() {
    handoff.detach();inspectWeb(undefined);
    setRule('');setFolderNotice('');setChecking(false);
    cleanup();
    replay.abandon();
    session.current = newSession();
    onActivity(false);
    showWorkbook(undefined); inspect(undefined); showComparison(undefined); pdf.change([]); setBadPreset(false);
    setTurns([]); setOthers([]); setDraft(''); setReview(undefined); setBusy(false);
    field.current?.focus();
  }
  useEffect(() => cleanup, []);
  useEffect(() => {
    const area = log.current;
    if (area) area.scrollTop = area.scrollHeight;
  }, [turns, busy, review]);

  function addFiles(list: FileList | File[] | null) {
    if (controller.current || !list?.length) return;
    const additions = Array.from(list);
    setFolderNotice('');
    checkType(additions);
    if (replay.active) {
      replay.reset();
      session.current.extraGoal = undefined;
      setOthers(prior => [...prior, ...additions]);
      field.current?.focus();
      return;
    }
    // 只在整批均为 PDF 时逐份读取页数。混合材料按实际顺序交回通用对话。
    if (!others.length && !translationRequest(draft || session.current.pendingGoal,additions) &&
        additions.every(file => /\.pdf$/i.test(file.name))) {
      pdf.select(additions, true);
    } else {
      setOthers([...uploads, ...additions]);
      pdf.change([]);
    }
    setReview(undefined);
    field.current?.focus();
  }

  /** 本次本机导出的 Word 保留为独立下载版本，不改原件或覆盖此前的文件。 */
  function deliverTranslation(original:File, result:File) {
    const attachment=versions.record({files:[original],last:result,messages:[]});
    append({text:say('译文核对稿','Reviewed translation draft'),attachment});
  }

  function startTranslation(text:string) {
    const previous=session.current;
    const files=uploads.length ? uploads : previous.files;
    const pending=previous.pendingGoal;
    const request=translationRequest(text,files) ??
      (uploads.length && pending ? translationRequest([pending,text].filter(Boolean).join('，'),files) : undefined);
    if (!request || replay.active) return false;
    if (typeof request==='string' || files.length>1 ||
        files.some(file=>!readable(file) || !file.size || file.size>documentLimits.bytes)) {
      append({text:feedback(new Error(request==='syntax'?'syntax':''),english)});
      onActivity(true);
      return true;
    }
    const goal=text || pending;
    const state=newSession();
    session.current=state;
    append({mine:true,text,files:uploads}); setDraft(''); setOthers([]); pdf.change([]);
    setReview(undefined); setBadPreset(false); onActivity(true);
    if (!files.length) {
      state.pendingGoal=goal;
      append({text:say('把要处理的文件发来吧。','Please attach the files.')});
      return true;
    }
    state.files=files;
    append({text:say('文档翻译','Document translation'),translation:{file:files[0],request}});
    return true;
  }

  /** 丢弃不适用的旧映射和决定，原件仍可在同一对话里按新要求处理。 */
  function leaveRecipe() {
    if ((replay.phase !== 'idle' || session.current.extraGoal) && !uploads.length) setOthers(session.current.files);
    replay.abandon();
    setDraft(session.current.extraGoal ?? draft);
    session.current.extraGoal = undefined;
    field.current?.focus();
  }
  /** 调整顺序只更改草稿中的本批文件，不修改已保存槽位。 */
  function moveFile(index: number, delta: number) {
    setOthers(prior => {
      const next = prior.slice();
      next.splice(index+delta, 0, ...next.splice(index,1));
      return next;
    });
  }

  /** 新规划先核对费用；换批另行确认本次读取，另存当前清单只使用已交付的内容。 */
  async function execute(task: FileTask, context?: NonNullable<Result['review']>, replayFiles?: File[],
    joint?: FollowUp) {
    if (controller.current) return;
    const operation = new AbortController();
    controller.current = operation;
    const { signal } = operation;
    setBusy(true); setReview(undefined);
    let timer: number | undefined;
    let compared: Turn['comparison'];
    let snapshot: SheetInspection | undefined;
    let monthly: Turn['monthly'];
    try {
      const response = context || joint ? await receiveList(session.current,task,signal,context,joint) : undefined;
      const decision = response?.decision;
      if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
      timer = window.setTimeout(() => operation.abort(), 120000);
      // 联合规划已经在本机完整执行过，不再用原件做第二遍或把私有结果写进模型历史。
      if (response?.delivery) {
        const {file,text}=response.delivery;
        pdf.change([]);
        session.current=response.session;
        const attachment=file && versions.record({files:[file],last:file,messages:[]});
        append({text,delivery:joint && 'source' in joint ? undefined : response.delivery,attachment});
        return;
      }
      const result = replayFiles ? await replay.run(replayFiles, task.text, signal, data => { monthly = data; })
        : await saveDraft(pdf, { ...task, decision }, signal)
        ?? await executeTask({ ...task, decision, approvedLayout:context?.layout, comparison: data => { compared = data; }, inspect: value => { snapshot = value; }, monthly: data => { monthly = data; } }, signal);
      if (controller.current !== operation) return;
      if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
      // 正常返回的成品、追问或授权均由会话接管原件。导出失败或取消时保留附件供修正。
      pdf.change([]);
      session.current.pending = result.pending;
      if (result.review) {
        // 保留直接补充字段的路径；未同意前只在本页展示实际名称。
        if (result.pending && result.text) append({text:result.text,details:result.details});
        setReview({task, context: result.review});
        return;
      }
      if (result.file) {
        const file = result.file;
        session.current.last = file;
        session.current.previous = result.plan;
        if (!result.reissued) session.current.recipe = result.recipe;
        const attachment = versions.record({
          files:result.plan ? task.files : [file], last:file, plan:result.plan,
          recipe:session.current.recipe, messages:session.current.messages
        }, result.pages, result.reissued, result.photos);
        // 只预览本地生成的普通表格；月报与核对结果沿用各自的原行查看方式。
        const workbook = /\.xlsx$/i.test(file.name) && !monthly && !snapshot ? file : undefined;
        append({ text:result.text, details:result.details, monthly, workbook, inspection:snapshot, comparison:compared, recipe:session.current.recipe, attachment });
      } else {
        if (context && !result.pending) session.current.messages.push('助手：' + result.text);
        append({ text:result.text, details:result.details, monthly });
      }
    } catch (err) {
      if (controller.current === operation) {
        if (context?.layout && (signal.aborted || err instanceof Error && err.message === 'file_review_cancelled')) {
          session.current.pending = undefined;
        }
        if (!signal.aborted && err instanceof MergeError)
          return append({ text:t(`excelMerge.errors.${err.issue}`, err.detail), alert:true });
        // 沿用旧页的原件错误位置和容量提示，不让用户对着笼统错误重试。
        if (!signal.aborted && err instanceof Error && 'code' in err && 'invalidFile' in err) {
          const { invalidFile, code } = err as SheetCheckError;
          const side = english ? 1 : 0;
          const text = invalidFile ? invalidFile.side + ' · ' + t(`excelMerge.errors.${invalidFile.issue}`, invalidFile.detail)
            : code === 'empty' ? issueLabel.empty[side] : code === 'file_size' || code === 'too_large' ? issueLabel.size[side] : '';
          if (text) return append({ text, alert:true });
        }
        // 导出超过完整工作簿上限不冒充已交付；旧版可用的逐页复核继续保留。
        if (!signal.aborted && snapshot && err instanceof Error && err.message === 'report_size') {
          append({ text:issueLabel.reportSize[english ? 1 : 0], inspection:snapshot });
          return;
        }
        const unknown = err instanceof Error && ['file_review_unknown','file_review_save_unknown'].includes(err.message);
        append({ text:signal.aborted && !unknown ? say('已停止', 'Stopped') : feedback(err, english) });
      }
    } finally {
      window.clearTimeout(timer);
      if (controller.current === operation) {
        controller.current = undefined;
        setBusy(false);
        field.current?.focus();
      }
    }
  }

  /** 只有明确追加才保留上一版 PDF，换批重跑也不能带上旧成品。 */
  const selection=useRef({uploads,draft})
  selection.current={uploads,draft}
  async function submit() {
    if (!canSend || controller.current || checking || material) return;
    // 一次接收只属于当前草稿，发送后不能继续接收旧页面的迟到材料。
    setWebEpoch(n=>n+1)
    // 目录附件从预览到提交期间可能变化；普通附件不增加异步等待。
    const verification=verifySources(uploads)
    if (verification) {
      const limit=batchLimit(uploads,draft)
      if (limit) return setFolderNotice(say('单批上限：','Batch limit: ')+limit+say(' · 请缩小范围或分批选择',' · Narrow the selection or choose separate batches'))
      const key=generation.current
      setChecking(true)
      const issue=await verification
      if (key!==generation.current) return
      setChecking(false)
      const current=selection.current
      if (current.draft!==draft||current.uploads.length!==uploads.length||uploads.some((file,i)=>file!==current.uploads[i])) return
      if (issue) {
        setFolderNotice((issue.reason==='denied'?say('无法继续访问这个文件夹，请重新选择。','Choose the folder again to restore access.'):
          say('部分文件已发生变化，请重新核对本次处理的文件。','Some files changed. Review the selection again.'))+' '+issue.path)
        return
      }
    }
    setFolderNotice('')
    const instruction=folderText(draft.trim(),uploads.length?uploads:session.current.files)
    if (startTranslation(instruction)) return;
    let text = pdf.sources.length === 1 ? pageGoal(instruction, english) : instruction;
    // 仅在没有新附件时切换。丢弃旧追问及费用确认，不重新执行历史指令。
    const restored = !uploads.length && versions.restore(text, english);
    if (restored) {
      append({mine:true,text});
      setDraft(''); setReview(undefined);
      if (!restored.item) return append({text:restored.text});
      const {files,last,plan,recipe,messages,attachment} = restored.item;
      if (replay.active) replay.abandon();
      session.current = {...newSession(),files,last,previous:plan,recipe,messages};
      append({text:restored.text,attachment,workbook:/\.xlsx$/i.test(last.name) ? last : undefined,recipe});
      if (!restored.tail) return;
      text = restored.tail;
      const photo=versions.takePhoto(text,last,english);
      if (photo) return append(photo);
      session.current.messages.push('用户：' + text);
      void execute({text,files,last,previous:plan,messages:session.current.messages.slice(-6),english});
      return;
    }
    const state = session.current;
    // 保存只指向最近一次真实成品；无法完整表达的任务不能悄悄只保存其中几步。
    if (!uploads.length && state.last && state.files.some(file=>/\.json$/i.test(file.name))) {
      const save=/^(?:请)?(?:保存(?:本次|这次|这套)?规则(?:为)?|保存为我的工具)[:：]?\s*(.*?)\s*$/.exec(text);
      if (save) {
        append({mine:true,text}); setDraft(''); setReview(undefined);
        if (state.recipe?.type==='pingx-json-export-v1' && saveAction.current)
          return saveAction.current.open(save[1]);
        return append({text:say('这次处理不能完整保存为规则，已保留成品。','This operation cannot be saved in full. Your result remains available.')});
      }
    }
    // 只替换出错原件的槽位，其余文件与原计划一起保留。不继承上次对外请求的决定。
    const repair=imageRepair(state.pending,state.files,uploads,text,english);
    if (repair) {
      append({mine:true,text,files:uploads}); setDraft(''); setReview(undefined); setOthers([]); pdf.change([]);
      state.pending=repair.pending;
      if (repair.prompt) return append({text:repair.prompt});
      state.files=repair.files;
      state.last=state.previous=state.recipe=undefined;
      void execute({files:state.files,text,messages:state.messages.slice(-6),pending:state.pending,english});
      return;
    }
    const photo = !uploads.length && versions.takePhoto(text,state.last,english);
    if (photo) {
      setDraft(''); setReview(undefined); state.pending = undefined;
      append({mine:true,text}); append(photo);
      return;
    }
    // 只有本人发送才读取本批材料。规则预览和取舍不拼进下一次模型上下文。
    const month = replay.active && !uploads.length && !!replay.monthRequest(text);
    if (replay.active && (uploads.length || (replay.phase !== 'idle' && replay.phase !== 'done') || month || !state.last)) {
      if (uploads.length) {
        session.current = { ...newSession(), files:uploads };
        setOthers([]);
      }
      onActivity(true);
      append({ mine:true, text, files:uploads });
      setDraft(''); setReview(undefined);
      const current = session.current;
      // 已明确要改条件时，只用这次选的材料开启新要求，不修改已存规则。
      if (!uploads.length && replay.incoming?.recipe.type==='pingx-json-export-v1' && replay.phase==='changed' &&
          current.files.length && text && decisionFor(text)!=='cancel' && !confirmsExport(text)) {
        replay.abandon();
        current.messages=['用户：'+text];
        return void execute({files:current.files,text,messages:current.messages,english});
      }
      const original = /^(?:按原规则|重跑|预览|run|preview)$/i.test(text);
      if (current.extraGoal && /^(?:按新要求|改按新要求|use new request)$/i.test(text)) {
        const goal = current.extraGoal;
        replay.abandon();
        current.extraGoal = undefined;
        current.messages = ['用户：' + goal];
        void execute({files:current.files, text:goal, messages:current.messages, english});
        return;
      }
      // 新材料与新条件同时到达，或预览后改变要求时，不擅自丢掉条件或套用旧策略。
      const cancel = decisionFor(text) === 'cancel';
      const previewReply = month || replay.phase === 'preview' && (decisionFor(text) || confirmsExport(text));
      if (current.files.length && text && !cancel && !original && (current.extraGoal || (!previewReply && replay.phase !== 'changed'))) {
        current.extraGoal ??= text;
        append({text:say('要按原规则预览，还是只按这次的新要求处理？请回复「按原规则」或「按新要求」。',
          'Reply preview for the saved rule, or use new request to run only your new instructions.')});
        return;
      }
      current.extraGoal = undefined;
      void execute({ files:current.files, text, messages:[], english }, undefined, original ? current.files : uploads);
      return;
    }
    // 离开已导出的合并快照时不再让后续问题误用旧批次。
    if (replay.phase === 'done') replay.reset();
    // 有新材料即隔离会话；只有本人要沿用的指令会出现在下一次核对中。
    // 只有明确等待第二份材料时才接上首份；已经交付的上一批始终独立。
    const waiting=state.pendingGoal && documentRequest(state.pendingGoal,state.files);
    const goal = [uploads.length || waiting ? state.pendingGoal : '', text].filter(Boolean).join('，');
    const requested=documentRequest(goal,uploads.length?uploads:state.files);
    const next=requested ? undefined : nextListTask(state,uploads,text,english);
    if (next) {
      if (uploads.length) {
        session.current={...newSession(),files:uploads,messages:typeof next==='string'||next.task.workspace?[]:next.task.messages.slice()};
        setOthers([]); pdf.change([]);
      }
      append({mine:true,text,files:uploads}); setDraft(''); setReview(undefined);
      if (typeof next==='string') return append({text:next});
      if (next.review && next.context) return setReview({task:next.task,context:next.context,action:next.action});
      return void execute(next.task,next.context,undefined,next.action);
    }
    state.joint=state.revision=undefined;
    // 先说追加、下一条再发附件时，不能把已处理过的原件重复拼入上一版。
    const waitingForAddition = !uploads.length && state.last?.type === 'application/pdf' &&
      !!state.previous && continuesPdf(text);
    if (waitingForAddition) state.messages = [];
    if (uploads.length) {
      // 文件变更即撤销原冲突问题，不能把上批的取舍自动应用到新批。
      state.pending = undefined;
      state.recipe = undefined;
      state.files = waiting && state.files.length===1 && uploads.length===1 ? [...state.files,...uploads] : uploads;
      if (state.last?.type !== 'application/pdf' || !continuesPdf(goal)) state.last = undefined;
      if (!repeatRequest(goal)) state.previous = undefined;
      if (!state.pendingGoal) state.messages = [];
    }
    onActivity(true);
    append({ mine:true, files:uploads, text });
    setDraft(''); setOthers([]); setReview(undefined); setBadPreset(false);
    if (text) state.messages.push('用户：' + text);
    if (requested==='unsupported') {
      state.pendingGoal='';
      pdf.change([]);
      return append({text:say(wholeBody,'Only the entire readable body can be compared. Please adjust the scope.')});
    }
    if (requested && state.files.length<2 && state.files.every(file=>readable(file) && file.size<=20*1024*1024)) {
      state.pendingGoal=goal;
      pdf.change([]);
      return append({text:say(needDocuments,'Send 2–6 PDF, DOCX, TXT or Markdown files. The first is the reference by default.')});
    }
    if (!state.files.length || waitingForAddition) {
      state.pendingGoal = text;
      append({text:say('把要处理的文件发来吧。', 'Please attach the files.')});
      return;
    }
    state.pendingGoal = '';
    void execute({ text:goal, messages:state.messages.slice(-6), files:state.files, last:state.last, previous:state.previous,
      pending:state.pending, english });
  }

  /** 只把示例放入草稿，用户可以核对、修改或移除。发送调用真实的文件处理链路。 */
  function stageExample() {
    if (uploads.length || draft.trim() || busy || active) return;
    const notes = english ? [
      ['Arrival', 'Friday · Arrival\nMeet in the lobby at 6 pm.'],
      ['Draft', 'Saturday · Draft itinerary'],
      ['Departure', 'Sunday · Departure\nMeet at 9 am and head to the station.'],
    ] : [
      ['抵达','周五 · 抵达\n\n18:00 在酒店大堂集合\n19:30 沿江步行至夜市'],
      ['草稿','周六 · 返程备忘（草稿）'],
      ['返程','周日 · 返程\n\n09:00 在饭店门口集合\n11:30 乘车前往车站'],
    ];
    setOthers(notes.map(([name, body]) => new File([body], name + '.txt', {type:'text/plain'})));
    setDraft(say('把这几份文件转成 PDF，再取第 1、3 页', 'Convert these files to PDF'));
    field.current?.focus();
  }

  if (handoff.waiting) return <section className="file-center" aria-busy="true"><span role="status">•••</span></section>;
  return <section className={'file-center' + (dragging ? ' dragging' : '') + (active ? ' started' : '')}
    aria-label={say('文件处理中心','File center')}
    onDragOver={e => {e.preventDefault(); if (!busy) setDragging(true);}}
    onDragLeave={e => {if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) setDragging(false);}}
    onDrop={e => {
      e.preventDefault();setDragging(false)
      if (checking||busy||material) return
      const raw=webInput(e.dataTransfer,true)
      if (raw && !replay.active && uploads.length<20) inspectWeb(raw)
      else addFiles(e.dataTransfer.files)
    }}>
    <input ref={input} type="file" multiple hidden aria-label={say('添加文件','Add files')}
      onChange={e => {addFiles(e.target.files);e.target.value='';}} />
    {workbook && <Suspense fallback={null}>
      <WorkbookDetails file={workbook} close={() => showWorkbook(undefined)}/>
    </Suspense>}
    {comparison && <Suspense fallback={null}>
      <DocumentDetails batch={comparison} zh={!english} close={() => showComparison(undefined)}/>
    </Suspense>}
    {inspection && <Suspense fallback={null}>
      <SheetDetails source={inspection} close={() => inspect(undefined)}/>
    </Suspense>}
    {!active ? <div className="fc-question">
      {dragging ? <PaperStack /> : <img width="43" height="46" alt="" src={questionMark}/>}
      <span>{dragging ? say('松开即可添加','Drop to add') : say('今天想处理什么文件？','What would you like to do with your files?')}</span>
    </div> : <>
      <div className="fc-top">
        <strong>{say('文件处理中心','File center')}</strong>
        <button disabled={busy} onClick={clear}>{say('新对话','New conversation')}</button>
      </div>
      <div className="fc-thread" ref={log} role="log" aria-live="polite">
        {turns.map((turn,i) => <div key={i} className={turn.mine ? 'fc-you' : 'fc-response'}>
          {!!turn.files?.length && <div className="fc-sources">{turn.files.map((file,j) =>
            webLabel(file)?<WebClip key={file.name+j} file={file} english={english}/>:
            <span key={j} className="fc-reference" title={sourceName(file)}>{sourceName(file)}</span>)}</div>}
          {turn.text && <p role={turn.alert ? 'alert' : undefined}>{turn.text}</p>}
          {turn.delivery && <ReviewList delivery={turn.delivery} english={english}/>}
          {turn.translation && <Suspense fallback={<span role="status">…</span>}>
            <TranslationWorkspace file={turn.translation.file} request={turn.translation.request} zh={!english}
              deliver={result=>deliverTranslation(turn.translation!.file,result)}/>
          </Suspense>}
          {turn.attachment?.photos && <PhotoProof photos={turn.attachment.photos} en={english}/>}
          {turn.details?.length ? <details open={!turn.attachment?.photos}>
            <summary>{say('查看明细','Details')}</summary>
            {turn.details.map((row,j) => <p key={j}>{row}</p>)}
          </details> : null}
          {turn.attachment && <a className="fc-download" data-traffic-action="tool_download" href={turn.attachment.url} download={turn.attachment.name}>
            <FileName file={turn.attachment}/><span>{say('下载','Download')} ↓</span>
          </a>}
          {(turn.workbook || turn.recipe) && <div className="fc-rule-save">
            {turn.workbook && <button className="fc-preview" type="button" onClick={() => showWorkbook(turn.workbook)}>
              {say('查看结果和原行','Review rows and sources')}
            </button>}
            {turn.recipe && <RecipeSave ref={turn.recipe===session.current.recipe ? saveAction : undefined} recipe={turn.recipe} zh={!english}/>}
          </div>}
          {turn.monthly && <MonthlyDetails data={turn.monthly} zh={!english}/>}
          {turn.comparison && <button className="fc-preview" type="button" onClick={() => showComparison(turn.comparison)}>
            {say('查看原文对照','Compare sources')}
          </button>}
          {turn.inspection && <button className="fc-preview" type="button" onClick={() => inspect(turn.inspection)}>
            {say('查看核对明细','Review differences')}
          </button>}
          {turn.attachment?.name.toLowerCase().endsWith('.pdf') &&
            <a className="fc-preview" target="_blank" rel="noopener noreferrer" href={turn.attachment.url}>{t('toolFileResult.preview')}</a>}
        </div>)}
        {review && <div className="fc-response">
          <p>{review.action ? say('只发送这次的追问和清单分节数，不发送条目或原件。确认后才使用额度。','Only the follow-up and section counts are sent after confirmation. No entries or files.') : review.context.layout ? say('可以先核对要发给 AI 的 JSON 字段和层级。确认后才使用额度，不发送文件名、原件或记录值。','Review JSON fields and levels before using your quota. No file names, files or values are sent.') : say('理解这次要求需要使用本人额度。只发送对话和文件类型，不发送文件内容。','This request needs your model quota. Only your messages and file types will be sent.')}</p>
          <button type="button" className="fc-review" onClick={() => void execute(review.task, review.context,undefined,review.action)}>
            {say('核对发送内容和费用','Review request and charges')}
          </button>
        </div>}
        {busy && <span role="status">•••</span>}
      </div>
    </>}
    {folderNotice && <p role="alert" className="fc-preset">{folderNotice}</p>}
    {material&&<Suspense fallback={<span role="status">…</span>}>
      <WebMaterialDialog input={material} goal={draft||session.current.pendingGoal} slots={20-uploads.length}
        close={()=>inspectWeb(undefined)} add={items=>{
          if (controller.current||busy||checking||replay.active) return
          const files=attachments(items,20-uploads.length)
          if (files.length) {
            if (material.fromDraft && material.text===draft) setDraft(linksIn(draft).links.length?linksIn(draft).rest:'')
            addFiles(files);inspectWeb(undefined)
          }
        }}/>
    </Suspense>}
    {(view==='home'||view==='files') && <WebReceiver key={generation.current+':'+webEpoch} english={english}
      urls={!!linksIn(draft).links.length} long={draft.length>=800} previous={lastWebBatch(turns).length}
      read={()=>inspectWeb(excerptInput(draft))} refresh={()=>inspectWeb(refreshInput(lastWebBatch(turns)))}
      manual={()=>inspectWeb(blankInput())}
      disabled={busy||checking||!!material||replay.active||uploads.length>=20}
      append={file=>{
        if (controller.current||busy||checking||replay.active||uploads.length>=20) return false
        addFiles([file])
        return true
      }}/>}
    <form className="fc-prompt" onSubmit={e => { e.preventDefault(); submit(); }}>
      {replay.active && <RuleNotice replay={replay} busy={busy} leave={leaveRecipe}/>}
      {invalidImage && <p className="fc-preset" role="alert">{say('未能读取工作台的压缩设置。请手动核对大小、格式和长边。','Could not read Desk settings. Check the size, format and longest edge.')}</p>}
      {badPreset && <p className="fc-preset" role="alert">{t('pdf:pdfTask.invalidPreset')}</p>}
      {!busy && !translating && pdf.sources.length > 0 && <PdfAttachments task={pdf} draft={draft}
        pending={!!session.current.pendingGoal} edit={value => { setBadPreset(false); setDraft(value); }}/>}
      {sortable && others.length > 0 && <ol className="fc-rule-files">
        {others.map((file,i) => <li key={webLabel(file)||i}>
          {webLabel(file)?<WebClip file={file} english={english}/>:<span title={sourceName(file)}>{i+1}. {sourceName(file)}</span>}
          <button type="button" disabled={!i} aria-label={say('上移 ','Move up ')+file.name} onClick={() => moveFile(i,-1)}>↑</button>
          <button type="button" disabled={i === others.length-1} aria-label={say('下移 ','Move down ')+file.name} onClick={() => moveFile(i,1)}>↓</button>
          <button type="button" aria-label={say('移除 ','Remove ')+file.name} onClick={() => setOthers(others.filter((_,j) => i !== j))}>×</button>
        </li>)}
      </ol>}
      {!sortable && others.length > 0 && <div className="fc-files">{others.map((file,i) =>
        <button key={i} type="button" title={file.name} aria-label={say('移除 ','Remove ') + file.name}
          onClick={() => {
            const next = others.filter((_, index) => index !== i);
            if (next.length && next.every(item => /\.pdf$/i.test(item.name))) {
              setOthers([]); pdf.select(next);
            } else setOthers(next);
          }}>
          <FileName file={file}/><span aria-hidden="true">×</span>
        </button>)}</div>}
      <div className="fc-composer">
        <button type="button" className="fc-attach" aria-label={say('添加附件','Attach files')} disabled={busy} onClick={() => input.current?.click()}>
          <svg viewBox="0 0 24 24"><path d="m20 11-8.5 8.5a6 6 0 0 1-8.5-8.5l9-9a4 4 0 0 1 5.7 5.7l-8.5 8.5a2 2 0 0 1-2.8-2.8l7.5-7.5"/></svg>
          <span>{say('添加文件','Add files')}</span>
        </button>
        <FolderButton key={generation.current} draft={draft || session.current.pendingGoal} english={english} disabled={busy||checking} previous={rule}
          add={result=>{
            // 先说要求再选目录时，已核对的处理目标替代原待补附件指令，不重发原路径。
            if (!draft && session.current.pendingGoal) {
              session.current.pendingGoal=''
              session.current.messages=[]
            }
            setRule(result.rule);setDraft(result.goal);addFiles(result.files)
          }}/>
        {!active && !suggested && !uploads.length && !draft.trim() && <button type="button" className="fc-example" onClick={stageExample}>
          <PlayCircleOutline/>{say('体验示例','Try an example')}
        </button>}
        <textarea autoFocus={focus} rows={1} ref={field} value={draft} aria-label={say('消息','Message')} readOnly={busy}
          placeholder={canRepeat ? say('直接发送沿用上次要求，或写下新要求','Send to reuse the last request, or type a new one') :
            active ? say('继续提问或添加文件','Ask a follow-up or attach files') : uploads.length ? say('告诉我你想要的结果','What would you like to do?') :
              say('拖入文件，或者直接告诉我你想要的结果…','Drop files here, or tell me what you need…')}
          onPaste={e => {
            if (busy||checking||material) return
            const raw=webInput(e.clipboardData)
            if (raw && !replay.active && uploads.length<20) {e.preventDefault();inspectWeb(raw)}
            else if (e.clipboardData.files.length) {e.preventDefault();addFiles(e.clipboardData.files)}
          }}
          onChange={e => {setBadPreset(false); setDraft(e.target.value); if (e.target.value) setReview(undefined);}}
          onKeyDown={e => {
            if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
            e.preventDefault(); if (!e.repeat) submit();
          }}/>
        {busy ? <button type="button" aria-label={say('停止','Stop')} onClick={() => controller.current?.abort()}>
          <svg viewBox="0 0 24 24"><rect x="6" y="6" width="12" height="12" rx="1"/></svg>
        </button> : <button className="fc-send" type="submit" aria-label={say('发送','Send')} disabled={!canSend||checking}>
          <svg viewBox="0 0 24 24"><path d="M12 19V5m-6 6 6-6 6 6"/></svg>
        </button>}
      </div>
    </form>
    {!active && !uploads.length && inCenter &&
      <div className="fc-links">
        <FileCenterShare/>
        <a href="https://pingxingxian.space/?pin-tool=file-center" target="_blank" rel="noopener noreferrer"
          aria-describedby="fc-pin-info">{t('toolHeader.pinToDesk')}</a>
        <span id="fc-pin-info" className="px-reader">{t('toolHeader.pinConfirmation')}</span>
      </div>}
  </section>;
}
