import ENGINE_STYLE from '../shared/engine-tabs.css'

export const SUBTITLE_BOTTOM = 24
export const SUBTITLE_BOTTOM_WITH_CONTROLS = 68

/** 隔离宿主站样式，文字与词卡沿用论坛蓝。 */
export const OVERLAY_CSS = `
:host { all:initial; font:14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif; color-scheme:light; }
*,*::before,*::after { box-sizing:border-box; }
[hidden] {display:none!important}
.px-layer {position:fixed;inset:0;pointer-events:none;z-index:2147483646}
.px-layer button {font-family:inherit;cursor:pointer;touch-action:manipulation}
.px-layer button:disabled {cursor:default;opacity:.55}
.px-layer button:focus-visible,.px-layer select:focus-visible {outline:2px solid #409eff;outline-offset:1px}
.px-trigger-wrap {position:fixed;pointer-events:auto;display:grid;justify-items:center;gap:5px}
.px-trigger-btn {display:flex;align-items:center;gap:5px;padding:0 11px;height:32px;background:#409eff;color:white;
 font-size:14px;font-weight:600;border:0;border-radius:9px;box-shadow:0 3px 12px #163c7833;white-space:nowrap}
.px-trigger-btn:hover {background:#3a8ee6}
.px-trigger-btn svg {height:16px;width:16px}
.px-trigger-hint {background:#1e293b;color:white;max-width:min(300px,90vw);font-size:12px;border-radius:7px;padding:4px 8px;overflow-wrap:anywhere}
.px-card {
 --bg:#fff;--fg:#1e293b;--muted:#475569;--border:#dce3eb;--accent:#409eff;--soft:#edf6ff;--divider:#e2e8f0;
 --shadow:0 10px 28px #0f172a20,0 2px 6px #0f172a0d;
 position:fixed;pointer-events:auto;width:min(408px,calc(100vw - 24px));max-height:calc(100vh - 24px);
 display:flex;flex-direction:column;background:var(--bg);color:var(--fg);border:1px solid var(--border);
 border-radius:15px;box-shadow:var(--shadow);padding:11px 16px 10px;
}
.px-card.dark {
 color-scheme:dark;--bg:#1b2638;--fg:#f1f5f9;--muted:#cbd5e1;--border:#37475c;
 --accent:#76baff;--soft:#253c57;--divider:#334155;--shadow:0 12px 36px #02061755,0 2px 6px #02061733;
}
.px-card-head,.px-card-foot,.px-word-head,.px-word-title,.px-result-head,.px-loading {
 display:flex;align-items:center;gap:7px;position:relative;
}
.px-card-head,.px-word-head,.px-card-foot,.px-engines { flex:none }
.px-card button {color:var(--muted);background:none;border:0;padding:0}
.px-layer .px-icon-btn,.px-layer .px-action-link,.px-layer .px-lang-btn {
 display:inline-flex;flex:none;align-items:center;justify-content:center;gap:5px;white-space:nowrap;
 font-size:13px;font-weight:500;line-height:1.3;min-height:29px;padding:4px 6px;border-radius:7px
}
.px-layer .px-icon-btn {width:30px;height:30px;padding:0}
.px-card button:hover:not(:disabled),.px-card button[aria-pressed=true] {color:var(--accent);background:var(--soft)}
.px-card .px-lang-btn {margin-right:auto;margin-left:-5px;font-size:14px}
.px-card-head,.px-card-foot,.px-word-head {margin-right:-5px}
.px-card-head,.px-word-head {cursor:grab;touch-action:none;user-select:none}
.px-card-head.dragging,.px-word-head.dragging {cursor:grabbing}
.px-card-head::before,.px-word-head::before {
 content:"";position:absolute;top:-6px;left:50%;width:30px;height:3px;border-radius:4px;
 transform:translateX(-50%);background:var(--border);opacity:0;pointer-events:none
}
.px-card-head:hover::before,.px-word-head:hover::before {opacity:1}
.px-card-head.dragging::before,.px-word-head.dragging::before {opacity:1;background:var(--accent)}
.px-card .px-lang-menu,.px-card select {cursor:default;touch-action:auto}
.px-card-body {min-height:0}
.px-card .px-loading {min-height:29px}
.px-card-foot .px-loading {margin-right:auto;padding-left:5px;font-size:13px}
.px-card-foot > .px-result-head {margin-right:auto;padding-left:5px;gap:3px;min-width:0;overflow-wrap:anywhere}
.px-card-foot > .px-result-head + .px-loading {margin-right:0}
.px-waiting .px-translation {color:var(--muted)}
.px-card .px-card-foot {min-height:30px}
.px-card-foot {margin-left:-4px;gap:6px;flex-wrap:wrap}
.px-card-foot .px-action-link:only-child,.px-card-foot .px-compare {margin-left:auto}
.px-card .px-star[aria-pressed=true] svg {fill:currentColor}
.px-card .px-star[aria-pressed=true] {background:none}
.px-card .px-icon-btn svg,.px-card .px-action-link svg {width:18px;height:18px}
.px-card .px-card-head .px-icon-btn:last-of-type svg,.px-word-head button:last-child svg {width:21px;height:21px}
.px-lang-menu {position:absolute;left:0;top:100%;background:var(--bg);border:1px solid var(--border);padding:6px;
 border-radius:12px;box-shadow:var(--shadow);z-index:12;min-width:170px;max-height:min(300px,58vh);overflow:auto;overscroll-behavior:contain}
.px-layer .px-lang-item {display:flex;justify-content:space-between;align-items:center;width:100%;border-radius:6px;
 padding:7px 9px;font-size:13px;color:var(--fg)}
.px-layer .px-lang-item.active {color:var(--accent);background:var(--soft)}
.px-source-select {background:var(--bg);border:1px solid var(--border);margin-bottom:4px}
.px-card-body {padding:13px 0 12px;overflow-y:auto;overscroll-behavior:contain;max-height:min(360px,54vh);overflow-wrap:anywhere}
.px-card .px-copied {color:var(--accent)}
/* 长文对照时各条正文独立滚动，标题和复制按钮留在正文外；极矮窗口仍可滚动整个内容区。 */
.px-reading,.px-reading > .px-result,.px-reading > .px-original {display:flex;flex-direction:column}
.px-reading:has(.px-result + .px-result),.px-reading:has(.px-original) {max-height:min(480px,100vh)}
.px-reading > .px-result,.px-reading > .px-original {min-height:0}
.px-reading .px-result-head,.px-reading > .px-loading,.px-reading > .px-error {flex:none}
.px-reading .px-translation,.px-reading .px-original-text {
  overflow-y:auto;min-height:1.6em;max-height:360px;scrollbar-width:thin;scrollbar-color:var(--border) transparent;
}
.px-reading > .px-result:has(.px-result-head) {min-height:60px}
.px-reading > .px-result + .px-result {min-height:70px}
.px-reading > .px-original {min-height:65px}
.px-reading [tabindex]:focus-visible {outline:2px solid var(--accent);outline-offset:-2px;border-radius:4px}
@media(max-height:480px) {
 .px-card .px-reading {padding:4px 0}
 .px-card .px-reading .px-original {margin-bottom:3px;padding-bottom:3px;min-height:57px}
 .px-card .px-reading .px-result + .px-result {margin-top:3px;padding-top:3px;min-height:64px}
}
.px-original {padding-bottom:10px;margin-bottom:10px;border-bottom:1px solid var(--divider)}
.px-original-tools {display:flex;align-items:center;gap:6px}
.px-card .px-original-tools .px-action-link {font-size:12px;min-width:64px}
.px-original-tools .px-action-link svg {display:none}
.px-original-text {font-size:15px;line-height:1.55;color:var(--muted);white-space:pre-wrap;user-select:text}
.px-translation {font-size:18px;line-height:1.6;user-select:text;white-space:pre-wrap}
.px-reading .px-formatted {font:14px/1.65 Consolas,monospace;white-space:pre;overflow-x:auto}
.px-selection-table {width:100%;table-layout:fixed;border-spacing:0;border-collapse:collapse;font-size:14px;line-height:1.4;white-space:normal}
.px-selection-table th,.px-selection-table td {min-width:0;border:1px solid var(--divider);padding:5px 8px;text-align:start;vertical-align:top}
.px-selection-table th {background:var(--soft);font-weight:600;color:var(--fg)}
.px-result + .px-result,.px-result + .px-loading,.px-result + .px-error,.px-example {
 margin-top:10px;padding-top:9px;border-top:1px solid var(--divider)
}
.px-result-head {font-size:12.5px;color:var(--muted);justify-content:space-between;min-height:24px}
.px-loading,.px-error {color:var(--muted);line-height:1.6}
.px-error {font-size:13px}
.px-error + .px-result,.px-loading + .px-result {margin-top:7px}
.px-word-title {flex:1;min-width:0;flex-wrap:wrap;overflow-wrap:anywhere;gap:6px}
.px-card .px-word-title .px-lang-btn {margin:0 0 0 auto;color:var(--muted);font-size:12px;min-height:26px;gap:2px;padding:3px 4px;white-space:nowrap}
.px-word-title .px-lang-btn svg {width:14px;height:14px}
.px-word-head .px-lang-menu {left:auto;right:0}
.px-word {font:700 26px/1.3 Georgia,"Times New Roman",serif;color:var(--fg)}
.px-phonetic {font-size:15px;color:var(--muted)}
.px-word-head .px-speaker,.px-card .px-saved,.px-context strong {color:var(--accent)}
.px-definition {padding-top:7px}
.px-sense-count {margin-left:auto;white-space:nowrap}
.px-senses {font-size:15px;max-height:5.12em;overflow-y:auto;scrollbar-width:thin;scrollbar-color:var(--border) transparent}
/* 同时显示两组释义和例句时，别把原句高亮挤到工具栏下面。 */
.px-definition:has(.px-senses):has(.px-sentence) {max-height:min(360px,65vh)}
.px-definition:has(.px-sentence) .px-senses {max-height:3.42em}
.px-senses:focus-visible {outline:2px solid var(--accent);outline-offset:-2px;border-radius:4px}
.px-sense {display:flex;gap:12px;line-height:1.7;font-size:15px}
.px-pos {font:italic 600 16px/1.6 Georgia,serif;min-width:21px;color:var(--accent)}
.px-context {font:17px/1.5 Georgia,"Times New Roman","Microsoft YaHei",serif;white-space:pre-wrap}
.px-sentence-title,.px-word-back {display:flex;align-items:center;min-width:0;white-space:nowrap}
.px-sentence-title {gap:6px}
.px-card .px-word-back {gap:2px;padding:4px 6px;color:var(--accent);border-radius:6px;font-size:13px}
.px-word-back svg {flex:none;width:16px;height:16px}
.px-word-back span {overflow:hidden;text-overflow:ellipsis}
.px-sentence {max-height:6em;overflow-y:auto;scrollbar-width:thin;scrollbar-color:var(--border) transparent}
@media(max-height:420px) { .px-sentence {max-height:4.5em} }
.px-card .px-context .px-context-word {
 display:inline;border:0;padding:0;margin:0;color:inherit;background:none;font:inherit;vertical-align:baseline;overflow-wrap:anywhere;
}
.px-card .px-context .px-context-word:hover,.px-card .px-context .px-context-word:focus-visible {
 color:var(--accent);background:var(--soft);text-decoration:underline;text-underline-offset:3px;border-radius:3px;
}
.px-context strong:focus-visible {outline:2px solid var(--accent);outline-offset:1px;border-radius:3px}
.px-example-trans {color:var(--muted);font-size:14px;margin-top:2px}
.px-card .px-word-foot .px-compare {margin-left:0}
.px-word-foot .px-engines {margin-left:auto}
@media(max-width:440px) {
 .px-card .px-word-foot .px-action-link:is(.px-saved,.px-compare) {font-size:0;gap:0;width:30px}
}
.px-word-foot .px-engines:only-child {margin-left:0}
.px-card .px-word-foot .px-engine-options {top:auto;bottom:calc(100% + 5px)}
.px-word-foot .px-action-link:last-child svg {color:var(--accent)}
.px-card .px-engine[aria-pressed=true] {background:none}
.px-card .px-engines:not(.compact) {gap:clamp(2px,1.3vw,12px)}
.px-card .px-engines.with-index {gap:3px;justify-content:space-between}
.px-card .px-engine {padding:0 4px}
.px-card .px-engine-option {padding:0 9px}
${ENGINE_STYLE}
@media(max-width:400px){
 .px-card {padding:9px 12px}
 .px-card .px-engines:not(.compact) {gap:2px;justify-content:space-between}
 .px-card .px-engine {font-size:13px;padding:0 2px}
 .px-card .px-word-foot {gap:2px}
 .px-card .px-word-foot .px-action-link {font-size:12px}
}
@media(max-width:340px) {
 .px-card .px-card-head .px-lang-btn {font-size:12px;gap:2px;padding-inline:3px}
}
.px-ocr-card .px-ocr-translate {margin-left:auto}
.px-ocr-card .px-card-foot {gap:4px}
.px-ocr-card .px-copy {min-width:84px}
@media(max-width:360px) {
 .px-card .px-lang-btn {min-width:0;flex-shrink:1;white-space:normal;text-align:left}
 .px-card .px-ocr-translate {padding:0 9px}
 .px-ocr-card .px-card-foot {gap:2px}
 .px-ocr-card .px-card-foot .px-action-link {padding:3px;font-size:12px;min-width:0}
}
.px-ocr-head strong {flex:1}
.px-ocr-pair {display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:8px;margin-bottom:10px}
.px-card .px-ocr-swap {color:var(--accent)}
.px-ocr-pair select {
  min-width: 0;
  text-align: center;
  border: 1px solid var(--border);
  border-radius: 7px;
  padding: 5px 6px;
  background: var(--bg);
  color: var(--fg);
  font: inherit;
}
.px-ocr-input {
  width: 100%;
  padding: 10px 11px;
  border: 1px solid var(--border);
  border-radius: 8px;
  resize: vertical;
  min-height: 88px;
  max-height: 36vh;
  background: var(--bg);
  color: var(--fg);
  font: inherit;
  font-size: 15px;
  line-height: 1.65;
}
.px-ocr-input:focus { outline: 2px solid var(--accent); outline-offset: -2px; }
.px-ocr-notice { margin: 4px 0 8px; color: var(--muted); font-size: 13px; line-height: 1.6; }
.px-ocr-translate:disabled { opacity: .5; cursor: default; }
.px-card .px-primary-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 34px;
  padding: 0 14px;
  border: 0;
  border-radius: 9px;
  background: #409EFF;
  color: #FFFFFF;
  font-family: inherit; font-weight: 600; font-size: 13.5px; line-height: 1;
  cursor: pointer;
  white-space: nowrap;
}
.px-card .px-primary-btn:hover:not(:disabled) { color:white;
  background: #3a8ee6;
}

/* 03A 视频双语字幕层 */
.px-sub-host {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 2147483640;
  overflow: hidden;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
}
.px-sub-badge {
  position: absolute;
  top: 14px;
  right: 14px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border-radius: 9px;
  background: rgba(20, 31, 49, 0.82);
  color: #F0F6FF;
  font-size: 13px;
  font-weight: 600;
  backdrop-filter: blur(6px);
}
.px-sub-badge svg {
  color: #A4C8FF;
  width: 15px;
  height: 15px;
}
.px-sub-stack {
  position: absolute;
  left: 5%;
  right: 5%;
  bottom: ${SUBTITLE_BOTTOM}px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  text-align: center;
  /* 预留上沿标识和下方控件。双语同时超长时，两个区域分别滚动。 */
  max-height:max(72px,calc(100% - 120px));
  transition: bottom 160ms ease;
}
.px-sub-stack.avoid-button {bottom:50px}
.px-sub-stack.controls-up {
  bottom: ${SUBTITLE_BOTTOM_WITH_CONTROLS}px;
}
.px-sub-line {
  display: inline-block;
  max-width: 90%;
  padding: 6px 14px;
  border-radius: 8px;
  background: rgba(16, 24, 38, 0.84);
  color: #FFFFFF;
  line-height: 1.4;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.45);
  overflow-wrap: anywhere;
}
.px-sub-line {min-height:1.85em;overflow:auto;overscroll-behavior:contain;scrollbar-width:thin}
.px-sub-line.scrollable {pointer-events:auto}
.px-sub-word {max-width:100%;overflow-wrap:anywhere}
.px-sub-line.translated {
  white-space: pre-line;
  font-weight: 650;
}
.px-sub-line.original {
  color: #E3ECF8;
  font-weight: 500;
}
.px-sub-word {
  pointer-events: auto;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 3px;
  background: transparent;
  color: inherit;
  font: inherit;
  line-height: inherit;
  text-shadow: inherit;
  cursor: pointer;
}
.px-sub-word:hover, .px-sub-word:focus-visible {
  background: #254c74;
  text-decoration: underline;
}
.px-word-context { overflow-wrap: anywhere; font-weight: 500; }
.px-sub-ctrl-wrap {
  position: absolute;
  max-height: calc(100% - 24px);
  right: 14px;
  bottom: 14px;
  pointer-events: auto;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 6px;
}
.px-sub-ctrl-btn {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 10px;
  border: 1px solid rgba(255, 255, 255, 0.18);
  border-radius: 8px;
  background: rgba(20, 31, 49, 0.85);
  color: #FFFFFF;
  font-family: inherit; font-weight: 600; font-size: 12.5px; line-height: 1.2;
  cursor: pointer;
}
.px-sub-ctrl-btn:hover {
  background: rgba(36, 95, 210, 0.92);
}
.px-sub-note {
  position: absolute;
  top: 12px;
  right: 12px;
  max-width: calc(100% - 24px);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 12px;
  padding: 8px 12px;
  color: #fff;
  background: rgba(20, 31, 49, .94);
  border-radius: 8px;
  font-size: 13px;
  line-height: 1.5;
}
.px-sub-retry {
  pointer-events: auto;
  background: #245fd2;
  color: white;
  padding: 6px 10px;
  font: inherit;
  font-weight: 600;
  cursor: pointer;
  border: 0;
  border-radius: 6px;
}
.px-sub-retry:disabled { opacity: .6; cursor: default; }
.px-sub-menu {
  min-width: 132px;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 6px;
  border-radius: 10px;
  background: rgba(20, 31, 49, 0.95);
  border: 1px solid rgba(255, 255, 255, 0.14);
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.px-sub-menu button {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 7px 10px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: #F0F6FF;
  font-family: inherit; font-weight: 500; font-size: 13px; line-height: 1.2;
  cursor: pointer;
  text-align: left;
}
.px-sub-host.compact .px-sub-ctrl-wrap {bottom:6px;right:6px;max-height:calc(100% - 12px);gap:4px}
.px-sub-host.compact .px-sub-ctrl-btn {padding:3px 7px}
.px-sub-host.compact .px-sub-menu {padding:4px}
.px-sub-host.compact .px-sub-menu button {padding:5px 9px}
.px-sub-host.compact .px-sub-badge {top:6px;right:6px;font-size:12px;padding:3px 7px}
.px-sub-host.compact.choosing .px-sub-badge {visibility:hidden}
.px-sub-host.compact .px-sub-stack.avoid-button {bottom:38px}
.px-sub-host.compact .px-sub-stack.controls-up {bottom:48px}
.px-sub-host.compact .px-sub-stack {left:2%;right:2%;gap:3px;max-height:max(54px,calc(100% - 82px))}
.px-sub-host.compact .px-sub-line {max-width:100%;padding:2px 6px;line-height:1.22;min-height:1.55em}
/* 原生控件占据底部，字幕菜单改从右上向下展开，不遮全屏和拖动进度条。 */
.px-sub-host.native-controls .px-sub-ctrl-wrap {top:14px;bottom:auto;max-height:calc(100% - 82px);flex-direction:column-reverse}
.px-sub-host.native-controls .px-sub-badge {left:14px;right:auto}
.px-sub-host.native-controls .px-sub-note {left:12px;right:auto;max-width:calc(100% - 124px)}
.px-sub-host.native-controls .px-sub-stack {transition:none;bottom:${SUBTITLE_BOTTOM_WITH_CONTROLS}px}
.px-sub-host.native-controls.compact .px-sub-ctrl-wrap {top:6px;max-height:calc(100% - 66px)}
.px-sub-host.native-controls.compact .px-sub-menu {display:grid;grid-template-columns:repeat(2, 1fr)}
.px-sub-host.native-controls.compact .px-sub-menu button.danger {margin:0;border:none;padding:5px 9px}
.px-sub-host.native-controls.compact .px-sub-badge {left:6px}
.px-sub-host.native-controls.compact .px-sub-stack {bottom:60px;max-height:max(52px,calc(100% - 94px))}
.px-sub-host button:focus-visible {outline:2px solid #a4c8ff;outline-offset:-2px}
.px-sub-menu button:hover {
  background: rgba(255, 255, 255, 0.12);
}
.px-sub-menu button.active {
  color: #A4C8FF;
  font-weight: 650;
}
.px-sub-menu button.danger {
  color: #FFB4B4;
  border-top: 1px solid rgba(255, 255, 255, 0.1);
  margin-top: 4px;
  padding-top: 9px;
  border-radius: 0 0 7px 7px;
}

`
