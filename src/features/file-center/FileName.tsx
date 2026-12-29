import { useTranslation } from 'react-i18next';

function bytes(n: number, name:string) {
  // 图片压缩容量按十进制 KB/MB 显示，与用户给出的字节上限一致。
  if (/\.(?:jpe?g|png|webp|zip)$/i.test(name) && n>=1000) return (n/1000).toLocaleString('en-US',{maximumFractionDigits:3})+' KB';
  return n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(1) + ' MB';
}

/** 输入原件和各版下载卡共用格式、大小与页数显示。 */
export default function FileName({file}: {file: Pick<File,'name'|'size'> & {pages?:number;version?:number}}) {
  const { i18n } = useTranslation();
  const ext = file.name.split('.').pop()?.toUpperCase() || '';
  const color = ext === 'PDF' ? 'red' : ['CSV','XLSX'].includes(ext) ? 'green' : 'blue';
  return <>
    <span className={'fc-paper ' + color} aria-hidden="true"><b>{ext.slice(0, 5)}</b></span>
    <span className="fc-name"><strong>{file.name}</strong><small>{file.version && (i18n.resolvedLanguage === 'zh' ? '第 ' + file.version + ' 版 · ' : 'v' + file.version + ' · ')}{file.pages ? file.pages +
      (i18n.resolvedLanguage === 'zh' ? ' 页 · ' : ' pp · ') : ''}{bytes(file.size,file.name)}</small></span>
  </>;
}
