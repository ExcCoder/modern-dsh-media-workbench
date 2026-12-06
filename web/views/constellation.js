import { api, fileUrl } from '../lib/api.js'
import { $, clamp, debounce, downloadJson, esc, fmtTime } from '../lib/dom.js'
import { icon } from '../lib/icons.js'
import { app, t } from '../lib/state.js'
import { computeAutoLayout, NODE_TYPES, nodeWidth, PORT_LABEL } from './constellation-model.js'
import { positionAttachedDrawer, renderAttachedDrawer } from './constellation/attached-drawer.js'
import { createDrawerController } from './constellation/drawers.js'
import { createMenuController } from './constellation/menus.js'
import { createAgentDock } from './constellation/agent-dock.js'

const PORT_TOP = 64
const PORT_GAP = 28

export function mount(root) {
  const graphs = () => app.state?.graphs ?? []
  let graph = null
  let selectedIds = new Set()
  let selectedEdge = null
  let clipboardNode = null
  let transform = { x: 60, y: 40, k: 1 }
  let toolMode = 'select' // 'select' | 'hand'
  let spaceHeld = false
  let hideEdges = false
  let dirty = false
  let drag = null
  let pan = null
  let connect = null
  let marquee = null
  let undoStack = []
  let redoStack = []
  let mounted = true
  let runTimer = null

  root.innerHTML = `
    <section class="bench bench-graph" id="bench-graph">
      <header class="graph-toolbar">
        <div class="graph-id">
          <details class="menu graph-switch" id="graph-switch">
            <summary class="icon-btn" title="${esc(t('全部星图', 'All star maps'))}">${icon('layers', 15)}</summary>
            <div class="menu-panel menu-graphs" id="graph-menu"></div>
          </details>
          <input id="graph-name" class="graph-name" maxlength="40" aria-label="${esc(t('星图名称', 'Graph name'))}">
          <div class="graph-tabs" id="graph-tabs" role="tablist"></div>
          <button type="button" class="icon-btn graph-tab-new" id="new-graph-btn" title="${esc(t('新建空白画布', 'New canvas'))}">${icon('plus', 14)}</button>
        </div>
        <div class="graph-actions">
          <span class="graph-status" id="graph-status"></span>
          <button type="button" class="btn btn-small btn-primary" id="run">${icon('play', 12)}<span>${esc(t('运行整图', 'Run all'))}</span></button>
          <button type="button" class="btn btn-small btn-ghost" id="stop" hidden>${icon('stop', 12)}<span>${esc(t('停止', 'Stop'))}</span></button>
          <span class="tool-sep"></span>
          <button type="button" class="icon-btn" id="undo" title="${esc(t('撤销 (Ctrl+Z)', 'Undo'))}">${icon('undo', 15)}</button>
          <button type="button" class="icon-btn" id="redo" title="${esc(t('重做 (Ctrl+Shift+Z)', 'Redo'))}">${icon('redo', 15)}</button>
          <details class="menu" id="more-menu">
            <summary class="icon-btn" title="${esc(t('蓝图与更多', 'Blueprints & more'))}">${icon('more', 16)}</summary>
            <div class="menu-panel">
              <button type="button" data-menu="new">${icon('plus', 14)}${esc(t('新建空白星图', 'New blank graph'))}</button>
              <button type="button" data-menu="save-blueprint">${icon('layers', 14)}${esc(t('保存为蓝图', 'Save as blueprint'))}</button>
              <span class="menu-label">${esc(t('我的蓝图', 'MY BLUEPRINTS'))}</span>
              <div id="blueprint-list" class="menu-blueprints"></div>
              <div class="menu-sep"></div>
              <button type="button" data-menu="import">${icon('upload', 14)}${esc(t('导入 JSON', 'Import JSON'))}</button>
              <button type="button" data-menu="export">${icon('download', 14)}${esc(t('导出 JSON', 'Export JSON'))}</button>
              <div class="menu-sep"></div>
              <button type="button" data-menu="delete" class="danger-quiet">${icon('trash', 14)}${esc(t('删除这张星图', 'Delete graph'))}</button>
            </div>
          </details>
        </div>
      </header>

      <div class="canvas-workspace">
        <nav class="canvas-rail" id="canvas-rail" aria-label="${esc(t('星图功能菜单', 'Canvas menu'))}">
          <button type="button" class="cr-btn" data-drawer="outline" title="${esc(t('节点列表', 'Node list'))}">${icon('layers', 16)}<span>${esc(t('列表', 'Nodes'))}</span></button>
          <button type="button" class="cr-btn" data-drawer="library" title="${esc(t('作品库素材', 'Library'))}">${icon('folder', 16)}<span>${esc(t('作品库', 'Assets'))}</span></button>
          <button type="button" class="cr-btn" data-drawer="presets" title="${esc(t('风格预设墙', 'Style presets'))}">${icon('palette', 16)}<span>${esc(t('风格', 'Styles'))}</span></button>
          <div class="cr-sep"></div>
          <button type="button" class="cr-btn" data-drawer="add" title="${esc(t('添加节点与模板', 'Add nodes'))}">${icon('plus', 16)}<span>${esc(t('节点', 'Add'))}</span></button>
          <div class="cr-foot">
            <button type="button" class="cr-btn" data-rail-shortcuts title="${esc(t('快捷键', 'Shortcuts'))}">${icon('keyboard', 16)}<span>${esc(t('快捷键', 'Keys'))}</span></button>
          </div>
        </nav>

        <aside class="canvas-drawer" id="canvas-drawer" hidden></aside>

        <div class="graph-canvas" id="canvas">
          <div class="world" id="world">
            <div class="group-layer" id="groups"></div>
            <svg class="edge-layer" id="edges" width="12000" height="12000" aria-hidden="true"></svg>
            <div class="node-layer" id="nodes"></div>
          </div>
          <div class="marquee-box" id="marquee" hidden></div>
          <div class="attached-drawer" id="attached-drawer" hidden></div>
          <div class="canvas-empty" id="canvas-empty" hidden></div>

          <div class="canvas-controls" id="canvas-controls">
            <button type="button" class="icon-btn is-on" data-tool="select" title="${esc(t('选择模式 (V)', 'Select (V)'))}">${icon('cursor', 14)}</button>
            <button type="button" class="icon-btn" data-tool="hand" title="${esc(t('抓手模式 (H)', 'Hand (H)'))}">${icon('hand', 14)}</button>
            <span class="cc-sep"></span>
            <button type="button" class="icon-btn" id="auto-layout" title="${esc(t('整理画布 (Alt+Shift+F)', 'Auto layout (Alt+Shift+F)'))}">${icon('layout', 14)}</button>
            <button type="button" class="icon-btn" id="toggle-edges" title="${esc(t('隐藏/显示连线', 'Toggle wires'))}">${icon('eye', 14)}</button>
            <button type="button" class="icon-btn" id="fit" title="${esc(t('适应画布 (Ctrl+0)', 'Fit view'))}">${icon('fit', 14)}</button>
            <span class="cc-sep"></span>
            <button type="button" class="icon-btn" id="zoom-out" title="-">${icon('minus', 12)}</button>
            <span class="cc-zoom" id="zoom-label">100%</span>
            <button type="button" class="icon-btn" id="zoom-in" title="+">${icon('plus', 12)}</button>
          </div>

          <div class="agent-dock" id="agent-dock"></div>
          <input type="file" id="import-file" accept="application/json,.json" hidden>
        </div>
      </div>
    </section>
  `

  const benchEl = $('#bench-graph')
  const canvas = $('#canvas')
  const world = $('#world')
  const groupsEl = $('#groups')
  const nodesEl = $('#nodes')
  const edgesEl = $('#edges')
  const attachedHost = $('#attached-drawer')
  const marqueeEl = $('#marquee')

  const clone = v => JSON.parse(JSON.stringify(v))
  const singleSelected = () => (selectedIds.size === 1 ? [...selectedIds][0] : null)
  const bound = () => ({ width: canvas.clientWidth, height: canvas.clientHeight })

  function applyTransform() {
    world.style.transform = `translate(${transform.x}px, ${transform.y}px) scale(${transform.k})`
    const step = clamp(22 * transform.k, 10, 44)
    canvas.style.backgroundSize = `${step}px ${step}px`
    canvas.style.backgroundPosition = `${transform.x}px ${transform.y}px`
    $('#zoom-label').textContent = `${Math.round(transform.k * 100)}%`
    repositionAttached()
  }

  function screenToWorld(clientX, clientY) {
    const rect = canvas.getBoundingClientRect()
    return {
      x: (clientX - rect.left - transform.x) / transform.k,
      y: (clientY - rect.top - transform.y) / transform.k,
    }
  }

  function repositionAttached() {
    const id = singleSelected()
    if (!id || !graph) {
      attachedHost.hidden = true
      return
    }
    const node = graph.nodes.find(n => n.id === id)
    const nodeEl = nodesEl.querySelector(`[data-node-id="${id}"]`)
    if (node && nodeEl) positionAttachedDrawer(attachedHost, canvas, nodeEl)
  }

  // ---------- 控制器 ----------
  const menus = createMenuController({ canvasEl: canvas })

  const drawers = createDrawerController({
    railEl: $('#canvas-rail'),
    drawerEl: $('#canvas-drawer'),
    benchEl,
    getGraph: () => graph,
    getSelected: () => singleSelected(),
    onFocusNode: id => flyToNode(id),
    onSelectEdgeOrNode: id => {
      selectedIds = new Set([id])
      selectedEdge = null
      renderAll()
    },
    onAddNodeCenter: type => addNodeCenter(type),
    onInsertAsset: asset => insertAssetNode(asset),
    onApplyTemplate: tpl => createGraph({ template: tpl }),
    onUseBlueprint: id => useBlueprint(id),
    onApplyStyle: style => applyStyleToSelected(style),
    onOpenShortcuts: () => menus.openShortcutsModal(),
  })

  const agentDock = createAgentDock({
    emptyHost: $('#canvas-empty'),
    dockHost: $('#agent-dock'),
    getGraph: () => graph,
    onQuickCreateNode: type => addNodeCenter(type),
    onApplyTemplate: tpl => createGraph({ template: tpl }),
    onApplyAgentGraph: async generated => {
      if (!graph || !graph.nodes.length) {
        const data = await api('graph/save', { graph: { ...generated, id: graph?.id } })
        await app.refresh()
        await switchGraph(data.graph.id, { force: true })
      } else {
        pushHistory()
        const maxX = Math.max(...graph.nodes.map(n => n.x + nodeWidth(n.type)), 80)
        const idMap = new Map()
        for (const n of generated.nodes) {
          const nid = `n_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`
          idMap.set(n.id, nid)
          graph.nodes.push({ ...n, id: nid, x: n.x + maxX + 40 })
        }
        for (const e of generated.edges) {
          const from = idMap.get(e.from.node)
          const to = idMap.get(e.to.node)
          if (from && to) {
            graph.edges.push({ id: `e_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, from: { node: from, port: e.from.port }, to: { node: to, port: e.to.port } })
          }
        }
        dirty = true
        renderAll()
        fitView(true)
        scheduleSave()
      }
    },
  })

  // ---------- 渲染 ----------
  function nodePortY(node, portId, dir) {
    const def = NODE_TYPES[node.type]
    const index = (dir === 'in' ? def.inputs : def.outputs).findIndex(p => p.id === portId)
    return node.y + PORT_TOP + Math.max(0, index) * PORT_GAP
  }

  function edgePath(edge) {
    const from = graph.nodes.find(n => n.id === edge.from.node)
    const to = graph.nodes.find(n => n.id === edge.to.node)
    if (!from || !to) return ''
    const x1 = from.x + nodeWidth(from.type)
    const y1 = nodePortY(from, edge.from.port, 'out')
    const x2 = to.x
    const y2 = nodePortY(to, edge.to.port, 'in')
    const dx = Math.max(46, Math.abs(x2 - x1) * 0.45)
    return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`
  }

  function renderGroups() {
    if (!graph?.groups?.length) { groupsEl.innerHTML = ''; return }
    groupsEl.innerHTML = graph.groups.map(g => `
      <div class="canvas-group" data-group-id="${g.id}" style="left:${g.x}px;top:${g.y}px;width:${g.w}px;height:${g.h}px">
        <div class="cg-head" data-group-drag="${g.id}"><span>${esc(g.title || t('节点分组', 'Group'))}</span></div>
      </div>`).join('')
  }

  function renderEdges() {
    edgesEl.hidden = hideEdges
    if (!graph || hideEdges) { edgesEl.innerHTML = ''; return }
    const defs = `<defs><marker id="edge-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path class="edge-arrow" d="M 0 0 L 10 5 L 0 10 z"></path></marker></defs>`
    edgesEl.innerHTML = defs + graph.edges.map(edge => {
      const path = edgePath(edge)
      if (!path) return ''
      const fromNode = graph.nodes.find(n => n.id === edge.from.node)
      const isLive = fromNode?.status === 'running' || fromNode?.status === 'done'
      return `<g class="edge ${selectedEdge === edge.id ? 'is-selected' : ''} ${isLive ? 'is-live' : ''}" data-edge-id="${edge.id}">
        <path class="edge-hit" d="${path}"></path>
        <path class="edge-line" d="${path}" marker-end="url(#edge-arrow)"></path>
      </g>`
    }).join('') + (connect?.temp ? `<path class="edge-temp" d="${connect.temp}"></path>` : '')
  }

  function bodyHtml(node) {
    const c = node.config ?? {}
    if (node.status === 'running') return `<div class="node-running"><i></i><span>${esc(t('正在生成…', 'Generating…'))}</span></div>`
    if (node.status === 'error') return `<p class="node-error">${esc(node.error || t('运行失败', 'Failed'))}</p>`
    if (node.type === 'prompt' || node.type === 'note') {
      return `<p class="node-text">${esc(c.text || (node.type === 'prompt' ? t('点击在下方输入提示词…', 'Click to enter prompt…') : t('写点创作备注…', 'Write a note…')))}</p>`
    }
    if (node.type === 'write') {
      const out = node.output?.text
      return `<p class="node-text">${esc(out || c.instruction || '')}</p><div class="node-tags"><span>${esc(c.tone || '自然叙述')}</span><span>${esc(c.length === 'long' ? '长' : c.length === 'medium' ? '中' : '短')}</span></div>`
    }
    if (node.type === 'image') {
      const file = node.output?.file || c.assetFile
      if (file) return `<div class="node-media"><img src="${fileUrl(file)}" alt="" loading="lazy"></div>`
      return `<div class="node-placeholder">${icon('image', 22)}<span>${esc(c.style || '电影感')} · ${esc(c.ratio || '16:9')}</span></div>${c.prompt ? `<p class="node-text">${esc(c.prompt)}</p>` : ''}`
    }
    if (node.type === 'video') {
      if (node.output?.file) return `<div class="node-media"><video src="${fileUrl(node.output.file)}" muted preload="metadata" playsinline></video><span class="media-badge">${icon('film', 12)}</span></div>`
      if (node.output?.frames?.length) return `<div class="node-strip">${node.output.frames.slice(0, 4).map(f => `<img src="${fileUrl(f)}" alt="">`).join('')}</div>`
      if (c.assetFile) return `<div class="node-media"><img src="${fileUrl(c.assetFile)}" alt=""><span class="media-badge">${esc(t('首帧', 'Frame'))}</span></div>`
      return `<div class="node-placeholder">${icon('film', 22)}<span>${esc(c.duration || 5)}s · ${esc(c.ratio || '16:9')}</span></div>`
    }
    if (node.type === 'voice') {
      if (node.output?.file) return `<div class="node-audio"><audio controls src="${fileUrl(node.output.file)}" preload="metadata"></audio></div>`
      return `<div class="node-placeholder">${icon('mic', 20)}<span>${esc(c.voice || 'alloy')} · ${esc((c.format || 'mp3').toUpperCase())}</span></div>${c.text ? `<p class="node-text">${esc(c.text)}</p>` : ''}`
    }
    if (node.type === 'preview') {
      const out = node.output
      if (out?.kind === 'image') return `<div class="node-media"><img src="${fileUrl(out.file)}" alt=""></div>`
      if (out?.kind === 'video') {
        if (out.file) return `<div class="node-media"><video src="${fileUrl(out.file)}" muted preload="metadata" playsinline controls></video></div>`
        if (out.frames?.length) return `<div class="node-strip">${out.frames.slice(0, 4).map(f => `<img src="${fileUrl(f)}" alt="">`).join('')}</div>`
      }
      if (out?.kind === 'audio') return `<div class="node-audio"><audio controls src="${fileUrl(out.file)}" preload="metadata"></audio></div>`
      if (out?.kind === 'text') return `<p class="node-text">${esc(out.text)}</p>`
      return `<div class="node-placeholder">${icon('eye', 22)}<span>${esc(t('连接上游节点预览成品', 'Connect upstream output'))}</span></div>`
    }
    return ''
  }

  function nodeHtml(node) {
    const def = NODE_TYPES[node.type]
    const status = node.status ?? 'idle'
    const isSelected = selectedIds.has(node.id)
    const w = nodeWidth(node.type)
    const title = node.title || def.label
    const inputs = def.inputs.map((port, idx) => `
      <span class="port port-in" data-node="${node.id}" data-port="${port.id}" data-dir="in" style="top:${PORT_TOP + idx * PORT_GAP}px" title="${esc(PORT_LABEL[port.type] ?? port.type)}">
        <i></i><em>${esc(PORT_LABEL[port.type] ?? port.type)}</em>
      </span>`).join('')
    const outputs = def.outputs.map((port, idx) => `
      <span class="port port-out" data-node="${node.id}" data-port="${port.id}" data-dir="out" style="top:${PORT_TOP + idx * PORT_GAP}px" title="${esc(t('拖线连接，或点击派生下游', 'Drag to wire or click to spawn'))}">
        <em>${esc(PORT_LABEL[port.type] ?? port.type)}</em><i class="port-plus-btn">+</i>
      </span>`).join('')

    return `<article class="gnode ${isSelected ? 'is-selected' : ''}" data-node-id="${node.id}" data-type="${node.type}" data-status="${status}" style="left:${node.x}px;top:${node.y}px;width:${w}px;--c:${def.color}">
      <div class="gnode-float-head" data-drag="1">
        <span class="gnode-ic">${icon(def.icon, 13)}</span>
        <span class="gnode-title">${esc(title)}</span>
        <span class="gnode-status" title="${esc(status)}"></span>
      </div>
      <div class="gnode-surface" data-drag="1">
        <div class="gnode-body">${bodyHtml(node)}</div>
        ${node.output?.kind === 'text' ? `<div class="gnode-card-bar"><button type="button" class="gnode-open" data-open-text="${node.id}">${esc(t('看全文', 'Open'))}</button></div>` : ''}
      </div>
      ${inputs}${outputs}
    </article>`
  }

  function renderAll() {
    if (!graph) {
      groupsEl.innerHTML = ''
      nodesEl.innerHTML = ''
      edgesEl.innerHTML = ''
      attachedHost.hidden = true
      $('#graph-name').value = ''
      paintTabs()
      paintStatus()
      agentDock.render()
      drawers.render()
      return
    }
    $('#graph-name').value = graph.name ?? ''
    renderGroups()
    nodesEl.innerHTML = graph.nodes.map(nodeHtml).join('')
    renderEdges()
    paintTabs()
    paintStatus()
    agentDock.render()
    drawers.render()
    renderAttached()
  }

  function renderAttached() {
    const id = singleSelected()
    const node = id ? graph?.nodes.find(n => n.id === id) : null
    const nodeEl = id ? nodesEl.querySelector(`[data-node-id="${id}"]`) : null
    renderAttachedDrawer({
      host: attachedHost,
      canvasEl: canvas,
      graph,
      node,
      nodeEl,
      onFieldChange(target, field, value, rerenderDrawer = false) {
        if (!target.config) target.config = {}
        if (value === '') delete target.config[field]
        target.config[field] = value
        dirty = true
        paintStatus()
        scheduleSave()
        const bodyEl = nodesEl.querySelector(`[data-node-id="${target.id}"] .gnode-body`)
        if (bodyEl) bodyEl.innerHTML = bodyHtml(target)
        if (rerenderDrawer) renderAttached()
      },
      onRunToHere: nid => run([nid]),
      onRunOnly: nid => run([nid], { onlyTargets: true }),
      onDuplicate: nid => duplicateNode(nid),
      onDelete: nid => deleteNode(nid),
      onOpenAssetPicker: () => drawers.open('library'),
      onOpenOutput: n => openOutput(n),
      onSelectNode: nid => flyToNode(nid),
    })
  }

  function paintTabs() {
    const list = graphs()
    $('#graph-tabs').innerHTML = list.slice(0, 4).map(g => `
      <button type="button" class="graph-tab ${g.id === graph?.id ? 'is-on' : ''}" data-tab-graph="${g.id}" title="${esc(g.name || '未命名')}">
        <span>${esc(g.name || t('未命名星图', 'Untitled'))}</span>
      </button>`).join('')

    $('#graph-menu').innerHTML = `
      <button type="button" data-new-graph>${icon('plus', 14)}${esc(t('新建空白星图', 'New blank graph'))}</button>
      <div class="menu-sep"></div>
      ${list.map(row => `<button type="button" data-graph="${row.id}" class="${row.id === graph?.id ? 'is-current' : ''}">
        ${icon('star', 13)}<span>${esc(row.name || '未命名星图')}</span><small>${row.nodes?.length ?? 0}</small>
      </button>`).join('')}`

    const bps = app.state?.blueprints ?? []
    $('#blueprint-list').innerHTML = bps.length
      ? bps.slice(0, 8).map(bp => `<button type="button" data-blueprint="${bp.id}">${icon('layers', 13)}<span>${esc(bp.name || '蓝图')}</span></button>`).join('')
      : `<p class="menu-empty">${esc(t('还没有保存过蓝图', 'No blueprints yet'))}</p>`
  }

  function paintStatus() {
    const el = $('#graph-status')
    const runBtn = $('#run')
    const stopBtn = $('#stop')
    if (!graph) { el.textContent = ''; runBtn.disabled = true; stopBtn.hidden = true; return }
    const running = graph.run?.status === 'running'
    runBtn.hidden = running
    runBtn.disabled = !graph.nodes.length
    stopBtn.hidden = !running
    if (running) {
      el.className = 'graph-status is-running'
      el.innerHTML = `<i></i>${esc(t(`运行第 ${graph.run.wave || 1}/${graph.run.waves || 1} 波`, `Wave ${graph.run.wave || 1}/${graph.run.waves || 1}`))}`
    } else if (dirty) {
      el.className = 'graph-status is-saving'
      el.textContent = t('未保存…', 'Saving…')
    } else if (graph.run?.status === 'done') {
      el.className = 'graph-status is-done'
      el.textContent = t('运行完成', 'Done') + (graph.run.finishedAt ? ` · ${fmtTime(graph.run.finishedAt)}` : '')
    } else if (graph.run?.status === 'error') {
      el.className = 'graph-status is-error'
      el.textContent = graph.run.error || t('运行失败', 'Error')
    } else {
      el.className = 'graph-status'
      el.textContent = graph.nodes.length ? `${graph.nodes.length} ${t('节点', 'nodes')}` : ''
    }
  }

  // ---------- 图变更操作 ----------
  function makeNodeObj(type, x, y, configPatch = {}) {
    const def = NODE_TYPES[type]
    return {
      id: `n_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`,
      type,
      title: '',
      groupId: '',
      x: Math.round(x),
      y: Math.round(y),
      config: { ...def.defaults, ...configPatch },
      status: 'idle',
      output: null,
      error: '',
    }
  }

  async function ensureGraphExists() {
    if (graph) return true
    await createGraph({})
    return Boolean(graph)
  }

  async function addNode(type, x, y, configPatch = {}) {
    if (!await ensureGraphExists()) return null
    const node = makeNodeObj(type, x, y, configPatch)
    pushHistory()
    graph.nodes.push(node)
    selectedIds = new Set([node.id])
    selectedEdge = null
    dirty = true
    renderAll()
    scheduleSave()
    return node
  }

  async function addNodeCenter(type, configPatch = {}) {
    const rect = canvas.getBoundingClientRect()
    const pt = screenToWorld(rect.left + rect.width / 2, rect.top + rect.height / 2)
    return addNode(type, pt.x - nodeWidth(type) / 2, pt.y - 80, configPatch)
  }

  async function insertAssetNode(asset) {
    if (asset.kind === 'image') {
      return addNodeCenter('image', { assetFile: asset.file, prompt: asset.label || '' })
    }
    if (asset.kind === 'video') {
      return addNodeCenter('video', { assetFile: asset.file, prompt: asset.label || '' })
    }
    if (asset.kind === 'doc') {
      return addNodeCenter('prompt', { text: asset.text || asset.label || '' })
    }
    return null
  }

  function spawnDownstream(sourceNode, fromPort, preset) {
    if (!graph) return
    const sx = sourceNode.x + nodeWidth(sourceNode.type) + 110
    const siblings = graph.edges.filter(e => e.from.node === sourceNode.id).length
    const sy = sourceNode.y + siblings * 230
    const next = makeNodeObj(preset.type, sx, sy, preset.config)
    const edge = {
      id: `e_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`,
      from: { node: sourceNode.id, port: fromPort },
      to: { node: next.id, port: preset.toPort },
    }
    pushHistory()
    graph.nodes.push(next)
    graph.edges.push(edge)
    selectedIds = new Set([next.id])
    selectedEdge = null
    dirty = true
    renderAll()
    scheduleSave()
  }

  function deleteNode(id) {
    if (!graph) return
    const toRemove = selectedIds.has(id) && selectedIds.size > 1 ? selectedIds : new Set([id])
    pushHistory()
    graph.nodes = graph.nodes.filter(n => !toRemove.has(n.id))
    graph.edges = graph.edges.filter(e => !toRemove.has(e.from.node) && !toRemove.has(e.to.node))
    for (const rid of toRemove) selectedIds.delete(rid)
    dirty = true
    renderAll()
    scheduleSave()
  }

  function duplicateNode(id) {
    if (!graph) return
    const src = graph.nodes.find(n => n.id === id)
    if (!src) return
    pushHistory()
    const copy = clone(src)
    copy.id = `n_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`
    copy.x += 40
    copy.y += 40
    copy.status = 'idle'
    copy.output = null
    copy.error = ''
    graph.nodes.push(copy)
    selectedIds = new Set([copy.id])
    dirty = true
    renderAll()
    scheduleSave()
  }

  function deleteEdge(id) {
    if (!graph) return
    pushHistory()
    graph.edges = graph.edges.filter(e => e.id !== id)
    selectedEdge = null
    dirty = true
    renderAll()
    scheduleSave()
  }

  function connectPorts(from, to) {
    if (!graph) return
    const check = canConnectLocal(graph, from, to)
    if (!check.ok) { app.toast(check.reason, 'error'); return }
    pushHistory()
    graph.edges.push({ id: `e_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, from, to })
    dirty = true
    renderAll()
    scheduleSave()
  }

  function canConnectLocal(g, from, to) {
    if (!from || !to) return { ok: false, reason: '连接不完整' }
    if (from.node === to.node) return { ok: false, reason: t('不能连接自己', 'Cannot connect to self') }
    const source = g.nodes.find(n => n.id === from.node)
    const target = g.nodes.find(n => n.id === to.node)
    if (!source || !target) return { ok: false, reason: t('节点不存在', 'Node missing') }
    const out = (NODE_TYPES[source.type].outputs ?? []).find(p => p.id === from.port)
    const input = (NODE_TYPES[target.type].inputs ?? []).find(p => p.id === to.port)
    if (!out || !input) return { ok: false, reason: t('端口不存在', 'Port missing') }
    if (out.type !== input.type && input.type !== 'media') return { ok: false, reason: t('端口类型不匹配', 'Port mismatch') }
    if (g.edges.some(e => e.from.node === from.node && e.from.port === from.port && e.to.node === to.node && e.to.port === to.port)) return { ok: false, reason: t('已经连过了', 'Already connected') }
    if (!input.multi && g.edges.some(e => e.to.node === to.node && e.to.port === to.port)) return { ok: false, reason: t('这个输入只能接一条线', 'Single connection only') }
    if (createsCycle(g, from.node, to.node)) return { ok: false, reason: t('会形成环路', 'Cycle detected') }
    return { ok: true }
  }

  function createsCycle(g, fromNode, toNode) {
    const adj = new Map()
    for (const e of g.edges) {
      if (!adj.has(e.from.node)) adj.set(e.from.node, [])
      adj.get(e.from.node).push(e.to.node)
    }
    if (!adj.has(fromNode)) adj.set(fromNode, [])
    adj.get(fromNode).push(toNode)
    const seen = new Set()
    const stack = [toNode]
    while (stack.length) {
      const cur = stack.pop()
      if (cur === fromNode) return true
      if (seen.has(cur)) continue
      seen.add(cur)
      for (const nxt of adj.get(cur) ?? []) stack.push(nxt)
    }
    return false
  }

  function groupSelection() {
    if (!graph || selectedIds.size < 2) {
      app.toast(t('按住 Shift 多选至少 2 个节点后再成组', 'Select at least 2 nodes first'), 'info')
      return
    }
    const members = graph.nodes.filter(n => selectedIds.has(n.id))
    const minX = Math.min(...members.map(n => n.x)) - 26
    const minY = Math.min(...members.map(n => n.y)) - 46
    const maxX = Math.max(...members.map(n => n.x + nodeWidth(n.type))) + 26
    const maxY = Math.max(...members.map(n => n.y + 210)) + 26
    pushHistory()
    const grp = {
      id: `grp_${Date.now().toString(36)}`,
      title: `${t('分组', 'Group')} ${(graph.groups?.length ?? 0) + 1}`,
      x: Math.round(minX),
      y: Math.round(minY),
      w: Math.round(maxX - minX),
      h: Math.round(maxY - minY),
    }
    if (!graph.groups) graph.groups = []
    graph.groups.push(grp)
    for (const n of members) n.groupId = grp.id
    dirty = true
    renderAll()
    scheduleSave()
  }

  function ungroupNode(nodeId) {
    const node = graph?.nodes.find(n => n.id === nodeId)
    if (!node?.groupId) return
    const gid = node.groupId
    pushHistory()
    node.groupId = ''
    if (!graph.nodes.some(n => n.groupId === gid)) {
      graph.groups = (graph.groups ?? []).filter(g => g.id !== gid)
    }
    dirty = true
    renderAll()
    scheduleSave()
  }

  function autoLayout() {
    if (!graph?.nodes?.length) return
    pushHistory()
    const pos = computeAutoLayout(graph)
    for (const n of graph.nodes) {
      if (pos[n.id]) { n.x = pos[n.id].x; n.y = pos[n.id].y }
    }
    // 重新贴合分组外框
    for (const g of graph.groups ?? []) {
      const members = graph.nodes.filter(n => n.groupId === g.id)
      if (!members.length) continue
      g.x = Math.min(...members.map(n => n.x)) - 26
      g.y = Math.min(...members.map(n => n.y)) - 46
      g.w = Math.max(...members.map(n => n.x + nodeWidth(n.type))) + 26 - g.x
      g.h = Math.max(...members.map(n => n.y + 210)) + 26 - g.y
    }
    dirty = true
    renderAll()
    fitView(true)
    scheduleSave()
    app.toast(t('画布已按拓扑层级整理', 'Canvas auto-arranged'), 'success')
  }

  function applyStyleToSelected(style) {
    const id = singleSelected()
    const node = graph?.nodes.find(n => n.id === id)
    if (node?.type === 'image') {
      node.config.style = style
      dirty = true
      renderAll()
      scheduleSave()
      app.toast(`${t('已切换风格：', 'Style applied: ')}${style}`, 'success')
    } else {
      void addNodeCenter('image', { style })
    }
  }

  // ---------- 撤销 / 重做 ----------
  const snapshot = () => JSON.stringify({ nodes: graph.nodes, edges: graph.edges, groups: graph.groups ?? [] })

  function pushHistory() {
    if (!graph) return
    undoStack.push(snapshot())
    if (undoStack.length > 60) undoStack.shift()
    redoStack = []
    paintHistoryButtons()
  }

  function restore(json) {
    const data = JSON.parse(json)
    graph.nodes = data.nodes
    graph.edges = data.edges
    graph.groups = data.groups ?? []
    selectedIds.clear()
    selectedEdge = null
    dirty = true
    renderAll()
    scheduleSave()
  }

  function undo() {
    if (!undoStack.length) return
    redoStack.push(snapshot())
    restore(undoStack.pop())
    paintHistoryButtons()
  }

  function redo() {
    if (!redoStack.length) return
    undoStack.push(snapshot())
    restore(redoStack.pop())
    paintHistoryButtons()
  }

  function paintHistoryButtons() {
    $('#undo').disabled = !undoStack.length
    $('#redo').disabled = !redoStack.length
  }

  // ---------- 保存 / 切换 / 运行 ----------
  const scheduleSave = debounce(() => { void saveNow() }, 700)

  async function saveNow() {
    if (!graph) return
    paintStatus()
    try {
      const payload = {
        id: graph.id,
        name: graph.name,
        groups: graph.groups ?? [],
        viewport: transform,
        nodes: graph.nodes.map(n => ({ id: n.id, type: n.type, title: n.title || '', groupId: n.groupId || '', x: n.x, y: n.y, config: n.config })),
        edges: graph.edges.map(e => ({ id: e.id, from: e.from, to: e.to })),
      }
      const data = await api('graph/save', { graph: payload })
      graph.updatedAt = data.graph.updatedAt
      const idx = app.state.graphs.findIndex(r => r.id === graph.id)
      if (idx >= 0) app.state.graphs[idx] = { ...app.state.graphs[idx], ...data.graph, nodes: app.state.graphs[idx].nodes }
      dirty = false
      paintStatus()
    } catch (err) { app.toast(err.message, 'error') }
  }

  async function switchGraph(id, { force = false } = {}) {
    if (!force && id === graph?.id) return
    if (dirty) await saveNow()
    const next = graphs().find(r => r.id === id)
    if (!next) return
    graph = clone(next)
    selectedIds.clear()
    selectedEdge = null
    undoStack = []
    redoStack = []
    paintHistoryButtons()
    sessionStorage.setItem('media-workbench-modern:graph', graph.id)
    fitView(false)
    renderAll()
    updateRunTimer()
  }

  async function createGraph(options) {
    try {
      if (dirty) await saveNow()
      const data = await api('graph/create', options)
      await app.refresh()
      await switchGraph(data.graph.id, { force: true })
      app.toast(t('星图已创建', 'Star map created'), 'success')
    } catch (err) { app.toast(err.message, 'error') }
  }

  async function useBlueprint(id) {
    try {
      const data = await api('blueprint/use', { id })
      await app.refresh()
      await switchGraph(data.graph.id, { force: true })
      app.toast(t('蓝图已展开成新的星图', 'Blueprint applied'), 'success')
    } catch (err) { app.toast(err.message, 'error') }
  }

  async function run(targets = [], { onlyTargets = false } = {}) {
    if (!graph?.nodes?.length) { app.toast(t('先加几个节点', 'Add nodes first'), 'error'); return }
    try {
      await saveNow()
      await api('graph/run', { id: graph.id, targetIds: targets, onlyTargets })
      graph.run = { status: 'running', wave: 0, waves: 1, targets }
      for (const n of graph.nodes) if (!targets.length || targets.includes(n.id)) { n.status = 'idle'; n.output = null; n.error = '' }
      renderAll()
      app.toast(onlyTargets ? t('正在单跑该节点', 'Running single node') : targets.length ? t('正在运行到选中节点', 'Running to selection') : t('星图开始运行', 'Star map started'), 'success')
      updateRunTimer()
    } catch (err) { app.toast(err.message, 'error') }
  }

  function updateRunTimer() {
    if (runTimer) { clearInterval(runTimer); runTimer = null }
    if (graph?.run?.status !== 'running') return
    runTimer = setInterval(() => {
      if (!mounted || document.hidden) return
      app.refresh().catch(() => {})
    }, 2000)
  }

  function openOutput(node) {
    const out = node.output
    if (!out) return
    if (out.kind === 'image') {
      const layer = document.createElement('div')
      layer.className = 'output-lightbox'
      layer.innerHTML = `<img src="${fileUrl(out.file)}" alt=""><div class="output-bar"><span>${out.width ? `${out.width} × ${out.height}` : ''}</span><a class="btn btn-small btn-ghost" href="${fileUrl(out.file)}" download>${icon('download', 13)}${esc(t('下载', 'Download'))}</a></div>`
      app.showLayer(layer, { className: 'layer-lightbox' })
    } else if (out.kind === 'video' && out.file) {
      window.open(fileUrl(out.file), '_blank', 'noopener')
    } else if (out.kind === 'text') {
      const layer = document.createElement('div')
      layer.className = 'text-layer'
      layer.innerHTML = `<div class="text-layer-head"><span class="eyebrow">${esc(t('节点全文', 'NODE TEXT'))}</span><button class="icon-btn" data-close>${icon('x', 15)}</button></div><pre>${esc(out.text || '')}</pre>`
      const close = app.showLayer(layer, { className: 'layer-text' })
      layer.querySelector('[data-close]').addEventListener('click', close)
    }
  }

  // ---------- 视口与导航 ----------
  function zoomBy(factor) {
    const rect = canvas.getBoundingClientRect()
    zoomAt(rect.left + rect.width / 2, rect.top + rect.height / 2, factor)
  }

  function zoomAt(clientX, clientY, factor) {
    const next = clamp(transform.k * factor, 0.35, 2)
    const rect = canvas.getBoundingClientRect()
    const px = clientX - rect.left
    const py = clientY - rect.top
    const wx = (px - transform.x) / transform.k
    const wy = (py - transform.y) / transform.k
    transform = { x: px - wx * next, y: py - wy * next, k: next }
    applyTransform()
  }

  function fitView(animate = true) {
    if (!graph || !graph.nodes.length) {
      transform = { x: 60, y: 40, k: 1 }
      applyTransform()
      return
    }
    const minX = Math.min(...graph.nodes.map(n => n.x)) - 36
    const minY = Math.min(...graph.nodes.map(n => n.y)) - 56
    const maxX = Math.max(...graph.nodes.map(n => n.x + nodeWidth(n.type))) + 36
    const maxY = Math.max(...graph.nodes.map(n => n.y + 230)) + 60
    const bw = maxX - minX
    const bh = maxY - minY
    const { width, height } = bound()
    const k = clamp(Math.min((width - 60) / bw, (height - 100) / bh), 0.42, 1.05)
    transform = { x: (width - bw * k) / 2 - minX * k, y: (height - bh * k) / 2 - minY * k, k }
    if (animate) world.classList.add('is-animating')
    applyTransform()
    if (animate) setTimeout(() => world.classList.remove('is-animating'), 400)
  }

  function flyToNode(id) {
    const node = graph?.nodes.find(n => n.id === id)
    if (!node) return
    const { width, height } = bound()
    const k = clamp(Math.max(transform.k, 0.9), 0.6, 1.15)
    const cx = node.x + nodeWidth(node.type) / 2
    const cy = node.y + 100
    transform = { x: width / 2 - cx * k, y: height / 2 - cy * k - 40, k }
    selectedIds = new Set([id])
    selectedEdge = null
    world.classList.add('is-animating')
    applyTransform()
    renderAll()
    setTimeout(() => { world.classList.remove('is-animating'); repositionAttached() }, 400)
  }

  function setToolMode(mode) {
    toolMode = mode
    canvas.dataset.tool = mode
    $('#canvas-controls').querySelectorAll('[data-tool]').forEach(b => b.classList.toggle('is-on', b.dataset.tool === mode))
  }

  // ---------- 顶栏与控制条事件 ----------
  $('#graph-tabs').addEventListener('click', e => {
    const btn = e.target.closest('[data-tab-graph]')
    if (btn) void switchGraph(btn.dataset.tabGraph)
  })
  $('#new-graph-btn').addEventListener('click', () => void createGraph({}))
  $('#graph-menu').addEventListener('click', e => {
    const item = e.target.closest('[data-graph]')
    if (item) { $('#graph-switch').removeAttribute('open'); void switchGraph(item.dataset.graph); return }
    if (e.target.closest('[data-new-graph]')) { $('#graph-switch').removeAttribute('open'); void createGraph({}) }
  })
  $('#graph-name').addEventListener('input', () => {
    if (!graph) return
    graph.name = $('#graph-name').value.slice(0, 40) || '未命名星图'
    dirty = true
    paintStatus()
    paintTabs()
    scheduleSave()
  })

  $('#more-menu').addEventListener('click', async e => {
    const bp = e.target.closest('[data-blueprint]')
    if (bp) { $('#more-menu').removeAttribute('open'); await useBlueprint(bp.dataset.blueprint); return }
    const btn = e.target.closest('[data-menu]')
    if (!btn) return
    $('#more-menu').removeAttribute('open')
    const act = btn.dataset.menu
    if (act === 'new') await createGraph({})
    if (act === 'export' && graph) downloadJson({ schemaVersion: 2, name: graph.name, groups: graph.groups ?? [], nodes: graph.nodes, edges: graph.edges }, `${graph.name || 'modern-media'}-star-map.json`)
    if (act === 'import') $('#import-file').click()
    if (act === 'save-blueprint' && graph) {
      try {
        await saveNow()
        await api('blueprint/save', { graph: { name: graph.name, groups: graph.groups ?? [], nodes: graph.nodes, edges: graph.edges } })
        await app.refresh()
        paintTabs()
        app.toast(t('已保存为蓝图', 'Saved as blueprint'), 'success')
      } catch (err) { app.toast(err.message, 'error') }
    }
    if (act === 'delete' && graph) {
      const ok = await app.confirm({ title: t('删除这张星图？', 'Delete this graph?'), message: t('画布和运行结果都会被移除。', 'This removes the graph and outputs.'), confirmText: t('删除', 'Delete'), danger: true })
      if (!ok) return
      try {
        await api('graph/action', { id: graph.id, action: 'delete' })
        await app.refresh()
        const next = graphs()[0] ?? null
        graph = next ? clone(next) : null
        selectedIds.clear()
        renderAll()
        if (graph) fitView(false)
      } catch (err) { app.toast(err.message, 'error') }
    }
  })

  $('#import-file').addEventListener('change', async () => {
    const file = $('#import-file').files?.[0]
    if (!file) return
    try {
      const payload = JSON.parse(await file.text())
      const data = await api('graph/import', { payload })
      await app.refresh()
      await switchGraph(data.graph.id, { force: true })
      app.toast(t('星图已导入', 'Graph imported'), 'success')
    } catch (err) { app.toast(t('导入失败：', 'Import failed: ') + err.message, 'error') }
    $('#import-file').value = ''
  })

  $('#run').addEventListener('click', () => void run())
  $('#stop').addEventListener('click', async () => {
    try { await api('graph/stop', { id: graph.id }); app.toast(t('已停止', 'Stopped'), 'success') } catch (err) { app.toast(err.message, 'error') }
  })
  $('#undo').addEventListener('click', undo)
  $('#redo').addEventListener('click', redo)
  $('#fit').addEventListener('click', () => fitView(true))
  $('#zoom-in').addEventListener('click', () => zoomBy(1.2))
  $('#zoom-out').addEventListener('click', () => zoomBy(1 / 1.2))
  $('#auto-layout').addEventListener('click', autoLayout)
  $('#toggle-edges').addEventListener('click', () => {
    hideEdges = !hideEdges
    $('#toggle-edges').classList.toggle('is-off', hideEdges)
    renderEdges()
  })
  $('#canvas-controls').querySelectorAll('[data-tool]').forEach(btn => {
    btn.addEventListener('click', () => setToolMode(btn.dataset.tool))
  })

  // ---------- 画布指针与右键/双击交互 ----------
  canvas.addEventListener('wheel', e => {
    if (e.target.closest('#attached-drawer') || e.target.closest('.cm-popover') || e.target.closest('.agent-dialog')) return
    e.preventDefault()
    zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0012))
  }, { passive: false })

  canvas.addEventListener('dblclick', e => {
    if (e.target.closest('.gnode') || e.target.closest('#attached-drawer') || e.target.closest('.cm-popover') || e.target.closest('#agent-dock') || e.target.closest('#canvas-controls')) return
    const pt = screenToWorld(e.clientX, e.clientY)
    menus.openDoubleClickMenu({
      clientX: e.clientX,
      clientY: e.clientY,
      worldPoint: { x: pt.x - 130, y: pt.y - 60 },
      onAddNode: (type, x, y) => void addNode(type, x, y),
      onOpenLibrary: () => drawers.open('library'),
    })
  })

  canvas.addEventListener('contextmenu', e => {
    if (e.target.closest('#attached-drawer') || e.target.closest('#agent-dock')) return
    e.preventDefault()
    const nodeEl = e.target.closest('.gnode')
    if (nodeEl) {
      const nid = nodeEl.dataset.nodeId
      if (!selectedIds.has(nid)) {
        selectedIds = new Set([nid])
        selectedEdge = null
        renderAll()
      }
      const node = graph?.nodes.find(n => n.id === nid)
      if (!node) return
      menus.openNodeContextMenu({
        clientX: e.clientX,
        clientY: e.clientY,
        node,
        selectionCount: selectedIds.size,
        inGroup: Boolean(node.groupId),
        onAction: act => {
          if (act === 'run-here') void run([node.id])
          if (act === 'run-only') void run([node.id], { onlyTargets: true })
          if (act === 'save-asset') openOutput(node)
          if (act === 'copy') { clipboardNode = clone(node); app.toast(t('已复制节点', 'Node copied'), 'success') }
          if (act === 'duplicate') duplicateNode(node.id)
          if (act === 'group') groupSelection()
          if (act === 'ungroup') ungroupNode(node.id)
          if (act === 'delete') deleteNode(node.id)
        },
      })
      return
    }
    const pt = screenToWorld(e.clientX, e.clientY)
    menus.openCanvasContextMenu({
      clientX: e.clientX,
      clientY: e.clientY,
      worldPoint: pt,
      canPaste: Boolean(clipboardNode),
      canUndo: Boolean(undoStack.length),
      canRedo: Boolean(redoStack.length),
      onAction: (act, info) => {
        if (act === 'add-menu') {
          menus.openDoubleClickMenu({
            clientX: info.clientX,
            clientY: info.clientY,
            worldPoint: { x: info.worldPoint.x - 130, y: info.worldPoint.y - 60 },
            onAddNode: (type, x, y) => void addNode(type, x, y),
            onOpenLibrary: () => drawers.open('library'),
          })
        }
        if (act === 'paste' && clipboardNode) {
          void addNode(clipboardNode.type, info.worldPoint.x - 120, info.worldPoint.y - 60, clipboardNode.config)
        }
        if (act === 'layout') autoLayout()
        if (act === 'fit') fitView(true)
        if (act === 'undo') undo()
        if (act === 'redo') redo()
      },
    })
  })

  canvas.addEventListener('pointerdown', e => {
    if (e.target.closest('#attached-drawer') || e.target.closest('.cm-popover') || e.target.closest('#agent-dock') || e.target.closest('#canvas-controls') || e.target.closest('#canvas-empty')) return
    if (menus.isOpen()) menus.close()
    if (e.button === 2) return

    const port = e.target.closest('.port-out')
    if (port) {
      e.preventDefault()
      e.stopPropagation()
      connect = {
        from: { node: port.dataset.node, port: port.dataset.port },
        temp: '',
        startX: e.clientX,
        startY: e.clientY,
        dragged: false,
      }
      world.classList.add('is-connecting')
      canvas.setPointerCapture?.(e.pointerId)
      return
    }

    const groupHead = e.target.closest('[data-group-drag]')
    if (groupHead && toolMode !== 'hand' && !spaceHeld) {
      const gid = groupHead.dataset.groupDrag
      const grp = graph?.groups?.find(g => g.id === gid)
      if (!grp) return
      e.preventDefault()
      pushHistory()
      const pt = screenToWorld(e.clientX, e.clientY)
      drag = { kind: 'group', groupId: gid, startPt: pt, origGrp: { x: grp.x, y: grp.y }, origNodes: new Map(graph.nodes.filter(n => n.groupId === gid).map(n => [n.id, { x: n.x, y: n.y }])), moved: false }
      canvas.setPointerCapture?.(e.pointerId)
      return
    }

    const nodeEl = e.target.closest('.gnode')
    if (nodeEl && toolMode !== 'hand' && !spaceHeld) {
      if (e.target.closest('[data-open-text]')) return
      const nid = nodeEl.dataset.nodeId
      e.preventDefault()
      if (e.shiftKey) {
        if (selectedIds.has(nid)) selectedIds.delete(nid)
        else selectedIds.add(nid)
      } else if (!selectedIds.has(nid)) {
        selectedIds = new Set([nid])
      }
      selectedEdge = null
      nodesEl.querySelectorAll('.gnode').forEach(el => el.classList.toggle('is-selected', selectedIds.has(el.dataset.nodeId)))
      renderAttached()
      pushHistory()
      const pt = screenToWorld(e.clientX, e.clientY)
      drag = {
        kind: 'nodes',
        startPt: pt,
        orig: new Map([...selectedIds].map(id => {
          const n = graph.nodes.find(item => item.id === id)
          return [id, { x: n?.x ?? 0, y: n?.y ?? 0 }]
        })),
        moved: false,
      }
      world.classList.add('is-dragging')
      canvas.setPointerCapture?.(e.pointerId)
      return
    }

    const edge = e.target.closest('.edge')
    if (edge) {
      selectedEdge = edge.dataset.edgeId
      selectedIds.clear()
      renderAll()
      return
    }

    // Shift + 拖拽在空白处框选多节点；普通空白拖拽平移画布
    if (e.shiftKey && toolMode === 'select') {
      const rect = canvas.getBoundingClientRect()
      marquee = { sx: e.clientX - rect.left, sy: e.clientY - rect.top, cx: e.clientX - rect.left, cy: e.clientY - rect.top }
      marqueeEl.hidden = false
      marqueeEl.style.left = `${marquee.sx}px`
      marqueeEl.style.top = `${marquee.sy}px`
      marqueeEl.style.width = '0px'
      marqueeEl.style.height = '0px'
      canvas.setPointerCapture?.(e.pointerId)
      return
    }

    selectedIds.clear()
    selectedEdge = null
    nodesEl.querySelectorAll('.gnode').forEach(el => el.classList.remove('is-selected'))
    attachedHost.hidden = true
    renderEdges()
    drawers.close()
    pan = { x: e.clientX, y: e.clientY, tx: transform.x, ty: transform.y }
    world.classList.add('is-panning')
    canvas.setPointerCapture?.(e.pointerId)
  })

  function onPointerMove(e) {
    if (connect) {
      if (Math.hypot(e.clientX - connect.startX, e.clientY - connect.startY) > 6) connect.dragged = true
      if (!connect.dragged) return
      const pt = screenToWorld(e.clientX, e.clientY)
      const from = graph.nodes.find(n => n.id === connect.from.node)
      if (!from) return
      const x1 = from.x + nodeWidth(from.type)
      const y1 = nodePortY(from, connect.from.port, 'out')
      const dx = Math.max(40, Math.abs(pt.x - x1) * 0.45)
      connect.temp = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${pt.x - dx} ${pt.y}, ${pt.x} ${pt.y}`
      renderEdges()
      return
    }
    if (drag) {
      const pt = screenToWorld(e.clientX, e.clientY)
      const dx = pt.x - drag.startPt.x
      const dy = pt.y - drag.startPt.y
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) drag.moved = true
      if (drag.kind === 'nodes') {
        for (const [id, o] of drag.orig.entries()) {
          const n = graph.nodes.find(item => item.id === id)
          if (!n) continue
          n.x = Math.round(o.x + dx)
          n.y = Math.round(o.y + dy)
          const el = nodesEl.querySelector(`[data-node-id="${id}"]`)
          if (el) { el.style.left = `${n.x}px`; el.style.top = `${n.y}px` }
        }
      } else if (drag.kind === 'group') {
        const grp = graph.groups.find(g => g.id === drag.groupId)
        if (grp) {
          grp.x = Math.round(drag.origGrp.x + dx)
          grp.y = Math.round(drag.origGrp.y + dy)
          const gel = groupsEl.querySelector(`[data-group-id="${grp.id}"]`)
          if (gel) { gel.style.left = `${grp.x}px`; gel.style.top = `${grp.y}px` }
        }
        for (const [id, o] of drag.origNodes.entries()) {
          const n = graph.nodes.find(item => item.id === id)
          if (!n) continue
          n.x = Math.round(o.x + dx)
          n.y = Math.round(o.y + dy)
          const el = nodesEl.querySelector(`[data-node-id="${id}"]`)
          if (el) { el.style.left = `${n.x}px`; el.style.top = `${n.y}px` }
        }
      }
      renderEdges()
      repositionAttached()
      return
    }
    if (marquee) {
      const rect = canvas.getBoundingClientRect()
      marquee.cx = e.clientX - rect.left
      marquee.cy = e.clientY - rect.top
      const x = Math.min(marquee.sx, marquee.cx)
      const y = Math.min(marquee.sy, marquee.cy)
      const w = Math.abs(marquee.cx - marquee.sx)
      const h = Math.abs(marquee.cy - marquee.sy)
      marqueeEl.style.left = `${x}px`
      marqueeEl.style.top = `${y}px`
      marqueeEl.style.width = `${w}px`
      marqueeEl.style.height = `${h}px`
      return
    }
    if (pan) {
      transform.x = pan.tx + (e.clientX - pan.x)
      transform.y = pan.ty + (e.clientY - pan.y)
      applyTransform()
    }
  }

  function onPointerUp(e) {
    if (connect) {
      const state = connect
      connect = null
      world.classList.remove('is-connecting')
      if (!state.dragged) {
        renderEdges()
        const src = graph?.nodes.find(n => n.id === state.from.node)
        if (src) {
          menus.openPortSpawnMenu({
            clientX: e.clientX,
            clientY: e.clientY,
            sourceNode: src,
            onSpawn: preset => spawnDownstream(src, state.from.port, preset),
          })
        }
        return
      }
      const target = document.elementFromPoint(e.clientX, e.clientY)?.closest('.port-in')
      if (target?.dataset.node) connectPorts(state.from, { node: target.dataset.node, port: target.dataset.port })
      else renderEdges()
      return
    }
    if (drag) {
      const moved = drag.moved
      drag = null
      world.classList.remove('is-dragging')
      if (moved) { dirty = true; scheduleSave(); paintStatus() }
      else { undoStack.pop(); paintHistoryButtons() }
      return
    }
    if (marquee) {
      const x1 = (Math.min(marquee.sx, marquee.cx) - transform.x) / transform.k
      const y1 = (Math.min(marquee.sy, marquee.cy) - transform.y) / transform.k
      const x2 = (Math.max(marquee.sx, marquee.cx) - transform.x) / transform.k
      const y2 = (Math.max(marquee.sy, marquee.cy) - transform.y) / transform.k
      marquee = null
      marqueeEl.hidden = true
      selectedIds = new Set(graph.nodes.filter(n => n.x + nodeWidth(n.type) >= x1 && n.x <= x2 && n.y + 180 >= y1 && n.y <= y2).map(n => n.id))
      renderAll()
      return
    }
    if (pan) {
      pan = null
      world.classList.remove('is-panning')
    }
  }

  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', onPointerUp)
  window.addEventListener('pointercancel', onPointerUp)

  canvas.addEventListener('click', e => {
    const openText = e.target.closest('[data-open-text]')
    if (openText) {
      const n = graph?.nodes.find(item => item.id === openText.dataset.openText)
      if (n) openOutput(n)
    }
  })

  function onKey(e) {
    const tag = e.target.tagName
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
    if (e.code === 'Space' && !spaceHeld) { spaceHeld = true; canvas.dataset.space = '1' }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      if (selectedIds.size) { e.preventDefault(); deleteNode([...selectedIds][0]) }
      else if (selectedEdge) { e.preventDefault(); deleteEdge(selectedEdge) }
    }
    const mod = e.metaKey || e.ctrlKey
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo() }
    if (mod && e.key.toLowerCase() === 'c' && singleSelected()) {
      clipboardNode = clone(graph.nodes.find(n => n.id === singleSelected()))
      app.toast(t('已复制节点', 'Copied'), 'info')
    }
    if (mod && e.key.toLowerCase() === 'v' && clipboardNode) {
      e.preventDefault()
      void addNodeCenter(clipboardNode.type, clipboardNode.config)
    }
    if (mod && e.key.toLowerCase() === 'd' && singleSelected()) { e.preventDefault(); duplicateNode(singleSelected()) }
    if (mod && e.key.toLowerCase() === 'g') { e.preventDefault(); groupSelection() }
    if (e.altKey && e.shiftKey && e.key.toLowerCase() === 'f') { e.preventDefault(); autoLayout() }
    if (mod && e.key === 'Enter') { e.preventDefault(); void run() }
    if ((mod && e.key === '0') || (!mod && e.key.toLowerCase() === 'f')) { e.preventDefault(); fitView(true) }
    if (!mod && e.key.toLowerCase() === 'v') setToolMode('select')
    if (!mod && e.key.toLowerCase() === 'h') setToolMode('hand')
    if (e.key === 'Escape') {
      if (menus.isOpen()) menus.close()
      else if (connect) { connect = null; world.classList.remove('is-connecting'); renderEdges() }
      else { selectedIds.clear(); selectedEdge = null; renderAll() }
    }
  }

  function onKeyUp(e) {
    if (e.code === 'Space') { spaceHeld = false; delete canvas.dataset.space }
  }

  window.addEventListener('keydown', onKey)
  window.addEventListener('keyup', onKeyUp)
  const resizeObs = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => repositionAttached()) : null
  resizeObs?.observe(canvas)

  // ---------- 全局轮询同步 ----------
  function update() {
    if (!mounted) return
    const server = graphs().find(r => r.id === graph?.id)
    if (!server) return
    const runChanged = JSON.stringify(server.run ?? null) !== JSON.stringify(graph.run ?? null)
    let nodesChanged = false
    for (const node of graph.nodes) {
      const remote = server.nodes.find(item => item.id === node.id)
      if (!remote) continue
      if (node.status !== remote.status || (remote.output && JSON.stringify(node.output) !== JSON.stringify(remote.output)) || node.error !== remote.error) {
        node.status = remote.status
        node.output = remote.output ?? null
        node.error = remote.error ?? ''
        nodesChanged = true
      }
    }
    if (runChanged) { graph.run = server.run ?? null; paintStatus(); updateRunTimer() }
    const editing = Boolean(document.activeElement?.closest?.('#attached-drawer'))
    if ((nodesChanged || runChanged) && !drag) {
      nodesEl.innerHTML = graph.nodes.map(nodeHtml).join('')
      renderEdges()
      if (!editing) renderAttached()
    }
    if (!dirty) paintTabs()
  }

  // ---------- 初始化 ----------
  const savedId = sessionStorage.getItem('media-workbench-modern:graph')
  graph = graphs().find(r => r.id === savedId) ?? graphs()[0] ?? null
  if (graph) {
    graph = clone(graph)
    sessionStorage.setItem('media-workbench-modern:graph', graph.id)
    fitView(false)
    updateRunTimer()
  }
  paintHistoryButtons()
  renderAll()
  applyTransform()

  return {
    update,
    unmount() {
      mounted = false
      if (runTimer) clearInterval(runTimer)
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('pointercancel', onPointerUp)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('keyup', onKeyUp)
      resizeObs?.disconnect()
      if (dirty) saveNow().catch(() => {})
    },
  }
}
