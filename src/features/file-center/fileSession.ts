import type { FileTask, Result } from './execute'
import type { Plan, Context } from './intent'
import { reviseList } from './listQuery'
import { requestFileReview } from './review'
import type { Delivery } from './workspaceReview'
import { saveList, type Joint, type Repeat } from './workspaceRepeat'

type Session = {
  joint?: Joint;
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
    const repeat=source.repeat && {...source.repeat,actions:{...source.repeat.actions,format}}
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
      if (!response.delivery) return {decision:response.decision}
      delivery=response.delivery
      if (delivery.groups.length) joint={delivery,repeat:response.rerun,earlier:action?.earlier}
    }
  }
  const {file}=delivery
  const session:Session=file ? {...newSession(),files:[file],last:file} : {...state,pending:undefined}
  session.joint=joint
  return {session,delivery}
}
