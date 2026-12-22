import React, { useEffect, useRef, useState } from 'react';
import { Smile, X } from 'lucide-react';

interface EmojiPickerButtonProps {
  onSelect: (emoji: string) => void;
  selectedEmoji?: string;
  onClear?: () => void;
  mode?: 'insert' | 'badge';
  title?: string;
  buttonClassName?: string;
}

const EMOJI_GROUPS: Array<{ label: string; emojis: string[] }> = [
  {
    label: 'SMP & Gaming',
    emojis: [
      '⚔️', '🛡️', '🏹', '⛏️', '🪓', '💎', '🪙', '🏆', '👑', '🎯',
      '🎮', '🐉', '🌋', '🏰', '🌲', '🧭', '🔥', '⚡', '💀', '🌟',
    ],
  },
  {
    label: 'Votes & Reactions',
    emojis: [
      '👍', '👎', '❤️', '🔥', '💯', '🎉', '✅', '❌', '⭐', '🚀',
      '👀', '🤔', '🙌', '🤩', '🥳', '💡', '📣', '🔔', '🗳️', '🥇',
    ],
  },
  {
    label: 'Builds & Events',
    emojis: [
      '🏗️', '🧱', '🎨', '🎭', '🎪', '🎬', '📸', '🗓️', '⏰', '🎁',
      '🏅', '🥈', '🥉', '⚙️', '🛠️', '📜', '🗝️', '🗺️', '🪄', '🪩',
    ],
  },
  {
    label: 'Mood & Faces',
    emojis: [
      '😀', '😎', '🤓', '😤', '🤯', '🫡', '🤝', '💪', '🙏', '👏',
      '💥', '✨', '💫', '🌈', '☀️', '❄️', '🍀', '🍉', '🧨', '🫶',
    ],
  },
];

export const EmojiPickerButton: React.FC<EmojiPickerButtonProps> = ({
  onSelect,
  selectedEmoji = '',
  onClear,
  mode = 'insert',
  title = 'Pick emoji',
  buttonClassName = '',
}) => {
  const [open, setOpen] = useState(false);
  const [activeGroup, setActiveGroup] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  const currentGroup = EMOJI_GROUPS[activeGroup] || EMOJI_GROUPS[0];

  return (
    <div ref={containerRef} className="relative inline-flex items-center">
      <button
        type="button"
        title={title}
        onClick={() => setOpen((o) => !o)}
        className={
          buttonClassName ||
          'inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-zinc-900/20 dark:border-zinc-600 bg-white dark:bg-[#1B1317] text-[11px] font-bold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-[#2C2026] transition-colors cursor-pointer'
        }
      >
        {mode === 'badge' && selectedEmoji ? (
          <span className="text-sm leading-none">{selectedEmoji}</span>
        ) : (
          <Smile className="w-3.5 h-3.5 site-accent-text" />
        )}
        {mode === 'insert' && <span>Emoji</span>}
      </button>

      {mode === 'badge' && selectedEmoji && onClear && (
        <button
          type="button"
          onClick={onClear}
          title="Clear option emoji"
          className="ml-1 p-0.5 rounded text-zinc-400 hover:text-rose-600 cursor-pointer"
        >
          <X className="w-3 h-3" />
        </button>
      )}

      {open && (
        <div
          className="absolute right-0 top-full mt-1.5 z-50 w-72 rounded-2xl border-2 site-ink-border dark:border-zinc-500 bg-white dark:bg-[#1B1317] shadow-[0_6px_0_var(--ink-color)] p-3 space-y-2.5"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-zinc-700 dark:text-zinc-300">
              {mode === 'badge' ? 'Choose Option Emoji' : 'Insert Emoji'}
            </span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="p-0.5 rounded text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex flex-wrap gap-1">
            {EMOJI_GROUPS.map((grp, idx) => (
              <button
                key={grp.label}
                type="button"
                onClick={() => setActiveGroup(idx)}
                className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase transition-colors cursor-pointer ${
                  activeGroup === idx
                    ? 'site-accent-bg text-white'
                    : 'site-surface-bg dark:bg-[#241A1F] text-zinc-700 dark:text-zinc-300'
                }`}
              >
                {grp.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-10 gap-1">
            {currentGroup.emojis.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => {
                  onSelect(emoji);
                  setOpen(false);
                }}
                className="h-7 w-full rounded-lg flex items-center justify-center text-base hover:bg-emerald-50 dark:hover:bg-[#2B2026] transition-transform hover:scale-110 cursor-pointer"
              >
                {emoji}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
