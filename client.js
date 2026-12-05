window.__ModuleLoader__.load({
  id: 'dsh-message-search',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useLayoutEffect, useRef, useState } = React

    const HIGHLIGHT_ALL = 'dsh-session-search-hit'
    const HIGHLIGHT_ACTIVE = 'dsh-session-search-active'
    const STYLE_ID = 'dsh-session-search-style'
    const MAX_MATCHES = 400
    const DEBOUNCE_MS = 160
    const REMOTE_DEBOUNCE_MS = 320
    const MARK_START = '\uFDD0'
    const MARK_END = '\uFDD1'

    let createPortal = null
    try {
      const rd = require('react-dom')
      createPortal = (rd && (rd.createPortal || (rd.default && rd.default.createPortal))) || null
    } catch {
      createPortal = null
    }

    const COLORS = {
      panelBg: 'rgba(28, 28, 30, 0.97)',
      panelBorder: 'rgba(255, 255, 255, 0.12)',
      inputBg: 'rgba(255, 255, 255, 0.07)',
      text: 'rgba(255, 255, 255, 0.92)',
      dim: 'rgba(255, 255, 255, 0.55)',
      accent: 'rgba(120, 190, 255, 0.95)',
      rowHover: 'rgba(255, 255, 255, 0.07)',
      rowActive: 'rgba(120, 190, 255, 0.18)',
      danger: 'rgba(255, 150, 150, 0.9)',
    }

    function highlightSupported() {
      return typeof CSS !== 'undefined' && CSS.highlights != null && typeof Highlight === 'function'
    }

    function ensureStyle() {
      if (!highlightSupported()) return
      if (document.getElementById(STYLE_ID) !== null) return
      const style = document.createElement('style')
      style.id = STYLE_ID
      style.textContent = [
        `::highlight(${HIGHLIGHT_ALL}) { background-color: rgba(255, 214, 102, 0.42); color: inherit; }`,
        `::highlight(${HIGHLIGHT_ACTIVE}) { background-color: rgba(255, 170, 40, 0.95); color: #14110a; }`,
      ].join('\n')
      document.head.appendChild(style)
    }

    function findScroller() {
      const direct = document.querySelector('[data-conversation-scroll]')
      if (direct !== null) return direct
      const flow = document.querySelector('[data-chat-flow]')
      let cur = flow === null ? null : flow.parentElement
      while (cur !== null && cur !== document.body) {
        const overflow = getComputedStyle(cur).overflowY
        if (overflow === 'auto' || overflow === 'scroll') return cur
        cur = cur.parentElement
      }
      return null
    }

    const SKIP_SELECTOR = 'button, [role="button"], svg, [data-variant="think"], [aria-hidden="true"], [data-shimmer-decoration]'

    function collectParts(el) {
      const parts = []
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
        acceptNode(node) {
          const value = node.nodeValue
          if (value == null || value.trim() === '') return NodeFilter.FILTER_REJECT
          const parent = node.parentElement
          if (parent === null) return NodeFilter.FILTER_REJECT
          if (parent.closest(SKIP_SELECTOR) !== null) return NodeFilter.FILTER_REJECT
          return NodeFilter.FILTER_ACCEPT
        },
      })
      while (walker.nextNode()) parts.push(walker.currentNode)
      return parts
    }

    function buildIndex(scroller, role) {
      if (scroller === null) return []
      const all = scroller.querySelectorAll('[data-chat-flow-kind]')
      const messages = []
      for (const el of all) {
        const kind = el.getAttribute('data-chat-flow-kind')
        if (kind !== 'user' && kind !== 'assistant-step') continue
        if (el.parentElement !== null && el.parentElement.closest('[data-chat-flow-kind]') !== null) continue
        if (el.hasAttribute('data-turn-process-hidden')) continue
        const messageRole = kind === 'user' ? 'user' : 'assistant'
        if (role !== 'all' && role !== messageRole) continue
        const parts = collectParts(el)
        if (parts.length === 0) continue
        messages.push({ el, role: messageRole, turn: el.getAttribute('data-chat-turn'), parts })
      }
      return messages
    }

    function locate(spans, offset) {
      for (const span of spans) {
        if (offset < span.base + span.len) return { node: span.node, offset: offset - span.base }
      }
      const last = spans[spans.length - 1]
      return { node: last.node, offset: last.len }
    }

    function normalize(text) {
      return text.replace(/\s+/gu, ' ')
    }

    function findMatches(messages, query) {
      const needle = query.toLowerCase()
      const matches = []
      if (needle === '') return matches
      for (let mi = 0; mi < messages.length; mi += 1) {
        const message = messages[mi]
        let text = ''
        const spans = []
        for (const node of message.parts) {
          const value = node.nodeValue || ''
          spans.push({ node, base: text.length, len: value.length })
          text += value
        }
        const lower = text.toLowerCase()
        let from = 0
        for (;;) {
          const at = lower.indexOf(needle, from)
          if (at < 0) break
          const start = locate(spans, at)
          const end = locate(spans, at + needle.length)
          const lead = Math.max(0, at - 30)
          const tail = Math.min(text.length, at + needle.length + 60)
          matches.push({
            mi,
            role: message.role,
            turn: message.turn,
            before: normalize(text.slice(lead, at)),
            hit: text.slice(at, at + needle.length),
            after: normalize(text.slice(at + needle.length, tail)),
            start,
            end,
          })
          if (matches.length >= MAX_MATCHES) return matches
          from = at + needle.length
        }
      }
      return matches
    }

    function applyHighlights(matches, activeIndex) {
      if (!highlightSupported()) return
      ensureStyle()
      const others = new Highlight()
      const current = new Highlight()
      for (let i = 0; i < matches.length; i += 1) {
        const match = matches[i]
        const range = document.createRange()
        try {
          range.setStart(match.start.node, match.start.offset)
          range.setEnd(match.end.node, match.end.offset)
        } catch {
          continue
        }
        if (i === activeIndex) current.add(range)
        else others.add(range)
      }
      CSS.highlights.set(HIGHLIGHT_ALL, others)
      if (activeIndex >= 0) CSS.highlights.set(HIGHLIGHT_ACTIVE, current)
      else CSS.highlights.delete(HIGHLIGHT_ACTIVE)
    }

    function clearHighlights() {
      if (!highlightSupported()) return
      CSS.highlights.delete(HIGHLIGHT_ALL)
      CSS.highlights.delete(HIGHLIGHT_ACTIVE)
      const style = document.getElementById(STYLE_ID)
      if (style !== null) style.remove()
    }

    function rangeRect(match) {
      const range = document.createRange()
      try {
        range.setStart(match.start.node, match.start.offset)
        range.setEnd(match.end.node, match.end.offset)
        const rect = range.getBoundingClientRect()
        if (rect.width > 0 || rect.height > 0) return rect
      } catch {
        // fall through to the owning element
      }
      const owner = match.start.node.parentElement
      return owner === null ? null : owner.getBoundingClientRect()
    }

    function scrollToMatch(match) {
      const scroller = findScroller()
      const rect = rangeRect(match)
      if (rect === null || scroller === null) {
        const owner = match.start.node.parentElement
        if (owner !== null) owner.scrollIntoView({ block: 'center', behavior: 'smooth' })
        return
      }
      const box = scroller.getBoundingClientRect()
      const target = scroller.scrollTop + (rect.top - box.top) - box.height / 3
      scroller.scrollTo({ top: Math.max(0, target), behavior: 'smooth' })
    }

    /** Read the currently displayed Session id from persisted selection or the DOM. */
    function currentSessionId() {
      try {
        const raw = localStorage.getItem('dsh.sessions.current')
        if (typeof raw === 'string' && raw !== '') {
          let parsed = null
          try {
            parsed = JSON.parse(raw)
          } catch {
            parsed = null
          }
          const seen = []
          const probe = value => {
            if (typeof value === 'string' && value.length >= 6) seen.push(value)
            else if (value !== null && typeof value === 'object') {
              for (const key of Object.keys(value)) probe(value[key])
            }
          }
          probe(parsed)
          if (seen.length > 0) return seen[0]
          const match = /[0-9A-Za-z_-]{6,}/.exec(raw)
          if (match !== null) return match[0]
        }
      } catch {
        // ignore storage failures
      }
      const holder = document.querySelector('[data-session-id]')
      if (holder !== null) {
        const id = holder.getAttribute('data-session-id')
        if (id !== null && id !== '') return id
      }
      const route = /(?:session|chat)\/([0-9A-Za-z_-]+)/.exec(window.location.pathname + window.location.search)
      return route === null ? null : route[1]
    }

    /** Call the Host search endpoint of this bundle. */
    function searchRequest(mode, payload) {
      const url = new URL('/message-search/query', window.location.origin).toString()
      return fetch(url, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mode, ...payload }),
      }).then(async response => {
        const body = await response.json().catch(() => null)
        if (body !== null && typeof body === 'object' && body.ok === true) return body.value
        if (body !== null && typeof body === 'object' && body.error !== undefined && body.error !== null) {
          throw new Error(`${body.error.code}: ${body.error.message}`)
        }
        throw new Error(`HTTP ${response.status}`)
      })
    }

    /** Split an indexed snippet into plain and highlighted segments. */
    function splitSnippet(snippet) {
      const pieces = []
      let rest = String(snippet)
      for (;;) {
        const start = rest.indexOf(MARK_START)
        if (start < 0) {
          if (rest !== '') pieces.push({ text: rest, hit: false })
          break
        }
        if (start > 0) pieces.push({ text: rest.slice(0, start), hit: false })
        const end = rest.indexOf(MARK_END, start)
        if (end < 0) {
          pieces.push({ text: rest.slice(start + MARK_START.length), hit: true })
          break
        }
        pieces.push({ text: rest.slice(start + MARK_START.length, end), hit: true })
        rest = rest.slice(end + MARK_END.length)
      }
      return pieces
    }

    function snippetNodes(snippet) {
      return splitSnippet(normalize(snippet)).map((piece, index) => piece.hit
        ? h('mark', {
          key: index,
          style: { background: 'transparent', color: COLORS.accent, fontWeight: 600 },
        }, piece.text)
        : h('span', { key: index }, piece.text))
    }

    const iconStyle = { width: 16, height: 16, display: 'block' }
    const searchIcon = h('svg', { viewBox: '0 0 20 20', style: iconStyle, 'aria-hidden': 'true' },
      h('circle', { cx: 8.5, cy: 8.5, r: 5.2, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.7 }),
      h('path', { d: 'M12.6 12.6 L16.6 16.6', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.7, 'stroke-linecap': 'round' }))

    function arrowIcon(up) {
      return h('svg', { viewBox: '0 0 20 20', style: iconStyle, 'aria-hidden': 'true' },
        h('path', { d: up ? 'M5 12.5 L10 7 L15 12.5' : 'M5 7.5 L10 13 L15 7.5', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }))
    }

    const closeIcon = h('svg', { viewBox: '0 0 20 20', style: iconStyle, 'aria-hidden': 'true' },
      h('path', { d: 'M5.5 5.5 L14.5 14.5 M14.5 5.5 L5.5 14.5', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.7, 'stroke-linecap': 'round' }))

    const ROLE_OPTIONS = [
      { value: 'all', label: '全部' },
      { value: 'user', label: '我的消息' },
      { value: 'assistant', label: '你的回复' },
    ]

    const SCOPE_OPTIONS = [
      { value: 'view', label: '本会话', hint: '只搜当前页面已加载的消息，命中有底色' },
      { value: 'session', label: '本会话全文', hint: '索引里整份会话，含未加载的历史' },
      { value: 'all', label: '全部会话', hint: '在所有会话里找，点击结果跳转' },
    ]

    function pill(active) {
      return {
        padding: '3px 10px',
        border: `1px solid ${active ? 'rgba(120,190,255,0.6)' : 'transparent'}`,
        borderRadius: 999,
        background: active ? 'rgba(120,190,255,0.16)' : 'transparent',
        color: active ? COLORS.text : COLORS.dim,
        fontSize: 12,
        cursor: 'pointer',
      }
    }

    function ghostButton(children, onClick, disabled, label) {
      return h('button', {
        type: 'button',
        'aria-label': label,
        title: label,
        disabled,
        onClick,
        style: {
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: 26,
          height: 26,
          padding: 0,
          border: 'none',
          borderRadius: 6,
          background: 'transparent',
          color: disabled ? 'rgba(255,255,255,0.3)' : COLORS.text,
          cursor: disabled ? 'default' : 'pointer',
        },
      }, children)
    }

    function SessionSearch(props) {
      const hosts = props.hosts
      const [open, setOpen] = useState(false)
      const [query, setQuery] = useState('')
      const [role, setRole] = useState('all')
      const [scope, setScope] = useState('view')
      const [matches, setMatches] = useState([])
      const [active, setActive] = useState(-1)
      const [scanned, setScanned] = useState(0)
      const [limited, setLimited] = useState(false)
      const [remoteItems, setRemoteItems] = useState([])
      const [remoteCursor, setRemoteCursor] = useState(undefined)
      const [remoteState, setRemoteState] = useState({ loading: false, error: '', done: false })
      const [rect, setRect] = useState(null)
      const panelRef = useRef(null)
      const inputRef = useRef(null)
      const requestId = useRef(0)

      const runSearch = useCallback((nextQuery, nextRole) => {
        const scroller = findScroller()
        const messages = buildIndex(scroller, nextRole)
        setScanned(messages.length)
        const text = nextQuery.trim()
        if (text === '') {
          setMatches([])
          setLimited(false)
          setActive(-1)
          applyHighlights([], -1)
          return
        }
        const found = findMatches(messages, text)
        setMatches(found)
        setLimited(found.length >= MAX_MATCHES)
        setActive(found.length === 0 ? -1 : 0)
        applyHighlights(found, found.length === 0 ? -1 : 0)
        if (found.length > 0) scrollToMatch(found[0])
      }, [])

      const runRemote = useCallback((text, nextScope, nextRole, cursor) => {
        const trimmed = text.trim()
        if (trimmed === '') {
          setRemoteItems([])
          setRemoteCursor(undefined)
          setRemoteState({ loading: false, error: '', done: true })
          return
        }
        const sessionId = nextScope === 'session' ? currentSessionId() : null
        if (nextScope === 'session' && sessionId === null) {
          setRemoteItems([])
          setRemoteState({ loading: false, error: '拿不到当前会话 id，改用「全部会话」', done: true })
          return
        }
        requestId.current += 1
        const mine = requestId.current
        setRemoteState({ loading: true, error: '', done: false })
        if (cursor === undefined) setRemoteItems([])
        const mode = nextScope === 'all' ? 'sessions' : 'events'
        const payload = nextScope === 'all'
          ? { query: trimmed, role: nextRole, limit: 30, cursor }
          : { sessionId, query: trimmed, role: nextRole, limit: 30, cursor }
        searchRequest(mode, payload).then(value => {
          if (mine !== requestId.current) return
          const items = Array.isArray(value.items) ? value.items : []
          setRemoteItems(previous => (cursor === undefined ? items : previous.concat(items)))
          setRemoteCursor(value.nextCursor)
          setRemoteState({ loading: false, error: '', done: value.nextCursor === undefined })
        }).catch(error => {
          if (mine !== requestId.current) return
          setRemoteState({ loading: false, error: error instanceof Error ? error.message : String(error), done: true })
        })
      }, [])

      const remote = scope !== 'view'

      // Debounced search on query / role / scope changes while the bar is open.
      useEffect(() => {
        if (!open) return undefined
        const timer = setTimeout(() => {
          if (scope === 'view') runSearch(query, role)
          else {
            applyHighlights([], -1)
            runRemote(query, scope, role, undefined)
          }
        }, remote ? REMOTE_DEBOUNCE_MS : DEBOUNCE_MS)
        return () => clearTimeout(timer)
      }, [open, query, role, scope, remote, runSearch, runRemote])

      // Keep the view index in sync with streaming output and lazy history fills.
      useEffect(() => {
        if (!open || remote) return undefined
        const scroller = findScroller()
        if (scroller === null) return undefined
        let timer = 0
        const observer = new MutationObserver(() => {
          clearTimeout(timer)
          timer = setTimeout(() => runSearch(query, role), 500)
        })
        observer.observe(scroller, { childList: true, subtree: true, characterData: true })
        return () => {
          clearTimeout(timer)
          observer.disconnect()
        }
      }, [open, remote, query, role, runSearch])

      // Anchor the floating bar to the top of the message viewport and reserve room for it.
      useLayoutEffect(() => {
        if (!open) return undefined
        const scroller = findScroller()
        if (scroller === null) return undefined
        const previousPadding = scroller.style.paddingTop
        const sync = () => {
          const box = scroller.getBoundingClientRect()
          setRect({ top: box.top, left: box.left, width: box.width })
          const height = panelRef.current === null ? 0 : panelRef.current.offsetHeight
          scroller.style.paddingTop = previousPadding === ''
            ? `${height + 8}px`
            : `calc(${previousPadding} + ${height + 8}px)`
        }
        const observer = new ResizeObserver(sync)
        if (panelRef.current !== null) observer.observe(panelRef.current)
        observer.observe(scroller)
        window.addEventListener('resize', sync)
        sync()
        const timer = setTimeout(sync, 60)
        return () => {
          clearTimeout(timer)
          observer.disconnect()
          window.removeEventListener('resize', sync)
          scroller.style.paddingTop = previousPadding
        }
      }, [open])

      useEffect(() => {
        if (!open) return undefined
        const timer = setTimeout(() => {
          if (inputRef.current !== null) inputRef.current.focus()
        }, 30)
        return () => clearTimeout(timer)
      }, [open])

      useEffect(() => {
        if (!open) return undefined
        return () => {
          clearHighlights()
          setMatches([])
          setActive(-1)
        }
      }, [open])

      const close = useCallback(() => {
        setOpen(false)
        clearHighlights()
      }, [])

      const go = useCallback((index) => {
        if (matches.length === 0) return
        const next = (index + matches.length) % matches.length
        setActive(next)
        applyHighlights(matches, next)
        scrollToMatch(matches[next])
      }, [matches])

      /** Bring one indexed result back into the visible conversation. */
      const revealRemote = useCallback(item => {
        if (scope === 'all') {
          if (item.sessionId !== undefined && item.sessionId !== '' && hosts.openSession !== null) {
            hosts.openSession(item.sessionId)
            setOpen(false)
            clearHighlights()
            return
          }
        }
        if (scope === 'session') {
          const text = query.trim()
          if (text === '') return
          setScope('view')
          setTimeout(() => runSearch(text, role), 120)
        }
      }, [scope, query, role, hosts, runSearch])

      useEffect(() => {
        if (!open) return undefined
        const onKey = (event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            close()
          }
        }
        window.addEventListener('keydown', onKey, true)
        return () => window.removeEventListener('keydown', onKey, true)
      }, [open, close])

      const toggleButton = h('button', {
        type: 'button',
        title: '在会话中查找',
        'aria-label': '在会话中查找',
        'aria-expanded': open,
        onClick: () => {
          if (open) close()
          else setOpen(true)
        },
        style: {
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: 28,
          height: 28,
          padding: 0,
          border: 'none',
          borderRadius: 7,
          background: open ? 'rgba(255,255,255,0.12)' : 'transparent',
          color: 'currentColor',
          cursor: 'pointer',
        },
      }, searchIcon)

      if (!open) return toggleButton

      const activeIndex = active
      const countText = remote
        ? (query.trim() === '' ? '' : `${remoteItems.length}${remoteState.done ? '' : '+'}`)
        : (matches.length === 0
          ? (query.trim() === '' ? '' : '无结果')
          : `${activeIndex + 1}/${matches.length}${limited ? '+' : ''}`)

      const viewRows = matches.slice(0, 200).map((match, index) => h('button', {
        key: `${match.mi}:${index}`,
        type: 'button',
        onClick: () => go(index),
        style: {
          display: 'flex',
          alignItems: 'baseline',
          gap: 8,
          width: '100%',
          padding: '5px 8px',
          border: 'none',
          borderRadius: 6,
          textAlign: 'left',
          background: index === activeIndex ? COLORS.rowActive : 'transparent',
          color: COLORS.text,
          cursor: 'pointer',
          fontSize: 12,
          lineHeight: '18px',
        },
        onMouseEnter: (event) => { event.currentTarget.style.background = COLORS.rowHover },
        onMouseLeave: (event) => {
          event.currentTarget.style.background = index === activeIndex ? COLORS.rowActive : 'transparent'
        },
      },
      h('span', {
        style: {
          flex: '0 0 auto',
          padding: '0 6px',
          borderRadius: 4,
          fontSize: 11,
          color: match.role === 'user' ? '#ffe0a3' : '#a9d6ff',
          background: match.role === 'user' ? 'rgba(255, 190, 60, 0.16)' : 'rgba(90, 170, 255, 0.16)',
        },
      }, match.role === 'user' ? '我' : '你'),
      h('span', {
        style: {
          flex: '1 1 auto',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
          color: COLORS.dim,
        },
      },
      match.before,
      h('mark', {
        style: { background: 'transparent', color: COLORS.accent, fontWeight: 600 },
      }, match.hit),
      match.after)))

      const remoteRows = remoteItems.slice(0, 200).map((item, index) => {
        const when = typeof item.time === 'number'
          ? new Date(item.time).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
          : (typeof item.createdAt === 'number'
            ? new Date(item.createdAt).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
            : '')
        const isUser = item.type === 'user/message'
        const title = scope === 'all' ? hosts.sessionTitle(item.sessionId) : ''
        return h('button', {
          key: `${item.sessionId ?? 's'}:${item.seq ?? index}:${index}`,
          type: 'button',
          onClick: () => revealRemote(item),
          style: {
            display: 'flex',
            flexDirection: 'column',
            gap: 2,
            width: '100%',
            padding: '6px 8px',
            border: 'none',
            borderRadius: 6,
            textAlign: 'left',
            background: 'transparent',
            color: COLORS.text,
            cursor: 'pointer',
            fontSize: 12,
            lineHeight: '18px',
          },
          onMouseEnter: (event) => { event.currentTarget.style.background = COLORS.rowHover },
          onMouseLeave: (event) => { event.currentTarget.style.background = 'transparent' },
        },
        h('span', { style: { display: 'flex', alignItems: 'baseline', gap: 8, color: COLORS.dim, fontSize: 11 } },
          scope === 'all' ? null : h('span', {
            style: {
              padding: '0 6px',
              borderRadius: 4,
              color: isUser ? '#ffe0a3' : '#a9d6ff',
              background: isUser ? 'rgba(255, 190, 60, 0.16)' : 'rgba(90, 170, 255, 0.16)',
            },
          }, isUser ? '我' : '你'),
          scope === 'all' ? h('span', { style: { color: COLORS.text, maxWidth: '50%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, title) : null,
          h('span', null, when)),
        h('span', { style: { color: COLORS.dim } }, snippetNodes(item.snippet)))
      })

      const panel = h('div', {
        ref: panelRef,
        onMouseDown: (event) => event.stopPropagation(),
        onKeyDown: (event) => event.stopPropagation(),
        style: {
          position: 'fixed',
          top: rect === null ? 0 : rect.top,
          left: rect === null ? 0 : rect.left,
          width: rect === null ? 480 : rect.width,
          maxHeight: '58vh',
          display: 'flex',
          flexDirection: 'column',
          gap: 6,
          padding: 8,
          boxSizing: 'border-box',
          borderRadius: 12,
          border: `1px solid ${COLORS.panelBorder}`,
          background: COLORS.panelBg,
          color: COLORS.text,
          boxShadow: '0 12px 32px rgba(0, 0, 0, 0.4)',
          backdropFilter: 'blur(10px)',
          zIndex: 60,
          fontSize: 13,
        },
      },
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
        h('input', {
          ref: inputRef,
          value: query,
          placeholder: scope === 'all' ? '在所有会话中查找…' : '在此会话中查找…',
          spellCheck: false,
          onChange: (event) => setQuery(event.target.value),
          onKeyDown: (event) => {
            if (remote) return
            if (event.key === 'Enter') {
              event.preventDefault()
              go(event.shiftKey ? activeIndex - 1 : activeIndex + 1)
            } else if (event.key === 'ArrowDown') {
              event.preventDefault()
              go(activeIndex + 1)
            } else if (event.key === 'ArrowUp') {
              event.preventDefault()
              go(activeIndex - 1)
            }
          },
          style: {
            flex: '1 1 auto',
            minWidth: 120,
            height: 30,
            padding: '0 10px',
            border: `1px solid ${COLORS.panelBorder}`,
            borderRadius: 8,
            background: COLORS.inputBg,
            color: COLORS.text,
            fontSize: 13,
            outline: 'none',
          },
        }),
        h('span', {
          style: { flex: '0 0 auto', minWidth: 44, textAlign: 'right', color: COLORS.dim, fontSize: 12 },
        }, remoteState.loading ? '搜索中…' : countText),
        h('span', { style: { opacity: remote ? 0.3 : 1, display: 'inline-flex' } },
          ghostButton(arrowIcon(true), () => go(activeIndex - 1), remote || matches.length === 0, '上一个')),
        h('span', { style: { opacity: remote ? 0.3 : 1, display: 'inline-flex' } },
          ghostButton(arrowIcon(false), () => go(activeIndex + 1), remote || matches.length === 0, '下一个')),
        ghostButton(closeIcon, close, false, '关闭（Esc）')),
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' } },
        ROLE_OPTIONS.map(option => h('button', {
          key: option.value,
          type: 'button',
          onClick: () => setRole(option.value),
          style: pill(option.value === role),
        }, option.label)),
        h('span', { style: { width: 1, height: 16, background: COLORS.panelBorder, margin: '0 4px' } }),
        SCOPE_OPTIONS.map(option => h('button', {
          key: option.value,
          type: 'button',
          title: option.hint,
          onClick: () => setScope(option.value),
          style: pill(option.value === scope),
        }, option.label)),
        h('span', { style: { marginLeft: 'auto', color: COLORS.dim, fontSize: 11 } },
          remote
            ? (scope === 'all' ? '索引：所有会话' : '索引：本会话（含未加载历史）')
            : `已加载 ${scanned} 条${limited ? ' · 结果已截断' : ''}`)),
      remoteState.error !== '' ? h('div', { style: { padding: '4px 8px', color: COLORS.danger, fontSize: 12 } }, remoteState.error) : null,
      rowsOrEmpty(),
      remote && remoteCursor !== undefined
        ? h('button', {
          type: 'button',
          onClick: () => runRemote(query, scope, role, remoteCursor),
          style: {
            padding: '6px 8px',
            border: 'none',
            borderRadius: 6,
            background: 'transparent',
            color: COLORS.accent,
            fontSize: 12,
            cursor: 'pointer',
          },
        }, remoteState.loading ? '加载中…' : '加载更多')
        : null)

      function rowsOrEmpty() {
        const rows = remote ? remoteRows : viewRows
        if (rows.length > 0) {
          return h('div', {
            style: {
              display: 'flex',
              flexDirection: 'column',
              gap: 1,
              overflowY: 'auto',
              overscrollBehavior: 'contain',
              borderTop: `1px solid ${COLORS.panelBorder}`,
              paddingTop: 4,
            },
          }, rows)
        }
        if (query.trim() === '') return null
        if (remoteState.loading) return h('div', { style: { padding: '10px 8px', color: COLORS.dim, fontSize: 12 } }, '搜索中…')
        return h('div', { style: { padding: '10px 8px', color: COLORS.dim, fontSize: 12 } },
          remote ? '没有匹配的内容。' : (scanned === 0 ? '当前视图里没有可搜索的消息。' : '没有匹配的内容。'))
      }

      const mounted = createPortal !== null ? createPortal(panel, document.body) : panel
      return h(React.Fragment, null, toggleButton, mounted)
    }

    return {
      inject: ['slots', 'sessions'],
      apply(ctx) {
        const sessions = ctx.get('sessions')
        const hosts = {
          openSession: null,
          sessionTitle(sessionId) {
            if (sessionId === undefined || sessionId === '' || sessions === undefined) return sessionId ?? ''
            try {
              const snapshot = sessions.list.getSnapshot()
              const row = snapshot === null ? null : snapshot.byId[sessionId]
              if (row === null || row === undefined) return sessionId
              const title = row.title ?? row.displayTitle ?? row.name
              return typeof title === 'string' && title !== '' ? title : sessionId
            } catch {
              return sessionId
            }
          },
        }
        ctx.inject(['uiWorkspace'], child => {
          const workspace = child.get('uiWorkspace')
          if (workspace !== undefined && typeof workspace.openSession === 'function') {
            hosts.openSession = sessionId => workspace.openSession(sessionId)
          }
        })
        ctx.slots.inject('conversation.header.leading', () => ctx.slots.register({
          name: 'conversation.header.leading',
          id: 'message-search',
          order: 20,
          inject: () => ({ hosts }),
        }, SessionSearch))
      },
    }
  },
})
