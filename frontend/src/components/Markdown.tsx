import { Fragment, type ReactNode } from 'react'

/**
 * Minimal, safe Markdown renderer for coach/feedback text: **bold**, _italic_,
 * bullet/numbered lists and paragraphs. Builds React elements only (no HTML injection).
 */
function inline(text: string): ReactNode[] {
  const out: ReactNode[] = []
  const re = /(\*\*[^*]+\*\*|_[^_]+_|\[[A-Z0-9-]+\])/g
  let last = 0
  let m: RegExpExecArray | null
  let i = 0
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index))
    const tok = m[0]
    if (tok.startsWith('**')) out.push(<strong key={i++}>{tok.slice(2, -2)}</strong>)
    else if (tok.startsWith('_')) out.push(<em key={i++}>{tok.slice(1, -1)}</em>)
    else out.push(<span key={i++} className="rounded bg-surface-2 px-1 font-mono text-xs text-muted">{tok}</span>)
    last = m.index + tok.length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

export function Markdown({ text, className = '' }: { text: string; className?: string }) {
  const blocks: ReactNode[] = []
  const lines = text.split('\n')
  let list: { ordered: boolean; items: string[] } | null = null
  const flush = () => {
    if (!list) return
    const L = list.ordered ? 'ol' : 'ul'
    blocks.push(
      <L key={blocks.length} className={`${list.ordered ? 'list-decimal' : 'list-disc'} my-2 space-y-1 pl-5`}>
        {list.items.map((it, j) => <li key={j}>{inline(it)}</li>)}
      </L>,
    )
    list = null
  }
  for (const raw of lines) {
    const line = raw.trimEnd()
    const ul = /^\s*[-*]\s+(.*)$/.exec(line)
    const ol = /^\s*\d+\.\s+(.*)$/.exec(line)
    if (ul || ol) {
      const ordered = !!ol
      if (!list || list.ordered !== ordered) { flush(); list = { ordered, items: [] } }
      list.items.push((ul ?? ol)![1]!)
      continue
    }
    flush()
    if (!line.trim()) continue
    if (line.startsWith('> ')) {
      blocks.push(<blockquote key={blocks.length} className="my-2 border-l-2 border-accent pl-3 text-muted">{inline(line.slice(2))}</blockquote>)
    } else {
      blocks.push(<p key={blocks.length} className="my-1.5">{inline(line)}</p>)
    }
  }
  flush()
  return <div className={`leading-relaxed ${className}`}>{blocks.map((b, i) => <Fragment key={i}>{b}</Fragment>)}</div>
}
