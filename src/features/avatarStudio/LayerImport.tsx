import { useEffect, useId, useRef, useState } from 'react';
import { LIP_ROLES } from '@ikijs/editor';
import { LayerPngError, layerLimits, layerRoles, readLayerPngs, suggestLayerRole, validateLayerRoles, type LayerPng } from './model';

const roleNames: Record<string, readonly [string, string]> = {
  face: ['脸','Face'], eye_L: ['左眼','Left eye'], eye_R: ['右眼','Right eye'], mouth: ['嘴','Mouth'],
  body: ['身体','Body'], hair_front: ['前发 / 刘海','Front hair'], hair_back: ['后发','Back hair'],
  nose: ['鼻子','Nose'], brow_L: ['左眉','Left brow'], brow_R: ['右眉','Right brow'],
  iris_L: ['左眼虹膜','Left iris'], iris_R: ['右眼虹膜','Right iris'],
  pupil_L: ['左眼瞳孔','Left pupil'], pupil_R: ['右眼瞳孔','Right pupil'],
  highlight_L: ['左眼高光','Left eye highlight'], highlight_R: ['右眼高光','Right eye highlight'],
  lash_L: ['左上睫毛','Left upper lashes'], lash_R: ['右上睫毛','Right upper lashes'],
  lash_lower_L: ['左下睫毛','Left lower lashes'], lash_lower_R: ['右下睫毛','Right lower lashes'],
  blush_L: ['左脸红晕','Left blush'], blush_R: ['右脸红晕','Right blush'],
  mouth_open: ['张嘴图','Open mouth'], mouth_inner: ['口腔','Mouth interior'],
  lip_lower: ['下唇','Lower lip'], lip_upper: ['上唇','Upper lip'],
  mouth_tongue: ['舌头','Tongue'], mouth_teeth: ['牙齿','Teeth'],
  hair_side_L: ['左侧鬓发','Left side hair'], hair_side_R: ['右侧鬓发','Right side hair'],
  arm_L: ['左臂','Left arm'], arm_R: ['右臂','Right arm'],
  forearm_pose_L: ['左前臂动作图','Left forearm pose'], forearm_pose_R: ['右前臂动作图','Right forearm pose']
};
const commonRoles = ['face','eye_L','eye_R','mouth','body','hair_front','hair_back','nose','brow_L','brow_R'];
const extraRoles = layerRoles.map(({role}) => role).filter(role => !commonRoles.includes(role));
const requiredRoles = layerRoles.filter(({required}) => required).map(({role}) => role);
const roleName = (role: string, zh: boolean) => roleNames[role]?.[zh ? 0 : 1] ?? role;

/** 把预检和解码错误定位到原文件，帮助用户修正后重新选择。 */
export function layerPngMessage(error: unknown, zh: boolean): string {
  if (!(error instanceof LayerPngError)) return zh ? '没能生成角色。请检查图层，再试一次。' : 'Could not create the avatar. Check the layers and try again.';
  const name = error.fileName;
  switch (error.reason) {
    case 'count': return zh ? `最多可选 ${layerLimits.count} 张图层。` : `Choose up to ${layerLimits.count} layers.`;
    case 'size': return zh ? `全部图层加起来不能超过 ${layerLimits.mb} MB。` : `All layers together must be at most ${layerLimits.mb} MB.`;
    case 'format': return zh ? `「${name}」不是 PNG 图片，请重新导出为 PNG。` : `"${name}" is not a PNG. Export it as a PNG and try again.`;
    case 'dimensions': return zh ? `「${name}」的画布尺寸无效，每边最多 ${layerLimits.side} 像素。` : `"${name}" has invalid canvas dimensions. Use at most ${layerLimits.side} pixels per side.`;
    case 'mismatch': return zh ? `「${name}」和其他图层的画布尺寸不同。导出时保留同样大小的透明画布，不要逐张裁剪。` : `"${name}" has a different canvas size. Export all layers on the same transparent canvas without cropping them individually.`;
    case 'decode': return zh ? `打不开「${name}」，请重新导出这张 PNG。` : `Could not open "${name}". Export this PNG again.`;
    case 'empty': return zh ? `「${name}」是空白图层，请换一张包含这个部位的图片。` : `"${name}" is empty. Replace it with an image of this part.`;
  }
}

