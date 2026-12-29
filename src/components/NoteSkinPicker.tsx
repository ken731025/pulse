import { useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronRight, Dices, Layers3, RotateCcw, X } from 'lucide-react';
import {
  DEFAULT_NOTE_SKIN, getNoteSkin, NOTE_SKINS, SKIN_GROUPS,
  type NoteSkin, type NoteSkinId, type SkinGroup,
} from '../engine/NoteSkins';
import type { KeyMode } from '../types/chart';
import type { PlayerSettings } from '../types/game';
import { NoteSamples, NoteSkinPreview } from './NoteSkinPreview';
import './NoteSkinPicker.css';

interface Props {
  settings: PlayerSettings;
  onChange: (next: PlayerSettings) => void;
  keyMode?: KeyMode;
  compact?: boolean;
}

export function NoteSkinPicker({ settings, onChange, keyMode, compact }: Props) {
  const [open, setOpen] = useState(false);
  const current = getNoteSkin(settings.noteSkin);
  const mode = settings.partyMode === 'tabletop-180' || settings.partyMode === 'versus-split'
    ? '4k' : keyMode ?? settings.keyMode;

  return (
    <>
      <button type="button" className={compact ? 'neon-btn skin-trigger-compact' : 'skin-trigger'}
        onClick={() => setOpen(true)} aria-haspopup="dialog" title={`音符皮膚 · ${current.name}`}>
        <Layers3 size={compact ? 15 : 17} />
        音符皮膚
        {!compact && <>
          <NoteSamples skin={current} />
          <strong>{current.name}</strong>
          <ChevronRight size={15} />
        </>}
      </button>
      {open && createPortal(
        <SkinDialog current={current} keyMode={mode} scratchSide={settings.scratchSide}
          onCancel={() => setOpen(false)}
          onApply={id => {
            onChange({ ...settings, noteSkin: id });
            setOpen(false);
          }} />,
        document.body
      )}
    </>
  );
}

interface DialogProps {
  current: NoteSkin;
  keyMode: KeyMode;
  scratchSide: PlayerSettings['scratchSide'];
  onCancel: () => void;
  onApply: (id: NoteSkinId) => void;
}

function SkinDialog({ current, keyMode, scratchSide, onCancel, onApply }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const name = useId();
  const [choice, setChoice] = useState<NoteSkin>(current);
  const [filter, setFilter] = useState<SkinGroup | '全部'>('全部');
  const visible = filter === '全部' ? NOTE_SKINS : NOTE_SKINS.filter(s => s.group === filter);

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
    const options = visible.filter(item => item !== choice);
    setChoice(options[Math.floor(Math.random() * options.length)]);
  };

  return (
    <dialog className="skin-dialog" ref={ref} aria-labelledby={name}
      onCancel={onCancel}
      onKeyDown={event => event.stopPropagation()}
      onClick={event => {
        event.stopPropagation();
        if (event.target === event.currentTarget) onCancel();
      }}>
      <div className="skin-panel">
        <header className="skin-header">
          <Layers3 size={22} />
          <h2 id={name}>音符皮膚</h2>
          <span className="font-display">NOTE SKINS</span>
          <button type="button" className="skin-icon" aria-label="關閉音符皮膚" onClick={onCancel}>
            <X size={20} />
          </button>
        </header>
        <div className="skin-content">
          <NoteSkinPreview skin={choice} keyMode={keyMode} scratchSide={scratchSide} />
          <div className="skin-browser">
            <div className="skin-filters" role="group" aria-label="篩選系列">
              {(['全部', ...SKIN_GROUPS] as const).map(group => (
                <button type="button" key={group} aria-pressed={group === filter}
                  onClick={() => setFilter(group)}>
                  {group}{group === '全部' && <small>{NOTE_SKINS.length}</small>}
                </button>
              ))}
            </div>
            <div ref={grid} className="skin-grid" role="radiogroup" aria-label="選擇音符皮膚">
              {visible.map(item => (
                <label key={item.id} className={`skin-tile${choice === item ? ' is-selected' : ''}`}>
                  <input type="radio" name={name} checked={item === choice}
                    value={item.id} onChange={() => setChoice(item)} aria-label={item.name} />
                  <NoteSamples skin={item} />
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
            setChoice(DEFAULT_NOTE_SKIN);
            grid.current!.scrollTop = 0;
          }}><RotateCcw size={15} />原版</button>
          <button type="button" className="skin-action" onClick={randomize}>
            <Dices size={17} />隨機試穿
          </button>
          <button type="button" className="neon-btn neon-btn-ghost" onClick={onCancel}>取消</button>
          <button type="button" className="neon-btn neon-btn-primary"
            onClick={() => onApply(choice.id)}>
            <Check size={16} strokeWidth={3} />套用皮膚
          </button>
        </footer>
      </div>
    </dialog>
  );
}
