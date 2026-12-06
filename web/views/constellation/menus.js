import { esc } from '../../lib/dom.js'
import { icon } from '../../lib/icons.js'
import { app, t } from '../../lib/state.js'
import { DOWNSTREAM_PRESETS, NODE_TYPES } from '../constellation-model.js'

/**
 * 画布上下文浮层菜单管理器：
 * 1) 节点右侧「+」输出端口派生菜单（引用该节点生成）
 * 2) 空白画布双击快速创建菜单
 * 3) 空白画布 / 节点右键菜单
 * 4) 快捷键说明弹窗
 */
export function createMenuController({ canvasEl }) {
  let activeMenu = null

  function close() {
    if (activeMenu) {
      activeMenu.remove()
      activeMenu = null
    }
  }

  function showAt(clientX, clientY, html, bind) {
    close()
    const rect = canvasEl.getBoundingClientRect()
    const el = document.createElement('div')
    el.className = 'cm-popover'
    el.innerHTML = html
    canvasEl.appendChild(el)
    const w = el.offsetWidth || 220
    const h = el.offsetHeight || 260
    const left = Math.max(10, Math.min(clientX - rect.left, rect.width - w - 10))
    const top = Math.max(10, Math.min(clientY - rect.top, rect.height - h - 10))
    el.style.left = `${Math.round(left)}px`
    el.style.top = `${Math.round(top)}px`
    activeMenu = el
    bind?.(el)
  }

  function openPortSpawnMenu({ clientX, clientY, sourceNode, onSpawn }) {
    const items = DOWNSTREAM_PRESETS[sourceNode.type] ?? []
    if (!items.length) return
    const html = `
      <div class="cm-title">${esc(t('引用该节点继续生成', 'Generate from this node'))}</div>
      <div class="cm-items">
        ${items.map((item, idx) => {
          const def = NODE_TYPES[item.type]
          return `<button type="button" class="cm-item" data-spawn-idx="${idx}" style="--c:${def.color}">
            <span class="cm-ic">${icon(def.icon, 14)}</span>
            <span class="cm-copy"><b>${esc(def.label)}</b><small>${esc(item.desc)}</small></span>
          </button>`
        }).join('')}
      </div>`
    showAt(clientX, clientY, html, el => {
      el.querySelectorAll('[data-spawn-idx]').forEach(btn => {
        btn.addEventListener('click', () => {
          const item = items[Number(btn.dataset.spawnIdx)]
          close()
          if (item) onSpawn(item)
        })
      })
    })
  }

  function openDoubleClickMenu({ clientX, clientY, worldPoint, onAddNode, onOpenLibrary }) {
    const html = `
      <div class="cm-search-box">${icon('search', 13)}<input type="text" class="cm-search" placeholder="${esc(t('搜索节点类型…', 'Search node…'))}"></div>
      <div class="cm-title">${esc(t('在此处创建节点', 'Add node here'))}</div>
      <div class="cm-items">
        ${Object.entries(NODE_TYPES).map(([type, def]) => `
          <button type="button" class="cm-item" data-add-type="${type}" data-label="${esc(def.label)}" style="--c:${def.color}">
            <span class="cm-ic">${icon(def.icon, 14)}</span>
            <span class="cm-copy"><b>${esc(def.label)}</b><small>${esc(def.hint)}</small></span>
          </button>`).join('')}
      </div>
      <div class="cm-sep"></div>
      <button type="button" class="cm-item" data-open-lib>
        <span class="cm-ic">${icon('folder', 14)}</span>
        <span class="cm-copy"><b>${esc(t('从作品库插入', 'Insert from library'))}</b></span>
      </button>`
    showAt(clientX, clientY, html, el => {
      const search = el.querySelector('.cm-search')
      search?.focus()
      search?.addEventListener('input', () => {
        const q = search.value.trim().toLowerCase()
        el.querySelectorAll('[data-add-type]').forEach(btn => {
          const match = !q || btn.dataset.label.toLowerCase().includes(q) || btn.dataset.addType.includes(q)
          btn.hidden = !match
        })
      })
      el.querySelectorAll('[data-add-type]').forEach(btn => {
        btn.addEventListener('click', () => {
          const type = btn.dataset.addType
          close()
          onAddNode(type, worldPoint.x, worldPoint.y)
        })
      })
      el.querySelector('[data-open-lib]')?.addEventListener('click', () => {
        close()
        onOpenLibrary()
      })
    })
  }

  function openCanvasContextMenu({ clientX, clientY, worldPoint, canPaste, canUndo, canRedo, onAction }) {
    const html = `
      <div class="cm-items">
        <button type="button" class="cm-item" data-act="add-menu">${icon('plus', 14)}<span>${esc(t('添加节点', 'Add node'))}</span></button>
        <button type="button" class="cm-item" data-act="paste" ${canPaste ? '' : 'disabled'}>${icon('copy', 14)}<span>${esc(t('粘贴节点', 'Paste'))}</span><em>Ctrl+V</em></button>
        <div class="cm-sep"></div>
        <button type="button" class="cm-item" data-act="layout">${icon('layout', 14)}<span>${esc(t('整理画布', 'Auto layout'))}</span><em>Alt+Shift+F</em></button>
        <button type="button" class="cm-item" data-act="fit">${icon('fit', 14)}<span>${esc(t('适应画布', 'Fit view'))}</span><em>Ctrl+0</em></button>
        <div class="cm-sep"></div>
        <button type="button" class="cm-item" data-act="undo" ${canUndo ? '' : 'disabled'}>${icon('undo', 14)}<span>${esc(t('撤销', 'Undo'))}</span><em>Ctrl+Z</em></button>
        <button type="button" class="cm-item" data-act="redo" ${canRedo ? '' : 'disabled'}>${icon('redo', 14)}<span>${esc(t('重做', 'Redo'))}</span><em>Ctrl+Shift+Z</em></button>
      </div>`
    showAt(clientX, clientY, html, el => {
      el.querySelectorAll('[data-act]').forEach(btn => {
        btn.addEventListener('click', () => {
          const act = btn.dataset.act
          close()
          onAction(act, { clientX, clientY, worldPoint })
        })
      })
    })
  }

  function openNodeContextMenu({ clientX, clientY, node, selectionCount, inGroup, onAction }) {
    const canSave = node.output?.kind === 'image' && node.output?.file
    const html = `
      <div class="cm-items">
        <button type="button" class="cm-item" data-act="run-here">${icon('play', 14)}<span>${esc(t('运行到这里', 'Run to here'))}</span></button>
        ${node.type !== 'prompt' && node.type !== 'note' ? `<button type="button" class="cm-item" data-act="run-only">${icon('refresh', 14)}<span>${esc(t('仅重跑此节点', 'Rerun only this'))}</span></button>` : ''}
        ${canSave ? `<button type="button" class="cm-item" data-act="save-asset">${icon('download', 14)}<span>${esc(t('查看 / 保存产物', 'View / Save'))}</span></button>` : ''}
        <div class="cm-sep"></div>
        <button type="button" class="cm-item" data-act="copy">${icon('copy', 14)}<span>${esc(t('复制', 'Copy'))}</span><em>Ctrl+C</em></button>
        <button type="button" class="cm-item" data-act="duplicate">${icon('duplicate', 14)}<span>${esc(t('创建副本', 'Duplicate'))}</span><em>Ctrl+D</em></button>
        ${selectionCount >= 2 ? `<button type="button" class="cm-item" data-act="group">${icon('group', 14)}<span>${esc(t('框选成组', 'Group selection'))}</span><em>Ctrl+G</em></button>` : ''}
        ${inGroup ? `<button type="button" class="cm-item" data-act="ungroup">${icon('group', 14)}<span>${esc(t('移出分组', 'Ungroup'))}</span></button>` : ''}
        <div class="cm-sep"></div>
        <button type="button" class="cm-item danger-quiet" data-act="delete">${icon('trash', 14)}<span>${esc(t('删除节点', 'Delete'))}</span><em>Del</em></button>
      </div>`
    showAt(clientX, clientY, html, el => {
      el.querySelectorAll('[data-act]').forEach(btn => {
        btn.addEventListener('click', () => {
          const act = btn.dataset.act
          close()
          onAction(act)
        })
      })
    })
  }

  function openShortcutsModal() {
    const layer = document.createElement('div')
    layer.className = 'shortcut-modal'
    const groups = [
      {
        title: t('创作与节点', 'Creation'),
        rows: [
          [t('双击空白画布', 'Double-click canvas'), t('快捷创建节点菜单', 'Quick add menu')],
          [t('点击节点右侧 +', 'Click right + port'), t('引用并派生下游节点', 'Spawn connected node')],
          ['Ctrl / Cmd + D', t('创建节点副本', 'Duplicate node')],
          ['Ctrl / Cmd + G', t('框选多节点成组', 'Group selected nodes')],
          ['Ctrl / Cmd + Enter', t('运行整张星图', 'Run graph')],
        ],
      },
      {
        title: t('画布与导航', 'Canvas'),
        rows: [
          ['V / H', t('切换选择 / 抓手模式', 'Select / Hand tool')],
          ['Space + ' + t('拖拽', 'Drag'), t('临时抓手平移画布', 'Temporary pan')],
          ['Alt + Shift + F', t('一键整理拓扑布局', 'Auto-layout DAG')],
          ['Ctrl / Cmd + 0 / F', t('适应画布居中', 'Fit view')],
          ['Ctrl + Z / Shift + Z', t('撤销 / 重做', 'Undo / Redo')],
          ['Delete / Backspace', t('删除选中节点或连线', 'Delete selection')],
        ],
      },
    ]
    layer.innerHTML = `
      <div class="shortcut-head">
        <h3>${esc(t('星图快捷键', 'Canvas Shortcuts'))}</h3>
        <button type="button" class="icon-btn" data-close>${icon('x', 16)}</button>
      </div>
      <div class="shortcut-grid">
        ${groups.map(g => `<div class="shortcut-col">
          <h4>${esc(g.title)}</h4>
          ${g.rows.map(([k, v]) => `<div class="shortcut-row"><span>${esc(v)}</span><kbd>${esc(k)}</kbd></div>`).join('')}
        </div>`).join('')}
      </div>`
    const closeLayer = app.showLayer(layer, { className: 'layer-shortcuts' })
    layer.querySelector('[data-close]').addEventListener('click', closeLayer)
  }

  return {
    close,
    isOpen: () => Boolean(activeMenu),
    openPortSpawnMenu,
    openDoubleClickMenu,
    openCanvasContextMenu,
    openNodeContextMenu,
    openShortcutsModal,
  }
}
