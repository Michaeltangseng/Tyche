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
  const pages = new Map()

  function detach(view, win) {
    if (!view || !win || win.isDestroyed?.()) return
    try { win.contentView.removeChildView(view) } catch { /* already detached */ }
  }

  function destroyPage(id, win) {
    const page = pages.get(id)
    if (!page) return
    detach(page.view, win || getMainWindow?.())
    if (page.view && !page.view.webContents.isDestroyed()) page.view.webContents.close()
    pages.delete(id)
  }

  function attached(view, win) {
    return (win.contentView.children || []).includes(view)
  }

  function ensure(id, win) {
    const existing = pages.get(id)
    if (existing && !existing.view.webContents.isDestroyed()) return existing
    const view = new WebContentsView({
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
      },
    })
    view.setBackgroundColor('#00000000')
    view.webContents.setWindowOpenHandler(({ url }) => {
      const allowed = previewUrl(url)
      if (allowed) openExternalUrl?.(allowed)
      return { action: 'deny' }
    })
    view.webContents.on('will-navigate', (event, url) => {
      if (!previewUrl(url)) event.preventDefault()
    })
    const page = { view, url: '' }
    pages.set(id, page)
    return page
  }

  function boundsOf(input, win) {
    const x = Math.round(Number(input?.x))
    const y = Math.round(Number(input?.y))
    const width = Math.round(Number(input?.width))
    const height = Math.round(Number(input?.height))
    if (![x, y, width, height].every(Number.isFinite)) return null
    if (width < 40 || height < 40) return null
    const [contentWidth, contentHeight] = win.getContentSize()
    let left = x
    let top = y
    // Keep the full box when the right or bottom edge sits past the window,
    // instead of clipping it and leaving a gap on the opposite side.
    if (left + width > contentWidth) left = Math.max(0, contentWidth - width)
    if (top + height > contentHeight) top = Math.max(0, contentHeight - height)
    if (left < 0 || top < 0 || left > contentWidth - 40 || top > contentHeight - 40) return null
    return {
      x: left,
      y: top,
      width: Math.min(width, contentWidth - left),
      height: Math.min(height, contentHeight - top),
    }
  }

  return {
    show(input = {}) {
      const win = getMainWindow?.()
      if (!win || win.isDestroyed?.()) return false
      const id = String(input.id || 'default')
      const url = previewUrl(input.url)
      const bounds = boundsOf(input.bounds, win)
      if (!url || !bounds) return false
      for (const [otherId, page] of pages) {
        if (otherId !== id) detach(page.view, win)
      }
      const page = ensure(id, win)
      if (!attached(page.view, win)) win.contentView.addChildView(page.view)
      page.view.setBounds(bounds)
      if (page.url !== url || input.reload === true) {
        page.url = url
        void page.view.webContents.loadURL(url)
      }
      return true
    },
    hide() {
      const win = getMainWindow?.()
      for (const page of pages.values()) detach(page.view, win)
      return true
    },
    close(input = {}) {
      const id = String(input?.id || '')
      if (!id) return false
      destroyPage(id, getMainWindow?.())
      return true
    },
    destroy() {
      const win = getMainWindow?.()
      for (const id of [...pages.keys()]) destroyPage(id, win)
      return true
    },
  }
}

module.exports = { createWebPreview, previewUrl }
