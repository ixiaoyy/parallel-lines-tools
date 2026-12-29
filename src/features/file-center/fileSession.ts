import type { FileTask, Result } from './execute'
import { batchTurn, changesBatch, priorMessage, recordTurn } from './batchRevision'
import { repeatRequest, type Plan, type Context } from './intent'
import { listContext, reviseList } from './listQuery'
import { requestFileReview } from './review'
import type { Delivery } from './workspaceReview'
import { listFormat, reformat, repeatContext, sameInputs, saveList, type Joint, type Repeat } from './workspaceRepeat'

type Session = {
  joint?: Joint;
  upcoming?: string;
  revision?: {messages:string[];sheet?:Plan};
  pending?: Result['pending'];
  extraGoal?: string;
  recipe?: Result['recipe'];
  files: File[]; messages: string[]; last?: File; previous?: Plan; pendingGoal: string
};

/** 开新任务时不继承材料、处理历史和授权。 */
export const newSession = (): Session => ({ files: [], messages: [], pendingGoal: '' });

export type FollowUp={repeat:Repeat;earlier:Delivery} | {lists:Joint} | {source:Joint;format:'pdf'|'word'}
type Response={decision?:unknown;delivery?:undefined} | {decision?:undefined;delivery:Delivery;session:Session}

/** 另存只切换交付格式。窗口返回时只接管确实完成的清单；不将其加入下一次模型输入。 */
export async function receiveList(state:Session,task:FileTask,signal:AbortSignal,context?:Context,action?:FollowUp):Promise<Response> {
  let delivery:Delivery,joint:Joint|undefined
  if (action && 'source' in action) {
    const {source,format}=action
    const file=await saveList(source,format,signal)
    delivery={...source.delivery,file}
    const repeat=reformat(source.repeat,format)
    joint={...source,delivery,repeat,trail:undefined}
  } else {
    if (!context) throw new Error('invalid_file_action')
    if (action && 'lists' in action) {
      const response=await requestFileReview(context,signal,task,undefined,action.lists)
      if (!response.answer) throw new Error('invalid_file_action')
      const revision=await reviseList(action.lists,context,response.answer,signal)
      delivery=revision.delivery
      joint=revision.joint
    } else {
      const response=await requestFileReview(context,signal,task,action?.repeat)
      if (task.workspace && !response.delivery) {
        // 本次追问留在新批次；补答仍先展示范围，再另行确认。
        const answer=response.decision
        if (!answer || typeof answer!=='object' || !('question' in answer) || typeof answer.question!=='string')
          throw new Error('invalid_file_action')
        const revision={messages:[...context.messages,'助手：'+answer.question],sheet:task.previous}
        return {delivery:{text:answer.question,groups:[]},session:{...state,revision}}
      }
      if (!response.delivery) return {decision:response.decision}
      delivery=response.delivery
      if (delivery.empty) joint={delivery,repeat:response.rerun}
      else if (delivery.groups.length) joint={delivery,repeat:response.rerun,
        earlier:action?.earlier.empty?undefined:action?.earlier}
    }
  }
  const {file}=delivery
  const session:Session=file ? {...newSession(),files:[file],last:file} : {...state,pending:undefined}
  session.revision=undefined
  session.joint=joint
  return {session,delivery}
}

/** 空结果时只询问下一步，不能把「换一批」等答复作为新规划或写入许可。 */
export function emptyReply(text:string,english:boolean) {
  if (/^(?:那就|先)?(?:换一?批(?:文件|材料)?|重新上传|重选文件)[。！!]*$/.test(text))
    return english?'Please attach the files.':'把要处理的文件发来吧。'
  if (/^(?:那就|先)?(?:调整|改|修改)(?:一下)?(?:条件|要求)[。！!]*$/.test(text))
    return english?'What should I do with these files?':'你想怎么处理这些文件？'
}

type Submission={task:FileTask;context?:Context;action?:FollowUp;review?:boolean}

/** 分清本批追问、完整重做、局部改写和独立新任务。只有整句重做才能不经模型确认直接使用原步骤。 */
export function nextListTask(state:Session,files:File[],text:string,english:boolean):Submission|string|undefined {
  const {joint,revision}=state
  // 普通文件成品也可以先说下一批。旧文件只用于核实角色，不作为新任务的输入。
  if (!joint && !revision && !state.pending && !state.pendingGoal && state.previous && state.last) {
    const next=recordTurn(state,state.previous,state.files,files,text,state.messages)
    if (next && 'wait' in next) return english?'Please attach the files.':'把要处理的文件发来吧。'
    if (next && 'cancel' in next) return english?'Cancelled.':'已取消。'
    if (next && 'ask' in next) return english?'What should I do with these files?':'你想怎么处理这些文件？'
    if (next) return {task:{files,text:next.goal,messages:next.messages,previous:next.reuse?state.previous:undefined,english}}
  }
  if (joint?.repeat && !joint.trail) {
    const turn=batchTurn(joint,text,!!files.length)
    if ('cancel' in turn) return english?'Cancelled.':'已取消。'
    if ('wait' in turn) return english?'Please attach the files.':'把要处理的文件发来吧。'
    if ('fresh' in turn) return {task:{files,text:turn.goal,messages:['用户：'+turn.goal],english}}
    text=turn.goal
  }
  const task={files,messages:[],text,english}
  const ask=english?'What should I do with these files?':'你想怎么处理这些文件？'
  if (files.length && joint) {
    const repeat=joint.repeat
    if (repeatRequest(text)) {
      const context=repeatContext(repeat,files,text)
      return context && repeat ? {task,context,action:{repeat,earlier:joint.delivery}} : ask
    }
    if (!changesBatch(text)) return
    if (!repeat || !sameInputs(repeat,files) || joint.trail) return ask
    if (repeat.sheet && repeat.read.steps.some(step=>step.op==='unique' || step.op==='tidy' && step.key)) return ask
    const changes=repeat.changes??[]
    const requests=repeat.messages.filter(line=>line.startsWith('用户：')).concat(changes.map(step=>step.request))
    const prior=priorMessage(requests,changes.at(-1)?.plan.format??repeat.actions.format)
    return reviseBatch(task,[prior],repeat.sheet ? repeat.read : undefined)
  }
  if (files.length) return
  if (revision) {
    if (/^(取消|算了|不用了|停止)[。！!]*$/.test(text)) {
      state.revision=undefined
      return english?'Cancelled.':'已取消。'
    }
    return reviseBatch({...task,files:state.files},revision.messages,revision.sheet)
  }
  if (!joint) return
  const format=listFormat(text,joint)
  if (format) return {task,action:{source:joint,format}}
  if (joint.delivery.empty) return emptyReply(text,english)
  const context=listContext(text,joint)
  if (context) return {task:{...task,messages:context.messages},context,action:{lists:joint},review:true}
}

/** 工作簿只在本机重建；原始材料每次都由文件引擎根据新文件生成可预览的字段结构。 */
function reviseBatch(task:FileTask,history:string[],sheet?:Plan):Submission {
  const messages=[...history,'用户：'+task.text]
  const next={...task,workspace:true,messages,previous:sheet}
  return sheet ? {task:next,context:{messages,formats:[],last:'xlsx'},review:true} : {task:next}
}
