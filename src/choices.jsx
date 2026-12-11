import React, { useLayoutEffect, useRef, useState, useId } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown, X } from 'lucide-react'
import { fold, suggestions } from './catalog.mjs'

export function Choice({ label, options, value, set, items, limit, placeholder, model = false }) {
  const id = useId(),
    input = useRef(),
    box = useRef(),
    list = useRef()
  const [open, show] = useState(false),
    [active, highlight] = useState(-1),
    [filter, search] = useState(false)
  const [rect, position] = useState(null)
  const matches = suggestions(options, filter ? value : '', items, limit)
  function close() {
    show(false)
    highlight(-1)
    search(false)
  }
  function pick(x) {
    input.current.focus({ preventScroll: true })
    set(x)
    close()
  }
  useLayoutEffect(() => {
    if (!open) return
    function measure() {
      const r = box.current.getBoundingClientRect()
      const above = innerHeight - r.bottom < 220 && r.top > innerHeight - r.bottom
      const width = Math.min(innerWidth - 24, Math.max(model ? 340 : 260, r.width))
      position({
        width,
        left: Math.max(12, Math.min(innerWidth - width - 12, r.left)),
        maxHeight: Math.min(285, Math.max(90, (above ? r.top : innerHeight - r.bottom) - 14)),
        ...(above ? { bottom: innerHeight - r.top + 5 } : { top: r.bottom + 5 }),
      })
    }
    measure()
    const resize = new ResizeObserver(measure)
    resize.observe(box.current)
    window.addEventListener('resize', measure)
    const move = (e) => {
      if (!list.current?.contains(e.target)) measure()
    }
    window.addEventListener('scroll', move, true)
    return () => {
      resize.disconnect()
      window.removeEventListener('resize', measure)
      window.removeEventListener('scroll', move, true)
    }
  }, [open])
  useLayoutEffect(() => {
    list.current?.children[active]?.scrollIntoView({ block: 'nearest' })
  }, [active])
  return (
    <div className="choice" ref={box}>
      <input
        ref={input}
        aria-label={label}
        aria-expanded={open && !!matches.length}
        role="combobox"
        aria-autocomplete="list"
        aria-controls={open ? id : undefined}
        aria-activedescendant={open && active >= 0 ? id + '-' + active : undefined}
        autoComplete="off"
        spellCheck={false}
        value={value}
        placeholder={placeholder}
        onFocus={() => {
          show(true)
          if (model) input.current.select()
        }}
        onClick={() => show(true)}
        onChange={(e) => {
          set(e.target.value, false)
          highlight(-1)
          search(true)
          show(true)
        }}
        onBlur={() => {
          close()
          if (!model && value.trim()) set(value)
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Escape' && open) {
            e.preventDefault()
            e.stopPropagation()
            close()
            return
          }
          if (['ArrowDown', 'ArrowUp'].includes(e.key) && matches.length) {
            e.preventDefault()
            show(true)
            highlight(
              e.key === 'ArrowDown'
                ? (active + 1) % matches.length
                : active <= 0
                  ? matches.length - 1
                  : active - 1,
            )
          }
          if (e.key === 'Enter') {
            e.preventDefault()
            const exact = matches.find((x) => fold(x) === fold(value))
            pick(
              (open && matches[active]) ||
                exact ||
                (!model && matches.length === 1 && filter ? matches[0] : value),
            )
          }
        }}
      />
      <button
        type="button"
        className="choicesToggle"
        aria-label={'Show ' + label + ' options'}
        tabIndex={-1}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          input.current.focus()
          search(false)
          highlight(-1)
          show(!open || !matches.length)
        }}
      >
        <ChevronDown />
      </button>
      {open &&
        rect &&
        !!matches.length &&
        createPortal(
          <div
            ref={list}
            id={id}
            role="listbox"
            aria-label={label}
            className={'suggestions' + (model ? ' modelList' : '')}
            style={rect}
            onMouseDown={(e) => e.preventDefault()}
          >
            {matches.map((x, i) => (
              <button
                type="button"
                key={x}
                id={id + '-' + i}
                tabIndex={-1}
                role="option"
                aria-selected={x === value}
                className={i === active ? 'highlight' : ''}
                onClick={() => pick(x)}
              >
                {x}
                {x === value && <Check />}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </div>
  )
}

export function Tags({ label, items, options, set, limit }) {
  const [value, type] = useState('')
  function add(v, commit = true) {
    if (!commit) return type(v)
    const t = v.trim()
    if (t && !items.some((x) => fold(x) === fold(t))) set([...items, t])
    type('')
  }
  return (
    <div className="field">
      {label}
      <div className="tagbox">
        {items.map((x) => (
          <button key={x} className="tag" onClick={() => set(items.filter((i) => i !== x))}>
            {x}
            <X size={12} />
          </button>
        ))}
        <Choice
          {...{ label, items, options, value, limit }}
          set={add}
          placeholder="Choose or type and press Enter"
        />
      </div>
    </div>
  )
}
