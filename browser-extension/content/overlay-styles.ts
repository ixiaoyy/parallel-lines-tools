export const SUBTITLE_BOTTOM = 24
export const SUBTITLE_BOTTOM_WITH_CONTROLS = 68

/** Shadow DOM 完整样式：严格对齐 01、02、03、05 设计稿色彩、圆角、间距与深浅主题。 */
export const OVERLAY_CSS = `
:host {
  all: initial;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  color-scheme: light dark;
}
*, *::before, *::after {
  box-sizing: border-box;
}
[hidden] {
  display: none !important;
}

.px-layer {
  position: fixed;
  inset: 0;
  pointer-events: none;
  z-index: 2147483646;
}

/* 01A 划词触发按钮 + 服务提示 */
.px-trigger-wrap {
  position: fixed;
  pointer-events: auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  animation: px-pop 120ms ease-out;
}
.px-trigger-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-width: 108px;
  height: 36px;
  padding: 0 14px;
  border: 0;
  border-radius: 9px;
  background: #245FD2;
  color: #FFFFFF;
  font: 600 15px/1 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  cursor: pointer;
  box-shadow: 0 6px 18px rgba(22, 38, 63, 0.22), 0 1px 3px rgba(22, 38, 63, 0.14);
  transition: background 120ms ease, transform 100ms ease;
}
.px-trigger-btn:hover {
  background: #1B4DB5;
}
.px-trigger-btn:active {
  transform: translateY(1px);
}
.px-trigger-btn:focus-visible {
  outline: 2px solid #A4C8FF;
  outline-offset: 2px;
}
.px-trigger-hint {
  padding: 6px 12px;
  border-radius: 8px;
  background: #1B2A42;
  color: #F0F6FF;
  font-size: 12.5px;
  line-height: 1.35;
  white-space: nowrap;
  max-width: min(320px, calc(100vw - 24px));
  overflow: hidden;
  text-overflow: ellipsis;
  box-shadow: 0 6px 16px rgba(15, 25, 42, 0.24);
}

/* 01B / 02A / 05 翻译与查词浮层 */
.px-card {
  --bg: #FFFFFF;
  --fg: #16263F;
  --muted: #566980;
  --border: #DFE6F1;
  --accent: #245FD2;
  --accent-hover: #1B4DB5;
  --soft: #EEF4FF;
  --divider: #E9EFF7;
  --shadow: 0 14px 36px rgba(22, 38, 63, 0.16), 0 2px 8px rgba(22, 38, 63, 0.08);
  --menu-bg: #FFFFFF;
  --menu-hover: #F2F6FC;

  position: fixed;
  pointer-events: auto;
  width: min(420px, calc(100vw - 24px));
  max-height: calc(100vh - 24px);
  max-width: 460px;
  background: var(--bg);
  color: var(--fg);
  border: 1px solid var(--border);
  border-radius: 15px;
  box-shadow: var(--shadow);
  display: flex;
  flex-direction: column;
  animation: px-pop 140ms ease-out;
}
.px-card.dark {
  --bg: #1B2A42;
  --fg: #F0F6FF;
  --muted: #9CB2CC;
  --border: #2E4362;
  --accent: #A4C8FF;
  --accent-hover: #C2DAFF;
  --soft: #243754;
  --divider: #2A3E5C;
  --shadow: 0 16px 40px rgba(4, 10, 22, 0.55), 0 2px 10px rgba(4, 10, 22, 0.35);
  --menu-bg: #20314D;
  --menu-hover: #2A3F61;
}

.px-card-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 14px 18px 10px;
  border-bottom: 1px solid var(--divider);
}
.px-source {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--accent);
  font-size: 14.5px;
  font-weight: 650;
  white-space: nowrap;
}
.px-engine-picker {
  flex: 1;
  min-width: 0;
  position: relative;
}
.px-engine-button {
  max-width: 100%;
  gap: 4px;
  padding: 4px 5px;
  margin-left: -5px;
  background: transparent;
  border: 0;
  border-radius: 6px;
  font-family: inherit;
  cursor: pointer;
}
.px-engine-button:hover,
.px-engine-button[aria-expanded="true"] { background: var(--soft); }
.px-engine-button:focus-visible { outline: 2px solid var(--accent); }
.px-engine-button span { overflow: hidden; text-overflow: ellipsis; }
.px-engine-button svg { flex: 0 0 auto; }
.px-engine-picker + .px-head-right .px-lang-btn span { white-space: nowrap; }
.px-lang-menu.px-engine-menu { left: 0; right: auto; min-width: 226px; max-height: min(324px, 56vh); }
.px-engine-item { gap: 10px; white-space: nowrap; }
.px-engine-item:disabled { color: var(--muted); cursor: default; }
.px-engine-item small { font-size: 11px; }
.px-engine-notice { margin: 0 0 8px; color: var(--muted); font-size: 13px; line-height: 1.55; }
.px-result-panel {
  border: 1px solid var(--divider);
  border-radius: 10px;
  padding: 9px 11px 11px;
  margin-top: 8px;
}
.px-result-panel[data-result-role="fixed"] { background: var(--soft); }
.px-result-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  margin-bottom: 3px;
}
.px-result-head .px-prev-label { margin: 0; line-height: 1.45; }
.px-result-actions { flex: 0 0 auto; display: flex; align-items: center; gap: 2px; }
.px-result-actions .px-action-link { padding: 3px 5px; white-space: nowrap; }
.px-result-actions .px-unpin-translation { color: var(--muted); }
.px-pin-translation { white-space: nowrap; }
.px-head-right {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  position: relative;
}
.px-lang-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 8px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--muted);
  font-family: inherit; font-weight: 500; font-size: 13.5px; line-height: 1.3;
  cursor: pointer;
}
.px-lang-btn:hover {
  background: var(--soft);
  color: var(--fg);
}
.px-head-sep {
  width: 1px;
  height: 15px;
  background: var(--border);
}
.px-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--muted);
  cursor: pointer;
}
.px-icon-btn:hover {
  background: var(--soft);
  color: var(--fg);
}
.px-lang-btn:focus-visible,
.px-icon-btn:focus-visible,
.px-action-link:focus-visible,
.px-primary-btn:focus-visible,
.px-bookmark-btn:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

/* 语言下拉菜单 05C */
.px-lang-menu {
  position: absolute;
  top: calc(100% + 6px);
  right: 26px;
  min-width: 148px;
  max-height: 240px;
  overflow-y: auto;
  padding: 6px;
  border-radius: 12px;
  background: var(--menu-bg);
  border: 1px solid var(--border);
  box-shadow: var(--shadow);
  z-index: 10;
}
.px-lang-item {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 10px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--fg);
  font-family: inherit; font-weight: 500; font-size: 13.5px; line-height: 1.3;
  cursor: pointer;
  text-align: left;
}
.px-lang-item:hover {
  background: var(--menu-hover);
}
.px-source-select {
  display: block;
  border-bottom: 1px solid var(--divider);
  margin-bottom: 4px;
  background: var(--menu-bg);
}
.px-lang-item.active {
  background: var(--soft);
  color: var(--accent);
  font-weight: 600;
}

/* 主体内容区 */
.px-card-body {
  padding: 16px 18px 14px;
  max-height: min(300px, 46vh);
  overflow-y: auto;
  overscroll-behavior: contain;
}
.px-prev-label {
  font-size: 12.5px;
  color: var(--muted);
  margin-bottom: 6px;
}
.px-translation {
  font-size: 18px;
  line-height: 1.62;
  color: var(--fg);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  user-select: text;
}
.px-loading {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--muted);
  font-size: 15px;
  padding: 6px 0;
}
.px-error {
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--soft);
  color: var(--fg);
  font-size: 13.5px;
  line-height: 1.55;
}
.px-error + .px-prev-block {
  margin-top: 12px;
  padding-top: 10px;
  border-top: 1px solid var(--divider);
}

/* 02A 查词卡片 */
.px-word-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 10px;
}
.px-word-title {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 8px;
}
.px-word-text {
  font-size: 22px;
  font-weight: 700;
  color: var(--fg);
  line-height: 1.25;
}
.px-phonetic {
  font-size: 14px;
  color: var(--muted);
}
.px-bookmark-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 10px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--accent);
  font-family: inherit; font-weight: 600; font-size: 13.5px; line-height: 1.2;
  cursor: pointer;
  white-space: nowrap;
}
.px-bookmark-btn:hover {
  background: var(--soft);
}
.px-senses {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-bottom: 14px;
}
.px-sense-row {
  font-size: 15.5px;
  line-height: 1.55;
  color: var(--fg);
}
.px-pos {
  color: var(--muted);
  margin-right: 6px;
  font-weight: 600;
}
.px-example-box {
  padding: 12px 14px;
  border-radius: 11px;
  background: var(--soft);
}
.px-example-tag {
  font-size: 12px;
  font-weight: 650;
  color: var(--accent);
  margin-bottom: 5px;
}
.px-example-phrase {
  font-size: 15px;
  font-weight: 650;
  color: var(--fg);
  line-height: 1.45;
}
.px-example-trans {
  font-size: 13.5px;
  color: var(--muted);
  margin-top: 2px;
  line-height: 1.45;
}

/* 结果操作栏 */
.px-card-foot {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
  padding: 11px 18px 14px;
  border-top: 1px solid var(--divider);
}
.px-ocr-head strong { flex: 1; }
.px-ocr-language {
  max-width: 110px;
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
.px-ocr-input:focus { outline: 2px solid var(--accent); outline-offset: 1px; }
.px-ocr-notice { margin: 4px 0 8px; color: var(--muted); font-size: 13px; line-height: 1.6; }
.px-ocr-translate:disabled { opacity: .5; cursor: default; }
.px-action-link {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 10px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--accent);
  font-family: inherit; font-weight: 600; font-size: 13.5px; line-height: 1.2;
  cursor: pointer;
  white-space: nowrap;
}
.px-action-link:hover {
  background: var(--soft);
}
.px-primary-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 34px;
  padding: 0 14px;
  border: 0;
  border-radius: 9px;
  background: #245FD2;
  color: #FFFFFF;
  font-family: inherit; font-weight: 600; font-size: 13.5px; line-height: 1;
  cursor: pointer;
  white-space: nowrap;
}
.px-primary-btn:hover {
  background: #1B4DB5;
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
  transition: bottom 160ms ease;
}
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
.px-sub-line.translated {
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
  right: 14px;
  bottom: 14px;
  pointer-events: auto;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 6px;
}
.px-sub-ctrl-btn {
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
  padding: 6px;
  border-radius: 10px;
  background: rgba(20, 31, 49, 0.95);
  border: 1px solid rgba(255, 255, 255, 0.14);
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.px-sub-menu button {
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

@keyframes px-pop {
  from {
    opacity: 0;
    transform: translateY(4px) scale(0.985);
  }
  to {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
}
`
