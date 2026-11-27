'use strict'

const { WebContentsView } = require('electron')

function previewUrl(value) {
  let url
  try { url = new URL(String(value || '')) } catch { return '' }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return ''
  if (url.username || url.password) return ''
  return url.href
}

function createWebPreview({ getMainWindow, openExternalUrl }) {
  let view = null
  let currentUrl = ''

  function detach() {
    const win = getMainWindow?.()
    if (view && win && !win.isDestroyed?.()) {
      try { win.contentView.removeChildView(view) } catch { /* already detached */ }
    }
    if (view && !view.webContents.isDestroyed()) view.webContents.close()
    view = null
    currentUrl = ''
  }

  function ensure(win) {
    if (view && !view.webContents.isDestroyed()) return view
    view = new WebContentsView({
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
      },
    })
    view.webContents.setWindowOpenHandler(({ url }) => {
      const allowed = previewUrl(url)
      if (allowed) openExternalUrl?.(allowed)
      return { action: 'deny' }
    })
    view.webContents.on('will-navigate', (event, url) => {
      if (!previewUrl(url)) event.preventDefault()
    })
    win.contentView.addChildView(view)
    return view
  }

  function boundsOf(input, win) {
    const x = Math.round(Number(input?.x))
    const y = Math.round(Number(input?.y))
    const width = Math.round(Number(input?.width))
    const height = Math.round(Number(input?.height))
    if (![x, y, width, height].every(Number.isFinite)) return null
    if (width < 40 || height < 40) return null
    const [contentWidth, contentHeight] = win.getContentSize()
    if (x < 0 || y < 0 || x > contentWidth - 40 || y > contentHeight - 40) return null
    return {
      x,
      y,
      width: Math.min(width, contentWidth - x),
      height: Math.min(height, contentHeight - y),
    }
  }

  return {
    show(input = {}) {
      const win = getMainWindow?.()
      if (!win || win.isDestroyed?.()) return false
      const url = previewUrl(input.url)
      const bounds = boundsOf(input.bounds, win)
      if (!url || !bounds) return false
      const guest = ensure(win)
      guest.setBounds(bounds)
      if (currentUrl !== url) {
        currentUrl = url
        void guest.webContents.loadURL(url)
      }
      return true
    },
    hide() {
      detach()
      return true
    },
  }
}

module.exports = { createWebPreview, previewUrl }
