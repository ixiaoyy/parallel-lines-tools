declare namespace chrome {
  namespace i18n {
    function detectLanguage(text: string): Promise<{
      isReliable: boolean
      languages: Array<{ language: string; percentage: number }>
    }>
  }
  namespace runtime {
    const id: string
    function getURL(path: string): string
    function sendMessage(message: unknown): Promise<any>
    const getContexts: undefined | ((filter: {
      contextTypes: string[]; documentUrls: string[];
    }) => Promise<Array<{ documentUrl?: string }>>)
    interface MessageSender {
      id?: string
      url?: string
      frameId?: number
      documentId?: string
      tab?: { id?: number; url?: string }
    }
    const onMessage: {
      addListener(
        cb: (
          message: any,
          sender: MessageSender,
          sendResponse: (response?: unknown) => void,
        ) => boolean | void,
      ): void
    }
    const onInstalled: { addListener(cb: () => void): void }
    const onStartup: { addListener(cb: () => void): void }
  }

  const offscreen: {
    createDocument(options: { url: string; reasons: string[]; justification: string }): Promise<void>
    closeDocument(): Promise<void>
  } | undefined

  namespace storage {
    const onChanged: {
      addListener(callback: (
        changes: Record<string, { oldValue?: unknown; newValue?: unknown }>, area: string,
      ) => void): void
    }
    interface StorageArea {
      get(keys?: string | string[] | null): Promise<Record<string, unknown>>
      set(items: Record<string, unknown>): Promise<void>
      remove(keys: string | string[]): Promise<void>
    }
    const local: StorageArea
    const session: StorageArea
  }

  namespace permissions {
    function contains(permissions: { origins?: string[]; permissions?: string[] }): Promise<boolean>
    function request(permissions: { origins?: string[]; permissions?: string[] }): Promise<boolean>
  }

  namespace identity {
    function getRedirectURL(path?: string): string
    function launchWebAuthFlow(details: {
      url: string
      interactive?: boolean
    }): Promise<string | undefined>
  }

  namespace tabs {
    interface Tab {
      id?: number
      url?: string
      windowId?: number
    }
    function query(queryInfo: {
      active?: boolean
      discarded?: boolean
      currentWindow?: boolean
      windowId?: number
      url?: string | string[]
    }): Promise<Tab[]>
    function captureVisibleTab(windowId: number, options: { format: 'png' }): Promise<string>
    const onActivated: { addListener(callback: (tab: { tabId: number; windowId: number }) => void): void }
    const onUpdated: { addListener(callback: (tabId: number, change: { status?: string; url?: string }) => void): void }
    const onRemoved: { addListener(callback: (tabId: number) => void): void }
    function sendMessage(
      tabId: number,
      message: unknown,
      options?: { documentId?: string },
    ): Promise<any>
  }

  namespace scripting {
    interface RegisteredContentScript {
      id: string
      js?: string[]
      matches?: string[]
      runAt?: 'document_start' | 'document_end' | 'document_idle'
      allFrames?: boolean
      persistAcrossSessions?: boolean
    }
    function getRegisteredContentScripts(filter?: {
      ids?: string[]
    }): Promise<RegisteredContentScript[]>
    function registerContentScripts(scripts: RegisteredContentScript[]): Promise<void>
    function updateContentScripts(scripts: RegisteredContentScript[]): Promise<void>
    function unregisterContentScripts(filter?: { ids?: string[] }): Promise<void>
    function executeScript<Args extends unknown[], Result>(injection: {
      target: { tabId: number; documentIds?: string[] }
      func?: (...args: Args) => Result
      args?: Args
      files?: string[]
    }): Promise<Array<{ result?: Result; documentId?: string }>>
  }
}

/** 影子浮窗将共享样式作为文本嵌入，弹窗由打包脚本写到样式表。 */
declare module '*.css' {
  const css: string
  export default css
}
