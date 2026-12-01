import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import './select-menu.css';

type Option = { value: string; label: string };
type Props = { label: string; value: string; options: Option[]; onChange: (value: string) => void; disabled?: boolean };

export function SelectMenu({ label, value, options, onChange, disabled }: Props) {
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const buffer = useRef({ text: '', time: 0 });
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [position, setPosition] = useState({ left: 0, top: 0, width: 0, maxHeight: 240 });
  const selected = options.findIndex(item => item.value === value);

  useLayoutEffect(() => {
    if (!open || !trigger.current) return;
    function anchor() {
      if (!trigger.current) return;
      const rect = trigger.current.getBoundingClientRect();
      const width = Math.min(Math.max(rect.width, 170), window.innerWidth - 16);
      const above = rect.top - 12;
      const below = window.innerHeight - rect.bottom - 12;
      const desired = Math.min(options.length * 40 + 12, 280);
      const upwards = below < desired && above > below;
      const height = Math.min(desired, upwards ? above : below);
      setPosition({ left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)), width,
        top: upwards ? rect.top - height - 4 : rect.bottom + 4, maxHeight: Math.max(44, height) });
    }
    anchor();
    window.addEventListener('resize', anchor);
    window.addEventListener('scroll', anchor, true);
    return () => { window.removeEventListener('resize', anchor); window.removeEventListener('scroll', anchor, true); };
  }, [open, options.length]);

  useEffect(() => {
    if (!open) return;
    function outside(e: PointerEvent) {
      if (!trigger.current?.contains(e.target as Node) && !popup.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  useEffect(() => {
    if (open) popup.current?.children[active]?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);

  function choose(index: number) {
    const item = options[index];
    if (item) onChange(item.value);
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }
  function toggle() {
    setActive(Math.max(0, selected));
    setOpen(!open);
  }
  function onKey(e: KeyboardEvent<HTMLButtonElement>) {
    if (e.key === 'Tab') { setOpen(false); return; }
    if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); setOpen(false); return; }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (open) choose(active); else toggle();
      return;
    }
    const last = options.length - 1;
    if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
      e.preventDefault();
      if (!open) { setOpen(true); setActive(e.key === 'Home' ? 0 : e.key === 'End' ? last : Math.max(0, selected)); return; }
      setActive(e.key === 'Home' ? 0 : e.key === 'End' ? last : Math.min(last, Math.max(0, active + (e.key === 'ArrowDown' ? 1 : -1))));
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const now = Date.now();
      buffer.current = { text: (now - buffer.current.time > 600 ? '' : buffer.current.text) + e.key.toLowerCase(), time: now };
      const index = options.findIndex(item => item.label.toLowerCase().startsWith(buffer.current.text));
      if (index >= 0) { setOpen(true); setActive(index); }
    }
  }
  return <div className="select-menu">
    <button type="button" ref={trigger} role="combobox" aria-label={label} aria-haspopup="listbox" aria-expanded={open}
      aria-controls={open ? listId : undefined} aria-activedescendant={open ? listId + '-' + active : undefined}
      disabled={disabled || !options.length} onClick={toggle} onKeyDown={onKey} onBlur={() => setOpen(false)}>
      <span>{options[selected]?.label || label}</span><ChevronDown size={16} aria-hidden />
    </button>
    {open && trigger.current && createPortal(<div ref={popup} role="listbox" id={listId} aria-label={label}
      className="select-popup" style={position}>
      {options.map((item, index) => <div key={item.value} id={listId + '-' + index} role="option"
        aria-selected={value === item.value} data-active={index === active} onPointerMove={() => setActive(index)}
        onMouseDown={e => e.preventDefault()} onClick={e => { e.preventDefault(); choose(index); }}>
        <span>{item.label}</span>{value === item.value && <Check size={16} aria-hidden />}
      </div>)}
    </div>, trigger.current.closest('dialog') || document.body)}
  </div>;
}
