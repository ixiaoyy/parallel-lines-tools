/** 复用已核对的操作错误含义。展示处理失败不隐式升级到付费解释。 */
export function feedback(reason: unknown, en: boolean) {
  const code = reason instanceof Error ? reason.message : '';
  const errors: Record<string, string[]> = {
    outside: ['页码必须从 1 开始，且不能超过原件页数。', 'Page numbers must start at 1 and cannot exceed the page count.'],
    syntax: ['页码格式不完整，请用正整数和范围，例如 1,5-8。', 'Enter page numbers or ranges, for example 1,5-8.'],
    encrypted: ['文件受密码保护，请使用已获授权的未加密副本。', 'This file is password protected. Use an authorized unencrypted copy.'],
    restricted: ['文件含表单、签名或权限限制。为避免丢失内容，请改用普通 PDF 副本。', 'Use a plain PDF without forms, signatures or restrictions.'],
    file_review_save_unknown: ['保存结果暂无法确认，请检查目标卡片，不会自动重试。', 'Could not confirm the save. Check the destination card. No automatic retry.'],
    file_review_unknown: ['请求可能已提交，未自动重试。请先核对钱包记录。', 'The request may have been submitted. Check your wallet before retrying.'],
    file_review_cancelled: ['已取消。', 'Cancelled.'],
    file_review_not_sent: ['未能准备本次请求，尚未发送。', 'The request was not sent.'],
    file_review_unavailable: ['未连接工作台。请检查弹窗权限和两站版本。', 'Desk unavailable. Check pop-up permissions and site versions.']
  };
  return (Object.hasOwn(errors, code) && errors[code][en ? 1 : 0]) ||
    (en ? 'Could not complete the operation. Check the files and try again.' : '无法完成处理，请重新选择文件或重试。');
}
