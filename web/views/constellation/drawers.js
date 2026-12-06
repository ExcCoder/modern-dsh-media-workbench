import { fileUrl } from '../../lib/api.js'
import { esc } from '../../lib/dom.js'
import { icon } from '../../lib/icons.js'
import { app, t } from '../../lib/state.js'
import { NODE_TYPES, STYLES } from '../constellation-model.js'

/**
 * 左侧极简功能轨 + 可固定/浮动抽屉（节点列表、本机作品库、风格墙、添加节点与蓝图）
 */
export function createDrawerController({
  railEl,
  drawerEl,
  benchEl,
  getGraph,
  getSelected,
  onFocusNode,
  onSelectEdgeOrNode,
  onAddNodeCenter,
  onInsertAsset,
  onApplyTemplate,
  onUseBlueprint,
  onApplyStyle,
  onOpenShortcuts,
}) {
  let activeKey = ''
  let pinned = false
  let outlineSearch = ''
  let libTab = 'images'

  const TITLES = {
    outline: () => t('节点列表', 'Nodes'),
    library: () => t('作品库', 'Library'),
    presets: () => t('风格预设', 'Styles'),
    add: () => t('节点与蓝图', 'Add & Blueprints'),
  }

  function syncRail() {
    railEl.querySelectorAll('[data-drawer]').forEach(btn => {
      btn.classList.toggle('is-on', btn.dataset.drawer === activeKey)
    })
    benchEl.classList.toggle('is-drawer-pinned', pinned && Boolean(activeKey))
    drawerEl.hidden = !activeKey
  }

  function open(key) {
    if (activeKey === key && !pinned) {
      activeKey = ''
    } else {
      activeKey = key
    }
    syncRail()
    render()
  }

  function close() {
    if (pinned) return
    activeKey = ''
    syncRail()
  }

  function render() {
    if (!activeKey) return
    const graph = getGraph()
    const title = TITLES[activeKey]?.() ?? ''
    drawerEl.innerHTML = `
      <div class="cd-head">
        <strong>${esc(title)}</strong>
        <div class="cd-head-acts">
          <button type="button" class="icon-btn ${pinned ? 'is-on' : ''}" data-pin title="${esc(t('固定侧栏', 'Pin panel'))}">${icon('pin', 14)}</button>
          <button type="button" class="icon-btn" data-close title="${esc(t('关闭', 'Close'))}">${icon('x', 14)}</button>
        </div>
      </div>
      <div class="cd-body" id="cd-body">${renderBody(activeKey, graph)}</div>`

    drawerEl.querySelector('[data-pin]').addEventListener('click', () => {
      pinned = !pinned
      syncRail()
      render()
    })
    drawerEl.querySelector('[data-close]').addEventListener('click', () => {
      pinned = false
      activeKey = ''
      syncRail()
    })
    bindBody(activeKey)
  }

  function renderBody(key, graph) {
    if (key === 'outline') {
      const nodes = graph?.nodes ?? []
      if (!nodes.length) return `<p class="cd-empty">${esc(t('画布暂无节点，双击画布或点左侧「+ 节点」开始。', 'No nodes yet.'))}</p>`
      const q = outlineSearch.trim().toLowerCase()
      const filtered = q
        ? nodes.filter(n => (n.title || NODE_TYPES[n.type]?.label || '').toLowerCase().includes(q) || n.type.includes(q))
        : nodes
      const sel = getSelected()
      return `
        <div class="cd-search">
          ${icon('search', 13)}
          <input type="text" id="cd-outline-search" value="${esc(outlineSearch)}" placeholder="${esc(t('搜索画布节点…', 'Search nodes…'))}">
        </div>
        <div class="cd-list">
          ${filtered.map(n => {
            const def = NODE_TYPES[n.type]
            const label = n.title || def?.label || n.type
            return `<div class="cd-row ${n.id === sel ? 'is-on' : ''}" data-outline-node="${n.id}">
              <span class="cd-ic" style="--c:${def.color}">${icon(def.icon, 14)}</span>
              <span class="cd-row-text"><b>${esc(label)}</b><small>${esc(n.status === 'done' ? t('已完成', 'Done') : n.status === 'running' ? t('运行中', 'Running') : def.hint)}</small></span>
              <button type="button" class="icon-btn cd-fly" data-fly-node="${n.id}" title="${esc(t('定位到画布节点', 'Focus node'))}">${icon('sendPlane', 13)}</button>
            </div>`
          }).join('')}
        </div>`
    }

    if (key === 'library') {
      const images = (app.state?.images ?? []).filter(i => i.file)
      const videos = (app.state?.videos ?? []).filter(v => v.file)
      const docs = app.state?.docs ?? []
      return `
        <div class="cd-tabs">
          <button type="button" class="${libTab === 'images' ? 'is-on' : ''}" data-lib-tab="images">${esc(t('图像', 'Images'))} (${images.length})</button>
          <button type="button" class="${libTab === 'videos' ? 'is-on' : ''}" data-lib-tab="videos">${esc(t('视频', 'Videos'))} (${videos.length})</button>
          <button type="button" class="${libTab === 'docs' ? 'is-on' : ''}" data-lib-tab="docs">${esc(t('文稿', 'Docs'))} (${docs.length})</button>
        </div>
        ${renderLibItems(libTab, { images, videos, docs })}`
    }

    if (key === 'presets') {
      return `
        <p class="cd-tip">${esc(t('选中图像节点后点击下方风格，或直接添加到画布：', 'Click to apply style to selected image node:'))}</p>
        <div class="cd-style-grid">
          ${STYLES.map(style => `<button type="button" class="cd-style-card" data-preset-style="${esc(style)}"><b>${esc(style)}</b><small>${esc(t('一键应用风格', 'Apply style'))}</small></button>`).join('')}
        </div>`
    }

    if (key === 'add') {
      const blueprints = app.state?.blueprints ?? []
      return `
        <span class="cd-sec">${esc(t('基础节点', 'NODES'))}</span>
        <div class="cd-node-grid">
          ${Object.entries(NODE_TYPES).map(([type, def]) => `<button type="button" class="cd-node-item" data-drawer-add="${type}" style="--c:${def.color}">
            <span class="cd-ic">${icon(def.icon, 15)}</span>
            <span><b>${esc(def.label)}</b><small>${esc(def.hint)}</small></span>
          </button>`).join('')}
        </div>
        <span class="cd-sec">${esc(t('官方模板', 'TEMPLATES'))}</span>
        <div class="cd-tpl-list">
          <button type="button" data-drawer-tpl="inspiration"><b>${esc(t('灵感成片', 'Spark to frame'))}</b><small>${esc(t('提示词 → 写作 → 图像', 'Prompt → Write → Image'))}</small></button>
          <button type="button" data-drawer-tpl="card"><b>${esc(t('图文卡片', 'Postcard'))}</b><small>${esc(t('短句 + 极简配图', 'Line + minimal image'))}</small></button>
          <button type="button" data-drawer-tpl="video"><b>${esc(t('短片分镜', 'Short film'))}</b><small>${esc(t('旁白 → 首帧 → 视频', 'Voice → Frame → Video'))}</small></button>
        </div>
        <span class="cd-sec">${esc(t('我的蓝图', 'BLUEPRINTS'))}</span>
        <div class="cd-tpl-list">
          ${blueprints.length
            ? blueprints.slice(0, 8).map(bp => `<button type="button" data-drawer-bp="${bp.id}"><b>${esc(bp.name || t('蓝图', 'Blueprint'))}</b><small>${bp.nodes?.length ?? 0} ${esc(t('个节点', 'nodes'))}</small></button>`).join('')
            : `<p class="cd-empty">${esc(t('暂无蓝图，可在顶部「更多」保存当前星图。', 'No blueprints yet.'))}</p>`}
        </div>`
    }
    return ''
  }

  function renderLibItems(tab, { images, videos, docs }) {
    if (tab === 'images') {
      if (!images.length) return `<p class="cd-empty">${esc(t('生图工作台暂无成品，去生图后可在此直接引用。', 'No generated images yet.'))}</p>`
      return `<div class="cd-media-grid">${images.slice(0, 24).map(img => `
        <button type="button" class="cd-media-card" data-insert-asset="image" data-file="${esc(img.file)}" data-label="${esc((img.prompt || '').slice(0, 30))}" title="${esc(img.prompt || '')}">
          <img src="${fileUrl(img.file)}" alt="" loading="lazy">
          <span>${esc((img.prompt || t('插入画布', 'Insert')).slice(0, 18))}</span>
        </button>`).join('')}</div>`
    }
    if (tab === 'videos') {
      if (!videos.length) return `<p class="cd-empty">${esc(t('视频工作台暂无成品。', 'No videos yet.'))}</p>`
      return `<div class="cd-tpl-list">${videos.slice(0, 12).map(v => `
        <button type="button" data-insert-asset="video" data-file="${esc(v.file)}" data-label="${esc((v.prompt || '').slice(0, 28))}">
          <b>${esc((v.prompt || t('视频作品', 'Video')).slice(0, 22))}</b>
          <small>${v.duration || 5}s · ${esc(t('点击插入画布', 'Click to insert'))}</small>
        </button>`).join('')}</div>`
    }
    if (!docs.length) return `<p class="cd-empty">${esc(t('写作工作台暂无文稿。', 'No documents yet.'))}</p>`
    return `<div class="cd-tpl-list">${docs.slice(0, 12).map(d => `
      <button type="button" data-insert-asset="doc" data-text="${esc(d.content || '')}" data-label="${esc(d.title || '')}">
        <b>${esc(d.title || t('未命名文稿', 'Untitled'))}</b>
        <small>${esc((d.content || '').slice(0, 34))}</small>
      </button>`).join('')}</div>`
  }

  function bindBody(key) {
    if (key === 'outline') {
      const input = drawerEl.querySelector('#cd-outline-search')
      input?.addEventListener('input', () => {
        outlineSearch = input.value
        render()
        const refocused = drawerEl.querySelector('#cd-outline-search')
        if (refocused) {
          refocused.focus()
          refocused.setSelectionRange(outlineSearch.length, outlineSearch.length)
        }
      })
      drawerEl.querySelectorAll('[data-fly-node]').forEach(btn => {
        btn.addEventListener('click', e => {
          e.stopPropagation()
          onFocusNode(btn.dataset.flyNode)
        })
      })
      drawerEl.querySelectorAll('[data-outline-node]').forEach(row => {
        row.addEventListener('click', () => onSelectEdgeOrNode(row.dataset.outlineNode))
      })
    } else if (key === 'library') {
      drawerEl.querySelectorAll('[data-lib-tab]').forEach(btn => {
        btn.addEventListener('click', () => { libTab = btn.dataset.libTab; render() })
      })
      drawerEl.querySelectorAll('[data-insert-asset]').forEach(btn => {
        btn.addEventListener('click', () => {
          onInsertAsset({
            kind: btn.dataset.insertAsset,
            file: btn.dataset.file || '',
            text: btn.dataset.text || '',
            label: btn.dataset.label || '',
          })
          if (!pinned) close()
        })
      })
    } else if (key === 'presets') {
      drawerEl.querySelectorAll('[data-preset-style]').forEach(btn => {
        btn.addEventListener('click', () => onApplyStyle(btn.dataset.presetStyle))
      })
    } else if (key === 'add') {
      drawerEl.querySelectorAll('[data-drawer-add]').forEach(btn => {
        btn.addEventListener('click', () => {
          onAddNodeCenter(btn.dataset.drawerAdd)
          if (!pinned) close()
        })
      })
      drawerEl.querySelectorAll('[data-drawer-tpl]').forEach(btn => {
        btn.addEventListener('click', () => {
          onApplyTemplate(btn.dataset.drawerTpl)
          if (!pinned) close()
        })
      })
      drawerEl.querySelectorAll('[data-drawer-bp]').forEach(btn => {
        btn.addEventListener('click', () => {
          onUseBlueprint(btn.dataset.drawerBp)
          if (!pinned) close()
        })
      })
    }
  }

  railEl.addEventListener('click', event => {
    const btn = event.target.closest('[data-drawer]')
    if (btn) {
      open(btn.dataset.drawer)
      return
    }
    if (event.target.closest('[data-rail-shortcuts]')) {
      onOpenShortcuts()
    }
  })

  return { open, close, render, isOpen: () => Boolean(activeKey) }
}
