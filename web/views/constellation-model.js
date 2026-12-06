// 浏览器端的节点契约（与 host src/graph.js 保持一致）
export const NODE_TYPES = {
  prompt: {
    label: '提示词',
    icon: 'spark',
    color: '#d97757',
    hint: '一句话，流程的起点',
    inputs: [],
    outputs: [{ id: 'text', type: 'text' }],
    defaults: { text: '' },
  },
  write: {
    label: '灵感写作',
    icon: 'pen',
    color: '#b4833e',
    hint: '扩写、改写、分镜旁白',
    inputs: [{ id: 'context', type: 'text', multi: true }],
    outputs: [{ id: 'text', type: 'text' }],
    defaults: { instruction: '根据上面的提示，写一段有画面感的文字', tone: '自然叙述', length: 'short' },
  },
  image: {
    label: '图像生成',
    icon: 'image',
    color: '#8a6fd1',
    hint: '文字或参考图 → 画面',
    inputs: [
      { id: 'prompt', type: 'text', multi: true },
      { id: 'reference', type: 'image' },
    ],
    outputs: [{ id: 'image', type: 'image' }],
    defaults: { style: '电影感', ratio: '16:9', prompt: '' },
  },
  video: {
    label: '视频生成',
    icon: 'film',
    color: '#3f8f92',
    hint: '首帧或文字 → 动态',
    inputs: [
      { id: 'prompt', type: 'text', multi: true },
      { id: 'first', type: 'image' },
    ],
    outputs: [{ id: 'video', type: 'video' }],
    defaults: { duration: 5, ratio: '16:9', mode: 'auto', prompt: '' },
  },
  voice: {
    label: '语音配音',
    icon: 'mic',
    color: '#c26a8b',
    hint: '旁白或台词 → 语音',
    inputs: [{ id: 'text', type: 'text', multi: true }],
    outputs: [{ id: 'audio', type: 'audio' }],
    defaults: { voice: 'alloy', format: 'mp3', text: '' },
  },
  preview: {
    label: '作品预览',
    icon: 'eye',
    color: '#6b7280',
    hint: '汇总并呈现作品',
    inputs: [{ id: 'media', type: 'media', multi: true }],
    outputs: [],
    defaults: {},
  },
  note: {
    label: '便签',
    icon: 'note',
    color: '#a8935b',
    hint: '记录意图，不参与运行',
    inputs: [],
    outputs: [],
    defaults: { text: '' },
  },
}

export const PORT_LABEL = { text: '文本', image: '图像', video: '视频', audio: '音频', media: '作品' }

export const STYLES = ['电影感', '插画', '水墨', '赛博朋克', '胶片', '3D', '极简', '浮世绘', '概念艺术']
export const RATIOS = ['1:1', '4:3', '3:2', '16:9', '9:16', '2:3']

// 点击节点右侧「+」输出端口时的上下文派生建议（对应 LibTV「引用该节点生成」）
export const DOWNSTREAM_PRESETS = {
  prompt: [
    { type: 'write', toPort: 'context', desc: '扩写成剧本/分镜', config: { instruction: '根据上游创意扩写为细腻的镜头画面描述与旁白' } },
    { type: 'image', toPort: 'prompt', desc: '直接生图', config: {} },
    { type: 'video', toPort: 'prompt', desc: '文生视频', config: { mode: 'text' } },
    { type: 'voice', toPort: 'text', desc: '转语音旁白', config: {} },
  ],
  write: [
    { type: 'image', toPort: 'prompt', desc: '分镜出图', config: {} },
    { type: 'video', toPort: 'prompt', desc: '分镜视频', config: {} },
    { type: 'voice', toPort: 'text', desc: '旁白配音', config: {} },
    { type: 'write', toPort: 'context', desc: '继续润色/改写', config: { instruction: '基于上游文本提炼适合 AI 绘画的画面关键词' } },
    { type: 'preview', toPort: 'media', desc: '汇总预览', config: {} },
  ],
  image: [
    { type: 'video', toPort: 'first', desc: '作为首帧生成视频', config: { mode: 'auto', prompt: '画面保持主体一致，镜头缓慢推进，光影自然流动' } },
    { type: 'image', toPort: 'reference', desc: '作为参考图再创作', config: { prompt: '保持角色与画风一致，变换景别与动作' } },
    { type: 'preview', toPort: 'media', desc: '作品预览', config: {} },
  ],
  video: [
    { type: 'preview', toPort: 'media', desc: '作品预览', config: {} },
  ],
  voice: [
    { type: 'preview', toPort: 'media', desc: '作品预览', config: {} },
  ],
}

export function nodeWidth(type) {
  if (type === 'image' || type === 'video' || type === 'preview') return 316
  if (type === 'write') return 284
  return 260
}

/** 根据拓扑波次（Kahn 分层）自动整理画布位置，返回 { id -> {x, y} } */
export function computeAutoLayout(graph) {
  if (!graph?.nodes?.length) return {}
  const nodes = graph.nodes
  const ids = new Set(nodes.map(n => n.id))
  const indeg = new Map(nodes.map(n => [n.id, 0]))
  const out = new Map(nodes.map(n => [n.id, []]))
  const incoming = new Map(nodes.map(n => [n.id, []]))
  for (const e of graph.edges ?? []) {
    if (!ids.has(e.from.node) || !ids.has(e.to.node)) continue
    indeg.set(e.to.node, (indeg.get(e.to.node) ?? 0) + 1)
    out.get(e.from.node).push(e.to.node)
    incoming.get(e.to.node).push(e.from.node)
  }
  const waves = []
  let ready = nodes.filter(n => indeg.get(n.id) === 0).map(n => n.id)
  const visited = new Set()
  while (ready.length) {
    waves.push(ready)
    const next = []
    for (const id of ready) {
      visited.add(id)
      for (const child of out.get(id) ?? []) {
        indeg.set(child, indeg.get(child) - 1)
        if (indeg.get(child) === 0) next.push(child)
      }
    }
    ready = next
  }
  // 孤立或异常节点补齐
  const leftover = nodes.filter(n => !visited.has(n.id)).map(n => n.id)
  if (leftover.length) waves.push(leftover)

  const byId = new Map(nodes.map(n => [n.id, n]))
  const pos = {}
  let cursorX = 80
  const colGap = 110
  const rowGap = 285
  for (let col = 0; col < waves.length; col++) {
    const colIds = [...waves[col]].sort((a, b) => {
      const pa = incoming.get(a) ?? []
      const pb = incoming.get(b) ?? []
      const ya = pa.length ? pa.reduce((s, p) => s + (pos[p]?.y ?? byId.get(p).y), 0) / pa.length : byId.get(a).y
      const yb = pb.length ? pb.reduce((s, p) => s + (pos[p]?.y ?? byId.get(p).y), 0) / pb.length : byId.get(b).y
      return ya - yb
    })
    let maxW = 260
    colIds.forEach((id, row) => {
      const n = byId.get(id)
      maxW = Math.max(maxW, nodeWidth(n.type))
      pos[id] = { x: Math.round(cursorX), y: Math.round(90 + row * rowGap) }
    })
    cursorX += maxW + colGap
  }
  return pos
}