type Mapping = { id: number; layer: LayerPng; role: string };
/** 放大透明图层里的小部位；右下角的小点保留原画布位置，便于分辨左右。 */
function LayerThumbnail({file}: {file: File}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const node = canvas.current;
    const ctx = node?.getContext('2d');
    if (!node || !ctx) return;
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      const size = node.width;
      const scale = size / Math.max(image.naturalWidth, image.naturalHeight);
      const width = image.naturalWidth * scale;
      const height = image.naturalHeight * scale;
      ctx.clearRect(0, 0, size, size);
      ctx.drawImage(image, 0, 0, width, height);
      const pixels = ctx.getImageData(0, 0, size, size).data;
      let left = size, top = size, right = 0, bottom = 0;
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        if (!pixels[(y * size + x) * 4 + 3]) continue;
        left = Math.min(left, x); right = Math.max(right, x + 1);
        top = Math.min(top, y); bottom = Math.max(bottom, y + 1);
      }
      if (left >= right || top >= bottom) return;
      const boundsWidth = Math.min(width, right) - left;
      const boundsHeight = Math.min(height, bottom) - top;
      const zoom = (size - 24) / Math.max(boundsWidth, boundsHeight);
      const drawWidth = boundsWidth * zoom;
      const drawHeight = boundsHeight * zoom;
      ctx.clearRect(0, 0, size, size);
      ctx.drawImage(image, left / scale, top / scale, boundsWidth / scale, boundsHeight / scale,
        (size - drawWidth) / 2, (size - drawHeight) / 2, drawWidth, drawHeight);
      const inset = 28;
      const insetStart = size - inset;
      ctx.fillStyle = '#241b30';
      ctx.fillRect(insetStart, insetStart, inset, inset);
      ctx.strokeStyle = '#b69bc5';
      ctx.strokeRect(insetStart + 3.5, insetStart + 3.5, inset - 7, inset - 7);
      ctx.fillStyle = '#ffc3e8';
      ctx.beginPath();
      ctx.arc(insetStart + 4 + (left + boundsWidth / 2) / width * (inset - 8),
        insetStart + 4 + (top + boundsHeight / 2) / height * (inset - 8), 2.5, 0, Math.PI * 2);
      ctx.fill();
    };
    image.src = url;
    return () => {
      image.onload = null;
      URL.revokeObjectURL(url);
    };
  }, [file]);
  return <div className="av-layer-thumb" aria-hidden="true"><canvas ref={canvas} width={96} height={96}/></div>;
}
export default function LayerImport({files, zh, onCreate, onDismiss}: {
  files: LayerPng[];
  zh: boolean;
  onCreate(layers: LayerPng[], roles: string[]): Promise<void>;
  onDismiss(): void;
}) {
  const t = (cn: string, en: string) => zh ? cn : en;
  const dialog = useRef<HTMLDialogElement>(null);
  const nextId = useRef(files.length);
  const titleId = useId();
  const hintId = useId();
  const [rows, setRows] = useState<Mapping[]>(() => files.map((layer, id) => ({id, layer, role: suggestLayerRole(layer.file.name)})));
  const [busy, setBusy] = useState<'add' | 'create' | null>(null);
  const [issue, setIssue] = useState<string | null>(null);
  const roles = rows.map(row => row.role);
  const assigned = new Set(roles.filter(Boolean));
  const duplicated = new Set(roles.filter((role, index) => role && roles.indexOf(role) !== index));
  const lipSet = LIP_ROLES.some(role => assigned.has(role));
  const missing = [...requiredRoles, ...(lipSet ? LIP_ROLES : ['mouth'])].filter(role => !assigned.has(role));
  const unassigned = rows.length - roles.filter(Boolean).length;

  // 原校验负责进阶部位的依赖关系；界面另外标出初学者最常遇到的缺项和重复。
  let combinationIssue: string | null = null;
  if (!missing.length && !duplicated.size && !unassigned) {
    try {
      validateLayerRoles(roles);
    } catch (error) {
      const reason = error instanceof Error ? error.message : '';
      const dependency = /^auto-rig: (\w+) needs (\w+)/.exec(reason);
      if (dependency && roleNames[dependency[2]]) {
        const part = roleName(dependency[1], zh);
        const other = roleName(dependency[2], zh);
        combinationIssue = t(`用了「${part}」就需要「${other}」图层。`, `"${part}" needs a "${other}" layer.`);
      } else if (reason.includes('lip set cannot be mixed')) {
        combinationIssue = t('整张嘴或分开的嘴唇只能选一套，请移除另一套。', 'Use either a whole mouth or separate lips. Remove the other set.');
      } else if (reason.includes('needs the lip set')) {
        combinationIssue = t('单独导入舌头或牙齿时，还需要口腔、上唇和下唇。', 'Separate tongue or teeth layers need the mouth interior and both lips.');
      } else {
        combinationIssue = t('这组进阶部位不能一起用。可先用脸、两只眼睛和嘴生成角色。', 'These advanced parts cannot be combined. Start with the face, both eyes and mouth.');
      }
    }
  }
  const canCreate = !busy && !missing.length && !duplicated.size && !unassigned && !combinationIssue;

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    element?.querySelector('h2')?.focus();
    return () => element?.close();
  }, []);

  function dismiss() {
    dialog.current?.close();
    onDismiss();
  }

  async function addLayers(selected: File[]) {
    if (!selected.length || busy) return;
    setBusy('add');
    setIssue(null);
    try {
      const additions = await readLayerPngs(selected, rows.map(({layer}) => layer));
      const newRows = additions.map(layer => ({id: nextId.current++, layer, role: suggestLayerRole(layer.file.name)}));
      setRows(current => [...current, ...newRows]);
    } catch (error) { setIssue(layerPngMessage(error, zh)); }
    finally { setBusy(null); }
  }

  async function create() {
    if (!canCreate) return;
    setBusy('create');
    setIssue(null);
    try { await onCreate(rows.map(({layer}) => layer), roles); }
    catch (error) {
      setIssue(layerPngMessage(error, zh));
      setBusy(null);
      return;
    }
    dismiss();
  }

  return <dialog ref={dialog} className="av-layer-dialog" aria-labelledby={titleId} aria-describedby={hintId}
    onCancel={event => { event.preventDefault(); if (!busy) dismiss(); }}>
    <form className="av-layer-form" onSubmit={event => { event.preventDefault(); void create(); }}>
      <header className="av-layer-head">
        <div>
          <h2 id={titleId} tabIndex={-1}>{t('给图片选部位','Assign your layers')}</h2>
          <p id={hintId}>{t('看缩略图给每张图选部位。右下角的小点标出原位置：原图右边的眼睛，是角色的左眼。','Assign a part to each thumbnail. The dot shows its original position: the eye on the right of the image is the character’s left eye.')}</p>
        </div>
        <button type="button" className="av-layer-close" aria-label={t('关闭图层分配','Close layer assignment')} disabled={!!busy} onClick={dismiss}>×</button>
      </header>
      <div className="av-layer-body">
        <div className="av-layer-meta">
          <span>{t(`${rows.length} 张图层`, `${rows.length} layers`)}{rows[0] && ` · ${rows[0].layer.width} × ${rows[0].layer.height} px`}</span>
          <label className="av-file av-layer-add" aria-disabled={!!busy || rows.length >= layerLimits.count}>
            {t('补选图片','Add images')}
            <input type="file" aria-label={t('补选分层 PNG','Add layered PNGs')} accept=".png,image/png" multiple
              disabled={!!busy || rows.length >= layerLimits.count}
              onChange={event => { void addLayers(Array.from(event.currentTarget.files ?? [])); event.currentTarget.value = ''; }}/>
          </label>
        </div>
        {!rows.length && <p className="av-layer-empty">{t('还没有图片。补选同一张画布上导出的透明 PNG 图层。','No images yet. Add transparent PNG layers exported from the same canvas.')}</p>}
        <ul className="av-layer-list">
          {rows.map(({id, layer, role}) => {
            const repeated = duplicated.has(role);
            return <li key={id} className="av-layer-row">
              <LayerThumbnail file={layer.file}/>
              <div className="av-layer-choice">
                <label htmlFor={`${titleId}-part-${id}`} title={layer.file.name}>{layer.file.name}</label>
                <select id={`${titleId}-part-${id}`} value={role} disabled={!!busy} aria-invalid={repeated || undefined}
                  onChange={event => {
                    const value = event.currentTarget.value;
                    setIssue(null);
                    setRows(current => current.map(row => row.id === id ? {...row, role: value} : row));
                  }}>
                  <option value="">{t('给这张图选部位','Choose a part')}</option>
                  <optgroup label={t('常用部位','Common parts')}>
                    {commonRoles.map(id => <option key={id} value={id}>{roleName(id, zh)}</option>)}
                  </optgroup>
                  <optgroup label={t('更多部位','More parts')}>
                    {extraRoles.map(id => <option key={id} value={id}>{roleName(id, zh)}</option>)}
                  </optgroup>
                </select>
                {repeated && <small>{t('这个部位选了两次','This part is assigned more than once')}</small>}
              </div>
              <button type="button" className="av-layer-remove" disabled={!!busy} aria-label={t(`移除 ${layer.file.name}`, `Remove ${layer.file.name}`)}
                onClick={() => { setIssue(null); setRows(current => current.filter(row => row.id !== id)); }}>{t('移除','Remove')}</button>
            </li>;
          })}
        </ul>
      </div>
      <footer className="av-layer-footer">
        <div className="av-layer-feedback">
          <div role="status">
            {busy === 'add' ? t('正在检查图片…','Checking images…') : busy === 'create' ? t('正在生成角色…','Creating avatar…') : <>
              {missing.length > 0 && <div>{t('还缺：','Still needed: ')}{missing.map(role => roleName(role, zh)).join(t('、', ', '))}</div>}
              {unassigned > 0 && <div>{t(`还有 ${unassigned} 张图没选部位。`, `${unassigned} layers still need a part.`)}</div>}
              {duplicated.size > 0 && <div>{t('每个部位只选一张图，请调整标出的重复项。','Keep one image per part. Fix the marked duplicates.')}</div>}
              {combinationIssue && <div>{combinationIssue}</div>}
              {canCreate && <div>{t('部位已配齐，可以生成角色。','Parts are ready. Create your avatar.')}</div>}
            </>}
          </div>
          {issue && <p role="alert">{issue}</p>}
        </div>
        <div className="av-layer-buttons">
          <button type="button" disabled={!!busy} onClick={dismiss}>{t('取消','Cancel')}</button>
          <button type="submit" className="av-primary" disabled={!canCreate}>{t('生成角色','Create avatar')}</button>
        </div>
      </footer>
    </form>
  </dialog>;
}
