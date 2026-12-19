// dsh-client-tscode client bundle (ModuleLoader format).
//
// Runs in the dsh Agent BrowserWindow. The window preload exposes the bounded
// `window.tscodeAgent` bridge only inside the tscode-hosted origin, so this
// plugin is inert in a normal browser or the standalone dsh desktop app.
//
// Responsibilities:
// 1. Route workspace file-link clicks to the IDE instead of dsh's sidebar.
// 2. Publish IDE context (workspace root, active file, selection) as a DOM
//    event so dsh UI plugins can consume it without another IPC surface.
//    Also register the IDE workspace folder as a dsh Workspace and open it
//    when switching over from the IDE.
// 3. Mirror the IDE theme on <html data-tscode-theme> for host-specific CSS.
// 4. Add a "Switch to IDE" entry in the dsh conversation header (and a
//    top-right fallback for session pages without header utilities), hidden on
//    non-conversation pages.
//
// The preload also installs a click fallback so the integration still works
// when the user has not installed this plugin into their dsh profile.

window.__ModuleLoader__.load({ id: 'dsh-client-tscode', factory: (require) => {
  const React = require('react')
  const h = React.createElement
  const module = { exports: {} }
  const exports = module.exports
  const PLUGIN_VERSION = '0.2.0'
  const CONTEXT_EVENT = 'tscode-agent-context'
  let bridge
  let context
  let clientCtx
  let disposers = []
  let ensuredWorkspacePath
  let ensureWorkspaceInFlight = false
  let ensureWorkspaceTimer
  let workspaceSelectionToken = 0
  let workspaceSelectionTimer

  const LABELS = {
    switchToIde: { en: 'Switch to IDE', zh: '切换IDE模式' },
  }

  const EDITOR_ICON_SVG = `<svg width="1024" height="1024" viewBox="220 280 600 480" fill="none" xmlns="http://www.w3.org/2000/svg">
  <!-- 定义裁剪路径：仅显示与编辑器重叠的部分 -->
  <defs>
    <clipPath id="overlap-clip">
      <path d="M 320 300 Q 240 300 240 380 L 240 600 Q 240 680 320 680 L 320 740 L 380 680 L 620 680 Q 700 680 700 600 L 700 380 Q 700 300 620 300 Z"/>
    </clipPath>
    
    <!-- 遮罩：在笑脸边缘创建镂空效果 -->
    <mask id="cutout-mask">
      <!-- 白色区域显示，黑色区域隐藏 -->
      <rect x="0" y="0" width="1024" height="1024" fill="white"/>
      <!-- 在笑脸边缘创建黑色圆环（镂空区域，宽度30px） -->
      <circle cx="630" cy="560" r="170" fill="black"/>
      <circle cx="630" cy="560" r="140" fill="white"/>
    </mask>
  </defs>
  
  <!-- 代码窗口/对话气泡 -->
  <g id="code-window" mask="url(#cutout-mask)">
    <!-- 主体气泡 -->
    <path d="M 320 300 Q 240 300 240 380 L 240 600 Q 240 680 320 680 L 320 740 L 380 680 L 620 680 Q 700 680 700 600 L 700 380 Q 700 300 620 300 Z" 
          fill="#e8f4ff" stroke="#0080FF" stroke-width="20" stroke-linecap="round" stroke-linejoin="round"/>
    
    <!-- 顶部装饰线 -->
    <line x1="280" y1="370" x2="660" y2="370" stroke="#D0E8FF" stroke-width="10" stroke-linecap="round"/>
    
    <!-- 窗口控制按钮 -->
    <circle cx="295" cy="335" r="11" fill="#A855F7"/>
    <circle cx="333" cy="335" r="11" fill="#FB923C"/>
    <circle cx="371" cy="335" r="11" fill="#22D3EE"/>
    
    <!-- 代码标签 <> -->
    <g id="code-tag">
      <!-- < -->
      <path d="M 330 420 L 295 450 L 330 480" stroke="#0080FF" stroke-width="16" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
      <!-- / -->
      <line x1="360" y1="490" x2="390" y2="410" stroke="#0080FF" stroke-width="16" stroke-linecap="round"/>
      <!-- > -->
      <path d="M 410 420 L 445 450 L 410 480" stroke="#0080FF" stroke-width="16" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
    </g>
    
    <!-- 代码行 -->
    <line x1="290" y1="535" x2="430" y2="535" stroke="#B8D4F1" stroke-width="14" stroke-linecap="round"/>
    <line x1="290" y1="570" x2="375" y2="570" stroke="#B8D4F1" stroke-width="14" stroke-linecap="round"/>
    <line x1="290" y1="605" x2="410" y2="605" stroke="#B8D4F1" stroke-width="14" stroke-linecap="round"/>
  </g>
  
  <!-- AI 笑脸 -->
  <g id="ai-face">
    <!-- 脸部圆形 -->
    <circle cx="630" cy="560" r="155" fill="#e8f4ff"/>
    <circle cx="630" cy="560" r="155" fill="none" stroke="#0080FF" stroke-width="20"/>
    
    <!-- 眼睛 (竖椭圆) - 按照参考比例缩放 -->
    <!-- 缩放比例：155/12 = 12.917 -->
    <!-- 左眼：中心-4*12.917=-51.67, 中心-2.67*12.917=-34.49 -->
    <ellipse cx="578.33" cy="525.51" rx="21.04" ry="33.83" fill="#2979ff"/>
    <!-- 右眼：中心+4*12.917=+51.67, 中心-2.67*12.917=-34.49 -->
    <ellipse cx="681.67" cy="525.51" rx="21.04" ry="33.83" fill="#2979ff"/>
    
    <!-- 嘴巴 (可选，可以不加) -->
    <!-- <path d="M 550 560 Q 600 590 650 560" stroke="#0080FF" stroke-width="12" stroke-linecap="round" fill="none"/> -->
  </g>
  
</svg>`
  const EDITOR_ICON_URL = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(EDITOR_ICON_SVG)

  function translate(key) {
    const lang = (context && typeof context.locale === 'string' && context.locale) || navigator.language || ''
    return lang.toLowerCase().startsWith('zh') ? LABELS[key].zh : LABELS[key].en
  }

  function readServiceSnapshot(name) {
    const service = clientCtx && typeof clientCtx.get === 'function' ? clientCtx.get(name) : undefined
    return service && service.list && typeof service.list.getSnapshot === 'function' ? service.list.getSnapshot() : undefined
  }

  function currentWorkingDirectory() {
    try {
      const sessionList = readServiceSnapshot('sessions')
      const rows = sessionList && sessionList.byId ? Object.values(sessionList.byId) : []
      const current = rows.find(row => row && row.retainedBy && (row.retainedBy.mainView ?? 0) > 0)
      if (current && typeof current.cwd === 'string' && current.cwd.length > 0) return current.cwd
      if (current && current.id) {
        const workspaceList = readServiceSnapshot('workspaces')
        const items = workspaceList && Array.isArray(workspaceList.items) ? workspaceList.items : []
        const owner = items.find(item => item && Array.isArray(item.sessionIds) && item.sessionIds.includes(current.id))
        if (owner && typeof owner.path === 'string' && owner.path.length > 0) return owner.path
      }
      if (context && Array.isArray(context.workspaceFolders) && typeof context.workspaceFolders[0] === 'string' && context.workspaceFolders[0].length > 0) {
        return context.workspaceFolders[0]
      }
    } catch (_error) { /* dsh services may not be ready yet */ }
    return undefined
  }

  function safeBridge() {
    try {
      bridge = window.tscodeAgent
      if (!bridge || bridge.protocolVersion !== 1) return undefined
      return bridge
    } catch (_error) {
      return undefined
    }
  }

  function pathOf(button) {
    const title = button.getAttribute('title')
    if (typeof title === 'string' && title.length > 0 && title.length <= 4096) return title.trim()
    const text = (button.textContent ?? '').trim()
    return text.length > 0 && text.length <= 4096 ? text : ''
  }

  function fileLinkButtonOf(node) {
    if (!node || typeof node.closest !== 'function') return null
    const button = node.closest('button')
    if (!button) return null
    const className = button.getAttribute('class') ?? ''
    return /(^|\s)_?fileLink_?\w*/.test(className) ? button : null
  }

  function onClick(event) {
    if (!bridge || event.defaultPrevented || event.button !== 0) return
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    const button = fileLinkButtonOf(event.target)
    if (!button) return
    const path = pathOf(button)
    if (path === '') return
    event.preventDefault()
    Promise.resolve(bridge.openFile({ path })).catch(() => undefined)
  }

  function normalizeDirectory(path) {
    return typeof path === 'string' ? path.replace(/\\/g, '/').replace(/\/+$/, '') : ''
  }

  function currentSessionCwd() {
    try {
      const sessionList = readServiceSnapshot('sessions')
      const rows = sessionList && sessionList.byId ? Object.values(sessionList.byId) : []
      const current = rows.find(row => row && row.retainedBy && (row.retainedBy.mainView ?? 0) > 0)
      return current && typeof current.cwd === 'string' && current.cwd.length > 0 ? current.cwd : undefined
    } catch (_error) {
      return undefined
    }
  }

  function enforceWorkspaceSelection(workspace) {
    if (workspaceSelectionTimer) {
      clearTimeout(workspaceSelectionTimer)
      workspaceSelectionTimer = undefined
    }
    const token = ++workspaceSelectionToken
    const startedAt = Date.now()
    const targetPath = normalizeDirectory(workspace.path)
    const attemptOpen = function () {
      if (token !== workspaceSelectionToken) return
      const currentCwd = currentSessionCwd()
      const matched = Boolean(currentCwd && normalizeDirectory(currentCwd) === targetPath)
      const elapsed = Date.now() - startedAt
      if (!matched) {
        const uiWorkspace = clientCtx && typeof clientCtx.get === 'function' ? clientCtx.get('uiWorkspace') : undefined
        if (uiWorkspace && typeof uiWorkspace.openWorkspace === 'function') {
          Promise.resolve(uiWorkspace.openWorkspace(workspace.workspaceId)).catch(function () { /* workspace is still registered */ })
        }
      }
      // Keep watching briefly: the dsh UI may restore its previous selection
      // after our first openWorkspace call, which would override the target.
      if (elapsed < 6000 && (!matched || elapsed < 3000)) {
        workspaceSelectionTimer = setTimeout(attemptOpen, 300)
      } else {
        workspaceSelectionTimer = undefined
      }
    }
    attemptOpen()
  }

  function ensureDshWorkspace(attempt = 0) {
    const target = context && Array.isArray(context.workspaceFolders) && typeof context.workspaceFolders[0] === 'string' && context.workspaceFolders[0].length > 0
      ? context.workspaceFolders[0]
      : undefined
    if (!target) return
    if (ensuredWorkspacePath && normalizeDirectory(ensuredWorkspacePath) === normalizeDirectory(target)) return
    if (ensureWorkspaceInFlight) return
    const workspaces = clientCtx && typeof clientCtx.get === 'function' ? clientCtx.get('workspaces') : undefined
    if (!workspaces || typeof workspaces.create !== 'function') {
      if (attempt < 20 && !ensureWorkspaceTimer) {
        ensureWorkspaceTimer = setTimeout(function () {
          ensureWorkspaceTimer = undefined
          ensureDshWorkspace(attempt + 1)
        }, 250)
      }
      return
    }
    ensureWorkspaceInFlight = true
    Promise.resolve(workspaces.create({ path: target })).then(function (workspace) {
      ensuredWorkspacePath = target
      if (!workspace || typeof workspace.path !== 'string' || typeof workspace.workspaceId !== 'string') return
      enforceWorkspaceSelection(workspace)
    }).catch(function () {
      if (attempt < 5 && !ensureWorkspaceTimer) {
        ensureWorkspaceTimer = setTimeout(function () {
          ensureWorkspaceTimer = undefined
          ensureDshWorkspace(attempt + 1)
        }, 500)
      }
    }).finally(function () {
      ensureWorkspaceInFlight = false
      const latest = context && Array.isArray(context.workspaceFolders) && typeof context.workspaceFolders[0] === 'string' ? context.workspaceFolders[0] : undefined
      if (latest && (!ensuredWorkspacePath || normalizeDirectory(latest) !== normalizeDirectory(ensuredWorkspacePath))) {
        ensureDshWorkspace()
      }
    })
  }

  function publish(next) {
    context = next
    try {
      window.dispatchEvent(new CustomEvent(CONTEXT_EVENT, { detail: next }))
    } catch (_error) { /* old runtimes */ }
    if (next && typeof next.theme === 'string') {
      document.documentElement.setAttribute('data-tscode-theme', next.theme)
    }
    ensureDshWorkspace()
  }

  function arm() {
    document.addEventListener('click', onClick, true)
    const activeBridge = safeBridge()
    if (!activeBridge) return
    disposers.push(activeBridge.onContextChanged(publish))
    disposers.push(activeBridge.onThemeChanged(function (dark) {
      document.documentElement.setAttribute('data-tscode-theme', dark ? 'dark' : 'light')
    }))
    Promise.resolve(activeBridge.getContext()).then(publish, function () { /* Host may still be starting */ })
  }

  function disarm() {
    ensureWorkspaceTimer = undefined
    if (workspaceSelectionTimer) {
      clearTimeout(workspaceSelectionTimer)
      workspaceSelectionTimer = undefined
    }
    workspaceSelectionToken++
    document.removeEventListener('click', onClick, true)
    for (const dispose of disposers) {
      try { dispose() } catch (_error) { /* already gone */ }
    }
    disposers = []
  }

  const STYLE_TEXT = `
.tscode-switch-to-ide-button{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;gap:0;height:24px;min-width:24px;padding:0 4px;border:.5px solid var(--dsw-alias-border-l4, rgba(128,128,128,.35));border-radius:var(--dsw-radius-sm, 6px);background:transparent;color:var(--dsw-alias-label-primary, inherit);font-family:var(--dsw-font-family, inherit);font-size:11px;font-weight:500;line-height:16px;white-space:nowrap;cursor:pointer;overflow:hidden;transition:padding .15s ease,gap .15s ease,background .12s ease}
.tscode-switch-to-ide-button:hover:not(:disabled),.tscode-switch-to-ide-button:focus-visible:not(:disabled){gap:5px;padding:0 8px;background:var(--dsw-alias-interactive-bg-hover, rgba(128,128,128,.12))}
.tscode-switch-to-ide-button:focus-visible{outline:2px solid var(--dsw-alias-brand-primary, #4d6bfe);outline-offset:2px}
.tscode-switch-to-ide-button:disabled{opacity:.55;cursor:default}
.tscode-switch-to-ide-icon{flex:none;display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px}
.tscode-switch-to-ide-icon-img{width:16px;height:16px;object-fit:contain;display:block}
.tscode-switch-to-ide-label{display:inline-block;max-width:0;opacity:0;overflow:hidden;white-space:nowrap;transition:max-width .18s ease,opacity .12s ease}
.tscode-switch-to-ide-button:hover .tscode-switch-to-ide-label,.tscode-switch-to-ide-button:focus-visible .tscode-switch-to-ide-label{max-width:140px;opacity:1}
.tscode-switch-to-ide-overlay{position:fixed;top:8px;right:44px;z-index:40;display:flex;align-items:center;pointer-events:auto;-webkit-app-region:no-drag}
html:not(:has([data-slot="main.conversation"])) .tscode-switch-to-ide-overlay{display:none}
html:has([data-slot="conversation.session.header.utilities"]) .tscode-switch-to-ide-overlay{display:none}
`

  const SwitchToIdeButton = function SwitchToIdeButton() {
    const [busy, setBusy] = React.useState(false)
    const onSwitch = React.useCallback(function () {
      const activeBridge = safeBridge()
      if (!activeBridge || typeof activeBridge.switchToIde !== 'function' || busy) return
      setBusy(true)
      Promise.resolve(activeBridge.switchToIde(currentWorkingDirectory())).catch(function () { /* keep the current window usable */ }).finally(function () { setBusy(false) })
    }, [busy])
    const label = translate('switchToIde')
    return h('button', {
      type: 'button',
      className: 'tscode-switch-to-ide-button',
      'aria-label': label,
      disabled: busy,
      onClick: onSwitch,
    },
      h('span', { className: 'tscode-switch-to-ide-icon', 'aria-hidden': 'true' },
        h('img', { className: 'tscode-switch-to-ide-icon-img', src: EDITOR_ICON_URL, alt: '', draggable: false })
      ),
      h('span', { className: 'tscode-switch-to-ide-label' }, label)
    )
  }

  const SwitchToIdeOverlay = function SwitchToIdeOverlay() {
    return h('div', { className: 'tscode-switch-to-ide-overlay' }, h(SwitchToIdeButton))
  }

  function apply(ctx) {
    clientCtx = ctx
    if (ctx && typeof ctx.effect === 'function') {
      ctx.effect(function () { arm(); return disarm })
    } else {
      arm()
    }
    if (safeBridge() && ctx && typeof ctx.effect === 'function' && ctx.slots && typeof ctx.slots.inject === 'function') {
      ctx.effect(function () {
        const style = document.createElement('style')
        style.dataset.plugin = 'dsh-client-tscode'
        style.dataset.tscode = 'switch-to-ide'
        style.textContent = STYLE_TEXT
        document.head.appendChild(style)
        return function () { style.remove() }
      }, 'dsh-client-tscode: switch-to-ide styles')
      ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register({
        name: 'conversation.session.header.utilities',
        id: 'tscode-switch-to-ide',
        order: -20,
        label: function () { return translate('switchToIde') },
      }, SwitchToIdeButton))
      ctx.slots.inject('shell.overlay', () => ctx.slots.register({
        name: 'shell.overlay',
        id: 'tscode-switch-to-ide-overlay',
        order: 100,
        label: function () { return translate('switchToIde') },
      }, SwitchToIdeOverlay))
    }
    window.__dshTscodeBridge = {
      version: PLUGIN_VERSION,
      available: function () { return Boolean(bridge) },
      context: function () { return context },
      switchToIde: function () {
        const activeBridge = safeBridge()
        return activeBridge && typeof activeBridge.switchToIde === 'function'
          ? activeBridge.switchToIde(currentWorkingDirectory())
          : Promise.resolve(false)
      }
    }
  }

  exports.apply = apply
  exports.inject = ['slots']
  return module.exports
} })
