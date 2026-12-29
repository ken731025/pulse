import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Check, Dices, RotateCcw, X } from 'lucide-react';
import './NoteSkinPicker.css';

interface Appearance {
  id: string;
  name: string;
  group: string;
}

interface DialogProps<T extends Appearance> {
  title: string;
  caption: string;
  icon: ReactNode;
  kind: '皮膚' | '特效' | '軌道';
  items: readonly T[];
  groups: readonly string[];
  current: T;
  controls?: ReactNode;
  renderPreview: (item: T) => ReactNode;
  renderSample: (item: T) => ReactNode;
  onCancel: () => void;
  onApply: (item: T) => void;
}

export function AppearanceDialog<T extends Appearance>({
  title, caption, icon, kind, items, groups, current, controls, renderPreview, renderSample,
  onCancel, onApply,
}: DialogProps<T>) {
  const isEffect = kind === '特效';
  const isLane = kind === '軌道';
  const ref = useRef<HTMLDialogElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const name = useId();
  const [choice, setChoice] = useState<T>(current);
  const [filter, setFilter] = useState('全部');
  const visible = filter === '全部' ? items : items.filter(s => s.group === filter);

  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    grid.current?.querySelector<HTMLInputElement>('input:checked')?.focus({ preventScroll: true });
    return () => dialog.close();
  }, []);

  useLayoutEffect(() => {
    const el = grid.current!;
    const selected = el.querySelector<HTMLElement>('.is-selected');
    if (!selected) {
      el.scrollTop = 0;
    } else if (selected.offsetTop < el.scrollTop ||
        selected.offsetTop + selected.offsetHeight > el.scrollTop + el.clientHeight) {
      el.scrollTop = selected.offsetTop - (el.clientHeight - selected.offsetHeight) / 2;
    }
  }, [choice, filter]);

  const randomize = () => {
    const options = visible.filter(item => item !== choice && item.id !== 'off');
    if (!options.length) return;
    setChoice(options[Math.floor(Math.random() * options.length)]);
  };

  return (
    <dialog className={`skin-dialog${isEffect ? ' effect-dialog' : ''}${isLane ? ' lane-dialog' : ''}`} ref={ref} aria-labelledby={name}
      onCancel={onCancel}
      onKeyDown={event => event.stopPropagation()}
      onClick={event => {
        event.stopPropagation();
        if (event.target === event.currentTarget) onCancel();
      }}>
      <div className="skin-panel">
        <header className="skin-header">
          {icon}
          <h2 id={name}>{title}</h2>
          <span className="font-display">{caption}</span>
          {controls}
          <button type="button" className="skin-icon" aria-label={`關閉${title}視窗`} onClick={onCancel}>
            <X size={20} />
          </button>
        </header>
        <div className="skin-content">
          {renderPreview(choice)}
          <div className="skin-browser">
            <div className="skin-filters" role="group" aria-label="篩選系列">
              {(['全部', ...groups] as const).map(group => (
                <button type="button" key={group} aria-pressed={group === filter}
                  onClick={() => setFilter(group)}>
                  {group}{group === '全部' && <small>{items.length}</small>}
                </button>
              ))}
            </div>
            <div ref={grid} className="skin-grid" role="radiogroup" aria-label={`選擇${title}`}>
              {visible.map(item => (
                <label key={item.id} className={`skin-tile${choice === item ? ' is-selected' : ''}`}>
                  <input type="radio" name={name} checked={item === choice}
                    value={item.id} onChange={() => setChoice(item)} aria-label={item.name} />
                  {renderSample(item)}
                  <span>{item.name}</span>
                  {choice === item && <Check className="skin-check" size={16} strokeWidth={3} />}
                  {current === item && <small>使用中</small>}
                </label>
              ))}
            </div>
          </div>
        </div>
        <footer className="skin-footer">
          <button type="button" className="skin-action" onClick={() => {
            setFilter('全部');
            setChoice(items[0]);
            grid.current!.scrollTop = 0;
          }}><RotateCcw size={15} />原版</button>
          <button type="button" className="skin-action" onClick={randomize}>
            <Dices size={17} />{isEffect ? '隨機試打' : '隨機試穿'}
          </button>
          <button type="button" className="neon-btn neon-btn-ghost" onClick={onCancel}>取消</button>
          <button type="button" className="neon-btn neon-btn-primary"
            onClick={() => onApply(choice)}>
            <Check size={16} strokeWidth={3} />套用{kind}
          </button>
        </footer>
      </div>
    </dialog>
  );
}
