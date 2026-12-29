import { useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronRight, Layers3 } from 'lucide-react';
import {
  getNoteSkin, NOTE_SKINS, SKIN_GROUPS, type NoteSkin,
} from '../engine/NoteSkins';
import type { KeyMode } from '../types/chart';
import type { PlayerSettings } from '../types/game';
import { NoteSamples, NoteSkinPreview } from './NoteSkinPreview';
import { AppearanceDialog } from './AppearanceDialog';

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
        <AppearanceDialog<NoteSkin> title="音符皮膚" caption="NOTE SKINS" icon={<Layers3 size={22} />}
          kind="皮膚" current={current} items={NOTE_SKINS} groups={SKIN_GROUPS}
          renderPreview={skin => <NoteSkinPreview skin={skin} keyMode={mode} scratchSide={settings.scratchSide} />}
          renderSample={skin => <NoteSamples skin={skin} />}
          onCancel={() => setOpen(false)}
          onApply={({ id }) => {
            onChange({ ...settings, noteSkin: id });
            setOpen(false);
          }} />,
        document.body
      )}
    </>
  );
}
