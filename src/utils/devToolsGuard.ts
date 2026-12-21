function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  return Boolean(target.closest('input, textarea, select, [contenteditable="true"]'));
}

export function installDevToolsGuard(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => undefined;
  }

  const blockContextMenu = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    return false;
  };

  const blockDragStart = (e: DragEvent) => {
    if (e.target instanceof HTMLImageElement || !isEditableTarget(e.target)) {
      e.preventDefault();
      return false;
    }
    return undefined;
  };

  const blockCopy = (e: ClipboardEvent) => {
    if (!isEditableTarget(e.target)) {
      e.preventDefault();
    }
  };

  const blockSelectStart = (e: Event) => {
    if (!isEditableTarget(e.target)) {
      e.preventDefault();
    }
  };

  const blockShortcuts = (e: KeyboardEvent) => {
    const key = (e.key || '').toUpperCase();
    const ctrlOrMeta = e.ctrlKey || e.metaKey;

    // F12
    if (key === 'F12' || e.keyCode === 123) {
      e.preventDefault();
      e.stopPropagation();
      return false;
    }

    // Ctrl+Shift+I / J / C / K / E / M / S (and Cmd+Option+I / J / C / K / U on macOS)
    if (
      (ctrlOrMeta && e.shiftKey && ['I', 'J', 'C', 'K', 'E', 'M', 'S'].includes(key)) ||
      (e.metaKey && e.altKey && ['I', 'J', 'C', 'K', 'U'].includes(key))
    ) {
      e.preventDefault();
      e.stopPropagation();
      return false;
    }

    // Ctrl/Cmd + U (View Source) or Ctrl/Cmd + S (Save Page) or Ctrl/Cmd + P (Print)
    if (ctrlOrMeta && !e.shiftKey && ['U', 'S'].includes(key)) {
      e.preventDefault();
      e.stopPropagation();
      return false;
    }

    // Ctrl/Cmd + A / Ctrl/Cmd + C outside editable fields
    if (ctrlOrMeta && !e.shiftKey && ['A', 'C'].includes(key) && !isEditableTarget(e.target)) {
      e.preventDefault();
      e.stopPropagation();
      return false;
    }

    return undefined;
  };

  document.addEventListener('contextmenu', blockContextMenu, true);
  document.addEventListener('keydown', blockShortcuts, true);
  document.addEventListener('dragstart', blockDragStart, true);
  document.addEventListener('copy', blockCopy, true);
  document.addEventListener('selectstart', blockSelectStart, true);

  return () => {
    document.removeEventListener('contextmenu', blockContextMenu, true);
    document.removeEventListener('keydown', blockShortcuts, true);
    document.removeEventListener('dragstart', blockDragStart, true);
    document.removeEventListener('copy', blockCopy, true);
    document.removeEventListener('selectstart', blockSelectStart, true);
  };
}
